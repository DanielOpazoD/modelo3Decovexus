/**
 * Pirámides renales de s0028 (decisión 564): conos redondeados con la punta (papila) junto al seno y la base convexa, paralela a la
 * cápsula, bajo `CORTEX_MM` de corteza. Las del umbral del TAC eran bloques grandes que se leían como un quiste o una dilatación.
 *
 * Medidas de un adulto sano (decisiones 68 y 87): corteza de 7–10 mm, papila de unos 4 mm y al menos 2 mm de columna entre vecinas.
 * Cada pirámide se ensancha hasta la columna que la separa de la siguiente, así que todas juntas son la sexta parte del parénquima (en
 * una persona, de un quinto a un tercio; más no cabe con esta corteza y sin fundir dos vecinas). Los vasos interlobares no se mueven:
 * el reparto los deja en las columnas, y donde uno roza una pirámide es ella la que se aparta.
 */
import { add, dot, length, normalize, scale, sub, type Vec3 } from '../../src/core/vec3';

/** Corteza (mm) entre la cápsula y la base: algo menos que en el adulto, para que quepa la médula. El borde rotulado no baja de 6. */
const CORTEX_MM = 6.5;
/** Radio (mm) de la papila, que asoma al seno, y el mayor de la base, sin vecinas. */
const PAPILLA_MM = 2;
const BASE_MM = 10;
/** Ancho (mm) de la columna de corteza entre dos pirámides. */
const COLUMN_MM = 2.75;
/** Separación (mm) entre una pirámide y la pared de un vaso, y la menor hasta su eje: la imagen lo pinta al menos así de ancho. */
const VESSEL_MM = 0.75;
const VESSEL_CORE_MM = 1.5;
/** Largo (mm) admitido, de la papila a la base. */
const HEIGHT_MM = [6, 20] as const;
/** Pirámides de cada riñón (un adulto tiene de 8 a 18). */
const COUNT = 17;
/** Lo que pesa de más, en el reparto, lo que cae en el plano largo del riñón (el que se busca al explorar), y su semiancho (mm). */
const PLANE_WEIGHT = 0.6;
const PLANE_MM = 7;
/** Lo que resta al reparto cada milímetro de vaso que queda un milímetro dentro de una pirámide (en puntos de la rejilla). */
const VESSEL_WEIGHT = 2;
/** Radio (mm) de las esquinas y del promedio que alisa el borde. */
const ROUND_MM = 1.5;

interface Pyramid {
  /** Papila, en el borde del seno, y centro de la base. */
  readonly tip: Vec3;
  readonly base: Vec3;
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
 * reparto es determinista: las siembra de una en una donde más médula ganan y después recoloca cada una, con las demás quietas, mientras
 * el total mejore.
 */
export function renalPyramids(
  depth: (p: Vec3) => number,
  sinus: (p: Vec3) => number,
  nodes: readonly Vec3[],
  vessels: VesselSamples,
  plane: { readonly center: Vec3; readonly normal: Vec3 },
): { distance: (p: Vec3) => number } {
  const gradient = (f: (p: Vec3) => number, p: Vec3): Vec3 =>
    normalize(
      [0, 1, 2].map(
        (a) => f(p.map((v, i) => v + (i === a ? 1.5 : 0)) as Vec3) - f(p.map((v, i) => v - (i === a ? 1.5 : 0)) as Vec3),
      ) as unknown as Vec3,
    );
  /** Altura de un punto en la zona medular: 0 en el seno y 1 bajo la corteza, siga por donde siga la pirámide. */
  const heightAt = (p: Vec3) => {
    const s = Math.max(sinus(p), 0);
    return s / Math.max(s + depth(p) - CORTEX_MM, 1e-3);
  };
  const radius = (height: number) => PAPILLA_MM + (BASE_MM - PAPILLA_MM) * height;
  /** Distancia (mm) al eje de la pirámide, a la misma altura. */
  const aside = (c: Pyramid, p: Vec3, height: number) =>
    length(p.map((v, a) => v - c.tip[a] - height * (c.base[a] - c.tip[a])) as unknown as Vec3);

  const candidates: Pyramid[] = [];
  for (const base of nodes) {
    if (Math.abs(depth(base) - CORTEX_MM - 0.75) > 0.75) continue;
    const tall = sinus(base) + 0.75;
    if (tall < HEIGHT_MM[0] || tall > HEIGHT_MM[1]) continue;
    let tip = base;
    for (let n = 0; n < 60 && sinus(tip) > 0.25; n++) tip = add(tip, scale(gradient(sinus, tip), -0.5));
    // Hacia la cápsula y lejos del seno: donde las dos direcciones discrepan (la boca del hilio) no hay pirámide.
    if (sinus(tip) > 0.5 || dot(gradient(depth, base), normalize(sub(tip, base))) < 0.55) continue;
    candidates.push({ tip, base });
  }

  // El reparto: los puntos de la zona medular suman, más cerca del plano largo; los de los vasos restan lo que entran.
  const point = (p: Vec3, weight: number) => ({ p, height: heightAt(p), weight });
  const points = [
    ...nodes
      .filter((p, i) => i % 2 === 0 && depth(p) > CORTEX_MM)
      .map((p) => point(p, 1 + PLANE_WEIGHT * Math.exp(-((dot(sub(p, plane.center), plane.normal) / PLANE_MM) ** 2)))),
    ...vessels.filter(([v]) => depth(v) > CORTEX_MM - 1 && sinus(v) > 0.5).map(([v]) => point(v, -VESSEL_WEIGHT)),
  ];
  const reach = candidates.map((c) => Float32Array.from(points, (q) => aside(c, q.p, q.height)));
  const FAR = 99;
  /** Las dos pirámides más cercanas a cada punto, sin contar la `skip`. */
  const nearestTwo = (set: readonly number[], skip: number) => {
    const first = new Float32Array(points.length).fill(FAR),
      second = first.slice();
    set.forEach((c, k) => {
      if (k === skip) return;
      reach[c].forEach((x, i) => {
        if (x < first[i]) [first[i], second[i]] = [x, first[i]];
        else if (x < second[i]) second[i] = x;
      });
    });
    return [first, second] as const;
  };
  const chosen: number[] = [];
  let total = 0;
  /** Pone la pirámide `k` donde el total es mayor, a no más de `near` mm de donde estaba. */
  const place = (k: number, near: number) => {
    const [first, second] = nearestTwo(chosen, k),
      from = chosen[k];
    total = -Infinity;
    candidates.forEach((c, j) => {
      if (from !== undefined && length(sub(c.base, candidates[from].base)) > near) return;
      let sum = 0;
      points.forEach(({ height, weight }, i) => {
        const x = reach[j][i],
          a = Math.min(first[i], x),
          b = x < first[i] ? first[i] : Math.min(second[i], x),
          inside = Math.min(radius(height) - a, (b - a - COLUMN_MM) / 2);
        if (inside > 0) sum += weight > 0 ? weight : weight * Math.min(inside, 4);
      });
      if (sum > total) [total, chosen[k]] = [sum, j];
    });
  };
  while (chosen.length < COUNT) place(chosen.length, Infinity);
  for (let sweep = 0; sweep < 20; sweep++) {
    const before = total;
    for (let k = 0; k < COUNT; k++) place(k, sweep < 3 ? Infinity : 8);
    if (total - before < 1) break;
  }
  const pyramids = chosen.map((j) => candidates[j]);

  const sharp = (p: Vec3) => {
    const height = heightAt(p);
    let a = FAR,
      b = FAR;
    for (const c of pyramids) {
      const x = aside(c, p, height);
      if (x < a) [a, b] = [x, a];
      else if (x < b) b = x;
    }
    return smax(smax(a - radius(height), (COLUMN_MM - b + a) / 2), CORTEX_MM - depth(p));
  };
  return {
    distance: (p) => {
      if (depth(p) < CORTEX_MM - 2) return 16;
      // Promedio con los seis vecinos: el borde rotulado queda liso y la pirámide, de una pieza.
      let sum = sharp(p);
      for (let a = 0; a < 3; a++)
        for (const s of [-ROUND_MM, ROUND_MM]) sum += Math.min(sharp(p.map((v, i) => v + (i === a ? s : 0)) as unknown as Vec3), 4);
      const clear = vessels.reduce((m, [v, r]) => Math.min(m, length(sub(p, v)) - Math.max(r + VESSEL_MM, VESSEL_CORE_MM)), 16);
      return Math.max(sum / 7, -clear, CORTEX_MM - 0.5 - depth(p), 0.5 - sinus(p));
    },
  };
}
