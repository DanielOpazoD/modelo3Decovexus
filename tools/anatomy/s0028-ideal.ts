/**
 * Anatomía ideal de s0028, entera y desde sus fuentes fijadas (decisiones 559 a 564): costillas, pared, resto de órganos, hígado, pulmón
 * junto a la cava (558), mallas 3D y testigos de la pared. Cada paso saca su campo de partida del historial y escribe solo el suyo en el
 * atlas del árbol, así que la misma orden da los mismos bytes las veces que se repita. Tarda unos tres minutos.
 *
 *   node --import tsx tools/anatomy/s0028-ideal.ts
 *
 * Después, si cambió algún recurso: `s0028Precomputed.test.ts` (huella de las mallas) y `npx vite build && node --import tsx
 * tools/docs/estado.ts --write`. Un paso posterior sobre uno de estos campos se repite detrás de esta orden.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 's0028-ideal-'));
/** Un archivo del historial, en una ruta que leen los pasos. */
const past = (commit: string, path: string): string => {
  const out = join(dir, `${commit}-${path.split('/').at(-1)}`);
  writeFileSync(out, execFileSync('git', ['cat-file', 'blob', `${commit}:src/anatomy/${path}`], { maxBuffer: 2 ** 26 }));
  return out;
};
const node = (tool: string, ...args: string[]) => {
  console.log(`\n== ${tool}`);
  execFileSync('node', ['--import', 'tsx', `tools/anatomy/${tool}.ts`, ...args], { stdio: 'inherit' });
};
const abdominal = past('c91694b3', 's0028/abdominal-direct.gzip.bin'),
  thoracic = past('c91694b3', 's0028/thoracic-direct.gzip.bin'),
  capacity = past('c91694b3', 's0028/annotation-capacity.gzip.bin'),
  interior = past('c91694b3', 's0028RenalInteriorRuns.json');
node('s0028-ribs', thoracic, '--write');
node('s0028-wall-ideal', abdominal, capacity, '--write');
node('s0028-organs-smooth', abdominal, thoracic, interior, '--write');
// El hígado, el último: se asienta en todos los demás. Parte del de la decisión 474.
node('s0028-liver-ideal', past('12d58cfd', 's0028/abdominal-direct.gzip.bin'), '--write');
// El pulmón deja sitio a la cava más llena (558) sobre su contorno ya liso.
node('s0028-lung-cava', '--write');
node('build-s0028-surfaces');
const written = ['s0028SurfaceData.ts', 's0028WallData.ts', 's0028SolidsData.ts', 'people/s0028/descriptor.ts'].map(
  (f) => `src/anatomy/${f}`,
);
execFileSync('npx', ['prettier', '--write', ...written], { stdio: 'inherit' });
node('s0028-wall-witnesses', '--write');
const fixtures = ['conflict-witnesses', 'wall-chart'].map((f) => `src/validation/fixtures/s0028-${f}.json`);
execFileSync('npx', ['prettier', '--write', ...fixtures], { stdio: 'inherit' });
rmSync(dir, { recursive: true });
