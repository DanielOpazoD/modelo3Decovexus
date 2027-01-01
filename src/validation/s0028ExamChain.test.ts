// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { buildVesselTree } from '../anatomy/vesselTree';
import { ABDOMINAL_HYPERTENSION, AF_MODERATE_CONGESTION, NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import { reduceEquipment } from '../app/equipment';
import { defaultEquipment } from '../app/simulator';
import { windowPreset } from '../app/windowPreset';
import { C_RECONSTRUCTION_MM_S, dopplerShiftHz, nyquistVelocityCms, prfFromNyquistCms } from '../core/units';
import { receiverNoiseDb } from '../doppler/sampleVolume';
import { flowBandMinHz } from '../doppler/measureQuality';
import { captureNoiseFloorsDb, halfPlaneEnvelopeHz, spectralDisplayOffsetDb } from '../doppler/spectral';
import { smoothSpectrum } from '../doppler/spectralMeasure';
import { probeContact } from '../probe/contact';
import { CONVEX_C35 } from '../probe/probe';
import { consoleGrey, consolePower } from '../ui/spectralPresentation';
import { classifyPortal, classifyVexusC } from '../vexus/classification';
import { measurePhysiologyTruth } from '../vexus/measurements';
import { AnatomyScene } from './support/legacyPerson/scene';
import { examine } from './support/s0028ExamChain';
import { acquire, openSession, placeGate, probeAt } from './support/studentChain';

/**
 * El diámetro de la VCI aquí es de referencia. El recorrido con calibrador y puertas por clic está en e2e/studentExam.spec.ts.
 * La cadena Doppler de `examChain.test.ts` sobre s0028 (decisión 392): puerta PW desde sus propias ventanas → espectro →
 * medida → grado VExUS, con la misma técnica (suprahepática y porta a ±40 cm/s, renal hasta el límite de la profundidad).
 * Hasta la decisión 392 nadie la había pasado por esta persona: el área de flujo de sus suprahepáticas, la de su TAC (3,4 mm de
 * radio la derecha), hacía la VSH 2,7 veces más rápida que la del adulto de referencia; se plegaba a la escala de partida y la
 * congestión grave daba grado 2.
 */
beforeAll(() => {
  loadS0028();
}, 60_000);

describe('s0028: tres Doppler adquiridos y VCI de referencia (decisión 392)', () => {
  it('en la focalizada del sano aparecen las dos bandas del par sin perder el flujo venoso continuo', () => {
    const session = openSession(NORMAL_ADULT, 'apnea-expiratory');
    while (session.engine.clock.t < 30) session.engine.step();
    const contact = probeAt(session, 'renal');
    const { f0Doppler, halfSector } = CONVEX_C35;
    const { pw, bmode } = windowPreset('renal', f0Doppler).reduce(
      (e, cmd) => reduceEquipment(e, cmd, { halfSectorRad: halfSector, cMmS: C_RECONSTRUCTION_MM_S }),
      defaultEquipment(),
    );
    // La misma técnica que en el examen, sin buscar el centro arterial por separado.
    const gate = placeGate(session, contact, ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'], {
      acoustic: false,
      maxDepthMm: 170,
    });
    expect(gate?.vessel).toBe('interlobarVein2');
    const { gateMm, prfHz, wallFilterHz } = pw;
    const { captures, track } = acquire(session, contact, gate!, 'renal', {
      gateMm,
      prfHz,
      wallFilterHz,
      focusMm: bmode.focusMm,
      seconds: 7,
    });
    const m = captures.at(-1)?.m;
    expect(m?.quality.issue).toBeNull();
    expect(m?.pattern).toBe('continuous');
    expect(m?.anterogradeSign).toBe(-1);
    expect(session.engine.samples.every((s) => s.qRenalVein >= 0)).toBe(true);
    expect(track.some(({ vessels: v }) => v.interlobarArtery2 && v.interlobarVein2)).toBe(true);
    // Solo en este control sin reflujo, banda positiva >10 cm/s mientras hay vena >2 cm/s.
    // Regresión del encuadre (611), sin valor diagnóstico ni uso para clasificar el patrón.
    const cols = smoothSpectrum(session.chain.spectral.columns);
    const floors = captureNoiseFloorsDb(cols);
    const paired = cols.filter((c, i) => {
      const n = c.powerDb.length,
        min = flowBandMinHz(wallFilterHz, prfHz, n);
      const band = (sign: 1 | -1) => Math.abs(halfPlaneEnvelopeHz(c, n, floors[i], sign, min));
      return band(1) > dopplerShiftHz(100, f0Doppler) && band(-1) > dopplerShiftHz(20, f0Doppler);
    });
    expect(paired.length / cols.length).toBeGreaterThan(0.4);

    // Contraste a ±40 cm/s (614). La banda arterial débil y la vena han de destacar a la vez.
    const { columns, hop } = session.chain.spectral;
    const visible = columns.filter((c, i) => {
      const p = consolePower(c, columns[i - 1], hop / prfHz);
      const grey = (v: number) => consoleGrey(p[Math.round((0.5 + v / 80) * p.length)] + spectralDisplayOffsetDb(p.length));
      return Math.max(grey(10), grey(12), grey(14), grey(16)) > 70 && grey(-5) > 100 && grey(36) < 30;
    });
    expect(visible.length / columns.length).toBeGreaterThan(0.4);

    // 616. En esta toma sin reflujo, comparar la anchura de la banda positiva a velocidades arteriales similares.
    // Usar la potencia de la FFT antes de la curva de gris, descontando el ruido y los primeros 2,5 cm/s.
    const { samples, clock } = session.engine;
    const u = samples.map((s) => s.velocities.interlobarArtery2);
    const peak = Math.max(...u);
    const n = columns[0].powerDb.length;
    const bin = (2 * nyquistVelocityCms(prfHz, f0Doppler)) / n;
    const noise = 10 ** (receiverNoiseDb(0, n) / 10);
    const widths = { rising: [] as number[], falling: [] as number[] };
    for (const { t, powerDb } of columns) {
      const j = Math.round((t - samples[0].t) / clock.dt);
      const rate = (u[j] - u[j - 1]) / (clock.dt * u[j]);
      if (Math.abs(rate) <= 2 || u[j] <= 0.55 * peak || u[j] >= 0.8 * peak) continue;
      let total = 0,
        first = 0,
        second = 0;
      for (let k = n / 2 + Math.ceil(2.5 / bin); k < n; k++) {
        const p = Math.max(0, 10 ** (powerDb[k] / 10) - noise);
        const v = (k - n / 2) * bin;
        total += p;
        first += v * p;
        second += v * v * p;
      }
      widths[rate > 0 ? 'rising' : 'falling'].push(Math.sqrt(second / total - (first / total) ** 2));
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    // Margen de un cuarto de bin para la media de muchas columnas de esta semilla. Antes 0,04 cm/s.
    expect(Math.min(widths.rising.length, widths.falling.length)).toBeGreaterThan(40);
    expect(avg(widths.falling) - avg(widths.rising)).toBeGreaterThan(0.25 * bin);
  });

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

  it('PIA alta: si la PF cruza el 30 % en una puerta parcial, recolocar permite medir los mismos cuatro latidos (633)', () => {
    // Coordenadas de la auditoría, sin búsqueda de la puerta óptima ni corrección desde el motor.
    const r = 95.05369850858168;
    for (const offset of [0, 2]) {
      const session = openSession(ABDOMINAL_HYPERTENSION, 'apnea-expiratory');
      const { engine } = session;
      while (engine.clock.t < 30) engine.step();
      const contact = probeAt(session, 'portal');
      const theta = -0.08386396664923707 + offset / (CONVEX_C35.curvatureRadius + r);
      const { captures } = acquire(session, contact, { theta, r }, 'portal', {
        seconds: 8,
        focusMm: 100,
        gateMm: 4,
        wallFilterHz: 20,
        prfHz: prfFromNyquistCms(40, CONVEX_C35.f0Doppler),
      });
      const m = captures.at(-1)!.m!;
      expect(m.measuredBeats).toHaveLength(4);
      const last = m.measuredBeats.at(-1)!;
      const reference = measurePhysiologyTruth(engine, { fromT: m.measuredBeats[0].tR - 1e-6, toT: last.tR + last.rr + 1e-6 }).portalPF;
      expect(classifyPortal(reference)).toBe('normal');
      if (!offset) {
        expect(m.quality.issue).toBe('intermittent');
        expect(new Set(m.pulsatilityByBeat.map(classifyPortal))).toEqual(new Set(['normal', 'mild']));
      } else {
        expect(m.quality.issue).toBeNull();
        expect(classifyPortal(m.pulsatilityFraction)).toBe(classifyPortal(reference));
        expect(Math.abs(m.pulsatilityFraction - reference)).toBeLessThan(2);
      }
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
