import { expect, it } from 'vitest';
import { nodeSin, type CompressionNode } from '../anatomy/compression';
import { CONVEX_C35 as TR } from '../probe/probe';
import { seatOnRibs, type RibHit } from '../anatomy/people/s0028/ribCage';

/**
 * La parrilla costal rígida (decisión 561) sobre una pared sintética: piel plana, cara interna a 32 mm y costillas a 25 mm, con la
 * tabla blanda de antes, que deja la cara interna a la misma distancia de la cara convexa en todas las líneas.
 */
const N = 64,
  R = TR.curvatureRadius,
  sin = Array.from({ length: N }, (_, k) => nodeSin(k, TR.halfSector)),
  cos = sin.map((s) => Math.sqrt(1 - s * s));
/** Distancia por la línea k a la recta de altura y0 (mm bajo el vértice de la cara) y pendiente b. */
const along = (k: number, y0: number, b = 0) => (R + y0) / (cos[k] - b * sin[k]) - R;
// La pared se empuja 8 mm en el centro y 3 a 20° (en la intercostal real, 12 y 3).
const PRESS = 14,
  HELD = 26;
const wall = sin.map((_, k) => along(k, 32 - PRESS)),
  soft = sin.map((_, k): CompressionNode => [Math.min(0, along(k, -PRESS)), Math.min(0, wall[k] - HELD), HELD]);
const seat = (table: CompressionNode[], ribs: readonly RibHit[], inner?: readonly number[]) =>
  seatOnRibs(table, ribs, R, TR.halfSector, inner);
/** Costillas de `width` nodos centradas en cada nodo de `centres`, sobre una recta de pendiente b. */
const cage = (centres: readonly number[], b = 0, width = 10): RibHit[] =>
  sin.map((_, k) => (centres.some((c) => Math.abs(k - c) < width / 2) ? [along(k, 25 - PRESS, b), 1] : null));
/** Dónde se ve, en el plano de la imagen, lo que está a `m` mm por la línea k. */
const seen = (table: readonly CompressionNode[], k: number, m: number) => {
  const [s0, sD, D] = table[k];
  // Material m = r + s(r), con s recta entre la cara y D y constante cerca de D: se despeja r.
  const r = m >= D + sD ? m - sD : (m - s0) / (1 + (sD - s0) / D);
  return [(R + r) * sin[k], (R + r) * cos[k]];
};
/** Pendiente en pantalla de la recta que une los centros de dos costillas tras comprimir. */
const slope = (table: readonly CompressionNode[], ribs: readonly RibHit[], [i, j]: readonly [number, number]) => {
  const [a, b] = [seen(table, i, ribs[i]![0]), seen(table, j, ribs[j]![0])];
  return (b[1] - a[1]) / (b[0] - a[0]);
};

it('sin costilla bajo la cara, con la punta de una flotante o con una cortada a lo largo, la tabla sale igual', () => {
  expect(seat(soft, cage([]))).toEqual(soft);
  expect(seat(soft, cage([32], 0, 4))).toEqual(soft);
  expect(seat(soft, cage([24], 0, 30))).toEqual(soft);
});

it('el tejido sobre una costilla conserva más de la mitad de su espesor, y las dos vecinas bajan juntas', () => {
  // Costillas a 14 mm de la piel y la cara hundida otros 14: la hoja baja más que la pared blanda para no aplastarlo.
  const pair = [22, 42] as const,
    shallow = cage(pair).map((rib, k): RibHit => rib && [along(k, 0), 1]),
    table = seat(soft, shallow);
  shallow.forEach((rib, k) => {
    if (rib) expect(table[k][2] / (table[k][2] + table[k][1] - soft[k][0]), `${k}`).toBeGreaterThan(0.5);
  });
  expect(Math.abs(slope(table, shallow, pair))).toBeLessThan(0.03);
});

it('una costilla que la sonda no empuja no sostiene nada: la hoja entra poco a poco con la presión', () => {
  // La pared quieta (s_D = 0) bajo una piel hundida, como en el borde de la esplenorrenal.
  const loose = soft.map(([s0, , D], k): CompressionNode => [s0, 0, D + soft[k][1]]),
    ribs = cage([50]).map((rib, k): RibHit => rib && [along(k, 0), 1]);
  expect(seat(loose, ribs)).toEqual(loose);
});

it('una costilla que topa con la piel en el borde no se dobla: las dos se inclinan juntas', () => {
  const ribs = cage([34, 57]).map((rib, k): RibHit => rib && [along(k, 0), 1]),
    table = seat(soft, ribs),
    [inner, outer] = [slope(table, ribs, [30, 38]), slope(table, ribs, [53, 61])];
  expect(Math.abs(inner)).toBeLessThan(0.25);
  expect(Math.abs(outer - inner)).toBeLessThan(0.05);
});

it('dos costillas paralelas a la piel siguen paralelas bajo la cara convexa', () => {
  // Una a la izquierda y otra en el centro: con la tabla blanda la hoja se curva con la cara y la recta entre ellas se inclina.
  for (const pair of [
    [14, 34],
    [30, 52],
  ] as const) {
    const ribs = cage(pair),
      seated = seat(soft, ribs);
    expect(Math.abs(slope(soft, ribs, pair)), pair.join('-')).toBeGreaterThan(0.1);
    expect(Math.abs(slope(seated, ribs, pair)), pair.join('-')).toBeLessThan(0.03);
  }
});

it('nivela la inclinación que absorbe el apoyo y deja ver la que pasa de ahí', () => {
  const pair = [16, 48] as const;
  const left = (b: number) => {
    const ribs = cage(pair, b);
    return slope(seat(soft, ribs), ribs, pair);
  };
  expect(Math.abs(left(0.1))).toBeLessThan(0.05);
  // `LEVEL_MAX` es 0,2: de una pendiente de 0,5 quedan a la vista unos 0,3.
  expect(left(0.5)).toBeGreaterThan(0.25);
  expect(left(-0.5)).toBeCloseTo(-left(0.5), 2);
});

/** La cara interna, `mm` más honda más allá de la primera de dos costillas, con el paso repartido en su anchura. */
const deeper = (mm: number, k0: number) => sin.map((_, k) => along(k, 32 - PRESS + mm * Math.min(1, Math.max(0, (k0 + 5 - k) / 10))));

it('una cara interna más honda a un lado cruza la costilla casi a la misma profundidad, y la costilla apenas se mueve', () => {
  const pair = [22, 42] as const,
    ribs = cage(pair),
    inner = deeper(3, pair[0]),
    [before, after] = [seat(soft, ribs), seat(soft, ribs, inner)],
    step = (table: CompressionNode[]) => seen(table, 14, inner[14])[1] - seen(table, 30, inner[30])[1];
  expect(step(before)).toBeGreaterThan(2.5);
  expect(step(after)).toBeLessThan(1.5);
  expect(step(after)).toBeGreaterThan(-0.5);
  ribs.forEach((rib, k) => {
    // La hoja pasa 1,5 mm por encima de la entrada en el hueso: ahí la compresión sigue y lo sube 0,4 mm.
    if (rib) expect(Math.abs(seen(after, k, rib[0])[1] - seen(before, k, rib[0])[1]), `${k}`).toBeLessThan(0.5);
  });
});

it.each([undefined, 0, 6])('sólo empuja, no invierte la pared y no salta al entrar una costilla (cara interna +%s mm)', (mm) => {
  let previous: CompressionNode[] | null = null;
  for (let c = -8; c <= 72; c += 1) {
    const table = seat(soft, cage([c, c + 32]), mm === undefined ? mm : deeper(mm, c));
    table.forEach(([s0, sD, D], k) => {
      expect(s0, `${c} ${k}`).toBe(soft[k][0]);
      expect(sD, `${c} ${k}`).toBeLessThanOrEqual(1e-9);
      expect(sD, `${c} ${k}`).toBeGreaterThanOrEqual(s0 - 1e-9);
      expect(D, `${c} ${k}`).toBeGreaterThan(0);
      if (previous) expect(Math.abs(sD - previous[k][1]), `${c} ${k}`).toBeLessThan(5);
    });
    previous = table;
  }
});

it('más allá de las costillas la pared se dobla en curva, sin esquina', () => {
  // Cambio de pendiente de la cara interna de una línea a la siguiente. Con el paso seco de la hoja a la piel, 0,6–0,7 mm; ahora, 0,3.
  for (const pair of [
    [14, 34],
    [30, 52],
  ] as const) {
    const table = seat(soft, cage(pair));
    const bends = table.slice(2).map(([, sD], k) => Math.abs(sD - 2 * table[k + 1][1] + table[k][1]));
    expect(Math.max(...bends), pair.join('-')).toBeLessThan(0.4);
  }
});
