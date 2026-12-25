import type { ObservedHepatic, ObservedPortal, ObservedRenal } from '../doppler/spectralMeasure';
import type { MeasurementQuality } from '../doppler/measureQuality';
import { portalPulsatilityText, velocityText } from './panel/vexusText';
import { portalBeatSummary } from './portalBeatSummary';

type SummaryObservation = {
  quality: Pick<MeasurementQuality, 'issue'>;
  beats: number;
  anterogradeSign: number;
} & (
  | Pick<ObservedHepatic, 'kind' | 'sPeak' | 'dPeak' | 'aPeak'>
  | Pick<ObservedPortal, 'kind' | 'vMax' | 'vMin' | 'pulsatilityFraction' | 'pulsatilityByBeat' | 'pulsatilityLowerBound'>
  | Pick<ObservedRenal, 'kind' | 'sPeak' | 'dPeak' | 'vMin'>
);

/** Observed beat medians, with the same screen sign as the spectral marks.
 * No values are published from an acquisition rejected by its quality gate.
 */
export function observedVelocitySummary(m: SummaryObservation | null, invert = false): string {
  if (!m || m.quality.issue !== null || m.beats < 1 || Math.abs(m.anterogradeSign) !== 1) return '';
  const value = (v: number): string => velocityText(v * m.anterogradeSign * (invert ? -1 : 1), true);
  const waves =
    m.kind === 'hepatic'
      ? `S ${value(m.sPeak)} · D ${value(m.dPeak)} · A ${value(m.aPeak)}`
      : m.kind === 'portal'
        ? `Vmáx ${value(m.vMax)} · Vmín ${value(m.vMin)}`
        : `máx. sist. ${value(m.sPeak)} · diást. ${value(m.dPeak)} · mín ${value(m.vMin)}`;
  const range = m.kind === 'portal' ? portalBeatSummary(m) : '';
  const variability =
    m.kind === 'portal' && range ? ` · PF ${portalPulsatilityText(m.pulsatilityFraction, m.pulsatilityLowerBound)} · ${range}` : '';
  return `${waves} cm/s · mediana ${m.beats} lat.${variability}`;
}
