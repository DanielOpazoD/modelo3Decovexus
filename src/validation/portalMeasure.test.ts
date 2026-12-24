import { describe, expect, it } from 'vitest';
import type { PwCaptureSource } from '../doppler/pwChain';
import { captureColumns, captureProtocolVessel, WALL_SETTLE_S } from '../doppler/capture';
import { assessQuality, outerBandExcessDb, qualityText } from '../doppler/measureQuality';
import { receiverNoiseDb } from '../doppler/sampleVolume';
import { halfPlaneEnvelopeHz, type SpectralColumn } from '../doppler/spectral';
import { measureObservedPortal } from '../doppler/spectralMeasure';
import { dominantGateSystem, wrongGateVessel, type GateVesselSample } from '../doppler/vesselIdentity';
import type { Beat } from '../physiology/rhythm';
import { captureOverlay, spectrumRowOf } from '../ui/captureOverlay';
import { median } from '../core/series';
import { prfFromNyquistCms } from '../core/units';
import { classifyPortal } from '../vexus/classification';

/**
 * Medición de la porta y captura (decisión 94) con espectros sintéticos: ruido del receptor (periodograma exponencial)
 * y una banda portal débil (+15 dB) que late, con lo que la hundía en la cadena del alumno: clutter simétrico junto a la
 * línea de base, un bin de ruido suelto junto a ella y columnas sin banda (caída de señal).
 */
const N = 128;
const PRF = 2600;
const DT = 16 / PRF;
const DF = PRF / N;
const NOISE_DB = -48;
const beats: Beat[] = Array.from(
  { length: 6 },
  (_, i) =>
    ({
      tR: 0.4 + i * 0.8,
      rr: 0.8,
      tX: 0.56 + i * 0.8,
      tV: 0.75 + i * 0.8,
      tY: 0.86 + i * 0.8,
      tAtrialContraction: 0.29 + i * 0.8,
      systoleScale: 1,
    }) as Beat,
);

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/** Potencia de ruido de un bin: exponencial (periodograma) alrededor de NOISE_DB. */
const noise = (r: () => number, db = NOISE_DB) => db + 10 * Math.log10(-Math.log(Math.max(1e-9, r())));

interface Synth {
  /**
   * Bin más alto de la banda en t, hacia la sonda si `sign` = 1 (negativo: en el otro semiplano). La banda ocupa los 10 bins de
   * debajo: el tronco portal muestreado en su centro no llega a la línea de base (flujo casi en pistón, 5–20 cm/s).
   */
  top: (t: number) => number;
  sign?: 1 | -1;
  snrDb?: number;
  clutter?: boolean;
  dropouts?: boolean;
  nearBaselineNoise?: boolean;
  noiseDb?: number;
  /** PRF del espectro (por defecto, la de ±40 cm/s); las columnas siguen cada 16 muestras. */
  prfHz?: number;
}

function portalColumns(o: Synth, seed = 3): SpectralColumn[] {
  const r = rng(seed);
  const out: SpectralColumn[] = [];
  const half = N / 2;
  const prfHz = o.prfHz ?? PRF;
  for (let t = 0; t < 5.4; t += 16 / prfHz) {
    const p = new Float32Array(N);
    for (let k = 0; k < N; k++) p[k] = noise(r, o.noiseDb);
    const drop = o.dropouts && r() < 0.12;
    if (!drop) {
      const top = Math.round(o.top(t));
      for (let j = Math.max(3, Math.abs(top) - 10); j <= Math.abs(top); j++) {
        const k = half + (o.sign ?? 1) * Math.sign(top) * j;
        p[k] = 10 * Math.log10(Math.pow(10, p[k] / 10) + Math.pow(10, (NOISE_DB + (o.snrDb ?? 15)) / 10) * -Math.log(Math.max(1e-9, r())));
      }
    }
    // clutter simétrico junto a la base (tejido que late, transitorio del filtro de pared) en un 30 % de las columnas
    if (o.clutter && r() < 0.3) for (let j = 2; j <= 5; j++) p[half + j] = p[half - j] = NOISE_DB + 25;
    if (o.nearBaselineNoise) p[half + 3] = NOISE_DB + 14;
    out.push({ t, prfHz, powerDb: p });
  }
  return out;
}

/** La porta del caso: envolvente 13 → 20 bins (PF de la envolvente 35 %) con un latido de 0,8 s. */
const pulsatile = (t: number) => 16.5 + 3.5 * Math.sin((2 * Math.PI * (t - 0.4)) / 0.8);
const opts = { f0Hz: 2.5e6, angleCorrectionRad: 0, invert: false, fftSize: N, wallFilterHz: 25 };

const source = (columns: SpectralColumn[]): PwCaptureSource => ({
  kind: 'ready',
  revision: 0,
  columns,
  acquiredEquipment: { f0Hz: opts.f0Hz, wallFilterHz: opts.wallFilterHz, fftSize: N, prfHz: PRF, gainDb: NOISE_DB - receiverNoiseDb(0, N) },
});

describe('Envolvente de semiplano fijo (decisión 94)', () => {
  it('ignora el clutter simétrico y el bin suelto junto a la línea de base', () => {
    const col = portalColumns({ top: () => 20, clutter: true, nearBaselineNoise: true, snrDb: 25 }, 7)[5];
    col.powerDb.set([NOISE_DB + 25, NOISE_DB + 25], N / 2 - 3); // clutter también al otro lado
    const f = halfPlaneEnvelopeHz(col, N, NOISE_DB, 1, 62.5);
    expect(f / DF).toBeGreaterThan(16);
    expect(f / DF).toBeLessThanOrEqual(21);
  });

  it('una columna solo de clutter simétrico no tiene flujo en ningún semiplano', () => {
    const p = new Float32Array(N).fill(NOISE_DB);
    for (let j = 2; j <= 6; j++) p[N / 2 + j] = p[N / 2 - j] = NOISE_DB + 30;
    const col = { t: 0, prfHz: PRF, powerDb: p };
    expect(halfPlaneEnvelopeHz(col, N, NOISE_DB, 1, 62.5)).toBeNaN();
    expect(halfPlaneEnvelopeHz(col, N, NOISE_DB, -1, 62.5)).toBeNaN();
  });
});

describe('PF portal sobre un espectro débil (decisión 94)', () => {
  const clean = measureObservedPortal(portalColumns({ top: pulsatile, snrDb: 40 }), beats, opts)!;

  it('la referencia limpia da la PF de la envolvente', () => {
    expect(clean.quality.issue).toBeNull();
    expect(clean.pulsatilityFraction).toBeGreaterThan(28);
    expect(clean.pulsatilityFraction).toBeLessThan(40);
    expect(clean.pulsatilityByBeat).toHaveLength(clean.measuredBeats.length);
    expect(median(clean.pulsatilityByBeat)).toBe(clean.pulsatilityFraction);
  });

  it('conserva la PF de cada latido observado en el mismo orden, sin sustituirla por una cifra global', () => {
    const fractions = [0.2, 0.4, 0.6, 0.2, 0.4, 0.6];
    const columns = portalColumns({
      snrDb: 40,
      top: (t) => {
        const index = Math.max(0, Math.min(5, Math.floor((t - 0.4) / 0.8)));
        const phase = (t - 0.4 - index * 0.8) / 0.8;
        return 25 * (1 - (fractions[index] * (1 - Math.cos(2 * Math.PI * phase))) / 2);
      },
    });
    const m = measureObservedPortal(columns, beats, opts)!;
    expect(m.quality.issue).toBeNull();
    expect(m.pulsatilityByBeat).toHaveLength(6);
    for (const [i, value] of m.pulsatilityByBeat.entries()) expect(Math.abs(value - fractions[i] * 100)).toBeLessThan(6);
    expect(m.pulsatilityFraction).toBe(median(m.pulsatilityByBeat));
    const inverted = measureObservedPortal(columns, beats, { ...opts, invert: true })!;
    expect(inverted.pulsatilityByBeat).toEqual(m.pulsatilityByBeat);
  });

  it('con clutter, un bin de ruido junto a la base y caídas de señal, la PF sigue a la limpia', () => {
    const m = measureObservedPortal(
      portalColumns({ top: pulsatile, clutter: true, dropouts: true, nearBaselineNoise: true }),
      beats,
      opts,
    )!;
    expect(m.quality.issue).toBeNull();
    // antes (semiplano dominante por columna, hueco = 0): Vmín 0 o negativa y PF ≥ 100 %
    expect(m.vMin).toBeGreaterThan(0.5 * clean.vMin);
    expect(Math.abs(m.pulsatilityFraction - clean.pulsatilityFraction)).toBeLessThan(8);
    // el trazado a la vista: una Vmáx y una Vmín por latido medido, dentro de su latido
    expect(m.marks.filter((k) => k.label === 'Vmáx')).toHaveLength(m.measuredBeats.length);
    for (const k of m.marks) expect(m.measuredBeats.some((b) => k.t >= b.tR && k.t <= b.tR + b.rr)).toBe(true);
  });

  it('el mismo flujo alejándose de la sonda (o invertido en pantalla) da la misma PF', () => {
    const away = measureObservedPortal(portalColumns({ top: pulsatile, sign: -1, clutter: true }), beats, opts)!;
    const inv = measureObservedPortal(portalColumns({ top: pulsatile, clutter: true }), beats, { ...opts, invert: true })!;
    const ref = measureObservedPortal(portalColumns({ top: pulsatile, clutter: true }), beats, opts)!;
    expect(away.anterogradeSign).toBe(-1);
    expect(inv.anterogradeSign).toBe(-1);
    expect(Math.abs(away.pulsatilityFraction - ref.pulsatilityFraction)).toBeLessThan(6);
    expect(inv.pulsatilityFraction).toBeCloseTo(ref.pulsatilityFraction, 6);
  });

  it('una porta que se invierte parte del ciclo se lee negativa ahí: PF > 100 %', () => {
    // hepatófuga 0,25 s de cada latido: la envolvente pasa al otro semiplano
    const r = rng(11);
    const cols = portalColumns({ top: () => 16 }).map((c) => {
      const ph = (((c.t - 0.4) % 0.8) + 0.8) % 0.8;
      if (ph < 0.25) {
        const p = new Float32Array(N);
        for (let k = 0; k < N; k++) p[k] = noise(r);
        for (let j = 3; j <= 9; j++) p[N / 2 - j] = NOISE_DB + 15;
        return { ...c, powerDb: p };
      }
      return c;
    });
    const m = measureObservedPortal(cols, beats, opts)!;
    expect(m.vMin).toBeLessThan(0);
    expect(m.pulsatilityFraction).toBeGreaterThan(100);
    expect(m.quality.issue).toBeNull();
  });
});

describe('Deriva de la envolvente portal frente al ciclo cardíaco', () => {
  it.each([1, -1] as const)('una rampa lenta no se acepta como pulsatilidad cardíaca (signo %i)', (sign) => {
    const cols = portalColumns({ top: (t) => 13 + 5 * t, sign, snrDb: 40 });
    const m = measureObservedPortal(cols, beats, opts)!;
    expect(m.quality.issue).toBe('inconsistent');
    expect(m.measuredBeats).toHaveLength(beats.length);
    expect(m.trace).toHaveLength(cols.length);
  });

  it('la deriva que explica más que la tolerancia de la PF no se acepta aunque no domine en casi ningún latido', () => {
    // Revisión r3 de la decisión 294: la porta respirando, con la puerta barriendo la luz. Onda cardíaca pequeña y un vaivén
    // lento: la PF por latido sale ≈ 30 % siendo la cardíaca ≈ 8 %, y la deriva no llega a dominar en 3 de los 4 latidos.
    const breathing = (t: number) => 30 + 1.2 * Math.sin((2 * Math.PI * (t - 0.4)) / 0.8) + 7 * Math.sin((2 * Math.PI * t) / 3.2);
    const m = measureObservedPortal(portalColumns({ top: breathing, snrDb: 40 }), beats, opts)!;
    expect(m.pulsatilityFraction).toBeGreaterThan(18);
    expect(m.quality.issue).toBe('inconsistent');
  });

  it('conserva latidos de amplitud distinta que vuelven a la misma fase: la variabilidad de la FA no es deriva', () => {
    const amplitude = [4, 11, 7, 13, 5, 9];
    const top = (t: number) => {
      const i = Math.max(0, Math.min(5, Math.floor((t - 0.4) / 0.8)));
      return 30 + amplitude[i] * Math.sin((2 * Math.PI * (t - 0.4)) / 0.8);
    };
    const m = measureObservedPortal(portalColumns({ top, snrDb: 40 }), beats, opts)!;
    expect(m.pulsatilityFraction).toBeGreaterThan(20);
    expect(m.quality.issue).toBeNull();
  });

  it('conserva un flujo casi constante: el ruido de cuantización no demuestra deriva', () => {
    const m = measureObservedPortal(portalColumns({ top: () => 20, snrDb: 40 }), beats, opts)!;
    expect(m.quality.issue).toBeNull();
  });

  it('conserva una rampa que se repite en cada ciclo: sus fases equivalentes tienen el mismo nivel', () => {
    const top = (t: number) => 16 + (8 * ((((t - 0.4) % 0.8) + 0.8) % 0.8)) / 0.8;
    const m = measureObservedPortal(portalColumns({ top, snrDb: 40 }), beats, opts)!;
    expect(m.quality.issue).toBeNull();
  });

  it('conserva una onda cardíaca repetible pese a una deriva pequeña', () => {
    const cols = portalColumns({ top: (t) => pulsatile(t) + 0.2 * t, snrDb: 40 });
    expect(measureObservedPortal(cols, beats, opts)!.quality.issue).toBeNull();
  });
});

describe('La porta que la escala o el filtro de pared no dejan medir (revisión de la decisión 94)', () => {
  it('el pico que llega al Nyquist se recorta: aliasing, no una PF baja', () => {
    // envolvente hasta 58 de 64 bins (0,9 del Nyquist) en el pico del latido
    const m = measureObservedPortal(
      portalColumns({ top: (t) => 50 + 8 * Math.sin((2 * Math.PI * (t - 0.4)) / 0.8), snrDb: 25 }),
      beats,
      opts,
    )!;
    expect(m.quality.issue).toBe('aliasing');
  });

  it('el pico plegado al otro lado no es una porta hepatófuga: aliasing', () => {
    const r = rng(13);
    const cols = portalColumns({ top: pulsatile, snrDb: 25 }).map((c) => {
      const ph = (((c.t - 0.4) % 0.8) + 0.8) % 0.8;
      if (ph > 0.15) return c;
      // en el pico, la banda aparece junto a −Nyquist (bins 52–62 del lado contrario) y deja el suyo vacío
      const p = new Float32Array(N);
      for (let k = 0; k < N; k++) p[k] = noise(r);
      for (let j = 52; j <= 62; j++) p[N / 2 - j] = NOISE_DB + 25;
      return { ...c, powerDb: p };
    });
    expect(measureObservedPortal(cols, beats, opts)!.quality.issue).toBe('aliasing');
  });

  it('con el filtro de pared alto el valle cae en su banda: no medible, no una PF menor', () => {
    // valle a 9 bins (≈ 180 Hz) con el filtro a 150 Hz: la transición del filtro (×1,5) llega a 225 Hz
    const cols = portalColumns({ top: (t) => 14 + 5 * Math.sin((2 * Math.PI * (t - 0.4)) / 0.8), snrDb: 25 });
    const high = measureObservedPortal(cols, beats, { ...opts, wallFilterHz: 150 })!;
    expect(high.quality.issue).toBe('wall-filter');
    expect(high.pulsatilityLowerBound).toBeUndefined();
    expect(qualityText(high.quality)).toBe('no medible: el valle cae en el filtro de pared (baja el filtro de pared)');
    expect(measureObservedPortal(cols, beats, opts)!.quality.issue).toBeNull();
  });

  it.each([10, 20])('con el filtro a %i Hz y una PF que no llega a grave, «filtro de pared» no ordena bajar el filtro', (wallFilterHz) => {
    // porta lenta (Vmáx 8 bins, 5 cm/s) con el valle en la línea de base: la PF medida (~50 %) no garantiza la clase, y el
    // suelo de la traza lo fijan el margen del filtro y la rejilla de la FFT, que el mando ya no baja
    const cols = portalColumns({ top: (t) => 4 * (1 + Math.cos((2 * Math.PI * (t - 0.4)) / 0.8)), snrDb: 25 });
    const m = measureObservedPortal(cols, beats, { ...opts, wallFilterHz })!;
    expect(m.quality.issue).toBe('wall-filter');
    expect(m.quality.wallFilterLow).toBe(true);
    expect(qualityText(m.quality)).not.toContain('baja el');
    expect(qualityText(m.quality)).toContain('repite la captura');
  });

  it.each([10, 20])(
    'con el valle en la línea de base y el filtro a %i Hz, una PF ya grave no es «no medible»: es una cota inferior',
    (wallFilterHz) => {
      // PF verdadera 100 % (Vmáx 32 bins, 20 cm/s; valle a 0): el margen del filtro y la rejilla de la FFT (~2,5 cm/s) se comen
      // el valle aunque el filtro esté al mínimo del mando; Vmín se sobreestima, así que la PF real es mayor que la medida.
      // A 10 y a 20 Hz la envolvente empieza en el mismo bin: el veredicto no depende de cuál (antes, a 10 Hz, una salía exacta)
      const top = (t: number) => 16 * (1 + Math.cos((2 * Math.PI * (t - 0.4)) / 0.8));
      const ms = [3, 7, 11].map((seed) =>
        measureObservedPortal(portalColumns({ top, snrDb: 25 }, seed), beats, { ...opts, wallFilterHz })!,
      );
      for (const m of ms) {
        expect(m.quality.issue).toBeNull();
        expect(classifyPortal(m.pulsatilityFraction)).toBe('severe');
        expect(m.pulsatilityFraction).toBeLessThanOrEqual(103);
      }
      // todas lo dicen: la PF real es mayor que la medida
      for (const m of ms) {
        expect(m.pulsatilityLowerBound).toBe(true);
        expect(m.pulsatilityFraction).toBeGreaterThanOrEqual(60);
      }
    },
  );

  it.each([10, 20])(
    'con la banda débil de una porta profunda y el filtro a %i Hz, el valle en la línea de base sigue siendo una cota',
    (wallFilterHz) => {
      // la misma porta (PF verdadera 100 %) a +12–15 dB, como el tronco portal de la cadena del alumno: la envolvente pierde la
      // banda que se estrecha antes de su primer bin y la traza suavizada (60 ms) deja los dos bordes del hueco 1–3 cm/s sobre el
      // suelo. Antes salía exacta a 77–82 % (en la cadena, el grave tras +150 mL: 81–84 % con la verdad en 100–104 %)
      const top = (t: number) => 16 * (1 + Math.cos((2 * Math.PI * (t - 0.4)) / 0.8));
      for (const snrDb of [12, 15])
        for (const seed of [3, 7, 11]) {
          const m = measureObservedPortal(portalColumns({ top, snrDb }, seed), beats, { ...opts, wallFilterHz })!;
          expect(m.quality.issue).toBeNull();
          expect(m.pulsatilityLowerBound).toBe(true);
          expect(m.pulsatilityFraction).toBeLessThanOrEqual(103);
        }
      // con la misma banda débil, un valle lejos del suelo sigue siendo una medida exacta
      const m = measureObservedPortal(portalColumns({ top: pulsatile, snrDb: 12 }), beats, { ...opts, wallFilterHz })!;
      expect(m.quality.issue).toBeNull();
      expect(m.pulsatilityLowerBound).toBeUndefined();
      // con la señal irregular (un latido sin sangre), esos bordes bajos no cambian el motivo: la IT respirando seguía «intermitente»
      const cols = portalColumns({ top, snrDb: 12 }, 3);
      for (const c of cols) if (c.t >= beats[2].tR && c.t < beats[2].tR + beats[2].rr) c.powerDb.fill(NOISE_DB);
      expect(measureObservedPortal(cols, beats, { ...opts, wallFilterHz })!.quality.issue).toBe('intermittent');
    },
  );

  it('con el valle sostenido en el primer bin de la envolvente, la medida es exacta con cualquier semilla, no según el redondeo', () => {
    // techo de 4 a 16 bins (PF de la envolvente 75 %) con el valle en el primer bin que mira la envolvente (`firstFlowBin`, 25 Hz):
    // la traza se sostiene en suelo + 1 bin, el valle más bajo que resuelve. Antes la media de la traza quedaba ±1e-14 a un lado
    // u otro del corte y la misma porta salía exacta (2 de 10 semillas) o «PF ≥ 68 %»
    const top = (t: number) => 4 + 12 * Math.max(0, Math.cos((2 * Math.PI * (t - 0.4)) / 0.8));
    for (let seed = 0; seed < 10; seed++) {
      const m = measureObservedPortal(portalColumns({ top, snrDb: 25 }, seed), beats, opts)!;
      expect(m.quality.issue).toBeNull();
      expect(m.pulsatilityLowerBound).toBeUndefined();
      expect(Math.abs(m.pulsatilityFraction - 75)).toBeLessThanOrEqual(10);
    }
  });

  it.each([10, 20])(
    'un valle en la línea de base que sale de golpe por encima de la banda, con el filtro a %i Hz, no es una PF exacta',
    (wallFilterHz) => {
      // PF verdadera 100 %: el techo baja despacio hasta 0 (55 % del ciclo), sigue en 0 hasta el 70 % y vuelve de golpe a una
      // fracción del pico. Solo el borde de entrada del hueco del valle cae en la banda: con los dos bordes obligatorios salía
      // exacta a 79 % a ±40 y, con la porta lenta (4 cm/s) a ±12, a 40–48 % (leve)
      const valley = (peak: number, jump: number) => (t: number) => {
        const ph = ((((t - 0.4) / 0.8) % 1) + 1) % 1;
        return ph < 0.55 ? peak * (1 - ph / 0.55) : ph < 0.7 ? 0 : peak * (jump + (1 - jump) * ((ph - 0.7) / 0.3));
      };
      for (const [prfHz, top, lowerBound] of [
        [PRF, valley(24, 0.5), true],
        [prfFromNyquistCms(12, opts.f0Hz), valley(21, 0.7), false],
      ] as const)
        for (const seed of [3, 7, 11]) {
          const m = measureObservedPortal(portalColumns({ top, snrDb: 25, prfHz }, seed), beats, { ...opts, wallFilterHz })!;
          // a ±40 todo latido pasa de grave: cota inferior; a ±12 no lo garantiza: no medible
          expect(m.quality.issue).toBe(lowerBound ? null : 'wall-filter');
          expect(m.pulsatilityLowerBound).toBe(lowerBound ? true : undefined);
          expect(m.pulsatilityFraction).toBeLessThanOrEqual(103);
        }
    },
  );

  it.each([10, 20])(
    'una porta a vaivén con la inversión resuelta y el filtro a %i Hz es una medida exacta, no una cota',
    (wallFilterHz) => {
      // el hueco del paso por cero tiene los dos bordes junto a la línea de base, con signo opuesto: no es el valle en el filtro.
      // Antes salía «PF ≥ 134 %» (verdad 133 %) y la interfaz añadía que la PF real es mayor
      for (const [mean, swing] of [
        [8, 16],
        [12, 18],
      ] as const)
        for (const snrDb of [15, 25])
          for (const seed of [3, 7, 11, 0, 5]) {
            const top = (t: number) => mean + swing * Math.cos((2 * Math.PI * (t - 0.4)) / 0.8);
            const m = measureObservedPortal(portalColumns({ top, snrDb }, seed), beats, { ...opts, wallFilterHz })!;
            expect(m.quality.issue).toBeNull();
            expect(m.vMin).toBeLessThan(0);
            expect(m.pulsatilityLowerBound).toBeUndefined();
            expect(Math.abs(m.pulsatilityFraction - (200 * swing) / (mean + swing))).toBeLessThanOrEqual(10);
          }
    },
  );

  it.each([0, 2, 5])('un latido sin traza en posición %i sigue contando para rechazar la captura', (lostIndex) => {
    const cols = portalColumns({ top: pulsatile, snrDb: 40 });
    const lost = beats[lostIndex];
    for (const c of cols) if (c.t >= lost.tR && c.t < lost.tR + lost.rr) c.powerDb.fill(NOISE_DB);
    const m = measureObservedPortal(cols, beats, opts)!;
    expect(m.measuredBeats).not.toContainEqual(lost);
    expect(m.measuredBeats.length).toBeGreaterThanOrEqual(3);
    expect(m.quality.beats).toBe(beats.length);
    expect(m.quality.validBeats).toBeLessThan(m.quality.beats);
    expect(m.quality.issue).toBe('intermittent');
  });

  it('una caída de señal junto a un resto suelto en el borde del filtro es intermitencia, no el filtro de pared', () => {
    // la porta sale de la puerta al respirar: el latido pierde la banda y entre dos huecos queda un resto débil en el borde
    // del filtro (sano, respiración tranquila, decisión 94). Un valle que cae en el filtro entra y sale por su banda.
    const cols = portalColumns({ top: pulsatile, snrDb: 40 });
    const b = beats[2];
    for (const c of cols) {
      const tau = c.t - b.tR;
      if (tau < 0.1 || tau >= 0.55) continue;
      c.powerDb.fill(NOISE_DB);
      if (tau >= 0.3 && tau < 0.34) for (let k = 3; k <= 4; k++) c.powerDb[N / 2 + k] = NOISE_DB + 25;
    }
    const m = measureObservedPortal(cols, beats, opts)!;
    // el latido se traza (se juzga su valle) pero le falta la sangre: antes, «baja el filtro de pared»
    expect(m.measuredBeats).toContainEqual(b);
    expect(m.quality.issue).toBe('intermittent');
  });

  it('el sentido del flujo se toma de los latidos medidos, no de lo que vio antes la puerta', () => {
    // los primeros 1,5 s la puerta veía un flujo fuerte alejándose (otro vaso); después, la porta hacia la sonda
    const other = portalColumns({ top: () => 44, sign: -1, snrDb: 35 }, 21);
    const portal = portalColumns({ top: pulsatile, snrDb: 25 }, 22);
    const cols = portal.map((c, i) => (c.t < 1.5 ? other[i] : c));
    const late = beats.filter((b) => b.tR > 1.5);
    const m = measureObservedPortal(cols, late, opts)!;
    expect(m.anterogradeSign).toBe(1);
    expect(m.vMax).toBeGreaterThan(0);
    expect(Number.isFinite(m.pulsatilityFraction)).toBe(true);
    expect(m.quality.issue).toBeNull();
  });
});

describe('Aliasing fuerte (decisión 94)', () => {
  const rx = receiverNoiseDb(0, N);
  it('el ruido del receptor de la cadena es el del espectrograma sin señal', () => {
    // 2σ²·Σw² con σ = 4·10⁻⁴ y la ventana de Hann de 128: −48,1 dB (el suelo de las capturas sin vaso: medido −48 ± 0,3)
    expect(rx).toBeCloseTo(-48.1, 1);
    expect(receiverNoiseDb(10, N) - rx).toBeCloseTo(10, 6);
  });

  it('la sangre plegada que llena la banda es aliasing, no «sin flujo»; el ruido solo sigue siendo «sin flujo»', () => {
    const r = rng(5);
    const filled: SpectralColumn[] = [];
    const empty: SpectralColumn[] = [];
    for (let t = 0; t < 5.4; t += DT) {
      filled.push({ t, prfHz: PRF, powerDb: Float32Array.from({ length: N }, () => noise(r, rx + 8)) });
      empty.push({ t, prfHz: PRF, powerDb: Float32Array.from({ length: N }, () => noise(r, rx)) });
    }
    const q = { wallFilterHz: 25, receiverNoiseDb: rx };
    expect(outerBandExcessDb(filled, rx)).toBeGreaterThan(5);
    expect(assessQuality(filled, beats, q).issue).toBe('aliasing');
    expect(assessQuality(filled, beats, { wallFilterHz: 25 }).issue).toBe('no-signal');
    expect(Math.abs(outerBandExcessDb(empty, rx))).toBeLessThan(1.5);
    expect(assessQuality(empty, beats, q).issue).toBe('no-signal');
  });
});

describe('Identidad del vaso de la puerta (decisión 94)', () => {
  const track = (vessels: GateVesselSample['vessels'], n = 50): GateVesselSample[] =>
    Array.from({ length: n }, (_, i) => ({ t: i * 0.1, vessels }));

  it('la sangre que domina la puerta decide el vaso; sin sangre no hay veredicto', () => {
    expect(dominantGateSystem(track({ pvTrunk: 0.3, hepaticArtery: 0.05 }), 0, 5)).toBe('portal');
    expect(dominantGateSystem(track({}), 0, 5)).toBeNull();
    expect(dominantGateSystem(track({ hvRight: 0.004 }), 0, 5)).toBeNull();
  });

  it('otra fila que la del vaso es «vaso equivocado»; la interlobar admite su arteria', () => {
    expect(wrongGateVessel('hepatic', track({ pvTrunk: 0.3 }), 0, 5)).toBe('portal');
    expect(wrongGateVessel('portal', track({ hvMiddle: 0.3 }), 0, 5)).toBe('hepaticVein');
    expect(wrongGateVessel('renal', track({ hvMiddle: 0.3 }), 0, 5)).toBe('hepaticVein');
    expect(wrongGateVessel('portal', track({ pvTrunk: 0.3 }), 0, 5)).toBeNull();
    expect(wrongGateVessel('renal', track({ interlobarArtery2: 0.2, interlobarVein2: 0.1 }), 0, 5)).toBeNull();
    // solo cuenta la ventana de la captura
    const moved = [...track({ hvRight: 0.3 }, 30), ...track({ pvTrunk: 0.3 }, 80).map((s) => ({ ...s, t: s.t + 3 }))];
    expect(wrongGateVessel('portal', moved, 3, 11)).toBeNull();
  });

  it('la captura sobre otro vaso se rechaza con un mensaje que dice dónde está la puerta', () => {
    const cols = portalColumns({ top: pulsatile, snrDb: 30 });
    const rhythm = { beatsBetween: (a: number, b: number) => beats.filter((x) => x.tR >= a && x.tR + x.rr <= b) };
    const tNow = cols[cols.length - 1].t;
    const hv = Array.from({ length: 200 }, (_, i) => ({ t: tNow - 6.9 + i * 0.03, vessels: { hvRight: 0.3 } }));
    const pv = hv.map((s) => ({ ...s, vessels: { pvTrunk: 0.3 } }));
    const wrong = captureProtocolVessel('portal', source(cols), rhythm, tNow, opts, hv)!;
    expect(wrong.quality.issue).toBe('wrong-vessel');
    expect(qualityText(wrong.quality)).toContain('vaso equivocado, la puerta está en una suprahepática');
    expect(captureProtocolVessel('portal', source(cols), rhythm, tNow, opts, pv)!.quality.issue).toBeNull();
  });

  it('sin latidos trazables, otro vaso en la puerta sigue siendo «vaso equivocado», no «no hay flujo»', () => {
    // solo ruido del receptor: la porta no traza ningún latido, aunque los cuatro estén adquiridos
    const r = rng(5);
    const cols: SpectralColumn[] = [];
    for (let t = 0; t < 5.4; t += DT) cols.push({ t, prfHz: PRF, powerDb: Float32Array.from({ length: N }, () => noise(r)) });
    const rhythm = { beatsBetween: (a: number, b: number) => beats.filter((x) => x.tR >= a && x.tR + x.rr <= b) };
    const tNow = cols[cols.length - 1].t;
    const capture = (vessels: GateVesselSample['vessels']) =>
      captureProtocolVessel('portal', source(cols), rhythm, tNow, opts, track(vessels, 60))!;
    const aorta = capture({ aorta: 0.9 });
    expect(aorta.measuredBeats).toHaveLength(0);
    expect(aorta.quality.issue).toBe('wrong-vessel');
    expect(qualityText(aorta.quality)).toContain('vaso equivocado, la puerta está en la aorta');
    // la porta sin traza y la puerta sin sangre siguen siendo «no hay flujo»
    for (const vessels of [{ pvTrunk: 0.3 }, {}]) expect(capture(vessels).quality.issue).toBe('no-signal');
  });

  it('una captura rechazada por la identidad no conserva la cota inferior de la PF', () => {
    // el valle en la línea de base con el filtro bajo (cota inferior aceptada), y la misma captura sobre otro vaso
    const cols = portalColumns({ top: (t) => 16 * (1 + Math.cos((2 * Math.PI * (t - 0.4)) / 0.8)), snrDb: 25 });
    const rhythm = { beatsBetween: (a: number, b: number) => beats.filter((x) => x.tR >= a && x.tR + x.rr <= b) };
    const tNow = cols[cols.length - 1].t;
    const low = { ...opts, wallFilterHz: 20 };
    const hv = Array.from({ length: 200 }, (_, i) => ({ t: tNow - 6.9 + i * 0.03, vessels: { hvRight: 0.3 } }));
    const pv = hv.map((s) => ({ ...s, vessels: { pvTrunk: 0.3 } }));
    const accepted = captureProtocolVessel('portal', source(cols), rhythm, tNow, low, pv)!;
    expect(accepted.quality.issue).toBeNull();
    expect(accepted.pulsatilityLowerBound).toBe(true);
    const wrong = captureProtocolVessel('portal', source(cols), rhythm, tNow, low, hv)!;
    expect(wrong.quality.issue).toBe('wrong-vessel');
    expect(wrong.pulsatilityLowerBound).toBeUndefined();
  });
});

describe('Columnas de la captura (decisión 94)', () => {
  it.each(['portal', 'hepatic', 'renal'] as const)('la identidad %s usa tres latidos tras PRF, no el parcial con S/D', (kind) => {
    const cols = portalColumns({ top: pulsatile, snrDb: 30 }).map((c) => (c.t < 2.14 ? { ...c, prfHz: 3900 } : c));
    const rhythm = { beatsBetween: (a: number, b: number) => beats.filter((x) => x.tR >= a && x.tR + x.rr <= b) };
    const tNow = cols[cols.length - 1].t;
    for (const wrongNow of [false, true]) {
      const track = Array.from({ length: 270 }, (_, i) => {
        const t = i * 0.02;
        const old = t < 2.79;
        const wrong = old ? !wrongNow : wrongNow;
        const correct = kind === 'portal' ? 'pvTrunk' : kind === 'hepatic' ? 'hvRight' : 'interlobarVein2';
        const other = kind === 'portal' ? 'hvRight' : 'pvTrunk';
        return { t, vessels: { [wrong ? other : correct]: old ? 1 : 0.02 } };
      });
      const m = captureProtocolVessel(kind, source(cols), rhythm, tNow, opts, track)!;
      expect(m.measuredBeats).toHaveLength(3);
      expect(m.measuredBeats[0].tR).toBeGreaterThanOrEqual(2.8);
      expect(m.quality.issue).toBe(wrongNow ? 'wrong-vessel' : null);
      // La ventana solicitada daría el veredicto contrario por el peso del vaso antiguo.
      expect(wrongGateVessel(kind, track, 2, 5.2)).toBe(wrongNow ? null : kind === 'portal' ? 'hepaticVein' : 'portal');
    }
  });

  it('solo las de la PRF actual y sin el transitorio del filtro de pared tras el cambio', () => {
    const col = (t: number, prfHz: number): SpectralColumn => ({ t, prfHz, powerDb: new Float32Array(N) });
    // Cadencia compatible con ventanas FFT solapadas, también a PRF 3900.
    const spectrum = [
      ...Array.from({ length: 100 }, (_, i) => col(i * 0.025, 2600)),
      ...Array.from({ length: 100 }, (_, i) => col(2.5 + i * 0.025, 3900)),
    ];
    const got = captureColumns(spectrum, -10);
    expect(got).toHaveLength(spectrum.slice(100).filter((c) => c.t > 2.5 + WALL_SETTLE_S).length);
    expect(got.every((c) => c.prfHz === 3900)).toBe(true);
    expect(got[0].t).toBeGreaterThan(2.5 + WALL_SETTLE_S - 1e-9);
    expect(captureColumns(spectrum.slice(0, 100), 1)).toHaveLength(spectrum.slice(0, 100).filter((c) => c.t > 1).length);
  });
});

describe('Trazado de la captura sobre el espectro (decisión 94)', () => {
  it('la fila de una frecuencia es la que pinta el espectrograma, con inversión y línea de base', () => {
    const H = 200;
    for (const display of [
      { baselineShift: 0, invert: false },
      { baselineShift: 0.2, invert: false },
      { baselineShift: -0.1, invert: true },
    ]) {
      for (const f of [-1250, -900, 0, 450, 1250]) {
        const y = spectrumRowOf(f, PRF, display, H);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(H);
        // la fórmula de SpectrogramView: la fila y muestra f = (fracBand − 0,5 + desplazamiento)·PRF, plegada a ±PRF/2
        const fracBand = display.invert ? y / H : 1 - y / H;
        const shown = (fracBand - 0.5 + display.baselineShift) * PRF;
        const wrapped = shown - PRF * Math.round((shown - f) / PRF);
        expect(wrapped).toBeCloseTo(f, 6);
      }
    }
  });

  it('la traza se guarda en Hz físicos: la misma captura invertida o corregida en ángulo cae en las mismas filas', () => {
    const cols = portalColumns({ top: pulsatile, snrDb: 30 });
    const a = captureOverlay(measureObservedPortal(cols, beats, opts)!, opts, PRF, 0);
    const inv = { ...opts, invert: true, angleCorrectionRad: 0.6 };
    const b = captureOverlay(measureObservedPortal(cols, beats, inv)!, inv, PRF, 0);
    const fa = a.trace.map((p) => p.fHz).filter(Number.isFinite);
    const fb = b.trace.map((p) => p.fHz).filter(Number.isFinite);
    expect(fb.length).toBe(fa.length);
    fa.forEach((f, i) => expect(fb[i]).toBeCloseTo(f, 6));
    expect(a.beats.length).toBeGreaterThan(3);
    expect(a.accepted).toBe(true);
  });
});
