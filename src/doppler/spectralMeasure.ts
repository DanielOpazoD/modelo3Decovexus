import { median, robustExtremeInWindow, type TimeWindow } from '../core/series';
export { qualityText } from './qualityMessages';
export { CAPTURE_BEATS } from './spectral';
import { PW_WALL_FILTER_MIN_HZ } from '../core/highPass';
import { velocityFromShiftMmS } from '../core/units';
import type { Beat } from '../physiology/rhythm';
import { RENAL_GAP_MIN_S, S_REVERSAL_FLOOR_CMS, beatWindows, systolicPeak } from '../vexus/measurements';
import {
  PF_SEVERE,
  RENAL_INTERRUPTION_FRACTION,
  hepaticPatternFromPeaks,
  portalPulsatilityFraction,
  renalPatternFromPeaks,
  renalSResolved,
  type HepaticPattern,
  type RenalPattern,
  type RenalSResolution,
} from '../vexus/classification';
import { assessQuality, flowBandMinHz, type MeasurementQuality } from './measureQuality';
import { receiverNoiseDb } from './sampleVolume';
import type { AutomaticRenalStasis } from './renalStasis';
import {
  captureNoiseFloorsDb,
  contiguousSpectralColumns,
  columnEnvelope,
  columnPercentileEnvelope,
  firstFlowBin,
  halfPlaneEnvelopeHz,
  MIRROR_MARGIN_DB,
  type NoiseQuartiles,
  type SpectralColumn,
} from './spectral';

/**
 * Mediciones sobre la señal ADQUIRIDA (espectro observado), separadas de la
 * verdad fisiológica. La velocidad rotulada depende de la corrección angular
 * que puso el alumno (no de la física); las ventanas S/D se anclan al ECG
 * (mismo reloj). La dirección «anterógrada» se infiere como hace un
 * clínico: en la suprahepática, la onda D siempre drena hacia la aurícula;
 * en la porta se usa el sentido de mayor energía, que NO demuestra hepatopetalia.
 * Identificar el vaso y la dirección anatómica sigue siendo responsabilidad del operador.
 */
export interface ObservedTracePoint {
  t: number;
  /** Velocidad rotulada con signo de pantalla (cm/s, + = hacia la sonda). */
  vScreen: number;
  powerDb: number;
}

/**
 * Marca de una captura sobre el espectro (decisión 94): dónde leyó la medición cada valor de cada latido, para que el
 * alumno vea qué se midió. `vScreen` con signo de pantalla, como la traza.
 */
export interface CaptureMark {
  t: number;
  vScreen: number;
  label: 'S' | 'D' | 'A' | 'Vmáx' | 'Vmín' | 'mín';
}

/** Instante del punto de la traza en la ventana cuyo valor orientado está más cerca de `target` (NaN si no hay). */
function timeOfValue(trace: readonly { t: number; vScreen: number }[], w: TimeWindow, target: number, sign: number): number {
  let best = Number.NaN;
  let err = Infinity;
  for (const p of trace) {
    if (!(p.t >= w[0] && p.t <= w[1]) || !Number.isFinite(p.vScreen)) continue;
    const e = Math.abs(p.vScreen * sign - target);
    if (e < err) {
      err = e;
      best = p.t;
    }
  }
  return best;
}

/** Marca con el instante del valor en la traza; ninguna si el valor o su instante no existen. */
function mark(
  out: CaptureMark[],
  trace: readonly { t: number; vScreen: number }[],
  w: TimeWindow,
  value: number,
  sign: number,
  label: CaptureMark['label'],
): void {
  if (!Number.isFinite(value)) return;
  const t = timeOfValue(trace, w, value, sign);
  if (Number.isFinite(t)) out.push({ t, vScreen: value * sign, label });
}

export interface ObservedHepatic {
  kind: 'hepatic';
  /** Control de calidad de la captura: si hay problema, el patrón no debe entrar en el grado. */
  quality: MeasurementQuality;
  /** Picos resumidos de los mismos latidos centrales cuando S y D son anterógradas. */
  sPeak: number;
  dPeak: number;
  aPeak: number;
  pattern: HepaticPattern;
  beats: number;
  /** Latidos medidos: los que marca el trazado sobre el espectro. */
  measuredBeats: Beat[];
  /** Dónde se leyeron S, D y A en cada latido. */
  marks: CaptureMark[];
  /** Signo de pantalla considerado anterógrado (+1 hacia la sonda, −1 alejándose). */
  anterogradeSign: number;
  trace: ObservedTracePoint[];
}

export interface ObservedPortal {
  kind: 'portal';
  /** Control de calidad de la captura: si hay problema, el patrón no debe entrar en el grado. */
  quality: MeasurementQuality;
  vMax: number;
  vMin: number;
  pulsatilityFraction: number;
  /** Captura aceptada con la PF como cota inferior: el valle cae en el filtro de pared y la real es mayor (`PORTAL_WALL_SEVERE_MARGIN`). */
  pulsatilityLowerBound?: true;
  /** Observed PF of each measured beat, in measuredBeats order; not a confidence interval. */
  pulsatilityByBeat: number[];
  beats: number;
  /** Latidos medidos (con traza suficiente): los que marca el trazado sobre el espectro. */
  measuredBeats: Beat[];
  /** Dónde se leyeron Vmáx y Vmín en cada latido. */
  marks: CaptureMark[];
  anterogradeSign: number;
  trace: ObservedTracePoint[];
}

export interface ObservedRenal {
  kind: 'renal';
  /** Control de calidad de la captura: si hay problema, el patrón no debe entrar en el grado. */
  quality: MeasurementQuality;
  sPeak: number;
  dPeak: number;
  vMin: number;
  pattern: RenalPattern;
  beats: number;
  /** Latidos medidos: los que marca el trazado sobre el espectro. */
  measuredBeats: Beat[];
  /** Dónde se leyeron S, D y el mínimo de la vena en cada latido. */
  marks: CaptureMark[];
  anterogradeSign: number;
  trace: ObservedTracePoint[];
  /** Presencia de señal venosa por columna, del mismo lado y detector que la calidad. */
  flowDetected: readonly boolean[];
  resolution: RenalSResolution | undefined;
  /** Se calcula al congelar la toma, con el registro de la puerta de esa adquisición. */
  rvsi?: AutomaticRenalStasis;
}

/** Reutiliza columnas de una adquisición. Las muestras de potencia ya publicadas se leen como inmutables. */
export interface SpectrumAnalysisCache {
  smooth: WeakMap<SpectralColumn, { before: Float32Array; after: Float32Array; output: SpectralColumn }>;
  noise: WeakMap<SpectralColumn, NoiseQuartiles>;
}

export interface MeasureOptions {
  f0Hz: number;
  angleCorrectionRad: number;
  invert: boolean;
  fftSize: number;
  /** Margen sobre el suelo de ruido (dB) para detectar la envolvente. */
  thresholdMarginDb?: number;
  /** Filtro de pared del equipo (Hz): el clutter residual por debajo no cuenta como flujo (lado de la vena, calidad). */
  wallFilterHz?: number;
  /** Ganancia espectral del equipo (dB): fija el ruido del receptor con el que la calidad reconoce el aliasing fuerte. */
  gainDb?: number;
  spectrumCache?: SpectrumAnalysisCache;
}

function smoothedSpectrum(columns: readonly SpectralColumn[], cache?: SpectrumAnalysisCache) {
  const smoothed = smoothSpectrum(columns, cache?.smooth);
  return { columns: smoothed, noiseFloorsDb: captureNoiseFloorsDb(smoothed, cache?.noise) };
}

type SmoothedSpectrum = ReturnType<typeof smoothedSpectrum>;

const qualityOf = (
  spectrum: SmoothedSpectrum,
  beats: Beat[],
  opts: MeasureOptions,
  side: 'both' | 'pos' | 'neg',
  waves?: { s: readonly number[]; d: readonly number[] },
  phaseWindow?: (b: Beat) => readonly [number, number],
  present?: (c: SpectralColumn) => boolean,
) =>
  assessQuality(
    spectrum.columns,
    beats,
    {
      wallFilterHz: opts.wallFilterHz ?? 25,
      marginDb: opts.thresholdMarginDb,
      noiseFloorsDb: spectrum.noiseFloorsDb,
      side,
      phaseWindow,
      present,
      receiverNoiseDb: opts.gainDb === undefined ? undefined : receiverNoiseDb(opts.gainDb, opts.fftSize),
    },
    waves,
  );

/**
 * Traza observada: envolvente por el método del percentil en cada columna y mediana
 * temporal de 5 columnas (≈ 30 ms), como el trazado automático de un equipo o el
 * que hace a mano el operador por encima del moteado. Las mediciones toman extremos
 * de esta traza por ventana, así que un pico de ruido ya no decide S, D ni la PF.
 */
export function observedTrace(columns: readonly SpectralColumn[], opts: MeasureOptions): ObservedTracePoint[] {
  return traceFromSmoothedSpectrum(smoothedSpectrum(columns, opts.spectrumCache), opts);
}

function traceFromSmoothedSpectrum({ columns, noiseFloorsDb }: SmoothedSpectrum, opts: MeasureOptions): ObservedTracePoint[] {
  const margin = opts.thresholdMarginDb ?? 12;
  const raw: ObservedTracePoint[] = [];
  for (const [i, col] of columns.entries()) {
    const floor = noiseFloorsDb[i];
    const env = columnEnvelope(col, opts.fftSize, floor + margin);
    const f = columnPercentileEnvelope(col, opts.fftSize, floor, margin);
    const vMm = velocityFromShiftMmS(f, opts.f0Hz, opts.angleCorrectionRad);
    const v = (Number.isFinite(vMm) ? vMm / 10 : 0) * (opts.invert ? -1 : 1);
    raw.push({ t: col.t, vScreen: v, powerDb: Math.max(env.powerPosDb, env.powerNegDb) });
  }
  const filtered = medianFilter(raw.map((p) => p.vScreen));
  return raw.map((p, i) => ({ ...p, vScreen: filtered[i] }));
}

/** Semiancho de la mediana temporal de la traza (columnas). */
const TRACE_MEDIAN_HALF = 2;

/**
 * Promedio del espectro en una vecindad 3 × 3 (columnas × bins) en potencia lineal: reduce
 * la varianza del periodograma (moteado espectral de pocos dispersores) antes de trazar la
 * envolvente, como el promediado de visualización de un equipo. Solo combina columnas con
 * la misma PRF/resolución y ventanas FFT temporalmente solapadas. No toca la señal mostrada.
 */
export function smoothSpectrum(columns: readonly SpectralColumn[], cache?: SpectrumAnalysisCache['smooth']): SpectralColumn[] {
  const n = columns.length;
  const linear: Float64Array[] = [];
  return columns.map((c, i) => {
    const N = c.powerDb.length;
    const lo = i > 0 && contiguousSpectralColumns(columns[i - 1], c) ? i - 1 : i;
    const hi = i + 1 < n && contiguousSpectralColumns(c, columns[i + 1]) ? i + 1 : i;
    // Guardar los búferes vecinos evita retener una cadena de claves al caducar columnas del historial.
    const before = columns[lo].powerDb;
    const after = columns[hi].powerDb;
    const saved = cache?.get(c);
    if (saved?.before === before && saved.after === after) return saved.output;
    for (let ii = lo; ii <= hi; ii++) {
      if (linear[ii]) continue;
      const db = columns[ii].powerDb;
      const power = new Float64Array(N);
      for (let k = 0; k < N; k++) power[k] = Math.pow(10, db[k] / 10);
      linear[ii] = power;
    }
    const out = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      let acc = 0;
      let cnt = 0;
      for (let ii = lo; ii <= hi; ii++) {
        for (let dk = -1; dk <= 1; dk++) {
          const kk = k + dk;
          if (kk < 0 || kk >= N) continue;
          acc += linear[ii][kk];
          cnt++;
        }
      }
      out[k] = 10 * Math.log10(acc / cnt);
    }
    const output = { t: c.t, prfHz: c.prfHz, powerDb: out };
    cache?.set(c, { before, after, output });
    return output;
  });
}

const medianFilter = (v: number[]): number[] =>
  v.map((_, i) => {
    const win: number[] = [];
    for (let j = Math.max(0, i - TRACE_MEDIAN_HALF); j <= Math.min(v.length - 1, i + TRACE_MEDIAN_HALF); j++) win.push(v[j]);
    return median(win);
  });

/**
 * Trazas de magnitud de CADA semiplano por separado (cm/s, ≥ 0, corregidas por ángulo):
 * cuando dos flujos opuestos comparten la puerta (arteria y vena interlobares) cada uno
 * se lee en su lado de la línea de base, como hace el operador.
 */
function observedSideTraces({ columns, noiseFloorsDb }: SmoothedSpectrum, opts: MeasureOptions) {
  const margin = opts.thresholdMarginDb ?? 12;
  const t: number[] = [];
  const pos: number[] = [];
  const neg: number[] = [];
  const posFlow: boolean[] = [];
  const negFlow: boolean[] = [];
  const toCm = (hz: number) => {
    const v = velocityFromShiftMmS(hz, opts.f0Hz, opts.angleCorrectionRad) / 10;
    return Number.isFinite(v) ? v : 0;
  };
  for (const [i, col] of columns.entries()) {
    // envolvente unilateral de cada semiplano (decisión 94): el clutter simétrico junto a la línea de base (a ±80 cm/s
    // el del riñón llega a ±12 cm/s) ya no es flujo, y la vena monofásica del grave no «fluye» en sístole
    const fMin = flowBandMinHz(opts.wallFilterHz ?? 25, col.prfHz, col.powerDb.length);
    const p = halfPlaneEnvelopeHz(col, col.powerDb.length, noiseFloorsDb[i], 1, fMin, margin);
    const n = halfPlaneEnvelopeHz(col, col.powerDb.length, noiseFloorsDb[i], -1, fMin, margin);
    t.push(col.t);
    posFlow.push(Number.isFinite(p));
    negFlow.push(Number.isFinite(n));
    pos.push(Number.isFinite(p) ? toCm(p) : 0);
    neg.push(Number.isFinite(n) ? toCm(n) : 0);
  }
  return { t, pos, neg, posFlow, negFlow };
}

/**
 * Caída (s) más larga que se atribuye a la arteria que comparte la puerta (decisión 566). Medido con la puerta en el centro visible de la
 * interlobar 1: 24–37 ms a 6 kHz. Con 65 ms ya se perdía una pausa real (fibrilación con sobrecarga). [ESTIMADO]
 */
const MASKED_BAND_S = 0.05;
/**
 * Una caída de hasta una ventana admite señal débil solo en la banda unilateral de sus flancos. Con `masked`, una caída de hasta
 * `MASKED_BAND_S` admite la señal que tapa el flujo opuesto, sin exigir que sea unilateral: a 12 dB del ruido, un bin por encima de la
 * banda del filtro y a la velocidad de sus flancos. En una pausa real ese lado queda en el ruido, salvo si es más corta que la ventana de
 * análisis: la ventana mezcla los flancos y la pausa no se resuelve.
 */
function recoverRenalBand(
  { columns, noiseFloorsDb }: SmoothedSpectrum,
  opts: MeasureOptions,
  sign: 1 | -1,
  v: number[],
  flow: boolean[],
  masked: boolean,
) {
  const margin = opts.thresholdMarginDb ?? 12;
  const toCms = (hz: number) => velocityFromShiftMmS(hz, opts.f0Hz, opts.angleCorrectionRad) / 10;
  let recovered = false;
  for (let i = 1; i < flow.length - 1;) {
    // 617. Si domina de pronto otra banda lenta, buscar la rápida solo entre flancos cercanos.
    // A diferencia de un hueco, aquí ya se detectó flujo. No relajar el umbral ni admitir señal espejo.
    const split = !masked && flow[i] && 2 * v[i] < v[i - 1];
    if (!flow[i - 1] || (flow[i] && !split)) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < flow.length && (split ? flow[end] && 2 * v[end] < v[i - 1] : !flow[end])) end++;
    const binHz = columns[i].prfHz / opts.fftSize;
    const limit = masked ? MASKED_BAND_S : split ? Math.min(MASKED_BAND_S, 1 / binHz) : 1 / binHz;
    if (end === flow.length || !flow[end] || columns[end].t - columns[i].t > limit) {
      i = end;
      continue;
    }
    const floor = flowBandMinHz(opts.wallFilterHz ?? 25, columns[i].prfHz, opts.fftSize);
    const neighbor = Math.min(v[i - 1], v[end]);
    // Dos bins más la variación observada alrededor del valle de las tomas excéntricas.
    const binCms = toCms(binHz);
    const tolerance = 2 * binCms + 0.23 * neighbor;
    const lower = Math.max(toCms(floor + binHz), neighbor - tolerance);
    const upper = Math.max(v[i - 1], v[end]) + tolerance;
    if (
      split &&
      (Math.abs(v[i - 1] - v[end]) > tolerance ||
        columns.slice(i, end + 1).some((c, j) => !contiguousSpectralColumns(columns[i + j - 1], c)))
    ) {
      i = end;
      continue;
    }
    const fromHz = split ? (lower / binCms) * binHz : masked ? floor + binHz : floor;
    const threshold = masked || split ? margin : margin - 3;
    for (; i < end; i++) {
      if (split && 2 * v[i] >= neighbor) continue;
      const hz = halfPlaneEnvelopeHz(columns[i], opts.fftSize, noiseFloorsDb[i], sign, fromHz, threshold, 0.92, !masked);
      const cms = toCms(hz);
      if (!(cms >= lower && cms <= upper)) continue;
      v[i] = cms;
      flow[i] = true;
      recovered = true;
    }
  }
  return recovered;
}

/**
 * Extremo robusto de la traza medida (cuantil 0,97): una columna con caída de señal o
 * un resto de ruido no decide el pico ni el mínimo, como no lo decide el operador al
 * trazar (decisión 44). La verdad fisiológica usa extremos exactos sobre la señal limpia.
 */
const TRACE_Q = 0.97;
const extreme = (trace: readonly { t: number; vScreen: number }[], w: TimeWindow, pick: (v: number) => number): number =>
  robustExtremeInWindow(
    trace,
    w,
    (p) => p.t,
    (p) => p.vScreen,
    pick,
    TRACE_Q,
  );

/** Latidos con adquisición suficiente, aun si su señal es solo ruido. */
export function acquiredBeats(columns: readonly SpectralColumn[], beats: Beat[]): Beat[] {
  return beats.filter((b) => {
    const inBeat = columns.filter((c) => c.t >= b.tR && c.t < b.tR + b.rr);
    return inBeat.length > 0 && inBeat[inBeat.length - 1].t - inBeat[0].t >= BEAT_COVERAGE * b.rr;
  });
}

export function measureObservedHepatic(columns: readonly SpectralColumn[], beats: Beat[], opts: MeasureOptions): ObservedHepatic | null {
  beats = acquiredBeats(columns, beats);
  const spectrum = smoothedSpectrum(columns, opts.spectrumCache);
  const trace = traceFromSmoothedSpectrum(spectrum, opts);
  if (trace.length < 10) return null;
  // Sentido anterógrado: signo mediano de la onda D (diástole temprana).
  const dSigns: number[] = [];
  for (const b of beats) {
    const w = beatWindows(b);
    const d = extreme(trace, w.dWindow, Math.abs);
    if (Number.isFinite(d) && Math.abs(d) > S_REVERSAL_FLOOR_CMS) dSigns.push(Math.sign(d));
  }
  const anterogradeSign = dSigns.length ? (median(dSigns) >= 0 ? 1 : -1) : -1;
  const oriented = trace.map((p) => ({ t: p.t, vScreen: p.vScreen * anterogradeSign }));
  const sList: number[] = [];
  const dList: number[] = [];
  const aList: number[] = [];
  const measuredBeats: Beat[] = [];
  const marks: CaptureMark[] = [];
  for (const b of beats) {
    const w = beatWindows(b);
    const s = systolicPeak(oriented, w.sWindow, (p) => p.vScreen, TRACE_Q);
    const d = extreme(oriented, w.dWindow, (v) => v);
    const a = extreme(oriented, w.aWindow, (v) => -v);
    // Sin onda A (fibrilación auricular) la ventana auricular es NaN: S y D bastan
    if (Number.isNaN(s) || Number.isNaN(d)) continue;
    sList.push(s);
    dList.push(d);
    if (!Number.isNaN(a)) aList.push(a);
    measuredBeats.push(b);
    mark(marks, trace, w.sWindow, s, anterogradeSign, 'S');
    mark(marks, trace, w.dWindow, d, anterogradeSign, 'D');
    if (!Number.isNaN(a)) mark(marks, trace, w.aWindow, a, anterogradeSign, 'A');
  }
  if (!sList.length) return null;
  let sPeak = median(sList);
  let dPeak = median(dList);
  const quality = qualityOf(spectrum, beats, opts, 'both', { s: sList, d: dList });
  let bandPeak = Math.max(Math.abs(sPeak), dPeak);
  if (quality.issue === null && sList.every((s, i) => s > 0 && dList[i] > 0)) {
    // Las medianas independientes pueden invertir S/D al mezclar latidos de distinta amplitud.
    // La diferencia de este par es la mediana de S − D de cada latido.
    const pairs = sList.map((s, i) => ({ s, d: dList[i] })).sort((a, b) => a.s - a.d - (b.s - b.d));
    const lo = pairs[Math.floor((pairs.length - 1) / 2)];
    const hi = pairs[Math.floor(pairs.length / 2)];
    sPeak = (lo.s + hi.s) / 2;
    dPeak = (lo.d + hi.d) / 2;
    bandPeak = Math.max(bandPeak, sPeak, dPeak);
  }
  // Exclusión prudente, no prueba de plegado: con una onda en el último 15 % de la banda el estimador no separa un pico real del plegado, que a escala
  // muy baja llena el espectro sin el hueco que lo delata. «Suba la escala» y se mide. Más lejos del borde, una S retrógrada real se mide (decisión 299)
  if (
    quality.issue === null &&
    bandPeak >= (PORTAL_CLIP_NYQUIST * velocityFromShiftMmS(columns[0].prfHz / 2, opts.f0Hz, opts.angleCorrectionRad)) / 10
  )
    quality.issue = 'aliasing';
  return {
    kind: 'hepatic',
    quality,
    sPeak,
    dPeak,
    aPeak: median(aList),
    pattern: hepaticPatternFromPeaks(sPeak, dPeak),
    beats: sList.length,
    measuredBeats,
    marks,
    anterogradeSign,
    trace,
  };
}

/**
 * Porta (decisión 94). El flujo portal es de dirección conocida y casi continuo: se lee en su semiplano
 * anterógrado, FIJO para toda la captura (el de más energía de flujo, como la vena en la interlobar), con la
 * envolvente unilateral de `halfPlaneEnvelopeHz`. Antes se tomaba el semiplano dominante columna a columna:
 * en las columnas con la banda débil, el clutter junto a la línea de base o su imagen ganaban y la traza caía a
 * 0 o cambiaba de signo; con el cuantil 0,97 del mínimo, la PF del sano (verdad 13–20 %) salía 80–115 % según
 * la escala, con el visto bueno de la calidad. Una columna sin flujo trazable es un hueco (NaN), no velocidad
 * 0: la caída de señal de un vaso profundo no es una pausa. Si el semiplano anterógrado está vacío y el
 * contrario tiene flujo unilateral, la porta se invierte ahí (hepatófugo) y la traza es negativa. Vmáx y Vmín
 * son cuantiles robustos de la traza del latido (PORTAL_Q_HI/LO).
 */
const PORTAL_Q_HI = 0.97;
const PORTAL_Q_LO = 0.03;
/** Fracción de las columnas del latido con traza para medirlo (el resto es un hueco de la señal). */
const PORTAL_TRACE_COVERAGE = 0.5;
/**
 * Puntos de PF que puede explicar la deriva dentro del latido cuando el nivel no se repite de un latido a otro: la tolerancia
 * de aceptación (decisión 94). La PF se define sobre el ciclo cardíaco; si quitar esa deriva (la respiración, la puerta que se
 * mueve) cambia la lectura más que la tolerancia, no se puede atribuir al corazón (decisión 294). [EXTRAPOLACIÓN PROPIA]
 */
const PORTAL_DRIFT_PF_POINTS = 10;
/** Fracción del latido que deben cubrir sus columnas para medirlo (la de la calidad). */
const BEAT_COVERAGE = 0.9;
/** Vmáx a partir de esta fracción del Nyquist: el pico se recorta o se pliega (aliasing). */
const PORTAL_CLIP_NYQUIST = 0.85;
/** Flujo «invertido» más allá de esta fracción del Nyquist: es el pico plegado. */
const PORTAL_WRAP_NYQUIST = 0.5;
/** Hueco mínimo (s) con que la traza se hunde en el filtro de pared. */
const WALL_GAP_S = 0.04;
/** Múltiplo del corte del filtro de pared hasta el que la traza no es fiable (banda de transición). */
const WALL_TRANSITION = 1.5;

/**
 * Suelo de la envolvente de semiplano (Hz): la velocidad más baja que la traza mide. Por debajo no es fiable: la banda de
 * transición del filtro de pared (4.º orden: −1 dB a ~1,3 veces el corte) se come la parte lenta del perfil. En la rejilla de la
 * envolvente, que no mira por debajo de su primer bin (`firstFlowBin`): con el corte continuo y el filtro bajo el suelo quedaba
 * bajo la traza más baja, y el mismo valle salía exacto a 10 Hz y cota a 20 Hz (decisiones 419, 433 y 443). Una onda bajo él en
 * el filtro, en él o hasta ½ bin más arriba se lee en el suelo + 1 bin: la ventana de Hann y el suavizado 3 × 3 la ensanchan (la S
 * renal, decisión 447).
 */
export function envelopeFloorHz(wallHz: number, prfHz: number, fftSize: number): number {
  const binHz = prfHz / fftSize;
  return Math.max(firstFlowBin(flowBandMinHz(wallHz, prfHz, fftSize), binHz) * binHz, WALL_TRANSITION * wallHz);
}

/**
 * Con el valle en la banda del filtro de pared la traza no baja del suelo, Vmín se sobreestima y la PF medida es una cota
 * inferior de la real. Si en TODOS los latidos medidos pasa de PF_SEVERE más este margen (puntos: la tolerancia de la
 * decisión 94), la clase grave es segura y la captura se acepta como cota inferior. Con el filtro bajo el suelo lo fijan el
 * margen y la rejilla de la FFT (~2,5 cm/s a ±40), que el mando no baja: sin esto, un valle en la línea de base (PF ≈ 100 %)
 * era «no medible» con una orden imposible. Un hueco por la vena que sale de la puerta no es un valle: esa captura ya es «intermitente».
 */
const PORTAL_WALL_SEVERE_MARGIN = 10;

/** Cuatro centros sucesivos de Hann cubren tres avances (3/8 de la ventana), además de sus pulsos compartidos. */
const PORTAL_LOW_BAND_RUN = 4;
/** El tramo lento debe ganar 6 dB sobre esa misma banda cuando el flujo es rápido. [EXTRAPOLACIÓN PROPIA] */
const PORTAL_LOW_BAND_RISE_DB = 6;

/** Pico unilateral del semiplano crudo. Cero si está por debajo del ruido o del espejo. */
function portalRawPeakBin(col: SpectralColumn, sign: number, floorDb: number, signalMarginDb: number): number {
  const db = col.powerDb;
  const mid = db.length / 2;
  let peak = 1;
  for (let k = 2; k < mid; k++) {
    if (db[mid + sign * k] > db[mid + sign * peak]) peak = k;
  }
  const power = db[mid + sign * peak];
  return power >= Math.max(floorDb + signalMarginDb, db[mid - sign * peak] + MIRROR_MARGIN_DB) ? peak : 0;
}

/** Extremo de la banda lenta unilateral, antes de ensancharla al suavizar el espectro. */
function portalLowBandUpperBin(col: SpectralColumn, peak: number, sign: number, floorDb: number): number {
  const db = col.powerDb;
  const mid = db.length / 2;
  const power = db[mid + sign * peak];
  for (let k = mid - 1; k > peak; k--) {
    const higher = db[mid + sign * k];
    if (higher >= Math.max(floorDb + 6, power - 6, db[mid - sign * k] + MIRROR_MARGIN_DB)) return k;
  }
  return peak;
}

/**
 * Cota de PF cuando la traza habitual pierde el valle a PRF baja. En cada latido
 * se necesita una banda lenta unilateral sostenida, que crezca sobre su fondo
 * y se conecte por los dos lados con el bin intermedio. Un reflector lento
 * presente cuando la porta pierde la puerta puede ser unilateral por sí solo.
 * Para la cota se usa el extremo superior del último bin y se resta un bin
 * al pico que sí se trazó. [EXTRAPOLACIÓN PROPIA]
 */
function portalSlowValleyBounds(
  columns: readonly SpectralColumn[],
  beats: readonly Beat[],
  peaks: readonly number[],
  sign: number,
  binCms: number,
  wallHz: number,
  marginDb: number,
): number[] | undefined {
  const last = columns.at(-1)!;
  const size = last.powerDb.length;
  const mid = size / 2;
  const windowS = size / last.prfHz;
  const maxGap = (1.5 * windowS) / 8;
  const binHz = last.prfHz / size;
  if (
    columns.some(
      (col, i) =>
        col.powerDb.length !== size ||
        col.prfHz !== last.prfHz ||
        (i > 0 && (col.t <= columns[i - 1].t || col.t - columns[i - 1].t > maxGap)),
    )
  )
    return undefined;
  const floors = captureNoiseFloorsDb(columns);
  const rawPeaks = Uint8Array.from(columns, (col, i) => portalRawPeakBin(col, sign, floors[i], marginDb));
  const intermediate: number[] = [];
  for (let k = 0; k < columns.length; k++) {
    if (rawPeaks[k] === 3) intermediate.push(columns[k].t);
  }
  const minimumPf = PF_SEVERE + PORTAL_WALL_SEVERE_MARGIN;
  const bounds: number[] = [];
  let i = 0;
  for (const [b, beat] of beats.entries()) {
    const peak = peaks[b] - binCms;
    const maxBin = Math.min(3, ((1 - minimumPf / 100) * peak) / binCms - 0.5);
    if (!(maxBin >= 1)) return undefined;
    const shoulderSpan = Math.min(beat.rr / 4, 3.5 * windowS);
    while (i < columns.length && columns[i].t < beat.tR) i++;
    const background: number[] = [];
    for (let k = i; k < columns.length && columns[k].t < beat.tR + beat.rr; k++) {
      if (rawPeaks[k] < 5) continue;
      const db = columns[k].powerDb;
      background.push(Math.max(db[mid + sign], db[mid + 2 * sign]));
    }
    if (background.length < PORTAL_LOW_BAND_RUN) return undefined;
    const lowBandThreshold = median(background) + PORTAL_LOW_BAND_RISE_DB;
    let count = 0;
    let highest = 0;
    let best = Infinity;
    let start = 0;
    for (; i < columns.length && columns[i].t < beat.tR + beat.rr; i++) {
      const col = columns[i];
      const bin = rawPeaks[i];
      const upper =
        bin > 0 && bin <= 2 && bin * binHz >= wallHz && col.powerDb[mid + sign * bin] >= lowBandThreshold
          ? portalLowBandUpperBin(col, bin, sign, floors[i])
          : Infinity;
      if (upper > maxBin) {
        count = 0;
        highest = 0;
        continue;
      }
      if (count === 0) start = col.t;
      highest = Math.max(highest, upper);
      if (
        ++count >= PORTAL_LOW_BAND_RUN &&
        highest < best &&
        intermediate.some((t) => t < start && t >= start - shoulderSpan) &&
        intermediate.some((t) => t > col.t && t <= col.t + shoulderSpan)
      )
        best = highest;
    }
    if (!Number.isFinite(best)) return undefined;
    bounds.push(portalPulsatilityFraction(peak, (best + 0.5) * binCms));
  }
  return bounds;
}

/**
 * Fracción de Vmáx que el borde de un valle en el suelo puede pasar del suelo más un bin: la traza suavizada (60 ms) sube por la
 * pendiente de la onda y la envolvente de una banda débil la pierde antes de su primer bin (grave tras +150 mL: bordes hasta
 * 0,15 Vmáx más arriba). Basta un latido por captura (con 0,1 cumplen unos 16 de 24); con 0,05 aún salían capturas exactas a 20
 * puntos. Solo con Vmín > 0 (el hueco del paso por cero de una inversión resuelta también tiene los bordes junto a cero) y con
 * la calidad limpia (con la señal irregular, la IT respirando, un hueco de bordes bajos no demuestra el valle). El hueco oculta
 * el valle: si algún latido no llega a grave, rechaza como el corte estricto (decisión 433). Un valle que sale de golpe por encima
 * deja en esa banda solo su borde de entrada: basta si pasa en más de la mitad de los latidos, porque la PF es su mediana (un
 * borde suelto en un latido de la FA respirando, con su valle a la mitad de Vmáx, no lo es; decisión 443).
 */
const PORTAL_FLOOR_GAP_VMAX = 0.1;

/** Cuantil q (0–1) de valores finitos (NaN si no hay). */
function quantile(values: readonly number[], q: number): number {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return Number.NaN;
  return v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))];
}

/** Mediana temporal que ignora los huecos (NaN): hueco si en la ventana hay menos de 3 columnas con traza. */
const medianFilterFinite = (v: readonly number[]): number[] =>
  v.map((_, i) => {
    const win: number[] = [];
    for (let j = Math.max(0, i - TRACE_MEDIAN_HALF); j <= Math.min(v.length - 1, i + TRACE_MEDIAN_HALF); j++)
      if (Number.isFinite(v[j])) win.push(v[j]);
    return win.length >= 3 ? median(win) : Number.NaN;
  });

/**
 * Promedio móvil de la traza (s): la envolvente de una señal débil tiembla ±3 cm/s de una columna a otra con el
 * moteado espectral (a PRF 1300 hay ~10 espectros independientes por segundo) y ese temblor, sobre una porta de
 * 15 cm/s, era por sí solo una PF de ~35 %. Como el ojo del operador, que coloca los calibres sobre la onda y no sobre
 * el moteado. Una ventana de 60 ms apenas toca la pulsatilidad cardiaca (seno de 0,8 s: ×0,99). Ventana, cuantiles y hueco de la
 * banda se eligieron en una rejilla sobre 168 capturas de la cadena del alumno (decisión 94). [EXTRAPOLACIÓN PROPIA]
 */
const PORTAL_SMOOTH_S = 0.06;

/** Media de los valores finitos a ±w/2 de cada instante; hueco (NaN) donde la traza lo es. */
function movingAverageFinite(t: readonly number[], v: readonly number[], w: number): number[] {
  const out: number[] = new Array<number>(v.length).fill(Number.NaN);
  let lo = 0;
  let hi = 0;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < v.length; i++) {
    while (hi < v.length && t[hi] <= t[i] + w / 2) {
      if (Number.isFinite(v[hi])) {
        sum += v[hi];
        n++;
      }
      hi++;
    }
    while (t[lo] < t[i] - w / 2) {
      if (Number.isFinite(v[lo])) {
        sum -= v[lo];
        n--;
      }
      lo++;
    }
    if (Number.isFinite(v[i]) && n > 0) out[i] = sum / n;
  }
  return out;
}

/**
 * Traza de la porta en su semiplano dominante fijo (cm/s con signo de pantalla; NaN = hueco) y ese signo. La
 * usan la medición y el trazado que ve el alumno sobre el espectro.
 */
export function portalTrace(
  columns: readonly SpectralColumn[],
  opts: MeasureOptions,
  /** Ventana (s) de la que se toma el sentido del flujo: la de los latidos medidos (la puerta pudo estar antes en otro vaso). */
  directionWindow?: readonly [number, number],
): { trace: ObservedTracePoint[]; anterogradeSign: 1 | -1 } {
  const margin = opts.thresholdMarginDb ?? 12;
  const { columns: smoothed, noiseFloorsDb: floors } = smoothedSpectrum(columns, opts.spectrumCache);
  const inWindow = directionWindow ? columns.filter((c) => c.t >= directionWindow[0] && c.t <= directionWindow[1]) : columns;
  const energy = sideEnergyDb(inWindow, opts);
  // Semiplano de mayor energía (+ = hacia la sonda); no identifica la dirección anatómica.
  const phys: 1 | -1 = energy.pos >= energy.neg ? 1 : -1;
  const screen = opts.invert ? -1 : 1;
  const toCm = (hz: number) => {
    const v = velocityFromShiftMmS(hz, opts.f0Hz, opts.angleCorrectionRad) / 10;
    return Number.isFinite(v) ? v : Number.NaN;
  };
  const raw = smoothed.map((col, i) => {
    const fMin = flowBandMinHz(opts.wallFilterHz ?? 25, col.prfHz, col.powerDb.length);
    const ante = halfPlaneEnvelopeHz(col, col.powerDb.length, floors[i], phys, fMin, margin);
    if (Number.isFinite(ante)) return toCm(ante);
    const retro = halfPlaneEnvelopeHz(col, col.powerDb.length, floors[i], phys === 1 ? -1 : 1, fMin, margin);
    return Number.isFinite(retro) ? -toCm(retro) : Number.NaN;
  });
  const filtered = movingAverageFinite(
    smoothed.map((c) => c.t),
    medianFilterFinite(raw),
    PORTAL_SMOOTH_S,
  );
  const anterogradeSign = (phys * screen) as 1 | -1;
  return {
    trace: smoothed.map((col, i) => ({ t: col.t, vScreen: filtered[i] * anterogradeSign, powerDb: 0 })),
    anterogradeSign,
  };
}

export function measureObservedPortal(columns: readonly SpectralColumn[], beats: Beat[], opts: MeasureOptions): ObservedPortal | null {
  if (columns.length < 10) return null;
  // La dirección tampoco puede heredar el peso de un latido parcial anterior al cambio de PRF.
  beats = acquiredBeats(columns, beats);
  const span: [number, number] | undefined = beats.length
    ? [beats[0].tR, beats[beats.length - 1].tR + beats[beats.length - 1].rr]
    : undefined;
  const { trace, anterogradeSign } = portalTrace(columns, opts, span);
  const latest = columns.at(-1)!;
  const prf = latest.prfHz;
  const cmsOf = (hz: number) => Math.abs(velocityFromShiftMmS(hz, opts.f0Hz, opts.angleCorrectionRad) / 10);
  const nyquistCms = cmsOf(prf / 2);
  const wallHz = opts.wallFilterHz ?? 25;
  const binHz = prf / latest.powerDb.length;
  const floorHzOf = (w: number) => envelopeFloorHz(w, prf, latest.powerDb.length);
  const floorCms = cmsOf(floorHzOf(wallHz) + binHz);
  const edgeCms = floorCms + cmsOf(binHz);
  const maxs: number[] = [];
  const mins: number[] = [];
  const pfs: number[] = [];
  const measured: Beat[] = [];
  const marks: CaptureMark[] = [];
  let clipped = false;
  let wallCut = false;
  let floorGap = false;
  let floorEdges = 0;
  let drifting = 0;
  const starts: number[] = [];
  const flatPfs: number[] = [];
  for (const b of beats) {
    const inBeat = trace.filter((p) => p.t >= b.tR && p.t < b.tR + b.rr);
    // portalTrace conserva una muestra por columna: la cobertura se verificó antes de elegir la dirección.
    const oriented = inBeat.map((p) => p.vScreen * anterogradeSign);
    const v = oriented.filter(Number.isFinite);
    if (v.length < PORTAL_TRACE_COVERAGE * inBeat.length) continue;
    const vmax = quantile(v, PORTAL_Q_HI);
    const vmin = quantile(v, PORTAL_Q_LO);
    if (!(vmax > 0)) continue;
    // Una excursión dominada por la deriva entre fases ECG equivalentes no
    // demuestra pulsación cardíaca. Medianas del 10 % inicial y final.
    const edge = Math.max(1, Math.floor(v.length * 0.1));
    const start = median(v.slice(0, edge));
    const end = median(v.slice(-edge));
    starts.push(start);
    if (vmax - vmin > 2 * cmsOf(binHz) && Math.abs(end - start) > 0.75 * (vmax - vmin)) drifting++;
    const flat = v.map((x, i) => x - (end - start) * (i / (v.length - 1 || 1) - 0.5));
    flatPfs.push(portalPulsatilityFraction(quantile(flat, PORTAL_Q_HI), quantile(flat, PORTAL_Q_LO)));
    // el pico toca el Nyquist: se recorta (la PF baja) o se pliega al otro lado (se leería como inversión)
    if (vmax >= PORTAL_CLIP_NYQUIST * nyquistCms) clipped = true;
    // Una inversión resuelta lejos de cero no es pérdida por filtro: conserva PF >100%. Suelo más un bin es el valle más bajo que
    // resuelve la envolvente (dos bins seguidos desde `firstFlowBin`): la traza sostenida en él lo mide y solo por debajo la banda
    // sigue bajo el filtro. Con `<=` lo decidía el redondeo de la media (el sano respirando); 1e-9 bins, como `firstFlowBin`
    if (Math.abs(vmin) < floorCms - 1e-9 * cmsOf(binHz) || portalGapIntoWallFilter(inBeat, oriented, edgeCms)) wallCut = true;
    else if (vmin > 0) {
      const floorBand = edgeCms + PORTAL_FLOOR_GAP_VMAX * vmax;
      if (portalGapIntoWallFilter(inBeat, oriented, floorBand)) floorGap = true;
      else if (portalGapIntoWallFilter(inBeat, oriented, floorBand, true)) floorEdges++;
    }
    maxs.push(vmax);
    mins.push(vmin);
    pfs.push(portalPulsatilityFraction(vmax, vmin));
    measured.push(b);
    mark(marks, inBeat, [b.tR, b.tR + b.rr], vmax, anterogradeSign, 'Vmáx');
    mark(marks, inBeat, [b.tR, b.tR + b.rr], vmin, anterogradeSign, 'Vmín');
  }
  // Conserva TODOS los latidos adquiridos sin traza, incluidos los extremos: no selecciona solo los buenos.
  // un flujo «invertido» más allá de medio Nyquist es el pico plegado, no una porta hepatófuga (que crece desde la base)
  const effective = beats;
  const inEffective = (p: { t: number }) => effective.some((b) => p.t >= b.tR && p.t < b.tR + b.rr);
  const wrapped = trace.some((p) => inEffective(p) && p.vScreen * anterogradeSign < -PORTAL_WRAP_NYQUIST * nyquistCms);
  const present = new Set(trace.filter((p) => Number.isFinite(p.vScreen)).map((p) => p.t));
  // la calidad juzga lo mismo que se trazó: una columna vale si tiene traza (el clutter simétrico no es flujo). Sin ningún
  // latido trazable la captura se devuelve igual, con su motivo (con aliasing fuerte, «sube la escala»), no en blanco
  const quality = qualityOf(
    smoothedSpectrum(columns.filter(inEffective), opts.spectrumCache),
    effective,
    opts,
    'both',
    undefined,
    undefined,
    (c) => present.has(c.t),
  );
  const pf = median(pfs);
  let lowerBound = false;
  let slowValleyBounds: number[] | undefined;
  if ((floorGap || 2 * floorEdges > maxs.length) && quality.issue === null) wallCut = true;
  if (clipped || wrapped) quality.issue = 'aliasing';
  else if (wallCut) {
    if (quality.issue === null) {
      lowerBound = Math.min(...pfs) >= PF_SEVERE + PORTAL_WALL_SEVERE_MARGIN;
      // Con la FFT corta, el mínimo de dos bins de la traza principal pierde las bandas más lentas.
      if (!lowerBound && latest.powerDb.length === 32 && wallHz <= 2 * binHz && measured.length === effective.length) {
        const sign = opts.invert ? -anterogradeSign : anterogradeSign;
        slowValleyBounds = portalSlowValleyBounds(columns, measured, maxs, sign, cmsOf(binHz), wallHz, opts.thresholdMarginDb ?? 12);
        lowerBound = slowValleyBounds !== undefined;
      }
    }
    if (!lowerBound && (quality.issue === null || quality.issue === 'intermittent')) {
      quality.issue = 'wall-filter';
      // bajar el filtro hasta el mínimo del mando no mueve el suelo: el mensaje no lo ordena
      if (floorHzOf(wallHz) <= floorHzOf(PW_WALL_FILTER_MIN_HZ)) quality.wallFilterLow = true;
    }
  }
  if (
    quality.issue === null &&
    ((drifting >= 3 && drifting > maxs.length / 2) || Math.abs(pf - median(flatPfs)) > PORTAL_DRIFT_PF_POINTS) &&
    Math.max(...starts) - Math.min(...starts) > median(maxs.map((v, i) => v - mins[i]))
  )
    quality.issue = 'inconsistent';
  if (!maxs.length && quality.issue === null) quality.issue = 'few-beats';
  const bounds = quality.issue === null ? slowValleyBounds : undefined;
  return {
    kind: 'portal',
    quality,
    vMax: median(maxs),
    vMin: bounds ? Number.NaN : median(mins),
    pulsatilityFraction: bounds ? median(bounds) : pf,
    // solo si la captura queda aceptada: un rechazo posterior («la onda cambia», pocos latidos) no la lleva
    ...(lowerBound && quality.issue === null && { pulsatilityLowerBound: true }),
    pulsatilityByBeat: bounds ?? pfs,
    beats: maxs.length,
    measuredBeats: measured,
    marks: bounds ? marks.filter(({ label }) => label === 'Vmáx') : marks,
    anterogradeSign,
    trace,
  };
}

/**
 * ¿La traza del latido se hunde en la banda del filtro de pared? Un hueco de ≥ WALL_GAP_S con sus bordes del latido a menos
 * de `edgeCms`: el valle entra y sale por la banda del corte y el hueco no es una caída de señal (un resto suelto junto a
 * una caída, con la porta saliendo de la puerta al respirar, no es un valle). Con el filtro a 300 Hz el
 * valle del grave desaparecía y Vmín se tomaba en el borde del hueco: PF 30–49 % con una verdad de 76 % (revisión
 * adversarial de la decisión 94). Con Vmín en la banda de transición (`floorCms`), lo mismo sin hueco. Con `either`, basta un
 * borde que exista.
 */
function portalGapIntoWallFilter(inBeat: readonly { t: number }[], oriented: readonly number[], edgeCms: number, either = false): boolean {
  const near = (v: number) => Math.abs(v) <= edgeCms;
  // un borde que no existe (el hueco toca el inicio o el final del latido) no lo desmiente
  const inBand = (v: number) => Number.isNaN(v) || near(v);
  let i = 0;
  while (i < oriented.length) {
    if (Number.isFinite(oriented[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < oriented.length && !Number.isFinite(oriented[j])) j++;
    const t0 = inBeat[i].t;
    const t1 = j < inBeat.length ? inBeat[j].t : inBeat[inBeat.length - 1].t;
    const before = i > 0 ? oriented[i - 1] : Number.NaN;
    const after = j < oriented.length ? oriented[j] : Number.NaN;
    if (t1 - t0 >= WALL_GAP_S && (either ? near(before) || near(after) : inBand(before) && inBand(after))) return true;
    i = j;
  }
  return false;
}

/**
 * Vena interlobar. La puerta recoge a la vez la arteria (hacia la corteza) y la vena
 * (hacia el hilio), en lados opuestos de la línea de base; la vena se lee en su lado, con su
 * magnitud como velocidad anterógrada. Qué lado es la vena, como lo decide el operador:
 *  - si un lado domina la potencia (≥ SIDE_DOMINANCE_DB), es el vaso sobre el que se puso la
 *    puerta, la vena; la arteria vecina solo asoma. Medido en la cadena del alumno: la arteria
 *    queda 19–25 dB por debajo en el sano y en FA, y su traza, rozando el umbral, sale plana e
 *    intermitente: compararla por su forma elegía una u otra al azar;
 *  - si los dos lados son comparables (la puerta abarca los dos vasos; en la congestión grave la
 *    vena monofásica pasa media sístole sin flujo y queda solo 3–4 dB por encima), la arteria es
 *    el lado de mayor relación sístole/diástole (PSV ≫ EDV).
 * Si solo un lado tiene señal, ese es la vena. Un flujo venoso invertido se confundiría con la
 * arteria y no se mide aquí (vMin ≥ 0).
 */
/** Diferencia de potencia (dB) a partir de la cual un lado del espectro es el vaso de la puerta. */
const SIDE_DOMINANCE_DB = 6;

/**
 * Energía de flujo de cada lado de la línea de base (dB, relativa al suelo), sobre el espectro
 * suavizado: bins por encima del suelo + margen, fuera de la banda del filtro de pared y unilaterales
 * (≥ MIRROR_MARGIN_DB sobre su espejo, contando solo el exceso: decisión 94). El clutter simétrico del
 * tejido sumaba lo mismo a los dos lados y acercaba la vena renal a su arteria (4 dB en vez de 20).
 */
export function sideEnergyDb(columns: readonly SpectralColumn[], opts: MeasureOptions): { pos: number; neg: number } {
  const margin = opts.thresholdMarginDb ?? 12;
  const mirrorRatio = Math.pow(10, MIRROR_MARGIN_DB / 10);
  let pos = 1e-12;
  let neg = 1e-12;
  const { columns: smoothed, noiseFloorsDb: floors } = smoothedSpectrum(columns, opts.spectrumCache);
  for (const [i, col] of smoothed.entries()) {
    const N = col.powerDb.length;
    const floor = floors[i];
    const floorLin = Math.pow(10, floor / 10);
    const fMin = flowBandMinHz(opts.wallFilterHz ?? 25, col.prfHz, N);
    for (let k = 1; k < N; k++) {
      const f = ((k - N / 2) / N) * col.prfHz;
      if (Math.abs(f) < fMin || col.powerDb[k] <= floor + margin) continue;
      const lin = Math.pow(10, col.powerDb[k] / 10);
      const mirror = Math.pow(10, col.powerDb[N - k] / 10);
      if (lin <= mirrorRatio * mirror) continue;
      const p = (lin - Math.max(floorLin, mirror)) / floorLin;
      if (f > 0) pos += p;
      else neg += p;
    }
  }
  return { pos: 10 * Math.log10(pos), neg: 10 * Math.log10(neg) };
}

/**
 * Mínimo que se sostiene `width` s en la ventana `w`: el menor de los máximos locales de ±width/2 (solo valores finitos),
 * como `resolvableMinimum` de la verdad. Las columnas están ordenadas por instante de adquisición.
 */
function resolvableMinimumFinite(series: readonly { t: number; v: number }[], w: TimeWindow, width: number): number {
  const halfWidth = width / 2;
  let best = Number.NaN;
  let lo = 0;
  let hi = 0;
  for (const p of series) {
    if (!(p.t >= w[0] && p.t <= w[1]) || !Number.isFinite(p.v)) continue;
    // Las restas entre instantes conservan la inclusión original de ambos bordes en coma flotante.
    while (lo < series.length && p.t - series[lo].t > halfWidth) lo++;
    while (hi < series.length && series[hi].t - p.t <= halfWidth) hi++;
    let localMax = -Infinity;
    for (let i = lo; i < hi; i++) if (Number.isFinite(series[i].v)) localMax = Math.max(localMax, series[i].v);
    if (Number.isNaN(best) || localMax < best) best = localMax;
  }
  return best;
}

/** Velocidad rotulada (cm/s) del borde de la banda de flujo: por debajo, la traza es línea de base. */
export function renalFloorCms(columns: readonly SpectralColumn[], opts: MeasureOptions): number {
  const prf = columns.length ? columns[columns.length - 1].prfHz : 0;
  const hz = flowBandMinHz(opts.wallFilterHz ?? 25, prf, opts.fftSize);
  const v = velocityFromShiftMmS(hz, opts.f0Hz, opts.angleCorrectionRad) / 10;
  return Number.isFinite(v) ? v : 0;
}

/**
 * Tope (Hz) del suelo + ½ bin para que un valle leído junto al suelo cuente como pausa (decisión 571): el del ajuste con que se abre
 * el PW renal (±40 cm/s y filtro a 20 Hz: suelo 60,9 Hz y ½ bin 10,1 Hz), con un 5 % para los escalones de la PRF. Con un suelo más
 * grueso, el valle de un flujo continuo lento también se lee ahí y sigue contando como flujo. En Hz, como el filtro: no cambia con
 * la corrección angular.
 */
export const RENAL_PAUSE_CEILING_HZ = 75;

/**
 * Resolución de la S medida (decisión 447): el suelo de la envolvente (`envelopeFloorHz`) y un bin, en velocidad rotulada. Una S
 * bajo ese suelo en el filtro de pared, en él o hasta ½ bin más arriba se traza en el suelo + 1 bin: a ±50 cm/s con el filtro a
 * 20 Hz, 4 bins (3,1 cm/s); con la D del grave (10 cm/s) era S/D 0,31 y la vena monofásica salía «bifásica». El suelo lleva 1e-9
 * bins, como `firstFlowBin`: la lectura del suelo no la decide el redondeo. Sin escala válida, sin resolución (el patrón de
 * siempre).
 */
export function renalSResolution(columns: readonly SpectralColumn[], opts: MeasureOptions): RenalSResolution | undefined {
  const prf = columns.length ? columns[columns.length - 1].prfHz : 0;
  const binHz = prf / opts.fftSize;
  const cms = (hz: number) => velocityFromShiftMmS(hz, opts.f0Hz, opts.angleCorrectionRad) / 10;
  const floorCms = cms(envelopeFloorHz(opts.wallFilterHz ?? 25, prf, opts.fftSize) + 1e-9 * binHz);
  const stepCms = cms(binHz);
  return floorCms >= 0 && stepCms > 0 && Number.isFinite(floorCms + stepCms)
    ? { floorCms, stepCms, pauseCeilingCms: cms(RENAL_PAUSE_CEILING_HZ) }
    : undefined;
}

export function measureObservedRenal(
  columns: readonly SpectralColumn[],
  beats: Beat[],
  opts: MeasureOptions,
  resolvedDirection?: 1 | -1,
): ObservedRenal | null {
  beats = acquiredBeats(columns, beats);
  const spectrum = smoothedSpectrum(columns, opts.spectrumCache);
  const tr = observedSideTraces(spectrum, opts);
  if (tr.t.length < 10) return null;
  const at = (side: number[]) => tr.t.map((t, i) => ({ t, vScreen: side[i] }));
  const pos = at(medianFilter(tr.pos));
  const neg = at(medianFilter(tr.neg));
  const sdRatio = (side: { t: number; vScreen: number }[]) => {
    let s = 0;
    let d = 0;
    for (const b of beats) {
      const w = beatWindows(b);
      const sv = extreme(side, w.sWindow, (v) => v);
      const dv = extreme(side, w.dWindow, (v) => v);
      if (Number.isFinite(sv)) s += sv;
      if (Number.isFinite(dv)) d += dv;
    }
    return { s, d, total: s + d, ratio: s / Math.max(1e-6, d) };
  };
  const rp = sdRatio(pos);
  const rn = sdRatio(neg);
  const MIN_SIGNAL = 2 * Math.max(1, beats.length); // cm/s acumulados: por debajo, el lado está vacío
  let veinSign: 1 | -1;
  if (resolvedDirection) veinSign = resolvedDirection;
  else if (rp.total < MIN_SIGNAL) veinSign = -1;
  else if (rn.total < MIN_SIGNAL) veinSign = 1;
  else {
    const energy = sideEnergyDb(
      columns.filter((c) => beats.some((b) => c.t >= b.tR && c.t < b.tR + b.rr)),
      opts,
    );
    veinSign = Math.abs(energy.pos - energy.neg) >= SIDE_DOMINANCE_DB ? (energy.pos > energy.neg ? 1 : -1) : rp.ratio > rn.ratio ? -1 : 1;
  }
  const veinVelocity = veinSign === 1 ? tr.pos : tr.neg;
  const veinFlow = veinSign === 1 ? tr.posFlow : tr.negFlow;
  const weak = recoverRenalBand(spectrum, opts, veinSign, veinVelocity, veinFlow, false);
  // La calidad no cuenta lo que tapa la arteria: una toma en que la vena casi no se ve sigue llevando su aviso.
  const veinSeenAt = new Map(tr.t.map((t, i) => [t, veinFlow[i]]));
  const vein =
    recoverRenalBand(spectrum, opts, veinSign, veinVelocity, veinFlow, true) || weak
      ? at(medianFilter(veinVelocity))
      : veinSign === 1
        ? pos
        : neg;
  const anterogradeSign = (opts.invert ? -1 : 1) * veinSign;
  const trace: ObservedTracePoint[] = vein.map((p) => ({ t: p.t, vScreen: p.vScreen * veinSign * (opts.invert ? -1 : 1), powerDb: 0 }));
  const sList: number[] = [];
  const dList: number[] = [];
  const measured: Beat[] = [];
  for (const b of beats) {
    const w = beatWindows(b);
    const s = extreme(vein, w.sWindow, (v) => v);
    const d = extreme(vein, w.dWindow, (v) => v);
    if (Number.isNaN(s) || Number.isNaN(d)) continue;
    sList.push(s);
    dList.push(d);
    measured.push(b);
  }
  if (!sList.length) return null;
  const sPeak = median(sList);
  const dPeak = median(dList);
  // «Sin flujo» es lo que cae en la banda del filtro de pared: el mismo corte en Hz, así que el patrón
  // no cambia con la corrección angular ni con la PRF.
  const floorCms = renalFloorCms(columns, opts);
  const baseline = Math.max(floorCms, RENAL_INTERRUPTION_FRACTION * Math.max(sPeak, dPeak));
  // Mínimo exacto de la traza (el cuantil robusto descartaba ~26 ms por latido, lo justo para esconder
  // una pausa real), pero solo de columnas creíbles: si la traza cae a la línea de base con sangre en
  // el lado de la vena (la misma prueba de presencia que la calidad), es el detector el que se hunde
  // (a PRF ≤ 2600 Hz, en el pico de la vena, 3–6 columnas con +20 dB), no una pausa.
  // …y sostenido al menos RENAL_GAP_MIN_S, la pausa que cuenta la verdad (decisión 94): con la envolvente unilateral, a
  // PRF alta una columna suelta sin flujo (el clutter de enfrente tapaba la base de la vena) hacía «bifásico» al sano
  const credibleSeries = vein.map((p, i) => ({
    t: p.t,
    v: p.vScreen > baseline || !veinFlow[i] ? p.vScreen : Number.NaN,
  }));
  const minimaTrace = credibleSeries.map((p) => ({ t: p.t, vScreen: p.v * anterogradeSign }));
  const minList: number[] = [];
  const marks: CaptureMark[] = [];
  for (const [i, b] of measured.entries()) {
    const w = beatWindows(b);
    mark(marks, trace, w.sWindow, sList[i], anterogradeSign, 'S');
    mark(marks, trace, w.dWindow, dList[i], anterogradeSign, 'D');
    const mn = resolvableMinimumFinite(credibleSeries, [b.tR, b.tR + b.rr], RENAL_GAP_MIN_S);
    if (!Number.isFinite(mn)) continue;
    minList.push(mn);
    mark(marks, minimaTrace, [b.tR, b.tR + b.rr], mn, anterogradeSign, 'mín');
  }
  const vMin = minList.length ? median(minList) : Number.NaN;
  // la S junto al suelo de su banda no decide el patrón por debajo de lo que resuelve el espectro (decisión 447)
  const resolution = renalSResolution(columns, opts);
  const pattern = renalPatternFromPeaks(sPeak, dPeak, vMin, floorCms, resolution);
  const showS = pattern === 'biphasic' || pattern === 'systolic-only' || pattern === 'continuous';
  return {
    kind: 'renal',
    // la arteria vecina siempre da señal: la calidad se juzga en el lado de la vena
    // …y la vena monofásica solo lleva flujo en diástole: el latido vale si la sangre cubre su ventana
    // diastólica y se repite igual en todos (C10)
    quality: qualityOf(
      spectrum,
      beats,
      opts,
      veinSign === 1 ? 'pos' : 'neg',
      undefined,
      (b) => beatWindows(b).dWindow,
      (c) => veinSeenAt.get(c.t) === true,
    ),
    sPeak,
    dPeak,
    vMin,
    pattern,
    beats: sList.length,
    measuredBeats: measured,
    // La mediana no garantiza una S resuelta en cada latido. Conservar el máximo numérico incluso sin marca.
    marks: marks.filter((m) => m.label !== 'S' || (showS && resolution && renalSResolved(Math.abs(m.vScreen), resolution))),
    anterogradeSign,
    trace,
    flowDetected: veinFlow,
    resolution,
  };
}
