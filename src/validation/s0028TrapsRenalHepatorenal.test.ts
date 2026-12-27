// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { MECHANICAL_VENTILATION, NORMAL_ADULT } from '../cases';
import { prfFromNyquistCms } from '../core/units';
import { CONVEX_C35 } from '../probe/probe';
import { SEEDS, renalTakes } from './support/s0028Traps';
beforeAll(() => {
  loadS0028();
}, 60_000);

describe('s0028: casos trampa y congestión grave por la cadena del alumno (decisiones 82 y 395): renal desde la hepatorrenal', () => {
  // Desde la ventana hepatorrenal la puerta cae en la interlobar 3, a 80° del haz. Se lee a unos 3 cm/s con el suelo en 1,9: el valle no se
  // ve, pero no es una pausa (decisión 570).
  describe.each([NORMAL_ADULT, MECHANICAL_VENTILATION])('$label, desde la ventana hepatorrenal', (base) => {
    it.each(SEEDS)('semilla %i: ninguna de las 31 tomas de la renal sale bifásica a ±40 cm/s', (seed) => {
      // la escala y el filtro con que la app abre el riñón
      const prfHz = prfFromNyquistCms(40, CONVEX_C35.f0Doppler);
      const { truth, read } = renalTakes(base, seed, { window: 'hepatorenal', prfHz, wallFilterHz: 20 });
      expect(truth).toBe('continuous');
      expect(read).toHaveLength(31);
      expect(read.filter((p) => p !== 'continuous' && p !== 'indeterminate')).toEqual([]);
    });
  });
});
