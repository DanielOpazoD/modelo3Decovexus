/**
 * Pared abdominal idealizada de s0028 (decisión 559): planos lisos, casi paralelos entre sí y a la piel, con espesores que cambian a lo
 * largo de varios centímetros. Corrige el dato, no la imagen: CPU, GPU, contacto de la sonda y respiración leen los mismos recursos.
 *
 *   git cat-file blob c91694b3:src/anatomy/s0028/abdominal-direct.gzip.bin > A.gz
 *   git cat-file blob c91694b3:src/anatomy/s0028/annotation-capacity.gzip.bin > C.gz
 *   node --import tsx tools/anatomy/s0028-wall-ideal.ts A.gz C.gz [--write]
 *
 * 1. Piel (EDT de 3 mm). Venía de una máscara de vóxel y a más de 15 mm de la piel estaba redondeada a 1/4 mm: su gradiente, con el que
 *    cada punto se proyecta sobre la carta, bailaba y a 25 mm de hondo movía la lectura unos 2 mm. Se alisa con una gaussiana de
 *    `SKIN_SIGMA_MM` compensada (2G − G², que no encoge la curvatura del tronco) y se guarda con paso más fino.
 * 2. Carta. La cara interna y el espesor del músculo son dos láminas elásticas (`sheet`) ajustadas a lo medido: ceden a los abombamientos
 *    de 2–4 mm cada 2–4 cm, que en la imagen son jorobas, y siguen lisas más allá del borde. Todo el contorno queda con pared salvo la
 *    espalda (`BACK_COLUMNS`): lo que el TAC no midió es una estimación rotulada (E, E, E), apoyada en las costillas y por fuera de los
 *    órganos medidos. Sin ella las fascias acababan en un corte recto a 12 mm del borde y la sonda perdía apoyo entre dos líneas. No
 *    decide cuánto se mueve un órgano al respirar: partía el diafragma donde linda con la espalda.
 *    La grasa de los flancos bajos, de hasta 45 mm, se adelgaza para que la cara interna no pase de `DEEPEST_MM`. En el reborde costal la
 *    pared medida pasa de 20 a 45 mm en 1 cm: se rebaja el lado grueso a un talud (`ramp`), que si no la lámina hundía 6 mm el fino, y
 *    las costillas medidas sujetan la cara interna, que si no las dejaba sueltas por dentro. La fascia externa pasa por delante de toda
 *    costilla medida y de casi todas las demás, en algún sitio a ras.
 * 3. `TRIMS` devuelve a la sonda el empuje de partida bajo la cava.
 * 4. Mapa E del bloque derivado, con la regla de `s0028-wall-derived.py`; las rampas respiratorias no se tocan.
 * 5. Grasa del TAC (P3): deja de reclamar los vóxeles que quedan dentro de la pared; dos dueños de un punto se dibujan como conflicto.
 *
 * Parte siempre de la piel, la carta y los órganos de A.gz y C.gz (c91694b3, fijados por hash); del árbol lee las costillas, y en él
 * escribe solo la piel, la carta y esa grasa: se puede repetir en cualquier orden. Va después de `s0028-ribs.ts` y antes de los pasos de
 * los órganos, que respetan la cara nueva. Después: `build-s0028-surfaces.ts`. No es una medida ni validación clínica.
 * [EXTRAPOLACIÓN PROPIA]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { smoothstep, type Vec3 } from '../../src/core/vec3';
import { HALF, toHalf } from '../../src/anatomy/halfFloat';
import { sourceDistance } from '../../src/anatomy/sourceVolume';
import { installS0028Cpu } from '../../src/anatomy/people/s0028/cpu';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { validateReferenceBody } from '../../src/anatomy/referenceBody';
import { DESCRIPTOR, gaussian, gzipped, MANIFEST, readAtlas, replaceIn, sha, WALL_DATA, type Grid } from './s0028-atlas-file';
import { S0028_WALL_PACKAGE } from '../../src/anatomy/s0028WallData';

/** Desviación (mm) del alisado de la profundidad bajo la piel. */
const SKIN_SIGMA_MM = 6;
/** Paso (mm) con que se guarda la profundidad alisada: la mitad del que tenía a la altura de la pared. */
const SKIN_STEP_MM = 1 / 8;
/** La piel no se toca: el alisado entra a partir de esta profundidad (mm), más allá de los nodos que leen la piel y su normal, que fijan
 * dónde se apoya la sonda y con qué plano corta. Así cada ventana sigue viendo el mismo corte. */
const UNDER_SKIN_MM = 6;
/** Rigidez de las láminas: los planos solo cambian de espesor a lo largo de varias veces estos milímetros. */
const SHEET_MM = 15;
/** Lejos de lo medido, la lámina vuelve a su espesor mediano en unos estos milímetros. */
const RELAX_MM = 40;
/** Columnas de la carta sin pared: la espalda, de músculo segmentado, que ninguna ventana cruza. */
const BACK_COLUMNS = [318, 456] as const;
/** Espesor mínimo (mm) de la banda muscular: la línea alba sigue siendo la zona fina, sin que las dos fascias se toquen. */
const MUSCLE_MIN_MM = 3;
/** Tope (mm) de la cara interna bajo la piel: en los flancos bajos la profundidad llega ahí a su cresta, donde un punto equidista de dos
 * sitios de la piel, y los planos se quebraban. */
const DEEPEST_MM = 45;
/** Una costilla queda dentro del músculo, con la cara interna a estos mm de su borde superficial (mediana de lo medido)… */
const RIB_TO_FACE_MM = 5.5,
  /** …o, donde la pared engrosa de golpe y no caben, al menos a estos: la costilla no se despega de ella. [ESTIMADO] */
  RIB_INSIDE_MM = 1,
  /** Peso de una costilla medida que la pared rebajada dejaría suelta: con 500, la lámina hunde 1 mm más el lado fino del reborde costal.
   * [ESTIMADO] */
  RIB_HOLD_WEIGHT = 2000;
/** La fascia externa pide pasar a estos mm por delante de la costilla. [ESTIMADO] */
const RIB_COVER_MM = 4,
  /** Donde la lámina no la deja al menos a estos, la petición pesa más en la vuelta siguiente: a ras del hueso y con la sonda apoyada, la
   * línea de la fascia sustituía al arco brillante de la costilla. [ESTIMADO] */
  RIB_CLEAR_MM = 2.5,
  RIB_COVER_WEIGHTS = [30, 300, 3000];
/** Por encima de esta z (mm), la del reborde costal, la pared medida se rebaja a un talud y va sujeta a sus costillas. Con −50 queda fuera
 * la última costilla que ve la porta y vuelve el escalón; más abajo se deformaría la pared de los flancos, que es buena. [ESTIMADO] */
const MARGIN_Z_MM = -60,
  /** Talud (mm de espesor por mm de piel). Con 0,6 u 0,8 la porta mide lo mismo, pero la cara interna se quiebra más al barrer. [ESTIMADO] */
  THICKEN_SLOPE = 0.4,
  /** Holgura (mm) desde la que cuenta: con 0, las jorobas del TAC ya son escalón y el lado fino pierde 2 mm. [ESTIMADO] */
  THICKEN_SLACK_MM = 2;
/** Holgura mínima (mm) entre la cara interna estimada y un órgano medido; en el riñón, el sitio de su grasa. */
const ORGAN_GAPS_MM = { liver: 3, spleen: 3, digestiveTract: 5, kidneyRight: 22, kidneyLeft: 22 } as const;
/** Pesos frente a un nodo medido de los apoyos estimados, que son uno de cada cuatro nodos: una costilla o el músculo entre dos grasas
 * orientan la lámina; un órgano la detiene. */
const GUIDE_WEIGHT = 0.3,
  LIMIT_WEIGHT = 5,
  /** Lo más lejos (mm) de la primera lámina que se acepta ese músculo. */
  GUIDE_REACH_MM = 12;
/** Radio (mm) del mapa E de `s0028-wall-derived.py`. */
const E_RADIUS_MM = 12;
/** Nodo estimado en sus tres fronteras, como los de la decisión 376, y también en la cuarta: se dibuja pero no interviene al respirar. */
const ESTIMATED_CODE = 2040;
/** Tope de los campos de distancia del atlas. */
const FAR_MM = 16;
/** Los recursos de c91694b3: la piel y la carta de las decisiones 489 y 517, y los órganos medidos. */
const INPUT_SHA256 = {
  abdominal: '8a512aa6e13e327518be8b1ab44b53043428630e1cff5dfa1064eae7079d0faf',
  capacity: 'b3618f6d2215709307ee8868de802d8af049b6a405b7f679af7c2e4cd74c1045',
};

const ROWS = 181,
  COLS = 512,
  NODES = ROWS * COLS,
  TILE_WORDS = 65 * 91 * 2 * 2,
  PAGE_WORDS = 65 * 91 * 2,
  PAYLOAD_AT = 4096,
  Z0 = -210,
  ROW_MM = 1.5;
const bytesOf = (words: Uint16Array) => new Uint8Array(words.buffer, words.byteOffset, words.byteLength);

// ---------------------------------------------------------------- 1. Piel

/** Bloque EDT del atlas abdominal (fila x rápida), en mm. */
export function depthWords(atlas: Uint16Array): Uint16Array {
  const { dimensions: n, offset: o } = B.depth,
    [W, H] = B.abdominal.textureDimensions,
    out = new Uint16Array(n[0] * n[1] * n[2]);
  for (let k = 0, at = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) out[at++] = atlas[2 * (((k + o[2]) * H + j + o[1]) * W + i + o[0])];
  return out;
}

/** EDT alisada (mm, negativa dentro): 2G − G² conserva la curvatura del tronco; se apaga hacia la piel, en el borde de la rejilla y bajo la pared. */
export function idealDepth(depth: Float64Array, n: Grid): Float64Array {
  const sigma = SKIN_SIGMA_MM / B.depth.pitchMm,
    once = gaussian(depth, n, sigma),
    twice = gaussian(once, n, sigma);
  return depth.map((d, at) => {
    const i = at % n[0],
      j = Math.floor(at / n[0]) % n[1],
      k = Math.floor(at / (n[0] * n[1])),
      edge = Math.min(i, n[0] - 1 - i, j, n[1] - 1 - j, k, n[2] - 1 - k);
    const w = smoothstep(0, 6, edge) * smoothstep(UNDER_SKIN_MM, 2 * UNDER_SKIN_MM, -d) * (1 - smoothstep(60, 75, -d)),
      next = d + w * (2 * once[at] - twice[at] - d);
    return w ? Math.round(next / SKIN_STEP_MM) * SKIN_STEP_MM : d;
  });
}

// ---------------------------------------------------------------- 2. Carta

const wordAt = (row: number, col: number, page: number, k: number) => {
  const band = row < 90 ? 0 : 1;
  return (band * 8 + (col >> 6)) * TILE_WORDS + ((page * 91 + row - 90 * band) * 65 + (col & 63)) * 2 + k;
};
export const chartOf = (tiles: Uint16Array, page: number, k: number) =>
  Float64Array.from({ length: NODES }, (_, i) => HALF[tiles[wordAt(Math.floor(i / COLS), i % COLS, page, k)]]);

/** Punto de la piel de cada nodo (la semilla polar de `skinSeed`), en mm. */
export function chartSeeds(skin: Uint16Array): Float64Array {
  const { originZMm, pitchZMm } = S0028_WALL_PACKAGE.skin,
    out = new Float64Array(3 * NODES);
  for (let row = 0; row < ROWS; row++) {
    const z = Z0 + ROW_MM * row,
      at = (z - originZMm) / pitchZMm,
      lo = Math.floor(at);
    for (let col = 0; col < COLS; col++) {
      const i = 3 * (row * COLS + col);
      for (let k = 0; k < 2; k++) {
        const a = HALF[skin[2 * (lo * 1024 + 2 * col) + k]],
          b = HALF[skin[2 * ((lo + 1) * 1024 + 2 * col) + k]];
        out[i + k] = a + (at - lo) * (b - a);
      }
      out[i + 2] = z;
    }
  }
  return out;
}

/** Longitud (mm) de cada nodo al siguiente de su fila, sin el escalón de 0,5–1 mm de la malla de piel: la métrica de las láminas. */
function columnSteps(seeds: Float64Array): Float64Array {
  return Float64Array.from({ length: NODES }, (_, i) => {
    const row = Math.floor(i / COLS),
      col = i % COLS;
    let sum = 0,
      n = 0;
    for (let r = Math.max(0, row - 6); r <= Math.min(ROWS - 1, row + 6); r++, n++) {
      const a = 3 * (r * COLS + ((col - 5 + COLS) % COLS)),
        b = 3 * (r * COLS + ((col + 6) % COLS));
      sum += Math.hypot(seeds[b] - seeds[a], seeds[b + 1] - seeds[a + 1]) / 11;
    }
    return sum / n;
  });
}

/** La lámina se describe con una B-spline cúbica que tiene un coeficiente cada `KNOT` nodos (6 mm entre filas). */
const KNOT = 4,
  KNOT_ROWS = (ROWS - 1) / KNOT + 3,
  KNOT_COLS = COLS / KNOT,
  KNOTS = KNOT_ROWS * KNOT_COLS;
const BASIS = Array.from({ length: KNOT + 1 }, (_, i) => {
  const t = i / KNOT;
  return [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
});
/** Los 16 coeficientes que pesan en un nodo, con su peso. */
function knotsOf(node: number): [knot: number, weight: number][] {
  const row = Math.floor(node / COLS),
    col = node % COLS,
    r = Math.min(KNOT_ROWS - 4, Math.floor(row / KNOT)),
    c = Math.floor(col / KNOT);
  return Array.from({ length: 16 }, (_, n) => [
    (r + (n >> 2)) * KNOT_COLS + ((c + (n & 3) - 1 + KNOT_COLS) % KNOT_COLS),
    BASIS[row - KNOT * r][n >> 2] * BASIS[col % KNOT][n & 3],
  ]);
}

/**
 * Lámina elástica por los puntos medidos: minimiza Σ w (u − valor)² + `SHEET_MM`⁴ Σ (Δu)² sobre la piel, y donde w = 0 tiende despacio a
 * la mediana. Gradiente conjugado sobre los coeficientes: la misma entrada da los mismos bytes.
 */
export function sheet(values: Float64Array, weights: Float64Array, steps: Float64Array): Float64Array {
  const rest = Array.from(values)
      .filter((_, i) => weights[i])
      .sort((a, b) => a - b),
    middle = rest[rest.length >> 1],
    relax = (SHEET_MM / RELAX_MM) ** 4,
    pull = weights.map((w, i) => ROW_MM * steps[i] * (w || relax));
  // Paso de la malla de coeficientes: fijo entre filas, y entre columnas el de la piel a esa altura.
  const V = ROW_MM * KNOT,
    H = Float64Array.from({ length: KNOTS }, (_, k) => {
      const at = Math.min(ROWS - 1, Math.max(0, KNOT * (Math.floor(k / KNOT_COLS) - 1))) * COLS + KNOT * (k % KNOT_COLS);
      return steps.subarray(at, at + KNOT).reduce((sum, h) => sum + h, 0);
    }),
    left = (k: number) => (k % KNOT_COLS ? k - 1 : k + KNOT_COLS - 1),
    right = (k: number) => ((k + 1) % KNOT_COLS ? k + 1 : k + 1 - KNOT_COLS),
    area = H.map((h, k) => (V * (h + H[left(k)])) / 2),
    stiff = area.map((a) => SHEET_MM ** 4 / a);
  /** Integral del laplaciano de `x` en la celda de cada coeficiente, y su traspuesta. */
  const laplacian = (x: Float64Array, transpose: boolean): Float64Array => {
    const out = new Float64Array(KNOTS);
    for (let k = 0; k < KNOTS; k++)
      for (const [n, w] of [
        [right(k), V / H[k]],
        [left(k), V / H[left(k)]],
        [k + KNOT_COLS, area[k] / V / V],
        [k - KNOT_COLS, area[k] / V / V],
      ]) {
        if (n < 0 || n >= KNOTS) continue;
        if (transpose) {
          out[n] += w * x[k];
          out[k] -= w * x[k];
        } else out[k] += w * (x[n] - x[k]);
      }
    return out;
  };
  // Las ecuaciones de los puntos medidos: cada coeficiente se cruza con los que están a menos de cuatro (7 × 7).
  const data = new Float64Array(49 * KNOTS),
    r = new Float64Array(KNOTS),
    x = new Float64Array(KNOTS);
  for (let node = 0; node < NODES; node++) {
    const knots = knotsOf(node),
      value = weights[node] ? pull[node] * (values[node] - middle) : 0;
    knots.forEach(([k, w], n) => {
      r[k] += w * value;
      knots.forEach(([, v], m) => (data[49 * k + 7 * ((m >> 2) - (n >> 2)) + (m & 3) - (n & 3) + 24] += pull[node] * w * v));
    });
  }
  const system = (u: Float64Array) => {
    const bent = laplacian(
      laplacian(u, false).map((v, k) => v * stiff[k]),
      true,
    );
    for (let k = 0; k < KNOTS; k++)
      for (let n = 0; n < 49; n++) {
        const row = Math.floor(k / KNOT_COLS) + Math.floor(n / 7) - 3;
        if (row < 0 || row >= KNOT_ROWS) continue;
        bent[k] += data[49 * k + n] * u[row * KNOT_COLS + (((k % KNOT_COLS) + (n % 7) - 3 + KNOT_COLS) % KNOT_COLS)];
      }
    return bent;
  };
  const scale = area.map((a, k) => 1 / (1.3 * stiff[k] * (V / H[k] + V / H[left(k)] + (2 * a) / V / V) ** 2 + 0.2 * a)),
    dot = (a: Float64Array, b: Float64Array) => a.reduce((sum, v, k) => sum + v * b[k], 0);
  let z = r.map((v, k) => v * scale[k]),
    p = z,
    rz = dot(r, z);
  for (let i = 0, enough = 1e-13 * rz; i < 5000 && rz > enough; i++) {
    const q = system(p),
      step = rz / dot(p, q);
    for (let k = 0; k < KNOTS; k++) {
      x[k] += step * p[k];
      r[k] -= step * q[k];
    }
    z = r.map((v, k) => v * scale[k]);
    const next = dot(r, z),
      keep = next / rz;
    p = p.map((v, k) => z[k] + keep * v);
    rz = next;
  }
  return values.map((_, node) => knotsOf(node).reduce((sum, [k, w]) => sum + w * x[k], middle));
}

/** Normal de la piel hacia dentro en un nodo, por diferencias a 6 nodos. */
function inward(i: number, seeds: Float64Array): Vec3 {
  const row = Math.floor(i / COLS),
    col = i % COLS,
    at = (r: number, c: number) => 3 * (Math.min(ROWS - 1, Math.max(0, r)) * COLS + ((c + COLS) % COLS)),
    [l, r, d, u] = [at(row, col - 6), at(row, col + 6), at(row - 6, col), at(row + 6, col)],
    a = [0, 1, 2].map((k) => seeds[r + k] - seeds[l + k]),
    b = [0, 1, 2].map((k) => seeds[u + k] - seeds[d + k]),
    n = [a[2] * b[1] - a[1] * b[2], a[0] * b[2] - a[2] * b[0], a[1] * b[0] - a[0] * b[1]],
    size = Math.hypot(...n);
  return n.map((v) => v / size) as Vec3;
}

/** De dónde toma apoyo la pared que la carta no midió: los órganos y la grasa de partida, y las costillas vigentes. */
export interface Support {
  abdominal: Uint16Array;
  thoracic: Uint16Array;
  capacity: ArrayBuffer;
}
interface Guide {
  /** Cara interna que pide la costilla y la más honda que dejan los órganos (mm; Infinity, ninguna). */
  rib: number;
  limit: number;
  /** Tramos sin grasa entre dos grasas [de, a] (mm): el músculo entre el panículo y la grasa interior, en el propio TAC. */
  gaps: [number, number][];
}
/** El tórax sin las vértebras: comparten campo con las costillas y las alisa un paso posterior, de cuyo resultado la pared no depende. */
function withoutVertebrae(thoracic: Uint16Array): Uint16Array {
  const { dimensions: n, offset: o } = B.fields.find((f) => f.name === 'thoracicBone')!,
    [W, H] = B.thoracic.textureDimensions,
    out = thoracic.slice();
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++) {
        const at = 2 * (((k + o[2]) * H + j + o[1]) * W + i + o[0]);
        if (HALF[out[at + 1]] > 24) out[at] = toHalf(FAR_MM);
      }
  return out;
}
/** Lo que hay bajo la piel de cada segundo nodo, a lo largo de su normal. En lo medido, solo la costilla. */
function guides(measured: (i: number) => boolean, seeds: Float64Array, from: Support): Map<number, Guide> {
  const wide = B.wideFat,
    [, ny, nz] = wide.dimensions,
    bits = new Uint16Array(from.capacity, PAYLOAD_AT + wide.offsetBytes, wide.byteCount);
  const fatAt = (p: Vec3): boolean => {
    const v = p.map((x, k) => Math.floor((x - wide.originMm[k]) / 3));
    if (v.some((n, k) => n < 0 || n >= wide.dimensions[k])) return false;
    const bit = (v[0] * ny + v[1]) * nz + v[2];
    return ((HALF[bits[bit >> 3]] >> (bit & 7)) & 1) === 1;
  };
  const out = new Map<number, Guide>();
  for (let i = 0; i < NODES; i++) {
    if (Math.floor(i / COLS) % 2 || i % 2) continue;
    const along = inward(i, seeds),
      at = (d: number) => along.map((v, k) => seeds[3 * i + k] + d * v) as Vec3;
    const entry = (name: string, end: number): number => {
      const field = B.fields.find((f) => f.name === name)!;
      for (let d = 5; d < end; d++) if (sourceDistance(from[field.asset], at(d), field, B[field.asset].textureDimensions) < 0) return d;
      return Infinity;
    };
    if (measured(i)) {
      out.set(i, { rib: entry('thoracicBone', 45) + RIB_TO_FACE_MM, limit: Infinity, gaps: [] });
      continue;
    }
    const gaps: [number, number][] = [],
      fat = Array.from({ length: 74 }, (_, d) => fatAt(at(d)));
    for (let d = 8, start = NaN; d < 70; d++)
      if (!fat[d]) {
        if (fat[d - 1]) start = d;
      } else if (!fat[d - 1] && d - start >= 5 && d - start < 25 && fat.slice(d, d + 4).every(Boolean)) gaps.push([start, d]);
    out.set(i, {
      rib: Math.min(entry('thoracicBone', 45), entry('cartilage', 45)) + RIB_TO_FACE_MM,
      limit: Math.min(...Object.entries(ORGAN_GAPS_MM).map(([name, gap]) => entry(name, 70) - gap)),
      gaps,
    });
  }
  return out;
}

/**
 * Correcciones de la carta bajo la cava (mm de grasa y de músculo en una campana de `TRIM_SIGMA_MM` centrada en ese punto de la piel).
 * Sin las jorobas del TAC la sonda empujaba el hígado hasta 1 mm más en unas líneas y menos en otras, y la cava, que cede con él, medía
 * hasta 1,2 mm distinto en la misma ventana. Ajustadas a mano para que su cuerda más larga mida lo de partida (≤ 0,2 mm), sana y
 * congestiva, con la sonda apoyada y apretando 4 mm; en la renal, que la corta de canto, no se llega (cifras en APPROXIMATIONS). [ESTIMADO]
 */
const TRIM_SIGMA_MM = 18;
const TRIMS: readonly { at: Vec3; fat: number; muscle: number }[] = [
  { at: [-5, 118, -57], fat: 0.1, muscle: -0.6 },
  { at: [-5, 114, -37], fat: 1.2, muscle: -1.8 },
  { at: [-14, 108, -12], fat: -0.05, muscle: -0.8 },
  { at: [-4, 121, -82], fat: -0.3, muscle: -0.25 },
  { at: [-11, 120, -102], fat: 1.1, muscle: 0 },
];

/** Lo más honda que queda una frontera medida sin escalones: ningún nodo pasa de otro más holgura y talud por lo que distan. */
function ramp(values: Float64Array, seeds: Float64Array): Float64Array {
  const cap = values.map((v) => (Number.isNaN(v) ? Infinity : v + THICKEN_SLACK_MM));
  const lower = (i: number, dr: number, dc: number) => {
    const r = Math.floor(i / COLS) + dr,
      j = r * COLS + (((i % COLS) + dc + COLS) % COLS);
    if (r < 0 || r >= ROWS) return;
    const [x, y, z] = [0, 1, 2].map((k) => seeds[3 * i + k] - seeds[3 * j + k]);
    cap[i] = Math.min(cap[i], cap[j] + THICKEN_SLOPE * Math.hypot(x, y, z));
  };
  // Distancias por barridos alternos de la carta, que se cierra sobre sí misma: bastan dos vueltas.
  for (const step of [-1, 1, -1, 1])
    for (let k = 0; k < NODES; k++) {
      const i = step < 0 ? k : NODES - 1 - k;
      for (const [dr, dc] of [
        [0, step],
        [step, -1],
        [step, 0],
        [step, 1],
      ])
        lower(i, dr, dc);
    }
  return cap;
}

/** Carta idealizada en sus teselas. Los nodos medidos conservan su procedencia; los demás, salvo la espalda, pasan a estimados. */
export function idealChart(tiles: Uint16Array, seeds: Float64Array, from: Support, trims = TRIMS): Uint16Array {
  const margin = (i: number) => seeds[3 * i + 2] > MARGIN_Z_MM,
    eased = (values: Float64Array, cap: Float64Array) => values.map((v, i) => (margin(i) ? Math.min(v, cap[i]) : v));
  const [fascia, wall] = [chartOf(tiles, 0, 0), chartOf(tiles, 1, 0)],
    room = ramp(wall, seeds),
    outer = eased(fascia, ramp(fascia, seeds)),
    facing = eased(wall, room),
    face = facing.map((v) => Math.min(v, DEEPEST_MM)),
    measured = (i: number) => !Number.isNaN(outer[i]),
    steps = columnSteps(seeds),
    known = Float64Array.from({ length: NODES }, (_, i) => (measured(i) ? 1 : 0)),
    band = facing.map((v, i) => v - outer[i]),
    bandWeights = known.slice(),
    guide = guides(measured, seeds, from);
  // La cara interna se ajusta dos veces: con las costillas, y después con el músculo que el TAC deja ver entre dos grasas, siempre por
  // fuera de los órganos.
  for (const [i, { rib }] of guide) {
    if (rib === Infinity) continue;
    // La pared medida va con sus costillas: rebajar el escalón no las deja sueltas por dentro.
    const held = Math.max(rib - RIB_TO_FACE_MM + RIB_INSIDE_MM, Math.min(rib, room[i]));
    if (!measured(i)) [face[i], known[i]] = [rib, GUIDE_WEIGHT];
    else if (margin(i) && face[i] < held) [face[i], known[i]] = [held, RIB_HOLD_WEIGHT];
  }
  const first = sheet(face, known, steps);
  for (const [i, { limit, gaps }] of guide) {
    const gap = gaps.sort((a, b) => Math.abs(a[1] - first[i]) - Math.abs(b[1] - first[i]))[0];
    if (gap && Math.abs(gap[1] - first[i]) < GUIDE_REACH_MM) {
      [face[i], known[i]] = [gap[1] - 1, GUIDE_WEIGHT];
      [band[i], bandWeights[i]] = [gap[1] - gap[0], GUIDE_WEIGHT];
    }
    if (limit < (known[i] ? face[i] : first[i])) [face[i], known[i]] = [limit, LIMIT_WEIGHT];
  }
  const inner = sheet(face, known, steps);
  let muscle: Float64Array = band;
  for (const weight of RIB_COVER_WEIGHTS) {
    for (const [i, { rib }] of guide) {
      const toRib = inner[i] - (rib - RIB_TO_FACE_MM);
      // Una costilla que asoma por detrás de la cara interna no manda sobre la fascia.
      if (measured(i) && toRib > 0 && muscle[i] < toRib + (muscle === band ? RIB_COVER_MM : RIB_CLEAR_MM))
        [band[i], bandWeights[i]] = [toRib + RIB_COVER_MM, weight];
    }
    muscle = sheet(band, bandWeights, steps);
  }
  const out = tiles.slice();
  for (let tile = 0; tile < 16; tile++)
    for (let y = 0; y < 91; y++)
      for (let x = 0; x < 65; x++) {
        const col = ((tile & 7) * 64 + x) % COLS,
          i = ((tile >> 3) * 90 + y) * COLS + col,
          at = tile * TILE_WORDS + (y * 65 + x) * 2;
        if (!measured(i) && col > BACK_COLUMNS[0] && col < BACK_COLUMNS[1]) continue;
        let fat = 0,
          thick = Math.max(MUSCLE_MIN_MM, muscle[i]);
        const front = inner[i] - thick;
        for (const trim of trims) {
          const away = Math.hypot(...trim.at.map((v, k) => v - seeds[3 * i + k])) / TRIM_SIGMA_MM,
            w = away < 4 ? Math.exp(-0.5 * away * away) : 0;
          fat += w * trim.fat;
          thick += w * trim.muscle;
        }
        out[at] = toHalf(front + fat);
        // La transversalis y la interfaz peritoneal son la misma línea en esta persona.
        out[at + 1] = out[at + PAGE_WORDS] = toHalf(front + fat + thick);
        if (!measured(i)) out[at + PAGE_WORDS + 1] = toHalf(ESTIMATED_CODE);
      }
  return out;
}

// ---------------------------------------------------------------- 3. Bloque derivado y grasa del TAC

/** Desplazamientos (filas, columnas) que cubren `E_RADIUS_MM`, del más corto al más largo: los del mapa E de `s0028-wall-derived.py`. */
const OFFSETS: [number, number][] = [];
for (let dr = -8; dr <= 8; dr++) for (let dc = -15; dc <= 15; dc++) if (dr || dc) OFFSETS.push([dr, dc]);
OFFSETS.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]) || Math.abs(a[1]) - Math.abs(b[1]) || a[0] - b[0] || a[1] - b[1]);
/** Nodo de `has` más cercano a `i` hasta `E_RADIUS_MM`, o null. */
function nearestNode(i: number, has: (j: number) => boolean, seeds: Float64Array): { node: number; dr: number; dc: number } | null {
  let best = E_RADIUS_MM,
    out: { node: number; dr: number; dc: number } | null = null;
  for (const [dr, dc] of OFFSETS) {
    const r = Math.floor(i / COLS) + dr,
      j = r * COLS + (((i % COLS) + dc + COLS) % COLS);
    if (r < 0 || r >= ROWS || !has(j)) continue;
    const d = Math.hypot(seeds[3 * j] - seeds[3 * i], seeds[3 * j + 1] - seeds[3 * i + 1], seeds[3 * j + 2] - seeds[3 * i + 2]);
    if (d < best || (d === best && !out)) [best, out] = [d, { node: j, dr, dc }];
  }
  return out;
}

const known = (code: number) => [8, 32, 128].every((f) => Math.floor(code / f) % 4 !== 0);
/** Mapa E de `s0028-wall-derived.py`, con su mismo radio. Las rampas respiratorias se quedan como en la fuente: respirar no cambia. */
export function nearestFaces(tiles: Uint16Array, seeds: Float64Array): { words: Uint16Array; nodesWithE: number } {
  const NAN = 0x7e00,
    code = chartOf(tiles, 1, 1),
    e = new Uint16Array(2 * NODES).fill(NAN);
  let nodesWithE = 0;
  for (let i = 0; i < NODES; i++) {
    const own = known(code[i]),
      near = own ? { node: i, dr: 0, dc: 0 } : nearestNode(i, (j) => known(code[j]), seeds);
    if (!near) continue;
    if (!own) nodesWithE++;
    const stored = (near.dr + 8) * 32 + near.dc + 16;
    e[2 * i] = tiles[wordAt(Math.floor(near.node / COLS), near.node % COLS, 1, 0)];
    e[2 * i + 1] = stored ? toHalf(stored) : 0;
  }
  return { words: e, nodesWithE };
}

type WallAt = (p: Vec3) => { kind: string; depthMm: number; interfaceMm?: number } | undefined;
/** Quita de la grasa P3 (un bit por vóxel de 1,5 mm) los vóxeles de dentro de la pared. Devuelve cuántos. */
export function clipFat(capacity: ArrayBuffer, wallAt: WallAt): number {
  const words = new Uint16Array(capacity, PAYLOAD_AT + B.solids.offsetBytes, B.solids.byteCount);
  let removed = 0;
  for (const { originMm: o, dimensions: n, byteOffset } of B.solids.boxes)
    for (let bit = 0; bit < n[0] * n[1] * n[2]; bit++) {
      const at = byteOffset + (bit >> 3),
        value = HALF[words[at]];
      if (!((value >> (bit & 7)) & 1)) continue;
      const q = wallAt([
        o[0] + 1.5 * Math.floor(bit / (n[1] * n[2])),
        o[1] + 1.5 * (Math.floor(bit / n[2]) % n[1]),
        o[2] + 1.5 * (bit % n[2]),
      ]);
      if (q?.kind !== 'known' || q.depthMm >= q.interfaceMm!) continue;
      const left = value - (1 << (bit & 7));
      words[at] = left ? toHalf(left) : 0;
      removed++;
    }
  return removed;
}

// ---------------------------------------------------------------- 4. Escritura

const deepen = (atlas: Uint16Array, depth: Float64Array): void => {
  const { dimensions: n, offset: o } = B.depth,
    [W, H] = B.abdominal.textureDimensions;
  for (let k = 0, at = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++, at++) atlas[2 * (((k + o[2]) * H + j + o[1]) * W + i + o[0])] = depth[at] ? toHalf(depth[at]) : 0;
};
/** Piel, carta y bloque derivado: lee los tres recursos de partida y escribe la piel en `abdominal` y lo demás en `capacity`. */
export function idealizeWall(
  source: Uint16Array,
  thoracic: Uint16Array,
  skin: ArrayBuffer,
  abdominal: Uint16Array,
  capacity: ArrayBuffer,
  trims = TRIMS,
): { nodesWithE: number } {
  const n = B.depth.dimensions,
    depth = Float64Array.from(depthWords(source), (w) => HALF[w]);
  deepen(abdominal, idealDepth(depth, [n[0], n[1], n[2]]));
  const tiles = new Uint16Array(capacity, PAYLOAD_AT, 16 * TILE_WORDS),
    seeds = chartSeeds(new Uint16Array(skin));
  tiles.set(idealChart(tiles, seeds, { abdominal: source, thoracic: withoutVertebrae(thoracic), capacity }, trims));
  const derived = nearestFaces(tiles, seeds);
  new Uint16Array(capacity, PAYLOAD_AT + B.wall.payloadBytes, derived.words.length).set(derived.words);
  return { nodesWithE: derived.nodesWithE };
}

/** Guarda los tres recursos y sustituye cada huella y cada tamaño en el descriptor, los datos de la pared y el manifiesto. */
function install(abdominal: Uint8Array, thoracic: Uint8Array, capacity: Uint8Array, nodesWithE: number, write: boolean): void {
  const base = 'src/anatomy/s0028',
    payload = sha(capacity.subarray(PAYLOAD_AT, PAYLOAD_AT + B.wall.payloadBytes)),
    start = PAYLOAD_AT + B.wall.payloadBytes,
    derived = sha(capacity.subarray(start, start + B.wallDerived.bytes)),
    fat = sha(capacity.subarray(PAYLOAD_AT + B.solids.offsetBytes, PAYLOAD_AT + B.solids.offsetBytes + B.solids.encodedBytes)),
    depth = bytesOf(depthWords(new Uint16Array(abdominal.buffer, abdominal.byteOffset, abdominal.byteLength / 2)));
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
      depth: { gzipBytes: number; sha256Raw: string; sha256Gzip: string };
      capacity: { compressionCredit: number };
    },
    packedDepth = gzipped(depth);
  const inManifest: [string, string][] = [
      [`"payloadSha256": "${B.wall.payloadSha256}"`, `"payloadSha256": "${payload}"`],
      [B.wallDerived.sha256, derived],
      [B.solids.sha256, fat],
      [`"nodesWithE": ${B.wallDerived.eMap.nodesWithE}`, `"nodesWithE": ${nodesWithE}`],
      [manifest.depth.sha256Raw, sha(depth)],
      [manifest.depth.sha256Gzip, sha(packedDepth)],
      [`"gzipBytes": ${manifest.depth.gzipBytes}`, `"gzipBytes": ${packedDepth.byteLength}`],
    ],
    inData: [string, string][] = [
      [B.wall.payloadSha256, payload],
      [B.wallDerived.sha256, derived],
      [`nodesWithE: ${B.wallDerived.eMap.nodesWithE}`, `nodesWithE: ${nodesWithE}`],
    ],
    inDescriptor: [string, string][] = [],
    files: [string, Uint8Array][] = [];
  for (const [name, raw, old] of [
    ['abdominal-direct', abdominal, B.abdominal],
    ['thoracic-direct', thoracic, B.thoracic],
    ['annotation-capacity', capacity, B.capacity],
  ] as const) {
    const packed = gzipped(raw),
      hashes: [string, string][] = [
        [old.sha256Gzip, sha(packed)],
        [old.sha256Raw, sha(raw)],
      ];
    console.log(`${name}: ${old.gzipBytes} → ${packed.byteLength} bytes`);
    files.push([`${base}/${name}.gzip.bin`, packed]);
    (name === 'annotation-capacity' ? inData : inDescriptor).push(
      [`gzipBytes: ${old.gzipBytes}`, `gzipBytes: ${packed.byteLength}`],
      ...hashes,
    );
    inManifest.push([`"bytes": ${old.gzipBytes}`, `"bytes": ${packed.byteLength}`], ...hashes);
    if (name === 'annotation-capacity')
      inManifest.push(
        [`"downloadBytes": ${old.gzipBytes}`, `"downloadBytes": ${packed.byteLength}`],
        [`"compressionCredit": ${manifest.capacity.compressionCredit}`, `"compressionCredit": ${raw.byteLength - packed.byteLength}`],
      );
    else inManifest.push([`"gzipBytes": ${old.gzipBytes}`, `"gzipBytes": ${packed.byteLength}`]);
  }
  if (!write) return;
  for (const [path, bytes] of files) writeFileSync(path, bytes);
  replaceIn(DESCRIPTOR, inDescriptor);
  replaceIn('src/anatomy/s0028SolidsData.ts', [[B.solids.sha256, fat]]);
  replaceIn(MANIFEST, inManifest);
  const pinned = new Uint8Array(readFileSync(MANIFEST));
  replaceIn(WALL_DATA, [...inData, [`bytes: ${B.manifest.bytes},`, `bytes: ${pinned.byteLength},`], [B.manifest.sha256, sha(pinned)]]);
}

function main([abdominalPath, capacityPath]: string[], write: boolean): void {
  const base = 'src/anatomy/s0028',
    raw = (path: string) => readAtlas(path).slice().buffer;
  const source = new Uint16Array(raw(abdominalPath)),
    capacity = raw(capacityPath),
    abdominal = new Uint16Array(raw(`${base}/abdominal-direct.gzip.bin`)),
    thoracic = new Uint16Array(raw(`${base}/thoracic-direct.gzip.bin`)),
    skin = raw(`${base}/skin-polar.gzip.bin`);
  if (sha(bytesOf(source)) !== INPUT_SHA256.abdominal || sha(new Uint8Array(capacity)) !== INPUT_SHA256.capacity)
    throw new Error('Los dos argumentos son el atlas abdominal y la reserva de c91694b3 (véase la cabecera)');
  const { nodesWithE } = idealizeWall(source, thoracic, skin, abdominal, capacity);
  // La pared nueva se consulta con el mismo lector que usa el simulador; la grasa se escribe en una copia.
  const body = validateReferenceBody(new Float32Array(Uint8Array.from(readFileSync('src/anatomy/abdominal-body.bin')).buffer)),
    wallAt = installS0028Cpu({ abdominal, thoracic, body, capacity, skin }).cpu.regional!.s0028WallAt as WallAt,
    stored = capacity.slice(0);
  console.log(`grasa del TAC dentro de la pared: ${(clipFat(stored, wallAt) * 0.003375).toFixed(2)} ml`);
  install(bytesOf(abdominal), bytesOf(thoracic), new Uint8Array(stored), nodesWithE, write);
}

if (process.argv[1]?.endsWith('s0028-wall-ideal.ts'))
  main(
    process.argv.slice(2).filter((a) => !a.startsWith('--')),
    process.argv.includes('--write'),
  );
