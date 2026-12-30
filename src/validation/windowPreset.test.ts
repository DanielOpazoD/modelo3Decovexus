import { expect, it } from 'vitest';
import { AcquisitionEquipment } from '../app/acquisitionEquipment';
import { CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import { windowPreset } from '../app/windowPreset';
import { S0028_POINTS } from '../app/startPoints';
import { reduceEquipment } from '../app/equipment';
import { defaultEquipment } from '../app/simulator';
import { C_RECONSTRUCTION_MM_S, nyquistVelocityCms, prfFromNyquistCms } from '../core/units';
import { CONVEX_C35 } from '../probe/probe';
import { TGC_BANDS } from '../ultrasound/tgcBands';

const ctx = { halfSectorRad: CONVEX_C35.halfSector, cMmS: C_RECONSTRUCTION_MM_S };
it('cada ventana reemplaza los ajustes heredados sin elegir vaso ni cambiar modo', () => {
  for (const sp of S0028_POINTS) {
    let changed = defaultEquipment();
    changed.bmode.gainDb = 20;
    changed.bmode.tgcDb = Array<number>(TGC_BANDS).fill(15);
    changed.color = { ...changed.color, invert: true, prfHz: 500, wallFilterHz: 300, gainDb: -10, theta0: 0.2, theta1: 0.5 };
    changed.pw = {
      ...changed.pw,
      prfHz: 500,
      wallFilterHz: 300,
      gainDb: 20,
      baselineShift: 0.45,
      baselineAuto: false,
      angleCorrection: 1,
      invert: true,
      gateMm: 10,
      sweepMmS: 100,
      theta: 0.5,
      depthMm: 150,
    };
    let fresh = defaultEquipment();
    for (const cmd of windowPreset(sp.id, CONVEX_C35.f0Doppler)) {
      changed = reduceEquipment(changed, cmd, ctx);
      fresh = reduceEquipment(fresh, cmd, ctx);
    }
    expect(changed, sp.id).toEqual(fresh);
    // el preajuste deja las TGC_BANDS bandas a 0 y la más profunda sigue respondiendo
    expect(fresh.bmode.tgcDb, sp.id).toEqual(Array<number>(TGC_BANDS).fill(0));
    expect(reduceEquipment(changed, { type: 'tgc', band: TGC_BANDS - 1, db: 12 }, ctx).bmode.tgcDb[TGC_BANDS - 1]).toBe(12);
    expect(changed.color.r1).toBeLessThanOrEqual(changed.bmode.depthMm);
    expect(changed.pw.enabled).toBe(false);
    expect(changed.pw.theta).toBe(0);
    expect(changed.pw.baselineAuto).toBe(true);
    expect(changed.pw.baselineShift).toBe(0);
    // Switching panels must preserve the operator's independent scales and baseline.
    changed = reduceEquipment(changed, { type: 'pw', patch: { baselineShift: 0.3, prfHz: 2000 } }, ctx);
    const manual = changed.pw;
    changed = reduceEquipment(changed, { type: 'mode', mode: 'pw' }, ctx);
    expect(changed.pw.baselineAuto).toBe(false);
    expect(changed.pw.baselineShift).toBe(manual.baselineShift);
    expect(changed.pw.prfHz).toBe(manual.prfHz);
    if (['renal', 'hepatorenal', 'splenorenal'].includes(sp.id)) {
      expect(nyquistVelocityCms(fresh.color.prfHz, CONVEX_C35.f0Doppler)).toBeCloseTo(20);
      expect(nyquistVelocityCms(fresh.pw.prfHz, CONVEX_C35.f0Doppler)).toBeCloseTo(40);
    }
  }
});

it.each([
  ['subxiphoid', 180, 85],
  ['epigastric', 195, 115],
  ['heart4c', 195, 100],
  ['aortaSagittal', 190, 90],
  ['intercostal', 200, 125],
  ['subcostal', 185, 85],
  ['portal', 185, 100],
  ['portalSubcostal', 190, 100],
  ['renal', 180, 90],
  ['hepatorenal', 185, 90],
  ['splenorenal', 180, 90],
] as const)('encuadra %s con espacio posterior al objetivo', (id, depthMm, focusMm) => {
  const equipment = windowPreset(id, CONVEX_C35.f0Doppler).reduce(
    (current, command) => reduceEquipment(current, command, ctx),
    defaultEquipment(),
  );
  expect(equipment.bmode).toMatchObject({ depthMm, focusMm });
});

// Profundidades de puerta medidas en s0028Windows.test.ts. La escala efectiva depende del tiempo de ida y vuelta de B y PW.
it.each([
  ['intercostal', 84],
  ['subcostal', 69],
  ['portal', 77],
  ['portalSubcostal', 96],
  ['renal', 86],
] as const)('en %s el tríplex conserva ±40 cm/s de PW con la puerta a %i mm', (id, r) => {
  const { geometry: tr, colorLineSpacingRad } = CONVEX_C35_PROFILE;
  const preset = windowPreset(id, tr.f0Doppler).reduce((e, cmd) => reduceEquipment(e, cmd, ctx), defaultEquipment());
  const triplex = reduceEquipment(preset, { type: 'mode', mode: 'triplex' }, ctx);
  const sample = reduceEquipment(triplex, { type: 'placeGate', theta: 0, r }, ctx);
  const cache = new AcquisitionEquipment();
  const scale = (settings: typeof sample) => {
    const { pw, schedule } = cache.get(settings, tr.lines, colorLineSpacingRad, ctx.cMmS);
    expect(schedule.mode).toBe('Triplex');
    expect(pw.depthMm).toBe(r);
    return nyquistVelocityCms(pw.prfHz, tr.f0Doppler);
  };
  expect(scale(sample)).toBeCloseTo(40);
  // Con la misma puerta a 24 cm de campo ya no cabe la PRF solicitada en ninguno de los cinco planos.
  expect(scale(reduceEquipment(sample, { type: 'bmode', patch: { depthMm: 240 } }, ctx))).toBeLessThan(40);
});

it.each([
  ['renal', 20],
  ['hepatorenal', 20],
  ['splenorenal', 20],
  ['portal', 40],
  ['portalTrunk', 40],
  ['portalSubcostal', 40],
  ['intercostal', 40],
  ['subcostal', 40],
] as const)('en %s de s0028 abrir y cerrar PW conserva Color a ±%i cm/s', (id, initial) => {
  const { geometry: tr, colorLineSpacingRad } = CONVEX_C35_PROFILE;
  const settings = windowPreset(id, tr.f0Doppler).reduce((e, cmd) => reduceEquipment(e, cmd, ctx), defaultEquipment());
  const cache = new AcquisitionEquipment();
  for (const manual of [false, true]) {
    const colorSettings = { ...settings.color, enabled: true };
    if (manual) colorSettings.prfHz = prfFromNyquistCms(20, tr.f0Doppler);
    const scales = [false, true, false].map((enabled) => {
      const mode = { ...settings, color: colorSettings, pw: { ...settings.pw, enabled } };
      const { color, pw } = cache.get(mode, tr.lines, colorLineSpacingRad, ctx.cMmS);
      expect(nyquistVelocityCms(pw.prfHz, tr.f0Doppler)).toBeCloseTo(40);
      expect(pw.gateMm).toBe(4);
      return nyquistVelocityCms(color.prfHz, tr.f0Doppler);
    });
    expect(scales[1]).toBeCloseTo(scales[0]);
    expect(scales[2]).toBeCloseTo(scales[0]);
    expect(scales[1]).toBeCloseTo(manual ? 20 : initial);
  }
});
