import { beforeAll, expect, it } from 'vitest';
import { nodeSin, PROBE_COMPRESSION, warpAt } from '../anatomy/compression';
import { startPointsFor } from '../app/startPoints';
import { probeContact } from '../probe/contact';
import { CONVEX_C35, pointOnLine } from '../probe/probe';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import type { AnatomyScene } from './support/legacyPerson/scene';

let scene: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
}, 60_000);

it('no introduce una esquina en la deformación al atravesar los nodos de contacto', () => {
  for (const sp of startPointsFor(scene.torso, { person: 's0028' })) {
    const k = probeContact({ ...sp, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso);
    let jump = 0;
    for (let i = 1; i < PROBE_COMPRESSION.nodes - 1; i++) {
      const theta = Math.asin(nodeSin(i, CONVEX_C35.halfSector));
      for (const depth of [5, 15, 25, 40]) {
        const a = warpAt(pointOnLine(k.frame, CONVEX_C35, theta - 1e-7, depth), k).grad;
        const b = warpAt(pointOnLine(k.frame, CONVEX_C35, theta + 1e-7, depth), k).grad;
        jump = Math.max(jump, Math.hypot(...a.map((v, j) => v - b[j])));
      }
    }
    expect(jump, sp.id).toBeLessThan(0.0001);
  }
});
