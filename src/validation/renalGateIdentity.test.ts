import { describe, expect, it } from 'vitest';
import { captureProtocolVessel } from '../doppler/capture';
import type { PwCaptureSource } from '../doppler/pwChain';
import { receiverNoiseDb } from '../doppler/sampleVolume';
import { qualityText } from '../doppler/qualityMessages';
import { measureObservedRenal } from '../doppler/spectralMeasure';
import type { SpectralColumn } from '../doppler/spectral';
import type { GateVesselSample } from '../doppler/vesselIdentity';
import type { Beat } from '../physiology/rhythm';
import { automaticRenalStasis } from '../doppler/renalStasis';

const beats = Array.from(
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
const rhythm = { beatsBetween: (a: number, b: number) => beats.filter((x) => x.tR >= a && x.tR + x.rr <= b) };
const opts = { f0Hz: 2.5e6, angleCorrectionRad: 0, invert: false, fftSize: 128, wallFilterHz: 25 };
const spectrum = (edge = false): SpectralColumn[] =>
  Array.from({ length: 878 }, (_, i) => {
    const powerDb = new Float32Array(128).fill(-80);
    for (let k = edge ? 116 : 80; k <= (edge ? 127 : 104); k++) powerDb[k] = -20;
    for (let k = 50; k < 59; k++) powerDb[k] = -50;
    return { t: (i * 16) / 2600, prfHz: 2600, powerDb };
  });
// El fixture tiene suelo de -80 dB por bin; se declara la ganancia que produce ese suelo.
const source = (columns: SpectralColumn[]): PwCaptureSource => ({
  kind: 'ready',
  revision: 0,
  columns,
  acquiredEquipment: {
    f0Hz: opts.f0Hz,
    wallFilterHz: opts.wallFilterHz,
    fftSize: opts.fftSize,
    prfHz: 2600,
    gainDb: -80 - receiverNoiseDb(0, 128),
  },
});
const track = (arterial: (t: number) => boolean): GateVesselSample[] =>
  Array.from({ length: 540 }, (_, i) => {
    const t = i * 0.01,
      a = arterial(t);
    return { t, vessels: { interlobarArtery2: a ? 0.6 : 0.1, interlobarVein2: a ? 0.1 : 0.6 } };
  });

describe('identidad renal: un espectro arterial fuerte no demuestra continuidad venosa', () => {
  it('sólo atribuye la señal perdida a la puerta si observó la vena dentro y después fuera', () => {
    const cols = spectrum();
    for (const c of cols) c.powerDb.fill(-80);
    const sample = (weight: (t: number) => number) => track(() => false).map(({ t }) => ({ t, vessels: { interlobarVein2: weight(t) } }));
    const exited = sample((t) => (t < 3.6 ? 0.4 : 0));
    for (const [gate, expected] of [
      [exited, true],
      [sample(() => 0.4), false],
      [sample(() => 0), false],
      [sample((t) => (Math.abs(t - 3.6) < 0.009 ? 0 : 0.4)), false],
      [exited.filter(({ t }) => t < 3.5 || t > 3.7), false],
    ] as const) {
      const m = captureProtocolVessel('renal', source(cols), rhythm, 5.4, opts, gate)!;
      expect(m.quality.issue).toBeTruthy();
      expect(qualityText(m.quality).includes('salió de la puerta')).toBe(expected);
      expect(automaticRenalStasis(m, gate, 128 / 2600, beats, false)).toEqual({ issue: expected ? 'gate' : 'signal' });
    }
  });
  it('rechaza la identificación automática ambigua cuando domina la arteria', () => {
    const cols = spectrum(),
      before = cols.map((c) => [...c.powerDb]);
    const m = captureProtocolVessel(
      'renal',
      source(cols),
      rhythm,
      5.4,
      opts,
      track(() => true),
    )!;
    expect(m.measuredBeats.length).toBeGreaterThanOrEqual(4);
    expect(m.quality.issue).toBe('renal-identity');
    expect(m.quality.renalArterialDominance).toBe(true);
    expect(qualityText(m.quality)).toContain('arteria');
    expect(qualityText(m.quality).match(/arteria/g)).toHaveLength(1);
    expect(cols.map((c) => [...c.powerDb])).toEqual(before);
  });
  it('conserva una captura cuyo volumen está dominado por la vena', () => {
    const m = captureProtocolVessel(
      'renal',
      source(spectrum()),
      rhythm,
      5.4,
      opts,
      track(() => false),
    )!;
    expect(m.quality.issue).toBeNull();
    expect(m.quality.renalArterialDominance).toBeUndefined();
  });
  it.each([false, true])('la orientación del latido incompleto no convierte la arteria en vena (INV %s)', (invert) => {
    const last = beats.at(-1)!;
    const end = last.tR + last.rr;
    const take = (columns: SpectralColumn[], turn: boolean) => {
      const gate = track(() => false).map((s) => ({
        ...s,
        renalProjection: turn && s.t >= end ? ([0.07, -0.06] as const) : ([-0.015, 0.012] as const),
      }));
      return captureProtocolVessel('renal', source(columns), rhythm, 5.4, { ...opts, invert }, gate)!;
    };
    const both = spectrum();
    const stable = take(both, false);
    const turned = take(both, true);
    expect(stable.quality.issue).toBeNull();
    expect(turned.quality.issue).toBeNull();
    expect(turned.anterogradeSign).toBe(invert ? 1 : -1);
    expect(turned.sPeak).toBe(stable.sPeak);
    expect(turned.dPeak).toBe(stable.dPeak);

    const arteryOnly = spectrum();
    for (const c of arteryOnly) c.powerDb.fill(-80, 50, 59);
    expect(take(arteryOnly, false).quality.issue).toBe('no-signal');
    expect(take(arteryOnly, true).quality.issue).toBe('no-signal');
  });

  it.each([false, true])('solo sigue la banda venosa rápida si persiste durante una caída breve, inversión %s (617)', (invert) => {
    // Una arteria al otro lado y una vena a 24–28 cm/s. Durante unos instantes domina una banda lenta del mismo lado.
    const read = (db: number, length = 5, control?: 'mirror' | 'gap') => {
      const cols = spectrum();
      for (const [i, { powerDb: p }] of cols.entries()) {
        const low = i >= 500 && i < 500 + length;
        p.fill(-80);
        p.fill(-35, 77, 89);
        p.fill(low ? db : -36, 20, 27);
        if (low) {
          p.fill(-23, 58, 61);
          if (control === 'mirror') p.fill(db, 102, 109);
        }
      }
      if (control === 'gap') for (const c of cols.slice(500)) c.t += 0.1;
      const m = measureObservedRenal(cols, beats, { ...opts, invert }, -1)!;
      const v = m.trace[502].vScreen * (invert ? 1 : -1);
      expect(m.flowDetected[502]).toBe(true);
      return v;
    };
    expect(read(-80)).toBeLessThan(6);
    expect(read(-72)).toBeLessThan(6);
    expect(read(-36, 5, 'mirror')).toBeLessThan(6);
    expect(read(-36, 5, 'gap')).toBeLessThan(6);
    expect(read(-36, 15)).toBeLessThan(6);
    expect(read(-36)).toBeGreaterThan(23);
  });

  it('considera solo la identidad de los latidos realmente medidos', () => {
    const t = track((v) => v < 2);
    for (const s of t) if (s.t < 2) s.vessels.interlobarArtery2 = 100;
    const m = captureProtocolVessel('renal', source(spectrum()), rhythm, 5.4, opts, t)!;
    expect(m.measuredBeats[0].tR).toBeGreaterThanOrEqual(2);
    expect(m.quality.issue).toBeNull();
    expect(m.quality.renalArterialDominance).toBeUndefined();
  });
  it('rechaza un latido arterial aunque la media de toda la captura sea venosa', () => {
    const m = captureProtocolVessel(
      'renal',
      source(spectrum()),
      rhythm,
      5.4,
      opts,
      track((t) => t >= 2 && t < 2.8),
    )!;
    expect(m.quality.issue).toBe('renal-identity');
    expect(m.quality.renalArterialDominance).toBe(true);
  });
  it('no oculta un problema físico de aliasing ya detectado', () => {
    const m = captureProtocolVessel(
      'renal',
      source(spectrum(true)),
      rhythm,
      5.4,
      opts,
      track(() => true),
    )!;
    expect(m.quality.issue).toBe('aliasing');
    expect(m.quality.renalArterialDominance).toBe(true);
    expect(qualityText(m.quality)).toContain('aliasing');
    expect(qualityText(m.quality)).toContain('domina la arteria');
  });
  it('el aliasing de una puerta venosa no inventa predominio arterial', () => {
    const m = captureProtocolVessel(
      'renal',
      source(spectrum(true)),
      rhythm,
      5.4,
      opts,
      track(() => false),
    )!;
    expect(m.quality.issue).toBe('aliasing');
    expect(m.quality.renalArterialDominance).toBeUndefined();
    expect(qualityText(m.quality)).toContain('aliasing');
    expect(qualityText(m.quality)).not.toContain('arteria');
  });
  it('no atribuye a una captura portal la identidad renal de su puerta equivocada', () => {
    const m = captureProtocolVessel(
      'portal',
      source(spectrum(true)),
      rhythm,
      5.4,
      opts,
      track(() => true),
    )!;
    expect(m.quality.issue).toBe('wrong-vessel');
    expect(m.quality.renalArterialDominance).toBeUndefined();
  });
  it('la evidencia arterial nunca se rotula medible por un issue ausente', () => {
    expect(qualityText({ issue: null, renalArterialDominance: true })).toContain('no medible');
  });
  it.each(['intermittent', 'inconsistent'] as const)('ante %s y una arteria dominante pide primero recolocar la puerta', (issue) => {
    const text = qualityText({ issue, renalArterialDominance: true });
    expect(text).toMatch(/^no medible automáticamente: domina la arteria/);
    expect(text).not.toContain('amplía la puerta');
  });
  it('un lado venoso vacío no se presenta como ausencia de flujo en una puerta arterial', () => {
    const text = qualityText({ issue: 'no-signal', renalArterialDominance: true });
    expect(text).toContain('domina la arteria');
    expect(text).toContain('no se identifica la vena');
    expect(text).not.toContain('no hay flujo en la puerta');
  });
});
