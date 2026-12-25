import { describe, expect, it } from 'vitest';
import { diaphragmRim } from '../anatomy/diaphragmRim';
import { diaphragmHeight, sdDiaphragm, torsoDepth } from '../anatomy/primitives';
import { AF_MODERATE_CONGESTION, NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import type { Vec3 } from '../core/vec3';
import { AnatomyScene } from './support/legacyPerson/scene';

describe('borde 3D del mismo campo diafragmático y corporal', () => {
  it('termina en la pared interna sin cruzarla, en los tres casos', () => {
    for (const patient of [NORMAL_ADULT, SEVERE_CONGESTION, AF_MODERATE_CONGESTION]) {
      const scene = new AnatomyScene(patient);
      const wall = scene.wallThickness();
      for (let i = 0; i < 96; i++) {
        const rim = diaphragmRim((i / 96) * Math.PI * 2, scene.diaphragm, scene.torso, wall);
        expect(Math.abs(torsoDepth(rim, scene.torso) + wall)).toBeLessThan(0.0001);
        expect(Math.abs(sdDiaphragm(rim, scene.diaphragm, scene.torso))).toBeLessThan(1e-8);
        for (const rho of [0, 0.25, 0.5, 0.75]) {
          const cy = scene.torso.y0 ?? 0;
          const x = rim[0] * rho,
            y = cy + (rim[1] - cy) * rho;
          const p: Vec3 = [x, y, diaphragmHeight(x, y, scene.diaphragm, scene.torso)];
          expect(-torsoDepth(p, scene.torso)).toBeGreaterThanOrEqual(wall - 0.0001);
        }
      }
    }
  });
});
