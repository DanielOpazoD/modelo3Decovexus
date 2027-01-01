import { describe, expect, it } from 'vitest';
import { NORMAL_ADULT } from '../cases';
import { C_RECONSTRUCTION_MM_S, prfFromNyquistCms } from '../core/units';
import { SpectralProcessor } from '../doppler/spectral';
import { measureObservedRenal, renalFloorCms } from '../doppler/spectralMeasure';
import { WallFilter } from '../doppler/wallFilter';
import { PhysiologyEngine } from '../physiology/engine';
import { clonePatient } from '../physiology/patientState';
import { RENAL_GAP_MIN_S, beatWindows, resolvableMinimum } from '../vexus/measurements';
import { AnatomyScene } from './support/legacyPerson/scene';

/**
 * Interrupción del flujo interlobar sobre la cadena REAL (filtro de pared → espectro →
 * `measureObservedRenal`) con IQ sintética: dispersores que cruzan el haz con la velocidad de la
 * vena, clutter de tejido 40 dB por encima y ruido. Un revisor adversarial mostró que el cuantil
 * robusto del mínimo escondía pausas reales de 20–40 ms (continuo con la vena parada dos veces por
 * latido) y que el suelo de 2 cm/s, al estar en velocidad corregida, cambiaba el patrón con el
 * ángulo. Ahora el mínimo es exacto sobre la traza y el suelo es el borde de la banda de flujo en Hz.
 */
const F0 = 2.5e6;

// Latidos reales del sano en apnea (ritmo sinusal con su variabilidad), como en una captura
const patient = { ...clonePatient(NORMAL_ADULT), respiratoryPattern: 'apnea-expiratory' as const };
const engine = new PhysiologyEngine(patient, new AnatomyScene(patient).vesselAreas(), { historySeconds: 16 });
for (let i = 0; i < Math.round(14 / engine.clock.dt); i++) engine.step();
const T_NOW = engine.clock.t;
const ALL_BEATS = engine.rhythm.beatsBetween(T_NOW - 12, T_NOW + 2);
const CAPTURE = engine.rhythm.beatsBetween(T_NOW - 7, T_NOW).slice(-4);
// La captura es fija. Vena y arteria comparten las mismas ventanas en todas las muestras IQ.
const WINDOWS = ALL_BEATS.map(beatWindows);

const raisedCos = (t: number, a: number, b: number): number =>
  t <= a || t >= b ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * (t - a)) / (b - a));
const hump = (u: number): number => Math.sqrt(Math.max(0, Math.sin(Math.PI * u)));

/**
 * Vena con S y D que se detiene `gapMs` dos veces por latido: entre S y D (a mitad de camino entre
 * sus ventanas) y en la contracción auricular. Sin `gapMs`, S y D en coseno alzado sobre `base`.
 */
function vein(t: number, s: number, d: number, gapMs: number | null, base = 0): number {
  if (gapMs === null) {
    let v = base;
    for (const w of WINDOWS) {
      v += s * raisedCos(t, w.sWindow[0], w.sWindow[1]) + d * raisedCos(t, w.dWindow[0], w.dWindow[1]);
    }
    return v;
  }
  const g = gapMs / 1000;
  for (let i = 0; i + 1 < ALL_BEATS.length; i++) {
    const b = ALL_BEATS[i];
    const w = WINDOWS[i];
    const z1 = 0.5 * (w.sWindow[1] + w.dWindow[0]);
    const sa = b.tAtrialContraction + g / 2;
    const sb = z1 - g / 2;
    const da = z1 + g / 2;
    const db = ALL_BEATS[i + 1].tAtrialContraction - g / 2;
    if (t >= sa && t < sb) return s * hump((t - sa) / (sb - sa));
    if (t >= da && t < db) return d * hump((t - da) / (db - da));
    if (t >= b.tAtrialContraction - g / 2 && t < db + g) return 0;
  }
  return 0;
}

function rng(seed: number): () => number {
  let st = seed >>> 0;
  return () => {
    st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
    return st / 4294967296;
  };
}

/** Amplitud de la arteria vecina frente a la vena: en la puerta de la interlobar 1 pesa un 4 % de la potencia (0,2²). */
const ARTERY_LEVEL = 0.2;
/** La arteria interlobar del sano: se aleja de la sonda sin pararse, de 14 cm/s en diástole a 40 en sístole. */
const interlobarArtery = (t: number): number => WINDOWS.reduce((v, w) => v - 26 * raisedCos(t, w.sWindow[0] - 0.05, w.sWindow[1]), -14);

/**
 * Espectro de la vena `v(t)` (cm/s, hacia la sonda) adquirido a `prf`: dispersores que cruzan el haz
 * con la velocidad de la vena (decorrelación por tránsito), clutter de tejido 40 dB por encima con
 * un bamboleo lento y ruido del receptor `snrDb` bajo la sangre; filtro de pared y espectro reales.
 * `seed`: la de los dispersores y el ruido. `artery` añade la interlobar vecina, de flujo opuesto y amplitud `ARTERY_LEVEL`, con su
 * propio azar: la vena es la misma con ella y sin ella.
 */
function acquire(v: (t: number) => number, prf: number, snrDb = 20, wallHz = 25, seed = 12345, artery?: (t: number) => number) {
  const rnd = rng(seed);
  const gauss = (own = rnd) => Math.sqrt(-2 * Math.log(Math.max(1e-12, own()))) * Math.cos(2 * Math.PI * own());
  const hzPerCms = (2 * F0 * 10) / C_RECONSTRUCTION_MM_S;
  const K = 160;
  const mk = (own: () => number) => ({
    u: own(),
    ph: 2 * Math.PI * own(),
    amp: Math.sqrt(-Math.log(Math.max(1e-9, own()))),
    age: 0,
    life: 1.5 + 2 * own(),
    br: 1 + 0.05 * gauss(own),
  });
  const vessels = [{ flow: v, level: 1, own: rnd }, ...(artery ? [{ flow: artery, level: ARTERY_LEVEL, own: rng(seed + 7919) }] : [])].map(
    (vessel) => ({
      ...vessel,
      sc: Array.from({ length: K }, () => {
        const s = mk(vessel.own);
        s.age = vessel.own() * s.life;
        return s;
      }),
    }),
  );
  const tStart = T_NOW - 9.5;
  const n = Math.round(9.5 * prf);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const noise = Math.sqrt(K) * Math.pow(10, -snrDb / 20);
  let clPh = 0;
  for (let i = 0; i < n; i++) {
    const t = tStart + i / prf;
    let r = 0;
    let q = 0;
    for (const { flow, level, own, sc } of vessels) {
      const vv = flow(t);
      for (const s of sc) {
        s.age += (Math.abs(vv * s.u) * 10) / prf;
        if (s.age >= s.life) Object.assign(s, mk(own));
        s.ph += (2 * Math.PI * vv * s.u * s.br * hzPerCms) / prf;
        const a = level * s.amp * Math.sin((Math.PI * s.age) / s.life);
        r += a * Math.cos(s.ph);
        q += a * Math.sin(s.ph);
      }
    }
    clPh += (2 * Math.PI * 2 * Math.sin(2 * Math.PI * 0.8 * t)) / prf;
    r += 50 * Math.sqrt(K) * Math.cos(clPh) + noise * gauss();
    q += 50 * Math.sqrt(K) * Math.sin(clPh) + noise * gauss();
    re[i] = r;
    im[i] = q;
  }
  new WallFilter(wallHz, prf).process(re, im, n);
  const sp = new SpectralProcessor({ fftSize: 128, hop: 16 });
  sp.sync(tStart, prf);
  sp.push(re, im, n);
  return { columns: sp.columns.filter((c) => c.t > T_NOW - 7), beats: CAPTURE };
}

const measure = (a: ReturnType<typeof acquire>, angleDeg = 0, wallHz = 25) =>
  measureObservedRenal(a.columns, a.beats, {
    f0Hz: F0,
    angleCorrectionRad: (angleDeg * Math.PI) / 180,
    invert: false,
    fftSize: 128,
    wallFilterHz: wallHz,
  })!;

describe('interrupción del flujo renal medida sobre el espectro', () => {
  it('una vena que se para 20–30 ms dos veces por latido no es continua (antes el cuantil robusto la ocultaba)', () => {
    for (const [prf, gap, s, d] of [
      [6000, 20, 20, 25],
      [3000, 30, 15, 20],
    ] as const) {
      const m = measure(acquire((t) => vein(t, s, d, gap), prf));
      const tag = `${prf} Hz, pausa ${gap} ms: ${JSON.stringify({ s: m.sPeak, d: m.dPeak, min: m.vMin, p: m.pattern, q: m.quality.issue })}`;
      expect(m.quality.issue, tag).toBeNull();
      expect(m.pattern, tag).toBe('biphasic');
      expect(m.marks.some((p) => p.label === 'S')).toBe(true);
      expect(m.marks.some((p) => p.label === 'D')).toBe(true);
    }
  });

  it('con S pequeña y la vena parada en sístole, monofásica: el grado no baja', () => {
    const a = acquire((t) => vein(t, 5, 25, 20), 6000);
    const m = measure(a);
    expect(m.pattern, JSON.stringify(m.vMin)).toBe('monophasic');
    expect(m.sPeak).toBeGreaterThan(0); // Measured residual velocity is retained, not clamped away.
    expect(m.marks.some((p) => p.label === 'S')).toBe(false);
    expect(m.marks.filter((p) => p.label === 'D')).toHaveLength(m.measuredBeats.length);
    const inverted = measureObservedRenal(a.columns, a.beats, {
      f0Hz: F0,
      angleCorrectionRad: 0,
      invert: true,
      fftSize: 128,
      wallFilterHz: 25,
    })!;
    expect(inverted.sPeak).toBe(m.sPeak);
    expect(inverted.dPeak).toBe(m.dPeak);
    expect(inverted.pattern).toBe(m.pattern);
    expect(inverted.marks).toEqual(m.marks.map((p) => ({ ...p, vScreen: -p.vScreen })));
  });

  it('una vena que late sin detenerse (mínimo 4 cm/s) sigue siendo continua a 2,6 y 6 kHz', () => {
    for (const prf of [2600, 6000]) {
      const m = measure(acquire((t) => vein(t, 12, 12, null, 4), prf));
      expect(m.pattern, `${prf} Hz: mín ${m.vMin}`).toBe('continuous');
    }
  });

  it('la arteria que comparte la puerta no convierte en pausa una vena que no se detiene (decisión 566)', () => {
    // Su flujo opuesto llena los mismos bins bajos en el lado contrario. Sin recuperar esa banda, las tres semillas salían bifásicas.
    for (const seed of [1, 2, 3]) {
      const m = measure(
        acquire((t) => vein(t, 8, 8, null, 5), 6000, 20, 20, seed, interlobarArtery),
        0,
        20,
      );
      expect(m.quality.issue, `semilla ${seed}`).toBeNull();
      expect(m.pattern, `semilla ${seed}: mín ${m.vMin}`).toBe('continuous');
    }
  });

  it('una pausa real sigue siendo pausa aunque la arteria comparta la puerta, a 20 y a 30 dB (decisión 566)', () => {
    for (const [prf, gap, snrDb] of [
      [6000, 20, 20],
      [6000, 40, 20],
      [6000, 60, 20],
      [2600, 40, 20],
      [6000, 30, 30],
      [2600, 50, 30],
    ] as const)
      for (const seed of [1, 2]) {
        const tag = `${prf} Hz, pausa ${gap} ms, ${snrDb} dB, semilla ${seed}`;
        const read = (s: number) =>
          measure(
            acquire((t) => vein(t, s, 25, gap), prf, snrDb, 20, seed, interlobarArtery),
            0,
            20,
          );
        const m = read(20);
        expect(m.quality.issue, tag).toBeNull();
        expect(m.pattern, tag).toBe('biphasic');
        expect(read(5).pattern, tag).toBe('monophasic');
      }
  });

  it('límite: con señal fuerte una pausa más corta que la ventana se lee continua, con la arteria y sin ella (decisión 566)', () => {
    // La ventana dura 21 ms a 6 kHz y 49 ms a 2,6 kHz: la vena de los lados la llena. Con 20 dB, la de 20 ms aún se ve (arriba).
    for (const other of [undefined, interlobarArtery])
      for (const seed of [1, 2]) {
        const m = measure(
          acquire((t) => vein(t, 20, 25, 20), 6000, 30, 20, seed, other),
          0,
          20,
        );
        expect(m.pattern, `${other ? 'con arteria' : 'sola'}, semilla ${seed}`).toBe('continuous');
      }
  });

  it('lo que tapa la arteria solo se recupera en un hueco breve, a la velocidad de la vena y sin contar para la calidad (decisión 566)', () => {
    const read = (floor: number, s: number, d: number, gap: number, prf: number, snrDb: number, seed: number) =>
      measure(
        acquire((t) => Math.max(floor, vein(t, s, d, gap)), prf, snrDb, 20, seed, interlobarArtery),
        0,
        20,
      );
    // La señal débil junto al suelo de banda se recupera aparte: sin ella, esta vena que no baja de 3 cm/s salía bifásica.
    expect(read(3, 14, 18, 70, 1364, 20, 1).pattern).toBe('continuous');
    // Hueco más largo que el que abre la arteria: con el tope en 120 ms salía continua.
    for (const seed of [1, 2, 3]) expect(read(1.8, 14, 18, 40, 6000, 30, seed).pattern, `semilla ${seed}`).toBe('biphasic');
    // La señal del hueco no va a la velocidad de sus flancos: sin exigirlo salía continua.
    expect(read(1.2, 14, 18, 40, 2600, 30, 1).pattern).toBe('biphasic');
    // Vena apenas por encima del ruido: contando lo recuperado como visto, perdía el aviso.
    expect(read(3, 5, 10, 20, 2600, 11, 3).quality.issue).not.toBeNull();
  });

  it('la corrección angular no cambia el patrón: el suelo es el borde de la banda de flujo en Hz', () => {
    // vena lenta que no se detiene (mín 1,2 cm/s, máx 8,2): su valle cae en la banda del filtro
    // de pared, así que se ve interrumpida con cualquier corrección (antes: bifásica a 0° y
    // continua a 45° con el mismo espectro)
    const a = acquire((t) => vein(t, 7, 7, null, 1.2), 2000, 30);
    const patterns = [0, 30, 45, 60].map((deg) => measure(a, deg).pattern);
    expect(new Set(patterns).size, patterns.join(' ')).toBe(1);
    // y el suelo escala con 1/cos θ como la velocidad rotulada
    const floor0 = renalFloorCms(a.columns, { f0Hz: F0, angleCorrectionRad: 0, invert: false, fftSize: 128, wallFilterHz: 25 });
    const floor60 = renalFloorCms(a.columns, { f0Hz: F0, angleCorrectionRad: Math.PI / 3, invert: false, fftSize: 128, wallFilterHz: 25 });
    expect(floor60 / floor0).toBeCloseTo(2, 6);
    expect(floor0).toBeCloseTo(1.925, 2); // (25 + 37,5) Hz a 2,5 MHz
  });
});

/**
 * Decisión 447. Con el filtro a 20 Hz, a ±40 y ±50 cm/s la envolvente mira desde el bin 3 (`firstFlowBin` de 57,5 Hz) y una onda
 * bajo ese suelo en el filtro de pared, en él o hasta ½ bin más arriba se traza en el bin 4 (ventana de Hann y suavizado 3 × 3).
 * Con una D leída de 8–10 cm/s, esa S de 4 bins pasa del 30 % de D, y la vena monofásica (S/D 0,21–0,22) salía «bifásica».
 */
describe('una S en el suelo de la banda no es una onda (decisión 447)', () => {
  const binCms = (prf: number) => ((prf / 128) * C_RECONSTRUCTION_MM_S) / (2 * F0) / 10;
  const at = (scale: number, s: number, d: number, seed?: number) => {
    const prf = prfFromNyquistCms(scale, F0);
    const m = measure(
      acquire((t) => vein(t, s, d, null), prf, 20, 20, seed),
      0,
      20,
    );
    return {
      m,
      bins: m.sPeak / binCms(prf),
      tag: `±${scale}, S ${s}, D ${d}${seed === undefined ? '' : `, semilla ${seed}`}: ${JSON.stringify({ s: m.sPeak, d: m.dPeak, p: m.pattern })}`,
    };
  };

  it('a ±50 y ±40 la vena monofásica con la S leída en el suelo sale monofásica', () => {
    // a ±50 la D se lee en 9,77 cm/s: 0,3·D = 2,93 queda sobre el suelo + ½ bin (2,73), lo más alto que puede ser la S
    for (const [scale, s, d] of [
      [50, 2.4, 11.2],
      [40, 2, 9],
    ] as const) {
      const { m, bins, tag } = at(scale, s, d);
      expect(m.quality.issue, tag).toBeNull();
      // la S es la lectura del suelo, 4 bins, y por sí sola pasa del 30 % de D
      expect(bins, tag).toBeCloseTo(4, 6);
      expect(
        m.marks.some((p) => p.label === 'S'),
        tag,
      ).toBe(false);
      expect(m.sPeak / m.dPeak, tag).toBeGreaterThanOrEqual(0.3);
      expect(m.pattern, tag).toBe('monophasic');
    }
  });

  it('en una toma bifásica marca las S claras y deja sin S el latido en el suelo', () => {
    const [start, end] = beatWindows(CAPTURE[1]).sWindow;
    const a = acquire((t) => vein(t, t >= start && t <= end ? 0 : 8, 12, null), prfFromNyquistCms(40, F0), 20, 20);
    const m = measure(a, 0, 20);
    expect(m.pattern).toBe('biphasic');
    const systolic = m.marks.filter((p) => p.label === 'S');
    expect(systolic).toHaveLength(m.beats - 1);
    expect(systolic.every((p) => p.t < start || p.t > end)).toBe(true);
    expect(m.marks.filter((p) => p.label === 'D')).toHaveLength(m.beats);
  });

  it('una S a un bin del suelo no decide «bifásico»; una S clara sobre él, sí', () => {
    // S/D 0,23 y 0,33, leídas a 4,5 y 5 bins: la onda puede estar en el suelo o en el 30 % de D
    for (const [s, d] of [
      [2.2, 9.6],
      [3, 9],
    ] as const) {
      const { m, bins, tag } = at(40, s, d);
      expect(m.quality.issue, tag).toBeNull();
      expect(bins, tag).toBeGreaterThan(4);
      expect(bins, tag).toBeLessThanOrEqual(5);
      expect(m.pattern, tag).toBe('indeterminate');
      expect(
        m.marks.filter((p) => p.label === 'S'),
        tag,
      ).toHaveLength(0);
      expect(
        m.marks.filter((p) => p.label === 'D'),
        tag,
      ).toHaveLength(m.beats);
    }
    // S/D 0,39 a ±40 y 0,5 y 0,56 a ±50: a más de un bin sobre la lectura del suelo
    for (const [scale, s, d] of [
      [40, 3.5, 9],
      [50, 4.5, 9],
      [50, 5, 9],
    ] as const) {
      const { m, bins, tag } = at(scale, s, d);
      expect(m.quality.issue, tag).toBeNull();
      expect(bins, tag).toBeGreaterThan(5);
      expect(
        m.marks.some((p) => p.label === 'S'),
        tag,
      ).toBe(true);
      expect(m.pattern, tag).toBe('biphasic');
    }
  });

  it('una bifásica límite con la S leída en el suelo no sale monofásica', () => {
    // S de 3,5 y 3,6 bins (2,73 y 2,81 cm/s) con D 8,6: S/D 0,32–0,33. La S se lee en el suelo + 1 bin (4 bins) y la D en
    // 8,2–8,6 cm/s: 0,3·D (2,46–2,58) cae bajo el suelo + ½ bin. Con el tope en el suelo, 3 de 5 aceptadas salían monofásicas
    const bin = binCms(prfFromNyquistCms(50, F0));
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seed) => [3.5, 3.6].map((sBins) => ({ sBins, ...at(50, sBins * bin, 8.6, seed) })));
    const accepted = rows.filter((r) => r.m.quality.issue === null);
    const tag = accepted.map((r) => r.tag).join('; ');
    expect(accepted.every((r) => (r.sBins * bin) / 8.6 >= 0.3)).toBe(true);
    expect(accepted.length, tag).toBeGreaterThanOrEqual(4);
    expect(accepted.filter((r) => Math.abs(r.bins - 4) < 1e-6).length, tag).toBeGreaterThanOrEqual(3);
    expect(
      accepted.filter((r) => r.m.pattern === 'monophasic').map((r) => r.tag),
      tag,
    ).toEqual([]);
    expect(
      accepted.every((r) => ['biphasic', 'indeterminate'].includes(r.m.pattern)),
      tag,
    ).toBe(true);
  });
});

describe('mínimo resoluble de la verdad fisiológica', () => {
  const series = (gapMs: number) => {
    const out: { t: number; v: number }[] = [];
    for (let t = 0; t < 1; t += 0.001) out.push({ t, v: t >= 0.5 && t < 0.5 + gapMs / 1000 ? 0 : 10 });
    return out;
  };
  it(`una pausa de ${RENAL_GAP_MIN_S * 1000} ms o más llega a cero; una más breve no`, () => {
    const min = (gapMs: number) => resolvableMinimum(series(gapMs), [0, 1], (p) => p.v, RENAL_GAP_MIN_S);
    expect(min(25)).toBe(0);
    expect(min(RENAL_GAP_MIN_S * 1000 + 1)).toBe(0);
    expect(min(10)).toBe(10);
  });
});
