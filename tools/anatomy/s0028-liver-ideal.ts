/**
 * Contorno del hígado sano ideal de s0028 (decisión 560): sustituye al relleno del lóbulo de la decisión 539, que cortaba lo añadido
 * con una caja (sus caras planas eran el bulto y la esquina de la subcostal portal), copiaba las ondas de la pared y metía un cuerno
 * entre el corazón y el esternón.
 *
 * Un hígado tiene dos caras y cada una se alisa por separado, sin encoger; el borde inferior es donde se cortan:
 *  1. la envoltura (pared, diafragma y pericardio), alisada a gran escala y abierta con una esfera que quita los rincones estrechos;
 *  2. la cara visceral, una regresión lineal local que solo mira dentro de la envoltura: así prolonga la cara recta hasta la pared y el
 *     borde sale en cuña. Alisar el órgano entero limaba 15 mm el lóbulo derecho, que es justo esa cuña (decisión 533).
 * El lóbulo izquierdo se adelgaza hacia su borde y acaba donde la cara visceral alcanza el pericardio, y ningún borde queda más agudo
 * que una esfera de 3 o 4 mm.
 *
 *   node --import tsx tools/anatomy/s0028-liver-ideal.ts original.gz [--write]
 *
 * `original.gz` es el atlas abdominal de la decisión 474, fijado por su hash: `git cat-file blob
 * 12d58cfd:src/anatomy/s0028/abdominal-direct.gzip.bin`. De él sale solo el hígado de partida, así que repetir el paso da los mismos bytes.
 * Del árbol lee la pared, el pulmón, el corazón y los demás órganos vigentes, y en su atlas escribe solo el campo del hígado: va el último
 * (costillas, pared, resto, hígado), se repite si cambia alguno y después se regeneran las mallas (`build-s0028-surfaces.ts`).
 */
import { HALF } from '../../src/anatomy/halfFloat';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { smoothstep, type Vec3 } from '../../src/core/vec3';
import { distanceTo, gaussian, packAtlas, readAtlas, sha, storedDistance, type Grid } from './s0028-atlas-file';
import { loadS0028 } from './s0028Windows';

const LIVE_ATLAS = 'src/anatomy/s0028/abdominal-direct.gzip.bin';
const INPUT_RAW_SHA256 = '51f096e5039fda93251f81e5a58113fbc2e948963405e8270b2b8ca51e2864bb';
/** Holguras (mm) de la envoltura con la carta de pared alisada, el pulmón y el corazón. */
const WALL_GAP_MM = 1;
const LUNG_GAP_MM = 0.75;
const HEART_GAP_MM = 2.5;
/** Alisado (desviación, mm) de la envoltura y radio de la esfera que entra en todos sus rincones. */
const ENVELOPE_SIGMA_MM = 6;
const OPEN_MM = 4;
/** Radio de la esfera que llena el hueco entre el hígado del TAC y la envoltura. */
const FILL_MM = 18;
/** El relleno entra poco a poco: entero por delante, nada detrás de la cava (y) ni en la punta del lóbulo izquierdo (x). */
const FILL_Y = [-15, 25] as const;
const FILL_X = [45, 105] as const;
/** Alisado (mm) de la cara visceral y, junto a la cava y la porta, donde conserva su relieve. */
const FACE_SIGMA_MM = 12;
const HILUM_SIGMA_MM = 6;
/** Radio de la unión de las dos caras y hasta dónde avanza el borde del TAC relleno: una cuña, no una lámina pegada a la pared. */
const EDGE_MM = 6;
const GROW_MM = 1;
/** Diafragma y pericardio, alisados solo de sus dientes: el hígado queda a estas holguras donde las dos caras van paralelas. */
const SEAT_SIGMA_MM = 3.5;
const LUNG_SEAT_MM = 1.25;
const HEART_SEAT_MM = 2.75;
/** Planos (normal y distancia al origen, mm). Pasado el primero, el lóbulo izquierdo se separa de la pared y del pericardio con esa
 *  pendiente; el segundo lo acaba antes de la cola del TAC, un muñón de 7 cm² tras un cuello de 2; el tercero, bajo el cuerno del esternón. */
const RIM = [0.45, 0.7, 0.55, 47] as const;
const RIM_SLOPE = 0.8;
const TIP = [0.85, 0, -0.53, 66] as const;
const ROOF = [0, 0.25, 0.968, 25] as const;
/** Esfera (mm) que redondea el borde inferior y las puntas. Con el margen de la malla quedan 3 o 4 mm: agudos pero romos, como en un
 *  hígado sano. Con 6 se saldría una rama portal del lóbulo izquierdo. */
const TIP_MM = 5;
/** Una rendija de menos de lo primero se cierra hasta la holgura; de ahí a lo segundo se abre poco a poco. */
const SEAT_MM = [3, 9] as const;
/** Holgura (mm) y radio de la unión con los demás órganos; con el riñón y el tubo digestivo, casi en contacto: una rendija de grasa era una raya. */
const ORGANS: readonly (readonly [string, number, number])[] = [
  ['kidneyRight', 1, 2],
  ['digestiveTract', 1, 4],
  ...['spleen', 'pancreas', 'posteriorMuscle', 'lumbarSacralBone', 'aorta'].map((name) => [name, 2, 4] as const),
];

const field = B.fields.find((f) => f.name === 'liver')!,
  mm = field.pitchMm,
  N: Grid = [field.dimensions[0], field.dimensions[1], field.dimensions[2]],
  SIZE = N[0] * N[1] * N[2],
  STEP = [1, N[0], N[0] * N[1]] as const,
  [W, H] = B.abdominal.textureDimensions;
const cellOf = (c: number): Vec3 => [c % N[0], Math.floor(c / STEP[1]) % N[1], Math.floor(c / STEP[2])];
const pointOf = (c: number) => cellOf(c).map((v, a) => field.originMm[a] + v * mm) as unknown as Vec3;
const atEdge = (c: number) => cellOf(c).some((v, a) => v === 0 || v === N[a] - 1);
const wordOf = (c: number) => {
  const [i, j, k] = cellOf(c).map((v, a) => v + field.offset[a]);
  return 2 * ((k * H + j) * W + i);
};
const fill = (value: (c: number) => number) => Float64Array.from({ length: SIZE }, (_, c) => value(c));
const mask = (inside: (c: number) => boolean) => Uint8Array.from({ length: SIZE }, (_, c) => Number(inside(c)));
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
const blur = (f: Float64Array, sigmaMm: number) => gaussian(f, N, sigmaMm / mm);
/** Alisado que no encoge: la gaussiana y, encima, la de lo que se llevó. */
const keep = (f: Float64Array, smooth: (f: Float64Array) => Float64Array) => {
  const once = smooth(f),
    rest = smooth(f.map((v, c) => (Number.isNaN(once[c]) ? 0 : v - once[c])));
  return once.map((v, c) => v + rest[c]);
};
/** Máximo con la arista redondeada: intersección de dos campos con signo. */
const both = (a: number, b: number, r: number) => Math.max(a, b) + Math.max(1 - Math.abs(a - b) / r, 0) ** 2 * (r / 4);
/** Distancia con signo al borde de `inside`; con `within`, como si fuera de ahí no hubiera nada: ni hígado ni borde. */
const signed = (inside: Uint8Array, within?: Uint8Array) => {
  const out = distanceTo(inside, N, mm),
    into = distanceTo(
      mask((c) => !inside[c] && (!within || within[c] > 0)),
      N,
      mm,
    );
  return fill((c) => clamp(inside[c] ? mm / 2 - into[c] : out[c] - mm / 2, 30));
};
/** Lo unido a las semillas por las caras de los vóxeles de `inside`. */
const joined = (inside: Uint8Array, seeds: number[]) => {
  const out = new Uint8Array(SIZE),
    queue = seeds.filter((c) => inside[c]);
  for (const c of queue) out[c] = 1;
  for (let q = 0; q < queue.length; q++)
    for (const step of STEP)
      for (const c of [queue[q] - step, queue[q] + step])
        if (inside[c] && !out[c]) {
          out[c] = 1;
          queue.push(c);
        }
  return out;
};
/** Apertura con una esfera de radio `r`: ningún borde queda más agudo que ella. Mide en una malla del doble de fina y solo quita las puntas. */
function rounded(f: Float64Array, r: number): Float64Array {
  const M: Grid = [2 * N[0] - 1, 2 * N[1] - 1, 2 * N[2] - 1],
    fine = new Uint8Array(M[0] * M[1] * M[2]);
  for (let k = 0, c = 0; k < M[2]; k++)
    for (let j = 0; j < M[1]; j++)
      for (let i = 0; i < M[0]; i++, c++) {
        const at = (i >> 1) + (j >> 1) * STEP[1] + (k >> 1) * STEP[2],
          [di, dj, dk] = [i & 1, (j & 1) * STEP[1], (k & 1) * STEP[2]];
        fine[c] = Number(
          f[at] + f[at + di] + f[at + dj] + f[at + dk] + f[at + di + dj] + f[at + di + dk] + f[at + dj + dk] + f[at + di + dj + dk] >= 0,
        );
      }
  const deep = distanceTo(fine, M, mm / 2),
    ball = distanceTo(
      Uint8Array.from(deep, (d) => Number(d >= r)),
      M,
      mm / 2,
    );
  const cut = blur(
    f.map((v, c) => {
      const [i, j, k] = cellOf(c);
      return Math.max(0, ball[2 * (k * M[1] * M[0] + j * M[0] + i)] - r - mm / 2 - v);
    }),
    mm,
  );
  return f.map((v, c) => v + cut[c]);
}
/** Regresión lineal local con peso gaussiano que solo mira los vóxeles de `inside` y sigue recta donde no los hay. */
function localPlane(inside: Uint8Array, sigmaMm: number) {
  const axes = [0, 1, 2].map((a) => fill((c) => cellOf(c)[a] - N[a] / 2)),
    sum = (value: (c: number) => number) =>
      blur(
        fill((c) => (inside[c] ? value(c) : 0)),
        sigmaMm,
      ),
    s0 = sum(() => 1),
    s1 = axes.map((x) => sum((c) => x[c])),
    pairs = [
      [0, 0],
      [1, 1],
      [2, 2],
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const,
    s2 = pairs.map(([a, b]) => sum((c) => axes[a][c] * axes[b][c]));
  return (f: Float64Array) => {
    const t0 = sum((c) => f[c]),
      t1 = axes.map((x) => sum((c) => x[c] * f[c]));
    return fill((c) => {
      const S = s0[c];
      if (S < 0.1) return NaN;
      const p = axes.map((x) => x[c]),
        d = p.map((v, a) => s1[a][c] - v * S),
        t = p.map((v, a) => t1[a][c] - v * t0[c]),
        // El mismo empujón a la diagonal evita una pendiente disparada donde casi todos los vóxeles están en un plano.
        [xx, yy, zz, xy, xz, yz] = pairs.map(
          ([a, b], i) => s2[i][c] - p[a] * s1[b][c] - p[b] * s1[a][c] + p[a] * p[b] * S + (a === b ? 0.02 * S * (sigmaMm / mm) ** 2 : 0),
        ),
        adj = [
          [yy * zz - yz * yz, xz * yz - xy * zz, xy * yz - xz * yy],
          [xz * yz - xy * zz, xx * zz - xz * xz, xy * xz - xx * yz],
          [xy * yz - xz * yy, xy * xz - xx * yz, xx * yy - xy * xy],
        ],
        det = xx * adj[0][0] + xy * adj[0][1] + xz * adj[0][2],
        slope = adj.map((row) => (row[0] * d[0] + row[1] * d[1] + row[2] * d[2]) / det);
      return (t0[c] - slope[0] * t[0] - slope[1] * t[1] - slope[2] * t[2]) / (S - slope[0] * d[0] - slope[1] * d[1] - slope[2] * d[2]);
    });
  };
}

const original = readAtlas(process.argv[2]);
if (sha(original) !== INPUT_RAW_SHA256) throw new Error('Este paso parte del atlas abdominal de la decisión 474');
const wordsOf = (bytes: Uint8Array) => new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2),
  from = wordsOf(original),
  source = fill((c) => HALF[from[wordOf(c)]]);
const regional = loadS0028().scene.person.cpu.regional!,
  read = (name: string) => fill((c) => regional.s0028SourceValue(pointOf(c), name).d),
  lung = read('lung'),
  heart = read('heart'),
  organs = ORGANS.map(([name, gap, blend]) => ({ d: read(name), gap, blend })),
  /** Hacia dentro desde la carta de pared; donde no hay carta, NaN. */
  wall = fill((c) => regional.s0028InsideWall(pointOf(c)) ?? NaN);

// 1. La envoltura. La pared se alisa solo con los puntos de su carta.
const charted = blur(
    wall.map((d) => Number(!Number.isNaN(d))),
    ENVELOPE_SIGMA_MM,
  ),
  smoothWall = keep(
    wall.map((d) => clamp(d, 30)),
    (f) =>
      blur(
        f.map((v) => (Number.isNaN(v) ? 0 : v)),
        ENVELOPE_SIGMA_MM,
      ).map((v, c) => (charted[c] > (Number.isNaN(wall[c]) ? 0.4 : 0.05) ? v / charted[c] : NaN)),
  ),
  room = distanceTo(
    mask((c) => atEdge(c) || smoothWall[c] <= WALL_GAP_MM || lung[c] <= LUNG_GAP_MM || heart[c] <= HEART_GAP_MM),
    N,
    mm,
  ),
  ball = distanceTo(
    mask((c) => room[c] > OPEN_MM),
    N,
    mm,
  ),
  envelope = keep(signed(mask((c) => ball[c] <= OPEN_MM)), (f) => blur(f, ENVELOPE_SIGMA_MM)),
  inner = mask((c) => envelope[c] <= 0);

// 2. El hueco entre el hígado del TAC y la envoltura, lleno con una esfera que no entra en ningún otro órgano.
const far = distanceTo(
    mask((c) => source[c] < 0 || !inner[c]),
    N,
    mm,
  ),
  open = distanceTo(
    mask((c) => far[c] >= FILL_MM),
    N,
    mm,
  ),
  liver = mask((c) => inner[c] > 0 && source[c] < 0),
  filled = joined(
    mask((c) => inner[c] > 0 && (source[c] < 0 || (open[c] >= FILL_MM && organs.every(({ d }) => d[c] > 2)))),
    [...liver.keys()].filter((c) => liver[c]),
  );

// 3. La cara visceral, alisada con lo que hay dentro de la envoltura.
const bare = signed(liver, inner),
  full = signed(filled, inner),
  face = fill((c) => {
    const [x, y] = pointOf(c);
    return bare[c] + smoothstep(...FILL_Y, y) * (1 - smoothstep(...FILL_X, x)) * (full[c] - bare[c]);
  }),
  coarse = keep(face, localPlane(inner, FACE_SIGMA_MM)),
  fine = keep(face, localPlane(inner, HILUM_SIGMA_MM)),
  cava = read('inferior_vena_cava'),
  porta = read('portal_vein_and_splenic_vein'),
  hilum = blur(
    fill((c) => 1 - smoothstep(8, 16, Math.min(cava[c], porta[c]))),
    6,
  ),
  visceral = fill((c) => {
    if (Number.isNaN(coarse[c])) return face[c];
    return Number.isNaN(fine[c]) ? coarse[c] : coarse[c] + smoothstep(0, 0.5, hilum[c]) * (fine[c] - coarse[c]);
  }),
  reach = blur(signed(mask((c) => face[c] < 0)), 5);

// 4. El corte de las dos caras, asentado en el diafragma y el pericardio y sin tocar los demás órganos.
const softly = (f: Float64Array) => blur(f, SEAT_SIGMA_MM),
  dome = keep(lung, softly),
  pericardium = keep(heart, softly);
/** Lo que un punto rebasa de un plano (normal y distancia al origen, en mm). */
const beyond = ([x, y, z, d]: readonly number[]) =>
  fill((c) => {
    const p = pointOf(c);
    return x * p[0] + y * p[1] + z * p[2] - d;
  });
const rim = beyond(RIM),
  tip = beyond(TIP),
  roof = beyond(ROOF);
let out: Float64Array = fill((c) => {
  const below = both(both(visceral[c], tip[c], 12), roof[c], 12),
    above = both(envelope[c], 1 - dome[c], 2) + RIM_SLOPE * both(rim[c], 0, 10);
  return both(both(below, above, EDGE_MM), reach[c] - GROW_MM, GROW_MM);
});
const slope = (f: Float64Array, c: number) => STEP.map((s) => f[Math.min(SIZE - 1, c + s)] - f[Math.max(0, c - s)]);
const seat = (next: Float64Array, gap: number) => {
  const pull = blur(
    out.map((v, c) => {
      const slit = v + next[c];
      if (slit <= gap || slit >= SEAT_MM[1] || Math.abs(v) > 12) return 0;
      const a = slope(out, c),
        b = slope(next, c),
        facing = -(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b) || 1);
      return (slit - gap) * (1 - smoothstep(...SEAT_MM, slit)) * smoothstep(0.6, 0.9, facing);
    }),
    2.5,
  );
  out = out.map((v, c) => v - pull[c]);
};
seat(pericardium, HEART_SEAT_MM);
seat(dome, LUNG_SEAT_MM);
for (const { d, gap, blend } of organs) {
  const smooth = blur(d, 2.5);
  out = out.map((v, c) => both(v, gap - smooth[c], blend));
}
out = keep(out, softly);
// La carta de pared y el pulmón sin alisar mandan: el hígado no entra en ellos. Los bordes se redondean después, también ese recorte.
out = out.map((v, c) => both(Number.isNaN(wall[c]) ? v : both(v, 0.25 - wall[c], 1), 0.25 - lung[c], 1));
// Frente al antro, las dos caras se cortaban casi a escuadra. Alisar allí la unión a la escala de la cara visceral (12 mm)
// y solo hacia dentro, antes de normalizar la distancia de la cápsula. [ESTIMADO] Centro del borde en mm LAS y transición
// de 8 a 40 mm para conservar la cuña del resto del hígado y las ramas de la suprahepática izquierda.
const antralEdge = blur(out, FACE_SIGMA_MM);
out = out.map((v, c) => {
  const [x, y, z] = pointOf(c);
  const weight = 1 - smoothstep(8, 40, Math.hypot(x, y - 78, z + 92));
  return v + weight * Math.max(0, antralEdge[c] - v);
});
out = rounded(out, TIP_MM);
// Distancia de verdad junto al borde: donde dos caras se cortan el campo es más llano y la cápsula saldría más gruesa.
const steep = blur(
  fill((c) => Math.min(1, Math.hypot(...slope(out, c)) / (2 * mm))),
  mm,
);
out = out.map((v, c) => v / (1 + (1 - smoothstep(3, 8, Math.abs(v))) * (Math.max(0.4, steep[c]) - 1)));
const start = [-90, 0, -50].map((v, a) => Math.round((v - field.originMm[a]) / mm)),
  whole = joined(
    mask((c) => out[c] < 0),
    [start[0] + start[1] * STEP[1] + start[2] * STEP[2]],
  );
// Fuera del hígado manda la distancia a él: los restos sueltos de otros rincones desaparecen, con su falsa cápsula.
const away = distanceTo(whole, N, mm);
out = out.map((v, c) => (whole[c] ? v : Math.max(v, away[c] - mm)));

const atlas = readAtlas(LIVE_ATLAS),
  words = wordsOf(atlas),
  moved: number[] = [];
let [before, after, edge] = [0, 0, Infinity];
for (let c = 0; c < SIZE; c++) {
  const w = wordOf(c);
  words[w] = storedDistance(out[c]);
  const d = HALF[words[w]];
  before += Number(source[c] < 0);
  after += Number(d < 0);
  if (Math.abs(source[c]) < mm / 2) moved.push(d - source[c]);
  if (atEdge(c)) edge = Math.min(edge, d);
}
if (edge <= 0) throw new Error('El hígado llega al borde de su campo');
moved.sort((a, b) => a - b);
const ml = (cells: number) => Math.round((cells * mm ** 3) / 1000),
  at = (p: number) => `p${100 * p} ${moved[Math.floor(p * (moved.length - 1))].toFixed(1)}`;
console.log(
  `hígado ${ml(before)} → ${ml(after)} ml; borde del TAC movido (mm, + hacia dentro): ${[0.01, 0.1, 0.5, 0.9, 0.99].map(at).join(', ')}`,
);
packAtlas('abdominal', atlas, process.argv.includes('--write'));
