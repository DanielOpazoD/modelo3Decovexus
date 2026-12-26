import { describe, expect, it } from 'vitest';
import { quadratusSdf } from '../anatomy/organs/retroperitoneum';
import { fixturePerson } from './support/legacyPerson/state';

describe('soporte muscular posterior, antes de precedencia de tejidos', () => {
  it('el campo aislado rechaza espacio exterior y pared, conservando músculo válido', () => {
    // Testigo que antes era interior del QL aunque el clasificador devolvía aire.
    expect(quadratusSdf([65, -150, -130], -70, 20, fixturePerson().cpu)).toBeGreaterThan(0);
    expect(quadratusSdf([65, -75, -130], -2, 20, fixturePerson().cpu)).toBeGreaterThan(0);
    expect(quadratusSdf([65, -65, -130], 5, 20, fixturePerson().cpu)).toBeLessThan(0);
    // El riñón y su soporte perirrenal siguen siendo obstáculo, no músculo.
    expect(quadratusSdf([65, -65, -130], 5, -2, fixturePerson().cpu)).toBeGreaterThan(0);
  });
});
