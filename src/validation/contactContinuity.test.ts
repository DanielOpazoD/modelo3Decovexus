import { beforeAll, expect, it } from 'vitest';
import { startPointsFor } from '../app/startPoints';
import { probeContact } from '../probe/contact';
import { CONVEX_C35, pointOnLine, probeFrame } from '../probe/probe';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import type { AnatomyScene } from './support/legacyPerson/scene';

let s: AnatomyScene;
beforeAll(() => {
  ({ scene: s } = loadS0028Fixture());
}, 60_000);

it('keeps the rigid contact plane continuous across skin knots in every window', () => {
  for (const p of startPointsFor(s.torso, { person: 's0028' })) {
    const pose = { ...p, lift: 0, rock: p.rock ?? 0, tilt: p.tilt ?? 0 };
    const pairs = [];
    for (let z = Math.ceil((p.z - 15) / 10) * 10; z < p.z + 15; z += 10)
      pairs.push([
        { ...pose, z: z - 0.0005 },
        { ...pose, z: z + 0.0005 },
      ]);
    const step = (2 * Math.PI) / 64;
    for (let k = Math.floor(p.phi / step) - 2; k <= Math.floor(p.phi / step) + 2; k++)
      pairs.push([
        { ...pose, phi: k * step - 0.000005 },
        { ...pose, phi: k * step + 0.000005 },
      ]);
    for (const [a, b] of pairs) {
      const fa = probeFrame(a, s.torso, CONVEX_C35),
        fb = probeFrame(b, s.torso, CONVEX_C35);
      const dot = fa.axial.reduce((v, x, k) => v + x * fb.axial[k], 0);
      expect((Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI, p.id).toBeLessThan(0.1);
      const pa = pointOnLine(fa, CONVEX_C35, 0, 100),
        pb = pointOnLine(fb, CONVEX_C35, 0, 100);
      expect(Math.hypot(...pa.map((x, k) => x - pb[k])), p.id).toBeLessThan(0.2);
    }
  }
});

it('keeps pressure and the acquired face continuous across the observed subcostal drag', () => {
  // Actual pointer drag, independently recorded before the correction. Hold
  // its angles/azimuth while sliding through the failed pressure crossing.
  const pose = {
    phi: 2.0082890634380193,
    z: -92.2,
    lift: 0,
    yaw: 0.6280025227578516,
    rock: 0.3259201915316282,
    tilt: -0.03886141881794285,
  };
  let before = probeContact(pose, CONVEX_C35, s.torso);
  for (let k = 1; k <= 45; k++) {
    const next = probeContact({ ...pose, z: pose.z + k * 0.01 }, CONVEX_C35, s.torso);
    // Engineering continuity bound: a 0.01-mm slide must not create the
    // independently observed 5.7-mm jump. No physiological rate is implied.
    expect(Math.hypot(...before.frame.face.map((x, i) => x - next.frame.face[i]))).toBeLessThan(0.15);
    before = next;
  }
  // La ventana subcostal de s0028, ±15 mm a pasos de 0,2 mm: la cara avanza a ritmo parejo. Un salto de J mm aparece como J en la
  // diferencia entre dos avances seguidos (medido, 0,15 mm)
  const sp = startPointsFor(s.torso, { person: 's0028' }).find((q) => q.id === 'subcostal')!;
  const faces = Array.from(
    { length: 151 },
    (_, k) =>
      probeContact({ ...sp, z: sp.z - 15 + k * 0.2, lift: 0, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 }, CONVEX_C35, s.torso).frame.face,
  );
  for (let k = 1; k < faces.length - 1; k++)
    expect(
      Math.hypot(...faces[k].map((x, i) => faces[k + 1][i] - 2 * x + faces[k - 1][i])),
      `a ${(k * 0.2 - 15).toFixed(1)} mm de la pose`,
    ).toBeLessThan(0.35);
});
