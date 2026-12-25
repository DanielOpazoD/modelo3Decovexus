import { beforeAll, describe, expect, it } from 'vitest';
import type { TubeGrid } from '../anatomy/gpu/tubeGrid';
import { NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import type { Vec3 } from '../core/vec3';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

describe('CPU conservative vascular index', () => {
  it('leaves a scene without atlas on the full traversal', () => {
    const scene = new AnatomyScene(NORMAL_ADULT);
    expect(Reflect.get(scene, 'cpuTubeGrid')).toBeNull();
  });

  describe('s0028', () => {
    beforeAll(() => {
      loadS0028Fixture();
    }, 60_000);

    for (const patient of [NORMAL_ADULT, SEVERE_CONGESTION])
      it(`preserves complete classifications and tube-face ownership at dynamic calibers (${patient.id})`, () => {
        const scene = new AnatomyScene(patient);
        expect(scene.identity.person).toBe('s0028');
        const grid = Reflect.get(scene, 'cpuTubeGrid') as TubeGrid | null;
        expect(grid).not.toBeNull();
        const points: Vec3[] = [
          [-1000, 0, 0],
          [0, 0, 1000],
        ];
        // Tube centers, walls and exterior controls include branches sharing a vessel id and ducts.
        for (const tube of [...scene.vessels, ...scene.ducts]) {
          const n = tube.tube.nodes[Math.floor(tube.tube.nodes.length / 2)];
          for (const delta of [0, n.r * 0.8, n.r * 1.6]) points.push([n.p[0] + delta, n.p[1], n.p[2]]);
        }
        // Every side of grid cell boundaries, and broad interior/exterior material positions.
        for (let i = 0; i < 240; i++) points.push([-180 + ((i * 37) % 360), -140 + ((i * 53) % 280), -400 + ((i * 71) % 520)]);
        for (let k = 0; k < 3; k++)
          for (const delta of [-1e-9, 0, 1e-9]) {
            const p: Vec3 = [...grid!.origin];
            p[k] += 32 + delta;
            points.push(p);
          }
        for (const scale of [0.7, 1, 1.5]) {
          const caliber = { ...BASELINE_CALIBER, radiusScale: () => scale, ivcApScale: 0.55 + scale / 5 };
          Reflect.set(scene, 'cpuTubeGrid', grid);
          const indexed = points.map((p) => ({ classification: scene.classify(p, caliber), face: scene.faceTube(p, caliber) }));
          Reflect.set(scene, 'cpuTubeGrid', null);
          const full = points.map((p) => ({ classification: scene.classify(p, caliber), face: scene.faceTube(p, caliber) }));
          expect(indexed).toEqual(full);
        }
      });
  });
});
