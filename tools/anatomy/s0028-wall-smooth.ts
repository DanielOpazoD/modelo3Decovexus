import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { mix, smoothstep } from '../../src/core/vec3';
import { HALF, toHalf } from '../../src/anatomy/halfFloat';

const TILE_WORDS = 65 * 91 * 2 * 2;
/** Sigma (celdas de la carta: ~2 mm de arco × 1,5 mm de alto) del alisado de las fronteras de la pared (decisiones 373 y 377). */
const CHART_SMOOTH_CELLS = 5;
/** Diferencia (mm) entre vecinos a partir de la cual el alisado los trata como lados de un escalón real y deja de mezclarlos. */
const CHART_STEP_MM = 7;
/** Tamaño máximo (nodos) de un hueco cerrado sin rotular que se rellena por interpolación (decisión 376); el mayor mide 154. */
const CHART_HOLE_NODES = 200;
const CHART_HOLE_PASSES = 200;
/** Procedencia E, E, E (8·3 + 32·3 + 128·3), región 0: el código que la carta ya usa para sus nodos estimados. */
const CHART_FILLED_CODE = toHalf(504);
/**
 * Carta de pared idealizada, preparada una sola vez en el paquete común a CPU y GPU.
 * - Decisiones 373 y 377: las tres fronteras de cada nodo medido se alisan con una gaussiana de `CHART_SMOOTH_CELLS` celdas sobre
 *   sus vecinos medidos, sin mezclar los que difieren más de `CHART_STEP_MM` (un escalón real, como el reborde costal). La carta
 *   del TAC trae ±1 mm de ruido de vóxel y ondulaciones de unos milímetros que el borde hepático copiaba.
 * - Decisión 376: los huecos cerrados (componentes U de hasta `CHART_HOLE_NODES` nodos que no tocan el borde de la carta) se
 *   rellenan por interpolación armónica desde su borde y se rotulan E, E, E. Rellenar no mueve lo medido. El U abierto sigue U.
 * El mapa E se vuelve a generar sobre las caras y la piel del paquete resultante.
 */
export function smoothChart(tiles: Uint16Array): Uint16Array {
  const ROWS = 181,
    COLS = 512,
    R = Math.ceil(3 * CHART_SMOOTH_CELLS);
  const kernel = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-0.5 * ((i - R) / CHART_SMOOTH_CELLS) ** 2));
  // En el flanco hepático se reconstruyen las fascias en una banda que cruza la unión de la pared con la cápsula.
  const flankRows = Array.from({ length: ROWS }, (_, r) => {
    const z = -210 + 1.5 * r;
    return smoothstep(-143, -127, z) - smoothstep(-100, -84, z);
  });
  const flankCols = Array.from({ length: COLS }, (_, c) => {
    const phi = (c * 2 * Math.PI) / COLS;
    return smoothstep(3.11, 3.24, phi) - smoothstep(3.4, 3.55, phi);
  });
  // El alisado baja el apoyo del flanco posterior donde también pasa la ventana renal. Perfil enraizado en su
  // espesor regional de 52–53 mm, decreciente hacia craneal. Las tres capas se trasladan juntas.
  const contactRows = Array.from({ length: ROWS }, (_, r) => {
    const z = -210 + 1.5 * r;
    return { weight: smoothstep(-130, -118, z) - smoothstep(-103, -84, z), depth: 52.5 - 7 * smoothstep(-112, -94, z) };
  });
  const contactCols = Array.from({ length: COLS }, (_, c) => {
    const phi = (c * 2 * Math.PI) / COLS;
    return smoothstep(3.315, 3.366, phi) - smoothstep(3.47, 3.52, phi);
  });
  const flankKernel = kernel.map((_, i) => Math.exp(-0.5 * ((i - R) / 8) ** 2));
  const cell = (row: number, col: number, page: number, k: number) => {
    const band = row < 90 ? 0 : 1;
    return (band * 8 + (col >> 6)) * TILE_WORDS + ((page * 91 + row - 90 * band) * 65 + (col & 63)) * 2 + k;
  };
  // Huecos sin rotular dentro de la zona conocida (decisión 376): componentes U cerrados de hasta `CHART_HOLE_NODES` nodos.
  const unknown = (i: number) => Number.isNaN(HALF[tiles[cell(Math.floor(i / COLS), i % COLS, 0, 0)]]);
  const neighbours = (i: number) => {
    const row = Math.floor(i / COLS),
      col = i % COLS,
      out = [row * COLS + ((col + 1) % COLS), row * COLS + ((col + COLS - 1) % COLS)];
    if (row > 0) out.push(i - COLS);
    if (row < ROWS - 1) out.push(i + COLS);
    return out;
  };
  const seen = new Uint8Array(ROWS * COLS),
    holes: number[][] = [];
  for (let start = 0; start < ROWS * COLS; start++) {
    if (seen[start] || !unknown(start)) continue;
    const component = [start];
    let open = false;
    seen[start] = 1;
    for (let head = 0; head < component.length; head++) {
      const i = component[head],
        row = Math.floor(i / COLS);
      if (row === 0 || row === ROWS - 1) open = true;
      for (const j of neighbours(i))
        if (!seen[j] && unknown(j)) {
          seen[j] = 1;
          component.push(j);
        }
    }
    if (!open && component.length <= CHART_HOLE_NODES) holes.push(component);
  }
  const filled = new Uint8Array(ROWS * COLS);
  for (const hole of holes) for (const i of hole) filled[i] = 1;
  const fields = [
    [0, 0],
    [0, 1],
    [1, 0],
  ].map(([page, k]) => {
    const source = new Float32Array(ROWS * COLS),
      pass = new Float32Array(ROWS * COLS),
      out = new Float32Array(ROWS * COLS);
    for (let row = 0; row < ROWS; row++)
      for (let col = 0; col < COLS; col++) source[row * COLS + col] = HALF[tiles[cell(row, col, page, k)]];
    // Huecos cerrados: interpolación armónica desde su borde conocido (Jacobi), antes del alisado.
    for (const hole of holes) {
      let mean = 0,
        count = 0;
      for (const i of hole)
        for (const j of neighbours(i))
          if (!filled[j]) {
            mean += source[j];
            count++;
          }
      for (const i of hole) source[i] = mean / count;
      for (let step = 0; step < CHART_HOLE_PASSES; step++)
        for (const i of hole) {
          const around = neighbours(i);
          source[i] = around.reduce((sum, j) => sum + source[j], 0) / around.length;
        }
    }
    // Separable, normalizada sobre los vecinos finitos de `domain`: un nodo U no aporta ni recibe.
    const blur = (domain: Float32Array, from: Float32Array, to: Float32Array, along: 0 | 1) => {
      for (let row = 0; row < ROWS; row++)
        for (let col = 0; col < COLS; col++) {
          let sum = 0,
            weight = 0;
          const here = from[row * COLS + col];
          const flank = flankRows[row] * flankCols[col];
          for (let d = -R; d <= R; d++) {
            const r = along ? row + d : row,
              c = along ? col : (col + d + COLS) % COLS;
            if (r < 0 || r >= ROWS) continue;
            const v = from[r * COLS + c];
            if (Number.isNaN(v)) continue;
            // Bilateral: un vecino al otro lado de un escalón (el reborde costal) apenas pesa y el escalón se conserva.
            const step = Number.isNaN(here) ? 0 : (v - here) / CHART_STEP_MM,
              w = mix(kernel[d + R], flankKernel[d + R], flank) * Math.exp(-0.5 * (1 - flank) * step * step);
            sum += w * v;
            weight += w;
          }
          to[row * COLS + col] = Number.isNaN(domain[row * COLS + col]) || weight === 0 ? NaN : sum / weight;
        }
    };
    // Rellenar no mueve lo medido: un nodo medido se alisa sólo con vecinos medidos; uno rellenado, con todos.
    const measured = source.map((v, i) => (filled[i] ? NaN : v));
    blur(measured, measured, pass, 0);
    blur(measured, pass, out, 1);
    if (holes.length) {
      const all = new Float32Array(ROWS * COLS);
      blur(source, source, pass, 0);
      blur(source, pass, all, 1);
      for (const hole of holes) for (const i of hole) out[i] = all[i];
    }
    return out;
  });
  const smooth = tiles.slice();
  for (let tile = 0; tile < 16; tile++)
    for (let y = 0; y < 91; y++)
      for (let x = 0; x < 65; x++) {
        const row = (tile >> 3) * 90 + y,
          col = ((tile & 7) * 64 + x) % COLS,
          i = row * COLS + col;
        // Mismo orden que la carta medida: externa < interna ≤ interfaz.
        const a = fields[0][i],
          b = Math.max(fields[1][i], a + 0.05),
          c = Math.max(fields[2][i], b);
        const contact = contactRows[row];
        const shift = Number.isNaN(c) ? 0 : Math.max(1.55 - a, contact.depth - c) * contact.weight * contactCols[col];
        const at = tile * TILE_WORDS + (y * 65 + x) * 2;
        if (!Number.isNaN(a)) smooth[at] = toHalf(a + shift);
        if (!Number.isNaN(b)) smooth[at + 1] = toHalf(b + shift);
        if (!Number.isNaN(c)) smooth[at + 91 * 65 * 2] = toHalf(c + shift);
        // Un nodo rellenado es una estimación en sus tres fronteras: procedencia E, E, E.
        if (filled[i]) smooth[at + 91 * 65 * 2 + 1] = CHART_FILLED_CODE;
      }
  return smooth;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , folder, output] = process.argv;
  if (!folder || !output) throw new Error('Uso: node --import tsx tools/anatomy/s0028-wall-smooth.ts <paquete previo> <carta efectiva>');
  const manifest = JSON.parse(readFileSync(join(folder, 'candidate-manifest.bin'), 'utf8')) as {
    wallIdealization?: unknown;
    capacity: { sha256: string };
    wallP2Offline: { payloadSha256: string };
  };
  if (manifest.wallIdealization) throw new Error('La reducción requiere la pared fuente sin idealizar');
  const capacity = gunzipSync(readFileSync(join(folder, 'annotation-capacity.gzip.bin')));
  const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const payload = capacity.subarray(4096, 4096 + 757844);
  if (
    capacity.toString('ascii', 0, 4) !== 'S28C' ||
    sha(capacity) !== manifest.capacity.sha256 ||
    sha(payload) !== manifest.wallP2Offline.payloadSha256 ||
    payload.length !== 757844
  )
    throw new Error('Pared fuente distinta del manifiesto');
  const words = new Uint16Array(Uint8Array.from(payload).buffer);
  const smooth = smoothChart(words);
  writeFileSync(output, Buffer.from(smooth.buffer, smooth.byteOffset, smooth.byteLength));
}
