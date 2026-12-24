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
  ],
};
