/** Lectura y reescritura de los dos atlas de s0028 para los pasos que idealizan un órgano (`s0028-liver-ideal`, `s0028-heart-smooth`). */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { toHalf } from '../../src/anatomy/halfFloat';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';

export const DESCRIPTOR = 'src/anatomy/people/s0028/descriptor.ts',
  WALL_DATA = 'src/anatomy/s0028WallData.ts',
  MANIFEST = 'src/anatomy/s0028/candidate-manifest.bin';
type Atlas = 'abdominal' | 'thoracic';
const pathOf = (asset: Atlas) => `src/anatomy/s0028/${asset}-direct.gzip.bin`;
export const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
/** El atlas de `path`: el paso parte del recurso original, sacado del historial, y escribe el vigente. */
export const readAtlas = (path: string) => new Uint8Array(gunzipSync(readFileSync(path)));

/** Cambia en `path` todas las apariciones de cada valor; falla si alguno no está, para no dejar una cifra vieja. */
export function replaceIn(path: string, changes: readonly (readonly [string, string])[]): void {
  let text = readFileSync(path, 'utf8');
  for (const [from, to] of changes) {
    if (!text.includes(from)) throw new Error(`${path} no contiene ${from}`);
    text = text.replaceAll(from, to);
  }
  writeFileSync(path, text);
}

/** Gzip reproducible de un recurso (nivel 9, sin fecha). */
export function gzipped(raw: Uint8Array): Uint8Array {
  // El zlib del sistema (el de Python) comprime estos campos mejor que el de Node: es el que fija el tamaño del recurso. Los bytes van
  // por archivo: con decenas de megas por la entrada estándar, los dos procesos pueden quedarse esperándose.
  const dir = mkdtempSync(join(tmpdir(), 's0028-atlas-')),
    [plain, zipped] = [join(dir, 'raw'), join(dir, 'gz')];
  writeFileSync(plain, raw);
  const GZIP = 'import gzip,sys;a,b=sys.argv[1:];open(b,"wb").write(gzip.compress(open(a,"rb").read(),compresslevel=9,mtime=0))';
  execFileSync('python3', ['-c', GZIP, plain, zipped], { timeout: 600_000 });
  const packed = new Uint8Array(readFileSync(zipped));
  rmSync(dir, { recursive: true });
  return packed;
}

/** Comprime el atlas y, con `write`, lo guarda y fija sus bytes y hashes en el descriptor y en el manifiesto. */
export function packAtlas(asset: Atlas, raw: Uint8Array, write: boolean): void {
  const packed = gzipped(raw);
  const old = B[asset];
  console.log(`gzipBytes ${old.gzipBytes} → ${packed.byteLength}\n  sha256Gzip ${sha(packed)}\n  sha256Raw ${sha(raw)}`);
  if (!write) return;
  writeFileSync(pathOf(asset), packed);
  const hashes = [
    [old.sha256Gzip, sha(packed)],
    [old.sha256Raw, sha(raw)],
  ] as const;
  replaceIn(DESCRIPTOR, [[`gzipBytes: ${old.gzipBytes}`, `gzipBytes: ${packed.byteLength}`], ...hashes]);
  // El manifiesto vigente se lee del archivo, no del descriptor cargado: un paso puede guardar los dos atlas.
  const manifestBefore = new Uint8Array(readFileSync(MANIFEST));
  replaceIn(MANIFEST, [
    [`"gzipBytes": ${old.gzipBytes}`, `"gzipBytes": ${packed.byteLength}`],
    [`"bytes": ${old.gzipBytes}`, `"bytes": ${packed.byteLength}`],
    ...hashes,
  ]);
  const manifest = new Uint8Array(readFileSync(MANIFEST));
  replaceIn(WALL_DATA, [
    [`bytes: ${manifestBefore.byteLength},`, `bytes: ${manifest.byteLength},`],
    [sha(manifestBefore), sha(manifest)],
  ]);
}

/** Distancia tal como se guarda: a 1/8 mm cerca del borde y al milímetro lejos de él, donde solo cuenta el orden de magnitud. */
export function storedDistance(d: number): number {
  const step = Math.abs(d) < 5 ? 1 / 8 : 1,
    stored = Math.round(Math.min(16, Math.max(-16, d)) / step) * step;
  return stored ? toHalf(stored) : 0;
}

export type Grid = readonly [number, number, number];

/** Distancia euclídea exacta (mm) de cada vóxel al más cercano de `mask` (Felzenszwalb y Huttenlocher, un eje cada vez). */
export function distanceTo(mask: Uint8Array, N: Grid, mm: number): Float64Array {
  const f = Float64Array.from(mask, (m) => (m ? 0 : 1e12));
  for (const [axis, stride] of [1, N[0], N[0] * N[1]].entries()) {
    const n = N[axis],
      line = new Float64Array(n),
      v = new Int32Array(n),
      z = new Float64Array(n + 1);
    for (let start = 0; start < f.length; start++) {
      if (Math.floor(start / stride) % n) continue;
      for (let q = 0; q < n; q++) line[q] = f[start + q * stride];
      let k = 0;
      v[0] = 0;
      z[0] = -Infinity;
      z[1] = Infinity;
      for (let q = 1; q < n; q++) {
        let s: number;
        do s = (line[q] + q * q - line[v[k]] - v[k] * v[k]) / (2 * (q - v[k]));
        while (s <= z[k] && --k >= 0);
        v[++k] = q;
        z[k] = s;
        z[k + 1] = Infinity;
      }
      for (let q = 0, j = 0; q < n; q++) {
        while (z[j + 1] < q) j++;
        f[start + q * stride] = (q - v[j]) ** 2 + line[v[j]];
      }
    }
  }
  return f.map((d) => Math.sqrt(d) * mm);
}

/** Alisado gaussiano separable de desviación `sigma` (vóxeles), con el borde repetido. */
export function gaussian(field: Float64Array, N: Grid, sigma: number): Float64Array {
  const reach = Math.ceil(3 * sigma);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2));
  const total = kernel.reduce((sum, w) => sum + w, 0);
  let out = field;
  for (const [axis, stride] of [1, N[0], N[0] * N[1]].entries()) {
    const n = N[axis],
      input = out,
      line = new Float64Array(n + 2 * reach);
    out = new Float64Array(field.length);
    for (let start = 0; start < field.length; start++) {
      if (Math.floor(start / stride) % n) continue;
      for (let q = -reach; q < n + reach; q++) line[q + reach] = input[start + Math.min(n - 1, Math.max(0, q)) * stride];
      for (let q = 0; q < n; q++) {
        let sum = 0;
        for (let o = 0; o <= 2 * reach; o++) sum += kernel[o] * line[q + o];
        out[start + q * stride] = sum / total;
      }
    }
  }
  return out;
}
