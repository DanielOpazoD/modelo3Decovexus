import { expect, it } from 'vitest';
import { raInferiorZ, raSdf } from '../anatomy/organs/heart';
import { fixturePerson } from './support/legacyPerson/state';

it('locates the atrial approach on the actual tilted ellipsoid', () => {
  for (const x of [-30, -22, -15])
    for (const y of [-5, 6, 14]) {
      const z = raInferiorZ(x, y, fixturePerson().cpu);
      expect(Math.abs(raSdf([x, y, z], fixturePerson().cpu))).toBeLessThan(0.000001);
      expect(raSdf([x, y, z - 0.1], fixturePerson().cpu)).toBeGreaterThan(0);
      expect(raSdf([x, y, z + 0.1], fixturePerson().cpu)).toBeLessThan(0);
    }
});
