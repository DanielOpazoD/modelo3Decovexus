import type { EquipmentCommand } from './equipment';

/** [EXTRAPOLACIÓN PROPIA] Ajuste de la adquisición portal; se aplica al elegir la tarjeta, no al mover la sonda. */
export function portalPreset(f0Doppler: number, trunk = false, subcostal = false): readonly EquipmentCommand[] {
  return [
    {
      type: 'bmode',
      patch: {
        depthMm: subcostal ? 150 : trunk ? 160 : 130,
        focusMm: trunk ? 130 : 100,
        gainDb: -2,
        dynamicRangeDb: 65,
      },
    },
    {
      type: 'color',
      patch: {
        theta0: subcostal ? -0.3 : -0.2,
        theta1: subcostal ? 0.3 : 0.2,
        // Empirical framing of the selected oblique portal plane; anatomy and flow are unchanged.
        r0: subcostal ? 60 : trunk ? 110 : 47.5,
        r1: subcostal ? 130 : trunk ? 155 : 102.5,
        prfHz: (4 * f0Doppler * 350) / 1_540_000,
        // Same linear power as the historical /20 conversion at 12; now expressed in power dB (247).
        gainDb: 6,
        wallFilterHz: 60,
      },
    },
  ];
}
