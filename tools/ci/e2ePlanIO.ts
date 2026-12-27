import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browserShardCount, listedTestIds, verifyShardPlans, type ListedReport } from './e2eShardPlan';
import { balanceTests, selectorsOf } from './e2eWeightedPlan';
import { gradaActual, lineasEsenciales, PRESUPUESTO_E2E_ESENCIAL_MS, pruebasEsenciales, type Grada } from './grada';

export function collectTests(listFile?: string): ListedReport {
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        'node_modules/@playwright/test/cli.js',
        'test',
        '--forbid-only',
        '--list',
        '--reporter=json',
        ...(listFile ? ['--test-list', listFile] : []),
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, CI: '1' },
        maxBuffer: 10 * 1024 * 1024,
        timeout: 60000,
      },
    ),
  ) as ListedReport;
}

/** El plan de la grada: toda la colección en la completa; en la esencial, las pruebas de `e2e/esencial.txt`. */
export function writePlan(verifyIndex?: number, grada: Grada = gradaActual()) {
  const scripts = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts;
  if (scripts.e2e !== 'playwright test') throw new Error('Unverified E2E command');
  const count = browserShardCount(readFileSync('.github/workflows/ci.yml', 'utf8'));
  if (verifyIndex !== undefined && (!Number.isInteger(verifyIndex) || verifyIndex < 1 || verifyIndex > count))
    throw new Error('Invalid execution shard');
  const started = Date.now(),
    collected = selectorsOf(collectTests());
  const tests = grada === 'esencial' ? pruebasEsenciales(collected, lineasEsenciales(readFileSync('e2e/esencial.txt', 'utf8'))) : collected;
  const all = tests.map((t) => t.id);
  const history = JSON.parse(readFileSync('tools/ci/e2eTimingWeights.json', 'utf8')) as { durationMs: Record<string, number> };
  const balanced = balanceTests(tests, history.durationMs, count);
  const estimated = balanced.shards.reduce((sum, s) => sum + s.estimatedMs, 0);
  if (grada === 'esencial' && estimated > PRESUPUESTO_E2E_ESENCIAL_MS)
    throw new Error(`La e2e esencial cuesta ${Math.round(estimated / 60000)} min: pasa de su presupuesto; alguna prueba va a la noche`);
  mkdirSync('.validation', { recursive: true });
  const shards = balanced.shards.map((s, i) => {
    const path = `.validation/e2e-shard-${i + 1}.txt`;
    writeFileSync(path, s.tests.map((t) => t.selector).join('\n') + '\n');
    const expected = s.tests.map((t) => t.id);
    if (verifyIndex === undefined || verifyIndex === i + 1) verifyShardPlans(expected, [listedTestIds(collectTests(path))]);
    return expected;
  });
  verifyShardPlans(all, shards);
  const plan = {
    grada,
    collectionOnly: true,
    elapsedMs: Date.now() - started,
    total: all.length,
    count,
    all,
    shards,
    estimatedMs: balanced.shards.map((s) => s.estimatedMs),
    fallbackMs: balanced.fallbackMs,
  };
  writeFileSync('.validation/e2e-shards.json', JSON.stringify(plan, null, 2) + '\n');
  console.log(
    `E2E ${grada}: ${all.length} of ${collected.length} tests, ${count} disjoint cost-balanced lists; no omissions. Estimated seconds: ${plan.estimatedMs.map((n) => Math.round(n / 1000)).join(', ')}`,
  );
  return plan;
}
