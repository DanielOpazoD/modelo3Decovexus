import { describe, expect, it } from 'vitest';
import {
  assertCoreBlobs,
  assertCoverageMeasured,
  assertValidationPhase,
  coreMergeArgs,
  coreShardArgs,
  validationArgs,
  validationEvidence,
  verifyValidationEvidence,
} from '../../tools/ci/validationEvidence';
import { SUELO_ESENCIAL } from '../../tools/ci/grada';
const sha = 'a'.repeat(40);
const report = '{"success":true}';
describe('procedencia de fases CI paralelas', () => {
  it('vincula el informe exacto con fase y commit', () => {
    for (const phase of ['core', 'matrix'] as const) {
      const evidence = validationEvidence(phase, sha, report);
      expect(evidence.reportSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(() => verifyValidationEvidence(phase, sha, report, evidence)).not.toThrow();
      expect(() => verifyValidationEvidence(phase, 'b'.repeat(40), report, evidence)).toThrow(/sourceSha/);
      expect(() => verifyValidationEvidence(phase, sha, report + ' ', evidence)).toThrow(/reportSha256/);
      expect(() => verifyValidationEvidence(phase, sha, report, { ...evidence, phase: 'other' })).toThrow(/phase/);
      expect(() => verifyValidationEvidence(phase, sha, report, { ...evidence, version: 2 })).toThrow(/version/);
    }
  });
  it('rechaza metadatos ausentes, malformados y fases o SHA inválidos', () => {
    for (const evidence of [null, undefined, [], {}, '', { version: 1 }])
      expect(() => verifyValidationEvidence('core', sha, report, evidence)).toThrow();
    for (const value of ['', 'all', undefined]) expect(() => assertValidationPhase(value)).toThrow();
    for (const value of ['', 'main', 'a'.repeat(39), 'g'.repeat(40)])
      expect(() => validationEvidence('core', value, report)).toThrow(/source SHA/);
  });
  it('conserva el plazo y los informes, instrumentando solamente core', () => {
    for (const phase of ['core', 'matrix'] as const) {
      const args = validationArgs(phase);
      expect(args).toContain('--testTimeout=180000');
      expect(args).toContain('--reporter=json');
      expect(args).toContain('--outputFile=.validation/' + phase + '.json');
      expect(args.includes('--coverage')).toBe(phase === 'core');
      const bounded = validationArgs(phase, 5);
      expect(bounded.filter((arg) => !arg.startsWith('--maxWorkers='))).toEqual(args);
      expect(bounded).toContain('--maxWorkers=5');
    }
    for (const workers of [0, -1, NaN, 1.5]) expect(() => validationArgs('core', workers)).toThrow();
  });
  it('un fragmento de core conserva pruebas y plazo y no juzga umbrales; la reunión sí, con el informe de siempre (decisión 574)', () => {
    const shard = coreShardArgs('2/4');
    for (const arg of ['run', '--coverage', '--testTimeout=180000', '--reporter=blob', '--shard=2/4']) expect(shard).toContain(arg);
    // el informe de cada fragmento cae, con su nombre, donde la reunión los busca
    expect(shard).toContain('--outputFile.blob=.validation/core-blobs/blob-2-4.json');
    // cada umbral a cero en el fragmento: una parte de las pruebas no puede cubrir el 88 % de las fuentes
    expect(shard.filter((arg) => /^--coverage\.thresholds\.\w+=0$/.test(arg)).sort()).toEqual(
      ['branches', 'functions', 'lines', 'statements'].map((metric) => `--coverage.thresholds.${metric}=0`),
    );
    expect(shard.some((arg) => arg.startsWith('--outputFile='))).toBe(false);
    for (const bad of ['', '0/4', '5/4', '1', '1/4/2', 'a/b', '-1/4', '1.5/4']) expect(() => coreShardArgs(bad), bad).toThrow(/core shard/);
    const merge = coreMergeArgs();
    // la reunión escribe el mismo core.json que una sola ejecución y no rebaja ningún umbral ni reparte nada
    for (const arg of ['--merge-reports=.validation/core-blobs', '--coverage', '--reporter=json', '--outputFile=.validation/core.json'])
      expect(merge).toContain(arg);
    // en una terminal interactiva vitest vigila por defecto y se niega a reunir
    expect(merge).toContain('--watch=false');
    expect(merge.some((arg) => arg.includes('thresholds') || arg.startsWith('--shard') || arg === 'run')).toBe(false);
    expect(coreMergeArgs('completa')).toEqual(merge);
    // la grada esencial solo corrió la capa rápida: reúne igual y juzga su suelo, no los umbrales enteros (decisión 591)
    const essential = coreMergeArgs('esencial');
    expect(essential.filter((arg) => !arg.includes('thresholds'))).toEqual(merge);
    expect(essential.filter((arg) => arg.includes('thresholds')).sort()).toEqual(
      Object.entries(SUELO_ESENCIAL)
        .map(([metric, floor]) => `--coverage.thresholds.${metric}=${floor}`)
        .sort(),
    );
  });
  it('la reunión exige el juego completo de fragmentos de un mismo reparto', () => {
    expect(assertCoreBlobs(['blob-3-4.json', 'blob-1-4.json', 'blob-4-4.json', 'blob-2-4.json'])).toBe(4);
    expect(assertCoreBlobs(['blob-1-1.json'])).toBe(1);
    for (const bad of [
      [],
      ['blob-1-4.json', 'blob-2-4.json', 'blob-3-4.json'], // falta uno
      ['blob-1-4.json', 'blob-2-4.json', 'blob-3-4.json', 'blob-4-4.json', 'blob-1-2.json'], // sobra uno de otro reparto
      ['blob-1-4.json', 'blob-1-4.json', 'blob-3-4.json', 'blob-4-4.json'], // repetido
      ['blob-1-2.json', 'blob-2-2.json', 'notas.txt'], // algo que no es un fragmento
      ['blob-0-1.json'],
    ])
      expect(() => assertCoreBlobs(bad), bad.join()).toThrow(/complete set/);
  });
  it('una cobertura reunida que no midió nada no pasa por buena', () => {
    const metric = { total: 120, covered: 110, skipped: 0, pct: 91.6 };
    const total = { lines: metric, functions: metric, statements: metric, branches: metric };
    expect(() => assertCoverageMeasured({ total })).not.toThrow();
    // lo que deja una reunión sin mapas de cobertura: «Unknown% (0/0)», que pasaba cualquier umbral
    const empty = { total: 0, covered: 0, skipped: 0, pct: 'Unknown' };
    expect(() => assertCoverageMeasured({ total: { ...total, branches: empty } })).toThrow(/measured nothing: branches/);
    expect(() => assertCoverageMeasured({ total: { ...total, lines: { ...metric, pct: NaN } } })).toThrow(/lines/);
    for (const bad of [null, {}, { total: {} }, { total: { lines: metric } }])
      expect(() => assertCoverageMeasured(bad)).toThrow(/measured nothing/);
  });
});
