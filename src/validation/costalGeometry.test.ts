import { describe, expect, it } from 'vitest';
import { ribCentre, sdRib } from '../anatomy/primitives';
import { NORMAL_ADULT } from '../cases';
import type { Vec3 } from '../core/vec3';
import { AnatomyScene } from './support/legacyPerson/scene';

const scene = new AnatomyScene(NORMAL_ADULT);
describe('registro costal compartido en milímetros', () => {
  it('ambas hemicajas tienen hueso, cartílago y espacios derivados de sus superficies', () => {
    for (const rib of scene.ribs) {
      for (const phi of [Math.PI * 0.95, Math.PI, Math.PI * 1.2, Math.PI * 1.35].filter((p) => p > (rib.frontPhi ?? 0))) {
        const q = ribCentre(phi, rib, scene.torso);
        const right = sdRib(q, rib, scene.torso, scene.spine);
        const left = sdRib([-q[0], q[1], q[2]], rib, scene.torso, scene.spine);
        expect(right.d).toBeLessThan(0);
        expect(left).toEqual(right);
      }
    }
    const ordered = [...scene.ribs].sort((a, b) => a.number! - b.number!);
    for (let i = 1; i < ordered.length; i++) {
      const upper = ordered[i - 1],
        lower = ordered[i];
      const zUpper = ribCentre(Math.PI, upper, scene.torso)[2];
      const zLower = ribCentre(Math.PI, lower, scene.torso)[2];
      const gap = zUpper - upper.halfWidth - zLower - lower.halfWidth;
      expect(gap).toBeGreaterThan(0);
      for (const side of [-1, 1]) {
        const q: Vec3 = [side * scene.torso.a * upper.scale, 0, (zUpper - upper.halfWidth + zLower + lower.halfWidth) / 2];
        expect(scene.ribs.every((r) => sdRib(q, r, scene.torso, scene.spine).d > 0)).toBe(true);
      }
    }
  });
});
