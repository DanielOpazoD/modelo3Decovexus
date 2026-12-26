import { expect } from 'vitest';
import { Tissue } from '../../anatomy/tissues';
import type { GatePlacement } from '../../app/gatePlacement';
import { prfFromNyquistCms } from '../../core/units';
import type { CaptureResult } from '../../doppler/capture';
import type { PatientState } from '../../physiology/patientState';
import type { VesselId } from '../../physiology/vessels';
import type { ProbeContact } from '../../probe/contact';
import { CONVEX_C35, pointOnLine } from '../../probe/probe';
import { measurePhysiologyTruth } from '../../vexus/measurements';
import { acquire, openSession, placeGate, probeAt, type ChainSession } from './studentChain';

/**
 * Lo que comparten los archivos de la cadena del alumno sobre s0028 (`s0028ExamChain*.test.ts`, decisión 392). Era un solo archivo
 * de 27 min en la CI, más que el resto de core junto en su corredor: repartido en cuatro, cada uno corre en su trabajador (574).
 */
const TERRITORIES = [
  { kind: 'hepatic', window: 'intercostal', vessels: ['hvRight'] },
  { kind: 'portal', window: 'portalTrunk', vessels: ['pvTrunk'] },
  { kind: 'renal', window: 'renal', vessels: ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'] },
] as const;

/** Donde pulsa quien mira la imagen: el punto de la sección visible del vaso más alejado de su pared, sin mirar el ángulo ni la ventana. */
export function visibleCentre(session: ChainSession, contact: ProbeContact, vessel: VesselId): GatePlacement {
  let best: GatePlacement | null = null;
  for (let theta = -0.56; theta < 0.57; theta += 0.008)
    for (let r = 25; r < 160; r += 0.8) {
      const c = session.anatomy.classifyWorld(pointOnLine(contact.frame, CONVEX_C35, theta, r), session.engine.sample);
      if (c.vessel === vessel && c.tissue === Tissue.Blood && !(c.boundaryDistance <= (best?.bd ?? 0)))
        best = { theta, r, bd: c.boundaryDistance, cosAngle: 1, vessel };
    }
  if (!best) throw new Error(`${vessel} no se ve`);
  return best;
}

export function examine(base: PatientState) {
  const session = openSession(base, 'apnea-expiratory');
  expect(session.scene.identity.person).toBe('s0028');
  const observed: Record<string, unknown> = {};
  for (const ter of TERRITORIES) {
    const contact = probeAt(session, ter.window);
    // El tronco se mide en el centro de su sección visible, donde pulsa quien mira la imagen: `placeGate` no distingue el centro a partir
    // de 3 mm de la pared y, por una centésima de ángulo, iba a un extremo: 2 de 16 tomas de la congestión grave, «intermitentes».
    const best =
      ter.kind === 'portal'
        ? visibleCentre(session, contact, 'pvTrunk')
        : placeGate(session, contact, [...ter.vessels], { acoustic: false, maxDepthMm: 170 });
    expect(best, `${base.id}: ${ter.kind} sin vaso en la ventana ${ter.window}`).not.toBeNull();
    const prfHz = Math.min(
      ter.kind === 'renal' ? 6000 : prfFromNyquistCms(40, CONVEX_C35.f0Doppler),
      Math.floor((0.9 * 1_540_000) / (2 * best!.r)),
    );
    const { captures } = acquire(session, contact, best!, ter.kind, { prfHz, seconds: 8.5, gateMm: Math.min(4, 2 * best!.bd) });
    observed[ter.kind] = captures.at(-1)?.m ?? null;
  }
  const { engine } = session;
  return {
    truth: measurePhysiologyTruth(engine, { fromT: engine.clock.t - 10, toT: engine.clock.t }),
    hepatic: observed.hepatic as CaptureResult['hepatic'] | null,
    portal: observed.portal as CaptureResult['portal'] | null,
    renal: observed.renal as CaptureResult['renal'] | null,
  };
}
