import {
  PROBE_COMPRESSION,
  compressionPlateMm,
  compressionReachMm,
  compressionSpanMm,
  nodeInterp,
  nodeSin,
  tableAt,
  type CompressionNode,
  type ProbeCompression,
  type RigidNode,
} from '../anatomy/compression';
import type { AnatomyPerson } from '../anatomy/person';
import { torsoDepth, torsoDepthGradient, type Torso } from '../anatomy/primitives';
import { dot, length, smoothstep, type Vec3 } from '../core/vec3';
import { probeFrame, skinSoftness, type ProbeFrame, type ProbePose, type Transducer } from './probe';

/**
 * Contacto de la sonda de un cuadro (decisión 63): cuánto aprieta el operador, el marco efectivo de la sonda (ya
 * hundida), la tabla del campo de compresión (`anatomy/compression.ts`) y el acoplamiento de cada línea
 * (acoplamiento = contacto conseguido). Sustituye al hueco ad hoc de `lineCoupling` (un radio de piel fijo de
 * 130 mm con el signo de la curvatura al revés —la piel convexa se aparta de la cara, no la acompaña— y 4 mm de
 * gel).
 *
 * SOLO EMPUJA. La cara convexa sobre la piel sin deformar la toca en un punto; para que los bordes apoyen, el
 * operador hunde la sonda entera a lo largo de su eje (δ mm: el plano de imagen no cambia) y el tejido se aparta.
 * Por nodo α_k de la cara (equiespaciados en sen α), a lo largo de su línea y en el tronco rígido: r_s, la
 * distancia a la piel (< 0: la cara la hunde), y r_W, la distancia a la cara interna de la pared (profundidad W).
 *  - Un elemento apoya con la pared paralela a la cara si r_W ≤ D* = W + `wallTolMm`: empujando la piel hasta la
 *    cara, la cara interna de la pared queda a D* (o, si la pared mide menos de D* a lo largo de la línea, a lo que
 *    mide: la pared se traslada entera) y nada se estira. Si r_W > D* la pared bajo ese elemento se dobla alejándose
 *    de la cara (el empuje no alcanza: la línea es oblicua a la pared) y la línea no acopla. Los bordes
 *    elevacionales de la huella, además, a ≤ `gelMm` de la piel (la inclinación fuera del plano levanta uno).
 *  - δ: el menor que consigue lo anterior en todos los nodos, con el tope de la presión del examen: la cara no se
 *    hunde en la piel rígida más de P = `pressMm` + `pressSoftMm`·blandura. Lo que no apoya con ese tope queda sin
 *    acoplar. Lo que el usuario apriete (lift < 0) se suma a δ, a lo largo del eje. Al levantar la sonda (lift > 0)
 *    el operador deja de apretar en `releaseMm`.
 *  - Acoplamiento por nodo = (1 − smoothstep(gel, gel + rampa, hueco)) · (1 − smoothstep(D*, D* + rampa, r_W −
 *    max(0, r_s))), el segundo factor erosionado un nodo y el producto filtrado [1 2 1]/4, interpolado entre nodos
 *    (3 líneas por nodo): la transición ocupa unas 12 líneas y ninguna línea acoplada ve la pared doblada.
 * [ESTIMADO: la presión. En el abdomen plano un convexo de 60 mm de radio y ±34° necesita hundirse su sagita en el
 * borde (10,3 mm) para apoyar entero, y algo más para que la pared oblicua de los bordes quede paralela; ver
 * DECISIONS 63]
 *
 * Consecuencia aceptada: al apretar, todo el campo cercano se acerca a la sonda (lo profundo aparece δ mm menos
 * profundo en la imagen: el marco efectivo es el hundido), como en un examen real.
 */
export const CONTACT = {
  /** Película de gel (mm) que salva un hueco sin perder el acoplamiento. [ESTIMADO] */
  gelMm: 2,
  /** Se apaga en estos mm más (un elemento a 4,5 mm de la piel ya no acopla). [ESTIMADO] */
  gelRampMm: 2.5,
  /** Tolerancia de la cara interna de la pared bajo las líneas acopladas (mm): D* = W + tolerancia. [ESTIMADO] */
  wallTolMm: 1,
  /** El acoplamiento se apaga en estos mm de pared doblada más allá de D*. [ESTIMADO] */
  wallRampMm: 1.5,
  /** Hundimiento máximo de la cara en la piel rígida (mm) con la presión del examen, sobre la pared más rígida. [ESTIMADO] */
  pressMm: 13,
  /** Lo que añade la blandura de la pared (0,15 sobre costillas … 0,65 en el epigastrio). [ESTIMADO] */
  pressSoftMm: 20,
  /** Al levantar la sonda (lift > 0) el operador deja de apretar en estos mm. [ESTIMADO] */
  releaseMm: 3,
  /**
   * s0028 (decisión 360): la grasa de la pared cede bajo la cara. De lo que el elemento hunde la piel, esta parte la absorbe la
   * pared en vez de pasarla a lo de debajo… [ESTIMADO: la grasa subcutánea es muy compresible y el hígado cede 12–15 % con presión
   * ligera; ninguna fuente da el reparto]
   */
  fatYieldShare: 0.4,
  /** …con este tope, como fracción del espesor de grasa del nodo: la grasa no se aplasta más de un tercio. [ESTIMADO] */
  fatYieldMax: 0.33,
  /** Donde la carta no separa la grasa (celda U con cara E), esta parte de la pared es grasa: 29 de 38 mm en su mediana. */
  fatShareUnknown: 0.7,
} as const;

/** La cara interna de la pared se busca hasta este múltiplo de W a lo largo de la línea. */
const WALL_SEARCH_FACTOR = 3;
/**
 * s0028, nodo sólo piel (celda U sin cara E conocida a ≤12 mm): no hay pared que empujar, así que la piel
 * (E 1,5 mm) y el tejido bajo ella se trasladan con la cara, s_D = s₀ a esta profundidad, y el empuje se apaga en
 * S = max(2L, κ·|s₀|) como bajo cualquier pared. D = 0 con s_D = 0 dejaba un salto en la cara: la piel bajaba y el
 * tejido de debajo no (cota de deformación 32 entre dos nodos de piel y uno D/E; revisión de la PR #330).
 */
const SKIN_ONLY_DEPTH_MM = 1.5;
/** Con la pared doblada (r_W > D*) el empuje se apaga dentro de la pared, a lo sumo a D* + esto, antes de asentarla sobre las costillas. */
const WALL_FADE_MAX_MM = 20;
/**
 * s0028: la pared es una lámina con rigidez y no se quiebra donde el empuje deja de alcanzar (r_W = D*). El máximo entre las dos
 * posiciones de su cara interna se redondea en ± estos mm: en la esquina, la pared arrastra 3 mm a la vecina. Con el máximo exacto
 * todos los planos hacían ahí una joroba. [ESTIMADO]
 */
const WALL_BEND_MM = 12;
/**
 * s0028: lo que puede faltarle a la pared bajo el borde de la cara (mm) para dar el contacto por conseguido: ahí ya la dobla la curva de
 * `WALL_BEND_MM`. Sin las jorobas de la carta el nodo del borde pedía 0,8 mm más de presión en «epigastric» y «portal», y la cava medía
 * 1 mm menos; con esta holgura la sonda se hunde lo mismo que antes (decisión 559). [ESTIMADO]
 */
const EDGE_GIVE_MM = 1.3;
/** s0028: lo más que cambia el apoyo de la pared de un nodo al siguiente (mm; los nodos distan 1 mm en la cara). [ESTIMADO] */
const WALL_SLOPE_MM = 2;
/** s0028: pasadas de [1 2 1]/4 con que se alisa la cara interna de la pared entre nodos (unos ±2 nodos). */
// [ESTIMADO]: elegidas a mano; hacen de rigidez de la lámina.
const SHEET_PASSES = 6;
/** Iteraciones de la búsqueda de δ (falsa posición de Illinois). */
const PRESS_ITERATIONS = 8;

/** Hueco con signo (mm) del punto q a la piel sin deformar, por la normal de la piel (< 0: dentro). */
function skinGap(q: Vec3, t: Torso): number {
  // The sampled skin is continuous, its cellwise analytic gradient is not.
  // Contact distance needs a continuous scale too, otherwise the pressure cap
  // jumps at a cell boundary. A 1-mm half-width estimates that scale on the
  // SAME skin; it does not change its zero or the acquisition gradient. (184)
  const h = 1;
  const gradient = t.profile
    ? ([0, 1, 2].map((i) => {
        const a: Vec3 = [...q],
          b: Vec3 = [...q];
        a[i] += h;
        b[i] -= h;
        return (torsoDepth(a, t) - torsoDepth(b, t)) / (2 * h);
      }) as Vec3)
    : torsoDepthGradient(q, t);
  return torsoDepth(q, t) / Math.max(1e-6, length(gradient));
}

/** Primer cruce (mm a lo largo de la línea) del nivel `w` de profundidad radial en [r0, r1], o null. */
export function firstCrossing(depthAt: (r: number) => number, w: number, r0: number, r1: number): number | null {
  const step = 2;
  let prev = r0;
  if (depthAt(r0) >= w) return r0;
  // Visit the supplied endpoint even when the final bracket is shorter than
  // step. Omitting it can report no wall despite depthAt(r1) already being inside.
  while (prev < r1) {
    const r = Math.min(prev + step, r1);
    if (depthAt(r) >= w) {
      let lo = prev;
      let hi = r;
      for (let i = 0; i < 18; i++) {
        const mid = 0.5 * (lo + hi);
        if (depthAt(mid) >= w) hi = mid;
        else lo = mid;
      }
      return 0.5 * (lo + hi);
    }
    prev = r;
  }
  return null;
}

/** No atraviesa un hueco U para encontrar una cara de otro prisma más profundo. */
export function firstRegionalWallCrossing(insideAt: (r: number) => number | null, r0: number, r1: number): number | null {
  let lo = r0;
  const start = insideAt(lo);
  if (start === null) return null;
  if (start >= 0) return lo;
  while (lo < r1) {
    let hi = Math.min(lo + 1, r1);
    const value = insideAt(hi);
    if (value === null) return null;
    if (value >= 0) {
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2,
          v = insideAt(mid);
        if (v === null) return null;
        if (v >= 0) hi = mid;
        else lo = mid;
      }
      return (lo + hi) / 2;
    }
    lo = hi;
  }
  return null;
}

/**
 * Primer punto de la línea E + dir·r (r ∈ [r0, r1]) dentro de la piel: la elipse del tronco (ρ = 1, donde
 * `torsoDepth` = 0), analítica. null si la línea no entra.
 */
function skinEntry(E: Vec3, dir: Vec3, t: Torso, r0: number, r1: number): number | null {
  if (t.profile) {
    const depth = (r: number) => torsoDepth([E[0] + dir[0] * r, E[1] + dir[1] * r, E[2] + dir[2] * r], t);
    if (depth(r0) <= 0) return r0;
    let lo = r0;
    for (let r = r0 + 1; lo < r1; r += 1) {
      const hi0 = Math.min(r, r1);
      if (depth(hi0) <= 0) {
        let hi = hi0;
        for (let j = 0; j < 20; j++) {
          const mid = (lo + hi) / 2;
          if (depth(mid) <= 0) hi = mid;
          else lo = mid;
        }
        return (lo + hi) / 2;
      }
      lo = hi0;
    }
    return null;
  }

  E = [E[0], E[1] - (t.y0 ?? 0), E[2]];
  const ia = 1 / (t.a * t.a);
  const ib = 1 / (t.b * t.b);
  const A = dir[0] * dir[0] * ia + dir[1] * dir[1] * ib;
  const B = 2 * (E[0] * dir[0] * ia + E[1] * dir[1] * ib);
  const C = E[0] * E[0] * ia + E[1] * E[1] * ib - 1;
  if (A < 1e-12) return C <= 0 ? r0 : null;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const q = Math.sqrt(disc);
  const enter = (-B - q) / (2 * A);
  const exit = (-B + q) / (2 * A);
  if (exit < r0 || enter > r1) return null;
  return Math.max(enter, r0);
}

/**
 * s0028: de dónde sale la cara interna de cada nodo (rotulada en el resumen). 'D/E': la carta; 'E': celda U con la cara
 * del nodo conocido más cercano a ≤12 mm; 'skin': sin cara, acopla sólo por la piel y sin resistencia de pared; 'none':
 * el haz no cruza la piel.
 */
export type S0028WallSource = 'D/E' | 'E' | 'skin' | 'none';

/** La geometría de un nodo en el tronco rígido, a lo largo de su línea desde el elemento. */
interface NodeGeometry {
  /** s0028: D* de la cara interna regional (D/E o E); null sin cara: el nodo acopla sólo por la piel. */
  regionalTarget?: number | null;
  wallSource?: S0028WallSource;
  /** Distancia a la piel (mm; < 0 la cara la hunde); null si la línea no la cruza. */
  rs: number | null;
  /** Distancia a la cara interna de la pared (mm); la de búsqueda si no llega. */
  rW: number;
  /** s0028: espesor de grasa de la pared en el punto de piel del nodo (mm); ausente en la otra persona: la pared no cede. */
  fatMm?: number;
  /** Mayor hueco de los bordes elevacionales de la huella a la piel (mm, por la normal de la piel). */
  gapElevation: number;
}

interface FaceGeometry {
  nodes: NodeGeometry[];
  /** Hundimiento de la cara en la piel rígida (mm): el mayor −hueco de los elementos. */
  penetration: number;
}

function measureFace(frame: ProbeFrame, tr: Transducer, t: Torso, W: number): FaceGeometry {
  const n = PROBE_COMPRESSION.nodes;
  const R = tr.curvatureRadius;
  const halfElev = tr.elevationMm / 2;
  const C = frame.curvatureCenter;
  const el = frame.elevation;
  const nodes: NodeGeometry[] = [];
  let penetration = -Infinity;
  for (let k = 0; k < n; k++) {
    // nodos equiespaciados en σ = sen α (anatomy/compression.ts)
    const s = nodeSin(k, tr.halfSector);
    const c = Math.sqrt(1 - s * s);
    const dir: Vec3 = [
      frame.axial[0] * c + frame.lateral[0] * s,
      frame.axial[1] * c + frame.lateral[1] * s,
      frame.axial[2] * c + frame.lateral[2] * s,
    ];
    const E: Vec3 = [C[0] + dir[0] * R, C[1] + dir[1] * R, C[2] + dir[2] * R];
    const gapE = Math.max(
      skinGap([E[0] + el[0] * halfElev, E[1] + el[1] * halfElev, E[2] + el[2] * halfElev], t),
      skinGap([E[0] - el[0] * halfElev, E[1] - el[1] * halfElev, E[2] - el[2] * halfElev], t),
    );
    penetration = Math.max(penetration, -skinGap(E, t));
    const depthAt = (r: number): number => -torsoDepth([E[0] + dir[0] * r, E[1] + dir[1] * r, E[2] + dir[2] * r], t);
    // A backwards-facing element cannot couple by finding skin behind its
    // transmitter. The negative search interval represents indentation only;
    // it must not turn an outward beam into an internal ultrasound source.
    const rs = dot(dir, frame.skinNormal) >= 0 ? null : skinEntry(E, dir, t, -60, 200);
    if (t.person?.regional) {
      // La piel (EDT) se conoce en todo el dominio: el nodo acopla donde toca piel, sea cual sea la celda de la carta. Su
      // cara interna es la de la carta (D/E) o, en celda U, la E del nodo conocido más cercano a ≤12 mm (rotulada); el
      // cruce la sigue a través de los huecos U con E. Sin cara: sólo piel, sin resistencia de pared.
      const at = (r: number): Vec3 => {
        const radius = R + r;
        return [C[0] + dir[0] * radius, C[1] + dir[1] * radius, C[2] + dir[2] * radius];
      };
      const face = rs === null ? null : t.person.regional.s0028ContactFace(at(rs));
      const crossing =
        rs === null || face === null
          ? null
          : firstRegionalWallCrossing((r) => t.person!.regional!.s0028ContactInside(at(r)), rs, rs + WALL_SEARCH_FACTOR * 80);
      const chart = rs === null || face === null ? undefined : t.person.regional.s0028WallAt(at(rs), t.wallOffsetMm);
      nodes.push({
        rs,
        rW: crossing ?? Infinity,
        fatMm:
          face === null
            ? 0
            : chart?.kind === 'known'
              ? Math.max(0, chart.outerMm - 1.5)
              : CONTACT.fatShareUnknown * (face.interfaceMm + (t.wallOffsetMm ?? 0)),
        gapElevation: gapE,
        regionalTarget: crossing === null || face === null ? null : face.interfaceMm + (t.wallOffsetMm ?? 0) + CONTACT.wallTolMm,
        wallSource: rs === null ? 'none' : crossing === null || face === null ? 'skin' : face.source,
      });
      continue;
    }
    // a lo largo de la línea la pared mide al menos ~W: la búsqueda de su cara interna empieza cerca
    const near = rs === null ? 0 : rs + 0.9 * W;
    const rW =
      rs === null
        ? null
        : depthAt(near) >= W
          ? firstCrossing(depthAt, W, rs, near)
          : firstCrossing(depthAt, W, near, rs + WALL_SEARCH_FACTOR * W);
    nodes.push({ rs, rW: rs === null ? Infinity : (rW ?? rs + WALL_SEARCH_FACTOR * W), gapElevation: gapE });
  }
  return { nodes, penetration };
}

/** Lo que le falta al nodo para apoyar con la pared paralela (mm; ≤ 0: apoya). */
function nodeShortfall(g: NodeGeometry, wallTarget: number): number {
  if (g.rs === null) return Infinity;
  // s0028 sólo piel: sin pared que deba quedar paralela, sólo el gel de los bordes elevacionales
  if (g.regionalTarget === null) return g.gapElevation - CONTACT.gelMm;
  return Math.max(g.rW - (g.regionalTarget ? g.regionalTarget + EDGE_GIVE_MM : wallTarget), g.gapElevation - CONTACT.gelMm);
}

/** Resumen del contacto (para la UI, el banco y las pruebas). */
export interface ContactSummary {
  /** Indentación efectiva (mm, a lo largo del eje de la sonda) que el operador añade a la pose. */
  indentMm: number;
  /** La que haría falta para que apoye toda la cara (mm; Infinity si ninguna basta). */
  neededMm: number;
  /** Tope del hundimiento de la cara en la piel rígida (mm), con lo que apriete el usuario. */
  capacityMm: number;
  /** Hundimiento de la cara en la piel rígida con el marco efectivo (mm). */
  penetrationMm: number;
  /** D*: profundidad (mm) de la cara interna de la pared bajo las líneas que apoyan. */
  wallTargetMm: number;
  /** Por nodo, en el marco efectivo: distancia a la piel y a la cara interna de la pared a lo largo de la línea (mm). */
  skinAlongMm: number[];
  wallAlongMm: number[];
  /** s0028: procedencia de la cara interna de cada nodo (D/E, E, sólo piel o sin piel). Ausente en el modelo por defecto. */
  wallSourceByNode?: S0028WallSource[];
}

/** El contacto de un cuadro: la tabla del campo, el marco efectivo de la sonda (hundida) y el resumen. */
export interface ProbeContact extends ProbeCompression {
  frame: ProbeFrame;
  summary: ContactSummary;
}

/** Contacto, marco efectivo y tabla de compresión de un cuadro, desde la pose. */
export function probeContact(pose: ProbePose, tr: Transducer, t: Torso): ProbeContact {
  const rigidFrame = probeFrame({ ...pose, lift: Math.max(0, pose.lift) }, t, tr);
  const regional = t.person?.regional?.s0028WallAt(rigidFrame.skinPoint, t.wallOffsetMm);
  const W = t.person?.regional ? (regional?.kind === 'known' ? regional.interfaceMm : 0) : compressionPlateMm(t);
  const target = W + CONTACT.wallTolMm;
  // la sonda se hunde a lo largo de su eje (el operador empuja el mango): el plano de imagen no cambia, solo su
  // origen baja por la línea central. Lo que el usuario aprieta (lift < 0) se suma a lo largo del mismo eje (por
  // la normal de la piel, con la sonda inclinada, alejaba la cara y deslizaba el plano fuera de sí mismo)
  const press = Math.max(0, -pose.lift);
  const frameAt = (indent: number): ProbeFrame => {
    const a = rigidFrame.axial;
    const move = (p: Vec3): Vec3 => [p[0] + a[0] * indent, p[1] + a[1] * indent, p[2] + a[2] * indent];
    return { ...rigidFrame, face: move(rigidFrame.face), curvatureCenter: move(rigidFrame.curvatureCenter) };
  };
  const shortfall = (g: FaceGeometry): number => Math.max(...g.nodes.map((n) => nodeShortfall(n, target)));
  // δ: el menor que hace apoyar toda la cara, con el tope de la presión
  const rigid = measureFace(frameAt(0), tr, t, W);
  const capacity = CONTACT.pressMm + CONTACT.pressSoftMm * skinSoftness(pose);
  // también donde ningún nodo tiene pared medida: sin apretón, perder el último apagaba la imagen de golpe (decisión 554)
  const maxIndent = Math.max(0, capacity - Math.max(0, rigid.penetration));
  let q0 = shortfall(rigid);
  let indent = 0;
  let needed = 0;
  let supportingFace = rigid;
  if (q0 > 0) {
    let hi = maxIndent;
    supportingFace = hi > 0 ? measureFace(frameAt(hi), tr, t, W) : rigid;
    let q1 = hi > 0 ? shortfall(supportingFace) : q0;
    if (q1 > 0 || !Number.isFinite(q0)) {
      indent = hi;
      needed = q1 > 0 ? Infinity : hi;
    } else {
      // falsa posición (Illinois) en [lo, hi] con q(lo) > 0 ≥ q(hi); se queda con el extremo que apoya
      let lo = 0;
      let side = 0;
      for (let i = 0; i < PRESS_ITERATIONS && hi - lo > 0.05; i++) {
        const x = Math.min(hi - 0.01, Math.max(lo + 0.01, (lo * q1 - hi * q0) / (q1 - q0)));
        const candidateFace = measureFace(frameAt(x), tr, t, W);
        const qx = shortfall(candidateFace);
        if (qx > 0) {
          lo = x;
          q0 = qx;
          if (side === -1) q1 /= 2;
          side = -1;
        } else {
          hi = x;
          supportingFace = candidateFace;
          q1 = qx;
          if (side === 1) q0 /= 2;
          side = 1;
        }
      }
      indent = hi;
      needed = hi;
    }
  }
  // al levantar la sonda el operador deja de apretar; lo que apriete el usuario, encima
  const supportedIndent = indent;
  indent = indent * (1 - smoothstep(0, CONTACT.releaseMm, pose.lift)) + press;
  const frame = frameAt(indent);
  // El solver ya midió su extremo aceptado y el marco rígido. Reutilizar solo
  // dentro de esta llamada y con la misma indentación; la presión extra y la
  // retirada parcial requieren evaluar su nuevo marco.
  const face = indent === 0 ? rigid : indent === supportedIndent ? supportingFace : measureFace(frame, tr, t, W);
  // s0028: donde la línea roza la pared, el cruce con su cara interna salta varios mm de una línea a la siguiente; el apoyo, no.
  const wallAlong = face.nodes.map((g, k) =>
    g.regionalTarget ? Math.min(...face.nodes.map((h, j) => h.rW + WALL_SLOPE_MM * Math.abs(j - k))) : g.rW,
  );
  let nodes: CompressionNode[] = [];
  const hover: number[] = [];
  const parallel: number[] = [];
  for (const [k, g] of face.nodes.entries()) {
    const localTarget = g.regionalTarget ?? target;
    if (g.rs === null) {
      nodes.push([0, 0, t.person?.regional ? SKIN_ONLY_DEPTH_MM : target]);
      hover.push(0);
      parallel.push(0);
      continue;
    }
    if (g.regionalTarget === null) {
      // s0028 sólo piel (exp-coupling-u-skin): acopla por la piel; sin pared no hay cara que doblar: la piel y el
      // tejido bajo ella se trasladan con la cara y el empuje se apaga bajo la piel (perfil continuo, D > 0)
      const skin = Math.min(0, g.rs);
      nodes.push([skin, skin, SKIN_ONLY_DEPTH_MM]);
      hover.push(1 - smoothstep(CONTACT.gelMm, CONTACT.gelMm + CONTACT.gelRampMm, Math.max(g.rs, g.gapElevation)));
      parallel.push(1);
      continue;
    }
    // la piel hundida llega a la cara; la cara interna de la pared a D* (o a lo que la pared mida a lo largo de la
    // línea: se traslada entera) si el empuje alcanza; si no, el empuje se apaga dentro de la pared
    const s0 = Math.min(0, g.rs);
    const rW = wallAlong[k];
    const T = rW - g.rs;
    // s0028: la grasa cede bajo el elemento y la pared queda más fina; lo de debajo recibe menos empuje (s_D = s₀ + lo cedido ≤ 0)
    const yielded = Math.min(CONTACT.fatYieldShare * -s0, CONTACT.fatYieldMax * (g.fatMm ?? 0));
    const held = Math.min(localTarget, T) - yielded;
    // s0028: la pared pasa de ir paralela a la cara a alejarse de ella con una curva, sin estirarse (D ≤ T si la cara la hunde)
    const bend = t.person?.regional ? Math.max(0, WALL_BEND_MM - Math.abs(rW - held)) : 0;
    const D = Math.min(Math.max(rW, held) + bend ** 2 / (4 * WALL_BEND_MM), rW - s0, localTarget + WALL_FADE_MAX_MM);
    nodes.push([s0, Math.min(0, rW - D), D]);
    hover.push(1 - smoothstep(CONTACT.gelMm, CONTACT.gelMm + CONTACT.gelRampMm, Math.max(g.rs, g.gapElevation)));
    // la pared, respecto de la piel (un hueco de gel la baja entera, sin doblarla)
    parallel.push(1 - smoothstep(localTarget, localTarget + CONTACT.wallRampMm, g.rW - Math.max(0, g.rs)));
  }
  // s0028: la pared es una lámina, y su cara interna no copia los escalones de la piel del TAC de una línea a la siguiente. Tampoco
  // aquí se estira la pared.
  for (let pass = 0; pass < SHEET_PASSES; pass++) {
    const before = nodes.map((node) => node[2]);
    nodes.forEach(([skin, , own], k) => {
      if (!face.nodes[k].regionalTarget) return;
      const beside = (j: number) => (face.nodes[j]?.regionalTarget ? before[j] : own),
        D = Math.min((2 * own + beside(k - 1) + beside(k + 1)) / 4, wallAlong[k] - skin);
      nodes[k] = [skin, Math.min(0, wallAlong[k] - D), D];
    });
  }
  // s0028: los apoyos próximos y las costillas reparten la carga de la pared (`people/s0028/ribCage.ts`, decisión 561).
  nodes = t.person?.regional?.s0028SeatWall(nodes, face.nodes, wallAlong, frame, tr) ?? nodes;
  // La pared paralela, erosionada un nodo: entre un nodo que apoya y otro cuya pared se dobla, la tabla interpolada
  // ya dobla la pared (la cara interna sube 10 mm en 1°); esas líneas no acoplan. Después, un filtro [1 2 1]/4: la
  // transición ocupa ~4 nodos (12 líneas) y lo que se extiende más allá de la erosión queda ≤ 1/8
  const n = parallel.length;
  const at = (v: number[], k: number): number => v[Math.min(n - 1, Math.max(0, k))];
  // Con anatomía regional (decisión 374) acopla todo elemento que toca la piel: su pared lateral se ve de canto bajo una cara
  // hundida varios milímetros, y apagar esas líneas dibujaba una banda negra recta desde la piel en mitad del sector.
  const eroded = hover.map((h, k) => h * (t.person?.regional ? 1 : Math.min(at(parallel, k - 1), parallel[k], at(parallel, k + 1))));
  const contact = eroded.map((c, k) => 0.25 * at(eroded, k - 1) + 0.5 * c + 0.25 * at(eroded, k + 1));
  const rigidNodes = t.person?.regional ? s0028RigidNodes(frame, tr, nodes, t.person) : undefined;
  return {
    center: [frame.curvatureCenter[0], frame.curvatureCenter[1], frame.curvatureCenter[2]],
    radiusMm: tr.curvatureRadius,
    axial: frame.axial,
    lateral: frame.lateral,
    halfAngle: tr.halfSector,
    halfElevationMm: tr.elevationMm / 2,
    plateMm: W,
    nodes,
    // El tramo renal retrasa el perfil detrás de él (σ' = 0 dentro): el alcance crece en su longitud.
    reachMm: compressionReachMm(nodes) + Math.max(0, ...(rigidNodes ?? []).map((r) => r[2])),
    contact,
    ...(rigidNodes ? { rigid: rigidNodes } : {}),
    frame,
    summary: {
      indentMm: indent,
      neededMm: needed,
      capacityMm: capacity + press,
      penetrationMm: face.penetration,
      wallTargetMm: target,
      skinAlongMm: face.nodes.map((g) => g.rs ?? NaN),
      wallAlongMm: face.nodes.map((g) => g.rW),
      ...(t.person?.regional ? { wallSourceByNode: face.nodes.map((g) => g.wallSource ?? 'none') } : {}),
    },
  };
}

/**
 * s0028 (r3): el nodo rígido de cada línea en el marco efectivo (`rigidSpan`). Cada línea comparte el soporte de sus
 * vecinas inmediatas. Una segunda línea a cada lado cubre la entrada oblicua de vértebras y sacro al respirar.
 * `rigidTable` alisa después la tabla entre líneas sin soltar esos huesos.
 */
function s0028RigidNodes(frame: ProbeFrame, tr: Transducer, nodes: readonly CompressionNode[], person: AnatomyPerson): RigidNode[] {
  // Los parámetros que se evalúan en la línea del nodo: los de la B-spline en su σ, no el control.
  const smooth = nodes.map((_, k) => tableAt(nodeSin(k, tr.halfSector), { halfAngle: tr.halfSector, nodes } as ProbeCompression).v);
  const spans = smooth.map((v, k) => {
    const s = nodeSin(k, tr.halfSector),
      c = Math.sqrt(1 - s * s),
      dir = [0, 1, 2].map((i) => frame.axial[i] * c + frame.lateral[i] * s) as Vec3,
      E = [0, 1, 2].map((i) => frame.curvatureCenter[i] + dir[i] * tr.curvatureRadius) as Vec3;
    return person.regional!.s0028RigidSpan(E, dir, v[2] + compressionSpanMm(v[1]) + 120);
  });
  return person.regional!.s0028RigidTable(
    smooth,
    smooth.map((_, k) =>
      [k - 1, k, k + 1]
        .flatMap((j) => spans[j]?.[0] ?? [])
        .concat(spans[k - 2]?.[2] ?? [], spans[k + 2]?.[2] ?? [])
        .sort((x, y) => x - y),
    ),
    spans.map((x) => x[1]),
  );
}

/** Acoplamiento acústico de la línea θ (0–1): el contacto conseguido en su elemento. */
export function contactCoupling(k: ProbeCompression, theta: number): number {
  return nodeInterp(Math.sin(theta), k.halfAngle, k.contact);
}
