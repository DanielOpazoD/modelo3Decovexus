import { writeFileSync } from 'node:fs';
import { S0028_RENAL_CODES, S0028_RENAL_NEXT, S0028_RENAL_PAIR_TOKENS } from '../../src/anatomy/people/s0028/solids';
import { base62 } from './s0028Base62';

/** El diccionario sustituye pares repetidos después de la RLE, sin cambiar sus tramos. */
function compactPairs(runs: string): string {
  const original = runs;
  let dictionary = '';
  for (const token of S0028_RENAL_PAIR_TOKENS) {
    const counts = new Map<string, number>();
    for (let i = 1; i < runs.length; i++) {
      const pair = runs.slice(i - 1, i + 1);
      counts.set(pair, (counts.get(pair) ?? 0) + 1);
    }
    let best = '';
    let maximum = 2;
    for (const [pair, count] of counts) {
      if (count <= maximum) continue;
      best = pair;
      maximum = count;
    }
    if (!best) break;
    const next = runs.replaceAll(best, token);
    if (runs.length - next.length <= 2) break;
    dictionary += best;
    runs = next;
  }
  return runs.length + dictionary.length + 2 < original.length ? '~' + dictionary + '~' + runs : original;
}

export function writeS0028RenalRuns(boxes: readonly string[]): void {
  writeFileSync('src/anatomy/s0028RenalInteriorRuns.json', JSON.stringify(boxes, null, 2) + '\n');
}

/**
 * Tramos de una caja del interior renal de s0028 a partir de su código por vóxel (xyz, z rápida), en el formato que lee
 * `s0028RenalRunCodes`: la etiqueta por su orden en `S0028_RENAL_NEXT` tras la anterior, y la longitud en la misma cifra o en una o
 * tres más.
 */
export function encodeS0028RenalRuns(codes: ArrayLike<number>): string {
  let runs = '',
    previous = 6;
  for (let i = 0; i < codes.length;) {
    const label = S0028_RENAL_CODES.indexOf(codes[i]);
    if (label < 0) throw new Error('Código de interior renal inválido: ' + codes[i]);
    let n = 1;
    while (i + n < codes.length && codes[i + n] === codes[i]) n++;
    i += n;
    const rank = S0028_RENAL_NEXT.slice(5 * previous, 5 * previous + 5).indexOf(String(label));
    if (rank < 0) throw new Error(`Etiqueta de interior renal ${label} sin código tras ${previous}`);
    const short = rank === 0 ? 41 : rank === 1 ? 11 : 0;
    if (n <= short) runs += base62(n - 1 + 41 * rank, 1);
    else if (n <= short + 62) runs += base62(52 + rank, 1) + base62(n - short - 1, 1);
    else runs += base62(57 + rank, 1) + base62(n - short - 63, 3);
    previous = label;
  }
  return compactPairs(runs);
}
