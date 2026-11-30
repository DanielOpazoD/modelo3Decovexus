import type { AnatomyQuery } from '../anatomy/query';
import type { Vec3 } from '../core/vec3';
import type { PhysiologySample } from '../physiology/engine';
import { SampleVolumeIQ, type GateGeometry } from './sampleVolume';
import {
  contiguousSpectralColumns,
  DEFAULT_SPECTRAL_FFT_SIZE,
  SPECTRAL_CAPTURE_SECONDS,
  SpectralProcessor,
  WALL_SETTLE_S,
  type SpectralColumn,
} from './spectral';
import type { MeasureOptions } from './spectralMeasure';
import { effectiveWallFilterCutoff, WallFilter } from './wallFilter';

/** Audio y espectro consumen la misma IQ; el núcleo no conoce Web Audio. */
export interface AudioSink {
  pushIQ(re: Float32Array, im: Float32Array, n: number, prfHz: number): void;
  reset(): void;
}

export const SILENT_AUDIO: AudioSink = { pushIQ: () => undefined, reset: () => undefined };
export type PwProcessing = Readonly<Required<Pick<MeasureOptions, 'f0Hz' | 'gainDb' | 'wallFilterHz'>> & { prfHz: number }>;
export type PwAcquiredEquipment = Readonly<PwProcessing & Pick<MeasureOptions, 'fftSize'>>;
export type PwPresentation = Readonly<Pick<MeasureOptions, 'angleCorrectionRad' | 'invert'>>;
export type PwCaptureSource =
  | { readonly kind: 'waiting'; readonly revision: number; readonly reason: 'samples' | 'settling' }
  | {
      readonly kind: 'ready';
      readonly revision: number;
      readonly acquiredEquipment: PwAcquiredEquipment;
      readonly columns: readonly SpectralColumn[];
    };

type CaptureCut = { kind: 'none' } | { kind: 'pending' } | { kind: 'after'; t: number };

/** A PRF baja, 128 pulsos pueden integrar más de 200 ms y mezclar las dos laderas de un valle. */
const MAX_PW_WINDOW_S = 0.11;
function pwFftSize(prfHz: number): number {
  const pulses = prfHz * MAX_PW_WINDOW_S;
  if (pulses >= DEFAULT_SPECTRAL_FFT_SIZE) return DEFAULT_SPECTRAL_FFT_SIZE;
  return pulses >= 64 ? 64 : 32;
}

/** Volumen de muestra → IQ → filtro de pared → espectrograma y audio. */
export class PwDopplerChain {
  readonly sampleVolume: SampleVolumeIQ;
  readonly wallFilter: WallFilter;
  readonly audio: AudioSink;
  readonly #maxColumns: number | undefined;
  #spectral: SpectralProcessor;
  #iqRe = new Float32Array(4096);
  #iqIm = new Float32Array(4096);
  #cursor = 0;
  #pending = 0;
  #prfHz = 2600;
  #processing: PwProcessing | null = null;
  #currentRevision = 0;
  #hadIq = false;
  #captureCut: CaptureCut = { kind: 'none' };

  constructor(anatomy: AnatomyQuery, seed: number, audio: AudioSink = SILENT_AUDIO, history: { maxColumns?: number } = {}) {
    this.sampleVolume = new SampleVolumeIQ(anatomy, seed);
    this.wallFilter = new WallFilter(25, this.#prfHz);
    this.#maxColumns = history.maxColumns;
    this.#spectral = new SpectralProcessor(history);
    this.audio = audio;
  }

  get spectral(): SpectralProcessor {
    return this.#spectral;
  }

  get revision(): number {
    return this.#currentRevision;
  }

  /** Adopta equipo efectivo incluso sin avanzar el reloj; una petición equivalente no invalida. */
  configure(next: PwProcessing): void {
    const { prfHz, f0Hz, gainDb, wallFilterHz } = next;
    if (![prfHz, f0Hz, gainDb, wallFilterHz].every(Number.isFinite) || prfHz <= 0 || f0Hz <= 0)
      throw new RangeError('Invalid PW acquisition settings');
    const cutoffHz = effectiveWallFilterCutoff(wallFilterHz, prfHz);
    const previous = this.#processing;
    if (previous) {
      if (previous.prfHz === prfHz && previous.f0Hz === f0Hz && previous.gainDb === gainDb && previous.wallFilterHz === cutoffHz) return;
      this.#discard();
    }
    const fftSize = pwFftSize(prfHz);
    if (fftSize !== this.#spectral.fftSize)
      this.#spectral = new SpectralProcessor({ fftSize, hop: fftSize / 8, maxColumns: this.#maxColumns });
    this.#processing = Object.freeze({ prfHz, f0Hz, gainDb, wallFilterHz: cutoffHz });
    this.#prfHz = prfHz;
    this.wallFilter.design(cutoffHz, prfHz);
    this.sampleVolume.setEquipment({ prfHz, f0Hz, gain: Math.pow(10, gainDb / 20) });
  }

  /** Configura equipo y prepara un lote de generación desde `tStart`. */
  begin(prfHz: number, f0Hz: number, gainDb: number, wallFilterHz: number, tStart: number): void {
    this.configure({ prfHz, f0Hz, gainDb, wallFilterHz });
    if (this.#spectral.sync(tStart, prfHz)) {
      this.#discard();
      this.#spectral.sync(tStart, prfHz);
    }
    this.#cursor = 0;
  }

  setGate(g: GateGeometry, s: PhysiologySample): void {
    this.sampleVolume.setGate(g, s);
  }

  /** Genera las muestras IQ correspondientes a un paso fisiológico de `dt` s. */
  step(s: PhysiologySample, probeVelocity: Vec3, dt: number): void {
    this.#pending += this.#prfHz * dt;
    const n = Math.floor(this.#pending);
    this.#pending -= n;
    if (n === 0) return;
    if (this.#cursor + n > this.#iqRe.length) {
      const re = new Float32Array(this.#iqRe.length * 2);
      re.set(this.#iqRe);
      this.#iqRe = re;
      const im = new Float32Array(this.#iqIm.length * 2);
      im.set(this.#iqIm);
      this.#iqIm = im;
    }
    this.sampleVolume.generate(s, probeVelocity, n, this.#iqRe, this.#iqIm, this.#cursor, this.#pending);
    this.#cursor += n;
    this.#hadIq = true;
  }

  /** Filtra, espectraliza y envía a audio el lote acumulado. */
  flush(): void {
    if (this.#cursor === 0) return;
    this.wallFilter.process(this.#iqRe, this.#iqIm, this.#cursor);
    const firstCenter = this.#spectral.push(this.#iqRe, this.#iqIm, this.#cursor);
    if (this.#captureCut.kind === 'pending' && firstCenter !== null) this.#captureCut = { kind: 'after', t: firstCenter + WALL_SETTLE_S };
    this.audio.pushIQ(this.#iqRe, this.#iqIm, this.#cursor, this.#prfHz);
    this.#cursor = 0;
  }

  /** Fuente síncrona del clic: señal elegible y sus ajustes adquiridos, nunca mandos ajenos. */
  readCapture(after = -Infinity): PwCaptureSource {
    if (!this.#processing || !this.#spectral.columns.length) return { kind: 'waiting', revision: this.revision, reason: 'samples' };
    const cut = this.#captureCut;
    const start = cut.kind === 'after' ? Math.max(after, cut.t) : after;
    const columns = start === -Infinity ? this.#spectral.columns.slice() : this.#spectral.columns.filter((c) => c.t > start);
    if (cut.kind === 'pending' || !columns.length) return { kind: 'waiting', revision: this.revision, reason: 'settling' };
    return { kind: 'ready', revision: this.revision, acquiredEquipment: { ...this.#processing, fftSize: this.#spectral.fftSize }, columns };
  }

  /** Tramo continuo disponible para el contador. No lee potencia ni copia el historial. */
  captureSpan(after: number, now: number): [number, number] | null {
    const columns = this.#spectral.columns;
    const cut = this.#captureCut;
    if (!this.#processing || !columns.length || cut.kind === 'pending') return null;
    let i = columns.length - 1;
    while (i >= 0 && columns[i].t > now) i--;
    if (i < 0) return null;
    const last = columns[i].t;
    let start = Math.max(after, now - SPECTRAL_CAPTURE_SECONDS, cut.kind === 'after' ? cut.t : -Infinity);
    while (i > 0 && columns[i - 1].t >= start) {
      if (!contiguousSpectralColumns(columns[i - 1], columns[i])) {
        start = Math.max(start, columns[i].t + WALL_SETTLE_S);
        break;
      }
      i--;
    }
    start = Math.max(start, columns[i].t);
    return start < last ? [start, last] : null;
  }

  #discard(settle = this.#hadIq || this.#captureCut.kind !== 'none'): void {
    this.#spectral.reset();
    this.wallFilter.reset();
    this.audio.reset();
    this.#cursor = 0;
    this.#pending = 0;
    this.#hadIq = false;
    this.#captureCut = settle ? { kind: 'pending' } : { kind: 'none' };
    this.#currentRevision++;
  }

  reset(): void {
    this.#discard(false);
    this.#processing = null;
  }
}
