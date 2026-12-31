import type { ObservedPortal } from '../doppler/spectralMeasure';
import { PF_THRESHOLDS, pulsatilityValueText } from './panel/vexusText';

/** Sample variability only: no population interval or guarantee about unrecorded beats. */
export function portalBeatSummary(
  m: Pick<ObservedPortal, 'pulsatilityFraction' | 'beats'> & Partial<Pick<ObservedPortal, 'pulsatilityByBeat' | 'pulsatilityLowerBound'>>,
  /** Al congelar en PW se muestran solo medidas. El aviso de umbral espera a la revisión. */
  compact = false,
): string {
  const values = m.pulsatilityByBeat;
  if (!values || values.length !== m.beats || m.beats < 2 || !values.every(Number.isFinite) || !Number.isFinite(m.pulsatilityFraction))
    return '';
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const limits = `${pulsatilityValueText(lo)}–${pulsatilityValueText(hi)} %`;
  const label = m.pulsatilityLowerBound ? 'cotas' : 'rango';
  if (compact) return ` · ${label} ${limits}`;
  const crossing = PF_THRESHOLDS.filter((t) => lo < t && hi >= t);
  return `${label} ${m.pulsatilityLowerBound ? 'en' : 'entre'} ${m.beats} latidos ${limits}${crossing.length ? ` · cruza ${crossing.join('/')} %: ampliar registro` : ''}`;
}
