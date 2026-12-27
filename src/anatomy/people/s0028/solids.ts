import { clamp, smoothstep, type Vec3 } from '../../../core/vec3';
import { HALF } from '../../halfFloat';
import { GALLBLADDER_WALL_MM, gallbladderPearSdf } from '../../organs/gallbladder';
import type { PersonAssets } from '../../personAssets';
import { S0028_RENAL_INTERIOR as R } from '../../s0028RenalInteriorData';
import { S0028_RENAL_INTERIOR_RUNS } from '../../s0028RenalInteriorRuns';
import { sourceDistance, sourceDistanceReader, sourceLabel } from '../../sourceVolume';
import { base62Digit } from './base62';
import { S0028_BUNDLE as B } from './descriptor';
import { buildS0028FieldMask, s0028FieldsNear, type S0028FieldsNear } from './fieldMask';
import { S0028_MASK_FIELDS } from './fieldMaskFields';
import { S0028_GALLBLADDER } from './gallbladder';
import { rigidTable } from './rigid';
import {
  intHalf,
  S0028_DISC,
  S0028_DISC_FATS,
  S0028_LIVER_SEAM_GAIN,
  s0028FatPages,
  s0028PageUploads,
  s0028RenalPages,
  s0028WideFatPages,
} from './solidsData';
import { Tissue } from '../../tissues';
import type { S0028WallSample } from './wall';
/** O máscara fuente automática; D derivación reproducible; E hipótesis acotada; U desconocido (decisión 321). */
export type S0028Certainty = 'O' | 'D' | 'E' | 'U';
/**
 * Vocabulario cerrado de dueños P3 (el de r1, `s0028-solids.py`, más la banda P2): Gerota, cuadrado lumbar aislado,
 * diafragma posterior, interior renal y compartimentos perirrenal/pararrenal no son dueños; quedan U.
 */
export type S0028OwnerId =
  | 'liver'
  | 'spleen'
  | 'pancreas'
  | 'kidney_right'
  | 'kidney_left'
  | 'gallbladder'
  | 'bladder'
  | 'stomach'
  | 'bowel'
  | 'iliopsoas_left'
  | 'iliopsoas_right'
  | 'autochthon_left'
  | 'autochthon_right'
  | 'bone'
  | 'cartilage'
  | 'kidney_cyst_left'
  | 'lung'
  | 'heart'
  | 'wall'
  | 'compatible_fat';
/** Un dueño geométrico: borde D (SDF lineal de su máscara O, banda P2 o vóxel de grasa) y certeza de su interior. */
export interface S0028Owner {
  readonly id: S0028OwnerId;
  /** Distancia con signo al borde propio (mm, negativa dentro); 0 en la grasa, cuyo borde es el del vóxel. */
  readonly d: number;
  readonly certainty: S0028Certainty;
}
/** Todos los dueños independientes de un punto, antes de cualquier política: ≥ 2 es conflicto y se conservan todos. */
export interface S0028Ownership {
  readonly state: 'known' | 'conflict' | 'U';
  readonly owners: readonly S0028Owner[];
  /** Distancia con signo al borde O de la máscara renal más cercana (mm; 16 fuera de ambas cajas): su contorno acústico. */
  readonly kidneyMm: number;
}

/**
 * Sin mapa de ocupación: todos los campos «cerca» en todo punto, como `S28_NEAR=-1` en la GLSL. Es la ruta anterior a la decisión
 * 417 (cada campo se lee siempre). Solo la usa la prueba de igualdad (`s0028FieldMaskCpu.test.ts`); no es un interruptor de producto.
 */
export const S0028_EVERY_FIELD_NEAR: S0028FieldsNear = () => -1;

/**
 * Etiquetas del interior renal (r5): el exportador offline las saca del propio TAC; 0 es U. Dentro del parénquima, el 5 es corteza y
 * el 4 médula que miran al seno (decisión 564): el mismo material, sin cápsula.
 */
export const S0028_RENAL_LABEL = { U: 0, cortex: 1, medulla: 2, sinusFat: 3, collectingSystem: 4, sinusUnclassified: 5 } as const;
/** Código por vóxel de cada etiqueta (U, corteza, médula, seno graso, colector, seno sin subclasificar): con el bit 3, hipótesis E. */
export const S0028_RENAL_CODES: readonly number[] = [0, 9, 10, 3, 4, 13];
/**
 * Las cinco etiquetas que pueden seguir a cada una (U, corteza, médula, seno graso, colector, seno sin subclasificar), de más a
 * menos frecuente en este TAC; las cinco últimas, al empezar una caja.
 */
export const S0028_RENAL_NEXT = '13542025431543054120352103124001234';
export const S0028_RENAL_PAIR_TOKENS = '!#$%&()*+,-./:;<=>?@[]^_{}|';
/**
 * Código por vóxel (xyz, z rápida) de los tramos de una caja del interior renal. La primera cifra en base 62 de un tramo da su
 * etiqueta, por su orden en `S0028_RENAL_NEXT` tras la del tramo anterior, y su longitud: 0–40, la primera etiqueta de 1 a 41
 * vóxeles; 41–51, la segunda de 1 a 11; 52–56, la de orden 0–4 con 1 a 62 vóxeles más que su forma corta (la cifra siguiente), y
 * 57–61, con 63 o más (las tres siguientes). Las escribe `tools/anatomy/s0028RenalRuns.ts`.
 */
export function s0028RenalRunCodes(runs: string, voxels: number): Uint8Array {
  if (runs.startsWith('~')) {
    const end = runs.indexOf('~', 1);
    const count = (end - 1) / 2;
    if (!Number.isInteger(count) || count < 1 || count > S0028_RENAL_PAIR_TOKENS.length)
      throw new Error('Diccionario de tramos renales s0028 inválido');
    const pairs = runs.slice(1, end);
    runs = runs.slice(end + 1);
    for (let i = count - 1; i >= 0; i--) runs = runs.replaceAll(S0028_RENAL_PAIR_TOKENS[i], pairs.slice(2 * i, 2 * i + 2));
  }
  const codes = new Uint8Array(voxels);
  let at = 0,
    i = 0,
    label = 6;
  const read = (count: number) => {
    let n = 0;
    while (count--) n = 62 * n + base62Digit(runs, i++);
    return n;
  };
  while (i < runs.length) {
    const head = read(1),
      rank = head < 41 ? 0 : head < 52 ? 1 : (head - 52) % 5,
      short = rank === 0 ? 41 : rank === 1 ? 11 : 0,
      n = head < 52 ? head + 1 - 41 * rank : head < 57 ? short + 1 + read(1) : short + 63 + read(3);
    label = +S0028_RENAL_NEXT[5 * label + rank];
    codes.fill(S0028_RENAL_CODES[label], at, at + n);
    at += n;
  }
  if (at !== voxels) throw new Error('Interior renal s0028 truncado');
  return codes;
}
let renalCodes: readonly Uint8Array[] | undefined;
/** Código por vóxel de cada caja (xyz, z rápida): bits 0–2 la etiqueta, bit 3 hipótesis E. Se expande una vez. */
function s0028RenalCodes(): readonly Uint8Array[] {
  renalCodes ??= R.boxes.map((b, i) =>
    s0028RenalRunCodes(S0028_RENAL_INTERIOR_RUNS[i], b.dimensions[0] * b.dimensions[1] * b.dimensions[2]),
  );
  return renalCodes;
}

export function createSolidsQueries(assets: PersonAssets) {
  const abdominalAtlas = assets.buffers.abdominal,
    thoracicAtlas = assets.buffers.thoracic;
  /**
   * Contorno acústico renal (r3): el borde O de la máscara es la cara `RenalCapsule` aunque a ambos lados haya U. La
   * dibujan las muestras a menos de esto de él: más que el alcance del perfil de una cara de dos lados (0,49 mm por la
   * cota de gradiente 1,5 y la de la compresión) y dentro del vóxel en el que la GPU lee los ocho nodos exactos (con
   * 1,5 mm el corte caía en el borde del filtro del hardware: 4 de 364 muestras distintas). Dentro, sin corteza ni seno.
   */

  // Campo P1, dueño (o dueños por etiqueta nearest 1…n) y certeza del interior. Los vasos fuente son de P5.
  const TABLE: ReadonlyArray<readonly [string, S0028OwnerId | readonly S0028OwnerId[], S0028Certainty]> = [
    ['liver', 'liver', 'O'],
    ['spleen', 'spleen', 'O'],
    ['pancreas', 'pancreas', 'O'],
    // Borde D de la máscara. El dueño sigue siendo U: su interior lo rotula `s0028RenalInterior` (E) y sin rótulo es U.
    ['kidneyRight', 'kidney_right', 'U'],
    ['kidneyLeft', 'kidney_left', 'U'],
    // Su dueño es la pera en ayunas, una hipótesis E (decisión 413); el campo queda en la tabla por el orden de los índices.
    ['gallbladder', 'gallbladder', 'E'],
    ['bladder', 'bladder', 'O'],
    ['digestiveTract', ['stomach', 'bowel', 'bowel', 'bowel'], 'O'],
    ['posteriorMuscle', ['iliopsoas_left', 'iliopsoas_right', 'autochthon_left', 'autochthon_right'], 'O'],
    ['lumbarSacralBone', 'bone', 'O'],
    ['sacrum', 'bone', 'O'],
    ['thoracicBone', 'bone', 'O'],
    ['cartilage', 'cartilage', 'O'],
    // Contenido líquido de un quiste simple: hipótesis E, rotulada.
    ['renalCysts', 'kidney_cyst_left', 'E'],
    ['lung', 'lung', 'O'],
    // Interiores cardíacos E de P7.
    ['heart', 'heart', 'E'],
  ];
  const FIELDS = TABLE.map(([name]) => B.fields.find((f) => f.name === name)!);
  /**
   * Vesícula en ayunas (decisión 413): su dueño es la pera de `S0028_GALLBLADDER` hasta la cara externa de su pared, no la máscara
   * contraída del TAC (campo 5), y dentro de ella ceden las vísceras blandas que la rodean (hígado, bazo, páncreas, vejiga y tubo
   * digestivo, campos 0, 1, 2, 6 y 7): la fosa se adapta a la vesícula llena, como el ángulo hepático del colon bajo su fondo.
   */
  const GALLBLADDER_FIELD = 5,
    YIELDS_TO_GALLBLADDER: ReadonlySet<number> = new Set([0, 1, 2, 6, 7]);
  // Vasos fuente (P5): no son dueños P3, pero la grasa compatible D tampoco puede reclamar su interior. Los nodos de grasa
  // nunca caen en un campo P1 (rejillas alineadas); la lámina subvóxel de los vasos sí (revisión r2: 9/800.000 muestras).
  const VESSELS = ['aorta', 'inferior_vena_cava', 'portal_vein_and_splenic_vein'].map((name) => B.fields.find((f) => f.name === name)!);
  const insideVessel = (p: Vec3): boolean =>
    VESSELS.some((f) => sourceDistance(f.asset === 'abdominal' ? abdominalAtlas! : thoracicAtlas!, p, f, B[f.asset].textureDimensions) < 0);
  /**
   * Mapa de ocupación de los campos (decisiones 400 y 417): el que sube la GPU, calculado una vez al primer uso. `fieldsNear` da
   * los bits de la celda de un punto; con el de un campo apagado, su distancia es 16 exactamente y la CPU, como la GPU, no lo lee.
   * `NEAR`, el bit de cada campo de `TABLE`: todo campo del descriptor tiene el suyo (`s0028FieldMaskCpu.test.ts`).
   */
  let fieldMask: Uint32Array | undefined;
  const s0028FieldMask = (): Uint32Array => (fieldMask ??= buildS0028FieldMask(abdominalAtlas, thoracicAtlas));
  const fieldsNear = s0028FieldsNear(s0028FieldMask);
  const NEAR = TABLE.map(([name]) => 1 << (S0028_MASK_FIELDS as readonly string[]).indexOf(name));

  let fat: Uint16Array | undefined;
  let wideFat: Uint16Array | undefined;
  /**
   * Vista del bloque P3 de la reserva verificada (tras el derivado P2): un byte por half exacto, bits little-endian,
   * cajas xyz con z rápida. Ninguna copia; rechaza bytes no enteros, fuera de 0…255, relleno no nulo o una tabla de
   * páginas distinta de la del descriptor (la que la GPU lleva como constante).
   */
  function setS0028Solids(capacity: ArrayBuffer): void {
    const S = B.solids;
    if (capacity.byteLength !== B.capacity.rawBytes) throw new Error('Paquete P3 s0028 incompleto');
    const words = new Uint16Array(capacity, 4096 + S.offsetBytes, S.encodedBytes / 2);
    for (let i = 0; i < words.length; i++) {
      const v = HALF[words[i]];
      if (i < S.byteCount ? !(v >= 0 && v <= 255 && v === Math.floor(v)) : words[i] !== 0) throw new Error('Grasa P3 corrupta');
    }
    const table = new Uint16Array(capacity, 4096 + S.offsetBytes + S.encodedBytes, S.pageTableBytes / 2);
    if (s0028FatPages().flat().join() !== table.join()) throw new Error('Tabla de páginas P3 distinta');
    // Grasa del abdomen a 3 mm, tras el bloque P3 en la misma reserva: un byte por half exacto, relleno nulo.
    const F = B.wideFat;
    const wide = new Uint16Array(capacity, 4096 + F.offsetBytes, F.encodedBytes / 2);
    for (let i = 0; i < wide.length; i++) {
      const v = HALF[wide[i]];
      if (i < F.byteCount ? !(v >= 0 && v <= 255 && v === Math.floor(v)) : wide[i] !== 0) throw new Error('Grasa amplia corrupta');
    }
    fat = words;
    wideFat = wide;
  }

  /** Las páginas de grasa en sus colocaciones del atlas abdominal ya asignado: texSubImage, sin textura ni sampler nuevos. */
  function s0028SolidsUploads(): ReadonlyArray<{ offset: readonly number[]; size: readonly number[]; data: Uint16Array }> {
    if (!fat) throw new Error('Paquete P3 s0028 no cargado');
    return [...s0028PageUploads(s0028FatPages(), fat), ...s0028RenalUploads(), ...s0028PageUploads(s0028WideFatPages(), wideFat!)];
  }

  /** Páginas del interior renal: dos vóxeles por byte (el par en el nibble bajo), un byte exacto por half, página nueva por caja. */
  function s0028RenalUploads(): ReadonlyArray<{ offset: readonly number[]; size: readonly number[]; data: Uint16Array }> {
    const words = new Uint16Array(2048 * R.pageCount);
    s0028RenalCodes().forEach((codes, i) => {
      for (let v = 0; v < codes.length; v += 2)
        words[2048 * R.boxes[i].pageBase + (v >> 1)] = intHalf(codes[v] | ((codes[v + 1] ?? 0) << 4));
    });
    return s0028PageUploads(s0028RenalPages(), words);
  }

  /**
   * Etiqueta del interior renal en el vóxel nearest de la caja del lado de p (derecha si x < 10 mm): 1 corteza y 2 médula
   * (hipótesis E, dentro de la máscara renal), 3 seno graso y 4 colector (D, en el hueco del hilio, fuera de la máscara),
   * 5 vasos e interfaces del seno sin subclasificar (compartimento D, material E); 0 es U, también fuera de la caja.
   * Par GLSL: `s28PRen`.
   * @twin s0028-interior-renal
   */
  function s0028RenalInterior(p: Vec3): number {
    const side = p[0] < 10 ? 0 : 1,
      b = R.boxes[side],
      [nx, ny, nz] = b.dimensions,
      x = Math.round((p[0] - b.originMm[0]) / 1.5),
      y = Math.round((p[1] - b.originMm[1]) / 1.5),
      z = Math.round((p[2] - b.originMm[2]) / 1.5);
    // El dominio lo decide el índice redondeado, no la coordenada: en la última cara de la caja el float32 de la GPU
    // y el double de la CPU caerían a lados distintos de una comparación continua.
    if (!(x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz)) return 0;
    return s0028RenalCodes()[side][(x * ny + y) * nz + z] & 7;
  }

  /**
   * Gradiente analítico (mm/mm) de la trilineal del riñón cuya caja contiene p (derecho si x < 10 mm): lineal en cada eje
   * dentro de la celda, su derivada es exactamente la diferencia de la trilineal en las dos caras de la celda que
   * contienen a p, entre 1,5 mm (los mismos ocho nodos; no un paso de diferencias finitas). null fuera de la caja.
   * Par GLSL: `s28PGrad`.
   * @twin s0028-gradiente-renal
   */
  function s0028KidneyGradient(p: Vec3): Vec3 | null {
    const f = FIELDS[p[0] < 10 ? 3 : 4],
      d = (q: Vec3) => sourceDistance(abdominalAtlas!, q, f, B.abdominal.textureDimensions);
    if (p.some((v, k) => !((v - f.originMm[k]) / 1.5 >= 0 && (v - f.originMm[k]) / 1.5 <= f.dimensions[k] - 1))) return null;
    return p.map((v, k) => {
      const lo: Vec3 = [...p],
        hi: Vec3 = [...p];
      lo[k] = f.originMm[k] + 1.5 * Math.min(f.dimensions[k] - 2, Math.floor((v - f.originMm[k]) / 1.5));
      hi[k] = lo[k] + 1.5;
      return (d(hi) - d(lo)) / 1.5;
    }) as Vec3;
  }

  /**
   * Normal de la cara renal para el eco: la media del contorno a 3 mm (cuatro lecturas en los vértices de un tetraedro), que no
   * sigue el escalón del vóxel, mezclada de forma continua con el gradiente local: manda este donde la media se anula o se da la
   * vuelta (un borde fino del hilio) y junto al borde de la caja.
   * Par GLSL: `renalAtlasFaceGradient`.
   * @twin s0028-gradiente-renal
   */
  function s0028KidneyFaceGradient(p: Vec3): Vec3 | null {
    const local = s0028KidneyGradient(p);
    if (!local) return null;
    const f = FIELDS[p[0] < 10 ? 3 : 4];
    // Las cuatro lecturas caen dentro de la caja sólo a más de 3 mm de su borde: la media entra de 3 a 4,5 mm.
    const edge = Math.min(...p.map((v, k) => Math.min(v - f.originMm[k], f.originMm[k] + 1.5 * (f.dimensions[k] - 1) - v))),
      wb = smoothstep(3, 4.5, edge);
    if (wb <= 0) return local;
    const mean: Vec3 = [0, 0, 0];
    for (const k of [
      [3, -3, -3],
      [-3, -3, 3],
      [-3, 3, -3],
      [3, 3, 3],
    ]) {
      const d = sourceDistance(abdominalAtlas!, [p[0] + k[0], p[1] + k[1], p[2] + k[2]], f, B.abdominal.textureDimensions);
      for (let i = 0; i < 3; i++) mean[i] += (k[i] * d) / 36;
    }
    const lm = Math.hypot(...mean),
      ll = Math.hypot(...local),
      // Acuerdo entre la media y el local: su coseno; con el local degenerado (un nodo extremo de la trilineal) vale 1.
      agree =
        (mean[0] * local[0] + mean[1] * local[1] + mean[2] * local[2]) / Math.max(lm * Math.max(ll, 0.25), 1e-6) +
        1 -
        Math.min(1, ll / 0.25),
      w = wb * smoothstep(0.3, 0.7, lm) * smoothstep(0, 0.5, agree);
    return local.map((v, i) => v + (mean[i] - v) * w) as Vec3;
  }

  /**
   * Grasa compatible D del vóxel nearest (HU [−190, −30], ≤30 mm del riñón, sin máscara); null fuera de ambas cajas.
   * @twin s0028-duenos
   */
  function s0028CompatibleFat(p: Vec3): boolean | null {
    if (!fat) throw new Error('Paquete P3 s0028 no cargado');
    let covered = false;
    for (const b of B.solids.boxes) {
      const [nx, ny, nz] = b.dimensions,
        x = (p[0] - b.originMm[0]) / 1.5,
        y = (p[1] - b.originMm[1]) / 1.5,
        z = (p[2] - b.originMm[2]) / 1.5;
      if (!(x >= 0 && y >= 0 && z >= 0 && x <= nx - 1 && y <= ny - 1 && z <= nz - 1)) continue;
      covered = true;
      const bit = (Math.round(x) * ny + Math.round(y)) * nz + Math.round(z);
      if ((HALF[fat[b.byteOffset + (bit >> 3)]] >> (bit & 7)) & 1) return true;
    }
    return covered ? false : null;
  }

  /**
   * Grasa compatible D del abdomen en celdas de 3 mm (mayoría de sus 8 vóxeles de 1,5 mm con HU [−190, −30] y sin máscara
   * fuente): la celda que contiene p. Fuera de su caja, o sin la reserva cargada, no hay grasa. Par GLSL: `s28PWide`.
   * @twin s0028-grasa-amplia
   */
  function s0028WideFat(p: Vec3): boolean {
    if (!wideFat) return false;
    const F = B.wideFat,
      [nx, ny, nz] = F.dimensions,
      x = Math.floor((p[0] - F.originMm[0]) / 3),
      y = Math.floor((p[1] - F.originMm[1]) / 3),
      z = Math.floor((p[2] - F.originMm[2]) / 3);
    if (!(x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz)) return false;
    const bit = (x * ny + y) * nz + z;
    return ((HALF[wideFat[bit >> 3]] >> (bit & 7)) & 1) === 1;
  }

  type FieldReader = (x: number, y: number, z: number) => number;
  let readers: FieldReader[] | null = null;
  /** Lectores de los campos de `TABLE`, resueltos la primera vez (`sourceDistanceReader`, bit a bit `sourceDistance`). */
  const fieldReaders = (): FieldReader[] =>
    (readers ??= FIELDS.map((f) =>
      sourceDistanceReader(f.asset === 'abdominal' ? abdominalAtlas! : thoracicAtlas!, f, B[f.asset].textureDimensions),
    ));
  // Los campos de las zonas rígidas, en su orden de lectura: los riñones y los huesos y cartílagos.
  const KIDNEY_FIELDS = [3, 4],
    BONE_FIELDS = [9, 10, 11, 12];

  /**
   * Zonas rígidas por dueño en la compresión (r3), a lo largo de la línea E + dir·t del tronco rígido (en apnea, material =
   * rígido): la entrada de cada hueso o cartílago (hasta ocho), el subconjunto vertebral y sacro y los tramos renales [entrada, salida] (el quiste y el seno
   * no son máscara renal: quedan entre dos tramos). Pasos de 0,75 mm afinados por bisección. Un campo que el mapa de ocupación
   * deja lejos del punto vale 16, no es interior, y no se lee (decisión 417); `near` distinto solo en la prueba de igualdad.
   */
  function s0028RigidSpan(
    E: Vec3,
    dir: Vec3,
    tMax: number,
    near: S0028FieldsNear = fieldsNear,
  ): [bones: number[], renal: number[], axialBones: number[]] {
    const read = fieldReaders();
    // el mismo punto para cada campo y el mismo orden de `some`: los riñones (3, 4) y los huesos y cartílagos (9–12)
    const inside = (t: number, kidney: boolean): boolean => {
      const x = E[0] + dir[0] * t,
        y = E[1] + dir[1] * t,
        z = E[2] + dir[2] * t,
        bits = near(x, y, z);
      return (kidney ? KIDNEY_FIELDS : BONE_FIELDS).some((i) => (bits & NEAR[i]) !== 0 && read[i](x, y, z) < 0);
    };
    const edge = (a: number, kidney: boolean): number => {
      if (a < -2) return a + 0.75;
      let b = a + 0.75;
      const start = inside(a, kidney);
      for (let i = 0; i < 7; i++) {
        const m = (a + b) / 2;
        if (inside(m, kidney) === start) a = m;
        else b = m;
      }
      return (a + b) / 2;
    };
    const bones: number[] = [],
      renal: number[] = [],
      axialBones: number[] = [];
    const axialAt = (t: number): boolean => {
      const p: Vec3 = [E[0] + dir[0] * t, E[1] + dir[1] * t, E[2] + dir[2] * t];
      const present = near(...p);
      if ((present & NEAR[10]) !== 0 && read[10](...p) < 0) return true;
      if ((present & NEAR[9]) !== 0 && read[9](...p) < 0) {
        if (sourceLabel(abdominalAtlas!, p, FIELDS[9], B.abdominal.textureDimensions) % 128 <= 5) return true;
      }
      if ((present & NEAR[11]) === 0 || read[11](...p) >= 0) return false;
      const label = sourceLabel(thoracicAtlas!, p, FIELDS[11], B.thoracic.textureDimensions) % 128;
      return label >= 25 && label <= 36;
    };
    let bone = false;
    for (let t = -2; t <= tMax; t += 0.75) {
      const b = inside(t, false);
      if (b && !bone && bones.length < 8) {
        const entry = edge(t - 0.75, false);
        bones.push(entry);
        if (axialAt(t)) axialBones.push(entry);
      }
      if (inside(t, true) !== renal.length % 2 > 0) renal.push(edge(t - 0.75, true));
      bone = b;
    }
    if (renal.length % 2) renal.push(tMax);
    return [bones, renal, axialBones];
  }

  /**
   * Dueños independientes de un punto MATERIAL s0028: cada campo P1 con SDF lineal < 0 (identidad por etiqueta nearest),
   * la banda P2 conocida (1,5 ≤ profundidad < interfaz) y la grasa compatible D, que por definición sólo existe donde ninguna
   * máscara fuente reclama el punto. El hueso dentro de la pared es contenido del complejo P2, no un choque. Sin precedencia:
   * dos o más dueños son conflicto y se conservan todos. Un campo que el mapa de ocupación deja lejos del punto vale 16: ni dueño ni
   * contorno renal, y no se lee (decisión 417, como `s28P`); `near` distinto solo en la prueba de igualdad.
   * @twin s0028-duenos
   */
  function s0028Owners(p: Vec3, q: S0028WallSample | undefined, near: S0028FieldsNear = fieldsNear): S0028Ownership {
    if (!abdominalAtlas || !thoracicAtlas) throw new Error('Clasificador P3 sin s0028');
    const owners: S0028Owner[] = [];
    let kidneyMm = 16;
    const gallbladder = gallbladderPearSdf(p, S0028_GALLBLADDER) - GALLBLADDER_WALL_MM,
      bits = near(p[0], p[1], p[2]);
    for (let i = 0; i < TABLE.length; i++) {
      if (gallbladder < 0 && YIELDS_TO_GALLBLADDER.has(i)) continue;
      // La vesícula es su pera, no el campo: su bit no cuenta.
      if (i !== GALLBLADDER_FIELD && !(bits & NEAR[i])) continue;
      const f = FIELDS[i],
        data = f.asset === 'abdominal' ? abdominalAtlas : thoracicAtlas,
        dims = B[f.asset].textureDimensions,
        d = i === GALLBLADDER_FIELD ? gallbladder : sourceDistance(data, p, f, dims);
      if (i === 3 || i === 4) kidneyMm = Math.min(kidneyMm, d);
      if (!(d < 0)) continue;
      const [, id, certainty] = TABLE[i];
      let owner = id as S0028OwnerId;
      if (typeof id !== 'string') {
        const label = sourceLabel(data, p, f, dims) % 128;
        if (!(label >= 1 && label <= id.length)) throw new Error('Etiqueta P3 fuera del contrato: ' + f.name);
        owner = id[label - 1];
      }
      // Vértebras, sacro, caderas y costillas son un mismo material O; el primero conserva su etiqueta P1.
      if (owner !== 'bone' || !owners.some((o) => o.id === 'bone')) owners.push({ id: owner, d, certainty });
    }
    const skeleton = owners.some((o) => o.id === 'bone' || o.id === 'cartilage');
    // Una pared estimada (celda con alguna esquina interpolada en un hueco de la carta, decisión 376) no disputa un órgano medido.
    if (q?.kind === 'known' && q.depthMm >= 1.5 && q.depthMm < q.interfaceMm && !skeleton && !(q.estimated && owners.length > 0))
      owners.push({ id: 'wall', d: -Math.min(q.depthMm - 1.5, q.interfaceMm - q.depthMm), certainty: q.depthMm < q.outerMm ? 'D' : 'U' });
    if (!owners.some((o) => o.id !== 'wall') && s0028CompatibleFat(p) && !insideVessel(p))
      owners.push({ id: 'compatible_fat', d: 0, certainty: 'D' });
    // Fuera de las cajas renales la grasa P3 no está evaluada: ahí vale la del abdomen a 3 mm, sólo donde no hay ningún
    // dueño (tampoco la pared, que ya tiene su panículo) ni vaso fuente.
    if (!owners.length && s0028CompatibleFat(p) === null && s0028WideFat(p) && !insideVessel(p))
      owners.push({ id: 'compatible_fat', d: 0, certainty: 'D' });
    return { state: owners.length > 1 ? 'conflict' : owners.length ? 'known' : 'U', owners, kidneyMm };
  }

  /**
   * Profundidad en el disco (531) y distancia a la cara anterior del conjunto cuerpo–anillo, en mm.
   * [EXTRAPOLACIÓN PROPIA] En el grosor de corte, la cara anterior del anillo y el reborde de los platillos
   * vecinos forman un solo reflector. Ni el recorte dorsal ni el inferior del cilindro son superficies acústicas.
   * La pared arterial puede ver el reflector desde fuera, como la cortical, pero nunca se convierte en disco.
   * @twin clasificacion
   */
  function s0028DiscDepth([x, y, z]: Vec3, boneMm: number, tissue: Tissue) {
    const k = S0028_DISC;
    if (boneMm >= k.reachMm || (!S0028_DISC_FATS.includes(tissue) && tissue !== Tissue.ArteryWall)) return;
    const back = y - k.y + k.backwardMm * smoothstep(k.low, k.high, z),
      up = clamp((z - k.asideLow) / (k.asideHigh - k.asideLow), 0, 1),
      side = (x - k.x + k.asideMm * up) * (1 + k.slim * up),
      radial = Math.hypot(side, back) - k.radiusMm,
      depth = Math.min(-radial, k.behindMm - k.narrow * Math.max(0, z - k.narrowFrom) + back, z - k.floor);
    return {
      depth: tissue === Tissue.ArteryWall ? 0 : depth,
      surface: back > 0 && z > k.floor ? Math.min(boneMm, radial) : boneMm,
    };
  }

  if (assets.buffers.capacity) setS0028Solids(assets.buffers.capacity);
  return Object.freeze({
    s0028SolidsUploads,
    s0028KidneyGradient,
    s0028KidneyFaceGradient,
    s0028CompatibleFat,
    s0028WideFat,
    s0028RenalInterior,
    s0028RigidSpan,
    s0028RigidTable: rigidTable,
    s0028Owners,
    s0028DiscDepth,
    liverSeamGain: S0028_LIVER_SEAM_GAIN,
    s0028FieldMask,
  });
}
