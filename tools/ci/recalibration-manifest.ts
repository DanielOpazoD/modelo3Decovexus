/** Manifiesto de `recalibrate-e2e.ts` a partir de recibos ya verificados por `npm run workspace:ci`. No descarga nada. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { recalibrationSource, type AcceptanceReceipt } from './acceptanceReceipt';

const [receipts, evidence, output, ...runs] = process.argv.slice(2);
if (!receipts || !evidence || !output || !runs.length)
  throw new Error('Usage: node --import tsx tools/ci/recalibration-manifest.ts recibos evidencia manifiesto.json run...');
const manifest = runs.map((run) => {
  const receipt = JSON.parse(readFileSync(join(receipts, run, 'acceptance-receipt.json'), 'utf8')) as AcceptanceReceipt;
  return recalibrationSource(receipt, Number(run), join(evidence, run), (path) => readFileSync(path));
});
writeFileSync(output, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
console.log(`Tiempos de ${manifest.length} ejecuciones contrastados con sus recibos: ${manifest.map((m) => m.runId).join(', ')}`);
