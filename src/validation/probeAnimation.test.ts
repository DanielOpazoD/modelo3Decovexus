import { describe, expect, it } from 'vitest';
import { ProbeAnimator } from '../app/probeAnimation';
import type { StartPoint } from '../app/startPoints';
import { clampPose, type ProbePose } from '../probe/probe';
import { START_POINTS } from './support/legacyPerson/startPoints';

/**
 * La sonda se desliza hasta el punto de partida de una tarjeta (decisión 17) y llega entera: con su basculación, su
 * inclinación y su giro por el arco corto (decisión 83). La pose pasa por `clampPose`, como en el simulador.
 */
const byId = (id: StartPoint['id']) => START_POINTS.find((s) => s.id === id)!;

function slide(from: ProbePose, to: StartPoint, dt = 1 / 60, maxS = 10) {
  let pose = clampPose(from);
  let yawTravel = 0;
  let phiTravel = 0;
  const a = new ProbeAnimator(
    () => pose,
    (p) => {
      const next = clampPose(p);
      yawTravel += Math.abs(Math.atan2(Math.sin(next.yaw - pose.yaw), Math.cos(next.yaw - pose.yaw)));
      phiTravel += Math.abs(Math.atan2(Math.sin(next.phi - pose.phi), Math.cos(next.phi - pose.phi)));
      pose = next;
    },
  );
  a.goTo(to);
  let s = 0;
  for (; a.active && s < maxS; s += dt) a.tick(dt);
  return { pose, seconds: s, yawTravel, phiTravel, active: a.active };
}

describe('Animación hacia un punto de partida', () => {
  it('termina en la pose exacta de la ventana, también la basculación y la inclinación', () => {
    for (const sp of START_POINTS)
      for (const from of START_POINTS) {
        const r = slide({ phi: from.phi, z: from.z, lift: 3, yaw: from.yaw, rock: from.rock ?? 0, tilt: from.tilt ?? 0 }, sp);
        expect(r.active, `${from.id} → ${sp.id}`).toBe(false);
        expect(r.pose, `${from.id} → ${sp.id}`).toEqual(
          clampPose({ phi: sp.phi, z: sp.z, lift: 0, yaw: sp.yaw, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 }),
        );
      }
  });

  it('volver a pulsar la tarjeta con la sonda en su punto deshace el abanico', () => {
    // tras abanicar la epigástrica 26° hacia la cabeza, como pide su pista: antes la animación terminaba al primer
    // cuadro (φ, z y giro ya coincidían) y dejaba la inclinación en 0,45
    const epi = byId('epigastric');
    const r = slide({ phi: epi.phi, z: epi.z, lift: 0, yaw: epi.yaw, rock: 0, tilt: 0.45 }, epi);
    expect(r.pose.tilt).toBe(0);
    expect(r.seconds).toBeGreaterThan(0.5);
    // la subcostal desde su punto con la sonda sin bascular ni abanicar: llega a los ángulos declarados en la tarjeta
    const sub = byId('subcostal');
    const q = slide({ phi: sub.phi, z: sub.z, lift: 0, yaw: sub.yaw, rock: 0, tilt: 0 }, sub);
    expect([q.pose.rock, q.pose.tilt]).toEqual([sub.rock, sub.tilt]);
  });

  it('gira por el arco corto: de +172° a la epigástrica (−90°) recorre 98°, no 262°', () => {
    const epi = byId('epigastric');
    const r = slide({ phi: epi.phi, z: epi.z, lift: 0, yaw: 3, rock: 0, tilt: 0 }, epi);
    expect(r.pose.yaw).toBeCloseTo(-Math.PI / 2, 12);
    expect(r.yawTravel).toBeCloseTo(2 * Math.PI - 3 - Math.PI / 2, 2);
  });

  it('un gesto la cancela', () => {
    let pose = clampPose({ phi: Math.PI, z: 0, lift: 0, yaw: 0, rock: 0, tilt: 0 });
    const a = new ProbeAnimator(
      () => pose,
      (p) => (pose = clampPose(p)),
    );
    a.goTo(byId('renal'));
    a.tick(1 / 60);
    a.cancel();
    const frozen = { ...pose };
    for (let frame = 0; frame < 80; frame++) {
      a.tick(0.25);
      expect(a.active).toBe(false);
      expect(pose).toEqual(frozen);
    }
  });

  it('con la imagen congelada se pausa y sigue al descongelar, sin salto (decisiones 17, 80 y 261)', () => {
    const epi = byId('epigastric');
    const renal = byId('renal');
    let pose = clampPose({ phi: epi.phi, z: epi.z, lift: 0, yaw: epi.yaw, rock: epi.rock ?? 0, tilt: epi.tilt ?? 0 });
    let live = true;
    const a = new ProbeAnimator(
      () => pose,
      (p) => (pose = clampPose(p)),
      () => live,
    );
    a.goTo(renal);
    for (let frame = 0; frame < 18; frame++) a.tick(1 / 60);
    live = false;
    const held = { ...pose };
    for (let frame = 0; frame < 180; frame++) a.tick(1 / 60);
    expect(pose).toEqual(held);
    expect(a.active).toBe(true);
    live = true;
    a.tick(1 / 60);
    const step = Math.abs(Math.atan2(Math.sin(pose.phi - held.phi), Math.cos(pose.phi - held.phi)));
    const left = Math.abs(Math.atan2(Math.sin(renal.phi - held.phi), Math.cos(renal.phi - held.phi)));
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThanOrEqual((3.5 / 60) * left + 1e-12);
    for (let s = 0; a.active && s < 10; s += 1 / 60) a.tick(1 / 60);
    expect(a.active).toBe(false);
    expect(pose).toEqual(clampPose({ ...renal, lift: 0, rock: renal.rock ?? 0, tilt: renal.tilt ?? 0 }));
  });

  it('cruza la costura posterior por el arco corto desde ambos lados, aun con giros amplios', () => {
    const renal = byId('renal');
    for (const phi of [-Math.PI / 2 + 0.02, Math.PI * 1.5 - 0.02]) {
      const from = { phi, z: -100, yaw: 2.9, rock: 2.8, tilt: -2.9, lift: 0 };
      const result = slide(from, renal);
      const expectedArc = Math.abs(Math.atan2(Math.sin(renal.phi - phi), Math.cos(renal.phi - phi)));
      expect(result.phiTravel).toBeCloseTo(expectedArc, 10);
      expect(result.active).toBe(false);
      expect(result.pose).toEqual(clampPose({ ...renal, lift: 0, rock: renal.rock ?? 0, tilt: renal.tilt ?? 0 }));
    }
  });
});
