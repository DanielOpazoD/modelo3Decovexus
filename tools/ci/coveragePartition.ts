/** Exhaustive IQ/pose matrices run without V8 instrumentation; representative anatomy still contributes coverage. */
export const EXHAUSTIVE_MATRIX_FILES = [
  'src/validation/examChain.test.ts',
  'src/validation/examChainScale.test.ts',
  'src/validation/examChainScalePatterns.test.ts',
  'src/validation/liverContourPoseMatrix.test.ts',
  'src/validation/pwPopulation.test.ts',
  'src/validation/portalTrunkWindow.test.ts',
  'src/validation/portalSubcostalWindow.test.ts',
  'src/validation/s0028Scales.test.ts',
  'src/validation/s0028ScalesTraps.test.ts',
] as const;

export type CoveragePartition = 'all' | 'core' | 'matrix';

/**
 * Exact file partition, fail-closed on missing matrix files, duplicates or incompatible selection. The essential tier
 * (decisión 591) runs `core` with the fast tier only: `slow` names the files it leaves to the nightly run.
 */
export function coverageFiles(files: readonly string[], partition: string, tier: string, slow: readonly string[] = []): string[] {
  if (!['all', 'core', 'matrix'].includes(partition)) throw new Error(`Unknown coverage partition: ${partition}`);
  const fastCore = partition === 'core' && tier === 'fast';
  if (partition !== 'all' && tier !== 'all' && !fastCore)
    throw new Error('Coverage partitions require VITEST_TIER=all, or the fast tier of core');
  if (fastCore && (!slow.length || slow.some((file) => !files.includes(file))))
    throw new Error('The fast tier of core needs the slow files');
  if (new Set(files).size !== files.length) throw new Error('Duplicate validation file');
  if (partition === 'all') return [...files];
  const matrix = new Set<string>();
  for (const target of EXHAUSTIVE_MATRIX_FILES) {
    const matches = files.filter((file) => file.replaceAll('\\', '/').endsWith('/' + target) || file.replaceAll('\\', '/') === target);
    if (matches.length !== 1) throw new Error(`Expected exactly one validation file: ${target}`);
    matrix.add(matches[0]);
  }
  const later = new Set(fastCore ? slow : []);
  return files.filter((file) => (partition === 'matrix' ? matrix.has(file) : !matrix.has(file) && !later.has(file)));
}

export interface ValidationReport {
  success: boolean;
  numPendingTests: number;
  numTodoTests: number;
  testResults: Array<{ name: string; status: string }>;
}

/** Successful exit alone is not enough: every planned suite must be present, once, with no skipped tests. */
export function verifyReportedFiles(expected: readonly string[], report: ValidationReport): void {
  if (!report.success || report.numPendingTests !== 0 || report.numTodoTests !== 0 || !Array.isArray(report.testResults))
    throw new Error('Incomplete validation report');
  const actual = report.testResults.map((r) => r.name.replaceAll('\\', '/')).sort();
  const wanted = expected.map((p) => p.replaceAll('\\', '/')).sort();
  if (JSON.stringify(actual) !== JSON.stringify(wanted) || report.testResults.some((r) => r.status !== 'passed'))
    throw new Error('Validation report does not match the planned files');
}
