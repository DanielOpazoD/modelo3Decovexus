/**
 * Reproduce la decisión 482 sobre el rótulo derecho original, con NumPy/SciPy.
 * Tras la primera instalación, extraer el módulo de la base:
 *   git show 7596997:src/anatomy/s0028RenalInteriorRuns.ts > /tmp/s0028-renal-base.ts
 *   node --import tsx tools/anatomy/s0028-renal-columns.ts /tmp/s0028-renal-base.ts
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { s0028RenalRunCodes } from '../../src/anatomy/people/s0028/solids';
import { S0028_RENAL_INTERIOR } from '../../src/anatomy/s0028RenalInteriorData';
import { S0028_RENAL_INTERIOR_RUNS as installed } from '../../src/anatomy/s0028RenalInteriorRuns';
import { encodeS0028RenalRuns, S0028_RENAL_RUNS_FORMAT } from './s0028RenalRuns';

const reference = process.argv[2];
const { dimensions } = S0028_RENAL_INTERIOR.boxes[0];
const right = reference ? (await import(pathToFileURL(resolve(reference)).href)).S0028_RENAL_INTERIOR_RUNS[0] : installed[0];
const codes = s0028RenalRunCodes(right, dimensions[0] * dimensions[1] * dimensions[2]);
const before = createHash('sha256').update(codes).digest('hex');
if (before !== 'f36f59dfbf83c5a866785393a85b3e2ae32e059f5b847c2cf45cdf2628ceeec2')
  throw new Error('Las columnas se estiman sobre el rótulo original de la decisión 387');

const script = fileURLToPath(new URL('./s0028-renal-columns.py', import.meta.url));
const job = spawnSync(process.env.PYTHON_S0028 ?? 'python3', [script, ...dimensions.map(String)], { input: codes });
if (job.error) throw job.error;
if (job.status !== 0 || job.stdout.length !== codes.length) throw new Error('Falló la estimación de columnas: ' + job.stderr);
const count = job.stdout.reduce((sum, value, i) => {
  if (value === codes[i]) return sum;
  if (!((codes[i] === 9 && value === 10) || (codes[i] === 10 && value === 9))) throw new Error('Se modificó tejido ajeno al parénquima');
  return sum + 1;
}, 0);
if (!count) throw new Error('Reconstrucción vacía');
writeFileSync(
  'src/anatomy/s0028RenalInteriorRuns.ts',
  '/** Interior de s0028 instalado y estirado (341, 387). Columnas derechas estimadas en la decisión 482.\n' +
    ' * ' +
    S0028_RENAL_RUNS_FORMAT +
    '\n */\nexport const S0028_RENAL_INTERIOR_RUNS = ' +
    JSON.stringify([encodeS0028RenalRuns(job.stdout), installed[1]]) +
    ' as const;\n',
);
console.log(`${count} vóxeles repuestos en las pirámides y columnas derechas`);
