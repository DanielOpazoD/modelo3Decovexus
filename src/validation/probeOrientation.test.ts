import { beforeAll, expect, it } from 'vitest';
import { startPointsFor } from '../app/startPoints';
import type { Torso } from '../anatomy/primitives';
import { CONVEX_C35, pointOnLine, probeFrame } from '../probe/probe';
import { beamToPixel, sectorLayout } from '../ultrasound/sectorGeometry';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';

let torso: Torso;
beforeAll(() => {
  torso = loadS0028Fixture().scene.torso;
}, 60_000);

it('uses cranial longitudinal and right-patient transverse markers; preserves mirrored-plane geometry', () => {
  const points = startPointsFor(torso, { person: 's0028' });
  expect(points).toHaveLength(13);
  for (const p of points) {
    const fr = probeFrame({ ...p, lift: 0, rock: p.rock ?? 0, tilt: p.tilt ?? 0 }, torso, CONVEX_C35);
    if (p.id === 'epigastric' || p.id === 'heart4c') expect(fr.lateral[0], p.id).toBeLessThan(-0.9);
    // La subcostal de la porta es una transversa oblicua a lo largo del reborde: −0,92
    else if (p.id === 'portalSubcostal') expect(fr.lateral[0], p.id).toBeLessThan(-0.85);
    else expect(fr.lateral[2], p.id).toBeGreaterThan(0.5);
  }
  // Preserve the previous 20-ray mirrored-plane regression independently of the new default acquisition.
  const p = {
    phi: 3.25,
    z: -65,
    yaw: -0.3083879194167607,
    rock: -0.2122189996791038,
    tilt: 0.0937442490667998,
  };
  const now = probeFrame({ ...p, lift: 0 }, torso, CONVEX_C35),
    old = probeFrame({ ...p, lift: 0, yaw: 2.8332047341730324, rock: 0.2122189996791038, tilt: -0.0937442490667998 }, torso, CONVEX_C35);
  for (const theta of [-0.55, -0.3, 0, 0.3, 0.55])
    for (const r of [0, 50, 100, 130]) {
      const a = pointOnLine(old, CONVEX_C35, theta, r),
        b = pointOnLine(now, CONVEX_C35, -theta, r);
      expect(Math.hypot(...a.map((v, i) => v - b[i]))).toBeLessThan(1e-9);
    }
  const layout = sectorLayout(800, 600, CONVEX_C35, 130, 10);
  expect(beamToPixel(layout, CONVEX_C35, 0.3, 100).x).toBeLessThan(beamToPixel(layout, CONVEX_C35, -0.3, 100).x);
});
