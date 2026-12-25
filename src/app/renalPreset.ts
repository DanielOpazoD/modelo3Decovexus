import { prfFromNyquistCms } from '../core/units';
import { windowPwPrfHz } from './dopplerScale';
import type { EquipmentCommand } from './equipment';

/** Ajuste inicial modificable para buscar vasos interlobares, sin elegir la puerta por el alumno. */
export function renalPreset(f0Doppler: number): readonly EquipmentCommand[] {
  // Esta PRF cabe entre los pulsos de PW a ±40 cm/s al abrir tríplex.
  const prfHz = prfFromNyquistCms(20, f0Doppler);
  return [
    { type: 'bmode', patch: { depthMm: 140, focusMm: 90, gainDb: -2, dynamicRangeDb: 65 } },
    { type: 'color', patch: { theta0: -0.35, theta1: 0.35, r0: 60, r1: 125, prfHz, wallFilterHz: 50, gainDb: 6 } },
    {
      type: 'pw',
      patch: { scaleAuto: true, prfHz: windowPwPrfHz(f0Doppler), wallFilterHz: 20, angleCorrection: 0, invert: false },
    },
  ];
}
