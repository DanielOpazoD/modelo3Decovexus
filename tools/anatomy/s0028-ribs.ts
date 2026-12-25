/**
 * Costillas de s0028 idealizadas (decisión 561). La máscara del TAC las guarda con el vóxel de 1,5 mm como borde: su sección, de 5 × 12
 * mm, salía en hexágonos distintos de un corte a otro y la cortical, en dos o tres trazos con escalones. Aquí cada costilla es una
 * elipse que recorre su propio eje: el eje, el alto y el grosor salen del TAC y se alisan a lo largo de la costilla, y su cara ancha
 * sigue la superficie de la parrilla, de la costilla de arriba a la de abajo, para que dos vecinas miren al mismo lado. La cabeza, el
 * cuello y el ángulo, junto a la columna, conservan su forma.
 *
 *   node --import tsx tools/anatomy/s0028-ribs.ts original.gz [--write]
 *
 * `original.gz` es el atlas torácico de antes, fijado por su hash para no idealizar dos veces: `git cat-file blob
 * c91694b3:src/anatomy/s0028/thoracic-direct.gzip.bin`. De él salen las costillas; en el atlas del árbol solo se escriben sus vóxeles,
 * y las vértebras, el esternón y los demás campos quedan como estén. Después se regeneran las mallas (`build-s0028-surfaces.ts`).
 */
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { HALF, toHalf } from '../../src/anatomy/halfFloat';
import { clamp, smoothstep, type Vec3 } from '../../src/core/vec3';
import { distanceTo, packAtlas, readAtlas, sha, storedDistance, type Grid } from './s0028-atlas-file';

const INPUT_RAW_SHA256 = 'bcd97f9ec40efb45344ea331f7883a23105509efc5be53f9de68023504813845';
/** Paso (mm) del eje y desviación (mm) con que se alisan su trazado y su sección a lo largo de la costilla. */
const STEP_MM = 3,
  AXIS_SIGMA_MM = 9,
  SECTION_SIGMA_MM = 24;
/** Grosor sobre alto de la sección: el de estas costillas en la línea axilar (0,37–0,55 en el TAC). */
const THICKNESS = 0.45;
/** Semialto (mm): el medido, acercado a medias al de una costilla media, para que las vecinas se parezcan. */
const HEIGHT_MM = 5.9,
  OWN_HEIGHT = 0.5;
/** Junto a la columna manda el TAC; la elipse entra entre estas distancias (mm) desde el extremo posterior. */
const NECK_MM = [34, 54] as const;
/** Redondeo del extremo anterior (mm). */
const TIP_MM = 6,
  TIP_EXTRA_MM = 4;
/**
 * Más lejos que esto (mm) de una costilla el campo vale 16, el tope con que «no está cerca»: ahí nadie lee la distancia (la cortical y su
 * curvatura miran hasta 6 mm del borde y el disco intervertebral, hasta 7) y guardarla solo engorda la descarga.
 */
const FAR_MM = 10;
/** Cerca del borde se guarda a 1/32 mm: con el octavo de los demás campos la cara plana de la cortical ondulaba hasta 9°. */
const stored = (d: number) => (Math.abs(d) < 3 ? toHalf(Math.round(d * 32) / 32 || 1 / 32) : storedDistance(d > FAR_MM ? 16 : d));

const field = B.fields.find((f) => f.name === 'thoracicBone')!;
const mm = field.pitchMm;
const [W, H] = B.thoracic.textureDimensions;
const N = field.dimensions as unknown as Grid;
const source = readAtlas(process.argv[2]);
if (sha(source) !== INPUT_RAW_SHA256) throw new Error('Este paso parte del atlas torácico original');
const wordsOf = (raw: Uint8Array) => new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
const words = wordsOf(source);
const word = (c: number) => {
  const i = c % N[0],
    j = Math.floor(c / N[0]) % N[1],
    k = Math.floor(c / (N[0] * N[1]));
  return 2 * ((k + field.offset[2]) * W * H + (j + field.offset[1]) * W + i + field.offset[0]);
};
const place = (c: number): Vec3 => [
  field.originMm[0] + mm * (c % N[0]),
  field.originMm[1] + mm * (Math.floor(c / N[0]) % N[1]),
  field.originMm[2] + mm * Math.floor(c / (N[0] * N[1])),
];
const total = N[0] * N[1] * N[2];
const old = Float64Array.from({ length: total }, (_, c) => HALF[words[word(c)]]);
const label = Uint8Array.from({ length: total }, (_, c) => HALF[words[word(c) + 1]]);
const isRib = (l: number) => l >= 1 && l <= 24;

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const inner = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const crossed = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Distancia (mm) por dentro de la costilla desde `start`, de vóxel en vóxel (Dijkstra por cubos de medio milímetro). */
function alongRib(cells: readonly number[], start: number): Map<number, number> {
  const inside = new Set(cells),
    reach = new Map([[start, 0]]),
    buckets: number[][] = [[start]];
  for (let b = 0; b < buckets.length; b++)
    for (const c of buckets[b] ?? []) {
      const here = reach.get(c)!;
      if (Math.floor(here * 2) !== b) continue;
      for (let dk = -1; dk <= 1; dk++)
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const next = c + (dk * N[1] + dj) * N[0] + di,
              d = here + mm * Math.hypot(di, dj, dk);
            if (next === c || !inside.has(next) || d >= (reach.get(next) ?? Infinity) - 1e-9) continue;
            reach.set(next, d);
            (buckets[Math.floor(d * 2)] ??= []).push(next);
          }
    }
  return reach;
}

/** Media gaussiana de una serie a lo largo del eje, con los extremos prolongados en línea recta. */
function along(values: readonly number[], sigmaMm: number): number[] {
  const n = values.length,
    s = sigmaMm / STEP_MM,
    reach = Math.ceil(3 * s);
  const at = (i: number) =>
    i < 0 ? 2 * values[0] - values[Math.min(n - 1, -i)] : i >= n ? 2 * values[n - 1] - values[Math.max(0, 2 * n - 2 - i)] : values[i];
  return values.map((_, i) => {
    let sum = 0,
      weight = 0;
    for (let o = -reach; o <= reach; o++) {
      const w = Math.exp(-0.5 * (o / s) ** 2);
      sum += w * at(i + o);
      weight += w;
    }
    return sum / weight;
  });
}

interface RibStation {
  p: Vec3;
  /** Tangente, dirección del alto y dirección del grosor. */
  t: Vec3;
  high: Vec3;
  thick: Vec3;
  /** Semialto y semigrosor (mm) y distancia al extremo posterior (mm). */
  a: number;
  b: number;
  s: number;
}

const tangents = (p: readonly Vec3[]) => p.map((_, i) => unit(minus(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)])));
/** Hacia fuera del cuerpo, perpendicular al eje: la referencia del giro de la sección. */
const outward = (p: Vec3, t: Vec3): Vec3 => {
  const r: Vec3 = [p[0], p[1], 0],
    k = inner(r, t);
  return unit([r[0] - k * t[0], r[1] - k * t[1], r[2] - k * t[2]]);
};

/** Eje y sección de una costilla, medidos en su máscara y alisados a lo largo de ella. */
function ribAxis(cells: readonly number[]): RibStation[] {
  // Extremo posterior: el vóxel de la mitad posterior más cercano a la línea media.
  const back = cells.filter((c) => place(c)[1] < -10),
    start = back.reduce((m, c) => (Math.abs(place(c)[0]) < Math.abs(place(m)[0]) ? c : m), back[0]);
  const reach = alongRib(cells, start),
    points = cells.filter((c) => reach.has(c)).map((c) => ({ p: place(c), s: reach.get(c)! })),
    length = Math.max(...points.map((q) => q.s));
  let axis: Vec3[] = [];
  for (let s = 0; s < length; s += STEP_MM) {
    const slab = points.filter((q) => Math.abs(q.s - s) < STEP_MM);
    if (slab.length) axis.push([0, 1, 2].map((k) => slab.reduce((m, q) => m + q.p[k], 0) / slab.length) as Vec3);
  }
  /** Los vóxeles de la rodaja perpendicular al eje en la estación i, con su peso. */
  const slice = (i: number, t: Vec3) =>
    points.flatMap(({ p }) => {
      const d = minus(p, axis[i]),
        u = inner(d, t);
      return Math.abs(u) > 4 || Math.hypot(...d) > 15 ? [] : [{ d: minus(d, [u * t[0], u * t[1], u * t[2]]), w: 1 - Math.abs(u) / 4 }];
    });
  for (let pass = 0; pass < 4; pass++) {
    const t = tangents(axis);
    const centred = axis.map((p, i): Vec3 => {
      const q = slice(i, t[i]),
        w = q.reduce((m, x) => m + x.w, 0);
      return w ? (p.map((v, k) => v + q.reduce((m, x) => m + x.w * x.d[k], 0) / w) as Vec3) : p;
    });
    const smooth = [0, 1, 2].map((k) =>
      along(
        centred.map((p) => p[k]),
        pass < 3 ? 4 : AXIS_SIGMA_MM,
      ),
    );
    axis = axis.map((_, i) => [smooth[0][i], smooth[1][i], smooth[2][i]]);
  }
  // Las rodajas acaban antes que la punta: el eje sigue recto lo que falta.
  const tipward = tangents(axis)[axis.length - 1];
  axis.push(axis[axis.length - 1].map((v, k) => v + TIP_EXTRA_MM * tipward[k]) as Vec3);
  const t = tangents(axis);
  // Momentos de segundo orden de cada rodaja; una elipse maciza tiene varianza a²/4, y el vóxel añade mm²/12.
  const section = axis.map((p, i) => {
    const e1 = outward(p, t[i]),
      e2 = crossed(t[i], e1),
      q = slice(i, t[i]);
    let w = 0,
      uu = 0,
      vv = 0,
      uv = 0;
    for (const x of q) {
      const u = inner(x.d, e1),
        v = inner(x.d, e2);
      w += x.w;
      uu += x.w * u * u;
      vv += x.w * v * v;
      uv += x.w * u * v;
    }
    const mean = (uu + vv) / (2 * w) - mm ** 2 / 12,
      half = Math.hypot((uu - vv) / (2 * w), uv / w),
      turn = Math.atan2(2 * uv, uu - vv);
    return { height: 2 * Math.sqrt(Math.max(1, mean + half)), c: Math.cos(turn), n: Math.sin(turn) };
  });
  // Los extremos de la máscara acaban en punta de vóxel: la altura del último tramo es la del que le precede.
  const usable = (i: number) => Math.min(axis.length - 6, Math.max(0, i));
  const height = along(
      section.map((_, i) => section[usable(i)].height),
      SECTION_SIGMA_MM,
    ),
    c = along(
      section.map((_, i) => section[usable(i)].c),
      SECTION_SIGMA_MM,
    ),
    n = along(
      section.map((_, i) => section[usable(i)].n),
      SECTION_SIGMA_MM,
    );
  let s = 0;
  return axis.map((p, i) => {
    if (i) s += Math.hypot(...minus(p, axis[i - 1]));
    const e1 = outward(p, t[i]),
      e2 = crossed(t[i], e1),
      turn = 0.5 * Math.atan2(n[i], c[i]),
      a = OWN_HEIGHT * height[i] + (1 - OWN_HEIGHT) * HEIGHT_MM;
    const mixed = (x: number, y: number): Vec3 => [x * e1[0] + y * e2[0], x * e1[1] + y * e2[1], x * e1[2] + y * e2[2]];
    return {
      p,
      t: t[i],
      high: mixed(Math.cos(turn), Math.sin(turn)),
      thick: mixed(-Math.sin(turn), Math.cos(turn)),
      a,
      b: THICKNESS * a,
      s,
    };
  });
}

/** Distancia con signo a una elipse de semiejes a, b (proyección iterada sobre su borde). */
function ellipseDistance(x: number, y: number, a: number, b: number): number {
  const px = Math.abs(x),
    py = Math.abs(y);
  let cx = Math.SQRT1_2,
    cy = Math.SQRT1_2;
  for (let i = 0; i < 6; i++) {
    const ex = ((a * a - b * b) * cx ** 3) / a,
      ey = ((b * b - a * a) * cy ** 3) / b,
      rx = a * cx - ex,
      ry = b * cy - ey,
      qx = px - ex,
      qy = py - ey,
      ratio = Math.hypot(rx, ry) / Math.max(1e-9, Math.hypot(qx, qy));
    cx = clamp((qx * ratio + ex) / a, 0, 1);
    cy = clamp((qy * ratio + ey) / b, 0, 1);
    const l = Math.hypot(cx, cy);
    cx /= l;
    cy /= l;
  }
  const inside = (px / a) ** 2 + (py / b) ** 2 < 1;
  return (inside ? -1 : 1) * Math.hypot(px - a * cx, py - b * cy);
}

/** Distancia con signo de un punto a la costilla ideal y lugar (mm desde atrás) de su estación más cercana. */
function ribDistance(p: Vec3, axis: readonly RibStation[]): { d: number; s: number } {
  let best = 0,
    least = Infinity;
  axis.forEach((q, i) => {
    const d = Math.hypot(...minus(p, q.p));
    if (d < least) {
      least = d;
      best = i;
    }
  });
  // Tramo contiguo en que cae la proyección: la estación se interpola y no deja facetas.
  const ahead = inner(minus(p, axis[best].p), axis[best].t) >= 0,
    i = clamp(ahead ? best : best - 1, 0, axis.length - 2),
    q0 = axis[i],
    q1 = axis[i + 1],
    v = minus(q1.p, q0.p),
    f = inner(minus(p, q0.p), v) / inner(v, v),
    g = clamp(f, 0, 1);
  const blend = (x: Vec3, y: Vec3): Vec3 => [x[0] + g * (y[0] - x[0]), x[1] + g * (y[1] - x[1]), x[2] + g * (y[2] - x[2])];
  const centre = blend(q0.p, q1.p),
    t = unit(blend(q0.t, q1.t)),
    high = blend(q0.high, q1.high),
    d = minus(p, centre),
    past = f > 1 ? inner(d, t) : 0,
    k = inner(high, t),
    up = unit([high[0] - k * t[0], high[1] - k * t[1], high[2] - k * t[2]]),
    side = crossed(t, up),
    s = q0.s + g * (q1.s - q0.s),
    end = axis[axis.length - 1].s,
    tip = Math.sqrt(Math.max(0.02, 1 - clamp((s + TIP_MM - end) / TIP_MM, 0, 1) ** 2)),
    a = tip * (q0.a + g * (q1.a - q0.a)),
    b = tip * (q0.b + g * (q1.b - q0.b)),
    flat = ellipseDistance(inner(d, up), inner(d, side), a, b);
  return { d: past > 0 ? Math.hypot(Math.max(0, flat), past) : flat, s };
}

const ribs = Array.from({ length: 24 }, (_, r) => {
  const cells: number[] = [];
  for (let c = 0; c < total; c++) if (label[c] === r + 1 && old[c] < 0) cells.push(c);
  return { label: r + 1, cells, axis: ribAxis(cells) };
});
// La cara ancha sigue la parrilla: su alto va de la costilla vecina de abajo a la de arriba, perpendicular al eje.
const middle = (rib: (typeof ribs)[number], k: number) => rib.axis.reduce((m, q) => m + q.p[k], 0) / rib.axis.length;
for (const side of [-1, 1]) {
  const cage = ribs.filter((r) => middle(r, 0) * side > 0).sort((r, q) => middle(q, 2) - middle(r, 2));
  const axes = cage.map((r) => r.axis.map((q) => q.p));
  const nearest = (axis: readonly Vec3[], p: Vec3) =>
    axis.reduce((m, q) => (Math.hypot(...minus(q, p)) < Math.hypot(...minus(m, p)) ? q : m), axis[0]);
  cage.forEach((rib, i) => {
    const angles = rib.axis.map((q) => {
      const v = minus(nearest(axes[Math.max(0, i - 1)], q.p), nearest(axes[Math.min(axes.length - 1, i + 1)], q.p)),
        [x, y] = [inner(v, q.high), inner(v, q.thick)];
      return Math.atan(y / x);
    });
    const roll = along(angles, SECTION_SIGMA_MM);
    rib.axis.forEach((q, j) => {
      const turn = roll[j],
        turned = (a: Vec3, b: Vec3, x: number, y: number) => [0, 1, 2].map((k) => x * a[k] + y * b[k]) as Vec3;
      [q.high, q.thick] = [
        turned(q.high, q.thick, Math.cos(turn), Math.sin(turn)),
        turned(q.high, q.thick, -Math.sin(turn), Math.cos(turn)),
      ];
    });
  });
}
// Lo que no es costilla: la distancia euclídea a su máscara.
const others = distanceTo(
  Uint8Array.from(old, (d, c) => (d < 0 && !isRib(label[c]) ? 1 : 0)),
  N,
  mm,
);
// La máscara de las costillas con signo: su borde queda a medio vóxel del centro, por fuera y por dentro.
const inRibs = Uint8Array.from(old, (d, c) => (d < 0 && isRib(label[c]) ? 1 : 0)),
  ribsAway = distanceTo(inRibs, N, mm),
  ribsDeep = distanceTo(
    inRibs.map((v) => 1 - v),
    N,
    mm,
  ),
  toRibs = (c: number) => (inRibs[c] ? mm / 2 - ribsDeep[c] : ribsAway[c] - mm / 2);
const next = others.map((d) => d - mm / 2);
let worst = 0,
  sum = 0,
  count = 0,
  loose = 0;
for (const rib of ribs) {
  const near = new Uint8Array(total);
  // La máscara propia y su eje deciden qué vóxeles puede tocar esta costilla.
  const margin = Math.ceil(FAR_MM / mm) + 1;
  for (const c of rib.cells) {
    const i = c % N[0],
      j = Math.floor(c / N[0]) % N[1],
      k = Math.floor(c / (N[0] * N[1]));
    for (let kk = Math.max(0, k - margin); kk <= Math.min(N[2] - 1, k + margin); kk++)
      for (let jj = Math.max(0, j - margin); jj <= Math.min(N[1] - 1, j + margin); jj++)
        near.fill(1, (kk * N[1] + jj) * N[0] + Math.max(0, i - margin), (kk * N[1] + jj) * N[0] + Math.min(N[0] - 1, i + margin) + 1);
  }
  const mask = new Uint8Array(total);
  for (const c of rib.cells) mask[c] = 1;
  for (let c = 0; c < total; c++) {
    if (!near[c]) continue;
    const nearest = ribDistance(place(c), rib.axis),
      s = nearest.s,
      // La elipse no sale de la máscara del TAC (su borde, a medio vóxel del centro): ninguna línea que antes pasaba junto a una
      // costilla queda ahora tapada, ni su punta entra en un plano que no la cortaba.
      d = Math.max(nearest.d, toRibs(c)),
      ideal = smoothstep(NECK_MM[0], NECK_MM[1], s);
    // Cerca de la columna, el campo del TAC de esta costilla (donde ella era el hueso más cercano).
    const own = label[c] === rib.label ? old[c] : Infinity,
      value = ideal >= 1 ? d : own === Infinity ? (ideal > 0 ? d : Infinity) : own + ideal * (d - own);
    if (mask[c] && Math.abs(own) < 1 && ideal > 0 && nearest.d > 8) loose++;
    else if (mask[c] && Math.abs(own) < 1 && ideal > 0) {
      worst = Math.max(worst, Math.abs(value - own));
      sum += Math.abs(value - own);
      count++;
    }
    next[c] = Math.min(next[c], value);
  }
  const at = rib.axis.filter((q) => q.s > NECK_MM[1]);
  if (at.length)
    console.log(
      `costilla ${rib.label}: ${rib.axis[rib.axis.length - 1].s.toFixed(0)} mm; semiejes ${at[0].a.toFixed(1)}×${at[0].b.toFixed(1)} → ${at[at.length - 1].a.toFixed(1)}×${at[at.length - 1].b.toFixed(1)} mm`,
    );
}
let before = 0,
  after = 0;
const tree = readAtlas('src/anatomy/s0028/thoracic-direct.gzip.bin'),
  written = wordsOf(tree);
for (let c = 0; c < total; c++) {
  // El contrato: solo los nodos cuyo hueso más cercano era una costilla. Encogen dentro de su máscara, así que no alcanzan ningún otro.
  if (!isRib(label[c])) continue;
  if (old[c] < 0) before++;
  if (next[c] < 0) after++;
  written[word(c)] = stored(next[c]);
  written[word(c) + 1] = words[word(c) + 1];
}
const ml = (n: number) => ((n * mm ** 3) / 1000).toFixed(1);
console.log(
  `costillas: ${ml(before)} → ${ml(after)} ml; el borde se mueve ${(sum / count).toFixed(2)} mm de media y ${worst.toFixed(1)} como mucho; ${loose} vóxeles sueltos de la máscara, quitados`,
);
packAtlas('thoracic', tree, process.argv.includes('--write'));
