import { createHash } from 'node:crypto';
import { SUELO_ESENCIAL, type Grada } from './grada';
export type ValidationPhase = 'core' | 'matrix';
export function assertValidationPhase(value: unknown): asserts value is ValidationPhase {
  if (value !== 'core' && value !== 'matrix') throw new Error('Unknown validation phase');
}
export function validationArgs(phase: ValidationPhase, workers?: number): string[] {
  assertValidationPhase(phase);
  if (workers !== undefined && (!Number.isSafeInteger(workers) || workers < 1)) throw new Error('Invalid validation workers');
  return [
    'node_modules/vitest/vitest.mjs',
    'run',
    ...(phase === 'core' ? ['--coverage'] : []),
    '--testTimeout=180000',
    '--reporter=default',
    '--reporter=json',
    `--outputFile=.validation/${phase}.json`,
    ...(workers === undefined ? [] : [`--maxWorkers=${workers}`]),
  ];
}
/** Donde cada fragmento de core deja su informe y de donde los toma la reunión. */
export const CORE_BLOBS = '.validation/core-blobs';
/** Fragmento i/n de core: mismas pruebas y plazo, informe binario para reunir después; los umbrales se juzgan al reunir. */
export function coreShardArgs(shard: string): string[] {
  const [index, total] = shard.split('/').map(Number);
  if (!/^\d+\/\d+$/.test(shard) || index < 1 || index > total) throw new Error('Invalid core shard');
  return [
    'node_modules/vitest/vitest.mjs',
    'run',
    '--coverage',
    ...['lines', 'functions', 'statements', 'branches'].map((metric) => `--coverage.thresholds.${metric}=0`),
    '--testTimeout=180000',
    '--reporter=default',
    '--reporter=blob',
    `--outputFile.blob=${CORE_BLOBS}/blob-${index}-${total}.json`,
    `--shard=${shard}`,
  ];
}
/**
 * Reúne los fragmentos de core en el informe y la cobertura de siempre. La grada completa juzga los umbrales de
 * vite.config.ts; la esencial, que solo corrió la capa rápida, su suelo propio.
 */
export function coreMergeArgs(grada: Grada = 'completa'): string[] {
  return [
    'node_modules/vitest/vitest.mjs',
    `--merge-reports=${CORE_BLOBS}`,
    // En una terminal interactiva vitest arranca vigilando y se niega a reunir informes.
    '--watch=false',
    '--coverage',
    ...(grada === 'esencial' ? Object.entries(SUELO_ESENCIAL).map(([metric, floor]) => `--coverage.thresholds.${metric}=${floor}`) : []),
    '--reporter=default',
    '--reporter=json',
    '--outputFile=.validation/core.json',
  ];
}
/** Los fragmentos por reunir son exactamente blob-1-n … blob-n-n de un mismo reparto: ni falta uno ni sobra otro de una ejecución anterior. */
export function assertCoreBlobs(names: readonly string[]): number {
  const parts = names.map((name) => /^blob-(\d+)-(\d+)\.json$/.exec(name));
  const total = Number(parts[0]?.[2]);
  const indices = parts.map((part) => (part && Number(part[2]) === total ? Number(part[1]) : NaN)).sort((a, b) => a - b);
  if (!(total >= 1) || indices.length !== total || indices.some((index, i) => index !== i + 1))
    throw new Error(`Core shard reports are not one complete set: ${names.join(', ') || 'none'}`);
  return total;
}
/** Una reunión sin mapas de cobertura da «Unknown% (0/0)» y pasa los umbrales: la cobertura reunida debe haber medido algo. */
export function assertCoverageMeasured(summary: unknown): void {
  const total = (summary as { total?: Record<string, { total?: unknown; pct?: unknown }> } | null)?.total;
  for (const metric of ['lines', 'functions', 'statements', 'branches']) {
    const entry = total?.[metric];
    if (!(typeof entry?.total === 'number' && entry.total > 0 && typeof entry.pct === 'number' && Number.isFinite(entry.pct)))
      throw new Error(`Merged coverage measured nothing: ${metric}`);
  }
}
export function validationEvidence(phase: ValidationPhase, sourceSha: string, report: string) {
  assertValidationPhase(phase);
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error('Invalid validation source SHA');
  return { version: 1, phase, sourceSha, reportSha256: createHash('sha256').update(report).digest('hex') };
}
export function verifyValidationEvidence(phase: ValidationPhase, sourceSha: string, report: string, evidence: unknown): void {
  const expected = validationEvidence(phase, sourceSha, report);
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) throw new Error('Missing validation evidence');
  for (const key of Object.keys(expected) as Array<keyof typeof expected>)
    if ((evidence as Partial<typeof expected>)[key] !== expected[key]) throw new Error(`Validation evidence differs: ${key}`);
}
