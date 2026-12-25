/**
 * Separa el pulmón de la cava en el atlas torácico de s0028 (decisión 375). En el TAC la base del pulmón derecho queda pegada a la
 * cava suprahepática y su máscara pisa el tubo idealizado del vaso: la línea pleural salía adosada a la pared posterior de la cava.
 * El pulmón se retira hasta `GAP_MM` de la luz más llena de los ocho casos (resta del vaso dilatado: d' = max(d, GAP_MM − c), con c la
 * distancia a esa luz): con la separación del reposo, la cava dilatada salía recortada por detrás (decisión 558). Es un máximo, así
 * que se aplica sobre el recurso vigente (el corazón se modificó después); el resultado se fija en el descriptor y las mallas 3D se
 * rehacen con `build-s0028-surfaces.ts`.
 *
 *   node --import tsx tools/anatomy/s0028-lung-cava.ts [--write]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { HALF, toHalf } from '../../src/anatomy/halfFloat';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { tubeQuery } from '../../src/anatomy/primitives';
import { DIAPHRAGM_THICKNESS_MM } from '../../src/anatomy/tissues';
import type { Vec3 } from '../../src/core/vec3';
import { loadS0028 } from './s0028Windows';

const ASSET = 'src/anatomy/s0028/thoracic-direct.gzip.bin';
const INPUT_RAW_SHA256 = 'bcd97f9ec40efb45344ea331f7883a23105509efc5be53f9de68023504813845';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const raw = new Uint8Array(gunzipSync(readFileSync(ASSET)));
if (sha(raw) !== INPUT_RAW_SHA256)
  throw new Error('Este paso parte de otro atlas torácico: si el vigente es posterior, cambie INPUT_RAW_SHA256 por su huella');
const words = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
const { scene } = loadS0028();
const cava = scene.vessels.filter((v) => v.flowFactor === undefined && String(v.id).startsWith('ivc'));
if (cava.length !== 2) throw new Error('Se esperaban los dos tramos de la cava');
/** La cava más llena de los ocho casos (32 mm, redonda): su escala sobre el radio de reposo. La vigila `s0028IvcSite.test.ts`. */
const FULLEST: Record<string, number> = { ivcInfra: 1.62, ivcSupra: 1.4 };
/** Pared de la cava, media lámina del diafragma (la otra media cede contra el vaso lleno) y un resto para la rejilla de 1,5 mm. */
const GAP_MM = Math.max(...cava.map((v) => v.wallMm)) + DIAPHRAGM_THICKNESS_MM / 2 + 0.2;
const full = cava.map((v) => ({ tube: { ...v.tube, apScale: 1 }, scale: FULLEST[v.id] }));
/**
 * Máximo con el canto redondeado: donde el corte llega al borde inferior del pulmón, la pleura acababa en una esquina recta. Con más
 * radio, en la intercostal la línea del diafragma se quedaba corta antes de llegar a la cava.
 */
const ROUND_MM = 8;
const roundedMax = (a: number, b: number) => Math.max(a, b) + Math.max(0, ROUND_MM - Math.abs(a - b)) ** 2 / (4 * ROUND_MM);
const lung = B.fields.find((f) => f.name === 'lung')!;
const [W, H] = B.thoracic.textureDimensions;
// Caja de los ejes de la cava con el alcance del cambio: fuera de ella solo queda pulmón profundo, que no se dibuja.
const reach = GAP_MM + 16 + Math.max(...full.flatMap((v) => v.tube.nodes.map((n) => n.r * v.scale)));
const lo = [0, 1, 2].map((a) => Math.min(...cava.flatMap((v) => v.tube.nodes.map((n) => n.p[a]))) - reach);
const hi = [0, 1, 2].map((a) => Math.max(...cava.flatMap((v) => v.tube.nodes.map((n) => n.p[a]))) + reach);
let changed = 0,
  removed = 0,
  deepest = 0;
for (let k = 0; k < lung.dimensions[2]; k++)
  for (let j = 0; j < lung.dimensions[1]; j++)
    for (let i = 0; i < lung.dimensions[0]; i++) {
      const p: Vec3 = [lung.originMm[0] + i * lung.pitchMm, lung.originMm[1] + j * lung.pitchMm, lung.originMm[2] + k * lung.pitchMm];
      if (p.some((v, a) => v < lo[a] || v > hi[a])) continue;
      const at = 2 * ((k + lung.offset[2]) * W * H + (j + lung.offset[1]) * W + i + lung.offset[0]);
      const d = HALF[words[at]];
      const c = Math.min(...full.map((v) => tubeQuery(p, v.tube, v.scale).d));
      // 1/8 mm junto a la pleura, que es lo único que se dibuja, y 2 mm lejos de ella: así el recurso no pasa de su presupuesto.
      const target = Math.min(16, roundedMax(d, GAP_MM - c));
      const step = Math.abs(target) < 3 ? 1 / 8 : 2;
      const next = step * Math.round(target / step);
      if (!(target > d + 1 / 32) || !(next > d)) continue;
      words[at] = next === 0 ? 0 : toHalf(next);
      changed++;
      if (d < 0 && next >= 0) removed++;
      if (d < 0 && next >= 0) deepest = Math.max(deepest, -d);
    }
// El zlib del sistema (el de Python) comprime este campo un 2,5 % mejor que el de Node: es el que fija el tamaño del recurso.
const packed = new Uint8Array(
  execFileSync(
    'python3',
    ['-c', 'import gzip,sys;sys.stdout.buffer.write(gzip.compress(sys.stdin.buffer.read(),compresslevel=9,mtime=0))'],
    {
      input: raw,
      maxBuffer: 1 << 28,
    },
  ),
);
console.log(
  `separación ${GAP_MM} mm; nodos cambiados ${changed}; vóxeles que dejan de ser pulmón ${removed} (${((removed * lung.pitchMm ** 3) / 1000).toFixed(1)} ml)`,
);
console.log(`el vóxel retirado más profundo estaba ${deepest.toFixed(1)} mm dentro del pulmón`);
console.log(`gzipBytes ${packed.byteLength}\nsha256Gzip ${sha(packed)}\nsha256Raw ${sha(raw)}`);
if (process.argv.includes('--write')) writeFileSync(ASSET, packed);
