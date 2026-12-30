import { windowPwPrfHz } from './dopplerScale';
import type { EquipmentCommand } from './equipment';

/**
 * [EXTRAPOLACIÓN PROPIA] Ajuste de la adquisición portal; se aplica al elegir la tarjeta, no al mover la sonda. La profundidad y
 * el foco los pone el encuadre de cada ventana (`windowPreset.ts`), y también la caja de Color de la porta intrahepática.
 */
export function portalPreset(f0Doppler: number, trunk = false, subcostal = false): readonly EquipmentCommand[] {
  return [
    { type: 'bmode', patch: { gainDb: -2, dynamicRangeDb: 65 } },
    {
      type: 'color',
      patch: {
        // Empirical framing of the selected oblique portal plane; anatomy and flow are unchanged.
        ...(subcostal ? { theta0: -0.3, theta1: 0.3, r0: 60, r1: 130 } : trunk ? { theta0: -0.2, theta1: 0.2, r0: 110, r1: 155 } : {}),
        prfHz: windowPwPrfHz(f0Doppler),
        // Same linear power as the historical /20 conversion at 12; now expressed in power dB (247).
        gainDb: 6,
        wallFilterHz: 60,
      },
    },
  ];
}
