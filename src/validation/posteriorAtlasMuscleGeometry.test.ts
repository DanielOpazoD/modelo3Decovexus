import { describe, expect, it } from 'vitest';
import { quadratusSdf } from '../anatomy/organs/retroperitoneum';
import { fixturePerson } from './support/legacyPerson/state';

describe('contención posterior del músculo, fuera del orden de clasificación (181)', () => {
  it('rechaza el exterior aunque no se haya clasificado antes la pared', () => {
    // Los dos puntos estaban dentro del campo antiguo: éste no tenía cara posterior.
    // La grasa queda lejos; el rechazo debe proceder del dominio de la pared.
    for (const x of [-65, 65]) {
      expect(quadratusSdf([x, -200, -150], -80, 100, fixturePerson().cpu)).toBeGreaterThan(0);
      expect(quadratusSdf([x, -75, -150], -0.1, 100, fixturePerson().cpu)).toBeGreaterThan(0);
      expect(quadratusSdf([x, -75, -150], 6, 100, fixturePerson().cpu)).toBeLessThan(0);
    }
  });
});
