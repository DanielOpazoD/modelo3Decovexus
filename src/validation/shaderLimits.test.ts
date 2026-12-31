import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLER_GUARD, SLOT_GUARD, WEBGL2_MIN_FRAGMENT_VECTORS } from '../../tools/ci/shaderBudgets';
import { ANATOMY_GLSL, MAX_NODES, MAX_TUBE_SEGMENTS, MAX_TUBES } from '../anatomy/gpu/anatomy.glsl';
import { personShader } from '../anatomy/gpu/personShader';
import { INTERFACE_COUNT } from '../anatomy/interfaces';
import { TISSUE_COUNT } from '../anatomy/tissues';
import { CASES } from '../cases';
import { STEERED_APERTURE_GLSL } from '../ultrasound/aperture';
import { COMPOUND } from '../ultrasound/compound';
import * as PASSES from '../ultrasound/shaders/passes.glsl';
import {
  FRAG_COMPOUND,
  FRAG_RAWFIELD,
  FRAG_RAWFIELD_STEERED,
  FRAG_TRANS_PREFIX,
  FRAG_TRANS_PREFIX_STEERED,
  FRAG_TRANSMISSION,
  FRAG_TRANSMISSION_STEERED,
  STEERED_FIELD_GLSL,
  TISSUE_VEC4,
} from '../ultrasound/shaders/passes.glsl';
import { SPECKLE_LOOK_GLSL } from '../ultrasound/speckleField';
import { STEERING_GLSL } from '../ultrasound/steering';
import { STEERED_PREFIX_GLSL } from '../ultrasound/transmission';
import { TGC_BANDS } from '../ultrasound/tgcBands';
import { S0028_BUNDLE } from './support/legacyPerson/anatomyBundle';
import { AnatomyScene } from './support/legacyPerson/scene';

/** Excepción acotada: una jacobiana analítica al primer impacto, nunca por muestra. */
function withoutSingleMirrorWarp(src: string): string {
  const guard = 'if (c.tissue == T_LUNG && mirrorSeg < 0.0) {';
  const call = 'anatomyWarpAt(hitPoint, toMaterial(hitPoint))';
  const start = src.indexOf(guard);
  if (start < 0 || src.indexOf(guard, start + 1) >= 0) throw new Error('Falta guarda única del espejo');
  let end = start + guard.length,
    depth = 1;
  for (; end < src.length && depth; end++) {
    if (src[end] === '{') depth++;
    if (src[end] === '}') depth--;
  }
  const block = src.slice(start, end);
  const assignment = block.indexOf('mirrorSeg = float(s);');
  if (assignment < 0 || block.indexOf(call) < assignment || src.split(call).length !== 2)
    throw new Error('La jacobiana debe quedar después de marcar el único impacto');
  if (loopBodies(new Map([['impact', block]])).some((body) => body.includes(call))) throw new Error('Jacobian dentro de bucle del impacto');
  // El resto del grafo conserva la prohibición de warpAt en bucles.
  return src.replace(call, 'noWarp()');
}

/**
 * Ranuras vec4 de uniforms que declara un shader (cota superior del empaquetado de GLSL ES 3.0):
 * escalar o vector = 1, array = n, mat3 = 3, mat4 = 4; los samplers no cuentan. El tamaño de un array
 * puede ser un literal o un `#define` del propio shader; si no se resuelve, lanza (nada de contar 1).
 */
function uniformSlots(src: string): { slots: number; arrays: string[] } {
  const code = src.replace(/\/\/.*$/gm, '');
  const defines = new Map<string, number>();
  for (const m of code.matchAll(/^\s*#define\s+(\w+)\s+(\d+)\s*$/gm)) defines.set(m[1], Number(m[2]));
  let slots = 0;
  const arrays: string[] = [];
  for (const m of code.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*(?:\[\s*(\w+)\s*\])?\s*;/g)) {
    const [, type, name, size] = m;
    if (type.startsWith('sampler')) continue;
    const n = size === undefined ? 1 : /^\d+$/.test(size) ? Number(size) : defines.get(size);
    if (n === undefined) throw new Error(`uniform ${name}[${size}]: tamaño sin resolver`);
    slots += n * (type === 'mat4' ? 4 : type === 'mat3' ? 3 : type === 'mat2' ? 2 : 1);
    if (size !== undefined) arrays.push(`${name}[${n}]`);
  }
  return { slots, arrays };
}

/** Samplers que declara un shader, en orden. */
const samplersOf = (src: string): string[] =>
  [...src.replace(/\/\/.*$/gm, '').matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?\w*sampler\w*\s+(\w+)/g)].map((m) => m[1]);

/**
 * Uniforms (`uNombre`) que un shader usa sin declararlos: un nombre suelto no compila, y la GPU de las
 * pruebas unitarias no existe. Se excluyen los accesos a campos (`c.uRef`) y los nombres declarados como
 * variable local o parámetro.
 */
function undeclaredUniforms(src: string): string[] {
  const code = src.replace(/\/\/.*$/gm, '');
  const declared = new Set([...code.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+(\w+)/g)].map((m) => m[1]));
  const locals = new Set([...code.matchAll(/\b(?:float|int|bool|vec[234]|ivec[234]|mat[34]|Cls)\s+(u[A-Z]\w*)/g)].map((m) => m[1]));
  const used = new Set((code.match(/(?<![.\w])u[A-Z][A-Za-z0-9]*\b/g) ?? []).filter((n) => !locals.has(n) || declared.has(n)));
  return [...used].filter((n) => !declared.has(n)).sort();
}

/** Los shaders de fragmentos que exporta `passes.glsl.ts` (sus otras exportaciones no son shaders). */
/** Funciones de un shader (sin comentarios): nombre → cuerpo. El compilador inlinea cada llamada. */
function glslCallGraph(src: string): Map<string, string> {
  const code = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const fns = new Map<string, string>();
  const re = /(?:^|\n)[ \t]*(?:void|float|int|bool|[iu]?vec[234]|mat[234]|[A-Z]\w*)\s+(\w+)\s*\([^)]*\)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    let depth = 1;
    let i = re.lastIndex;
    while (depth > 0 && i < code.length) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}') depth--;
      i++;
    }
    fns.set(m[1], code.slice(re.lastIndex, i - 1));
    re.lastIndex = i;
  }
  return fns;
}
/** Llamadas a funciones del shader en un trozo de código (una por aparición). */
const callsIn = (g: Map<string, string>, code: string, self?: string): string[] =>
  [...code.matchAll(/\b(\w+)\s*\(/g)].map((x) => x[1]).filter((f) => g.has(f) && f !== self);
/** Copias inlineadas del cuerpo de `target` en `fn` (por todos los caminos de llamadas). */
function inlinedCopies(g: Map<string, string>, fn: string, target: string): number {
  return callsIn(g, g.get(fn)!, fn).reduce((n, c) => n + (c === target ? 1 : 0) + inlinedCopies(g, c, target), 0);
}
/** Tamaño de `fn` con todas sus llamadas expandidas, en tokens: lo que compila el JIT de SwiftShader. Las sobrecargas cuentan como la última. */
function expandedTokens(g: Map<string, string>, fn: string, memo = new Map<string, number>()): number {
  const known = memo.get(fn);
  if (known !== undefined) return known;
  const body = g.get(fn)!;
  const tokens = callsIn(g, body, fn).reduce((n, c) => n + expandedTokens(g, c, memo), (body.match(/\w+|[^\s\w]/g) ?? []).length);
  memo.set(fn, tokens);
  return tokens;
}
/** Ramas de `fn` con todas sus llamadas expandidas (`if`, `for` y `?`): el número de bloques del programa que compila SwiftShader. */
function expandedBranches(g: Map<string, string>, fn: string, memo = new Map<string, number>()): number {
  const known = memo.get(fn);
  if (known !== undefined) return known;
  const body = g.get(fn)!;
  const branches = callsIn(g, body, fn).reduce((n, c) => n + expandedBranches(g, c, memo), (body.match(/\b(?:if|for)\b|\?/g) ?? []).length);
  memo.set(fn, branches);
  return branches;
}
/** ¿Llega el código a `target` por alguna cadena de llamadas? */
function reaches(g: Map<string, string>, code: string, target: string, seen = new Set<string>()): boolean {
  return callsIn(g, code).some((c) => c === target || (!seen.has(c) && (seen.add(c), reaches(g, g.get(c)!, target, seen))));
}
/** Cuerpos de los bucles `for` de todas las funciones del shader. */
function loopBodies(g: Map<string, string>): string[] {
  const out: string[] = [];
  for (const body of g.values())
    for (const m of body.matchAll(/\bfor\s*\(/g)) {
      let i = m.index + m[0].length;
      for (let depth = 1; depth > 0; i++) depth += body[i] === '(' ? 1 : body[i] === ')' ? -1 : 0;
      while (/\s/.test(body[i])) i++;
      if (body[i] !== '{') {
        out.push(body.slice(i, body.indexOf(';', i)));
        continue;
      }
      const start = ++i;
      for (let depth = 1; depth > 0; i++) depth += body[i] === '{' ? 1 : body[i] === '}' ? -1 : 0;
      out.push(body.slice(start, i - 1));
    }
  return out;
}

/** Funciones alcanzables desde `root` por el grafo de llamadas (incluida ella). */
function reachable(g: Map<string, string>, root: string): Set<string> {
  const seen = new Set([root]),
    stack = [root];
  while (stack.length)
    for (const c of callsIn(g, g.get(stack.pop()!)!))
      if (!seen.has(c)) {
        seen.add(c);
        stack.push(c);
      }
  return seen;
}
/**
 * P3 r3: las funciones `s28P*` (lectores, dueños, grasa, gradiente renal y material abdominal) y todo lo que llaman, sin
 * `for`, `while` ni `do` en ninguna (el JIT de SwiftShader desenrolla incluso un bucle de cota constante: P2 r2b).
 */
function p3Loops(source: string): string[] {
  const g = glslCallGraph(source),
    seen = new Set<string>();
  for (const root of [...g.keys()].filter((f) => /^s28P/.test(f))) for (const f of reachable(g, root)) seen.add(f);
  return [...seen].filter((f) => /\b(?:for|while|do)\b/.test(g.get(f)!)).sort();
}

/** Lecturas de textura de `fn` con sus llamadas expandidas: las instrucciones que compila cada llamada. */
function expandedTextureReads(g: Map<string, string>, fn: string, memo = new Map<string, number>()): number {
  const known = memo.get(fn);
  if (known !== undefined) return known;
  const body = g.get(fn)!;
  const reads = callsIn(g, body, fn).reduce(
    (n, c) => n + expandedTextureReads(g, c, memo),
    (body.match(/\b(?:texture|textureLod|texelFetch)\s*\(/g) ?? []).length,
  );
  memo.set(fn, reads);
  return reads;
}

/**
 * Funciones que la especialización añade o cambia y que traen un bucle que la fuente común no tenía (multiconjunto). Un
 * bucle se identifica por su cabecera y por las funciones del shader que llama su cuerpo (lo que expande el JIT): la
 * aritmética del cuerpo puede cambiar, una llamada nueva dentro del bucle no.
 */
function newLoops(base: string, specialized: string): string[] {
  const before = glslCallGraph(base),
    after = glslCallGraph(specialized);
  const loopsIn = (g: Map<string, string>, body: string) => {
    const loops: string[] = [];
    for (const match of body.matchAll(/\b(?:for|while)\s*\(/g)) {
      let i = match.index + match[0].length;
      for (let depth = 1; depth > 0 && i < body.length; i++) depth += body[i] === '(' ? 1 : body[i] === ')' ? -1 : 0;
      const header = body.slice(match.index, i).replace(/\s+/g, '');
      while (/\s/.test(body[i] ?? '')) i++;
      const start = i;
      if (body[i] === '{') {
        i++;
        for (let depth = 1; depth > 0 && i < body.length; i++) depth += body[i] === '{' ? 1 : body[i] === '}' ? -1 : 0;
      } else {
        const end = body.indexOf(';', i);
        i = end < 0 ? body.length : end + 1;
      }
      loops.push(header + '|' + callsIn(g, body.slice(start, i)).sort().join(','));
    }
    return loops;
  };
  return [...after]
    .filter(([name, body]) => {
      const old = loopsIn(before, before.get(name) ?? '');
      return loopsIn(after, body).some((loop) => {
        const index = old.indexOf(loop);
        if (index < 0) return true;
        old.splice(index, 1);
        return false;
      });
    })
    .map(([name]) => name);
}

/**
 * Techos [tokens, ramas] con SwiftShader: 10 % sobre el tamaño con el que CI completa. Se aplican a los programas de s0028
 * (`personShader` especializa antes de compilar). Para subirlos, mide antes el primer cuadro en CI.
 */
const limits: Record<string, [number, number]> = {
  FRAG_RAWFIELD: [1_385_000, 11_060],
  FRAG_RAWFIELD_ECHO: [577_000, 4_640],
  FRAG_RAWFIELD_CLASS: [455_000, 3_830],
  FRAG_RAWFIELD_ELEVATION: [455_000, 3_830],
  FRAG_RAWFIELD_GRADIENT: [351_000, 2_760],
  FRAG_TRANS_HITS: [513_000, 4_470],
  FRAG_TRANS_HITS_GRID: [252_000, 2_210],
  FRAG_COLOR: [248_000, 2_160],
};
const S0028 = { person: 's0028', bundle: S0028_BUNDLE } as const;

const FRAGMENT_SHADERS = Object.entries(PASSES).filter((e): e is [string, string] => e[0].startsWith('FRAG_') && typeof e[1] === 'string');

/**
 * Pasadas con miradas (decisión 58): el programa de la mirada 0, el dirigido y el fragmento GLSL de la
 * mirada dirigida que solo lleva el segundo.
 */
const LOOK_PAIRS = [
  { name: 'FRAG_TRANS_PREFIX', look0: FRAG_TRANS_PREFIX, steered: FRAG_TRANS_PREFIX_STEERED, snippet: STEERED_PREFIX_GLSL },
  { name: 'FRAG_TRANSMISSION', look0: FRAG_TRANSMISSION, steered: FRAG_TRANSMISSION_STEERED, snippet: STEERED_APERTURE_GLSL },
  { name: 'FRAG_RAWFIELD', look0: FRAG_RAWFIELD, steered: FRAG_RAWFIELD_STEERED, snippet: STEERED_FIELD_GLSL },
] as const;

const uncommented = (src: string): string => src.replace(/\/\/.*$/gm, '');
const declaredUniforms = (src: string): Set<string> =>
  new Set([...uncommented(src).matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+(\w+)/g)].map((m) => m[1]));
const declaredOutputs = (src: string): Set<string> => new Set([...uncommented(src).matchAll(/\bout\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]));
/** Funciones que define un fragmento GLSL. */
const functionsOf = (src: string): string[] =>
  [...uncommented(src).matchAll(/\b(?:void|float|int|bool|[iu]?vec[234]|mat[234])\s+(\w+)\s*\(/g)].map((m) => m[1]);

/**
 * Identificadores de la mirada dirigida (decisión 58), sacados del código y no de una lista a mano: los
 * uniforms y las salidas que declara el programa dirigido y no el de la mirada 0, y las funciones de los
 * fragmentos de la mirada dirigida (geometría, fase por nodo, prefijo, penumbra y rama de B).
 */
function steeredIdentifiers(look0: string, steered: string): string[] {
  const own = (f: (src: string) => Set<string>) => [...f(steered)].filter((n) => !f(look0).has(n));
  const fns = [STEERING_GLSL, SPECKLE_LOOK_GLSL, STEERED_PREFIX_GLSL, STEERED_APERTURE_GLSL, STEERED_FIELD_GLSL].flatMap(functionsOf);
  return [...new Set([...own(declaredUniforms), ...own(declaredOutputs), ...fns])].sort();
}

/** Los identificadores de la mirada dirigida que aparecen en un programa (fuera de los comentarios). */
const steeredLeaks = (src: string, ids: readonly string[]): string[] =>
  ids.filter((id) => new RegExp(`\\b${id}\\b`).test(uncommented(src)));

/**
 * Límites fijos del shader frente a la escena real (Fase 0). Superarlos no da error de
 * compilación: el renderer lanza en ejecución o, peor, el shader trunca tubos en
 * silencio. Cada caso (la hepatomegalia cambia el árbol procedural) debe dejar margen.
 */
describe('Límites del shader con margen para crecer', () => {
  it('A0 nativo precalculado conserva el techo original de dos clasificadores', () => {
    const source = personShader(PASSES.FRAG_TRANS_HITS_CACHED, { person: 'current' });
    const graph = glslCallGraph(source);
    expect(expandedTokens(graph, 'main')).toBeLessThanOrEqual(limits.FRAG_TRANS_HITS[0]);
    expect(expandedBranches(graph, 'main')).toBeLessThanOrEqual(limits.FRAG_TRANS_HITS[1]);
    expect(PASSES.FRAG_TRANS_HITS).not.toContain('uA0Grid');
    expect(source).not.toContain('#ifdef A0_CACHED');
  });
  it('las funciones añadidas o modificadas para s0028 no introducen bucles GLSL', () => {
    const sources = PASSES as unknown as Record<string, string>;
    for (const name of Object.keys(limits)) expect(newLoops(sources[name], personShader(sources[name], S0028)), name).toEqual([]);
    // Negativo: el lector Newton descartado (12 iteraciones sobre la carta, bisección 59f27ff/a26fe4a) vuelve a rojo.
    const newton = personShader(PASSES.FRAG_RAWFIELD_CLASS, S0028).replace(
      'vec4 s28WallAt(vec3 p,out bool valid){',
      `vec2 s28Solve(vec3 p,vec2 rc){
  for(int i=0;i<12;i++){vec4 b=s28WallSurface(rc);if(b.w<0.0)break;rc+=clamp(b.xy-p.xy,-4.0,4.0);}
  return rc;
}
vec4 s28WallAt(vec3 p,out bool valid){`,
    );
    expect(newLoops(PASSES.FRAG_RAWFIELD_CLASS, newton)).toEqual(['s28Solve']);
    // Negativo r2b-U: buscar en la GPU el nodo conocido más cercano (en lugar del mapa E y la rampa offline) vuelve a rojo.
    const search = personShader(PASSES.FRAG_RAWFIELD_CLASS, S0028).replace(
      /vec2 s28Ramp\(float row\)\{/,
      `vec2 s28Ramp(float row){
  vec2 best=vec2(1e3);
  for(int k=-8;k<=8;k++){vec4 o,i,e;vec2 f;vec4 b=s28WallSurface(vec2(0.0,row+float(k)),o,i,e,f);if(b.w>=0.0)best=min(best,b.zz);}
  if(best.x<1e3)return best;`,
    );
    expect(search).not.toBe(personShader(PASSES.FRAG_RAWFIELD_CLASS, S0028));
    expect(newLoops(PASSES.FRAG_RAWFIELD_CLASS, search)).toEqual(['s28Ramp']);
  });
  for (const c of CASES) {
    it(`${c.id}: tubos, nodos y segmentos por tubo dentro de los límites con ≥ 20 % de margen`, () => {
      const scene = new AnatomyScene(c);
      const tubes = [...scene.vessels.map((v) => v.tube), ...scene.ducts.map((d) => d.tube)];
      const nodes = tubes.reduce((a, t) => a + t.nodes.length, 0);
      expect(tubes.length).toBeLessThanOrEqual(0.8 * MAX_TUBES);
      expect(nodes).toBeLessThanOrEqual(0.8 * MAX_NODES);
      for (const t of tubes) expect(t.nodes.length - 1).toBeLessThanOrEqual(MAX_TUBE_SEGMENTS);
    });
  }

  it('los tamaños compartidos TS ↔ GLSL salen de las constantes, no de literales', () => {
    expect(TISSUE_VEC4).toBe(Math.ceil(TISSUE_COUNT / 4));
    expect(FRAG_TRANSMISSION).toContain(`uTissueAlpha4[${TISSUE_VEC4}]`);
    expect(FRAG_TRANSMISSION).toContain(`uTissueFlag4[${TISSUE_VEC4}]`);
    expect(ANATOMY_GLSL).toContain(`#define MAX_TUBE_SEGMENTS ${MAX_TUBE_SEGMENTS}`);
    expect(ANATOMY_GLSL).not.toMatch(/i & 255/);
    // el mapa GPU del corte guarda índice de tubo + 1 en un canal unorm8
    expect(MAX_TUBES + 1).toBeLessThanOrEqual(255);
    // cada tejido tiene su #define en GLSL
    expect((ANATOMY_GLSL.match(/#define T_[A-Z_]+ \d+/g) ?? []).length).toBe(TISSUE_COUNT);
    // la TGC de la presentación (imagen G y línea M): tantas bandas como el estado del equipo, la última en el fondo,
    // interpoladas desde TGC_BANDS en el fuente (no literales)
    for (const src of [PASSES.FRAG_SCANCONVERT, PASSES.FRAG_MLINE]) {
      expect(src).toContain(`uniform float uTgc[${TGC_BANDS}];`);
      expect(src).toContain(`clamp(r / uDepth, 0.0, 0.9999) * ${TGC_BANDS - 1}.0;`);
    }
    const passesSource = readFileSync('src/ultrasound/shaders/passes.glsl.ts', 'utf8');
    expect(passesSource).toContain('uniform float uTgc[${TGC_BANDS}];');
    expect(passesSource).toContain('* ${TGC_BANDS - 1}.0;');
  });

  // Las constantes de TS entran en el GLSL interpoladas (`${...}`); un identificador suelto como
  // TISSUE_COUNT no existe en el shader y no compila (le pasó a `uTissueClump4`).
  it('ningún shader usa TISSUE_COUNT, TISSUE_VEC4 ni INTERFACE_COUNT como identificador suelto', () => {
    for (const [name, src] of FRAGMENT_SHADERS) {
      const code = src.replace(/\/\/.*$/gm, '');
      expect(code, name).not.toMatch(/\bTISSUE_COUNT\b|\bTISSUE_VEC4\b|\bINTERFACE_COUNT\b/);
      // y ninguno indexa una tabla por tejido que no declara (el nombre viejo tras empaquetarla no compila)
      const declared = new Set([...code.matchAll(/\buniform\s+\w+\s+(uTissue\w+)/g)].map((m) => m[1]));
      for (const m of code.matchAll(/\b(uTissue\w+)\s*\[/g)) expect(declared.has(m[1]), `${name} usa ${m[1]} sin declararlo`).toBe(true);
    }
    expect(FRAG_RAWFIELD).toContain(`uTissueClump4[${TISSUE_VEC4}]`);
    expect(FRAG_RAWFIELD).toContain(`uIface[${INTERFACE_COUNT}]`);
  });

  // Un shader con más uniforms de los que admite la GPU no compila en ella (o, peor, en unas sí y en
  // otras no): cada shader de fragmentos cabe con margen en el mínimo de WebGL2 (224 vec4). Las tablas
  // por tejido van de 4 en 4 por vec4 (TISSUE_VEC4 ranuras cada una, no TISSUE_COUNT): COLOR declara 96
  // ranuras (antes 156), QUERY 85 (antes 145) y la pasada B 114 (125 antes del empaquetado; 165 antes de
  // que el eco de interfaz, decisión 57, le quitara la atenuación y las banderas, que no lee; 105 antes de las
  // 9 caras de la pared y las costillas de la decisión 62, en uIface); su programa dirigido (decisión 58),
  // 116: uSteer y uLookSalt. Los programas dirigidos son FRAG_* y entran aquí.
  it(`cada shader de fragmentos declara ≤ ${SLOT_GUARD} ranuras vec4 de uniforms (mínimo WebGL2: ${WEBGL2_MIN_FRAGMENT_VECTORS})`, () => {
    expect(FRAGMENT_SHADERS.length).toBeGreaterThan(8);
    for (const [name, src] of FRAGMENT_SHADERS) {
      const { slots, arrays } = uniformSlots(src);
      expect(slots, `${name}: ${slots} ranuras (${arrays.join(' ')})`).toBeLessThanOrEqual(SLOT_GUARD);
      // ninguna tabla por tejido vuelve a gastar una ranura por tejido
      const perTissue = arrays.filter((a) => a.endsWith(`[${TISSUE_COUNT}]`));
      expect(perTissue, `${name} declara una tabla de un float por tejido`).toEqual([]);
    }
    expect(FRAGMENT_SHADERS.map(([name]) => name)).toEqual(expect.arrayContaining(LOOK_PAIRS.map((p) => `${p.name}_STEERED`)));
    // la pasada B cuenta sus arrays de tejidos, de caras y de escena: 126 ranuras y 128 en su programa dirigido (114 y
    // 116 con las caras de la pared, decisión 62; la armónica, decisión 77, y los tejidos del retroperitoneo, decisión 81,
    // con TISSUE_VEC4 de 7 a 8, llevaban al tope de 130; el ruido del receptor, que pasa a C, libera uNoise y uFrame:
    // decisión 89)
    const raw = uniformSlots(FRAG_RAWFIELD);
    const rawSteered = uniformSlots(FRAG_RAWFIELD_STEERED);
    expect(raw.arrays).toContain(`uTissueBack4[${TISSUE_VEC4}]`);
    expect(raw.arrays).toContain(`uTissueClump4[${TISSUE_VEC4}]`);
    expect(raw.arrays).toContain(`uIface[${INTERFACE_COUNT}]`);
    expect(raw.arrays).not.toContain(`uTissueAlpha4[${TISSUE_VEC4}]`);
    expect(raw.arrays).not.toContain(`uTissueFlag4[${TISSUE_VEC4}]`);
    expect(rawSteered.arrays).toEqual(raw.arrays);
    expect(rawSteered.slots).toBe(raw.slots + 2);
    expect(raw.slots).toBeGreaterThan(90);
    // Material and interface tables grow with their declared rows. Keep the non-table
    // budget fixed; the independent absolute 179-slot WebGL2 guard above is unchanged.
    expect(rawSteered.slots - 2 * TISSUE_VEC4 - INTERFACE_COUNT).toBeLessThanOrEqual(86);
  });

  // Composición espacial (decisión 58, T7): WebGL2 garantiza 16 unidades de textura por shader de
  // fragmentos. Los programas de la mirada 0 conservan los samplers de siempre; el dirigido de B cambia A o0
  // por A o3 (la mirada dirigida), el de A suma el prefijo dirigido de A2 y K lee una textura por mirada. Los
  // dos de B leen además la pleura parietal de A0 (uHits2) y el rayo único de A (uTrans2), decisión 61.
  it(`cada shader de fragmentos declara ≤ ${SAMPLER_GUARD} samplers; B, A y K, los de su diseño`, () => {
    for (const [name, src] of FRAGMENT_SHADERS) expect(samplersOf(src).length, name).toBeLessThanOrEqual(SAMPLER_GUARD);
    expect(samplersOf(FRAG_RAWFIELD)).toEqual([
      'uSceneTex',
      'uAbdominalAtlas',
      'uThoracicAtlas',
      'uTubeGrid',
      'uBodyCoefficients',
      'uCoupling',
      'uTrans0',
      'uTrans1',
      'uHits2',
      'uTrans2',
    ]);
    expect(samplersOf(FRAG_RAWFIELD_STEERED)).toEqual([
      'uSceneTex',
      'uAbdominalAtlas',
      'uThoracicAtlas',
      'uTubeGrid',
      'uBodyCoefficients',
      'uCoupling',
      'uTrans1',
      'uTrans3',
      'uHits2',
      'uTrans2',
    ]);
    // A lee de A0 la dirección reflejada del espejo (uHits1) desde que A2 o1 lleva la refracción (decisión 86)
    expect(samplersOf(FRAG_TRANSMISSION)).toEqual(['uCoupling', 'uPre0', 'uPre1', 'uHits0', 'uHits1']);
    expect(samplersOf(FRAG_TRANSMISSION_STEERED)).toEqual(['uCoupling', 'uPre0', 'uPre1', 'uHits0', 'uHits1', 'uPreSteer', 'uPreSteerX']);
    expect(samplersOf(FRAG_TRANS_PREFIX_STEERED)).toEqual(samplersOf(FRAG_TRANS_PREFIX));
    expect(samplersOf(FRAG_COMPOUND)).toEqual([...COMPOUND.order.map((_, i) => `uLook${i}`), 'uHits2']);
  });

  // Decisión 58: la rama dirigida compilada en el programa de la mirada 0 (detrás de un `if` que con θ = 0
  // no se toma) le costaba a B ~2 ms por cuadro en el M4 aun con el compuesto apagado. Los programas de la
  // mirada 0 no llevan nada de la dirigida; esta guarda falla si alguien vuelve a meterla en ellos.
  it('los programas de la mirada 0 no llevan nada de la mirada dirigida y los dirigidos sí', () => {
    for (const { name, look0, steered, snippet } of LOOK_PAIRS) {
      const ids = steeredIdentifiers(look0, steered);
      expect(ids, name).toContain('uSteer');
      expect(steeredLeaks(look0, ids), `${name}: la mirada 0 lleva código de la dirigida`).toEqual([]);
      // el dirigido lleva su fragmento y la geometría de la mirada, y lee uSteer
      expect(steered, name).toContain(snippet);
      expect(steered, name).toContain(STEERING_GLSL);
      expect(uncommented(steered), name).toMatch(/\buSteer\.[xyzw]/);
      // ninguno de los dos decide la mirada en el shader: la elige el renderizador
      for (const src of [look0, steered]) expect(src, name).not.toMatch(/if \(uSteer\.x != 0\.0\)/);
    }
    // B dirigido: solo la rama dirigida, sin el cuerpo de la mirada 0 (no lee A o0)
    expect(FRAG_RAWFIELD_STEERED.slice(FRAG_RAWFIELD_STEERED.lastIndexOf('\nvoid main() {'))).toBe(
      '\nvoid main() {\n  oField = steeredField();\n}\n',
    );
    // volver a meter la rama en el programa de la mirada 0: se detecta
    const ids = steeredIdentifiers(FRAG_RAWFIELD, FRAG_RAWFIELD_STEERED);
    const reinlined = FRAG_RAWFIELD.replace(
      '\nvoid main() {\n',
      `${STEERED_FIELD_GLSL}\nvoid main() {\n  if (uSteer.x != 0.0) { oField = steeredField(); return; }\n`,
    );
    expect(steeredLeaks(reinlined, ids)).toEqual(expect.arrayContaining(['uSteer', 'steeredField', 'speckleFieldPh', 'lookPhase']));
  });

  // El programa de la mirada 0 es el de antes de la composición: al separar los programas se comprobó que
  // los tres (A2, A y B) eran byte a byte los de main eabd2aa (`git show eabd2aa:src/…/passes.glsl.ts` en una
  // copia y emitidos con tsx). Aquí queda la huella de su main, que no depende de los fragmentos compartidos
  // (la anatomía cambia a menudo). Si cambias a propósito el main de la mirada 0 de una pasada, actualiza su
  // huella; si no lo cambiaste, alguien lo ha tocado sin querer. Cambio deliberado: el main de B lleva la
  // rama de la cortina (decisión 61; antes 4314c49a44f58052); fuera de las líneas con pleura parietal hace
  // las mismas cuentas que antes (el peso del tejido es 1 y la transmisión, la de siempre). Después (e5fca934a2dddf02
  // → b6752d41c82c4fe2), la muestra de la imagen sale del bucle de la serie (mediumField, una vez, como antes de
  // la decisión 61) y la pared copiada se clasifica con el prefijo de la pared (wallField): el JIT de
  // SwiftShader. Después (1a2d3049e1b0adbc), wallField recibe la dirección de la línea para el eco de cara plana de
  // las capas de la pared en las copias (decisión 62, `wallFaceEchoFlat`). Después (→ la de abajo), la compresión
  // de la sonda (decisión 63): la incidencia de la pleura sale de su normal llevada al mundo por la jacobiana
  // (`warpAt` en la pleura, solo en las líneas con cortina) y wallField recibe esa jacobiana; sin compresión
  // (uCompC.w = 0) las cuentas son las de antes. Después (1b85e5e856534fd1 → la de abajo), el transitorio lleva
  // su ganancia (`uTransientGain`, decisión 77): 1 en fundamental, el rechazo de su banda en armónica; y el eco del
  // tejido, la acumulación del armónico (`harmonicNearGain`, 1 en fundamental) antes del transitorio y del ruido.
  // Después (d2e0f2cd7f45185c → la de abajo), el eco del tejido lleva además la ganancia focal de la emisión
  // (`focalGain`, decisión 84) en el mismo punto: 1 en el foco. Cambio deliberado de A2 y A (decisión 86, f6b08093f699bc04
  // → 76fe4b3e1120d986 y 668efb9a2b5c7008 → ca285e5d0b7eddf8): A1 lleva el aire con el dB en negativo y en .y el camino
  // de más de las luces; A2 acumula en o1 Ψ̃ (la refracción) y su pendiente en lugar de la dirección y el tipo de gas, que
  // ahora pone A desde A0, y A multiplica su transmisión con apertura por la ganancia de la refracción (el eco del haz
  // enfocado cuyos rayos desvían las luces). Sin luces cerca, la ganancia es 1 exacto y la dirección, la de antes.
  // Cambio deliberado de B (decisión 89, ca057917ce3a1b32 → 4235cc350e2f0fe9): el ruido del receptor sale de su main (lo
  // generan C y D por línea, tras la PSF lateral) y sus comentarios lo dicen; el resto del main hace las mismas cuentas.
  // Cambio deliberado de A2, A y B (decisión 88: 76fe4b3e1120d986 → 012de03287743344, ca285e5d0b7eddf8 →
  // b74ad63b06607c12 y 4235cc350e2f0fe9 → 216992881d08e42d): A2 cobra la entrada en el hueso con `BONE_ENTRY_DB` (antes
  // un 6.0 escrito a mano) y lleva en o1.z lo que cobra el hueso; A publica en o2.z la fracción del haz que sobrevive a
  // los huesos (la de la apertura sin la refracción, sobre el rayo sin hueso en dB; la lee D para el pedestal); B lee la
  // transmisión con `transLerp` (sin mezclar a través de la entrada en un hueso) y multiplica los ecos especulares por
  // la del rayo central y el moteado por la de la apertura. Lejos de todo hueso las cuentas son las de antes (la
  // interpolación manual es la de la textura). Cambio deliberado de A y B (decisión 91: b74ad63b06607c12 →
  // 8e60c30b337d5edd y 216992881d08e42d → 509cf14b9fd7f51b): A publica en o2.w la transmisión de los ecos especulares de
  // la mirada (los pares de la apertura mezclados con ella) y B la usa en lugar de la del rayo central fuera de la
  // cortina; en las líneas de la cortina sigue la del rayo central, con su lámina. Lejos de todo obstáculo es la del
  // rayo, la de antes.
  // 176 integra pérdida Doppler por tejido en .w; prefijo c2c9e328bd1cb157; las tres primeras componentes se conservan.
  // 174 conserva las primeras tres componentes de o1 y añade barreras fijas en .w; nuevo prefijo 3190420bf1186449.
  // Cambio deliberado de B (decisión 325, 509cf14b9fd7f51b → ed630f6f16eb9903): la gaussiana de las réplicas tras el gas
  // eleva al cuadrado sin pow de base negativa, el gas intestinal (tipo 2) dibuja su cara irregular con la R de la pleura y
  // su cola sucia lleva estrías; sin gas intestinal en la línea las cuentas son las de antes.
  // 483: A2 añade a .w la pérdida de entrada en pulmón aireado. Conserva los canales de B.
  // Cambio deliberado de A2 y B (decisión 573, e70b056adc594ed4 → 9bf980951743c341 y ed630f6f16eb9903 → ee88cec69b00a467): A2
  // publica el gas sin espejo desde la fila anterior a la suya y B busca la cara en el punto del gas, no en el camino
  // reflejado. Sin gas en la línea las cuentas son las de antes.
  // Cambio deliberado de B (decisión 575, ee88cec69b00a467 → 6d663c862825a1b5): las réplicas tras el gas siguen el brillo y la
  // profundidad exacta de la cara de su línea y la cola sucia se apaga con 15 mm. Sin gas en la línea las cuentas son las de antes.
  // Cambio deliberado de B (decisión 594, 6d663c862825a1b5 → 4404aec845249bf9): la cola incoherente tras la pleura lisa sin espejo
  // sube a 0,75 hasta 45 mm de trayecto y vuelve a 0,3 a los 90 mm. Sin esa cara en la línea las cuentas son las de antes.
  // Decisión 628 (4404aec845249bf9 → 79583c32920617dd): la pleura sin espejo propaga el ancho de la cara a cada múltiplo de D.
  // Decisión 630 (79583c32920617dd → a217522c01ead1d4): la neblina pleural sigue al pulmón en las dos miradas.
  it('la mirada 0 conserva las huellas vigentes de A2, A y B', () => {
    const mainOf = (src: string): string => src.slice(src.lastIndexOf('\nvoid main() {'));
    const print = (src: string): string => createHash('sha256').update(mainOf(src)).digest('hex').slice(0, 16);
    expect(Object.fromEntries(LOOK_PAIRS.map((p) => [p.name, print(p.look0)]))).toEqual({
      FRAG_TRANS_PREFIX: '9bf980951743c341',
      FRAG_TRANSMISSION: '8e60c30b337d5edd',
      FRAG_RAWFIELD: 'a217522c01ead1d4',
    });
    // y el resto de B es el mismo texto en los dos programas: solo cambian sus entradas y su main
    const inputs0 = 'uniform sampler2D uTrans0;\nuniform sampler2D uTrans1;\n';
    const at = FRAG_RAWFIELD.indexOf(inputs0);
    const afterInputs = FRAG_RAWFIELD.slice(at + inputs0.length, FRAG_RAWFIELD.lastIndexOf('\nvoid main() {'));
    expect(at).toBeGreaterThan(0);
    expect(FRAG_RAWFIELD_STEERED.startsWith(FRAG_RAWFIELD.slice(0, at))).toBe(true);
    expect(FRAG_RAWFIELD_STEERED).toContain(afterInputs);
  });

  it('K dimensiona sus arrays con el número de miradas interpolado, no escrito a mano', () => {
    const n = COMPOUND.order.length;
    const k = uniformSlots(FRAG_COMPOUND);
    expect(k.arrays).toEqual([`uLookSteer[${n}]`, `uLookValid[${n}]`]);
    // 2 arrays de n, 4 de la rejilla y, por la cortina de la mirada 0 (decisión 61), 3 ejes, 3 de la lente (con
    // la armónica, decisión 77) y 3 de la PSF lateral (con la emisión)
    expect(k.slots).toBe(2 * n + 13);
    // con el identificador GLSL en lugar del número interpolado, el recuento no adivina el tamaño
    expect(() => uniformSlots(FRAG_COMPOUND.replace(`uLookSteer[${n}]`, 'uLookSteer[COMPOUND_LOOKS]'))).toThrow(/sin resolver/);
  });

  it('todo uniform que usa un shader está declarado en él (un nombre suelto no compila)', () => {
    for (const [name, src] of FRAGMENT_SHADERS) expect(undeclaredUniforms(src), name).toEqual([]);
    // el programa dirigido de B sin sus uniforms: se ve
    expect(undeclaredUniforms(FRAG_RAWFIELD_STEERED.replace('uniform float uLookSalt;', ''))).toEqual(['uLookSalt']);
    expect(undeclaredUniforms(FRAG_RAWFIELD_STEERED.replace(/uniform vec4 uSteer;[^\n]*\n/, ''))).toEqual(['uSteer']);
  });

  it('el recuento de ranuras sigue las reglas de empaquetado y no adivina tamaños', () => {
    const src = `#define N 5
      uniform highp float uA;      // 1
      uniform vec4 uB[3];          // 3
      uniform mat4 uM;             // 4
      uniform vec2 uC[N];          // 5 (tamaño de un #define)
      uniform sampler2D uTex;      // no cuenta
      // uniform vec4 uComentado[100];`;
    expect(uniformSlots(src)).toEqual({ slots: 13, arrays: ['uB[3]', 'uC[5]'] });
    expect(() => uniformSlots('uniform vec4 uX[SIN_DEFINIR];')).toThrow(/sin resolver/);
  });

  it('evalúa los cuatro coeficientes corporales sin añadir un bucle al clasificador', () => {
    // 216: el mismo tríplex móvil tarda 178,7 s con el bucle y 123,5 s sin él en
    // SwiftShader local. La paridad geométrica sigue a cargo de atlasWallNormals.
    const body = glslCallGraph(ANATOMY_GLSL).get('bodyInfo')!;
    expect(loopBodies(new Map([['bodyInfo', body]]))).toHaveLength(0);
  });

  // Coste de compilación en SwiftShader (el de la e2e y el CI): el compilador inlinea cada llamada, y el JIT
  // (LLVM) de SwiftShader crece con el código inlineado y se dispara con código pesado dentro de un bucle. La
  // decisión 61 metió faceGradient (6–8 distancias, ~67 kB) en el bucle de las muestras del medio de B: el
  // primer dibujo de B pasó de 6 s a 128 s y el vigilante de la GPU de Chrome perdía el contexto al arrancar.
  // Los programas con anatomía tienen un techo con SwiftShader: la primera versión de la decisión 309 los hacía crecer un 2–14 %
  // y el proceso GPU moría al compilar la clasificación, en CI y con Chromium x64 bajo Rosetta. Es un fallo tardío y caro: esta
  // guarda lo adelanta. Cotas [tokens, ramas]: 10 % sobre el tamaño con el que CI completa. Para subirlas, mide antes el primer
  // cuadro en CI (`.validation/e2e-startup.jsonl` del fragmento que corre `colorLegend.spec.ts`).
  it('ningún programa con anatomía crece al expandirse sin medir su primer cuadro en SwiftShader', () => {
    const sources = PASSES as unknown as Record<string, string>;
    for (const [name, [tokens, branches]] of Object.entries(limits)) {
      const graph = glslCallGraph(sources[name]);
      expect(expandedTokens(graph, 'main'), name).toBeLessThanOrEqual(tokens);
      expect(expandedBranches(graph, 'main'), name).toBeLessThanOrEqual(branches);
    }
  });

  it(`los ocho programas especializados s0028 caben en los mismos techos, con ≤ ${SAMPLER_GUARD} samplers y ≤ ${SLOT_GUARD} ranuras`, () => {
    const sources = PASSES as unknown as Record<string, string>;
    for (const [name, [tokens, branches]] of Object.entries(limits)) {
      const source = personShader(sources[name], S0028);
      expect(source, name).not.toBe(sources[name]);
      const graph = glslCallGraph(source);
      expect(expandedTokens(graph, 'main'), name).toBeLessThanOrEqual(tokens);
      expect(expandedBranches(graph, 'main'), name).toBeLessThanOrEqual(branches);
      expect(samplersOf(source).length, name).toBeLessThanOrEqual(SAMPLER_GUARD);
      expect(uniformSlots(source).slots, name).toBeLessThanOrEqual(SLOT_GUARD);
    }
  });

  it('s0028 P3: la política GLSL (s28P*) y todo lo que llama no tienen bucles, ni con cota constante', () => {
    const sources = PASSES as unknown as Record<string, string>;
    for (const name of Object.keys(limits)) {
      const source = personShader(sources[name], S0028);
      // GRADIENT no clasifica: recibe la muestra ya clasificada y sólo deriva su cara (la renal, s28PGrad).
      expect(reachable(glslCallGraph(source), 'main').has(name === 'FRAG_RAWFIELD_GRADIENT' ? 's28PGrad' : 's28POwn'), name).toBe(true);
      expect(p3Loops(source), name).toEqual([]);
    }
    // Negativos: un for de cota constante en el lector, un while en un helper compartido y un do en la grasa vuelven a rojo.
    const base = personShader(PASSES.FRAG_RAWFIELD_CLASS, S0028);
    const mutants = [
      ['s28PA', base.replace('float s28PA(vec3 p,int k){', 'float s28PA(vec3 p,int k){for(int i=0;i<2;i++)p.x+=0.0;')],
      [
        'sourceDistancePrecise',
        base.replace(/float sourceDistancePrecise\(([^)]*)\) \{/, 'float sourceDistancePrecise($1) {int w=0;while(w<1)w++;'),
      ],
      ['s28PFat', base.replace('bool s28PFat(vec3 p,int b){', 'bool s28PFat(vec3 p,int b){int w=0;do{w++;}while(w<1);')],
    ] as const;
    for (const [fn, mutant] of mutants) {
      expect(mutant, fn).not.toBe(base);
      expect(p3Loops(mutant), fn).toEqual([fn]);
    }
  });

  it('s0028 P3: ningún programa alcanza el riñón, la grasa perirrenal, el ligamento venoso ni la búsqueda de cuatro campos analíticos', () => {
    const legacy = [
      'kidneyQuery',
      'kidneySinusSdf',
      'hilumChannelSdf',
      'kidneyOuterNormal',
      'perirenalFromOuter',
      'perirenalOuterSdf',
      'atlasKidneyOuterGradient',
      'ligamentumVenosumSdf',
      'abdomenQuery',
    ];
    let programs = 0;
    for (const [name, src] of FRAGMENT_SHADERS) {
      if (!/vec2\s+abdominalAtlasValue\s*\(/.test(src)) continue;
      const graph = glslCallGraph(personShader(src, S0028));
      if (!graph.has('main')) continue;
      programs++;
      const reach = reachable(graph, 'main');
      expect(
        legacy.filter((f) => reach.has(f)),
        name,
      ).toEqual([]);
      // La clasificación de la otra persona sigue intacta en su variante.
      if (name === 'FRAG_RAWFIELD_CLASS') expect(reachable(glslCallGraph(src), 'main').has('kidneyQuery')).toBe(true);
    }
    expect(programs).toBeGreaterThanOrEqual(20);
  });

  it('s0028: ningún consumidor alcanzable lee capas procedurales sin definir ni devuelve NaN de pared al eco', () => {
    // Las capas por defecto no existen en s0028: wallFaceDepth/wallPlaneDepth/wallFaceSlope no pueden alcanzarse
    // desde main, y wallDepths es finita (la estriación con NaN apagaba bloques de la ecografía).
    for (const [name, src] of FRAGMENT_SHADERS) {
      if (!/vec2\s+abdominalAtlasValue\s*\(/.test(src)) continue;
      const graph = glslCallGraph(personShader(src, S0028));
      const reach = new Set(['main']);
      const stack = ['main'];
      while (stack.length)
        for (const c of callsIn(graph, graph.get(stack.pop()!)!))
          if (!reach.has(c)) {
            reach.add(c);
            stack.push(c);
          }
      for (const fn of ['wallFaceDepth', 'wallPlaneDepth', 'wallFaceSlope'])
        expect(
          [...reach].filter((f) => f !== fn && callsIn(graph, graph.get(f)!, f).includes(fn)),
          `${name}: ${fn}`,
        ).toEqual([]);
      if (graph.has('wallDepths')) expect(graph.get('wallDepths'), name).not.toMatch(/0x7fc00000u/);
    }
    // Negativo: la sustitución anterior en NaN vuelve a estar al alcance de la estriación del paso B.
    // La estriación de s0028 lee las capas de su carta (decisión 352), nunca las procedurales.
    const own = glslCallGraph(personShader(PASSES.FRAG_RAWFIELD, S0028)).get('muscleStriation')!;
    expect(own).toContain('s28WallAt');
    expect(own).not.toContain('wallDepths');
    const guard = 'if(!valid||q.w<q.x||q.w>=q.y)';
    expect(own).toContain(guard);
    const nanLayers = personShader(PASSES.FRAG_RAWFIELD, S0028).replace(guard, `vec4 w=wallDepths(0.0,m.z);${guard}`);
    expect(glslCallGraph(nanLayers).get('muscleStriation')).toContain('wallDepths');
  });

  it('s0028: una consulta de pared lee ≤ 20 texturas y cada gradiente de cara o respiración hace una sola consulta', () => {
    const graph = glslCallGraph(personShader(PASSES.FRAG_RAWFIELD, S0028));
    // 7 EDT (profundidad y gradiente central), 2 centros de fila y las 8 esquinas de las dos páginas de la celda.
    expect(expandedTextureReads(graph, 's28WallAt')).toBe(17);
    // La pendiente bilineal sale de las mismas esquinas: ninguna lectura más.
    expect(expandedTextureReads(graph, 's28FaceGradient')).toBe(17);
    // Sin filtro del hardware sobre la carta: los huecos U son NaN y el corte z vecino es otra tesela.
    for (const fn of ['s28Project', 's28WallSurface', 's28FaceGradient']) expect(graph.get(fn), fn).not.toMatch(/\btextureLod\s*\(/);
    for (const fn of ['wallFaceGradient', 'respWeightGradient']) {
      expect(expandedTextureReads(graph, fn), fn).toBeLessThanOrEqual(20);
      expect(inlinedCopies(graph, fn, 's28Project'), fn).toBe(1);
    }
    // r2b-U: el peso respiratorio y su gradiente son una consulta (17) y una lectura filtrada de la rampa U de su fila.
    expect(expandedTextureReads(graph, 's28Ramp')).toBe(1);
    for (const fn of ['s28RespWall', 'respWeight', 'respWeightGradient']) expect(expandedTextureReads(graph, fn), fn).toBe(18);
    expect(inlinedCopies(graph, 'respWeight', 's28Project')).toBe(1);
    // Negativo: interpolar la rampa con dos texelFetch (filas lo/hi) sube a 19.
    const twoReads = glslCallGraph(
      personShader(PASSES.FRAG_RAWFIELD, S0028).replace(
        /vec2 s28Ramp\(float row\)\{[^}]*\}/,
        'vec2 s28Ramp(float row){int lo=int(row);return mix(texelFetch(uAbdominalAtlas,ivec3(lo,0,653),0).rg,texelFetch(uAbdominalAtlas,ivec3(min(lo+1,180),0,653),0).rg,fract(row));}',
      ),
    );
    expect(expandedTextureReads(twoReads, 'respWeight')).toBe(19);
    // Negativo: el gradiente central del candidato inicial r2b repetía seis consultas completas.
    const central = glslCallGraph(
      personShader(PASSES.FRAG_RAWFIELD, S0028).replace(
        /vec3 wallFaceGradient\(vec3 m,int face\)\{[^}]*\}/,
        'vec3 wallFaceGradient(vec3 m,int face){vec2 e=vec2(0.05,0.0);return vec3(wallFaceSd(m+e.xyy,face)-wallFaceSd(m-e.xyy,face),wallFaceSd(m+e.yxy,face)-wallFaceSd(m-e.yxy,face),wallFaceSd(m+e.yyx,face)-wallFaceSd(m-e.yyx,face))/0.1;}',
      ),
    );
    expect(inlinedCopies(central, 'wallFaceGradient', 's28Project')).toBe(6);
    expect(expandedTextureReads(central, 'wallFaceGradient')).toBeGreaterThan(20);
  });
  // Estas cotas son las de main a9520b8 (A0 2 copias de classify, A1 1, B 3, color, consulta y mapa 1).
  it('ningún shader inlinea classify más veces que antes de la decisión 61, ni faceGradient dentro de un bucle', () => {
    const budget: Record<string, number> = {
      FRAG_TRANS_HITS: 2,
      FRAG_TRANS_HITS_CACHED: 2,
      // Decision190 splits A0's existing two classifier copies between two programs.
      // Native A0 keeps its original cap; staged programs may not classify inside a loop.
      FRAG_TRANS_HITS_GRID: 1,
      FRAG_TRANS_HITS_REFINE: 1,
      FRAG_TRANS_SEGMENTS: 1,
      FRAG_RAWFIELD: 3,
      FRAG_RAWFIELD_STEERED: 3,
      FRAG_RAWFIELD_CLASS: 1,
      FRAG_RAWFIELD_CLASS_STEERED: 1,
      FRAG_RAWFIELD_ECHO: 1,
      FRAG_RAWFIELD_ECHO_STEERED: 1,
      FRAG_RAWFIELD_CACHED: 0,
      FRAG_RAWFIELD_CACHED_STEERED: 0,
      FRAG_RAWFIELD_ELEVATION: 1,
      FRAG_RAWFIELD_ELEVATION_STEERED: 1,
      FRAG_COLOR: 1,
      FRAG_QUERY: 1,
      FRAG_QUERY_CLASS: 1,
      FRAG_TISSUEMAP: 1,
    };
    for (const [name, src] of FRAGMENT_SHADERS) {
      const g = glslCallGraph(src);
      if (!g.has('main')) continue;
      expect(inlinedCopies(g, 'main', 'classifyWith'), name).toBe(budget[name] ?? 0);
      for (const body of loopBodies(g)) expect(reaches(g, body, 'faceGradient'), `${name}: faceGradient en un bucle`).toBe(false);
      // warpAt ya es analítico (una evaluación); A0 admite solo la llamada del primer impacto.
      // La prohibición sigue intacta para cualquier otra llamada dentro de un bucle.
      const warpGraph = ['FRAG_TRANS_HITS', 'FRAG_TRANS_HITS_CACHED'].includes(name) ? glslCallGraph(withoutSingleMirrorWarp(src)) : g;
      for (const body of loopBodies(warpGraph)) expect(reaches(warpGraph, body, 'warpAt'), `${name}: warpAt en un bucle`).toBe(false);
      // ni la textura del psoas y del cuadrado (decisión 81: un Voronoi de 3 × 3 células por plano de elevación)
      for (const body of loopBodies(g)) expect(reaches(g, body, 'fascicleSeptum'), `${name}: fascicleSeptum en un bucle`).toBe(false);
      // ni el eco de interfaz de la muestra (decisión 65: tres ruidos de valor de la faceta y, en la cara interna de la
      // pared, hígado, cúpula y cuadrado lumbar), que hoy también para faceGradient
      for (const body of loopBodies(g)) {
        expect(reaches(g, body, 'interfaceEcho'), `${name}: interfaceEcho en un bucle`).toBe(false);
        expect(reaches(g, body, 'facetTilt'), `${name}: facetTilt en un bucle`).toBe(false);
      }
    }
    for (const suffix of ['', '_STEERED']) {
      const stages = ['CLASS', 'ELEVATION', 'ECHO', 'CACHED'].map((stage) => {
        const name = `FRAG_RAWFIELD_${stage}${suffix}` as keyof typeof PASSES;
        return glslCallGraph(PASSES[name] as string);
      });
      expect(stages.reduce((copies, graph) => copies + inlinedCopies(graph, 'main', 'classifyWith'), 0)).toBe(budget.FRAG_RAWFIELD);
      const elevation = stages[1];
      for (const body of loopBodies(elevation))
        expect(reaches(elevation, body, 'classifyWith'), `elevation${suffix}: classifier outside loops`).toBe(false);
    }
    const staged = [
      PASSES.FRAG_TRANS_HITS_GRID,
      PASSES.FRAG_TRANS_HITS_INITIAL,
      PASSES.FRAG_TRANS_HITS_REFINE,
      PASSES.FRAG_TRANS_HITS_FINISH,
    ].map(glslCallGraph);
    expect(staged.reduce((copies, graph) => copies + inlinedCopies(graph, 'main', 'classifyWith'), 0)).toBe(budget.FRAG_TRANS_HITS);
    for (const graph of staged)
      for (const body of loopBodies(graph)) expect(reaches(graph, body, 'classifyWith'), 'staged A0 classification in loop').toBe(false);
    // Negative control: putting refinement back in a GPU loop restores the observed compiler hazard.
    const loopedRefinement = PASSES.FRAG_TRANS_HITS_REFINE.replace(
      'Cls c=classify(toMaterial(origin+dir0*mid));',
      'for(int again=0;again<6;again++){Cls c=classify(toMaterial(origin+dir0*mid));}',
    );
    expect(loopedRefinement).not.toBe(PASSES.FRAG_TRANS_HITS_REFINE);
    expect(loopBodies(glslCallGraph(loopedRefinement)).some((body) => reaches(glslCallGraph(loopedRefinement), body, 'classifyWith'))).toBe(
      true,
    );
    // el detector ve la regresión: la pared que copia la serie con la textura del retroperitoneo (fieldFor, no la base)
    const wallInLoop = FRAG_RAWFIELD.replace(
      'vec2 field = fieldForBase(m, se, c.tissue, normalize(p - uCurvC), w);',
      'vec2 field = fieldFor(m, se, c.tissue, normalize(p - uCurvC), w);',
    );
    expect(wallInLoop).not.toBe(FRAG_RAWFIELD);
    const gw = glslCallGraph(wallInLoop);
    expect(loopBodies(gw).some((b) => reaches(gw, b, 'fascicleSeptum'))).toBe(true);
    // el detector ve la regresión: la muestra completa del medio (con su eco de interfaz) en el bucle de la serie
    const inLoop = FRAG_RAWFIELD.replace(
      'vec2 f = wallField(pointOnLine(dir0, d), dir0, elevSigma(d), wD);',
      'vec2 f = mediumField(pointOnLine(dir0, d), dir0, d, elevSigma(d), true);',
    );
    expect(inLoop).not.toBe(FRAG_RAWFIELD);
    const g = glslCallGraph(inLoop);
    expect(loopBodies(g).some((b) => reaches(g, b, 'faceGradient'))).toBe(true);
  });

  it('la excepción del espejo rechaza perder la guarda o duplicar la jacobiana', () => {
    const src = PASSES.FRAG_TRANS_HITS;
    expect(() =>
      withoutSingleMirrorWarp(src.replace('if (c.tissue == T_LUNG && mirrorSeg < 0.0) {', 'if (c.tissue == T_LUNG) {')),
    ).toThrow();
    expect(() => withoutSingleMirrorWarp(src.replace('mirrorSeg = float(s);', 'mirrorSeg = -1.0;'))).toThrow();
    expect(() => withoutSingleMirrorWarp(src + 'anatomyWarpAt(hitPoint, toMaterial(hitPoint))')).toThrow();
    expect(() =>
      withoutSingleMirrorWarp(
        src.replace(
          'dir = mirrorDirection(dir, nn, anatomyWarpAt(hitPoint, toMaterial(hitPoint)));',
          'for (int bad = 0; bad < 2; bad++) { dir = mirrorDirection(dir, nn, anatomyWarpAt(hitPoint, toMaterial(hitPoint))); }',
        ),
      ),
    ).toThrow();
    const extra = withoutSingleMirrorWarp(src).replace('vec3 m = toMaterial(p);', 'Warp bad = warpAt(p); vec3 m = toMaterial(p);');
    const graph = glslCallGraph(extra);
    expect(loopBodies(graph).some((body) => reaches(graph, body, 'warpAt'))).toBe(true);
  });

  // El shader refleja el registro derecho: cada registro debe ser bilateral.
  it('todos los registros costales son pares, como supone el shader', () => {
    for (const c of CASES) for (const rib of new AnatomyScene(c).ribs) expect(rib.rightOnly, c.id).toBe(false);
  });
});
