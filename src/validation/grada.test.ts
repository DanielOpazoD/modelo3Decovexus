import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  capaDe,
  fasesDe,
  gradaActual,
  GRADAS,
  lineasEsenciales,
  PRESUPUESTO_E2E_ESENCIAL_MS,
  pruebasEsenciales,
  SUELO_ESENCIAL,
} from '../../tools/ci/grada';

const root = resolve(import.meta.dirname, '../..');

describe('Las dos gradas de la CI (decisión 591)', () => {
  it('sin GRADA se mide todo; un valor vacío o desconocido es un error, nunca la esencial por omisión', () => {
    expect(GRADAS).toEqual(['esencial', 'completa']);
    expect(gradaActual({})).toBe('completa');
    for (const grada of GRADAS) expect(gradaActual({ GRADA: grada })).toBe(grada);
    for (const bad of ['', 'Esencial', 'full', ' completa']) expect(() => gradaActual({ GRADA: bad }), bad).toThrow(/Grada desconocida/);
  });

  it('la esencial corre la capa rápida de core; la completa, todo, con las matrices', () => {
    expect(fasesDe('esencial')).toEqual(['core']);
    expect(fasesDe('completa')).toEqual(['core', 'matrix']);
    expect(capaDe('esencial')).toBe('fast');
    expect(capaDe('completa')).toBe('all');
  });

  it('el suelo de la capa rápida queda bajo los umbrales enteros, que juzga la completa, y no es un cero', () => {
    const config = readFileSync(join(root, 'vite.config.ts'), 'utf8');
    const full = /thresholds: \{ statements: (\d+), branches: (\d+), functions: (\d+), lines: (\d+) \}/.exec(config);
    expect(full).not.toBeNull();
    const [statements, branches, functions, lines] = full!.slice(1).map(Number);
    for (const [metric, value] of Object.entries({ statements, branches, functions, lines })) {
      const floor = SUELO_ESENCIAL[metric as keyof typeof SUELO_ESENCIAL];
      expect(floor, metric).toBeLessThanOrEqual(value);
      expect(floor, metric).toBeGreaterThanOrEqual(value - 8);
    }
  });

  it('la lista esencial se lee sin comentarios y rechaza quedar vacía o repetir una línea', () => {
    expect(lineasEsenciales('# nota\n\n a.spec.ts › uno \nb.spec.ts › grupo › dos\n')).toEqual([
      'a.spec.ts › uno',
      'b.spec.ts › grupo › dos',
    ]);
    for (const bad of ['', '# solo comentarios\n', 'a.spec.ts › uno\na.spec.ts › uno\n'])
      expect(() => lineasEsenciales(bad), bad).toThrow();
  });

  it('elige las pruebas nombradas en su orden de colección; una línea sin prueba es un error, no una omisión', () => {
    const tests = ['a.spec.ts › uno', 'a.spec.ts › uno (grave)', 'b.spec.ts › grupo › dos'].map((name, i) => ({
      id: 'id' + i,
      selector: '[chromium] › ' + name,
    }));
    expect(pruebasEsenciales(tests, ['b.spec.ts › grupo › dos', 'a.spec.ts › uno']).map((t) => t.id)).toEqual(['id0', 'id2']);
    // Un título renombrado o un prefijo de otro título no eligen nada por aproximación.
    expect(() => pruebasEsenciales(tests, ['a.spec.ts › un'])).toThrow(/no existe: a\.spec\.ts › un$/);
    expect(() => pruebasEsenciales(tests, ['a.spec.ts › uno', 'c.spec.ts › tres'])).toThrow(/c\.spec\.ts › tres/);
  });

  it('e2e/esencial.txt nombra archivos que existen y cabe en una fracción de la colección', () => {
    const lines = lineasEsenciales(readFileSync(join(root, 'e2e/esencial.txt'), 'utf8'));
    for (const line of lines) {
      expect(line).toMatch(/^[\w.]+\.spec\.ts › \S/);
      expect(existsSync(join(root, 'e2e', line.split(' › ')[0])), line).toBe(true);
    }
    // El arranque y el recorrido del alumno nunca salen de la grada de cada PR.
    expect(lines).toContain('smoke.spec.ts › arranca, renderiza cuadros y no emite errores');
    expect(lines.length).toBeGreaterThanOrEqual(40);
    expect(lines.length).toBeLessThanOrEqual(70);
    // Menos de 15 min por PR: dieciséis corredores con unos 5 min de pruebas cada uno, como mucho.
    expect(PRESUPUESTO_E2E_ESENCIAL_MS / 16).toBeLessThanOrEqual(5 * 60_000);
  });
});
