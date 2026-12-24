import type { MutantManifest } from '../manifest';

const tests = ['src/validation/s0028Heart.test.ts'];

/** El corazón sano de s0028: válvulas, movimiento y tabique (decisión 545). */
export const s0028Heart: MutantManifest = {
  module: 'src/anatomy/people/s0028/heart.ts',
  mutants: [
    {
      name: 'mitral-abierta-en-sistole',
      origin: 'decisión 545',
      breaks: 'La mitral y la tricúspide se quedan abiertas todo el latido: ninguna cierra su orificio.',
      from: '    filling = Math.max(state, 0),',
      to: '    filling = 1,',
      tests,
    },
    {
      name: 'semilunares-siempre-cerradas',
      origin: 'decisión 545',
      breaks: 'La aórtica y la pulmonar no se abren en la eyección.',
      from: '    ejecting = Math.max(-state, 0);',
      to: '    ejecting = 0;',
      tests,
    },
    {
      name: 'corazon-sin-latido',
      origin: 'decisión 545',
      breaks: 'El corazón se queda en telediástole: ni se vacía ni baja la base.',
      from: '      e = mix(at.rv, at.lv, clamp(1.75 - dot(sub(m, LV_BASE), LV_SEPTAL) / 20, 0, 1));',
      to: '      e = 0;',
      tests,
    },
    {
      name: 'cava-dilatada-cruza-el-tabique',
      origin: 'decisión 545',
      breaks: 'La cava dilatada entra en la aurícula izquierda.',
      from: 'dot(sub(p, ATRIAL_SEPTUM), ATRIAL_AXIS) + ATRIAL_SEPTUM_MM;',
      to: 'dot(sub(p, ATRIAL_SEPTUM), ATRIAL_AXIS) - 12;',
      tests,
    },
  ],
};

/** Los tiempos de las válvulas. */
export const heartTiming: MutantManifest = {
  module: 'src/physiology/ventricles.ts',
  mutants: [
    {
      name: 'mitral-abierta-en-contraccion-isovolumetrica',
      origin: 'decisión 545',
      breaks: 'La mitral sigue entreabierta cuando el ventrículo ya se contrae.',
      from: '  if (tau < ejectStart) return 0.25 * (1 - cosineRamp(tau / 0.03));',
      to: '  if (tau < ejectStart) return 0.25;',
      tests,
    },
  ],
};

/** La tarjeta del corazón la enciende la inclinación; las demás ventanas no la miran. */
export const heartWindow: MutantManifest = {
  module: 'src/ui/startPointCards.ts',
  mutants: [
    {
      name: 'corazon-encendido-sin-corazon',
      origin: 'decisión 545',
      breaks: 'La tarjeta «Corazón» se enciende con la sonda de la epigástrica.',
      from: 'if (pose.tilt > HEART_WINDOW_TILT && d <= maxMm) return sp.id;',
      to: 'if (d <= maxMm) return sp.id;',
      tests: ['src/validation/startPointCards.test.ts'],
    },
  ],
};
