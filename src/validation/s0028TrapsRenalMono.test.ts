// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { CIRRHOSIS_PULMONARY_HYPERTENSION, SEVERE_CONGESTION } from '../cases';
import { SEEDS, renalTakes } from './support/s0028Traps';
beforeAll(() => {
  loadS0028();
}, 60_000);

describe('s0028: casos trampa y congestión grave por la cadena del alumno (decisiones 82 y 395): renal monofásica', () => {
  // Cada semilla en su caso, para que ninguno agote el plazo en un equipo lento.
  describe.each([SEVERE_CONGESTION, CIRRHOSIS_PULMONARY_HYPERTENSION])('$label', (base) => {
    it.each(SEEDS)('semilla %i: las 31 tomas de la renal salen monofásicas a ±92 cm/s (decisión 569)', (seed) => {
      expect(renalTakes(base, seed)).toEqual({ truth: 'monophasic', read: Array(31).fill('monophasic') });
    });
  });
});
