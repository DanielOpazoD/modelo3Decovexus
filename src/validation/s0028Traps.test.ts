// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import type { StartPoint } from '../app/startPoints';
import {
  ABDOMINAL_HYPERTENSION,
  CIRRHOSIS_PULMONARY_HYPERTENSION,
  MECHANICAL_VENTILATION,
  NORMAL_ADULT,
  PORTAL_REVERSAL_CONGESTION,
  SEVERE_CONGESTION,
  TRICUSPID_REGURGITATION,
} from '../cases';
import { prfFromNyquistCms } from '../core/units';
import type { CaptureResult } from '../doppler/capture';
import type { PatientState } from '../physiology/patientState';
import type { VesselId } from '../physiology/vessels';
import { CONVEX_C35 } from '../probe/probe';
import { RENAL_ENVELOPE_FACTOR, classifyPortal, classifyVexusC } from '../vexus/classification';
import { measurePhysiologyTruth } from '../vexus/measurements';
import { acquire, openSession, placeGate, probeAt } from './support/studentChain';

/**
 * Los casos trampa (decisión 82) por la cadena del alumno en s0028, desde las ventanas del menú y en apnea. VSH y porta
 * a ±40 cm/s, con ±80 en la VSH de la PIA alta por aliasing. La renal se toma hasta el límite de profundidad (±92 cm/s), la
 * escala que peor resuelve una S pequeña. Hasta la decisión 395 la cirrosis daba 2: la renal, tomada a 57° del vaso, salía
 * bifásica con la verdad monofásica (S/D 0,23). Aquí la renal debe dar la clase exacta de la verdad, sin la tolerancia de clase
 * vecina junto al umbral.
 */
beforeAll(() => {
  loadS0028();
}, 60_000);

function examine(base: PatientState) {
  const session = openSession(base, 'apnea-expiratory');
  expect(session.scene.identity.person).toBe('s0028');
  const measure = <K extends 'hepatic' | 'portal' | 'renal'>(kind: K, window: string, vessels: VesselId[]): CaptureResult[K] => {
    const contact = probeAt(session, window as never);
    const best = placeGate(session, contact, vessels, { acoustic: false, maxDepthMm: 170 });
    expect(best, `${kind} sin vaso en ${window}`).not.toBeNull();
    const nyquistCms = kind === 'hepatic' && base === ABDOMINAL_HYPERTENSION ? 80 : 40;
    const requestedPrfHz = kind === 'renal' ? 6000 : prfFromNyquistCms(nyquistCms, CONVEX_C35.f0Doppler);
    const prfHz = Math.min(requestedPrfHz, Math.floor((0.9 * 1_540_000) / (2 * best!.r)));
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
  return { truth: measurePhysiologyTruth(engine, { fromT: engine.clock.t - 10, toT: engine.clock.t }), hepatic, portal, renal };
}

/**
 * Con S/D 0,22–0,23 de verdad, a ±92 cm/s la S se lee en 5 bins y la D en 16–17: sin descontar el ensanche del espectro (decisión 569)
 * salían «bifásicas» 17 de 124 tomas del grave y 44 de 124 de la cirrosis. `diuresisMl` se retira antes de medir, con 100 s de efecto.
 */
const SEEDS = [0, 1, 2, 3];
function renalTakes(
  base: PatientState,
  seed: number,
  o: { diuresisMl?: number; window?: StartPoint['id']; prfHz?: number; wallFilterHz?: number } = {},
) {
  const { diuresisMl = 0, window = 'renal', prfHz = 6000, wallFilterHz } = o;
  const session = openSession(base, 'apnea-expiratory', seed);
  if (diuresisMl) {
    const until = session.engine.clock.t + 100;
    session.engine.intervene({ kind: 'diuresis', volumeMl: diuresisMl });
    while (session.engine.clock.t < until) session.engine.step();
  }
  const contact = probeAt(session, window),
    best = placeGate(session, contact, ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'], { acoustic: false, maxDepthMm: 170 })!;
  const { captures } = acquire(session, contact, best, 'renal', {
    prfHz: Math.min(prfHz, Math.floor((0.9 * 1_540_000) / (2 * best.r))),
    wallFilterHz,
    gateMm: Math.min(4, 2 * best.bd),
    seconds: 20.5,
    firstAt: 8.5,
    captureEvery: 0.4,
  });
  const { t } = session.engine.clock;
  return {
    truth: measurePhysiologyTruth(session.engine, { fromT: t - 12, toT: t }).renalPattern,
    read: captures.map(({ m }) => (m && !m.quality.issue ? m.pattern : 'sin medida')),
  };
}

describe('s0028: casos trampa y congestión grave por la cadena del alumno (decisiones 82 y 395)', () => {
  // Cada semilla en su caso, para que ninguno agote el plazo en un equipo lento.
  describe.each([SEVERE_CONGESTION, CIRRHOSIS_PULMONARY_HYPERTENSION])('$label', (base) => {
    it.each(SEEDS)('semilla %i: las 31 tomas de la renal salen monofásicas a ±92 cm/s (decisión 569)', (seed) => {
      expect(renalTakes(base, seed)).toEqual({ truth: 'monophasic', read: Array(31).fill('monophasic') });
    });
  });

  // El límite del otro lado: S/D 0,31–0,32 de verdad. Descontando un bin entero salían monofásicas 92 de estas 124 tomas. La mitad se lee
  // con S en 5 bins y D en 15, a 0,15 bins del corte: si un cambio de la señal la pone roja, mira primero esas lecturas. Con la IT toda
  // funcional, como era el caso hasta la decisión 571: con su parte orgánica la vena sigue monofásica tras el diurético.
  it.each(SEEDS)(
    'fallo derecho refractario con la IT funcional tras retirar 500 mL, semilla %i: las 31 tomas salen bifásicas a ±92 cm/s',
    (seed) => {
      expect(renalTakes({ ...PORTAL_REVERSAL_CONGESTION, organicTricuspidFraction: 0 }, seed, { diuresisMl: 500 })).toEqual({
        truth: 'biphasic',
        read: Array(31).fill('biphasic'),
      });
    },
  );

  // Decisión 571. Tras retirar 500 mL la vena del grave se para entre la S y la D, pero su valle se traza en el suelo + 1 bin (2,5 cm/s):
  // contado como flujo, salían «continuas» 8 de 12 tomas con la escala y el filtro con que la app abre el riñón.
  it.each(SEEDS)(
    'congestión grave tras retirar 500 mL, semilla %i: la renal sale bifásica con el ajuste de partida (decisión 571)',
    (seed) => {
      const prfHz = prfFromNyquistCms(40, CONVEX_C35.f0Doppler);
      const { truth, read } = renalTakes(SEVERE_CONGESTION, seed, { diuresisMl: 500, prfHz, wallFilterHz: 20 });
      expect(truth).toBe('biphasic');
      expect(read).toHaveLength(31);
      expect(read.filter((p) => p !== 'biphasic')).toEqual([]);
    },
  );

  // La verdad decide el patrón con lo que leería la envolvente en esa puerta: el centro de la luz por el coseno del ángulo.
  it('el factor de la envolvente renal es el de la puerta que busca la técnica en la ventana renal (decisión 571)', () => {
    const session = openSession(NORMAL_ADULT, 'apnea-expiratory');
    const best = placeGate(session, probeAt(session, 'renal'), ['interlobarVein2'], { acoustic: false, maxDepthMm: 170 })!;
    const n = session.scene.vesselById.get('interlobarVein2')!.profileN;
    expect(n).toBe(3);
    expect(Math.abs((((n + 2) / n) * best.cosAngle) / RENAL_ENVELOPE_FACTOR - 1)).toBeLessThan(0.05);
  });

  // Desde la ventana hepatorrenal la puerta cae en la interlobar 3, a 80° del haz. Se lee a unos 3 cm/s con el suelo en 1,9: el valle no se
  // ve, pero no es una pausa (decisión 570).
  describe.each([NORMAL_ADULT, MECHANICAL_VENTILATION])('$label, desde la ventana hepatorrenal', (base) => {
    it.each(SEEDS)('semilla %i: ninguna de las 31 tomas de la renal sale bifásica a ±40 cm/s', (seed) => {
      // la escala y el filtro con que la app abre el riñón
      const prfHz = prfFromNyquistCms(40, CONVEX_C35.f0Doppler);
      const { truth, read } = renalTakes(base, seed, { window: 'hepatorenal', prfHz, wallFilterHz: 20 });
      expect(truth).toBe('continuous');
      expect(read).toHaveLength(31);
      expect(read.filter((p) => p !== 'continuous' && p !== 'indeterminate')).toEqual([]);
    });
  });

  // Medido el 15-11-2026: PIA 0, IT 2, VM 1, cirrosis 3 (antes de la 395, 2) y grave 3, con la renal de la verdad en los cinco.
  for (const [base, expectedGrade] of [
    [ABDOMINAL_HYPERTENSION, 0],
    [TRICUSPID_REGURGITATION, 2],
    [MECHANICAL_VENTILATION, 1],
    [CIRRHOSIS_PULMONARY_HYPERTENSION, 3],
    [SEVERE_CONGESTION, 3],
  ] as const)
    it(`${base.label}: en apnea lo medido coincide con la verdad y da grado ${expectedGrade}`, () => {
      const { truth, hepatic, portal, renal } = examine(base);
      expect(hepatic.pattern).toBe(truth.hepaticPattern);
      expect(classifyPortal(portal.pulsatilityFraction) === 'severe').toBe(classifyPortal(truth.portalPF) === 'severe');
      expect(Math.abs(portal.pulsatilityFraction - truth.portalPF)).toBeLessThan(10);
      expect(renal.pattern).toBe(truth.renalPattern);
      const grade = classifyVexusC({
        ivcMaxDiameterMm: truth.ivcMaxMm,
        hepatic: hepatic.pattern,
        portalPulsatilityFraction: portal.pulsatilityFraction,
        renal: renal.pattern,
      });
      expect(grade.grade).toBe(expectedGrade);
    });
});
