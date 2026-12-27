import type { StartPoint } from '../../app/startPoints';
import type { PatientState } from '../../physiology/patientState';
import { measurePhysiologyTruth } from '../../vexus/measurements';
import { acquire, openSession, placeGate, probeAt } from './studentChain';

/**
 * Lo que comparten los archivos de los casos trampa sobre s0028 (`s0028Traps*.test.ts`). Era un solo archivo de 16 min en la CI con
 * cobertura, él solo casi todo el plazo de su corredor: repartido en cuatro con las mismas pruebas, cada uno corre en su trabajador (574).
 *
 * Con S/D 0,22–0,23 de verdad, a ±92 cm/s la S se lee en 5 bins y la D en 16–17: sin descontar el ensanche del espectro (decisión 569)
 * salían «bifásicas» 17 de 124 tomas del grave y 44 de 124 de la cirrosis. `diuresisMl` se retira antes de medir, con 100 s de efecto.
 */
export const SEEDS = [0, 1, 2, 3];
export function renalTakes(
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
