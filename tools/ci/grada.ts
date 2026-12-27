/**
 * Las dos gradas de la CI (decisión 591). La esencial corre en cada PR y en cada push a main: lint, tipos, build, la capa
 * rápida de pruebas con su suelo de cobertura y las pruebas e2e que nombra `e2e/esencial.txt`. La completa corre cada
 * noche y a mano: todas las pruebas, los umbrales de cobertura enteros, las matrices y la e2e entera.
 */
export const GRADAS = ['esencial', 'completa'] as const;
export type Grada = (typeof GRADAS)[number];

/** `GRADA` del entorno. Sin definir (trabajo local), la completa: nada se recorta por omisión. Otro valor, error. */
export function gradaActual(env: Readonly<Record<string, string | undefined>> = process.env): Grada {
  const value = env['GRADA'] ?? 'completa';
  if (value !== 'esencial' && value !== 'completa') throw new Error(`Grada desconocida: «${value}»`);
  return value;
}

/** Fases de validación de cada grada: las matrices exhaustivas solo corren en la completa. */
export const fasesDe = (grada: Grada): Array<'core' | 'matrix'> => (grada === 'completa' ? ['core', 'matrix'] : ['core']);

/** Capa de Vitest de cada grada: la esencial corre solo la rápida; la lenta (`// @tier slow`) queda para la noche. */
export const capaDe = (grada: Grada): 'all' | 'fast' => (grada === 'completa' ? 'all' : 'fast');

/**
 * Suelo de cobertura de la capa rápida sola, al menos un punto bajo lo medido el 27-12-2026 al reunir sus cuatro
 * fragmentos (85,32 / 81,37 / 86,99 / 86,90) y nunca sobre los umbrales de `vite.config.ts`, que cuentan también la capa
 * lenta y juzga la grada completa.
 */
export const SUELO_ESENCIAL = { statements: 84, branches: 80, functions: 84, lines: 85 } as const;

/** Coste estimado máximo de la e2e esencial: con dieciséis corredores, unos 5 min cada uno. Medido: 64 min. */
export const PRESUPUESTO_E2E_ESENCIAL_MS = 80 * 60_000;

/** Las líneas de `e2e/esencial.txt`: «archivo › título», sin proyecto. Vacías y comentarios (#) no cuentan. */
export function lineasEsenciales(text: string): string[] {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  if (!lines.length || new Set(lines).size !== lines.length) throw new Error('Lista esencial vacía o con líneas repetidas');
  return lines;
}

/** Las pruebas esenciales, en su orden de colección. Una línea que ya no nombra ninguna prueba es un error, no una omisión. */
export function pruebasEsenciales<T extends { selector: string }>(tests: readonly T[], lines: readonly string[]): T[] {
  const wanted = new Set(lines);
  const name = (test: T) => test.selector.replace(/^\[[^\]]+\] › /, '');
  const found = new Set(tests.map(name));
  for (const line of lines) if (!found.has(line)) throw new Error(`La lista esencial nombra una prueba que no existe: ${line}`);
  return tests.filter((test) => wanted.has(name(test)));
}
