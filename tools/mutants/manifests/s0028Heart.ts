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
      from: 'dot(sub(p, ATRIAL_SEPTUM), ATRIAL_AXIS) + ATRIAL_SEPTUM_MM,',
      to: 'dot(sub(p, ATRIAL_SEPTUM), ATRIAL_AXIS) - 12,',
      tests,
    },
    {
      name: 'cava-recortada-bajo-el-tabique',
      origin: 'decisión 545',
      breaks: 'El plano del tabique corta la cava antes de llegar a la aurícula: una lengüeta suelta con un hueco negro detrás.',
      from: 'p[2] - ATRIAL_SEPTUM_FROM_Z);',
      to: 'Infinity);',
      tests,
    },
  ],
};

/** Las paredes empinadas, continuas entre las líneas del haz. */
export const obliqueFaces: MutantManifest = {
  module: 'src/ultrasound/interfaceEcho.ts',
  mutants: [
    {
      name: 'paredes-empinadas-a-rayas',
      origin: 'decisión 546',
      breaks: 'El pulso de una cara oblicua no llega a la línea vecina: la pared se ve como una cremallera.',
      from: 'export const LINE_SPREAD = 0.42;',
      to: 'export const LINE_SPREAD = 0.05;',
      tests: ['src/validation/interfaceEcho.test.ts'],
    },
    {
      name: 'facetas-con-la-pendiente-del-aspecto',
      origin: 'decisión 572',
      breaks: 'Las facetas de la cortical se inclinan 14° en vez de 5°: un platillo vertebral visto de refilón da destellos sueltos.',
      from: 'facetTiltRms(Math.min(p.slopeRms, slope)) ** 2',
      to: 'facetTiltRms(slope) ** 2',
      tests: ['src/validation/s0028TissueLook.test.ts'],
    },
    {
      name: 'cortical-de-refilon-sin-doblar',
      origin: 'decisión 572',
      breaks: 'La mitad del pulso repartido de la cortical cae dentro del hueso y se pierde: el arco vertebral se apaga en los hombros.',
      from: ' + obliqueShape(delta + IFACE_SHIFT_MM, cosI, gapMm)) *',
      to: ') *',
      tests: ['src/validation/interfaceEcho.test.ts'],
    },
    {
      name: 'pared-de-la-cava-sin-refuerzo',
      origin: 'decisión 576',
      breaks: 'La especular de la cava vuelve a ser la gaussiana de Fresnel a los dos lados: su pared fina deja de verse como una línea.',
      from: 'id === Interface.IvcLumen && delta > 0 ? 1 + (delta / IFACE_SIGMA_H_MM) ** 2 : 1',
      to: 'id === Interface.IvcLumen && delta > 0 ? 1 : 1',
      tests: ['src/validation/interfaceEcho.test.ts'],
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
