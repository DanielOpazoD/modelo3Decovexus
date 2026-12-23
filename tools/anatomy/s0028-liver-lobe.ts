/**
 * Lóbulo izquierdo de s0028 idealizado (decisión 533): cúpula redondeada bajo el diafragma y borde caudal en cuña. En su TAC, el
 * plano sagital de la cava corta el hígado en un bloque, con la esquina craneal casi en ángulo recto y la cara visceral vertical.
 * Por cada plano sagital se rebaja su techo como una parábola hacia la cara anterior y se levanta su suelo al alejarse de ella. El
 * recorte se une al borde del TAC con un máximo suave, así que el campo sigue siendo continuo y los dos motores leen el mismo dato.
 *
 *   node --import tsx tools/anatomy/s0028-liver-lobe.ts [--write]
 *
 * Solo quita hígado. Parte del recurso de la decisión 474, fijado por su hash: el recorte no debe aplicarse dos veces. Después se
 * regeneran las mallas (`build-s0028-surfaces.ts`).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { HALF, toHalf } from '../../src/anatomy/halfFloat';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { smoothstep } from '../../src/core/vec3';

const PATH = 'src/anatomy/s0028/abdominal-direct.gzip.bin';
const INPUT_RAW_SHA256 = '51f096e5039fda93251f81e5a58113fbc2e948963405e8270b2b8ca51e2864bb';
/** Cúpula: el techo baja `DOME_DROP_MM` en la cara anterior y nada a `DOME_BACK_MM` por detrás de ella. */
const DOME_BACK_MM = 72;
const DOME_DROP_MM = 28;
/** Cuña: el suelo sube `TAIL_SLOPE` mm por cada mm de profundidad desde `TAIL_FREE_MM`, hasta `TAIL_MAX_MM`. */
const TAIL_FREE_MM = 6;
const TAIL_SLOPE = 0.35;
const TAIL_MAX_MM = 18;
/** Tramos de x (mm) en que la cúpula crece desde el lóbulo derecho y se apaga hacia la punta del izquierdo. */
const DOME_RIGHT_MM = [-80, -30] as const;
const DOME_LEFT_MM = [-15, 45] as const;
/** Eje de la cava retrohepática (x, y) y distancias a él entre las que aparece la cuña: detrás queda el lóbulo caudado. */
const CAVA = [-10, -8] as const;
const CAUDATE_MM = [38, 70] as const;
/** Radio de la unión con el borde del TAC y holgura para no tocarlo donde no hay recorte. */
const BLEND_MM = 6;
const CLEAR_MM = 2.5;
/**
 * Donde la rebaja vale menos de una décima, el techo y el suelo se apartan del borde: el alisado no lima el resto del hígado. Con
 * más, apartarlos dejaría un escalón entre la zona recortada y la entera.
 */
const apart = (weight: number) => 60 * (1 - smoothstep(0, 0.1, weight));
/** Semiancho (vóxeles) del alisado de techo, suelo y cara anterior. */
const BLUR = 8;

const field = B.fields.find((f) => f.name === 'liver')!;
const [NX, NY, NZ] = field.dimensions;
const [W, H] = B.abdominal.textureDimensions;
const mm = field.pitchMm;
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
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

const raw = new Uint8Array(gunzipSync(readFileSync(PATH)));
if (sha(raw) !== INPUT_RAW_SHA256) throw new Error('Este paso parte del atlas abdominal de la decisión 474: restáurelo antes');
const words = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
const roof = new Float64Array(NX * NY).fill(NaN),
  floor = new Float64Array(NX * NY).fill(NaN);
for (let c = 0; c < NX * NY; c++)
  for (let k = 0; k < NZ; k++)
    if (HALF[words[at(c % NX, Math.floor(c / NX), k)]] < 0) {
      roof[c] = field.originMm[2] + k * mm;
      if (Number.isNaN(floor[c])) floor[c] = roof[c];
    }
// La cara anterior de cada plano sagital: la columna más anterior con más de 12 mm de hígado.
const front = Array.from({ length: NX }, (_, i) => {
  for (let j = NY - 1; j >= 0; j--) if (roof[j * NX + i] - floor[j * NX + i] > 12) return field.originMm[1] + j * mm;
  return NaN;
});
const face = front.map((_, i) => {
  const near = front.slice(Math.max(0, i - BLUR), i + BLUR + 1).filter((y) => !Number.isNaN(y));
  return near.reduce((sum, y) => sum + y, 0) / near.length;
});
const top = blur(roof),
  bottom = blur(floor);
let removed = 0;
for (let i = 0; i < NX; i++) {
  const x = field.originMm[0] + i * mm;
  // Hacia el extremo izquierdo el lóbulo adelgaza y la rama portal lateral corre pegada a sus dos caras: la cúpula se apaga antes de
  // él, para no partirlo, y no hay cuña. La cuña tampoco llega a la fosa vesicular.
  const domeAt = (x: number) => smoothstep(...DOME_RIGHT_MM, x) * (1 - smoothstep(...DOME_LEFT_MM, x));
  const dome = domeAt(x),
    domeSlope = (domeAt(x + mm) - domeAt(x - mm)) / (2 * mm),
    lateral = smoothstep(-38, -18, x) * (1 - smoothstep(5, 27, x));
  const domed = DOME_DROP_MM * dome;
  for (let j = 0; j < NY; j++) {
    const c = j * NX + i,
      y = field.originMm[1] + j * mm,
      back = face[i] - y,
      // El caudado abraza la cava: la cuña empieza por delante de él.
      wedge = lateral * smoothstep(CAUDATE_MM[0], CAUDATE_MM[1], Math.hypot(x - CAVA[0], y - CAVA[1]));
    if (Number.isNaN(top[c]) || Number.isNaN(back)) continue;
    const u = Math.min(1.3, Math.max(0, 1 - back / DOME_BACK_MM));
    const ceiling = top[c] - domed * u * u + CLEAR_MM + apart(dome),
      ground = bottom[c] + wedge * Math.min(TAIL_MAX_MM, TAIL_SLOPE * Math.max(0, back - TAIL_FREE_MM)) - CLEAR_MM - apart(wedge);
    const ceilingCos = 1 / Math.hypot(1, (2 * domed * u) / DOME_BACK_MM, DOME_DROP_MM * domeSlope * u * u),
      groundCos = 1 / Math.hypot(1, TAIL_SLOPE);
    for (let k = 0; k < NZ; k++) {
      const d = HALF[words[at(i, j, k)]],
        z = field.originMm[2] + k * mm;
      // Lejos del órgano el campo ya vale su tope.
      if (d >= 16) continue;
      const cut = Math.max((z - ceiling) * ceilingCos, (ground - z) * groundCos);
      const next = Math.round(16 * Math.min(16, smax(d, cut))) / 16;
      if (!(next > d)) continue;
      if (d < 0 && next >= 0) removed++;
      words[at(i, j, k)] = next === 0 ? 0 : toHalf(next);
    }
  }
}
// El zlib del sistema (el de Python) comprime estos campos mejor que el de Node: es el que fija el tamaño del recurso. Los bytes van
// por archivo: con decenas de megas por la entrada estándar, los dos procesos pueden quedarse esperándose.
const dir = mkdtempSync(join(tmpdir(), 'liver-lobe-')),
  [plain, zipped] = [join(dir, 'raw'), join(dir, 'gz')];
writeFileSync(plain, raw);
const GZIP = 'import gzip,sys;a,b=sys.argv[1:];open(b,"wb").write(gzip.compress(open(a,"rb").read(),compresslevel=9,mtime=0))';
execFileSync('python3', ['-c', GZIP, plain, zipped], { timeout: 60_000 });
const packed = new Uint8Array(readFileSync(zipped));
rmSync(dir, { recursive: true });
console.log(`${((removed * mm ** 3) / 1000).toFixed(1)} ml menos de hígado`);
console.log(`gzipBytes ${packed.byteLength}\n  sha256Gzip ${sha(packed)}\n  sha256Raw ${sha(raw)}`);
if (process.argv.includes('--write')) writeFileSync(PATH, packed);
