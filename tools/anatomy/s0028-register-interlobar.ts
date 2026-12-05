/**
 * Registro local de la red 402 sobre las pirámides 482. Desde la raíz, ejecutar con node --import tsx.
 * Traslada cada par completo desde la entrada arterial histórica a la columna revisada en el atlas LAS (mm).
 * La red restante conserva la edición publicada. [EXTRAPOLACIÓN PROPIA: el TAC no resuelve estas luces.]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { S0028_RENAL_NETWORK } from '../../src/anatomy/s0028RenalNetworkData';
import { encodeS0028Nodes } from './s0028Base62';

const file = 'src/anatomy/s0028RenalNetworkData.ts';
let source = readFileSync(file, 'utf8');
for (const [origin, registered] of [
  [
    [-49.59, -18.52, -153.29],
    [-52.09, -21.02, -149.54],
  ],
  [
    [-42.53, -34.87, -110.05],
    [-40.03, -32.37, -113.05],
  ],
]) {
  const matches = S0028_RENAL_NETWORK.filter(
    ([, mother, artery]) => !mother && [origin, registered].some((p) => p.every((x, i) => x === artery[0][i])),
  );
  if (matches.length !== 1) throw new Error('Entrada arterial ausente o ambigua: ' + origin.join(', '));
  const [, , artery, vein] = matches[0];
  if (registered.every((x, i) => x === artery[0][i])) continue;
  for (const path of [artery, vein]) {
    const translated = path.map((node) => node.map((v, i) => (i === 3 ? v : +(v + registered[i] - origin[i]).toFixed(2))));
    const encoded = encodeS0028Nodes(path, 100);
    if (source.split(encoded).length !== 2) throw new Error('Trayecto ausente o ambiguo: ' + encoded);
    source = source.replace(encoded, encodeS0028Nodes(translated, 100));
  }
}
writeFileSync(file, source);
