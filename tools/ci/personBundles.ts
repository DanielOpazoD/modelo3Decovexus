import { KB, TOTAL_JS_BUDGET } from './bundleBudgets';

export interface PersonChunk {
  file: string;
  bytes: number;
  sha256: string;
  modules: string[];
  imports: string[];
  dynamicImports: string[];
}
export interface PersonBundleGraph {
  schema: 1;
  chunks: PersonChunk[];
  roots: string[];
  worker: string;
  worklet: string;
  preloads: string[];
  /** Las dos únicas entradas diferidas de s0028: la página y el Worker. */
  selections: Array<{ from: string; to: string; importer: string; module: string }>;
}

// La instalación inicial del Worker ahora resiste un cambio de caso en vuelo. Su código compartido lleva
// s0028 cuatro bytes sobre el antiguo techo en el build medido; reservamos 1 KiB, sin ampliar default ni GPU.
// Decisión 341: s0028 sube otros 28 KiB para llevar el rótulo de su interior renal (datos generados del TAC, no código).
// Decisión 342: y 4 KiB de margen para el código compartido, que había llegado a agotarlo.
// Decisión 350: y 8 KiB más para los vasos y marcos de la persona (345–350), que lo dejaron en 238 B y después lo pasaron en 204 B.
// Decisión 357: y 4 KiB para el árbol portal de la persona (18 ramas medidas en su TAC: datos, no código); lo pasaba en 1,3 KiB.
// Decisión 364: +16 KiB sobre los 45 de la 357. s0028 ya es la única persona con trabajo nuevo (REGLAS, rumbo 1) y cada mejora
// de su imagen añade GLSL propio; con 251 B de margen no cabía la siguiente.
// Decisión 402: +8 KiB para su red interlobar (16 pares de arteria y vena: datos generados, no código); la pasaba en 5,9 KiB.
// Decisión 409: +4 KiB para la tríada portal (rutas de colédoco, hepáticos y arteria: datos), que la pasaba en 470 B, y lo que
// piden el latido (410) y la ventana de la aorta (411) encima: 2,3 KiB medidos con las tres.
// Decisión 487: +2 KiB para el ajuste automático de línea de base en PW y en la comparación venosa.
// Decisión 504: +2,5 KiB en s0028 para la consola PW, la reutilización espectral y las poses marcadas.
// Decisión 508: +0,5 KiB en s0028 para separar la apertura de la pleura reconstruida conservando la analítica.
// Decisión 509: +768 B en s0028 para el movimiento del reservorio auricular y su unión con la cava.
// Decisiones 510–512: +4 KiB en s0028, incluidos los 3 KiB de código compartido.
// Decisión 545: +9,5 KiB en s0028 para su corazón (movimiento, válvulas, cuerdas y grano del miocardio, en TS y GLSL); lo pasaba en 8,6 KiB.
// Decisión 567: −23 KiB al retirar las otras dos anatomías; quedan unos 5 KiB de margen.
export const S0028_JS_BUDGET = TOTAL_JS_BUDGET + 66.25 * KB;

export function measurePersonBundles(graph: PersonBundleGraph, limit = S0028_JS_BUDGET) {
  const chunks = new Map(graph.chunks.map((c) => [c.file, c]));
  if (chunks.size !== graph.chunks.length) throw new Error('Archivo JS duplicado');
  if (!graph.roots.includes(graph.worker) || !graph.roots.includes(graph.worklet)) throw new Error('Falta raíz Worker/worklet');
  if (limit > S0028_JS_BUDGET) throw new Error('Techo de persona ampliado');
  const owners = new Map<string, string>();
  for (const chunk of chunks.values()) {
    if (!Number.isSafeInteger(chunk.bytes) || chunk.bytes < 0) throw new Error('Tamaño JS inválido');
    for (const module of chunk.modules) {
      const previous = owners.get(module);
      if (previous) throw new Error(`CPU/módulo duplicado: ${module} en ${previous} y ${chunk.file}`);
      owners.set(module, chunk.file);
    }
    for (const edge of [...chunk.imports, ...chunk.dynamicImports])
      if (!chunks.has(edge)) throw new Error(`Arista JS desconocida: ${edge}`);
  }
  for (const edge of graph.selections) {
    const entry = edge.importer === 'src/anatomy/loadPerson.ts' ? 'runtime' : edge.importer === 'src/ui/cutMapWorker.ts' ? 'cpu' : null;
    if (
      !entry ||
      edge.module !== `src/anatomy/people/s0028/${entry}.ts` ||
      !chunks.get(edge.from)?.modules.includes(edge.importer) ||
      !chunks.get(edge.to)?.modules.includes(edge.module) ||
      !chunks.get(edge.from)?.dynamicImports.includes(edge.to)
    )
      throw new Error('Selección no autorizada');
  }
  const reach = (roots: string[], selected: boolean) => {
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      const chunk = chunks.get(file);
      if (!chunk) throw new Error(`Raíz JS desconocida: ${file}`);
      seen.add(file);
      chunk.imports.forEach(visit);
      chunk.dynamicImports.filter((target) => selected || !graph.selections.some((s) => s.from === file && s.to === target)).forEach(visit);
    };
    roots.forEach(visit);
    const files = [...seen].sort();
    const bytes = files.reduce((sum, file) => sum + chunks.get(file)!.bytes, 0);
    if (bytes > limit) throw new Error(`s0028: ${bytes} B > ${limit} B`);
    return { bytes, margin: limit - bytes, ceiling: limit, files };
  };
  const roots = [...graph.roots, ...graph.preloads];
  const modulesOf = (files: string[]) => files.flatMap((f) => chunks.get(f)!.modules);
  // Sin sus dos entradas auditadas, ningún módulo privado de s0028 puede llegar a la página ni al Worker.
  const leaked = modulesOf(reach(roots, false).files).filter((m) => /(?:^|\/)s0028|\/personShader\.ts$/.test(m));
  if (leaked.length) throw new Error(`s0028 fuera de sus entradas: ${leaked.join(', ')}`);
  const s0028 = reach(roots, true),
    worker = reach([graph.worker], true);
  const nonCpu = modulesOf(worker.files).filter((m) =>
    /(?:\.glsl\.ts$|\/personShader\.ts$|\/loadPinnedAsset\.ts$|\/people\/[^/]+\/(?:runtime|gpu|surfaces)\.ts$|node_modules\/three\/)/.test(
      m,
    ),
  );
  if (nonCpu.length) throw new Error(`Worker importa GPU/carga/vistas: ${nonCpu.join(', ')}`);
  const orphaned = [...chunks.keys()].filter((f) => !s0028.files.includes(f));
  if (orphaned.length) throw new Error(`JS sin ruta: ${orphaned.join(', ')}`);
  return { s0028, worker, totalJsBytes: graph.chunks.reduce((n, c) => n + c.bytes, 0) };
}
