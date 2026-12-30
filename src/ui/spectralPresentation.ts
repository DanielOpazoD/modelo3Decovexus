import type { SpectralColumn } from '../doppler/spectral';

export interface SpectralPresentation {
  gainDb: number;
  dynamicRangeDb: number;
}
export const VENOUS_PW_PRESENTATION: readonly SpectralPresentation[] = [
  { gainDb: 0, dynamicRangeDb: 45 },
  { gainDb: 15, dynamicRangeDb: 25 },
  { gainDb: 9, dynamicRangeDb: 30 },
];
const cache = new WeakMap<SpectralColumn, { before: Float32Array | undefined; after: Float32Array | undefined; db: Float32Array }>();
/** Short symmetric power averaging, not envelope filling. No frequency bins or timestamps move. */
export function presentationPower(columns: readonly SpectralColumn[], index: number, hopSamples = 16): Float32Array {
  const c = columns[index],
    hop = hopSamples / c.prfHz;
  const adjacent = (n: SpectralColumn | undefined) =>
    n && n.prfHz === c.prfHz && n.powerDb.length === c.powerDb.length && Math.abs(n.t - c.t) <= hop * 1.01 ? n : undefined;
  const before = adjacent(columns[index - 1]),
    after = adjacent(columns[index + 1]);
  const old = cache.get(c);
  if (old && old.before === before?.powerDb && old.after === after?.powerDb) return old.db;
  const db = Float32Array.from(
    c.powerDb,
    (v, k) =>
      10 * Math.log10(0.5 * 10 ** (v / 10) + 0.25 * 10 ** ((before?.powerDb[k] ?? v) / 10) + 0.25 * 10 ** ((after?.powerDb[k] ?? v) / 10)),
  );
  cache.set(c, { before: before?.powerDb, after: after?.powerDb, db });
  return db;
}
/**
 * What the live console paints: power averaged with the previous column and the two neighbouring bins. One 128-point FFT has zeros of its
 * own, which showed as black dots all over the wave (decision 557). Only the past is used: a live column is painted once, before the next
 * one exists. Measurement, audio and IQ keep the unsmoothed columns.
 */
export function consolePower(c: SpectralColumn, before: SpectralColumn | undefined, stepS: number): Float32Array {
  const b = before?.prfHz === c.prfHz && c.t - before.t < 1.5 * stepS ? before : c;
  const p = c.powerDb.map((db, k) => 10 ** (db / 10) + 10 ** (b.powerDb[k] / 10)),
    n = p.length;
  return p.map((v, k) => 10 * Math.log10(0.25 * v + 0.125 * (p[(k + n - 1) % n] + p[(k + 1) % n])));
}
/** Digital display gain and logarithmic range; source power and measurements remain unchanged. */
export function spectralGrey(db: number, p: SpectralPresentation): number {
  return Math.round(255 * Math.max(0, Math.min(1, (db + p.gainDb + 7 + p.dynamicRangeDb) / p.dynamicRangeDb)) ** 1.4);
}

/**
 * Consola PW en vivo y congelada, tras normalizar a 128 muestras (614).
 * Un nivel/dB cerca del ruido de Hann conserva los bordes tenues. A partir de
 * unos 3 dB sobre el ruido, 12 niveles/dB para separar la banda débil y 4 para
 * los ecos intensos sin adelantar la saturación.
 */
export function consoleGrey(db: number): number {
  const weak = Math.max(db + 49, 12 * (db + 45));
  return Math.round(Math.max(0, Math.min(weak, 255 + 4 * (db + 7), 255)));
}
