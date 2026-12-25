// @tier slow
import { describe, expect, it } from 'vitest';
import { gateTransmission } from '../app/gateTransmission';
import { startPointsFor } from '../app/startPoints';
import { NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import { acquire, openSession, placeGate, probeAt, PROFILE, TR } from './support/studentChain';

describe('Porta subcostal: adquisición real sobre el cuerpo completo (212–213)', () => {
  for (const base of [NORMAL_ADULT, SEVERE_CONGESTION])
    it(`${base.id}: territorio, transmisión e IQ útiles sin desplazar órganos`, () => {
      const session = openSession(base, 'apnea-expiratory');
      const sp = startPointsFor(session.scene.torso, { person: 'current' }).find((point) => point.id === 'portalSubcostal')!;
      // Apoyos subcostales explorados; el límite lateral es solo de este preset, nunca de navegación.
      expect(sp.phi).toBeGreaterThanOrEqual(1.4);
      expect(sp.phi).toBeLessThanOrEqual(2.2);
      expect(sp.z).toBeGreaterThanOrEqual(-100);
      expect(sp.z).toBeLessThanOrEqual(-45);
      const contact = probeAt(session, sp.id);
      const gate = placeGate(session, contact, ['pvTrunk'], { maxDepthMm: 145 });
      expect(gate).not.toBeNull();
      expect(gate!.cosAngle).toBeGreaterThanOrEqual(0.5);
      expect(
        gateTransmission(
          session.anatomy,
          contact.frame,
          TR,
          contact,
          gate!.theta,
          gate!.r,
          session.engine.sample,
          PROFILE.dopplerEffectiveMHz,
        ),
      ).toBeGreaterThan(0.01);
      const { captures, track } = acquire(session, contact, gate!, 'portal', {
        prfHz: 6000,
        focusMm: 100,
        seconds: 8.5,
        gateMm: Math.min(4, 2 * gate!.bd),
        wallFilterHz: 15,
      });
      let intended = 0,
        total = 0;
      for (const sample of track)
        for (const [id, weight] of Object.entries(sample.vessels)) {
          total += weight;
          if (id === 'pvTrunk') intended += weight;
        }
      expect(intended / total).toBeGreaterThan(0.9);
      const result = captures.at(-1)!.m;
      expect(result).not.toBeNull();
      expect(result!.quality.issue).toBeNull();
      if (base.id === NORMAL_ADULT.id) expect(result!.pulsatilityFraction).toBeLessThan(30);
      else expect(result!.pulsatilityFraction).toBeGreaterThan(50);
      expect(result!.vMin).toBeGreaterThan(0);
    });
});
