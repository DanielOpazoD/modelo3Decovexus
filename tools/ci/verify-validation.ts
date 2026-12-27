import { execFileSync } from 'node:child_process';
import { verifyValidationEvidence } from './validationEvidence';
/** Check the successful runs of this tier cover every suite it plans, without duplicates or omissions. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { coverageFiles, verifyReportedFiles, type ValidationReport } from './coveragePartition';
import { capaDe, fasesDe, gradaActual } from './grada';
import { testTierFiles } from './testTiers';

const root = process.cwd();
const sourceSha = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((p) => p.endsWith('.test.ts'))
  .map((p) => join(root, 'src', p));
const grada = gradaActual(),
  slow = testTierFiles(join(root, 'src')).slow;
for (const partition of fasesDe(grada)) {
  const raw = readFileSync(join(root, '.validation', partition + '.json'), 'utf8');
  const evidence: unknown = JSON.parse(readFileSync(join(root, '.validation', partition + '.source.json'), 'utf8'));
  verifyValidationEvidence(partition, sourceSha, raw, evidence);
  const report = JSON.parse(raw) as ValidationReport;
  const expected = coverageFiles(files, partition, capaDe(grada), slow);
  verifyReportedFiles(expected, report);
  console.log(`${grada} · ${partition}: ${expected.length} files verified, no omissions or duplicates; source ${sourceSha}`);
}
