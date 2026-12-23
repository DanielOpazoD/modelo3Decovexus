import { describe, expect, it } from 'vitest';
import { NORMAL_ADULT } from '../cases';
import { clonePatient, type RespiratoryPattern } from '../physiology/patientState';
import { RespiratoryModel } from '../physiology/respiratory';
import { hasRespiratoryCycle } from '../vexus/ivcCollapse';

function trace(pattern: 'quiet' | 'apnea-expiratory', from: number, to: number) {
  const patient = clonePatient(NORMAL_ADULT);
  patient.respiratoryPattern = pattern;
  patient.respiratoryRateMin = 12;
  const model = new RespiratoryModel(patient);
  const out = [];
  for (let t = from; t <= to + 1e-8; t += 0.02) out.push({ t, resp: model.sample(t) });
  return out;
}

describe('referencia respiratoria y validez de la colapsabilidad', () => {
  it('la pausa sostiene espiración mientras el tiempo puede seguir avanzando', () => {
    const samples = trace('apnea-expiratory', 0, 8);
    for (const { resp } of samples) {
      expect(resp.cycling).toBe(false);
      expect(resp.phase).toBe(0);
      expect(resp.volume).toBe(0);
      expect(resp.diaphragmCaudalMm).toBe(0);
      expect(resp.diaphragmVelocityMmS).toBe(0);
    }
    expect(hasRespiratoryCycle(samples, 0, 8)).toBe(false);
  });
  it('un ciclo completo desde fase arbitraria acredita cobertura, una fracción no', () => {
    const full = trace('quiet', 0.7, 6);
    expect(hasRespiratoryCycle(full, 0.7, 6)).toBe(true);
    expect(hasRespiratoryCycle(full, 0.7, 4)).toBe(false);
  });
  it('las pausas y las muestras escasas no se suman como un ciclo observado', () => {
    const mixed = [...trace('quiet', 0, 3), ...trace('apnea-expiratory', 3.02, 4), ...trace('quiet', 4.02, 7)];
    expect(hasRespiratoryCycle(mixed, 0, 7)).toBe(false);
    const sparse = trace('quiet', 0, 6).filter((_, i) => i % 50 === 0);
    expect(hasRespiratoryCycle(sparse, 0, 6)).toBe(false);
  });
  it('la pausa inspiratoria conserva su fase de referencia', () => {
    const patient = clonePatient(NORMAL_ADULT);
    patient.respiratoryPattern = 'apnea-inspiratory';
    const model = new RespiratoryModel(patient);
    expect(model.sample(0)).toEqual(model.sample(8));
    expect(model.sample(8)).toMatchObject({ phase: 0.4, cycling: false, volume: 1, volumeRate: 0 });
  });
});

describe('cambio de maniobra en marcha (decisión 536)', () => {
  const DT = 0.004;
  const PATTERNS: RespiratoryPattern[] = ['quiet', 'deep', 'apnea-expiratory', 'apnea-inspiratory'];
  const PERIOD = 60 / NORMAL_ADULT.respiratoryRateMin;

  /** Muestras desde la última con la maniobra `from` (en `at` segundos); `then` pide además otra maniobra tras un tiempo. */
  function change(from: RespiratoryPattern, to: RespiratoryPattern, at: number, then?: { after: number; pattern: RespiratoryPattern }) {
    const patient = { ...clonePatient(NORMAL_ADULT), respiratoryPattern: from };
    const model = new RespiratoryModel(patient);
    const first = Math.round(at / DT);
    for (let i = 0; i < first; i++) model.sample(i * DT);
    const samples = [model.sample(first * DT)];
    patient.respiratoryPattern = to;
    for (let i = 1; i * DT < 2.5 * PERIOD; i++) {
      if (then && i === Math.round(then.after / DT)) patient.respiratoryPattern = then.pattern;
      samples.push(model.sample((first + i) * DT));
    }
    return samples;
  }
  const phases = Array.from({ length: 23 }, (_, i) => (i / 23) * PERIOD);

  it.each(PATTERNS.flatMap((from) => PATTERNS.filter((to) => to !== from).map((to) => [from, to] as const)))(
    'de %s a %s, el diafragma no salta desde ninguna fase, ni aunque se cambie de idea',
    (from, to) => {
      for (const at of phases)
        for (const then of [undefined, { after: 0.3, pattern: from }, { after: 1, pattern: 'apnea-expiratory' as const }]) {
          const samples = change(from, to, at, then);
          let step = 0;
          for (let i = 1; i < samples.length; i++)
            step = Math.max(step, Math.abs(samples[i].diaphragmCaudalMm - samples[i - 1].diaphragmCaudalMm));
          const tag = `fase ${(at / PERIOD).toFixed(2)}, ${then ? `${then.pattern} a los ${then.after} s` : 'sin más cambios'}`;
          // La respiración profunda ya mueve 0,11 mm por paso; antes, el cambio movía hasta 30 mm en uno.
          expect(step, tag).toBeLessThan(0.16);
          for (const { volume } of samples) expect(volume >= 0 && volume <= 1, tag).toBe(true);
        }
    },
  );

  it.each([8, 14, 30])('a %i/min, cada cambio parte de la posición y la velocidad que había, también en plena espiración', (rate) => {
    const patient = { ...clonePatient(NORMAL_ADULT), respiratoryRateMin: rate };
    const period = 60 / rate;
    for (const from of PATTERNS)
      for (const to of PATTERNS)
        for (let phase = 0.03; phase < 1; phase += 0.09)
          // cada espera cae antes, a mitad y casi al final de la espiración anterior
          for (const wait of [0.04, 0.15, 0.27, 0.36]) {
            patient.respiratoryPattern = from;
            const model = new RespiratoryModel(patient);
            let t = phase * period;
            for (const next of [to, from, 'apnea-expiratory', 'deep'] as const) {
              const before = model.sample(t);
              patient.respiratoryPattern = next;
              const after = model.sample(t + 1e-7);
              const tag = `${from} → ${next}, fase ${phase.toFixed(2)}, espera ${wait}`;
              expect(Math.abs(after.diaphragmCaudalMm - before.diaphragmCaudalMm), tag).toBeLessThan(1e-4);
              expect(Math.abs(after.diaphragmVelocityMmS - before.diaphragmVelocityMmS), tag).toBeLessThan(1e-3);
              t += wait * period;
            }
          }
  });

  it('pedida la apnea, suelta el aire sin volver a tomarlo y queda quieto antes de 0,4 ciclos', () => {
    for (const at of phases) {
      const samples = change('quiet', 'apnea-expiratory', at);
      const top = samples.reduce((best, s, i) => (s.volume > samples[best].volume ? i : best), 0);
      // si estaba inspirando frena en vez de rebotar; desde ahí solo espira
      expect(top * DT).toBeLessThan(0.1 * PERIOD);
      for (let i = top + 1; i < samples.length; i++) expect(samples[i].volume).toBeLessThanOrEqual(samples[i - 1].volume);
      const quiet = samples.slice(Math.ceil((0.4 * PERIOD) / DT) + 1);
      expect(quiet.length).toBeGreaterThan(1000);
      for (const s of quiet) expect(s).toMatchObject({ cycling: false, phase: 0, volume: 0, diaphragmCaudalMm: 0, volumeRate: 0 });
      // la espiración con la que empieza la apnea no acredita un ciclo de colapsabilidad
      expect(samples.slice(1).some((s) => s.cycling)).toBe(false);
    }
  });

  it('al soltar la apnea empieza una inspiración, y la inspiratoria llega a los 30 mm y los sostiene', () => {
    for (const at of phases) {
      const breath = change('apnea-expiratory', 'quiet', at);
      const cycle = trace('quiet', 0, 0);
      expect(breath[0].volume).toBe(cycle[0].resp.volume);
      const peak = breath.findIndex((s) => s.volume > 0.9999);
      expect(peak * DT).toBeCloseTo(0.4 * PERIOD, 1);
      expect(breath[1].cycling).toBe(true);
      expect(change('apnea-expiratory', 'apnea-inspiratory', at).at(-1)).toMatchObject({ phase: 0.4, volume: 1, diaphragmCaudalMm: 30 });
    }
  });
});
