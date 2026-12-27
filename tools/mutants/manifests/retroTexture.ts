import type { MutantManifest } from '../manifest';

/** Textura lobular del seno renal (`retroTexture.ts`): su relieve y la potencia media que conserva. */
export const retroTexture: MutantManifest = {
  module: 'src/ultrasound/retroTexture.ts',
  mutants: [
    {
      name: 'seno-renal-a-manchas',
      origin: 'decisión 577',
      breaks: 'Los lóbulos del seno renal vuelven a 3,2 dB de desviación: con los grumos, el seno se ve a manchas con puntos blancos.',
      from: 'gain: 1, salt: 57.3, norm: 0.966',
      to: 'gain: 2, salt: 57.3, norm: 0.875',
      tests: ['src/validation/retroTexture.test.ts'],
    },
  ],
};
