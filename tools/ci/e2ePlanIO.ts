import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browserShardCount, listedTestIds, verifyShardPlans, type ListedReport } from './e2eShardPlan';
import { balanceTests, selectorsOf, verifyExecutedReport, type ExecutedReport } from './e2eWeightedPlan';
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

// Check prueba todas las listas nativas y cada corredor prueba la que ejecutará. El veredicto
// reconstruye el reparto desde la colección actual y lo contrasta con lo ejecutado en Chromium.
export function shardLists(
  shards: ReturnType<typeof balanceTests>['shards'],
  target: number | 'veredicto' | undefined,
  list: (index: number, selectors: string) => ListedReport,
) {
  if (target !== undefined && target !== 'veredicto' && (!Number.isInteger(target) || target < 1 || target > shards.length))
    throw new Error('Invalid execution shard');
  return shards.map((s, i) => {
    const expected = s.tests.map((t) => t.id);
    if (target === undefined || target === i + 1) {
      const report = list(i + 1, s.tests.map((t) => t.selector).join('\n') + '\n');
      verifyShardPlans(expected, [listedTestIds(report)]);
    }
    return expected;
  });
}

/** El plan de la grada: toda la colección en la completa; en la esencial, las pruebas de `e2e/esencial.txt`. */
export function writePlan(target?: number | 'veredicto', grada: Grada = gradaActual()) {
  const scripts = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts;
  if (scripts.e2e !== 'playwright test') throw new Error('Unverified E2E command');
  const count = browserShardCount(readFileSync('.github/workflows/ci.yml', 'utf8'));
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
  const shards = shardLists(balanced.shards, target, (index, selectors) => {
    const path = `.validation/e2e-shard-${index}.txt`;
    writeFileSync(path, selectors);
    return collectTests(path);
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

type Plan = Pick<ReturnType<typeof writePlan>, 'grada' | 'total' | 'count' | 'all' | 'shards'>;
export type ExecutionMetadata = { index: number; total: number; sourceSha: string; plan: Plan };

export function verifyShardExecution(plan: Plan, index: number, expectedSha: string, metadata: ExecutionMetadata, report: ExecutedReport) {
  if (
    metadata.index !== index ||
    metadata.total !== plan.count ||
    metadata.sourceSha !== expectedSha ||
    metadata.plan.grada !== plan.grada ||
    metadata.plan.total !== plan.total ||
    metadata.plan.count !== plan.count ||
    JSON.stringify(metadata.plan.all) !== JSON.stringify(plan.all) ||
    JSON.stringify(metadata.plan.shards) !== JSON.stringify(plan.shards)
  )
    throw new Error(`Execution identity differs for shard ${index}`);
  return verifyExecutedReport(report, plan.shards[index - 1]);
}
