import type { ObservedRenal } from './spectralMeasure';
import { renalGatePresent, type GateVesselSample } from './vesselIdentity';

export type SpectralInterval = readonly [start: number, end: number];
export type RenalStasis = { fraction: number } | { issue: 'signal' | 'scale' | 'gate' | 'intervals' | 'trace' };

/**
 * Fracción R–R marcada sin flujo venoso detectable. Usa el espectro y la presencia de vena
 * en la puerta de la toma. La duración integra las marcas, jamás el caudal del paciente.
 */
export function renalStasis(
  observation: ObservedRenal,
  beat: SpectralInterval,
  pauses: readonly SpectralInterval[],
  gate: readonly GateVesselSample[],
  windowS: number,
): RenalStasis {
  const [start, end] = beat;
  if (observation.quality.issue || !observation.measuredBeats.some(({ tR, rr }) => tR === start && tR + rr === end))
    return { issue: 'signal' };
  const r = observation.resolution;
  if (
    !r ||
    observation.pattern === 'indeterminate' ||
    !(observation.dPeak > r.floorCms + r.stepCms && windowS > 0 && windowS < end - start)
  )
    return { issue: 'scale' };
  if (!renalGatePresent(gate, start, end, windowS)) return { issue: 'gate' };

  const { trace, flowDetected } = observation;
  if (trace.length !== flowDetected.length || !(trace[0]?.t <= start + windowS && trace.at(-1)!.t >= end - windowS))
    return { issue: 'signal' };

  let previousEnd = start;
  let duration = 0;
  for (const [a, b] of pauses) {
    if (!(a >= previousEnd && b <= end && b - a >= windowS)) return { issue: 'intervals' };
    // Una marca breve junto al borde de la STFT todavía requiere evidencia dentro de la pausa.
    let absenceSince: number | undefined;
    let supported = false;
    for (const [i, { t }] of trace.entries()) {
      if (t < a) continue;
      if (t > b) break;
      if (flowDetected[i]) absenceSince = undefined;
      else {
        absenceSince ??= t;
        if (t - absenceSince >= windowS / 2) {
          supported = true;
          break;
        }
      }
    }
    if (!supported) return { issue: 'trace' };
    previousEnd = b;
    duration += b - a;
  }
  // Una discrepancia sostenida entre las marcas y la presencia espectral pide revisar el tramo.
  // Se tolera media ventana de la STFT a ambos lados de los límites que marcó el operador.
  let disagreementStart: number | undefined;
  const margin = windowS / 2;
  for (const [i, { t }] of trace.entries()) {
    if (t < start + margin || t > end - margin) continue;
    const edge = pauses.some(([a, b]) => Math.abs(t - a) <= margin || Math.abs(t - b) <= margin);
    const paused = pauses.some(([a, b]) => a <= t && t < b);
    if (edge || flowDetected[i] !== paused) disagreementStart = undefined;
    else {
      disagreementStart ??= t;
      if (t - disagreementStart >= windowS) return { issue: 'trace' };
    }
  }
  return { fraction: duration / (end - start) };
}
