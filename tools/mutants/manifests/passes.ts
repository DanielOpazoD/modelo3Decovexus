import type { MutantManifest } from '../manifest';

/** Programas de la imagen (`passes.glsl.ts`). */
export const passes: MutantManifest = {
  module: 'src/ultrasound/shaders/passes.glsl.ts',
  mutants: [
    {
      name: 'espejo-de-destino-en-la-psf',
      origin: 'portal de s0028, ola 5',
      breaks: 'Al tomar el cruce del destino para todo el haz, el reflejo vuelve a cortar la cava a lo largo de una línea.',
      from: 'clamp(int(gl_FragCoord.x) + k, 0, int(uLinesF) - 1), mirrorRow',
      to: 'int(gl_FragCoord.x), mirrorRow',
      tests: ['src/validation/transmission.test.ts'],
    },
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
    {
      name: 'replicas-sin-el-brillo-de-su-cara',
      origin: 'decisión 575',
      breaks: 'Las líneas A vuelven a valer lo mismo bajo cualquier cara: bajo la pleura quedan 50 dB por debajo de ella y no se ven.',
      from: 'tissue += vec2(a * (0.9 + ${glslFloat(GAS_FACE.replicaGain)} * g.y), 0.0);',
      to: 'tissue += vec2(a * 0.9, 0.0);',
      tests: ['src/validation/gasFace.test.ts'],
    },
    {
      name: 'replicas-a-la-profundidad-de-la-fila',
      origin: 'decisión 575',
      breaks: 'Las líneas A se dibujan a múltiplos del centro de la fila gruesa del gas: salen a escalones de una línea a la siguiente.',
      from: 'float z = (r - float(k) * (gasHit - g.x)) / widthMm;',
      to: 'float z = (r - float(k) * gasHit) / widthMm;',
      tests: ['src/validation/gasFace.test.ts'],
    },
    {
      name: 'cola-del-gas-sin-apagarse',
      origin: 'decisión 575',
      breaks:
        'La cola sucia del gas vuelve a caer más despacio de lo que la TGC la amplifica: bajo el pulmón queda un gris plano hasta el fondo.',
      from: 'bowelGasTail(g.z, r - gasHit, gasHit) * Tg * exp(-(r - gasHit) / ${glslFloat(GAS_FACE.tailEfoldMm)});',
      to: 'bowelGasTail(g.z, r - gasHit, gasHit) * Tg * exp(-(r - gasHit) / 40.0);',
      tests: ['src/validation/gasFace.test.ts'],
    },
  ],
};
