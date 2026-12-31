import { beforeAll, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { ABDOMINAL_HYPERTENSION } from '../cases';
import type { PhysiologySample } from '../physiology/engine';
import { measurePhysiologyTruth } from '../vexus/measurements';
import { openSession } from './support/studentChain';

beforeAll(() => {
  loadS0028();
});

const wallArea = ({ ivc }: PhysiologySample) => (Math.PI * ivc.dApMm * ivc.dLatMm) / 4;
const diameter = (area: number) => 2 * Math.sqrt(area / Math.PI);

// Decisión 623. Observamos los ejes de la elipse, el volumen y el caudal. No leemos el
// área privada del motor ni su constante: 200 ms es la hipótesis que se contrasta.
function trace(breath: 'quiet' | 'apnea-expiratory', pressure: number) {
  const { engine } = openSession({ ...ABDOMINAL_HYPERTENSION, intraAbdominalPressureMmHg: pressure }, breath);
  while (engine.clock.t < 30) engine.step();
  let maxApMm = engine.sample.ivc.dApMm;
  let previous = wallArea(engine.sample);
  const divisor = Math.expm1(engine.clock.dt / 0.2);
  let gapMm = 0,
    residualMm = 0,
    flowErrorMlS = 0,
    count = 0;
  while (engine.clock.t < 42) {
    const s = engine.step();
    const area = wallArea(s);
    const storage = (1000 * engine.network.state.vIvc) / engine.network.k.ivcLengthMm;
    // Filtro inverso de primer orden sobre área, nunca sobre diámetro.
    const inferred = area + (area - previous) / divisor;
    gapMm = Math.max(gapMm, Math.abs(diameter(area) - diameter(storage)));
    residualMm = Math.max(residualMm, Math.abs(diameter(inferred) - diameter(storage)));
    flowErrorMlS = Math.max(flowErrorMlS, Math.abs((s.velocities.ivcInfra * area) / 1000 - s.qLowerBody));
    maxApMm = Math.max(maxApMm, s.ivc.dApMm);
    previous = area;
    count++;
  }
  expect(count).toBe(3000);
  expect(measurePhysiologyTruth(engine, { fromT: 30, toT: 42 }).ivcMaxMm).toBeCloseTo(maxApMm, 9);
  expect(residualMm).toBeLessThan(1e-8);
  expect(flowErrorMlS).toBeLessThan(1e-8);
  return { gapMm, maxApMm };
}

for (const breath of ['quiet', 'apnea-expiratory'] as const)
  it(`VCI de E en ${breath}: la PIA reduce el eje AP y amplifica el desacople de la pared`, () => {
    const control = trace(breath, 6);
    const high = trace(breath, ABDOMINAL_HYPERTENSION.intraAbdominalPressureMmHg);
    expect(high.maxApMm).toBeLessThan(control.maxApMm);
    expect(high.gapMm).toBeGreaterThan(control.gapMm);
  });
