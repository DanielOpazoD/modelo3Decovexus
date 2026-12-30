// @tier slow
import { beforeAll, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { ABDOMINAL_HYPERTENSION, PORTAL_REVERSAL_CONGESTION } from '../cases';
import { mmsToCms, prfFromNyquistCms } from '../core/units';
import type { CaptureResult } from '../doppler/capture';
import type { VesselId } from '../physiology/vessels';
import { CONVEX_C35 } from '../probe/probe';
import { classifyPortal, classifyVexusC } from '../vexus/classification';
import { measurePhysiologyTruth } from '../vexus/measurements';
import { acquire, openSession, placeGate, probeAt } from './support/studentChain';

/**
 * La congestión con flujo portal invertido (decisión 394) por la cadena del alumno en s0028, desde las ventanas del menú y a la
 * escala de partida (±40 cm/s; la renal hasta el límite de profundidad): el grado 3 y la porta invertida se miden, no se
 * asignan. Medido el 15-11-2026: VSH S −17 / D 26 cm/s, porta PF 150 % (verdad 152) con el mínimo en −9,8 cm/s, renal
 * monofásica, grado 3.
 */
beforeAll(() => {
  loadS0028();
}, 60_000);

it('s0028: el alumno mide la porta invertida y el grado 3 desde las ventanas del menú', () => {
  const session = openSession(PORTAL_REVERSAL_CONGESTION, 'apnea-expiratory');
  expect(session.scene.identity.person).toBe('s0028');
  const measure = <K extends 'hepatic' | 'portal' | 'renal'>(kind: K, window: string, vessels: VesselId[]): CaptureResult[K] => {
    const contact = probeAt(session, window as never);
    const best = placeGate(session, contact, vessels, { acoustic: false, maxDepthMm: 170 });
    expect(best, `${kind} sin vaso en ${window}`).not.toBeNull();
    const prfHz = Math.min(
      kind === 'renal' ? 6000 : prfFromNyquistCms(40, CONVEX_C35.f0Doppler),
      Math.floor((0.9 * 1_540_000) / (2 * best!.r)),
    );
    const { captures } = acquire(session, contact, best!, kind, { prfHz, seconds: 8.5, gateMm: Math.min(4, 2 * best!.bd) });
    const m = captures.at(-1)?.m ?? null;
    expect(m, `${kind}: sin medida`).not.toBeNull();
    expect(m!.quality.issue, `${kind}: calidad`).toBeNull();
    return m!;
  };
  const hepatic = measure('hepatic', 'intercostal', ['hvRight']);
  const portal = measure('portal', 'portalSubcostal', ['pvTrunk']);
  const renal = measure('renal', 'renal', ['interlobarVein1', 'interlobarVein2', 'interlobarVein3']);
  const { engine } = session;
  const truth = measurePhysiologyTruth(engine, { fromT: engine.clock.t - 10, toT: engine.clock.t });
  expect(hepatic.pattern).toBe('severe');
  // La porta invertida: PF por encima del 100 % y la traza bajo la línea de base en sístole.
  expect(portal.pulsatilityFraction).toBeGreaterThan(110);
  expect(portal.vMin).toBeLessThan(-5);
  expect(classifyPortal(portal.pulsatilityFraction)).toBe(classifyPortal(truth.portalPF));
  expect(renal.pattern).toBe('monophasic');
  const grade = classifyVexusC({
    ivcMaxDiameterMm: truth.ivcMaxMm,
    hepatic: hepatic.pattern,
    portalPulsatilityFraction: portal.pulsatilityFraction,
    renal: renal.pattern,
  });
  expect(grade.status).toBe('complete');
  expect(grade.grade).toBe(3);
});

// Controles del motor (612). Las velocidades son medias de sección, antes de la proyección y del espectro.
function cycles(patient: typeof PORTAL_REVERSAL_CONGESTION) {
  const { engine } = openSession(patient, 'apnea-expiratory');
  while (engine.clock.t < 42.5) engine.step();
  const beats = engine.rhythm.beatsBetween(31, 42.5);
  const last = beats.at(-1)!;
  return engine.samples.filter((s) => s.t >= beats[0].tR && s.t < last.tR + last.rr);
}

it('s0028: transmite el pulso de la aurícula a la cava y al riñón con PAD e IT independientes', () => {
  const results = [18, 22].map((rapMeanMmHg) => {
    const [lower, higher] = [0.7, 1].map((tricuspidRegurgitation) => {
      const samples = cycles({ ...PORTAL_REVERSAL_CONGESTION, rapMeanMmHg, tricuspidRegurgitation });
      const pulse = (key: 'pRa' | 'pIvc' | 'pRenal') => {
        const p = samples.map((s) => s[key]);
        return Math.max(...p) - Math.min(...p);
      };
      const flow = samples.map((s) => s.qRenalVein);
      // Paso uniforme. El cociente de volúmenes cancela dt y es distinto del tiempo de estasis (RVSI).
      const forward = flow.reduce((sum, q) => sum + Math.max(q, 0), 0);
      const back = flow.reduce((sum, q) => sum - Math.min(q, 0), 0);
      const ra = pulse('pRa'),
        cava = pulse('pIvc'),
        renal = pulse('pRenal');
      expect(ra).toBeGreaterThan(cava);
      expect(cava).toBeGreaterThan(renal);
      expect(renal).toBeGreaterThan(0);
      expect(back).toBeLessThan(forward);
      return {
        ra,
        cava,
        renal,
        reversal: back / forward,
        net: (forward - back) / samples.length,
        portalMin: Math.min(...samples.map((s) => mmsToCms(s.velocities.pvTrunk))),
      };
    });
    expect(higher.ra).toBeGreaterThan(lower.ra);
    expect(higher.cava).toBeGreaterThan(lower.cava);
    expect(higher.renal).toBeGreaterThan(lower.renal);
    expect(higher.reversal).toBeGreaterThan(lower.reversal * 2);
    expect(higher.portalMin).toBeLessThan(0);
    expect(lower.portalMin).toBeGreaterThan(0);
    return [lower, higher];
  });
  for (const i of [0, 1]) {
    const [low, high] = results.map((pair) => pair[i]);
    expect(high.reversal).toBeGreaterThan(low.reversal);
    expect(high.net).toBeLessThan(low.net);
    expect(high.portalMin).toBeLessThan(low.portalMin);
  }
});

it('s0028: la presión abdominal acelera la suprahepática derecha aunque baja el pico de caudal conjunto', () => {
  const [low, high] = [7, 16].map((intraAbdominalPressureMmHg) => {
    const samples = cycles({ ...ABDOMINAL_HYPERTENSION, intraAbdominalPressureMmHg });
    const peak = samples.reduce((a, b) => (a.velocities.hvRight > b.velocities.hvRight ? a : b));
    return {
      radius: peak.hvRadiusScale,
      speed: mmsToCms(peak.velocities.hvRight),
      flow: Math.max(...samples.map((s) => s.qHepaticVein)),
    };
  });
  expect(high.radius).toBeLessThan(low.radius);
  expect(high.flow).toBeLessThan(low.flow);
  expect(high.speed).toBeGreaterThan(2 * low.speed);
});
