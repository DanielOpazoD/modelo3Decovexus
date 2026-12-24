/**
 * Vuelca los campos de s0028 alrededor del corazón (mm, marco del modelo) para `register.py`, `warp.py` y `place.py`:
 *
 *   node --import tsx tools/anatomy/s0028-heart/export-fields.ts <carpeta>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadS0028 } from '../s0028Windows';

const out = process.argv[2];
if (!out) throw new Error('Falta la carpeta de salida');
mkdirSync(out, { recursive: true });
const { scene } = loadS0028();
const source = scene.person.cpu.regional!.s0028SourceValue;
const lo = [-75, -65, -60],
  n = [110, 90, 100],
  mm = 1.5;
for (const name of ['heart', 'lung', 'liver'] as const) {
  const field = new Float32Array(n[0] * n[1] * n[2]);
  let at = 0;
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++) field[at++] = source([lo[0] + i * mm, lo[1] + j * mm, lo[2] + k * mm], name).d;
  writeFileSync(join(out, `${name}.f32`), field);
}
writeFileSync(join(out, 'grid.json'), JSON.stringify({ lo, n, mm }));
