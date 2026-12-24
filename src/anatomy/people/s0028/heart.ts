import { clamp, cross, dot, mix, normalize, sub, type Vec3 } from '../../../core/vec3';
import type { VentricularEmptying } from '../../../physiology/ventricles';
import type { PersonAssets } from '../../personAssets';
import { Interface } from '../../interfaces';
import { sourceDistance } from '../../sourceVolume';
import { Tissue } from '../../tissues';
import { S0028_BUNDLE as B } from './descriptor';
import {
  AORTIC,
  ATRIAL_AXIS,
  ATRIAL_SEPTUM,
  ATRIAL_SEPTUM_FROM_Z,
  ATRIAL_SEPTUM_MM,
  CHORDA_MM,
  CUSP_HALF_MM,
  HEART_BOUND,
  HEART_BOX,
  HEART_FACE_MM,
  HEART_FIELDS,
  HEART_MOTION,
  HEART_NORMAL_MM,
  LEAFLET_ANGLES,
  LEAFLET_BODY,
  LEAFLET_HALF_MM,
  LV_BASE,
  LV_SEPTAL,
  MITRAL,
  PAPILLARY_TIPS,
  PULMONARY,
  TRICUSPID,
  type CuspValve,
} from './heartModel';

/** Telediástole: ventrículos llenos y todas las válvulas cerradas. */
export const HEART_DIASTOLE: VentricularEmptying = { lv: 0, rv: 0, valves: 0 };
export type HeartChamberId = 'lv' | 'rv' | 'la' | 'ra';
const CHAMBERS: readonly HeartChamberId[] = ['lv', 'rv', 'la', 'ra'];

/** Lo que dibuja el corazón en un punto: tejido, cota de su frontera, cara y normal de esa cara (gradiente de su distancia). */
export interface HeartPoint {
  readonly tissue: Tissue;
  readonly bd: number;
  readonly face: Interface;
  readonly faceMm: number;
  readonly normal: Vec3;
}
type P2 = readonly [number, number];

/** Distancia en el plano de la valva a sus dos tramos desde la bisagra, y el vector al punto más cercano. @twin s0028-corazon */
function leaflet(u: number, v: number, length: number, angles: readonly number[], open: number): { d: number; g: P2 } {
  const t0 = mix(angles[0], angles[2], open),
    t1 = mix(angles[1], angles[3], open);
  const body = LEAFLET_BODY * length,
    edge = length - body;
  const k: P2 = [body * Math.cos(t0), body * Math.sin(t0)],
    q: P2 = [edge * Math.cos(t1), edge * Math.sin(t1)];
  const from = (x: number, y: number, e: P2): P2 => {
    const h = clamp((x * e[0] + y * e[1]) / (e[0] * e[0] + e[1] * e[1]), 0, 1);
    return [x - h * e[0], y - h * e[1]];
  };
  const a = from(u, v, k),
    b = from(u - k[0], v - k[1], q);
  const g = a[0] * a[0] + a[1] * a[1] < b[0] * b[0] + b[1] * b[1] ? a : b;
  return { d: Math.hypot(g[0], g[1]), g };
}
interface Nearest {
  d: number;
  n: Vec3;
}
const lift = (a: Vec3, x: number, n: Vec3, y: number): Vec3 => [a[0] * x + n[0] * y, a[1] * x + n[1] * y, a[2] * x + n[2] * y];
function keep(best: Nearest, d: number, n: Vec3): void {
  if (d < best.d) {
    best.d = d;
    best.n = n;
  }
}
/** Mitral o tricúspide: dos valvas articuladas en un anillo elíptico, más cortas hacia las comisuras. @twin s0028-corazon */
function atrioventricular(p: Vec3, valve: CuspValve, open: number, best: Nearest): void {
  const q = sub(p, valve.center),
    [ra, rb, major, minor] = valve.size;
  if (dot(q, q) > 1100) return;
  const y = dot(q, cross(valve.axis, valve.major)) / rb;
  if (Math.abs(y) > 0.98) return;
  const w = Math.sqrt(1 - y * y),
    x = dot(q, valve.major) / w,
    h = dot(q, valve.axis) / w;
  const a = leaflet(ra - x, h, major, LEAFLET_ANGLES.major, open),
    b = leaflet(ra + x, h, minor, LEAFLET_ANGLES.minor, open);
  keep(best, w * a.d - LEAFLET_HALF_MM, lift(valve.major, -a.g[0], valve.axis, a.g[1]));
  keep(best, w * b.d - LEAFLET_HALF_MM, lift(valve.major, b.g[0], valve.axis, b.g[1]));
}
/** Aórtica o pulmonar: cúspides de revolución y, cerradas, sus tres líneas de cierre. @twin s0028-corazon */
function semilunar(p: Vec3, valve: typeof AORTIC, open: number, best: Nearest): void {
  const q = sub(p, valve.center);
  if (dot(q, q) > 400) return;
  const h = dot(q, valve.axis),
    r: Vec3 = [q[0] - valve.axis[0] * h, q[1] - valve.axis[1] * h, q[2] - valve.axis[2] * h],
    rho = Math.max(Math.hypot(...r), 1e-3),
    a = leaflet(valve.radius - rho, h, 1.22 * valve.radius, LEAFLET_ANGLES.cusp, open);
  keep(best, a.d - CUSP_HALF_MM, lift(r, -a.g[0] / rho, valve.axis, a.g[1]));
  if (open > 0.3 || rho > valve.radius) return;
  const u = normalize(cross(valve.axis, LV_SEPTAL)),
    v = cross(valve.axis, u);
  const turn = (Math.atan2(dot(r, v), dot(r, u)) + Math.PI) / 2.0943951,
    side = (turn - Math.floor(turn) - 0.5) * 2.0943951;
  keep(best, Math.max(rho * Math.abs(Math.sin(side)) - CUSP_HALF_MM, Math.abs(h - 5.5) - 2.5), cross(valve.axis, r));
}
function chorda(p: Vec3, a: Vec3, b: Vec3, best: Nearest): void {
  const ab = sub(b, a),
    ap = sub(p, a),
    t = clamp(dot(ap, ab) / dot(ab, ab), 0, 1),
    g: Vec3 = [ap[0] - t * ab[0], ap[1] - t * ab[1], ap[2] - t * ab[2]];
  keep(best, Math.hypot(...g) - CHORDA_MM, g);
}
/** Las cuatro cuerdas: de cada papilar al borde libre de las dos valvas mitrales. @twin s0028-corazon */
function chordae(p: Vec3, open: number, best: Nearest): void {
  if (dot(sub(p, PAPILLARY_TIPS[0]), sub(p, PAPILLARY_TIPS[0])) > 900) return;
  const { axis, major, center, size } = MITRAL,
    side = cross(axis, major);
  const tip = (angles: readonly number[], length: number): P2 => {
    const t0 = mix(angles[0], angles[2], open),
      t1 = mix(angles[1], angles[3], open);
    const body = LEAFLET_BODY * length,
      edge = length - body;
    return [size[0] - body * Math.cos(t0) - edge * Math.cos(t1), body * Math.sin(t0) + edge * Math.sin(t1)];
  };
  const a = tip(LEAFLET_ANGLES.major, size[2]),
    b = tip(LEAFLET_ANGLES.minor, size[3]);
  for (const [k, y] of [0.45, -0.45].entries()) {
    const at = (x: number, h: number): Vec3 =>
      center.map((c, i) => c + side[i] * y * size[1] + 0.893 * (major[i] * x + axis[i] * h)) as Vec3;
    chorda(p, PAPILLARY_TIPS[k], at(a[0], a[1]), best);
    chorda(p, PAPILLARY_TIPS[k], at(-b[0], b[1]), best);
  }
}
/** Distancia a la valva, cúspide o cuerda más cercana (mm, negativa dentro) en un punto del reposo, y su normal. @twin s0028-corazon */
export function heartValves(p: Vec3, state: number): Nearest {
  const best: Nearest = { d: 8, n: [0, 1, 0] },
    filling = Math.max(state, 0),
    ejecting = Math.max(-state, 0);
  atrioventricular(p, MITRAL, filling, best);
  atrioventricular(p, TRICUSPID, filling, best);
  semilunar(p, AORTIC, ejecting, best);
  semilunar(p, PULMONARY, ejecting, best);
  chordae(p, filling, best);
  return best;
}
/** Cuánto se ha pasado un punto del reposo del tabique interauricular hacia la AI (mm). @twin s0028-corazon */
export const beyondAtrialSeptum = (p: Vec3): number =>
  Math.min(dot(sub(p, ATRIAL_SEPTUM), ATRIAL_AXIS) + ATRIAL_SEPTUM_MM, p[2] - ATRIAL_SEPTUM_FROM_Z);

/** Caja (mm) donde el corazón asoma fuera de su saco: ahí se buscan las raíces de los grandes vasos. @twin s0028-corazon */
export const nearGreatVessels = (m: Vec3): boolean => HEART_BOX.every(([lo, hi], i) => m[i] > lo && m[i] < hi);

export function createHeartQueries(assets: PersonAssets) {
  const data = assets.buffers.thoracic,
    size = B.thoracic.textureDimensions;
  /** El punto del reposo que en este instante ocupa `m`: el corazón entero se mueve con un solo modo. @twin s0028-corazon */
  function heartMaterial(m: Vec3, at: VentricularEmptying): Vec3 {
    if (!data) return m;
    const [xy, zw] = HEART_MOTION,
      q = m.map((x, i) => clamp(x, xy.originMm[i], xy.originMm[i] + 4 * (xy.dimensions[i] - 1))) as Vec3,
      e = mix(at.rv, at.lv, clamp(1.75 - dot(sub(m, LV_BASE), LV_SEPTAL) / 20, 0, 1));
    return [
      m[0] + e * sourceDistance(data, q, xy, size),
      m[1] + e * sourceDistance(data, q, xy, size, 1),
      m[2] + e * sourceDistance(data, q, zw, size),
    ];
  }
  /** Distancias a la sangre y a la cara externa en un punto del reposo. @twin s0028-corazon */
  function heartRest(p: Vec3): { blood: number; outer: number } {
    if (!data) return { blood: 16, outer: 16 };
    const q: Vec3 = [p[1], p[2], p[0]];
    return { blood: sourceDistance(data, q, HEART_FIELDS, size), outer: sourceDistance(data, q, HEART_FIELDS, size, 1) };
  }
  const heartField = (m: Vec3, at: VentricularEmptying) => heartRest(heartMaterial(m, at));
  /** Gradiente medio de una de las dos distancias: tetraedro alrededor del punto, con el movimiento incluido. @twin s0028-corazon */
  function heartGradient(m: Vec3, at: VentricularEmptying, name: 'blood' | 'outer'): Vec3 {
    const h = HEART_NORMAL_MM,
      f = (x: number, y: number, z: number) => heartField([m[0] + x, m[1] + y, m[2] + z], at)[name];
    const a = f(h, -h, -h),
      b = f(-h, -h, h),
      c = f(-h, h, -h),
      d = f(h, h, h);
    return [(a - b - c + d) / (4 * h), (-a - b + c + d) / (4 * h), (-a + b - c + d) / (4 * h)];
  }
  /**
   * Corazón en un punto: sangre, valva, pared o la grasa que queda dentro del saco (`sacMm`, distancia a él, negativa dentro). Fuera del
   * saco del TAC sigue lo que no cabe en él, hasta 3 mm de pared y la raíz de los grandes vasos; null si no hay corazón. @twin s0028-corazon
   */
  function heartAt(m: Vec3, at: VentricularEmptying, sacMm: number): HeartPoint | null {
    const p = heartMaterial(m, at),
      { blood, outer } = heartRest(p);
    if (blood < 0) {
      const valve = heartValves(p, at.valves);
      const bd = HEART_BOUND * Math.min(-blood, Math.abs(valve.d));
      const tissue = valve.d < 0 ? Tissue.Myocardium : Tissue.Blood;
      if (Math.abs(valve.d) < HEART_FACE_MM)
        return { tissue, bd, face: Interface.ArteryLumen, faceMm: Math.abs(valve.d), normal: normalize(valve.n) };
      return { tissue, bd, ...endocardium(m, at, blood) };
    }
    if (outer < 0) {
      const bd = HEART_BOUND * Math.min(blood, -outer);
      if (-outer < blood && -outer < HEART_FACE_MM)
        return { tissue: Tissue.Myocardium, bd, face: Interface.Pericardium, faceMm: -outer, normal: heartGradient(m, at, 'outer') };
      return { tissue: Tissue.Myocardium, bd, ...endocardium(m, at, blood) };
    }
    if (sacMm >= 0) return null;
    return {
      tissue: Tissue.Fat,
      bd: Math.min(HEART_BOUND * outer, -sacMm),
      face: Interface.None,
      faceMm: 1e3,
      normal: [0, 1, 0],
    };
  }
  function endocardium(m: Vec3, at: VentricularEmptying, blood: number): Pick<HeartPoint, 'face' | 'faceMm' | 'normal'> {
    return Math.abs(blood) < HEART_FACE_MM
      ? { face: Interface.VeinLumen, faceMm: Math.abs(blood), normal: heartGradient(m, at, 'blood') }
      : { face: Interface.None, faceMm: 1e3, normal: [0, 1, 0] };
  }
  /** Cámara cuya sangre contiene el punto, o null. Solo CPU: pruebas y mapa del corte. */
  function heartChamberOf(m: Vec3, at: VentricularEmptying = HEART_DIASTOLE): HeartChamberId | null {
    let p = heartMaterial(m, at);
    if (heartRest(p).blood >= 0) return null;
    // el rótulo va a más de 2 mm de la pared: desde el borde se entra por el gradiente. Se lee en el nodo más cercano: entre dos
    // cámaras, la media de sus rótulos nombraría una tercera.
    const node = (x: number, i: number) => {
      const lo = HEART_FIELDS.originMm[(i + 2) % 3];
      return lo + HEART_FIELDS.pitchMm * Math.round((x - lo) / HEART_FIELDS.pitchMm);
    };
    for (let step = 0; step < 6; step++) {
      const label = Math.round(-heartRest(p.map(node) as Vec3).outer) - 9;
      if (heartRest(p).blood < -3.5 && label in CHAMBERS) return CHAMBERS[label];
      const g = normalize(heartGradient(p, HEART_DIASTOLE, 'blood'));
      p = [p[0] - g[0], p[1] - g[1], p[2] - g[2]];
    }
    return null;
  }
  return { heartMaterial, heartRest, heartField, heartGradient, heartAt, heartChamberOf };
}
