/**
 * Contorno del corazón de s0028 idealizado (decisión 537). La máscara del TAC tiene un hueco dentro del ventrículo derecho y mellas en
 * los surcos, y la pared (4 mm desde ese contorno) las copiaba: en la subxifoidea, la aurícula derecha era una pieza de puzle.
 * Aquí se llena el hueco, se cierran las mellas y se alisa el campo, sin meter el corazón en el hígado de su TAC.
 *
 *   node --import tsx tools/anatomy/s0028-heart-smooth.ts original.gz [--write]
 *
 * `original.gz` es el atlas torácico de antes, fijado por su hash para no alisar dos veces: `git cat-file blob
 * bfa2951a:src/anatomy/s0028/thoracic-direct.gzip.bin`. Después se rehace el hígado (`s0028-liver-ideal.ts`) y se regeneran las mallas
 * (`build-s0028-surfaces.ts`).
 */
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { HALF } from '../../src/anatomy/halfFloat';
import { distanceTo, gaussian, packAtlas, readAtlas, sha, storedDistance } from './s0028-atlas-file';

const INPUT_RAW_SHA256 = '669fd2e42b3222474b9185642a0c8a6dc3fb3bc2ce4d41e9f3f6ed3bce4b3c29';
/** Radio del cierre: las mellas más estrechas que su doble desaparecen. */
const CLOSE_MM = 12;
/** Desviación del alisado final. */
const SIGMA_MM = 3.5;

const field = B.fields.find((f) => f.name === 'heart')!;
const mm = field.pitchMm;
const [W, H] = B.thoracic.textureDimensions;
const raw = readAtlas(process.argv[2]);
if (sha(raw) !== INPUT_RAW_SHA256) throw new Error('Este paso parte del atlas torácico original');
const words = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);

// Rejilla con margen: el cierre dilata más allá de la caja del campo.
const PAD = Math.ceil(CLOSE_MM / mm) + 2;
const N = field.dimensions.map((n) => n + 2 * PAD) as [number, number, number];
const index = (i: number, j: number, k: number) => (k * N[1] + j) * N[0] + i;
const at = (i: number, j: number, k: number) => 2 * ((k + field.offset[2]) * W * H + (j + field.offset[1]) * W + i + field.offset[0]);
const each = (visit: (i: number, j: number, k: number) => void) => {
  for (let k = 0; k < field.dimensions[2]; k++)
    for (let j = 0; j < field.dimensions[1]; j++) for (let i = 0; i < field.dimensions[0]; i++) visit(i, j, k);
};

const mask = new Uint8Array(N[0] * N[1] * N[2]);
each((i, j, k) => {
  if (HALF[words[at(i, j, k)]] < 0) mask[index(i + PAD, j + PAD, k + PAD)] = 1;
});
const near = distanceTo(mask, N, mm);
// Cierre: lo que queda a más de CLOSE_MM del exterior de la máscara dilatada. También llena el hueco interior. Fuera de la dilatada, la
// distancia a la máscara es la misma que a su cierre: sin ella el campo se quedaba en CLOSE_MM y toda la grasa salía epicárdica.
const beyond = distanceTo(
  Uint8Array.from(near, (d) => (d >= CLOSE_MM ? 1 : 0)),
  N,
  mm,
);
let smooth: Float64Array = beyond.map((d, c) => (near[c] >= CLOSE_MM ? near[c] : CLOSE_MM - d));
smooth = gaussian(smooth, N, SIGMA_MM / mm);

let before = 0,
  after = 0,
  moved = 0;
each((i, j, k) => {
  const old = HALF[words[at(i, j, k)]],
    word = storedDistance(smooth[index(i + PAD, j + PAD, k + PAD)]),
    next = HALF[word];
  if (old < 0) before++;
  if (next < 0) after++;
  if (Math.abs(old) < 1) moved = Math.max(moved, Math.abs(next - old));
  words[at(i, j, k)] = word;
});
const ml = (n: number) => ((n * mm ** 3) / 1000).toFixed(0);
console.log(`corazón: ${ml(before)} → ${ml(after)} ml; el borde se mueve ${moved.toFixed(1)} mm como mucho`);
packAtlas('thoracic', raw, process.argv.includes('--write'));
