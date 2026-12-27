import type { MutantManifest } from '../manifest';

/** Programas de la imagen (`passes.glsl.ts`). */
export const passes: MutantManifest = {
  module: 'src/ultrasound/shaders/passes.glsl.ts',
  mutants: [
    {
      name: 'color-sin-seguir-al-tejido',
      origin: 'decisión 550',
      breaks: 'El filtro de Color vuelve a centrarse en cero: al respirar, el hígado se llena de moteado que tapa la vena.',
      from: 'frequency[i] -= shift;',
      to: 'frequency[i] -= 0.0;',
      tests: ['src/validation/colorWallFilter.test.ts'],
    },
    {
      name: 'gas-publicado-desde-su-fila',
      origin: 'decisión 573',
      breaks:
        'El gas sin espejo vuelve a publicarse desde su fila: el pulso de su cara sale cortado en el borde de la fila y la línea pleural, a grumos.',
      from: 'h0.y <= kf + (h0.y == h0.x ? 0.0 : ceil(',
      to: 'h0.y <= kf + 0.0 * (h0.y == h0.x ? 0.0 : ceil(',
      tests: ['src/validation/transmission.test.ts'],
    },
    {
      name: 'cara-del-gas-en-el-punto-reflejado',
      origin: 'decisión 573',
      breaks:
        'Tras un espejo más hondo, la cara del gas se busca en el camino reflejado: bajo el pulmón pegado al corazón vuelve la cola a rayas del intestino.',
      from: 'bowelGas(pointOnLine(dir0, gasHit), ',
      to: 'bowelGas(p - dir * (r - gasHit), ',
      tests: ['src/validation/transmission.test.ts'],
    },
  ],
};
