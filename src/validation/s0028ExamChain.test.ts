// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { Tissue } from '../anatomy/tissues';
import { buildVesselTree } from '../anatomy/vesselTree';
import type { GatePlacement } from '../app/gatePlacement';
import { ABDOMINAL_HYPERTENSION, AF_MODERATE_CONGESTION, NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import { prfFromNyquistCms } from '../core/units';
import { automaticRenalStasis, type CaptureResult } from '../doppler/capture';
import type { PatientState } from '../physiology/patientState';
import type { VesselId } from '../physiology/vessels';
import { probeContact, type ProbeContact } from '../probe/contact';
import { CONVEX_C35, pointOnLine } from '../probe/probe';
import { classifyPortal, classifyVexusC } from '../vexus/classification';
import { measurePhysiologyTruth } from '../vexus/measurements';
import { AnatomyScene } from './support/legacyPerson/scene';
import { acquire, openSession, placeGate, probeAt, type ChainSession } from './support/studentChain';

/**
 * La cadena del alumno de `examChain.test.ts` sobre s0028 (decisión 392): puerta PW desde sus propias ventanas → espectro →
 * medida → grado VExUS, con la misma técnica (suprahepática y porta a ±40 cm/s, renal hasta el límite de la profundidad).
 * Hasta la decisión 392 nadie la había pasado por esta persona: el área de flujo de sus suprahepáticas, la de su TAC (3,4 mm de
 * radio la derecha), hacía la VSH 2,7 veces más rápida que la del adulto de referencia; se plegaba a la escala de partida y la
 * congestión grave daba grado 2.
 */
beforeAll(() => {
  loadS0028();
}, 60_000);

const TERRITORIES = [
  { kind: 'hepatic', window: 'intercostal', vessels: ['hvRight'] },
  { kind: 'portal', window: 'portalTrunk', vessels: ['pvTrunk'] },
  { kind: 'renal', window: 'renal', vessels: ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'] },
] as const;

/** Donde pulsa quien mira la imagen: el punto de la sección visible del vaso más alejado de su pared, sin mirar el ángulo ni la ventana. */
function visibleCentre(session: ChainSession, contact: ProbeContact, vessel: VesselId): GatePlacement {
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

function examine(base: PatientState) {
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

describe('s0028: cadena completa del alumno desde sus ventanas (decisión 392)', () => {
  // Una sola puerta en el borde de la vena dependía de centésimas de milímetro de pared y de la semilla. Lo que debe cumplirse es del
  // conjunto: doce puertas alrededor del centro visible por tres semillas, casi todas válidas y ninguna con un patrón falso.
  describe('las puertas renales hasta 2 mm fuera del centro miden la vena continua, sin pausas', () => {
    const pose = { phi: 3.27173, z: -129.9244, yaw: -0.39732, rock: 0.19686, tilt: -0.13178, lift: 0 };
    const SEEDS = [0, 1000, 2000];
    const valid: Record<number, number> = {};
    // Cada semilla en su caso: con cobertura, en la CI, las tres juntas rozaban el plazo.
    it.each(SEEDS)('semilla %i: ninguna puerta válida con un patrón falso', (seed) => {
      const session = openSession(NORMAL_ADULT, 'apnea-expiratory', seed);
      for (let i = 0; i < 1000; i++) session.engine.step();
      const contact = probeContact(pose, CONVEX_C35, session.scene.torso);
      session.anatomy.setProbeCompression(contact);
      const centre = visibleCentre(session, contact, 'interlobarVein1');
      valid[seed] = 0;
      for (const dr of [-1, 0, 1, 2])
        for (const dTheta of [-0.012, 0, 0.012]) {
          const gate = { ...centre, theta: centre.theta + dTheta, r: centre.r + dr };
          const { captures, track } = acquire(session, contact, gate, 'renal', { prfHz: 1364, seconds: 5, wallFilterHz: 20 });
          const m = captures.at(-1)?.m;
          if (!m || m.quality.issue) continue;
          const tag = `${dr} mm, ${dTheta} rad`;
          valid[seed]++;
          expect(m.pattern, tag).toBe('continuous');
          expect(m.anterogradeSign, tag).toBe(-1);
          expect(automaticRenalStasis(m, track, 128 / 1364, m.measuredBeats, false), tag).toEqual({
            fraction: 0,
            beats: 3,
            cycles: m.measuredBeats.slice(-3).map(({ tR, rr }) => ({ beat: [tR, tR + rr], pauses: [] })),
          });
        }
    });
    it('casi todas son válidas: 32 de 36', () => {
      expect(Object.keys(valid), 'las semillas deben correr antes').toHaveLength(SEEDS.length);
      expect(SEEDS.reduce((sum, seed) => sum + valid[seed], 0)).toBeGreaterThanOrEqual(32);
    });
  });

  // El azar del moteado deja alguna toma suelta con un hueco más largo que el recuperable. En la fibrilación, además, el valle de algún
  // latido (2,4 cm/s) queda bajo el suelo de la banda a 6 kHz; a la escala de la aplicación todas salen continuas.
  describe.each([
    { base: NORMAL_ADULT, window: 'renal', takes: 10, least: 9 },
    { base: NORMAL_ADULT, window: 'hepatorenal', takes: 5, least: 4 },
    { base: AF_MODERATE_CONGESTION, window: 'hepatorenal', takes: 10, least: 7 },
  ] as const)(
    '$base.label, $window: la arteria que comparte la puerta no hace bifásica la interlobar 1 (decisión 566)',
    ({ base, window, takes, least }) => {
      const read: string[] = [];
      // Cada toma en su caso: con cobertura, en la CI, una sola tarda más de medio minuto.
      it.each(Array.from({ length: takes }, (_, i) => i))('toma %i, en su centro visible', (i) => {
        const session = openSession(base, 'apnea-expiratory', i * 1000),
          contact = probeAt(session, window),
          gate = visibleCentre(session, contact, 'interlobarVein1');
        const m = acquire(session, contact, gate, 'renal', { prfHz: 6000, seconds: 8.5, wallFilterHz: 20 }).captures.at(-1)?.m;
        expect(m).toBeTruthy();
        read[i] = m!.quality.issue ?? m!.pattern;
      });
      it(`continuas, ${least} de ${takes} o más`, () => {
        expect(read, 'las tomas deben correr antes').toHaveLength(takes);
        expect(read.filter((r) => r === 'continuous').length, read.join(', ')).toBeGreaterThanOrEqual(least);
      });
    },
  );

  it('con apoyo oblicuo distingue el semiplano venoso incluso al subir el filtro de pared', () => {
    const session = openSession(SEVERE_CONGESTION, 'apnea-expiratory');
    while (session.engine.clock.t < 30) session.engine.step();
    const pose = { phi: 3.2661, z: -127.0311, yaw: -0.549, rock: 0.22655, tilt: -0.14592, lift: 0 };
    const contact = probeContact(pose, CONVEX_C35, session.scene.torso);
    session.anatomy.setProbeCompression(contact);
    const gate = { theta: 0.06241, r: 86.1, bd: 1, cosAngle: 0.52, vessel: 'interlobarVein3' as const };
    for (const [wallFilterHz, pattern] of [
      [95, 'indeterminate'],
      [20, 'monophasic'],
    ] as const) {
      const { captures } = acquire(session, contact, gate, 'renal', {
        prfHz: prfFromNyquistCms(60, CONVEX_C35.f0Doppler),
        seconds: 8,
        wallFilterHz,
        focusMm: 90,
      });
      const m = captures.at(-1)?.m;
      expect(m?.quality.issue).toBeNull();
      expect(m?.anterogradeSign).toBe(-1);
      expect(m?.pattern).toBe(pattern);
    }
  });

  it('las suprahepáticas de s0028 fluyen con el área de referencia, no con la de su TAC', () => {
    const scene = new AnatomyScene(NORMAL_ADULT);
    const areas = scene.vesselAreas();
    // La referencia: el calibre basal de `vesselTree.ts` (desembocadura 8–10 mm, B.2) con que se calibró la fisiología.
    const reference = buildVesselTree(scene.kidneyRight, scene.kidneyLeft, true).vessels;
    for (const id of ['hvRight', 'hvMiddle', 'hvLeft', 'hvCommonTrunk'] as const) {
      const r = reference.find((v) => v.id === id && v.flowFactor === undefined)!.refRadius;
      expect(areas[id], id).toBeCloseTo(Math.PI * r * r, 6);
    }
    // Su TAC daba 3,4 mm de radio a la derecha (36 mm²); la referencia, 5,6 (99 mm²).
    expect(areas.hvRight).toBeGreaterThan(90);
  });

  for (const [base, expectedGrade] of [
    [NORMAL_ADULT, 0],
    [SEVERE_CONGESTION, 3],
    [AF_MODERATE_CONGESTION, 1],
  ] as const)
    it(`${base.label}: lo medido coincide con la verdad, sin plegado a la escala de partida, y da grado ${expectedGrade}`, () => {
      const { truth, hepatic, portal, renal } = examine(base);
      expect(hepatic, 'medición hepática').not.toBeNull();
      expect(portal, 'medición portal').not.toBeNull();
      expect(renal, 'medición renal').not.toBeNull();
      // Con el área del TAC la VSH del sano daba S 59 cm/s y «aliasing» a ±40 cm/s.
      expect(hepatic!.quality.issue, 'calidad hepática').toBeNull();
      expect(portal!.quality.issue, 'calidad portal').toBeNull();
      expect(renal!.quality.issue, 'calidad renal').toBeNull();
      expect(hepatic!.pattern).toBe(truth.hepaticPattern);
      expect(classifyPortal(portal!.pulsatilityFraction)).toBe(classifyPortal(truth.portalPF));
      expect(Math.abs(portal!.pulsatilityFraction - truth.portalPF)).toBeLessThan(8);
      // Misma tolerancia que `examChain`: a menos de 0,1 del umbral S = 30 % de D se acepta la clase vecina.
      const ratio = truth.rvS / truth.rvD;
      if (Math.abs(ratio - 0.3) < 0.1 && ['monophasic', 'biphasic'].includes(truth.renalPattern))
        expect(['monophasic', 'biphasic']).toContain(renal!.pattern);
      else expect(renal!.pattern).toBe(truth.renalPattern);
      const grade = classifyVexusC({
        ivcMaxDiameterMm: truth.ivcMaxMm,
        hepatic: hepatic!.pattern,
        portalPulsatilityFraction: portal!.pulsatilityFraction,
        renal: renal!.pattern,
      });
      expect(grade.status).toBe('complete');
      expect(grade.grade).toBe(expectedGrade);
      // VSH del sano en el rango publicado de la onda S (22–43 cm/s); medido el 15-11-2026: 22,2 (con el área del TAC, 58,6).
      if (base === NORMAL_ADULT) expect(hepatic!.sPeak).toBeLessThan(43);
    });

  // La otra ventana hepática del protocolo: la VSH izquierda desde la subcostal (decisión 547; hasta entonces, la media). Con el área del TAC el sano se leía «grave» y la
  // congestión grave «leve», ambos con aliasing; con la de referencia, el patrón de la verdad en los tres casos.
  for (const base of [NORMAL_ADULT, SEVERE_CONGESTION, AF_MODERATE_CONGESTION])
    it(`${base.label}: la VSH izquierda desde la subcostal, en apnea, da el patrón de la verdad sin plegado`, () => {
      const session = openSession(base, 'apnea-expiratory');
      const contact = probeAt(session, 'subcostal');
      const best = placeGate(session, contact, ['hvLeft'], { acoustic: false, maxDepthMm: 170 })!;
      expect(best).not.toBeNull();
      const prfHz = Math.min(prfFromNyquistCms(40, CONVEX_C35.f0Doppler), Math.floor((0.9 * 1_540_000) / (2 * best.r)));
      const { captures } = acquire(session, contact, best, 'hepatic', { prfHz, seconds: 8.5, gateMm: Math.min(4, 2 * best.bd) });
      const m = captures.at(-1)?.m;
      const { engine } = session;
      const truth = measurePhysiologyTruth(engine, { fromT: engine.clock.t - 10, toT: engine.clock.t });
      expect(m?.quality.issue).toBeNull();
      expect(m?.pattern).toBe(truth.hepaticPattern);
    });

  it('PIA alta: la D acelerada se pliega a ±40 y permite medir la S invertida a ±80 cm/s', () => {
    for (const [scale, issue] of [
      [40, 'aliasing'],
      [80, null],
    ] as const) {
      const session = openSession(ABDOMINAL_HYPERTENSION, 'apnea-expiratory');
      const contact = probeAt(session, 'intercostal');
      const best = placeGate(session, contact, ['hvRight'], { acoustic: true, maxDepthMm: 170 });
      expect(best).not.toBeNull();
      const prfHz = Math.min(prfFromNyquistCms(scale, CONVEX_C35.f0Doppler), Math.floor((0.9 * 1_540_000) / (2 * best!.r)));
      const { captures } = acquire(session, contact, best!, 'hepatic', { prfHz, seconds: 10, gateMm: Math.min(4, 2 * best!.bd) });
      const m = captures.at(-1)?.m;
      expect(m?.quality.issue).toBe(issue);
      if (issue === null) expect(m?.pattern).toBe('severe');
    }
  });

  // La porta desde la ventana del menú que la enseña en eje largo (la subcostal, decisión 386): `portalTrunk` es un preset de
  // calibración fuera del menú. En apnea, la PF de la verdad en los tres casos (medido el 15-11-2026: 18/13, 70/76, 36/36).
  for (const base of [NORMAL_ADULT, SEVERE_CONGESTION, AF_MODERATE_CONGESTION])
    it(`${base.label}: la PF portal desde la subcostal del menú, en apnea, coincide con la verdad`, () => {
      const session = openSession(base, 'apnea-expiratory');
      const contact = probeAt(session, 'portalSubcostal');
      const best = placeGate(session, contact, ['pvTrunk'], { acoustic: false, maxDepthMm: 170 })!;
      expect(best).not.toBeNull();
      const prfHz = Math.min(prfFromNyquistCms(40, CONVEX_C35.f0Doppler), Math.floor((0.9 * 1_540_000) / (2 * best.r)));
      const { captures } = acquire(session, contact, best, 'portal', { prfHz, seconds: 8.5, gateMm: Math.min(4, 2 * best.bd) });
      const m = captures.at(-1)?.m;
      const beats = m?.measuredBeats ?? [];
      expect(beats.length).toBeGreaterThan(0);
      const last = beats.at(-1)!;
      const truthPF = measurePhysiologyTruth(session.engine, { fromT: beats[0].tR - 1e-6, toT: last.tR + last.rr + 1e-6 }).portalPF;
      expect(m?.quality.issue).toBeNull();
      expect(classifyPortal(m!.pulsatilityFraction)).toBe(classifyPortal(truthPF));
      expect(Math.abs(m!.pulsatilityFraction - truthPF)).toBeLessThan(8);
    });
});
