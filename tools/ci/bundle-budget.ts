// Aplica los techos centrales por activo y el de la clausura de s0028 a todo el JS de dist.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { bundleAssets } from './bundleAssets';
import { BUDGETS, KB, TEST_ONLY } from './bundleBudgets';
import { measurePersonBundles, type PersonBundleGraph } from './personBundles';

const dir = join(process.cwd(), 'dist');
let files: Array<{ file: string; size: number }>;
try {
  files = bundleAssets(dir);
} catch {
  console.error('bundle-budget: no existe dist — ejecuta `vite build` antes');
  process.exit(1);
}
let over = false;
let totalJs = 0;
const rows: string[][] = [];
for (const { file, size } of files) {
  const f = basename(file);
  if (f.endsWith('.js')) totalJs += size;
  const budget = BUDGETS.find(([re]) => re.test(f));
  const max = budget ? budget[1] : Infinity;
  // Un binario sin techo es un dato que nadie ha declarado: así no vuelve un atlas retirado (decisión 567).
  const ok = size <= max && (!!budget || !f.endsWith('.bin'));
  if (!ok) over = true;
  rows.push([
    TEST_ONLY.test(f) ? `${file} (solo pruebas)` : file,
    `${(size / KB).toFixed(1)} kB`,
    Number.isFinite(max) ? `${(max / KB).toFixed(0)} kB` : '—',
    ok ? 'ok' : 'OVER',
  ]);
}
const w = rows.reduce((m, r) => Math.max(m, r[0].length), 10);
for (const r of rows) console.log(`${r[0].padEnd(w)}  ${r[1].padStart(10)}  ${r[2].padStart(8)}  ${r[3]}`);
const graph = JSON.parse(readFileSync(join(dir, 'person-bundle-graph.json'), 'utf8')) as PersonBundleGraph;
const emittedJs = files
  .filter((f) => f.file.endsWith('.js'))
  .map((f) => f.file)
  .sort();
if (JSON.stringify(emittedJs) !== JSON.stringify(graph.chunks.map((c) => c.file).sort())) throw new Error('JS sin procedencia en dist');
for (const chunk of graph.chunks) {
  const bytes = readFileSync(join(dir, chunk.file));
  if (bytes.length !== chunk.bytes || createHash('sha256').update(bytes).digest('hex') !== chunk.sha256)
    throw new Error(`JS alterado: ${chunk.file}`);
}
const { s0028 } = measurePersonBundles(graph);
console.log(`s0028: ${s0028.bytes} B / ${s0028.ceiling} B; margen ${s0028.margin} B`);
console.log(`Unión de todo dist: ${totalJs} B`);
if (over) {
  console.error('bundle-budget: presupuesto por archivo superado o binario sin techo');
  process.exit(1);
}
