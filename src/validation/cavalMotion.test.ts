import { expect, it } from 'vitest';
import { gpuPlan } from '../anatomy/people/s0028/gpu';
import { Simulator } from '../app/simulator';
import { S0028_POINTS } from '../app/startPoints';
import { NORMAL_ADULT } from '../cases';
import { clonePatient } from '../physiology/patientState';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { fixturePerson } from './support/legacyPerson/state';
import { recordingGl } from './support/recordingGl';
import { FRAG_PERSIST } from '../ultrasound/shaders/passes.glsl';

it.each([
  ['subxiphoid', true, 20.132, true],
  ['subxiphoid', false, 18.1, true],
  ['subcostal', true, 20.132, true],
  ['renal', true, 20.132, false],
] as const)('historia cavoauricular en %s, apnea=%s', (id, apnea, t, reset) => {
  loadS0028Fixture();
  const cpu = fixturePerson(),
    rec = recordingGl({ width: 320, height: 240 });
  const patient = clonePatient(NORMAL_ADULT);
  if (apnea) patient.respiratoryPattern = 'apnea-expiratory';
  const s = new Simulator(patient, rec.canvas, undefined, undefined, {
    ...cpu,
    gpu: gpuPlan(cpu),
    loadSurfaces: () => Promise.resolve({}),
  });
  const start = S0028_POINTS.find((p) => p.id === id)!;
  s.setPose({ ...start, rock: start.rock ?? 0, tilt: start.tilt ?? 0, lift: 0 });
  const r = s.renderer;
  const draw = (step: number) => {
    rec.draws.length = 0;
    s.advance(step);
    s.render();
    return rec.draws.find((d) => d.frag === FRAG_PERSIST)!.uniforms.uPersist[0];
  };
  while (s.physiology.clock.t < t - 0.248 - 1e-6) s.physiology.step();
  draw(0.016);
  draw(0.016);
  expect(draw(0.016)).toBeCloseTo(s.bmode.persistence);
  expect(r.compoundState().validCount).toBe(3);
  const prev = r.displayedFrame!;
  expect(draw(0.2)).toBeCloseTo(reset ? 0 : s.bmode.persistence);
  const now = r.displayedFrame!;
  expect(now.t).toBeCloseTo(t);
  expect(now.anatomy.pose).toEqual(prev.anatomy.pose);
  if (apnea) {
    expect(now.anatomy.sample.resp.diaphragmCaudalMm).toBe(prev.anatomy.sample.resp.diaphragmCaudalMm);
    expect(now.anatomy.sample.ventricles!.lv - prev.anatomy.sample.ventricles!.lv).toBeGreaterThan(0.9);
  } else expect(now.anatomy.sample.resp.diaphragmCaudalMm - prev.anatomy.sample.resp.diaphragmCaudalMm).toBeGreaterThan(1.5);
  expect(r.cineFrame(r.cineCount - 1).persistenceEpoch).toBe(prev.persistenceEpoch + Number(reset));
  expect(r.compoundState()).toMatchObject({ look: 0, validCount: reset ? 1 : 3 });
  for (const count of [2, 3]) {
    expect(draw(0.016)).toBeCloseTo(s.bmode.persistence);
    expect(r.compoundState().validCount).toBe(reset ? count : 3);
  }
  expect(rec.misuse).toEqual([]);
  s.dispose();
});
