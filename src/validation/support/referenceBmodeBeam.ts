import { bmodeBeam, CONVEX_C35_PROFILE } from '../../ultrasound/transducerProfile';

/** Condición de adquisición de los bancos calibrados antes del primer ajuste DTU (461). */
export const REFERENCE_BMODE_BEAM = {
  ...bmodeBeam(CONVEX_C35_PROFILE, { harmonic: false }),
  apertureRxMaxMm: 26,
  fNumberRxMin: 2.5,
};
