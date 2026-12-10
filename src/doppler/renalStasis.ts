import type { Beat } from '../physiology/rhythm';
import type { ObservedRenal } from './spectralMeasure';
import { renalGatePresent, type GateVesselSample } from './vesselIdentity';

export type SpectralInterval = readonly [start: number, end: number];
export type RenalStasis = { fraction: number } | { issue: 'signal' | 'scale' | 'gate' | 'intervals' | 'trace' };
export interface RenalStasisCycle {
  beat: SpectralInterval;
  pauses: readonly SpectralInterval[];
}
export type AutomaticRenalStasis =
  { fraction: number; beats: number; cycles: readonly RenalStasisCycle[] } | { issue: 'signal' | 'scale' | 'gate' | 'trace' };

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
  if (!observation.measuredBeats.some(({ tR, rr }) => tR === start && tR + rr === end)) return { issue: 'signal' };
  const issue = renalBeatIssue(observation, start, end, gate, windowS);
  if (issue) return { issue };

  const { trace, flowDetected } = observation;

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

function renalBeatIssue(o: ObservedRenal, start: number, end: number, gate: readonly GateVesselSample[], windowS: number) {
  if (o.quality.issue) return 'signal';
  const r = o.resolution;
  if (!r || o.pattern === 'indeterminate' || !(o.dPeak > r.floorCms + r.stepCms && windowS > 0 && windowS < end - start)) return 'scale';
  if (!renalGatePresent(gate, start, end, windowS)) return 'gate';
  if (o.trace.length !== o.flowDetected.length || !(o.trace[0]?.t <= start + windowS && o.trace.at(-1)!.t >= end - windowS))
    return 'signal';
  return null;
}

interface FlowRun {
  start: number;
  end: number;
  flow: boolean | null;
}

/** Límites entre columnas. Un hueco del registro es desconocido, aunque sus extremos coincidan. */
function flowRuns(o: ObservedRenal, windowS: number): FlowRun[] {
  const { trace, flowDetected } = o;
  if (!trace.length) return [];
  const runs: FlowRun[] = [];
  let start = trace[0].t;
  let flow = flowDetected[0];
  for (let i = 1; i < trace.length; i++) {
    const previous = trace[i - 1].t;
    const t = trace[i].t;
    if (t - previous > windowS / 2) {
      runs.push({ start, end: previous, flow }, { start: previous, end: t, flow: null });
      start = t;
    } else if (flowDetected[i] !== flow) {
      const boundary = (previous + t) / 2;
      runs.push({ start, end: boundary, flow });
      start = boundary;
    }
    flow = flowDetected[i];
  }
  runs.push({ start, end: trace.at(-1)!.t, flow });
  return runs;
}

function observedPauses(
  runs: readonly FlowRun[],
  [start, end]: SpectralInterval,
  windowS: number,
  continuous: boolean,
): SpectralInterval[] | null {
  if (!(runs[0]?.start <= start + windowS / 2 && runs.at(-1)!.end >= end - windowS / 2)) return null;
  let longestFlow = 0;
  const pauses: SpectralInterval[] = [];
  let uncertain = 0;
  for (const [i, run] of runs.entries()) {
    const a = i === 0 ? start : Math.max(start, run.start);
    const b = i === runs.length - 1 ? end : Math.min(end, run.end);
    if (b <= a) continue;
    if (run.flow === null) return null;
    if (run.flow) longestFlow = Math.max(longestFlow, b - a);
    // La resolución se juzga antes de recortar. Una pausa que cruza la R puede ocupar dos fracciones breves.
    else if (run.end - run.start >= windowS) pauses.push([a, b]);
    else uncertain += b - a;
  }
  // La ausencia de traza en todo el ciclo o las pérdidas breves acumuladas no son una pausa cuantificable.
  return longestFlow < windowS || uncertain > windowS || continuous !== (pauses.length === 0) ? null : pauses;
}

/** Corroboración de los extremos en fase R–R con la tolerancia temporal de la STFT. */
function pausesRepeat(source: RenalStasisCycle, target: RenalStasisCycle, windowS: number): boolean {
  const [a, b] = source.beat;
  const [start, end] = target.beat;
  const align = (t: number) => start + ((t - a) / (b - a)) * (end - start);
  return source.pauses.every(([p, q]) =>
    target.pauses.some(([u, v]) => Math.abs(u - align(p)) <= windowS && Math.abs(v - align(q)) <= windowS),
  );
}

/** RVSI de la toma congelada. Tres ciclos en ritmo sinusal, o el último latido índice en FA. */
export function automaticRenalStasis(
  observation: ObservedRenal,
  gate: readonly GateVesselSample[],
  windowS: number,
  rhythmBeats: readonly Beat[],
  atrialFibrillation: boolean,
): AutomaticRenalStasis {
  if (observation.quality.issue) return { issue: observation.quality.renalGateExit ? 'gate' : 'signal' };
  const count = atrialFibrillation ? 1 : 3;
  const cycles = observation.measuredBeats
    .filter((beat) => {
      if (!atrialFibrillation) return true;
      const prev = rhythmBeats.findIndex(({ index }) => index === beat.index - 1);
      if (prev < 1 || rhythmBeats[prev - 1].index !== beat.index - 2) return false;
      const a = rhythmBeats[prev].rr;
      const b = rhythmBeats[prev - 1].rr;
      return Math.max(a, b) <= 1.1 * Math.min(a, b);
    })
    .slice(-count);
  if (cycles.length !== count) return { issue: 'signal' };
  const runs = flowRuns(observation, windowS);
  let total = 0;
  const evidence: RenalStasisCycle[] = [];
  for (const { tR, rr } of cycles) {
    const beat = [tR, tR + rr] as const;
    const issue = renalBeatIssue(observation, ...beat, gate, windowS);
    if (issue) return { issue };
    const pauses = observedPauses(runs, beat, windowS, observation.pattern === 'continuous');
    if (!pauses) return { issue: 'trace' };
    total += pauses.reduce((duration, [a, b]) => duration + (b - a), 0) / rr;
    evidence.push({ beat, pauses });
  }
  // En FA solo se cuantifica el latido índice. Otro latido con vena presente debe respaldar una pausa.
  if (atrialFibrillation && total > 0) {
    const index = evidence[0];
    const corroborated = observation.measuredBeats.some(({ tR, rr }) => {
      const beat = [tR, tR + rr] as const;
      if (tR === index.beat[0] || !renalGatePresent(gate, ...beat, windowS)) return false;
      const pauses = observedPauses(runs, beat, windowS, false);
      return !!pauses?.length && pausesRepeat(index, { beat, pauses }, windowS);
    });
    if (!corroborated) return { issue: 'trace' };
  }
  if (count > 1 && evidence.some((a) => evidence.some((b) => a !== b && !pausesRepeat(a, b, windowS)))) return { issue: 'trace' };
  return { fraction: total / count, beats: count, cycles: evidence };
}
