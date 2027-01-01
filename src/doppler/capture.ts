export { qualityText } from './qualityMessages';
export { automaticRenalStasis } from './renalStasis';
import type { Beat } from '../physiology/rhythm';
import { CAPTURE_BEATS, type MeasurementQuality } from './measureQuality';
import { unsteady } from './qualityIssue';
import { SPECTRAL_CAPTURE_SECONDS, WALL_SETTLE_S, contiguousSpectralColumns, type SpectralColumn } from './spectral';
export { WALL_SETTLE_S } from './spectral';
import type { PwCaptureSource, PwPresentation } from './pwChain';
import {
  acquiredBeats,
  measureObservedHepatic,
  measureObservedPortal,
  measureObservedRenal,
  type ObservedHepatic,
  type ObservedPortal,
  type ObservedRenal,
  type SpectrumAnalysisCache,
} from './spectralMeasure';
import {
  dominantGateSystem,
  hepaticGateDropout,
  portalBranchShift,
  portalGateDropout,
  renalGateDirection,
  renalGateExit,
  wrongGateVessel,
  type GateVesselSample,
  type ProtocolVessel,
} from './vesselIdentity';

/** Segundos de espectro que toma una captura (los que guarda el equipo a la vista). */
const CAPTURE_SECONDS = SPECTRAL_CAPTURE_SECONDS;
/**
 * Columnas de la captura: el último tramo continuo con la PRF y resolución actuales, sin el transitorio del filtro de pared
 * tras el cambio (decisiones 94 y 125). No reúne latidos separados por huecos o reinicios del reloj.
 */
export function captureColumns(spectrum: readonly SpectralColumn[], t0: number): SpectralColumn[] {
  if (!spectrum.length) return [];
  let first = spectrum.length - 1;
  while (first > 0 && contiguousSpectralColumns(spectrum[first - 1], spectrum[first])) first--;
  const tStart = Math.max(t0, first > 0 ? spectrum[first].t + WALL_SETTLE_S : -Infinity);
  return spectrum.slice(first).filter((c) => c.t > tStart);
}

/** Rechazo tras medir: la cota inferior de la PF (`pulsatilityLowerBound`) solo acompaña a una captura aceptada. */
function rejected<M extends { quality: MeasurementQuality; pulsatilityLowerBound?: true }>(m: M, quality: MeasurementQuality): M {
  const out = { ...m, quality };
  delete out.pulsatilityLowerBound;
  return out;
}

export interface CaptureResult {
  hepatic: ObservedHepatic;
  portal: ObservedPortal;
  renal: ObservedRenal;
}

/**
 * «Medir» con el PW abierto (decisiones 94 y 534): la ÚNICA ruta de una captura, la de la aplicación y la de la cadena del
 * alumno en las pruebas. Toma los últimos CAPTURE_BEATS latidos completos de los últimos CAPTURE_SECONDS de espectro,
 * mide con las reglas del vaso de la fila y, si la sangre de la puerta era de otro vaso durante la captura, la
 * rechaza como «vaso equivocado» (antes que cualquier otro motivo: su onda no dice nada del vaso de la fila).
 */
export function captureProtocolVessel<K extends ProtocolVessel>(
  kind: K,
  source: PwCaptureSource,
  rhythm: { beatsBetween(t0: number, t1: number): Beat[] },
  tNow: number,
  display: PwPresentation,
  gateTrack: readonly GateVesselSample[],
  spectrumCache?: SpectrumAnalysisCache,
): CaptureResult[K] | null {
  if (source.kind === 'waiting') return null;
  const opts = { ...source.acquiredEquipment, ...display, spectrumCache };
  const t0 = tNow - CAPTURE_SECONDS;
  const beats = rhythm.beatsBetween(t0, tNow).slice(-CAPTURE_BEATS);
  const columns = captureColumns(source.columns, t0);
  const renalBeats = kind === 'renal' ? acquiredBeats(columns, beats) : [];
  const arterialGate = renalBeats.some((b) => dominantGateSystem(gateTrack, b.tR, b.tR + b.rr) === 'interlobarArtery');
  // La proyección del siguiente latido, aún incompleto, no puede elegir la banda de los anteriores.
  const renalEnd = renalBeats.at(-1);
  const direction = !arterialGate && renalEnd ? renalGateDirection(gateTrack, renalBeats[0].tR, renalEnd.tR + renalEnd.rr) : undefined;
  const m = (
    kind === 'hepatic'
      ? measureObservedHepatic(columns, beats, opts)
      : kind === 'portal'
        ? measureObservedPortal(columns, beats, opts)
        : measureObservedRenal(columns, renalBeats, opts, direction)
  ) as CaptureResult[K] | null;
  if (!m) return null;
  // la identidad se juzga en los latidos medidos, no en los 7 s: la puerta pudo estar antes en otro vaso. Sin ninguno (la
  // porta sin traza), en los adquiridos: otro vaso en la puerta manda antes que «no hay flujo» o «aliasing»
  const { measuredBeats, quality } = m;
  const judged = measuredBeats.length ? measuredBeats : acquiredBeats(columns, beats);
  const end = judged.at(-1);
  if (!end) return m;
  const from = judged[0].tR,
    to = end.tR + end.rr;
  const found = wrongGateVessel(kind, gateTrack, from, to);
  if (found !== null) return rejected(m, { ...quality, issue: 'wrong-vessel', wrongVessel: { kind, found } });
  if (
    !arterialGate &&
    renalEnd &&
    unsteady(quality.issue) &&
    renalGateExit(gateTrack, renalBeats[0].tR, renalEnd.tR + renalEnd.rr, opts.fftSize / opts.prfHz)
  )
    return { ...m, quality: { ...quality, renalGateExit: true } };
  if (!measuredBeats.length) return m;
  // Conserva el rechazo de las tomas centradas en arteria, incluso si coexiste otro problema espectral.
  if (arterialGate) return { ...m, quality: { ...quality, issue: quality.issue ?? 'renal-identity', renalArterialDominance: true } };

  if (kind === 'renal' || quality.issue) return m;
  // Un latido medido siempre tiene columnas.
  const windowSeconds = opts.fftSize / columns.at(-1)!.prfHz;
  const dropout =
    m.kind === 'portal'
      ? portalGateDropout(gateTrack, from, to, windowSeconds, m.pulsatilityByBeat)
      : hepaticGateDropout(gateTrack, from, to, windowSeconds);
  if (dropout) return rejected(m, { ...quality, issue: 'intermittent' });
  if (kind === 'portal' && portalBranchShift(gateTrack, from, to)) return rejected(m, { ...quality, issue: 'inconsistent' });
  return m;
}
