import type { MutantManifest } from '../manifest';

/** Campo de moteado (`speckleField.ts`): la suspensión del contenido digestivo. */
export const speckleField: MutantManifest = {
  module: 'src/ultrasound/speckleField.ts',
  mutants: [
    {
      name: 'contenido-gastrico-en-rejilla',
      origin: 'decisión 584',
      breaks:
        'El contenido digestivo vuelve a ser una rejilla de puntos del mismo brillo: sin concentración variable ni retícula desplazada.',
      from: 'const fluctuation = valueNoise([m[0] / cellMm, m[1] / cellMm, m[2] / cellMm], seed) - mean;',
      to: 'const fluctuation = 0 * (valueNoise([m[0] / cellMm, m[1] / cellMm, m[2] / cellMm], seed) - mean);',
      tests: ['src/validation/defaultStomach.test.ts'],
    },
  ],
};
