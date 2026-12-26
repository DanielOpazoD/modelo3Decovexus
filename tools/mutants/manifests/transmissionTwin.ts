import type { MutantManifest } from '../manifest';

/** Gemelo del prefijo de A2 (`transmissionTwin.ts`): el primer gas de la línea y del camino dirigido. */
export const transmissionTwin: MutantManifest = {
  module: 'src/ultrasound/transmissionTwin.ts',
  mutants: [
    {
      name: 'gas-de-la-linea-desde-su-fila',
      origin: 'decisión 573',
      breaks: 'La mirada 0 publica el gas sin espejo desde su fila: la mitad de las caras quedan en la fila anterior, sin dibujar.',
      from: 'const gasFrom = h.gasSeg === h.mirrorSeg ? h.gasSeg : h.gasSeg - mirrorLookaheadRows(g.stepMm);',
      to: 'const gasFrom = h.gasSeg;',
      tests: ['src/validation/transmission.test.ts'],
    },
    {
      name: 'gas-dirigido-sin-adelanto',
      origin: 'decisión 573',
      breaks:
        'El camino dirigido no mira el gas de la fila siguiente: las miradas dirigidas cortan el pulso de la cara en el borde de la fila.',
      from: 'if (gas && (entered || !g.air[i])) {',
      to: 'if (gas && entered && !g.air[i] && s < 0) {',
      tests: ['src/validation/transmission.test.ts'],
    },
    {
      name: 'pulmon-sin-espejo-con-su-marca',
      origin: 'decisión 573',
      breaks:
        'El camino dirigido toma el tipo de gas de la marca del segmento: no dibuja la cara lisa del pulmón y el compuesto la deja a un tercio.',
      from: 'return gas === 1 && hits.gasKind === 2 && s === hits.gasSeg ? 2 : gas;',
      to: 'return gas;',
      tests: ['src/validation/transmission.test.ts'],
    },
    {
      name: 'camino-dirigido-sin-tope-de-filas',
      origin: 'decisión 573',
      breaks:
        'El adelanto del camino dirigido lee más allá de la última fila: en el gemelo, las primeras de la línea siguiente (gel) pasan por gas.',
      from: 's <= k + ahead && s < g.rows; s++',
      to: 's <= k + ahead; s++',
      tests: ['src/validation/transmission.test.ts'],
    },
    {
      name: 'tipo-del-gas-sin-los-impactos-de-la-linea',
      origin: 'decisión 573',
      breaks:
        'El gemelo no consulta el tipo de A0 de la línea al adelantarse: la primera fila que publica el pulmón sin espejo lo da por pulmón con espejo.',
      from: 'sGas = along((s + 0.5) * step);\n        gasKind = pathGasKind(g.gas[i], a0GasHit(g, l), s);',
      to: 'sGas = along((s + 0.5) * step);\n        gasKind = g.gas[i];',
      tests: ['src/validation/transmission.test.ts'],
    },
  ],
};
