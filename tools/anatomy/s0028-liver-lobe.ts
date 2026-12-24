/**
 * Lóbulo izquierdo de s0028 idealizado (decisiones 533 y 539). En su TAC, el plano sagital de la cava corta el hígado en un bloque con
 * esquinas, suelto en 1–3 cm de grasa: ni toca el diafragma que lo separa del corazón ni llega a la pared. Aquí su cara visceral se
 * vuelve una cuña y después se llena esa grasa: el hueco entre hígado, corazón, pulmón y pared se cierra con una esfera, así que el
 * lóbulo queda apoyado en el diafragma y con el borde caudal fino.
 *
 *   node --import tsx tools/anatomy/s0028-liver-lobe.ts original.gz [--write]
 *
 * `original.gz` es el atlas abdominal de la decisión 474, fijado por su hash para no aplicar el paso dos veces: `git cat-file blob
 * 12d58cfd:src/anatomy/s0028/abdominal-direct.gzip.bin`. El corazón ya debe estar alisado (`s0028-heart-smooth.ts`). El hígado solo
 * ocupa grasa o tejido sin rotular; ningún otro órgano cambia. Después se regeneran las mallas (`build-s0028-surfaces.ts`).
 */
import { HALF } from '../../src/anatomy/halfFloat';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { smoothstep, type Vec3 } from '../../src/core/vec3';
import { distanceTo, gaussian, packAtlas, readAtlas, sha, storedDistance, type Grid } from './s0028-atlas-file';
import { loadS0028 } from './s0028Windows';

const INPUT_RAW_SHA256 = '51f096e5039fda93251f81e5a58113fbc2e948963405e8270b2b8ca51e2864bb';
/** Cuña: el suelo sube `TAIL_SLOPE` mm por cada mm de profundidad desde `TAIL_FREE_MM`, hasta `TAIL_MAX_MM`. */
const TAIL_FREE_MM = 6;
const TAIL_SLOPE = 0.35;
const TAIL_MAX_MM = 18;
/** Eje de la cava retrohepática (x, y) y distancias a él entre las que aparece la cuña: detrás queda el lóbulo caudado. */
const CAVA = [-10, -8] as const;
const CAUDATE_MM = [38, 70] as const;
/** Radio de la unión con el borde del TAC y holgura para no tocarlo donde no hay recorte. */
const BLEND_MM = 6;
const CLEAR_MM = 2.5;
/**
 * Donde la cuña vale menos de una décima, el suelo se aparta del borde: el alisado no lima el resto del hígado. Con más, apartarlo
 * dejaría un escalón entre la zona recortada y la entera.
 */
const apart = (weight: number) => 60 * (1 - smoothstep(0, 0.1, weight));
/** Semiancho (vóxeles) del alisado del suelo y de la cara anterior. */
const BLUR = 8;
/** Radio de la esfera que cierra el hueco y desviación del alisado de lo añadido. */
const FILL_MM = 16;
const FILL_SIGMA_MM = 2.5;
/** Lo que queda entre el hígado y el corazón o el pulmón (el diafragma), la pared y cualquier otro órgano. */
const DIAPHRAGM_GAP_MM = 3,
  WALL_GAP_MM = 4,
  ORGAN_GAP_MM = 3;
/** Región del relleno (x, y, z en mm): el lóbulo izquierdo y su cúpula. */
const FILL_LO: Vec3 = [-45, 5, -75],
  FILL_HI: Vec3 = [70, 92, 24];

const field = B.fields.find((f) => f.name === 'liver')!;
const N = field.dimensions as Grid;
const [NX, NY, NZ] = N;
const [W, H] = B.abdominal.textureDimensions;
const mm = field.pitchMm;
const at = (i: number, j: number, k: number) => 2 * ((k + field.offset[2]) * W * H + (j + field.offset[1]) * W + i + field.offset[0]);
const smax = (a: number, b: number) => Math.max(a, b) + (Math.max(BLEND_MM - Math.abs(a - b), 0) / BLEND_MM) ** 2 * (BLEND_MM / 4);

/** Media gaussiana de un mapa (x, y) que ignora las columnas sin hígado. */
function blur(map: Float64Array): Float64Array {
  return map.map((_, c) => {
    const i = c % NX,
      j = Math.floor(c / NX);
    let sum = 0,
      weight = 0;
    for (let y = Math.max(0, j - BLUR); y <= Math.min(NY - 1, j + BLUR); y++)
      for (let x = Math.max(0, i - BLUR); x <= Math.min(NX - 1, i + BLUR); x++) {
        const v = map[y * NX + x];
        if (Number.isNaN(v)) continue;
        const g = Math.exp((-2 * ((x - i) ** 2 + (y - j) ** 2)) / BLUR ** 2);
        sum += g * v;
        weight += g;
      }
    return sum / weight;
  });
}

const raw = readAtlas(process.argv[2]);
if (sha(raw) !== INPUT_RAW_SHA256) throw new Error('Este paso parte del atlas abdominal de la decisión 474');
const words = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
const distance = new Float64Array(NX * NY * NZ);
const each = (visit: (c: number, i: number, j: number, k: number) => void) => {
  for (let k = 0, c = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++, c++) visit(c, i, j, k);
};
each((c, i, j, k) => (distance[c] = HALF[words[at(i, j, k)]]));
const source = distance.slice();

// 1. La cuña de la cara visceral.
const roof = new Float64Array(NX * NY).fill(NaN),
  floor = new Float64Array(NX * NY).fill(NaN);
each((c, i, j, k) => {
  if (distance[c] >= 0) return;
  const column = j * NX + i;
  roof[column] = field.originMm[2] + k * mm;
  if (Number.isNaN(floor[column])) floor[column] = roof[column];
});
// La cara anterior de cada plano sagital: la columna más anterior con más de 12 mm de hígado.
const front = Array.from({ length: NX }, (_, i) => {
  for (let j = NY - 1; j >= 0; j--) if (roof[j * NX + i] - floor[j * NX + i] > 12) return field.originMm[1] + j * mm;
  return NaN;
});
const face = front.map((_, i) => {
  const near = front.slice(Math.max(0, i - BLUR), i + BLUR + 1).filter((y) => !Number.isNaN(y));
  return near.reduce((sum, y) => sum + y, 0) / near.length;
});
const bottom = blur(floor);
each((c, i, j, k) => {
  const x = field.originMm[0] + i * mm,
    y = field.originMm[1] + j * mm,
    back = face[i] - y,
    // La cuña no llega a la fosa vesicular ni a la punta del lóbulo, donde la rama portal lateral corre pegada a sus dos caras; y el
    // caudado abraza la cava: empieza por delante de él.
    wedge =
      smoothstep(-38, -18, x) * (1 - smoothstep(5, 27, x)) * smoothstep(CAUDATE_MM[0], CAUDATE_MM[1], Math.hypot(x - CAVA[0], y - CAVA[1]));
  // Lejos del órgano el campo ya vale su tope.
  if (distance[c] >= 16 || Number.isNaN(bottom[j * NX + i]) || Number.isNaN(back)) return;
  const ground =
    bottom[j * NX + i] + wedge * Math.min(TAIL_MAX_MM, TAIL_SLOPE * Math.max(0, back - TAIL_FREE_MM)) - CLEAR_MM - apart(wedge);
  distance[c] = Math.max(distance[c], smax(distance[c], (ground - field.originMm[2] - k * mm) / Math.hypot(1, TAIL_SLOPE)));
});

// 2. El relleno: dueños de cada vóxel en la escena vigente. La grasa y lo que no tiene dueño son lo que el hígado puede ocupar.
const { scene, anatomy, sample } = loadS0028();
const regional = scene.person.cpu.regional!;
const caliber = anatomy.caliberFor(sample);
const [solid, dome, wall, organ] = Array.from({ length: 4 }, () => new Uint8Array(distance.length));
each((c, i, j, k) => {
  const m = field.originMm.map((o, axis) => o + [i, j, k][axis] * mm) as Vec3;
  const cls = scene.classify(m, caliber),
    owners = cls.solids?.owners.map(({ id }) => id) ?? ['wall'],
    inside = regional.s0028InsideWall(m);
  if (regional.s0028SourceValue(m, 'heart').d < 0 || owners.includes('lung')) dome[c] = 1;
  else if (owners.includes('wall') || (inside !== null && inside <= 0)) wall[c] = 1;
  else if (distance[c] >= 0 && owners.some((id) => id !== 'liver' && id !== 'compatible_fat')) organ[c] = 1;
  solid[c] = distance[c] < 0 || dome[c] || wall[c] ? 1 : 0;
});
const [toSolid, toDome, toWall, toOrgan] = [solid, dome, wall, organ].map((mask) => distanceTo(mask, N, mm));
const closed = distanceTo(
  Uint8Array.from(toSolid, (d) => (d >= FILL_MM ? 1 : 0)),
  N,
  mm,
);
const filled = new Uint8Array(distance.length);
each((c, i, j, k) => {
  const m = [i, j, k].map((n, axis) => field.originMm[axis] + n * mm);
  if (distance[c] < 0) filled[c] = 1;
  else if (
    closed[c] >= FILL_MM &&
    m.every((v, axis) => v > FILL_LO[axis] && v < FILL_HI[axis]) &&
    toDome[c] > DIAPHRAGM_GAP_MM &&
    toWall[c] > WALL_GAP_MM &&
    toOrgan[c] > ORGAN_GAP_MM
  )
    filled[c] = 1;
});
// Solo lo unido al hígado: una bolsa aislada de grasa sigue siendo grasa.
const joined = new Uint8Array(distance.length),
  queue: number[] = [];
for (let c = 0; c < distance.length; c++) if (distance[c] < 0) joined[queue.push(c) && c] = 1;
for (let q = 0; q < queue.length; q++)
  for (const step of [1, -1, NX, -NX, NX * NY, -NX * NY]) {
    const c = queue[q] + step;
    if (filled[c] && !joined[c]) joined[queue.push(c) && c] = 1;
  }
const out = distanceTo(joined, N, mm),
  into = distanceTo(
    joined.map((v) => 1 - v),
    N,
    mm,
  );
const smooth = gaussian(
  out.map((d, c) => (joined[c] ? 0.5 * mm - into[c] : d - 0.5 * mm)),
  N,
  FILL_SIGMA_MM / mm,
);

let added = 0;
each((c, i, j, k) => {
  const next = Math.min(distance[c], smooth[c]);
  if (Math.abs(next - source[c]) < 1 / 16) return;
  words[at(i, j, k)] = storedDistance(next);
  added += Number(HALF[words[at(i, j, k)]] < 0) - Number(source[c] < 0);
});
console.log(`${((added * mm ** 3) / 1000).toFixed(1)} ml más de hígado`);
packAtlas('abdominal', raw, process.argv.includes('--write'));
