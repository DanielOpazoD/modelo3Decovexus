import { createHash } from 'node:crypto';
import { beforeAll, expect, it, vi } from 'vitest';
import { encodeS0028RenalRuns } from '../../tools/anatomy/s0028RenalRuns';
import { personShader } from '../anatomy/gpu/personShader';
import { HALF } from '../anatomy/halfFloat';
import { Interface } from '../anatomy/interfaces';
import { GALLBLADDER_WALL_MM, gallbladderPearSdf } from '../anatomy/organs/gallbladder';
import { S0028_GALLBLADDER } from '../anatomy/people/s0028/gallbladder';
import { S0028_RENAL_CODES, s0028RenalRunCodes } from '../anatomy/people/s0028/solids';
import { S0028_DISC } from '../anatomy/people/s0028/solidsData';
import { torsoDepth } from '../anatomy/primitives';
import { AnatomyQuery } from '../anatomy/query';
import { S0028_RENAL_INTERIOR as R } from '../anatomy/s0028RenalInteriorData';
import { S0028_RENAL_INTERIOR_RUNS as RUNS } from '../anatomy/s0028RenalInteriorRuns';
import { STRUCTURE_LABELS, structureIdentity } from '../anatomy/structureIdentity';
import { Tissue } from '../anatomy/tissues';
import { startPointsFor } from '../app/startPoints';
import { NORMAL_ADULT } from '../cases';
import type { Vec3 } from '../core/vec3';
import { PhysiologyEngine } from '../physiology/engine';
import * as PASSES from '../ultrasound/shaders/passes.glsl';
import { CONVEX_C35, probeFrame } from '../probe/probe';
import { cutMapDirections, cutMapPoint } from '../ui/cutMapGeometry';
import type { CutMapInit, CutMapRequest, CutMapResponse } from '../ui/cutMapWorker';
import conflicts from './fixtures/s0028-conflict-witnesses.json';
import cysts from './fixtures/s0028-cyst-witnesses.json';
import fat from './fixtures/s0028-fat-r1.json';
import { abdominalAtlas } from './support/legacyPerson/abdominalAtlas';
import { S0028_BUNDLE as B } from './support/legacyPerson/anatomyBundle';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { abdominalBody } from './support/legacyPerson/referenceBody';
import { s0028CompatibleFat, s0028Owners, setS0028Solids } from './support/legacyPerson/s0028Solids';
import wideSamples from './fixtures/s0028-wide-fat.json';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import { s0028WallAt } from './support/legacyPerson/s0028Wall';
import { type AnatomyScene, BASELINE_CALIBER, type Classification } from './support/legacyPerson/scene';
import { thoracicAtlas } from './support/legacyPerson/thoracicAtlas';

let scene: AnatomyScene, capacity: ArrayBuffer, skin: ArrayBuffer;
beforeAll(() => {
  ({ scene, capacity, skin } = loadS0028Fixture());
}, 60_000);
const at = (p: Vec3) => scene.classify(p, BASELINE_CALIBER);
const ids = (c: Classification) => c.solids?.owners.map((o) => o.id) ?? [];

/** Compartimentos que s0028 no identifica (decisión 321): los de la arquitectura analítica de la otra persona. */
const NEVER = [Tissue.RenalCapsule, Tissue.RetroperitonealFat];
const FATS = [Tissue.Fat, Tissue.MesentericFat, Tissue.PerirenalFat];
/** Hasta dónde llega la grasa epicárdica (mm del corazón): 15, y de z 30 a z 20 baja a 5 (decisión 558). */
const heartFat = (p: Vec3) => Math.min(15, Math.max(5, p[2] - 15));
/**
 * Cómo se ve la grasa según su sitio (decisión 563), con un oráculo propio: no depende de si el TAC rotuló ese vóxel. Dentro de la
 * cavidad (pasada la cara interna de la pared o, donde la carta no la conoce, a más de 50 mm de la piel) es perirrenal a menos de 14 mm
 * del riñón; junto a la pared, preperitoneal e hipoecoica, y más adentro, visceral. De la una a la otra se pasa en 12 mm (24 donde no hay
 * carta), grano a grano: ahí valen las dos. Junto al corazón es epicárdica, hipoecoica (decisiones 380 y 558).
 */
function fatLook(p: Vec3): Tissue[] {
  const q = s0028WallAt(p),
    skin = -torsoDepth(p, scene.torso),
    known = q?.kind === 'known',
    kidney = Math.min(s0028SourceValue(p, 'kidneyRight').d, s0028SourceValue(p, 'kidneyLeft').d);
  if ((known || skin > 50) && kidney < 14) return [Tissue.PerirenalFat];
  if (s0028SourceValue(p, 'heart').d < heartFat(p)) return [Tissue.Fat];
  const t = Math.min(1, Math.max(0, p[1] / 50)),
    from = known ? 5 + 16 * t * t * (3 - 2 * t) : 38,
    deep = (known ? q.depthMm - q.interfaceMm : skin) - from,
    width = known ? 12 : 24;
  return deep < 0 ? [Tissue.Fat] : deep >= width ? [Tissue.MesentericFat] : [Tissue.Fat, Tissue.MesentericFat];
}
/**
 * Oráculo del interior renal (decisión 341), independiente del lector de la aplicación: expande por su cuenta los tramos
 * del exportador offline, con su propio alfabeto y su propia tabla de transiciones. 0 U, 1 corteza, 2 médula, 3 seno graso,
 * 4 colector, 5 seno sin subclasificar. La primera cifra de un tramo da su etiqueta por su orden entre las que siguen a la del
 * tramo anterior (`AFTER`; la última fila, al empezar la caja) y su longitud: hasta 40, la primera de 1 a 41 vóxeles; de 41 a
 * 51, la segunda de 1 a 11; de 52 a 56, la de orden cifra − 52 con 1 a 62 vóxeles más que su forma corta (la cifra siguiente),
 * y desde 57, la de orden cifra − 57 con 63 o más (las tres siguientes).
 */
const RUN_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const AFTER = [
  [1, 3, 5, 4, 2],
  [0, 2, 5, 4, 3],
  [1, 5, 4, 3, 0],
  [5, 4, 1, 2, 0],
  [3, 5, 2, 1, 0],
  [3, 1, 2, 4, 0],
  [0, 1, 2, 3, 4],
];
function oracleRuns(runs: string): string {
  if (!runs.startsWith('~')) return runs;
  const [, pairs, compact] = runs.split('~');
  const table = new Map<string, string>();
  const tokens = '!#$%&()*+,-./:;<=>?@[]^_{}|';
  const expand = (text: string) => Array.from(text, (c) => table.get(c) ?? c).join('');
  for (let i = 0; i < pairs.length / 2; i++) table.set(tokens[i], expand(pairs.slice(2 * i, 2 * i + 2)));
  return expand(compact);
}
function oracleLabels(runs: string): number[] {
  const out: number[] = [],
    digits = [...oracleRuns(runs)].map((c) => RUN_DIGITS.indexOf(c));
  let label = 6;
  for (let at = 0; at < digits.length;) {
    const head = digits[at++];
    let rank: number, length: number;
    if (head < 41) [rank, length] = [0, head + 1];
    else if (head < 52) [rank, length] = [1, head - 40];
    else {
      rank = (head - 52) % 5;
      const short = [41, 11, 0, 0, 0][rank];
      length = head < 57 ? short + 1 + digits[at++] : short + 63 + 3844 * digits[at++] + 62 * digits[at++] + digits[at++];
    }
    label = AFTER[label][rank];
    for (let n = length; n > 0; n--) out.push(label);
  }
  return out;
}
const RENAL_LABELS = R.boxes.map((_, i) => oracleLabels(RUNS[i]));
function renalLabel(p: Vec3): number {
  const side = p[0] < 10 ? 0 : 1,
    b = R.boxes[side],
    q = p.map((x, k) => Math.round((x - b.originMm[k]) / 1.5));
  if (q.some((x, k) => !(x >= 0 && x < b.dimensions[k]))) return 0;
  return RENAL_LABELS[side][(q[0] * b.dimensions[1] + q[1]) * b.dimensions[2] + q[2]];
}
/** Oráculo de la grasa del abdomen a 3 mm: lee el bit de la celda directamente de la reserva, sin el lector de la aplicación. */
function wideFatOracle(p: Vec3): boolean {
  const F = B.wideFat,
    v = p.map((x, k) => Math.floor((x - F.originMm[k]) / 3));
  if (v.some((x, k) => !(x >= 0 && x < F.dimensions[k]))) return false;
  const bit = (v[0] * F.dimensions[1] + v[1]) * F.dimensions[2] + v[2];
  return ((HALF[new Uint16Array(capacity, 4096 + F.offsetBytes, F.byteCount)[bit >> 3]] >> (bit & 7)) & 1) === 1;
}
/**
 * Con dueño renal, médula en las pirámides (2, y 4 junto al seno) y corteza en lo demás: un riñón sano no tiene parénquima sin
 * clasificar (decisión 564). Seno y colector sólo sin dueño (hueco del hilio, fuera de la máscara).
 */
const parenchyma = (label: number): Tissue => (label === 2 || label === 4 ? Tissue.RenalMedulla : Tissue.RenalCortex);
const SINUS: Record<number, Tissue> = { 3: Tissue.RenalSinus, 4: Tissue.RenalPelvis, 5: Tissue.RenalSinus };
const RENAL = [Tissue.RenalCortex, Tissue.RenalMedulla, Tissue.RenalSinus, Tissue.RenalPelvis];
/** Máscaras fuente P1 que P3 evalúa como dueños; los vasos fuente son de P5. */
const SOURCES = B.fields.filter((f) => !['aorta', 'inferior_vena_cava', 'portal_vein_and_splenic_vein'].includes(f.name));
/** Vasos fuente: no son dueños (P5), pero la grasa D no puede reclamar su interior; las demás máscaras ya excluyen la grasa por dueño. */
const VESSELS = B.fields.filter((f) => ['aorta', 'inferior_vena_cava', 'portal_vein_and_splenic_vein'].includes(f.name));
function brick(name: string, step: number, visit: (p: Vec3, d: number) => void): void {
  const f = B.fields.find((x) => x.name === name)!;
  for (let k = 0; k < f.dimensions[2]; k += step)
    for (let j = 0; j < f.dimensions[1]; j += step)
      for (let i = 0; i < f.dimensions[0]; i += step) {
        const p: Vec3 = [f.originMm[0] + 1.5 * i, f.originMm[1] + 1.5 * j, f.originMm[2] + 1.5 * k];
        visit(p, s0028SourceValue(p, name).d);
      }
}

it('riñón ideal (decisión 564): pirámides sueltas de tamaño regular, bajo la corteza y separadas por columnas por donde van los vasos', () => {
  // Oráculo propio: los rótulos expandidos aquí. Una pirámide es un trozo conexo de médula (rótulos 2 y 4 dentro de la máscara).
  R.boxes.forEach((box, side) => {
    const [X, Y, Z] = box.dimensions,
      name = side ? 'kidneyLeft' : 'kidneyRight',
      cell = (x: number, y: number, z: number) => (x * Y + y) * Z + z,
      medulla = new Uint8Array(X * Y * Z),
      outside = new Uint8Array(X * Y * Z);
    let parenchyma = 0;
    for (let x = 0; x < X; x++)
      for (let y = 0; y < Y; y++)
        for (let z = 0; z < Z; z++) {
          const label = RENAL_LABELS[side][cell(x, y, z)],
            d = s0028SourceValue([box.originMm[0] + 1.5 * x, box.originMm[1] + 1.5 * y, box.originMm[2] + 1.5 * z], name).d;
          if (d < 0) parenchyma++;
          if (d < 0 && (label === 2 || label === 4)) medulla[cell(x, y, z)] = 1;
          // Ni riñón ni seno: lo que hay al otro lado de la cápsula.
          if (d > 0 && label === 0) outside[cell(x, y, z)] = 1;
        }
    // Corteza: ningún punto de fuera de la cápsula a menos de 6 mm de una pirámide (4 vóxeles; la corteza mide 6,5 mm o más).
    let thin = 0;
    const seen = medulla.slice(),
      volumes: number[] = [];
    for (let c = 0; c < seen.length; c++) {
      if (!seen[c]) continue;
      const stack = [c];
      seen[c] = 0;
      let cells = 0;
      while (stack.length) {
        const at = stack.pop()!,
          [x, y, z] = [Math.floor(at / Z / Y), Math.floor(at / Z) % Y, at % Z];
        cells++;
        for (let i = -4; i <= 4; i++)
          for (let j = -4; j <= 4; j++)
            for (let k = -4; k <= 4; k++) {
              const [u, v, w] = [x + i, y + j, z + k],
                steps = i * i + j * j + k * k;
              if (steps > 16 || u < 0 || v < 0 || w < 0 || u >= X || v >= Y || w >= Z) continue;
              if (outside[cell(u, v, w)]) thin++;
              // Vecinos con cualquier contacto, también por la esquina: dos pirámides no se tocan en ningún punto.
              if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) <= 1 && seen[cell(u, v, w)]) {
                seen[cell(u, v, w)] = 0;
                stack.push(cell(u, v, w));
              }
            }
      }
      volumes.push((cells * 3.375) / 1000);
    }
    expect(thin, name).toBe(0);
    // Un riñón adulto tiene de 8 a 18. El umbral del TAC daba un bloque de 18 ml en el izquierdo y de 7,5 en el derecho.
    expect(volumes.length, name).toBeGreaterThanOrEqual(8);
    expect(volumes.length, name).toBeLessThanOrEqual(18);
    expect(Math.max(...volumes), name).toBeLessThan(2.2);
    expect(Math.min(...volumes), name).toBeGreaterThan(0.4);
    // Lo que ocupan las pirámides: con el 7 % apenas se distinguían en la hepatorrenal; en un adulto son el 28–35 %.
    const share = medulla.reduce((sum, v) => sum + v, 0) / parenchyma;
    expect(share, name).toBeGreaterThan(0.15);
    expect(share, name).toBeLessThan(0.25);
  });
  // Los vasos interlobares no se movieron: las pirámides se apartan de ellos. Cada milímetro de su eje, fuera de la médula.
  let inside = 0;
  for (const vessel of scene.vessels.filter((v) => v.id.startsWith('interlobar'))) {
    const nodes = vessel.tube.nodes;
    for (let i = 1; i < nodes.length; i++)
      for (let t = 0; t <= 1; t += 0.2) {
        const p = nodes[i].p.map((v, k) => nodes[i - 1].p[k] + (v - nodes[i - 1].p[k]) * t) as Vec3,
          name = p[0] < 10 ? 'kidneyRight' : 'kidneyLeft';
        if (!(s0028SourceValue(p, name).d < 0)) continue;
        inside++;
        expect([2, 4], `${vessel.id} ${p.join(',')}`).not.toContain(renalLabel(p));
      }
  }
  expect(inside).toBeGreaterThan(500);
});

it('tramos del interior renal por orden de transición: coinciden con el rótulo independiente y la herramienta los reproduce', () => {
  // Rótulos del riñón ideal (decisión 564), que escribe `s0028-organs-smooth.ts`; sus propiedades se comprueban arriba.
  const expected = [
    '75008ade67f7d6d45518983d13c7569fa14b7d2df869ffad79df5059fb06ab07',
    '047edbd5dae5bcceb56d4d152190ba517632d448623ff91bf8a331dbdeecec25',
  ];
  RENAL_LABELS.forEach((labels, i) => {
    const b = R.boxes[i];
    expect(labels.length).toBe(b.dimensions[0] * b.dimensions[1] * b.dimensions[2]);
    expect(createHash('sha256').update(Uint8Array.from(labels)).digest('hex')).toBe(expected[i]);
    // El lector de la aplicación da el código de ese rótulo en cada vóxel, y la herramienta vuelve a escribir los mismos tramos.
    const codes = s0028RenalRunCodes(RUNS[i], labels.length);
    expect(codes.every((code, k) => code === S0028_RENAL_CODES[labels[k]])).toBe(true);
    expect(encodeS0028RenalRuns(codes)).toBe(RUNS[i]);
    expect(RUNS[i]).toMatch(/^~[^~]+~[^~]+$/);
  });
  expect(RUNS.reduce((bytes, box) => bytes + box.length, 0)).toBeLessThan(13_000);
  // Longitudes en el límite de cada forma (corta, una cifra más, tres más) para la primera etiqueta, la segunda y las demás, tras
  // cada etiqueta.
  const edges = (
    [
      [0, 41],
      [1, 42],
      [0, 103],
      [1, 104],
      [2, 11],
      [1, 1],
      [2, 12],
      [1, 1],
      [2, 73],
      [1, 1],
      [2, 74],
      [3, 1],
      [5, 1],
      [0, 1],
      [5, 62],
      [0, 63],
      [4, 1],
      [0, 5000],
      [5, 1],
    ] as const
  ).flatMap(([label, n]) => Array<number>(n).fill(label));
  const encoded = encodeS0028RenalRuns(edges.map((label) => S0028_RENAL_CODES[label]));
  // Cada tramo en su forma: 6 de una cifra, 9 de dos y 4 de cuatro.
  expect(oracleRuns(encoded)).toHaveLength(6 + 2 * 9 + 4 * 4);
  expect(Array.from(s0028RenalRunCodes(oracleRuns(encoded), edges.length))).toEqual(edges.map((label) => S0028_RENAL_CODES[label]));
  expect(oracleLabels(encoded)).toEqual(edges);
  expect(Array.from(s0028RenalRunCodes(encoded, edges.length))).toEqual(edges.map((label) => S0028_RENAL_CODES[label]));
  expect(() => s0028RenalRunCodes(RUNS[0].slice(0, -1), RENAL_LABELS[0].length)).toThrow('Interior renal s0028 truncado');
  expect(() => encodeS0028RenalRuns([0, 9, 7])).toThrow('Código de interior renal inválido: 7');
  // Ninguna caja empieza en el seno sin subclasificar, y un tramo cabe en tres cifras más.
  expect(() => encodeS0028RenalRuns([S0028_RENAL_CODES[5]])).toThrow('sin código');
  expect(() => encodeS0028RenalRuns(new Uint8Array(41 + 63 + 62 ** 3))).toThrow(RangeError);
});

it('riñón s0028: dueño propio con borde D; médula sólo donde lo dice su rótulo y corteza en lo demás, sin cápsula; dentro, sólo sus vasos renales', () => {
  // Nodos más profundos de cada máscara.
  for (const [p, id] of [
    [[-66.48527431275116, -33.71478450019774, -130.48879268882285], 'kidney_right'],
    [[56.51472568724884, -36.71478450019774, -80.98879268882285], 'kidney_left'],
  ] as const) {
    const c = at([...p]);
    expect(c.tissue, id).toBe(parenchyma(renalLabel([...p])));
    // A más de 1,2 mm de su borde O no dibuja la cara de la cápsula (r3: sólo el contorno acústico).
    expect(c.interface).toBe(Interface.None);
    expect(c.solids).toEqual({
      state: 'known',
      owners: [{ id, d: expect.any(Number) as number, certainty: 'U' }],
      kidneyMm: c.solids!.owners[0].d,
    });
  }
  for (const [name, id] of [
    ['kidneyRight', 'kidney_right'],
    ['kidneyLeft', 'kidney_left'],
  ] as const) {
    let inside = 0,
      shell = 0,
      cortex = 0,
      medulla = 0,
      vessels = 0;
    brick(name, 2, (p, d) => {
      if (d >= 12) return;
      const c = at(p),
        label = renalLabel(p);
      // Ni dentro ni en la corona de 12 mm: la máscara manda; el estiramiento W de la otra persona dibujaba corteza fuera.
      expect(NEVER, `${name} ${p.join(',')} d=${d}`).not.toContain(c.tissue);
      if (d < 0) {
        inside++;
        // Un dueño único toma el tejido de su rótulo; en una lámina de dos máscaras, conflicto conservado.
        expect(ids(c), p.join(',')).toContain(id);
        // Decisión 350: dentro del riñón sólo existen sus vasos, en el marco de su máscara; ninguno de otro territorio.
        if (c.vesselHit) {
          vessels++;
          // En la pared del vaso no hay identificador de luz: basta con que sea pared vascular.
          if (c.vessel) expect(c.vessel, p.join(',')).toMatch(/^(interlobar|renal)(Vein|Artery)/);
          else expect([Tissue.VesselWallThin, Tissue.ArteryWall], `${p.join(',')} ${Tissue[c.tissue]}`).toContain(c.tissue);
          return;
        }
        expect(c.tissue, p.join(',')).toBe(c.solids?.state === 'conflict' ? Tissue.UnsegmentedSoftTissue : parenchyma(label));
        if (c.tissue === Tissue.RenalCortex) cortex++;
        if (c.tissue === Tissue.RenalMedulla) medulla++;
      } else {
        shell++;
        // Fuera de la máscara no hay parénquima; seno y colector sólo donde lo dice el rótulo.
        expect([Tissue.RenalCortex, Tissue.RenalMedulla], p.join(',')).not.toContain(c.tissue);
        if (RENAL.includes(c.tissue)) expect(c.tissue, p.join(',')).toBe(SINUS[label]);
      }
    });
    expect(inside).toBeGreaterThan(3000);
    expect(shell).toBeGreaterThan(5000);
    // Las interlobares del modelo son del riñón derecho: ahí deben verse; el izquierdo sólo recibe su vena y su arteria.
    if (name === 'kidneyRight') expect(vessels).toBeGreaterThan(5);
    // Las pirámides son la sexta parte de la máscara; uno de cada ocho nodos aquí.
    expect(cortex).toBeGreaterThan(2000);
    expect(medulla).toBeGreaterThan(500);
  }
});

it('hígado s0028: dueño O sin el ligamento venoso analítico de la otra persona', () => {
  for (const p of [
    [-25.98527431275116, 2.2852154998022627, -40.488792688822855],
    [-16.98527431275116, 5.285215499802263, -40.488792688822855],
    [-7.985274312751159, 8.285215499802263, -40.488792688822855],
  ] as Vec3[]) {
    const c = at(p);
    expect(c.tissue, p.join(',')).toBe(Tissue.Liver);
    expect(c.solids).toEqual({
      state: 'known',
      owners: [{ id: 'liver', d: expect.any(Number) as number, certainty: 'O' }],
      kidneyMm: expect.any(Number) as number,
    });
  }
});

it('la pared idealizada deja al pulmón una sola identidad en su borde de contacto', () => {
  for (const [p, organ] of [
    [[-120.38, -21.21, 13.16], 'lung'],
    [[-118.88, -20.46, 13.91], 'lung'],
    [[-120.38, -18.96, 16.16], 'lung'],
    [[-122.13, -17.71, 17.66], 'lung'],
  ] as const) {
    const c = at([...p]);
    expect(c.solids?.state, p.join(',')).toBe('known');
    expect(ids(c)).toEqual([organ]);
    expect(c.tissue).toBe(Tissue.Lung);
    expect(c.wall).toBeUndefined();
  }
});

it('una pared estimada no disputa un órgano medido (decisión 376): en las celdas interpoladas gana la máscara y, sin ella, hay pared', () => {
  let yielded = 0,
    estimatedWall = 0;
  for (let z = -210 + 0.41; z < 60; z += 3)
    for (let y = -170 + 0.29; y < 170; y += 3)
      for (let x = -210 + 0.37; x < 210; x += 3) {
        const p: Vec3 = [x, y, z],
          q = s0028WallAt(p);
        if (q?.kind !== 'known' || !(q.depthMm >= 1.5)) continue;
        if (q.depthMm >= q.interfaceMm) continue;
        const o = s0028Owners(p, q),
          owners = o.owners.map((w) => w.id),
          // El hueso y el cartílago no cuentan: dentro de la pared son contenido suyo, nunca un segundo dueño.
          organs = owners.filter((id) => !['wall', 'compatible_fat', 'bone', 'cartilage'].includes(id));
        if (!q.estimated || owners.some((id) => id === 'bone' || id === 'cartilage')) continue;
        if (organs.length) {
          yielded++;
          expect(owners, p.join(',')).not.toContain('wall');
          // Y el clasificador no la pinta encima: como la GPU (`k==16`), sin dueño pared no hay capa de pared. Antes la CPU
          // dibujaba aquí grasa de pared y la GPU el asa (la cáscara de la ventana de la aorta, decisión 411).
          expect(at(p).wall, p.join(',')).toBeUndefined();
          // Control en el mismo punto: con la misma pared tomada por medida, el órgano y la pared chocan.
          expect(s0028Owners(p, { ...q, estimated: false }).owners.map((w) => w.id)).toContain('wall');
        } else if (owners.includes('wall')) estimatedWall++;
      }
  // Eran 109 puntos a 3 mm donde ganaba un órgano blando; desde las decisiones 559 y 564 todos acaban en la cara interna de la pared,
  // también donde es estimada, y sólo quedan sueltos. La regla se prueba entonces con una pared puesta a mano sobre nodos de órganos
  // medidos, y ningún nodo de esos cuatro queda dentro de la suya.
  expect(yielded).toBeLessThan(20);
  expect(estimatedWall).toBeGreaterThan(15000);
  for (const name of ['liver', 'spleen', 'digestiveTract', 'lung'] as const) {
    let ruled = 0;
    brick(name, 3, (p, d) => {
      if (!(d < 0)) return;
      const q = s0028WallAt(p);
      if (q?.kind !== 'known') return;
      expect(q.depthMm, `${name} ${p.join(',')}`).toBeGreaterThanOrEqual(q.interfaceMm);
      const over = { ...q, interfaceMm: q.depthMm + 2 };
      if (s0028Owners(p, over).owners.some((o) => o.id === 'bone' || o.id === 'cartilage')) return;
      ruled++;
      expect(s0028Owners(p, { ...over, estimated: true }).owners.map((o) => o.id)).not.toContain('wall');
      expect(s0028Owners(p, { ...over, estimated: false }).owners.map((o) => o.id)).toContain('wall');
    });
    expect(ruled, name).toBeGreaterThan(200);
  }
});

it('testigos del censo de pared: dos dueños conservan U y el tejido liberado recupera su dueño', () => {
  // Eran nueve hasta la decisión 373 (el intestino deja de pisar la banda alisada), ocho hasta la 377, que recorta el hígado y el
  // bazo contra la pared, seis hasta la 387 (el riñón derecho alargado se aplana contra el intestino y deja de pisarlo) y cinco
  // hasta la 413: la vesícula en ayunas es su pera, dentro de ella el intestino cede, y fuera ya no hay máscara contraída. Con la 564
  // el páncreas y el intestino se reparten el contacto y quedan dos pares.
  expect(conflicts.pairs).toHaveLength(2);
  for (const gone of ['bowel+wall', 'liver+wall', 'spleen+wall', 'bowel+kidney_right', 'bowel+gallbladder', 'bowel+pancreas'])
    expect(conflicts.pairs).not.toContain(gone);
  for (const [x, y, z, k] of conflicts.points) {
    const c = at([x, y, z]);
    expect(c.solids?.state, `${x},${y},${z}`).toBe('conflict');
    expect(ids(c).sort().join('+')).toBe(conflicts.pairs[k]);
    expect(c.tissue).toBe(Tissue.UnsegmentedSoftTissue);
  }
  expect(conflicts.cleared.length).toBeGreaterThanOrEqual(34);
  for (const { point, owner, tissue } of conflicts.cleared) {
    const c = at(point as Vec3);
    expect(c.solids?.state, point.join(',')).toBe('known');
    expect(ids(c)).toEqual([owner]);
    expect(Tissue[c.tissue]).toBe(tissue);
  }
  // Revisión de #336 (I1): grasa D + banda en la sub-banda de grasa de la pared, donde la banda sola daría Fat.
  // Eran 29 hasta la decisión 373: con la carta alisada sólo 14 vóxeles de grasa D cumplen los márgenes en la sub-banda.
  expect(conflicts.fatBand.length).toBeGreaterThanOrEqual(12);
  for (const [x, y, z] of conflicts.fatBand) {
    const c = at([x, y, z]),
      q = s0028WallAt([x, y, z]);
    expect(c.solids?.state, `${x},${y},${z}`).toBe('conflict');
    expect(ids(c).sort().join('+')).toBe('compatible_fat+wall');
    expect(q?.kind === 'known' && q.outerMm - q.depthMm >= 0.5, `${x},${y},${z} sub-banda de grasa`).toBe(true);
    expect(c.tissue).toBe(Tissue.UnsegmentedSoftTissue);
  }
});

it('testigos del quiste de la e2e GPU (revisión de #336): dueño kidney_cyst_left, líquido E, a ≥ 0,3 mm de su borde', () => {
  expect(cysts.cyst.length).toBeGreaterThan(30);
  for (const [x, y, z] of cysts.cyst) {
    const c = at([x, y, z]);
    expect(c.solids?.state, `${x},${y},${z}`).toBe('known');
    expect(c.solids?.owners[0].id).toBe('kidney_cyst_left');
    expect(c.solids!.owners[0].d).toBeLessThan(-0.3);
    expect(c.tissue).toBe(Tissue.Fluid);
  }
});

it('hueso dentro de la banda P2: contenido del complejo de pared (O), no choque', () => {
  // Mismos segmentos costales, con los testigos dentro de la fascia registrada sobre la piel idealizada. Con la sección elíptica de la
  // decisión 561 los dos últimos quedaban en el músculo de al lado: pasan al interior de la misma costilla.
  for (const p of [
    [125.51472568724884, -22.214784500197737, -115.48879268882285],
    [116.51472568724884, 59.28521549980226, -52.488792688822855],
    [86.51472568724884, 69.78521549980226, -7.488792688822855],
    [-100.48527431275116, 63.28521549980226, 6.011207311177145],
  ] as Vec3[]) {
    const q = s0028WallAt(p);
    expect(q?.kind === 'known' && q.depthMm > q.outerMm && q.depthMm < q.interfaceMm, p.join(',')).toBe(true);
    const c = at(p);
    expect(c.tissue).toBe(Tissue.Bone);
    expect(c.solids).toEqual({
      state: 'known',
      owners: [{ id: 'bone', d: expect.any(Number) as number, certainty: 'O' }],
      kidneyMm: expect.any(Number) as number,
    });
  }
});

it('lumbosacro y sacro solapados: un solo dueño óseo, nunca conflicto hueso/hueso (mutante hueso-duplicado)', () => {
  // Los únicos solapes entre campos óseos P1 son lumbosacro + sacro: 432 de 803.472 muestras óseas a 1,5 mm y media celda
  // (decisión 322, punto 8). Son el mismo material O: la deduplicación deja un dueño, con la etiqueta del primero.
  for (const p of [
    [-25.98527431275116, -75.71478450019774, -275.98879268882285],
    [-25.98527431275116, -74.21478450019774, -275.98879268882285],
    [-25.98527431275116, -77.21478450019774, -274.48879268882285],
  ] as Vec3[]) {
    expect([s0028SourceValue(p, 'lumbarSacralBone').d < 0, s0028SourceValue(p, 'sacrum').d < 0], p.join(',')).toEqual([true, true]);
    const o = s0028Owners(p, s0028WallAt(p));
    expect(
      o.owners.filter((x) => x.id === 'bone'),
      p.join(','),
    ).toHaveLength(1);
    expect(o.state, p.join(',')).toBe(o.owners.length > 1 ? 'conflict' : 'known');
    expect(
      o.owners.some((x) => x.id !== 'bone'),
      p.join(','),
    ).toBe(false);
  }
});

it('U nunca se clasifica como tejido conocido en el compartimento posterior y renal: grasa estimada, y seno donde lo dice su rótulo', () => {
  // Oráculo independiente de la implementación: sin máscara fuente (SDF < 0), sin bit de grasa D y fuera de la banda P2
  // conocida el punto es U. Caja de ambos riñones con 40 mm de margen, a 3 mm: 270.000 puntos. Las condiciones se evalúan
  // en línea y los fallos se reúnen para una sola aserción: un `expect` por punto costaba 30 s de los 60 del plazo.
  let discs = 0,
    unknown = 0,
    known = 0,
    fatInBand = 0;
  const failures: string[] = [];
  for (let z = -225; z <= -35; z += 3)
    for (let y = -125; y <= 20; y += 3)
      for (let x = -130; x <= 130; x += 3) {
        const p: Vec3 = [x, y, z];
        if (torsoDepth(p, scene.torso) > -1.5) continue;
        const c = at(p),
          label = renalLabel(p),
          owners = ids(c),
          q = s0028WallAt(p);
        const fail = (what: string) => failures.length < 20 && failures.push(`${x},${y},${z}: ${what}`);
        if (NEVER.includes(c.tissue)) fail('compartimento de la otra persona ' + Tissue[c.tissue]);
        // Qué grasa es lo dice su sitio, la rotulase o no el TAC; la de la pared es su propia capa.
        if (FATS.includes(c.tissue) && !owners.includes('wall') && !fatLook(p).includes(c.tissue))
          fail(Tissue[c.tissue] + ' fuera de su sitio');
        // Tejido renal sólo por rótulo: parénquima con dueño renal, seno sin él.
        if (RENAL.includes(c.tissue) && c.tissue !== (owners.some((id) => id.startsWith('kidney')) ? parenchyma(label) : SINUS[label]))
          fail('tejido renal sin su rótulo');
        // La grasa D es el complemento de las máscaras: nunca comparte punto con un dueño fuente ni con un vaso fuente (P5),
        // tampoco en la lámina subvóxel; dentro de la banda P2 conocida es conflicto (dos dueños), nunca pared sin más.
        if (owners.includes('compatible_fat')) {
          if (owners.some((id) => id !== 'wall' && id !== 'compatible_fat')) fail('grasa D con otro dueño fuente');
          for (const f of VESSELS) if (!(s0028SourceValue(p, f.name).d >= 0)) fail('grasa D dentro de ' + f.name);
          if (owners.includes('wall')) {
            fatInBand++;
            if (c.solids?.state !== 'conflict' || c.tissue !== Tissue.UnsegmentedSoftTissue) fail('grasa D en la banda sin conflicto');
          }
        }
        // Certeza de la pared: D hasta la cara externa conocida, U de ahí a la interfaz (mutante D↔U).
        for (const o of c.solids?.owners ?? [])
          if (o.id === 'wall' && o.certainty !== (q?.kind === 'known' && q.depthMm < q.outerMm ? 'D' : 'U')) fail('certeza de la pared');
        const owned =
          s0028CompatibleFat(p) === true ||
          // Fuera de las cajas renales, la grasa D del abdomen a 3 mm (decisión 343), leída aquí por su cuenta.
          (s0028CompatibleFat(p) === null && wideFatOracle(p)) ||
          (q?.kind === 'known' && q.depthMm >= 1.5 && q.depthMm < q.interfaceMm) ||
          SOURCES.some((f) => s0028SourceValue(p, f.name).d < 0);
        if (owned) {
          known++;
          continue;
        }
        unknown++;
        // Los discos: fibrocartílago estimado a menos de 7 mm del hueso y dentro de la columna de los cuerpos (decisión 531).
        const boneMm = Math.min(s0028SourceValue(p, 'lumbarSacralBone').d, s0028SourceValue(p, 'thoracicBone').d);
        const { reachMm, radiusMm, asideMm } = S0028_DISC,
          disc = c.tissue === Tissue.Cartilage && boneMm < reachMm && x > S0028_DISC.x - asideMm - radiusMm && x < S0028_DISC.x + radiusMm;
        if (disc) discs++;
        else if (!c.vesselHit && c.interface !== Interface.DuctLumen) {
          // Vasos y conductos procedurales E fuera de los sólidos: P5. El diafragma bajo el pulmón y la grasa estimada van rotulados.
          if (
            c.tissue === Tissue.Diaphragm
              ? c.approximation !== 'diaphragm-lung-base'
              : c.approximation === 'grasa-estimada'
                ? // dentro de la cavidad, rotulado como estimación: grasa visceral (364), preperitoneal (366) o perirrenal (563)
                  !FATS.includes(c.tissue)
                : c.tissue !== (SINUS[label] ?? Tissue.UnsegmentedSoftTissue)
          )
            fail('U clasificado como ' + Tissue[c.tissue]);
        }
        const solids = c.solids;
        if (
          !solids ||
          solids.state !== 'U' ||
          solids.owners.length ||
          typeof solids.kidneyMm !== 'number' ||
          Object.keys(solids).length !== 3
        )
          fail('U con dueños: ' + JSON.stringify(solids));
      }
  expect(failures).toEqual([]);
  expect(discs).toBeGreaterThan(20);
  expect(unknown).toBeGreaterThan(1000);
  expect(fatInBand).toBeGreaterThan(20);
  expect(known).toBeGreaterThan(10000);
});

it('grasa compatible D: vóxel con bit y sin máscara es grasa D; la envolvente renal sigue sin dueño y es grasa salvo el seno rotulado', () => {
  let fatChecked = 0,
    hull = 0;
  for (const row of fat.rows) {
    const box = B.solids.boxes.find((b) => b.side === row.side)!;
    const p = box.originMm.map((o, k) => o + 1.5 * row.index[k]) as Vec3;
    const c = at(p),
      tube = c.vesselHit || c.interface === Interface.DuctLumen;
    // Un vóxel fuera de su máscara puede estar dentro del SDF lineal de otra (lámina subvóxel): ahí manda ese dueño.
    if (SOURCES.some((f) => s0028SourceValue(p, f.name).d < 0)) continue;
    if (row.fat) {
      const q = s0028WallAt(p);
      if (q?.kind === 'known' && q.depthMm < q.interfaceMm) {
        // La grasa del TAC que quedaba dentro de la pared es ya sólo pared (decisión 559).
        expect(ids(c), JSON.stringify(row)).toEqual(['wall']);
        continue;
      }
      expect(ids(c), JSON.stringify(row)).toContain('compatible_fat');
      if (c.solids?.state === 'known' && !tube) {
        const sinus = SINUS[renalLabel(p)];
        expect(sinus === undefined ? fatLook(p) : [sinus], JSON.stringify(row)).toContain(c.tissue);
        expect(c.solids.owners).toEqual([{ id: 'compatible_fat', d: 0, certainty: 'D' }]);
        fatChecked++;
      }
    } else if (row.kind === 'envelope') {
      // Envolvente convexa renal (seno e hilio sin máscara): U aunque la cruce un vaso procedural E.
      expect(c.solids, JSON.stringify(row)).toEqual({ state: 'U', owners: [], kidneyMm: expect.any(Number) as number });
      if (!tube) expect(c.tissue, JSON.stringify(row)).toBe(SINUS[renalLabel(p)] ?? Tissue.PerirenalFat);
      hull++;
    }
  }
  expect(fatChecked).toBeGreaterThan(60);
  expect(hull).toBeGreaterThan(40);
  // Dentro de la celda nearest de un vóxel de grasa pero en el SDF lineal de una máscara: manda la máscara, sin grasa.
  let sliver = 0;
  for (const row of fat.rows.filter((r) => r.fat)) {
    const box = B.solids.boxes.find((b) => b.side === row.side)!;
    for (let k = 0; k < 27; k++) {
      const p = box.originMm.map((o, a) => o + 1.5 * row.index[a] + 0.7 * ((Math.floor(k / 3 ** a) % 3) - 1)) as Vec3;
      if (!SOURCES.some((f) => s0028SourceValue(p, f.name).d < 0) || s0028CompatibleFat(p) !== true) continue;
      sliver++;
      expect(ids(at(p)), p.join(',')).not.toContain('compatible_fat');
    }
  }
  expect(sliver).toBeGreaterThan(0);
});

it('vocabulario cerrado: ningún dueño es Gerota, cuadrado lumbar, diafragma posterior, interior renal ni compartimento', () => {
  const seen = new Set<string>();
  for (let z = -220; z <= 40; z += 6)
    for (let y = -125; y <= 120; y += 6) for (let x = -150; x <= 150; x += 6) for (const id of ids(at([x, y, z]))) seen.add(id);
  for (const id of seen) expect(id).not.toMatch(/gerota|quadratus|ql\b|diaphragm|interior|perirenal|pararenal|compartment/i);
  expect([...seen].sort()).toEqual(
    expect.arrayContaining(['liver', 'spleen', 'pancreas', 'kidney_right', 'kidney_left', 'iliopsoas_left', 'iliopsoas_right']),
  );
});

it('Worker real del corte: el riñón lleva su rótulo (corteza o médula) y el mapa coincide con la CPU bit a bit', async () => {
  const posted: unknown[] = [];
  vi.stubGlobal('self', { postMessage: (m: unknown) => posted.push(m) });
  await import('../ui/cutMapWorker');
  const handler = (globalThis as unknown as { self: { onmessage: (e: { data: unknown }) => Promise<void> } }).self.onmessage;
  const engine = new PhysiologyEngine(NORMAL_ADULT, scene.vesselAreas());
  const sample = engine.sample;
  const init: CutMapInit = {
    type: 'init',
    identity: scene.person.identity,
    assetKey: scene.person.assetKey,
    epoch: 1,
    id: 1,
    patient: NORMAL_ADULT,
    referenceProfile: abdominalBody,
    buffers: { abdominal: abdominalAtlas, thoracic: thoracicAtlas, body: abdominalBody, capacity, skin },
  };
  // Mismo proceso: si el Worker no instalase su bloque P3, la grasa quedaría la vacía de esta reserva previa.
  const empty = capacity.slice(0);
  new Uint16Array(empty, 4096 + B.solids.offsetBytes, B.solids.byteCount).fill(0);
  setS0028Solids(empty);
  const fatPoint = B.solids.boxes[0].originMm.map((o, k) => o + 1.5 * fat.rows[0].index[k]) as Vec3;
  expect([fat.rows[0].kind, s0028CompatibleFat(fatPoint)]).toEqual(['fat', false]);
  await handler({ data: init });
  expect(s0028CompatibleFat(fatPoint)).toBe(false);
  expect(posted).toContainEqual(expect.objectContaining({ type: 'ready', epoch: 1, assetKey: scene.person.assetKey }));
  setS0028Solids(capacity);
  const pose = startPointsFor(scene.torso, B).find((p) => p.id === 'renal')!;
  const frame = probeFrame({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, scene.torso, CONVEX_C35);
  const query = new AnatomyQuery(scene);
  const caliber = query.caliberFor(sample);
  /** El corte que devuelve el Worker y, por píxel, el punto material y la clase de la CPU, ya comprobado que coinciden. */
  const cut = async (at: typeof frame, depthMm: number, id: number) => {
    const req: CutMapRequest = {
      type: 'map',
      epoch: 1,
      assetKey: scene.person.assetKey,
      id,
      frame: at,
      transducer: CONVEX_C35,
      compression: null,
      depthMm,
      sample,
      width: 64,
      height: 96,
    };
    await handler({ data: req });
    const map = posted.find((m): m is CutMapResponse => (m as CutMapResponse).type === 'map' && (m as CutMapResponse).id === id)!;
    expect(map, JSON.stringify(posted)).toBeDefined();
    const dirs = cutMapDirections(at, CONVEX_C35, 64);
    const cpu = Array.from({ length: 64 * 96 }, (_, i) => {
      const r = CONVEX_C35.curvatureRadius + (depthMm * (Math.floor(i / 64) + 0.5)) / 96,
        m = query.deformation.toMaterial(cutMapPoint(at.curvatureCenter, dirs[i % 64], r), sample.resp),
        c = scene.classify(m, caliber);
      expect([map.tissue[i], map.structure[i]], `corte ${id}: ${i % 64},${Math.floor(i / 64)}`).toEqual([
        c.tissue,
        structureIdentity(m, c.tissue, c.interface, scene, c.solids),
      ]);
      return { m, c };
    });
    return { map, cpu };
  };
  // La grasa P3 ya solo cambia el tejido donde disputa el sitio a la pared (decisión 563): un corte pasa por ahí. Sin él, un Worker que
  // no instalase su bloque daría el mismo mapa que la CPU.
  const [x, y, z] = conflicts.fatBand[17];
  const wallCut = await cut(probeFrame({ phi: Math.atan2(y, x), z, yaw: 0, rock: 0, tilt: 0, lift: 0 }, scene.torso, CONVEX_C35), 60, 3);
  expect(wallCut.cpu.filter(({ c }) => ids(c).sort().join() === 'compatible_fat,wall').length).toBeGreaterThan(5);
  const { map, cpu } = await cut(frame, 160, 2);
  vi.unstubAllGlobals();
  let kidney = 0,
    labelled = 0,
    interlobar = 0;
  for (let v = 0; v < 96; v++)
    for (let u = 0; u < 64; u++) {
      const i = v * 64 + u,
        { m, c } = cpu[i];
      // El canal Int8 nombra el vaso de la CPU: las ramas interlobares (al final de la lista, índices > 127) no se desbordan.
      if (c.vessel) {
        expect(scene.vessels[map.vessel[i]]?.id, `${u},${v}`).toBe(c.vessel);
        if (c.vessel.startsWith('interlobar')) interlobar++;
      }
      // Oráculo fuente: dentro de la máscara renal derecha y de ninguna otra, el tejido de su rótulo con identidad de riñón.
      if (SOURCES.every((f) => s0028SourceValue(m, f.name).d < 0 === (f.name === 'kidneyRight'))) {
        kidney++;
        // Un vaso renal dentro del riñón (decisión 350) es sangre o pared con la región del riñón.
        if (c.vesselHit) {
          expect(STRUCTURE_LABELS[map.structure[i]], `${u},${v}`).toBe('Riñón derecho');
          expect([Tissue.Blood, Tissue.VesselWallThin, Tissue.ArteryWall], `${u},${v}`).toContain(map.tissue[i]);
          continue;
        }
        labelled++;
        expect([map.tissue[i], STRUCTURE_LABELS[map.structure[i]]], `${u},${v}`).toEqual([parenchyma(renalLabel(m)), 'Riñón derecho']);
      }
    }
  expect(kidney).toBeGreaterThan(100);
  expect(labelled).toBeGreaterThan(80);
  expect(interlobar).toBeGreaterThan(0);
});

it('grasa compatible D: nunca dentro de la lámina subvóxel de aorta, VCI o porta/esplénica (revisión r2)', () => {
  // Punto de la revisión: SDF de la VCI −0,096 mm con bit de grasa; antes salía Fat.
  const c = at([-16.56, 6.28, -184.82]);
  expect(ids(c)).not.toContain('compatible_fat');
  expect(FATS).not.toContain(c.tissue);
  // Las dos ramas de la grasa D: la P3 de 1,5 mm de las cajas renales y, fuera de ellas, la del abdomen en celdas de 3 mm.
  const FAT = {
    p3: (x: Vec3) => s0028CompatibleFat(x) === true,
    wide: (x: Vec3) => s0028CompatibleFat(x) === null && wideFatOracle(x),
  };
  // Lámina subvóxel: el nodo de grasa y sus 26 vecinos a 0,6 mm. Ningún nodo P3 cae dentro de un vaso (rejillas alineadas) y por
  // un eje el cero de la trilineal queda a medio vóxel: entran las diagonales. Una celda de 3 mm sí alcanza nodos del vaso.
  const AROUND: Vec3[] = [];
  for (const x of [-0.6, 0, 0.6]) for (const y of [-0.6, 0, 0.6]) for (const z of [-0.6, 0, 0.6]) AROUND.push([x, y, z]);
  for (const name of ['aorta', 'inferior_vena_cava', 'portal_vein_and_splenic_vein']) {
    const checked = { p3: 0, wide: 0 };
    brick(name, 1, (p, d) => {
      if (!(d < 1.5)) return;
      for (const kind of ['p3', 'wide'] as const)
        if (FAT[kind](p))
          for (const o of AROUND) {
            const q: Vec3 = [p[0] + o[0], p[1] + o[1], p[2] + o[2]];
            if (!(s0028SourceValue(q, name).d < 0) || !FAT[kind](q)) continue;
            checked[kind]++;
            expect(ids(at(q)), `${name} ${kind} ${q.join(',')}`).not.toContain('compatible_fat');
          }
    });
    // Medido el 26-11-2026: P3 aorta 109, VCI 278, porta/esplénica 76; 3 mm 698, 237 y 2 (la porta apenas toca esas celdas).
    expect(checked.p3, name).toBeGreaterThan(50);
    if (name !== 'portal_vein_and_splenic_vein') expect(checked.wide, name).toBeGreaterThan(100);
  }
});

it('quiste renal izquierdo: líquido con dueño E en todos sus nodos; identidades 17/18/19 por literal', () => {
  let nodes = 0;
  brick('renalCysts', 1, (p, d) => {
    if (!(d < 0)) return;
    nodes++;
    const c = at(p);
    expect(c.tissue, p.join(',')).toBe(Tissue.Fluid);
    expect(c.solids?.owners[0], p.join(',')).toEqual({ id: 'kidney_cyst_left', d, certainty: 'E' });
    // su líquido es E, no el interior U del riñón
    expect(STRUCTURE_LABELS[structureIdentity(p, c.tissue, c.interface, scene, c.solids)], p.join(',')).toBe('Riñón izquierdo · quiste');
  });
  expect(nodes).toBeGreaterThan(20);
  // El Worker compara contra esta misma función: aquí los rótulos van contra literales.
  const liver = { id: 'liver', d: -1, certainty: 'O' } as const;
  const conflict = { state: 'conflict', owners: [liver, { id: 'wall', d: -1, certainty: 'D' } as const], kidneyMm: 16 } as const;
  const p: Vec3 = [0, 0, -100];
  expect(structureIdentity(p, Tissue.UnsegmentedSoftTissue, Interface.None, scene, conflict)).toBe(17);
  expect(STRUCTURE_LABELS[17]).toBe('Conflicto sin resolver · dos dueños');
  for (const [id, label] of [
    ['kidney_right', 18],
    ['kidney_left', 19],
    ['kidney_cyst_left', 19],
  ] as const)
    expect(
      structureIdentity(p, Tissue.UnsegmentedSoftTissue, Interface.None, scene, {
        state: 'known',
        owners: [{ id, d: -1, certainty: 'U' }],
        kidneyMm: -1,
      }),
    ).toBe(label);
  expect(structureIdentity(p, Tissue.Liver, Interface.None, scene, { state: 'known', owners: [liver], kidneyMm: 16 })).toBe(1);
});

it('grasa compatible D: vóxel nearest (redondeo), con las dos cajas en OR donde se solapan', () => {
  const S = B.solids;
  const words = new Uint16Array(capacity, 4096 + S.offsetBytes, S.encodedBytes / 2);
  const bitOf = (b: (typeof S.boxes)[number], i: number, j: number, k: number) => {
    const bit = (i * b.dimensions[1] + j) * b.dimensions[2] + k;
    return (HALF[words[b.byteOffset + (bit >> 3)]] >> (bit & 7)) & 1;
  };
  const atCell = (b: (typeof S.boxes)[number], i: number, j: number, k: number): Vec3 => [
    b.originMm[0] + 1.5 * i,
    b.originMm[1] + 1.5 * j,
    b.originMm[2] + 1.5 * k,
  ];
  let edges = 0;
  for (const b of S.boxes)
    for (let k = 0; k < b.dimensions[2]; k += 3)
      for (let j = 0; j < b.dimensions[1]; j += 3)
        for (let i = 0; i + 1 < b.dimensions[0]; i += 2) {
          const a = bitOf(b, i, j, k),
            c = bitOf(b, i + 1, j, k);
          if (a === c) continue;
          const p = atCell(b, i, j, k);
          // ¿Cubre también la otra caja? Entonces el bit es el OR de ambas.
          const other = S.boxes.find((o) => o !== b);
          const inOther = (q: Vec3) => {
            const x = (q[0] - other!.originMm[0]) / 1.5,
              y = (q[1] - other!.originMm[1]) / 1.5,
              z = (q[2] - other!.originMm[2]) / 1.5;
            if (!(
              x >= 0 &&
              y >= 0 &&
              z >= 0 &&
              x <= other!.dimensions[0] - 1 &&
              y <= other!.dimensions[1] - 1 &&
              z <= other!.dimensions[2] - 1
            ))
              return 0;
            return bitOf(other!, Math.round(x), Math.round(y), Math.round(z));
          };
          const near: Vec3 = [p[0] + 0.6, p[1], p[2]],
            far: Vec3 = [p[0] + 0.9, p[1], p[2]];
          edges++;
          expect(s0028CompatibleFat(near), `${near.join(',')}`).toBe(Boolean(a | inOther(near)));
          expect(s0028CompatibleFat(far), `${far.join(',')}`).toBe(Boolean(c | inOther(far)));
        }
  expect(edges).toBeGreaterThan(500);
});

it('contorno acústico renal (r3): el borde O de la máscara es la cara de la cápsula a ambos lados, con la normal media a 3 mm', () => {
  const off: Vec3 = [0.37, 0.41, 0.29];
  for (const name of ['kidneyRight', 'kidneyLeft']) {
    let inside = 0,
      outside = 0,
      deep = 0,
      smoothed = 0,
      kept = 0,
      hilum = 0;
    brick(name, 1, (node) => {
      const p: Vec3 = [node[0] + off[0], node[1] + off[1], node[2] + off[2]];
      const d = s0028SourceValue(p, name).d;
      if (d > 1.3 || (d < -1.3 && Math.round(node[0] + node[1] + node[2]) % 7)) return;
      const c = at(p),
        own = c.solids?.owners.map((o) => o.id) ?? [];
      if (c.solids?.state === 'conflict' || c.vesselHit || c.interface === Interface.DuctLumen) return;
      if (d < -1.2) {
        // Interior U lejos del borde: sin cara inventada.
        expect(c.interface, p.join(',')).toBe(Interface.None);
        deep++;
        return;
      }
      if (Math.abs(d) >= 1.2) return;
      // La cápsula rodea al riñón: contra el seno (rótulos 3 a 5) no hay cara, allí salían trozos blancos sueltos (decisión 564).
      if (renalLabel(p) >= 3) {
        hilum++;
        expect(c.interface, p.join(',')).not.toBe(Interface.RenalCapsule);
        return;
      }
      if (d < 0) inside++;
      else if (own.length && !['compatible_fat', 'kidney_cyst_left'].includes(own[0])) return;
      else outside++;
      // Una cara más cercana (la cortical costal, por ejemplo) conserva la muestra.
      if (c.interface !== Interface.RenalCapsule) {
        expect(c.interfaceDistance, `${p.join(',')} d=${d} cara ${c.interface}`).toBeLessThan(Math.abs(d));
        return;
      }
      expect(c.interfaceDistance, `${p.join(',')} d=${d}`).toBe(Math.abs(d));
      expect(c.solids?.kidneyMm, p.join(',')).toBe(d);
      expect(scene.faceSdf(p, BASELINE_CALIBER, 'kidneyOuter')).toBe(d);
      // Normal de la cara (decisión 352): la media del contorno a 3 mm, cuatro lecturas en tetraedro, para que la cápsula no siga
      // el escalón del vóxel, mezclada de forma continua con el gradiente local de la trilineal (diferencias centrales dentro de
      // la misma celda), que manda junto al borde de la caja y donde la media se anula o se da la vuelta.
      const g = scene.faceGradient(p, BASELINE_CALIBER)!;
      const h = 0.01,
        local = [0, 1, 2].map((k) => {
          const a: Vec3 = [...p],
            b: Vec3 = [...p];
          a[k] += h;
          b[k] -= h;
          return (s0028SourceValue(a, name).d - s0028SourceValue(b, name).d) / (2 * h);
        }),
        corners = [
          [3, -3, -3],
          [-3, -3, 3],
          [-3, 3, -3],
          [3, 3, 3],
        ],
        taps = corners.map((k) => s0028SourceValue([p[0] + k[0], p[1] + k[1], p[2] + k[2]], name).d),
        mean = [0, 1, 2].map((i) => corners.reduce((sum, k, j) => sum + (k[i] * taps[j]) / 36, 0)),
        lm = Math.hypot(...mean),
        ll = Math.hypot(...local),
        cosine =
          (mean[0] * local[0] + mean[1] * local[1] + mean[2] * local[2]) / Math.max(lm * Math.max(ll, 0.25), 1e-6) +
          1 -
          Math.min(1, ll / 0.25),
        step = (a: number, b: number, x: number) => {
          const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
          return t * t * (3 - 2 * t);
        },
        // A menos de 3 mm del borde de la caja alguna lectura cae fuera: ahí la media no entra (de 3 a 4,5 mm, gradual).
        box = B.fields.find((x) => x.name === name)!,
        edge = Math.min(...p.map((v, k) => Math.min(v - box.originMm[k], box.originMm[k] + 1.5 * (box.dimensions[k] - 1) - v))),
        w = step(3, 4.5, edge) * step(0.3, 0.7, lm) * step(0, 0.5, cosine),
        fd = local.map((v, i) => v + (mean[i] - v) * w),
        n = Math.hypot(...fd);
      if (w > 0.99) smoothed++;
      else kept++;
      expect(Math.abs(g.norm - n), p.join(',')).toBeLessThan(1e-6);
      for (let k = 0; k < 3; k++) expect(Math.abs(g.normal[k] - fd[k] / n), p.join(',')).toBeLessThan(1e-6);
    });
    // La media manda en casi todo el contorno; la reserva local es la excepción.
    expect(smoothed, name).toBeGreaterThan(5 * Math.max(1, kept));
    expect(inside, name).toBeGreaterThan(800);
    expect(outside, name).toBeGreaterThan(800);
    expect(hilum, name).toBeGreaterThan(200);
    expect(deep, name).toBeGreaterThan(300);
  }
});

it('grasa del abdomen a 3 mm (decisión 343): reproduce los testigos del TAC y sólo da grasa donde no hay otro dueño', () => {
  // Testigos independientes: celdas elegidas por `s0028-wide-fat.py` con el valor que calculó desde el TAC.
  expect(wideSamples.sha256).toBe(B.wideFat.sha256);
  let fatRows = 0,
    classifiedFat = 0;
  for (const row of wideSamples.rows) {
    const p = row.pointLASmm as Vec3;
    expect(wideFatOracle(p), JSON.stringify(row.cell)).toBe(row.fat);
    const c = at(p);
    if (torsoDepth(p, scene.torso) > -1.5) continue;
    const owners = ids(c);
    if (!row.fat) {
      // Sin bit, la grasa amplia nunca crea un dueño; dentro de una caja renal manda la grasa P3 de 1,5 mm.
      if (s0028CompatibleFat(p) === null) expect(owners, JSON.stringify(row.cell)).not.toContain('compatible_fat');
      continue;
    }
    fatRows++;
    if (owners.join() !== 'compatible_fat' || s0028CompatibleFat(p) !== null) continue;
    // Único dueño y fuera de las cajas renales: grasa D, salvo que un vaso o conducto procedural E pase por ahí.
    expect(c.solids).toEqual({
      state: 'known',
      owners: [{ id: 'compatible_fat', d: 0, certainty: 'D' }],
      kidneyMm: expect.any(Number) as number,
    });
    for (const f of [...SOURCES, ...VESSELS]) expect(s0028SourceValue(p, f.name).d >= 0, `${row.cell.join(',')} ${f.name}`).toBe(true);
    if (!c.vesselHit && c.interface !== Interface.DuctLumen) {
      expect(fatLook(p), JSON.stringify(row.cell)).toContain(c.tissue);
      classifiedFat++;
    }
  }
  // 36,5 % de las celdas de la caja son grasa; buena parte es panículo, que ya dibuja la pared.
  expect(fatRows).toBeGreaterThan(150);
  expect(classifiedFat).toBeGreaterThan(40);
});

it('la grasa junto al corazón es epicárdica e hipoecoica; más lejos sigue siendo visceral (decisiones 380 y 558)', () => {
  // Oráculo propio: la carta de pared y la distancia al corazón de su máscara, leídas aquí. Vale para la grasa D del TAC
  // y para lo que el TAC no rotula dentro de la cavidad, que se dibuja como la grasa de al lado.
  const heart = B.fields.find((f) => f.name === 'heart')!;
  const seen = { epicardialD: 0, epicardialU: 0, beyond: 0 };
  for (let k = -12; k < heart.dimensions[2] + 12; k += 2)
    for (let j = -12; j < heart.dimensions[1] + 12; j += 2)
      for (let i = -12; i < heart.dimensions[0] + 12; i += 2) {
        const p: Vec3 = [heart.originMm[0] + 1.5 * i, heart.originMm[1] + 1.5 * j, heart.originMm[2] + 1.5 * k];
        const c = at(p);
        if (c.vesselHit || c.interface === Interface.DuctLumen) continue;
        if (c.tissue !== Tissue.Fat && c.tissue !== Tissue.MesentericFat) continue;
        const owned = ids(c).join() === 'compatible_fat';
        if (!owned && c.solids?.state !== 'U') continue;
        // Sólo dentro de la cavidad y fuera de las cajas de grasa perirrenal: ahí deciden la pared y el corazón.
        const q = s0028WallAt(p);
        if (!(q?.kind === 'known' || -torsoDepth(p, scene.torso) > 50) || (owned && s0028CompatibleFat(p) !== null)) continue;
        const preperitoneal = q?.kind === 'known' && q.depthMm - q.interfaceMm < 33,
          near = s0028SourceValue(p, 'heart').d < heartFat(p);
        expect(fatLook(p), p.join(',')).toContain(c.tissue);
        if (preperitoneal) continue;
        if (!near) seen.beyond++;
        else if (owned) seen.epicardialD++;
        else seen.epicardialU++;
      }
  // En un nodo de cada dos: con la franja de 5 mm tras la cava (decisión 558), uno de cada tres dejaba 19 de grasa D junto al corazón y fuera de la
  // preperitoneal. El hígado ocupa buena parte de esa grasa hasta el diafragma (decisión 539).
  expect(seen.epicardialD).toBeGreaterThan(45);
  expect(seen.epicardialU).toBeGreaterThan(1800);
  expect(seen.beyond).toBeGreaterThan(1200);
});

it('la grasa hipoecoica pasa a visceral poco a poco, sin línea ni borde de caja, y junto al hígado no se mezclan (decisión 563)', () => {
  // Por tramos de 3 mm de la transición, la proporción de grano hipoecoico baja como la rampa; con un límite nítido iría de 1 a 0.
  const bins = Array.from({ length: 4 }, () => [0, 0]);
  let film = 0;
  for (let z = -190.63; z < 20; z += 2)
    for (let y = -100.41; y < 100; y += 2)
      for (let x = -140.29; x < 140; x += 2) {
        const p: Vec3 = [x, y, z];
        if (torsoDepth(p, scene.torso) > -20 || fatLook(p).length < 2) continue;
        const q = s0028WallAt(p);
        if (q?.kind !== 'known') continue;
        const c = at(p);
        if (c.tissue !== Tissue.Fat && c.tissue !== Tissue.MesentericFat) continue;
        const t = Math.min(1, Math.max(0, y / 50)),
          ramp = (q.depthMm - q.interfaceMm - 5 - 16 * t * t * (3 - 2 * t)) / 12;
        if (s0028SourceValue(p, 'liver').d < 2) {
          // La cápsula refleja según la grasa que toca: grano a grano salpicaría de puntos blancos.
          film++;
          expect(c.tissue, p.join(',')).toBe(ramp < 0.5 ? Tissue.Fat : Tissue.MesentericFat);
          continue;
        }
        const bin = bins[Math.floor(4 * ramp)];
        bin[0]++;
        if (c.tissue === Tissue.Fat) bin[1]++;
      }
  bins.forEach(([n, dark], i) => {
    expect(n).toBeGreaterThan(1000);
    expect(dark / n, `tramo ${i}`).toBeCloseTo(1 - (i + 0.5) / 4, 1);
  });
  expect(film).toBeGreaterThan(50);
});

it('el duodeno y el intestino delgado de s0028 llevan contenido, no líquido anecoico (decisión 384)', () => {
  // Oráculo propio: la etiqueta y la distancia del campo digestivo de la fuente, leídas aquí. A más de 4 mm por dentro de la
  // serosa (7 mm en el estómago, por sus pliegues) la luz es contenido o gas; el líquido negro hacía de cada asa un tubo sin sentido junto al riñón.
  const gut = B.fields.find((f) => f.name === 'digestiveTract')!;
  const seen: Record<string, number> = {};
  for (let k = 0; k < gut.dimensions[2]; k += 3)
    for (let j = 0; j < gut.dimensions[1]; j += 3)
      for (let i = 0; i < gut.dimensions[0]; i += 3) {
        const p: Vec3 = [gut.originMm[0] + 1.5 * i, gut.originMm[1] + 1.5 * j, gut.originMm[2] + 1.5 * k];
        const q = s0028SourceValue(p, 'digestiveTract');
        if (!(q.d < (q.label % 128 === 1 ? -7 : -4))) continue;
        const c = at(p);
        // Sólo donde el tubo digestivo es el único dueño y ningún vaso cruza la luz (en la banda de pared hay conflicto).
        const owner = ids(c).join('+');
        if (c.solids?.state !== 'known' || c.vesselHit || (owner !== 'stomach' && owner !== 'bowel')) continue;
        // La vesícula queda pegada al duodeno y al colon: su luz sí es líquido y se dibuja con su propia regla (su pera en ayunas
        // desde la decisión 413).
        if (gallbladderPearSdf(p, S0028_GALLBLADDER) - GALLBLADDER_WALL_MM < 4) continue;
        // Dentro de la banda de pared manda la pared, también donde es estimada.
        const wall = s0028WallAt(p);
        if (wall?.kind === 'known' && wall.depthMm < wall.interfaceMm) continue;
        // Etiquetas de la fuente: 1 estómago, 2 duodeno, 3 intestino delgado y 4 colon.
        const organ = q.label % 128 === 1 ? 'estómago' : q.label % 128 === 4 ? 'colon' : 'delgado';
        const key = `${organ} ${Tissue[c.tissue]}`;
        seen[key] = (seen[key] ?? 0) + 1;
        expect(c.tissue, `${p.join(',')} ${organ}`).not.toBe(Tissue.Fluid);
        if (c.tissue !== Tissue.BowelGas)
          expect(c.tissue, `${p.join(',')} ${organ}`).toBe(organ === 'colon' ? Tissue.ColonicContents : Tissue.GastricContents);
      }
  // Medido el 14-11-2026 en un nodo de cada tres: 4.207 puntos de duodeno y delgado, 3.211 de estómago y 1.860 de colon con
  // contenido, más 231 de gas en el colon. Antes de la decisión, los 4.207 eran líquido.
  expect(seen['delgado GastricContents']).toBeGreaterThan(3000);
  expect(seen['estómago GastricContents']).toBeGreaterThan(2200);
  expect(seen['colon ColonicContents']).toBeGreaterThan(1300);
  expect(seen['colon BowelGas']).toBeGreaterThan(150);
});

it('el antro de s0028 presenta una sola sección estrecha a lo largo del barrido portal subcostal', () => {
  // Tres cortes materiales del segmento visto antes, durante y después de inclinar la sonda.
  for (const [x, z] of [
    [7, -106],
    [20, -97],
    [34, -89],
  ]) {
    const stomach: number[] = [];
    for (let y = 28; y <= 90; y += 0.5) {
      const q = s0028SourceValue([x, y, z], 'digestiveTract');
      if (q.d < 0 && q.label % 128 === 1) stomach.push(y);
    }
    const span = stomach[stomach.length - 1] - stomach[0] + 0.5;
    expect(stomach.length * 0.5, `x=${x}, z=${z}`).toBe(span);
    expect(span, `x=${x}, z=${z}`).toBeGreaterThan(10);
    expect(span, `x=${x}, z=${z}`).toBeLessThan(20);
  }
});

it('el corte rotula el tubo digestivo de s0028 con los rótulos de su TAC, sin los segmentos de la otra persona', () => {
  // Oráculo propio: la etiqueta de la fuente (1 estómago, 2 duodeno, 3 intestino delgado y 4 colon). Yeyuno, íleon y los
  // segmentos del colon son la subclase U de s0028: ninguna muestra los lleva.
  const own = ['', 'Estómago', 'Duodeno', 'Intestino delgado', 'Colon'];
  const digestive = new Set<string>([...STRUCTURE_LABELS.slice(8, 17), ...own.slice(1)]);
  const seen = [0, 0, 0, 0, 0];
  brick('digestiveTract', 3, (p, d) => {
    if (!(d < -1)) return;
    const label = s0028SourceValue(p, 'digestiveTract').label % 128,
      c = at(p),
      name = STRUCTURE_LABELS[structureIdentity(p, c.tissue, c.interface, scene, c.solids)];
    if (c.tissue === Tissue.ColonicContents) expect(name, p.join(',')).toBe('Colon');
    if (!digestive.has(name)) return;
    expect(name, `${p.join(',')} rótulo ${label}`).toBe(own[label]);
    seen[label]++;
  });
  // Medido el 26-11-2026 en un nodo de cada tres: 5.655 de estómago, 465 de duodeno, 7.451 de delgado y 3.657 de colon. Antes,
  // el delgado salía «Yeyuno» y el colon, «Íleon».
  for (const [label, floor] of [
    [1, 3500],
    [2, 300],
    [3, 5000],
    [4, 2400],
  ])
    expect(seen[label], own[label]).toBeGreaterThan(floor);
});

it('el programa de s0028 da a la luz del intestino el tejido del estómago; el común conserva el líquido (decisión 384)', () => {
  // La sentencia se reconoce por su forma, como en `personShader`: el build renombra los tejidos. Brazos: estómago, colon y resto.
  const arms = (source: string) =>
    [...source.matchAll(/\?\s*(\w+)\s*:\s*label\s*(?:==\s*4\.0|>=\s*5\.0\s*&&\s*label\s*<=\s*9\.0)\s*\?\s*(\w+)\s*:\s*(\w+)\s*;/g)].map(
      (m) => m.slice(1),
    );
  const common = arms(personShader(PASSES.FRAG_RAWFIELD, { person: 'current' })),
    own = arms(personShader(PASSES.FRAG_RAWFIELD, { person: 's0028', bundle: B }));
  expect(common.length).toBeGreaterThan(0);
  // El programa de s0028 lleva la sentencia dos veces (clasificación común y lector directo); todas quedan cambiadas.
  expect(own.length).toBeGreaterThanOrEqual(common.length);
  for (const [stomach, colon, rest] of common) expect(new Set([stomach, colon, rest]).size).toBe(3);
  for (const [stomach, colon, rest] of own) {
    expect(rest).toBe(stomach);
    expect(colon).not.toBe(stomach);
  }
});
