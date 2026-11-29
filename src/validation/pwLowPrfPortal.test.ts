import { describe, expect, it } from 'vitest';
import { NORMAL_ADULT } from '../cases';
import { dopplerShiftHz, prfFromNyquistCms } from '../core/units';
import { measureObservedPortal } from '../doppler/spectralMeasure';
import type { Beat } from '../physiology/rhythm';
import { openSession } from './support/studentChain';

const f0Hz = 2.5e6;
const rr = 0.8;
const twoPi = 2 * Math.PI;
const beats: Beat[] = Array.from({ length: 7 }, (_, i) => {
  const tR = 1 + i * rr;
  return {
    index: i,
    tR,
    rr,
    tP: tR - 0.16,
    tX: tR + 0.16,
    tV: tR + 0.35,
    tY: tR + 0.46,
    tTend: tR + 0.37,
    tAtrialContraction: tR - 0.11,
    atrialAmplitude: 1,
    systoleScale: 1,
  };
});

function randomFor(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Testigo de IQ con dispersores coherentes y ruido. El mínimo y el máximo de su velocidad son conocidos. */
function acquirePortal(peak: number, minFraction: number, sharpness: number, seed: number) {
  const random = randomFor(seed);
  const prfHz = prfFromNyquistCms(8, f0Hz);
  const count = Math.ceil(prfHz * 7.5);
  const re = new Float32Array(count);
  const im = new Float32Array(count);
  const particles = Array.from({ length: 12 }, () => ({ phase: twoPi * random(), ratio: 0.72 + 0.28 * random() }));
  for (let i = 0; i < count; i++) {
    const phase = (twoPi * (i / prfHz - beats[0].tR)) / rr;
    const valley = ((1 + Math.cos(phase)) / 2) ** sharpness;
    const velocity = peak * (1 - (1 - minFraction) * valley);
    const step = (twoPi * dopplerShiftHz(10 * velocity, f0Hz)) / prfHz;
    for (const particle of particles) {
      particle.phase += step * particle.ratio;
      re[i] += Math.cos(particle.phase) / particles.length;
      im[i] += Math.sin(particle.phase) / particles.length;
    }
    const amplitude = 0.04 * Math.sqrt(-2 * Math.log(1 - random()));
    const angle = twoPi * random();
    re[i] += amplitude * Math.cos(angle);
    im[i] += amplitude * Math.sin(angle);
  }
  const { chain } = openSession(NORMAL_ADULT, 'apnea-expiratory');
  chain.begin(prfHz, f0Hz, 0, 10, 0);
  chain.wallFilter.process(re, im);
  chain.spectral.push(re, im, count);
  const source = chain.readCapture();
  if (source.kind !== 'ready') throw new Error('Sin espectro de la adquisición');
  const m = measureObservedPortal(source.columns, beats, { ...source.acquiredEquipment, angleCorrectionRad: 0, invert: false });
  if (!m) throw new Error('Sin resultado de la captura');
  return { m, chain, source };
}

describe('resolución del valle portal a escala baja', () => {
  it.each([
    [4, 3, 3],
    [5.5, 6, 7],
    [6.2, 3, 11],
  ])('la porta con Vmáx %i cm/s y valle en cero no devuelve una PF falsamente exacta', (peak, sharpness, seed) => {
    const { m } = acquirePortal(peak, 0, sharpness, seed);
    expect(m.beats).toBeGreaterThanOrEqual(4);
    if (m.quality.issue === null) {
      expect(m.pulsatilityLowerBound).toBe(true);
      expect(m.pulsatilityFraction).toBeGreaterThanOrEqual(60);
      expect(m.pulsatilityFraction).toBeLessThanOrEqual(100);
    } else expect(m.quality.issue).toBe('wall-filter');
  });

  it('con flujo lento que se mantiene por encima del filtro, conserva una PF utilizable', () => {
    const { m } = acquirePortal(5.5, 0.7, 1, 7);
    expect(m.quality.issue).toBeNull();
    expect(m.pulsatilityLowerBound).toBeUndefined();
    expect(Math.abs(m.pulsatilityFraction - 30)).toBeLessThan(8);
  });

  it('usa la ventana de los pulsos adquiridos y descarta el espectro al cambiar de resolución', () => {
    const { chain, source } = acquirePortal(5.5, 0.7, 1, 7);
    expect(source.acquiredEquipment.fftSize).toBe(32);
    expect(source.columns.every((column) => column.powerDb.length === 32)).toBe(true);
    chain.configure({ f0Hz, prfHz: prfFromNyquistCms(12, f0Hz), wallFilterHz: 10, gainDb: 0 });
    expect(chain.readCapture()).toMatchObject({ kind: 'waiting', reason: 'samples' });
    expect(chain.spectral.fftSize).toBe(64);
    chain.configure({ f0Hz, prfHz: prfFromNyquistCms(40, f0Hz), wallFilterHz: 10, gainDb: 0 });
    expect(chain.readCapture()).toMatchObject({ kind: 'waiting', reason: 'samples' });
    expect(chain.spectral.fftSize).toBe(128);
  });
});
