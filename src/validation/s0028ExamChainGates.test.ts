// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { NORMAL_ADULT } from '../cases';
import { automaticRenalStasis } from '../doppler/capture';
import { probeContact } from '../probe/contact';
import { CONVEX_C35 } from '../probe/probe';
import { visibleCentre } from './support/s0028ExamChain';
import { acquire, openSession } from './support/studentChain';
beforeAll(() => {
  loadS0028();
}, 60_000);

describe('s0028: cadena del alumno, puertas renales alrededor del centro (decisión 392)', () => {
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
});
