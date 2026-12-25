/**
 * Pirámides renales de s0028 (decisión 564): conos redondeados con la punta (papila) junto al seno y la base convexa, paralela a la
 * cápsula, bajo `CORTEX_MM` de corteza. Las del umbral del TAC eran bloques grandes que se leían como un quiste o una dilatación.
 *
 * Medidas de un adulto sano (decisiones 68 y 87): corteza de 7–10 mm, base de 10–15 mm de ancho, papila de unos 4 y al menos 2 mm de
 * columna entre vecinas. Los vasos interlobares no se mueven: cada pirámide ocupa el hueco que ellos dejan, así que van por las columnas,
 * y de ese hueco sale su tamaño, desigual como en un riñón real.
 */
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../../src/core/vec3';

const CORTEX_MM = 7;
/** Radio (mm) de la papila, que asoma al seno, y de la base, menor y mayor. */
const PAPILLA_MM = 2.25;
const BASE_MM = [4.5, 6.5] as const;
/** Separación (mm) mínima entre dos pirámides y entre una pirámide y la pared de un vaso. */
const COLUMN_MM = 2.5;
const VESSEL_MM = 0.5;
/** Largo (mm) admitido, de la papila a la base. */
const HEIGHT_MM = [6, 15] as const;
/** Pirámides de un riñón, como mucho. */
const MOST = 18;
/** Lo que resta al tamaño de una pirámide cada mm que se aparta del plano largo, al elegir la siguiente. */
const PLANE_WEIGHT = 0.15;
/** Radio (mm) de las esquinas. */
const ROUND_MM = 1.5;

interface Pyramid {
  /** Papila, base y dirección; radio de la base. */
  readonly tip: Vec3;
  readonly base: Vec3;
  readonly axis: Vec3;
  readonly height: number;
  readonly radius: number;
}
/** Distancia con signo (mm) al cono, sin contar su base, que la corta la profundidad bajo la cápsula. */
function coneDistance(p: Vec3, c: Pick<Pyramid, 'tip' | 'axis' | 'height' | 'radius'>): number {
  const q = sub(p, c.tip),
    s = dot(q, c.axis),
    slope = (c.radius - PAPILLA_MM) / c.height,
    radial = length(sub(q, scale(c.axis, s))) - (PAPILLA_MM + slope * Math.max(s, 0));
  return Math.max(radial / Math.hypot(1, slope), -1 - s);
}
const smax = (a: number, b: number) => {
  const h = Math.max(ROUND_MM - Math.abs(a - b), 0) / ROUND_MM;
  return Math.max(a, b) + (h * h * ROUND_MM) / 4;
};
/** Los puntos de los vasos cada milímetro, con su radio. */
export type VesselSamples = readonly (readonly [Vec3, number])[];

/**
 * `depth`: mm bajo la cápsula; `sinus`: mm al seno (negativo dentro); `nodes`: los puntos de la rejilla del riñón. Devuelve la distancia con
 * signo a la pirámide más cercana y las pirámides. `plane`: el plano largo del riñón, por su eje y el hilio. El
 * reparto es voraz y determinista: siempre la mayor que cabe.
 */
export function renalPyramids(
  depth: (p: Vec3) => number,
  sinus: (p: Vec3) => number,
  nodes: readonly Vec3[],
  vessels: VesselSamples,
  plane: { readonly center: Vec3; readonly normal: Vec3 },
): { distance: (p: Vec3) => number; pyramids: readonly Pyramid[] } {
  const gradient = (f: (p: Vec3) => number, p: Vec3): Vec3 =>
    normalize(
      [0, 1, 2].map(
        (a) => f(p.map((v, i) => v + (i === a ? 1.5 : 0)) as Vec3) - f(p.map((v, i) => v - (i === a ? 1.5 : 0)) as Vec3),
      ) as unknown as Vec3,
    );
  const candidates: Pyramid[] = [];
  for (const tip of nodes) {
    if (Math.abs(sinus(tip) - 0.5) > 0.75) continue;
    const out = gradient(depth, tip),
      away = gradient(sinus, tip);
    // Hacia la cápsula y lejos del seno: donde las dos direcciones discrepan (la boca del hilio) no hay pirámide.
    if (dot(out, away) > -0.2) continue;
    const straight = normalize(sub(scale(away, 1), scale(out, 1))),
      side = normalize(cross(straight, Math.abs(straight[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0])),
      other = cross(straight, side);
    for (const [a, b] of [
      [0, 0],
      [0.3, 0],
      [-0.3, 0],
      [0, 0.3],
      [0, -0.3],
    ]) {
      const axis = normalize(add(straight, add(scale(side, a), scale(other, b))));
      let height = 0;
      while (height < HEIGHT_MM[1] + 1 && depth(add(tip, scale(axis, height))) > CORTEX_MM) height += 0.5;
      if (height < HEIGHT_MM[0] || height > HEIGHT_MM[1]) continue;
      candidates.push({ tip, axis, height, base: add(tip, scale(axis, height)), radius: 0 });
    }
  }
  /** El mayor radio de base con que `c` no toca ningún vaso ni las pirámides puestas. */
  const placed: Pyramid[] = [];
  const room = (c: Pyramid): number => {
    let radius = Math.min(BASE_MM[1], 0.75 * c.height + 2);
    for (const p of placed) {
      // Dos conos vecinos: se comparan a alturas iguales, papila, mitad y base.
      for (const t of [0, 0.5, 1]) {
        const at = (x: Pyramid) => add(x.tip, scale(x.axis, t * x.height)),
          gap = length(sub(at(c), at(p))) - COLUMN_MM - (PAPILLA_MM + (p.radius - PAPILLA_MM) * t);
        if (t === 0) {
          if (gap < PAPILLA_MM) return 0;
        } else radius = Math.min(radius, PAPILLA_MM + (gap - PAPILLA_MM) / t);
      }
    }
    if (radius < BASE_MM[0]) return 0;
    for (const [v, r] of vessels) {
      if (length(sub(v, c.tip)) > c.height + 14) continue;
      while (radius >= BASE_MM[0] && depth(v) > CORTEX_MM - r - VESSEL_MM && coneDistance(v, { ...c, radius }) < r + VESSEL_MM)
        radius -= 0.25;
      if (radius < BASE_MM[0]) return 0;
    }
    return radius;
  };
  let open = candidates;
  while (placed.length < MOST) {
    let best: Pyramid | null = null,
      score = -Infinity;
    const next: Pyramid[] = [];
    for (const c of open) {
      const radius = room(c);
      if (!radius) continue;
      next.push(c);
      // Primero las que caen en el plano largo del riñón, el que se busca en la exploración; a igual tamaño, junto a una ya puesta.
      const near = placed.reduce((m, p) => Math.min(m, length(sub(p.base, c.base))), 60),
        aside = Math.abs(dot(sub(c.base, plane.center), plane.normal));
      const value = radius - 0.02 * near - PLANE_WEIGHT * aside;
      if (!best || value > score) [best, score] = [{ ...c, radius }, value];
    }
    if (!best) break;
    placed.push(best);
    open = next;
  }
  return {
    pyramids: placed,
    distance: (p) => {
      let d = 16;
      for (const c of placed) if (length(sub(p, c.tip)) < c.height + c.radius + 8) d = Math.min(d, coneDistance(p, c));
      return smax(d, CORTEX_MM - depth(p));
    },
  };
}
