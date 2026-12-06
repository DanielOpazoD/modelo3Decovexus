import { describe, expect, it } from 'vitest';
import { findCase } from '../cases';
import { captureProtocolVessel } from '../doppler/capture';
import { automaticRenalStasis, renalStasis, type SpectralInterval } from '../doppler/renalStasis';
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

describe('RVSI automático sobre espectro y ECG adquiridos', () => {
  const beats = new RhythmGenerator(findCase('normal-adult'), 21).beatsBetween(0, 6).slice(0, 6);
  const last = beats[4];
  const end = last.tR + last.rr;
  const times = Array.from({ length: Math.ceil((end + 0.2) / 0.006) }, (_, i) => i * 0.006);
  const track = times.map((t) => ({ t, vessels: { interlobarVein1: 0.25 } }));
  function observed(isFlowing: (phase: number) => boolean, pattern: ObservedRenal['pattern']): ObservedRenal {
    const flowDetected = times.map((t) => {
      const b = beats.find((b) => t >= b.tR && t < b.tR + b.rr);
      return !b || isFlowing((t - b.tR) / b.rr);
    });
    return {
      ...capture(),
      pattern,
      quality: { ...capture().quality, beats: 4, validBeats: 4 },
      beats: 4,
      measuredBeats: beats.slice(1, 5),
      trace: times.map((t, i) => ({ t, vScreen: flowDetected[i] ? -9 : 0, powerDb: 0 })),
      flowDetected,
    };
  }

  it('promedia tres ciclos completos y suma la pausa a ambos lados de la R', () => {
    const normal = observed(() => true, 'continuous');
    const paused = observed((p) => p > 0.15 && p < 0.75, 'monophasic');
    expect(automaticRenalStasis(normal, track, windowS, beats, false)).toEqual({
      fraction: 0,
      beats: 3,
      cycles: normal.measuredBeats.slice(-3).map(({ tR, rr }) => ({ beat: [tR, tR + rr], pauses: [] })),
    });
    const result = automaticRenalStasis(paused, track, windowS, beats, false);
    expect('fraction' in result && result.fraction).toBeCloseTo(0.4, 2);
    if ('issue' in result) throw new Error(result.issue);
    expect(result.beats).toBe(3);
    const intervals = result.cycles.map(({ beat: [start, end], pauses }) => {
      expect(pauses).toHaveLength(2);
      expect(pauses[0][0]).toBe(start);
      expect(pauses[1][1]).toBe(end);
      return pauses.reduce((duration, [a, b]) => duration + b - a, 0) / (end - start);
    });
    expect(result.fraction).toBeCloseTo(intervals.reduce((sum, value) => sum + value, 0) / 3, 12);
    const crossing = automaticRenalStasis(
      observed((p) => p > 0.04 && p < 0.96, 'biphasic'),
      track,
      windowS,
      beats,
      false,
    );
    expect('fraction' in crossing && crossing.fraction).toBeCloseTo(0.08, 2);
  });

  it('no promedia silencios de la misma duración cuando su fase cambia entre ciclos sinusales', () => {
    const o = observed((p) => p < 0.3 || p > 0.55, 'monophasic');
    const b = o.measuredBeats.at(-1)!;
    const flowDetected = times.map((t, i) => {
      if (t < b.tR || t >= b.tR + b.rr) return o.flowDetected[i];
      const phase = (t - b.tR) / b.rr;
      return phase < 0.05 || phase > 0.3;
    });
    expect(automaticRenalStasis({ ...o, flowDetected }, track, windowS, beats, false)).toEqual({ issue: 'trace' });
  });

  it('deja indeterminada una pausa con pérdida de puerta, una escala irresoluble y la falta de flujo comprobable', () => {
    const paused = observed((p) => p > 0.3, 'monophasic');
    const first = beats[1];
    const dropout = track.map((s) => (s.t > first.tR && s.t < last.tR + 0.23 ? { ...s, vessels: { interlobarArtery1: 0.8 } } : s));
    expect(automaticRenalStasis(paused, dropout, windowS, beats, false)).toEqual({ issue: 'gate' });
    expect(automaticRenalStasis({ ...paused, resolution: { floorCms: 17, stepCms: 2 } }, track, windowS, beats, false)).toEqual({
      issue: 'scale',
    });
    expect(
      automaticRenalStasis(
        observed(() => false, 'monophasic'),
        track,
        windowS,
        beats,
        false,
      ),
    ).toEqual({ issue: 'trace' });
    expect(automaticRenalStasis({ ...paused, quality: { ...paused.quality, issue: 'aliasing' } }, track, windowS, beats, false)).toEqual({
      issue: 'signal',
    });
  });

  it('en FA exige dos intervalos previos comparables antes del latido índice', () => {
    const normal = observed(() => true, 'continuous');
    const pass = automaticRenalStasis(normal, track, windowS, beats, true);
    const index = normal.measuredBeats.at(-1)!;
    expect(pass).toEqual({ fraction: 0, beats: 1, cycles: [{ beat: [index.tR, index.tR + index.rr], pauses: [] }] });
    const incomparable = beats.map((b, i) => ({ ...b, rr: b.rr * (i % 2 === 0 ? 0.8 : 1.2) }));
    expect(automaticRenalStasis(normal, track, windowS, incomparable, true)).toEqual({ issue: 'signal' });
  });

  it('en FA mide el latido índice y pide corroboración si solo en ese latido desaparece la banda', () => {
    const paused = observed((p) => p < 0.3 || p > 0.55, 'biphasic');
    const index = paused.measuredBeats.at(-1)!;
    const single = times.map((t, i) => t < index.tR || t >= index.tR + index.rr || paused.flowDetected[i]);
    expect(automaticRenalStasis({ ...paused, flowDetected: single }, track, windowS, beats, true)).toEqual({ issue: 'trace' });
    // Una caída aislada que cruza la R deja dos fragmentos de una sola pérdida.
    const crossesR = times.map((t, i) =>
      t >= index.tR - 0.038 && t <= index.tR + 0.038 ? false : t >= index.tR ? true : paused.flowDetected[i],
    );
    expect(automaticRenalStasis({ ...paused, flowDetected: crossesR }, track, windowS, beats, true)).toEqual({ issue: 'trace' });
    const measured = automaticRenalStasis(paused, track, windowS, beats, true);
    if ('issue' in measured) throw new Error(measured.issue);
    expect(measured.beats).toBe(1);
    expect(measured.fraction).toBeCloseTo(0.25, 2);
  });

  it('lee la banda de la vena con una arteria de más energía y no usa la arteria si falta esa banda', () => {
    const equipment = { fftSize: 128, prfHz: 2600, f0Hz: 2.5e6, gainDb: 0, wallFilterHz: 20 };
    const mixed = track.map(({ t, vessels }) => ({
      t,
      vessels: { ...vessels, interlobarArtery1: 0.2 },
      renalProjection: [-0.07, 0.06] as const,
    }));
    const take = (hasVein: boolean) => {
      const columns = times.map((t) => {
        const powerDb = new Float32Array(128).fill(-80);
        powerDb.fill(-23, 92, 98); // arteria hacia la sonda, por encima de la potencia de la vena
        if (hasVein) powerDb.fill(-47, 49, 54);
        return { t, prfHz: equipment.prfHz, powerDb };
      });
      return captureProtocolVessel(
        'renal',
        { kind: 'ready', revision: 1, acquiredEquipment: equipment, columns },
        { beatsBetween: () => beats.slice(0, 5) },
        end,
        { angleCorrectionRad: 0, invert: false },
        mixed,
      )!;
    };
    const venous = take(true);
    expect(venous.quality.issue).toBeNull();
    expect(venous.anterogradeSign).toBe(-1);
    expect(automaticRenalStasis(venous, mixed, windowS, beats, false)).toEqual({
      fraction: 0,
      beats: 3,
      cycles: venous.measuredBeats.slice(-3).map(({ tR, rr }) => ({ beat: [tR, tR + rr], pauses: [] })),
    });
    expect(take(false).quality.issue).toBe('no-signal');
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
