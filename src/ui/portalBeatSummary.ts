import type { ObservedPortal } from '../doppler/spectralMeasure';
import { PF_THRESHOLDS, pulsatilityValueText } from './panel/vexusText';

/** Sample variability only: no population interval or guarantee about unrecorded beats. */
export function portalBeatSummary(
  m: Pick<ObservedPortal, 'pulsatilityFraction' | 'beats'> & Partial<Pick<ObservedPortal, 'pulsatilityByBeat' | 'pulsatilityLowerBound'>>,
  /** Al congelar en PW se muestran solo medidas. El aviso de umbral espera a la revisión. */
  mode: 'compact' | 'review' | 'warning' | 'range' = 'review',
): string {
  const values = m.pulsatilityByBeat;
  if (!values || values.length !== m.beats || m.beats < 2 || !values.every(Number.isFinite) || !Number.isFinite(m.pulsatilityFraction))
    return '';
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const limits = `${pulsatilityValueText(lo)}–${pulsatilityValueText(hi)} %`;
  const label = m.pulsatilityLowerBound ? 'cotas' : 'rango';
  if (mode === 'range') return `${m.beats} latidos · ${m.pulsatilityLowerBound ? 'cotas ' : ''}${limits}`;
  if (mode === 'compact') return ` · ${label} ${limits}`;
  const crossing = PF_THRESHOLDS.filter((t) => lo < t && hi >= t);
  const warning = crossing.length ? `Cruza ${crossing.join('/')} % · Repite` : '';
  if (mode === 'warning') return warning;
  return `${label} ${m.pulsatilityLowerBound ? 'en' : 'entre'} ${m.beats} latidos ${limits}${warning ? ' · ' + warning : ''}`;
}
