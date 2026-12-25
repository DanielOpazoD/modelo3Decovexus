import { C_RECONSTRUCTION_MM_S, angleCorrectionFactor, nyquistVelocityCms, prfFromNyquistCms } from '../core/units';
import type { TransducerProfile } from '../ultrasound/transducerProfile';
import { AcquisitionEquipment } from './acquisitionEquipment';
import { reduceEquipment, type EquipmentCommand } from './equipment';
import type { EquipmentSettings } from './simulator';

/** Límites del mando «Escala» en cm/s rotulados: con corrección angular (solo PW) cubren el mismo intervalo de PRF. */
export function dopplerScaleBounds(mode: 'color' | 'pw', angleCorrectionRad = 0): number[] {
  const k = angleCorrectionFactor(angleCorrectionRad);
  return (mode === 'color' ? [4, 60] : [5, 120]).map((v) => Math.round(v * k));
}

/** PRF con que se abre el PW en todas las ventanas: ±40 cm/s sin corrección angular. */
export const windowPwPrfHz = (f0Hz: number): number => prfFromNyquistCms(40, f0Hz);

/** A scale gesture starts at the displayed value, then snaps across physical plateaus.
 * The value is the labelled scale (PW: angle corrected, like the footer and the ruler).
 * A drag asks for the value under the pointer and the schedule rounds it: searching for the next plateau, as the keys do,
 * made the scale jump back and forth at every step. Color requests the scale it reached, so it survives closing the PW:
 * unrounded and a hair above, or the schedule would round the request down again and the slider would never leave its step.
 * Bounded by the slider range; never changes the other requested mode.
 * Only runs on operator input, not per frame or IQ sample.
 */
export function dopplerScaleCommand(
  e: EquipmentSettings,
  profile: TransducerProfile,
  mode: 'color' | 'pw',
  value: number,
  drag = false,
): EquipmentCommand {
  const cache = new AcquisitionEquipment(),
    tr = profile.geometry,
    angle = mode === 'pw' ? e.pw.angleCorrection : 0,
    [lo, hi] = dopplerScaleBounds(mode, angle);
  const scale = (settings: EquipmentSettings) =>
    nyquistVelocityCms(cache.get(settings, tr.lines, profile.colorLineSpacingRad, C_RECONSTRUCTION_MM_S)[mode].prfHz, tr.f0Doppler, angle);
  const request = (cms: number): EquipmentCommand => ({
    type: mode,
    patch: { prfHz: Math.round(prfFromNyquistCms(cms, tr.f0Doppler, angle)) },
  });
  const start = Math.round(scale(e)),
    direction = Math.sign(value - start);
  // Selecting the displayed integer still requests that value, not the hidden
  // fractional scale that happened to round to it.
  if (!direction) return request(value);
  for (let next = value; next >= lo && next <= hi; next += direction) {
    const reached = scale(reduceEquipment(e, request(next), { halfSectorRad: tr.halfSector, cMmS: C_RECONSTRUCTION_MM_S }));
    if ((reached - start) * direction > 0.5) return request(mode === 'color' && reached <= hi ? reached + 0.01 : next);
    if (drag) break;
  }
  // Sin valor alcanzable el gesto no cambia la petición: el tope del mando no queda pedido hasta que se relaje el límite.
  return { type: mode, patch: { prfHz: e[mode].prfHz } };
}
