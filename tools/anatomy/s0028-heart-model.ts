/**
 * Instala el corazón de s0028 (decisión 545) en dos huecos del atlas torácico: distancias a la sangre y a la cara externa en
 * telediástole, y desplazamiento a telesístole. No añade textura ni memoria: solo texeles que valían (16, 0).
 *
 *   node --import tsx tools/anatomy/s0028-heart-model.ts <carpeta> [--write]
 *
 * `<carpeta>` es la salida de `tools/anatomy/s0028-heart/build.py`: `heart_be.f32` (109×84×87 nodos, sangre y cara externa) y
 * `heart_u.f32` (37×30×32 nodos, desplazamiento), en orden x, y, z con z la más rápida.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toHalf } from '../../src/anatomy/halfFloat';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { HEART_FIELDS, HEART_MOTION } from '../../src/anatomy/people/s0028/heartModel';
import type { SourceVolume } from '../../src/anatomy/sourceVolume';
import { packAtlas, readAtlas } from './s0028-atlas-file';

const [, , folder, flag] = process.argv;
const raw = readAtlas('src/anatomy/s0028/thoracic-direct.gzip.bin');
const words = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
const [W, H] = B.thoracic.textureDimensions;
const floats = (name: string) => {
  const b = readFileSync(join(folder, name));
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const half = (x: number) => (x ? toHalf(x) : 0);
const put = (v: SourceVolume, i: number, j: number, k: number, r: number, g: number) => {
  const at = 2 * (((k + v.offset[2]) * H + j + v.offset[1]) * W + i + v.offset[0]);
  words[at] = half(r);
  words[at + 1] = half(g);
};

const be = floats('heart_be.f32'),
  [ny, nz, nx] = HEART_FIELDS.dimensions;
if (be.length !== 2 * nx * ny * nz) throw new Error('heart_be.f32 no tiene las dimensiones de HEART_FIELDS');
for (let x = 0; x < nx; x++)
  for (let y = 0; y < ny; y++)
    for (let z = 0; z < nz; z++) {
      const at = 2 * ((x * ny + y) * nz + z);
      put(HEART_FIELDS, y, z, x, be[at], be[at + 1]);
    }

const u = floats('heart_u.f32'),
  [mx, my, mz] = HEART_MOTION[0].dimensions;
if (u.length !== 3 * mx * my * mz) throw new Error('heart_u.f32 no tiene las dimensiones de HEART_MOTION');
for (let x = 0; x < mx; x++)
  for (let y = 0; y < my; y++)
    for (let z = 0; z < mz; z++) {
      const at = 3 * ((x * my + y) * mz + z);
      put(HEART_MOTION[0], x, y, z, u[at], u[at + 1]);
      put(HEART_MOTION[1], x, y, z, u[at + 2], 0);
    }

let blood = 0,
  wall = 0;
for (let i = 0; i < be.length; i += 2) {
  if (be[i] < 0) blood++;
  else if (be[i + 1] < 0) wall++;
}
const ml = (n: number) => ((n * HEART_FIELDS.pitchMm ** 3) / 1000).toFixed(0);
console.log(`corazón en telediástole: ${ml(blood)} ml de sangre y ${ml(wall)} ml de pared`);
packAtlas('thoracic', raw, flag === '--write');
