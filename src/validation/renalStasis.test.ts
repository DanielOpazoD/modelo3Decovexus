import { describe, expect, it } from 'vitest';
import { findCase } from '../cases';
import { renalStasis, type SpectralInterval } from '../doppler/renalStasis';
import type { ObservedRenal } from '../doppler/spectralMeasure';
import type { GateVesselSample } from '../doppler/vesselIdentity';
import { RhythmGenerator } from '../physiology/rhythm';
import { spectrumRowOf } from '../ui/captureOverlay';
import { caliperVelocity, spectrumPoint, type SpectrumAxes } from '../ui/spectralCalipers';

const beat = new RhythmGenerator(findCase('normal-adult'), 21).beatsBetween(0, 2)[0];
const cycle: SpectralInterval = [beat.tR, beat.tR + beat.rr];
const windowS = 0.05;
const gap: SpectralInterval = [beat.tR + 0.16, beat.tR + 0.46];
const t = Array.from({ length: 100 }, (_, i) => beat.tR + (i * beat.rr) / 99);
const gate: GateVesselSample[] = t.map((time) => ({ t: time, vessels: { interlobarVein1: 0.21 } }));
function capture(gaps: readonly SpectralInterval[] = []): ObservedRenal {
  const flowDetected = t.map((time) => !gaps.some(([a, b]) => time >= a && time <= b));
  return {
    kind: 'renal',
    quality: { beats: 1, validBeats: 1, edgeEnergyFraction: 0, wrappedBeats: 0, bloodColumns: 0.8, issue: null },
    sPeak: 15,
    dPeak: 18,
    vMin: 0,
    pattern: gaps.length ? 'biphasic' : 'continuous',
    beats: 1,
    measuredBeats: [beat],
    marks: [],
    anterogradeSign: 1,
    trace: t.map((t, i) => ({ t, vScreen: flowDetected[i] ? 15 : 0, powerDb: 0 })),
    flowDetected,
    resolution: { floorCms: 1, stepCms: 1 },
  };
}

describe('RVSI sobre un R–R adquirido', () => {
  it('suma solo las pausas marcadas y exige evidencia para medir flujo continuo', () => {
    const other: SpectralInterval = [beat.tR + 0.61, beat.tR + 0.71];
    const withTwo = capture([gap, other]);
    const measured = renalStasis(withTwo, cycle, [gap, other], gate, windowS);
    expect('fraction' in measured && measured.fraction).toBeCloseTo(0.4 / beat.rr, 10);
    expect(renalStasis(capture(), cycle, [], gate, windowS)).toEqual({ fraction: 0 });
    expect(renalStasis(withTwo, cycle, [], gate, windowS)).toEqual({ issue: 'trace' });
    expect(renalStasis(capture(), cycle, [[gap[0], gap[0] + 0.06]], gate, windowS)).toEqual({ issue: 'trace' });
  });

  it('separa la pausa venosa de la pérdida de puerta y de los huecos del registro', () => {
    const renal = capture([gap]);
    const dropout = gate.map((s) => (s.t >= gap[0] && s.t <= gap[1] ? { t: s.t, vessels: {} } : s));
    const unobserved = gate.filter((s) => s.t <= gap[0] || s.t >= gap[1]);
    expect(renalStasis(renal, cycle, [gap], dropout, windowS)).toEqual({ issue: 'gate' });
    expect(renalStasis(renal, cycle, [gap], unobserved, windowS)).toEqual({ issue: 'gate' });
  });

  it('deja indeterminadas las pausas sin calidad, resolución o latido completo', () => {
    const renal = capture([gap]);
    expect(renalStasis({ ...renal, quality: { ...renal.quality, issue: 'no-signal' } }, cycle, [gap], gate, windowS)).toEqual({
      issue: 'signal',
    });
    expect(renalStasis({ ...renal, resolution: { floorCms: 15, stepCms: 4 } }, cycle, [gap], gate, windowS)).toEqual({ issue: 'scale' });
    expect(renalStasis(renal, [cycle[0], cycle[1] - 0.03], [gap], gate, windowS)).toEqual({ issue: 'signal' });
    expect(renalStasis(renal, cycle, [[gap[0], gap[0] + 0.03]], gate, windowS)).toEqual({ issue: 'intervals' });
    expect(renalStasis(renal, cycle, [gap, gap], gate, windowS)).toEqual({ issue: 'intervals' });
  });
});

describe('regla de los calibradores PW', () => {
  it.each([false, true])('invierte tiempo y frecuencia del raster con base desplazada (invert = %s)', (invert) => {
    const axes: SpectrumAxes = { start: 4, end: 8, prfHz: 2600, nyquistCms: 40, baselineShift: 0.25, invert };
    const f = 325;
    const y = spectrumRowOf(f, axes.prfHz, axes, 1);
    expect(spectrumPoint(axes, 0.75, y)).toEqual({ t: 7, fHz: f });
    expect(caliperVelocity(axes, f)).toBeCloseTo(invert ? -10 : 10, 10);
    expect(caliperVelocity(axes, 0)).toBeCloseTo(0, 10);
  });
});
