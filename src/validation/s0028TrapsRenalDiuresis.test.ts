// @tier slow
import { beforeAll, describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { PORTAL_REVERSAL_CONGESTION, SEVERE_CONGESTION } from '../cases';
import { prfFromNyquistCms } from '../core/units';
import { CONVEX_C35 } from '../probe/probe';
import { SEEDS, renalTakes } from './support/s0028Traps';
beforeAll(() => {
  loadS0028();
}, 60_000);

describe('s0028: casos trampa y congestión grave por la cadena del alumno (decisiones 82 y 395): renal tras el diurético', () => {
  // El límite del otro lado: S/D 0,31–0,32 de verdad. Descontando un bin entero salían monofásicas 92 de estas 124 tomas. La mitad se lee
  // con S en 5 bins y D en 15, a 0,15 bins del corte: si un cambio de la señal la pone roja, mira primero esas lecturas. Con la IT toda
  // funcional, como era el caso hasta la decisión 571: con su parte orgánica la vena sigue monofásica tras el diurético.
  it.each(SEEDS)(
    'fallo derecho refractario con la IT funcional tras retirar 500 mL, semilla %i: las 31 tomas salen bifásicas a ±92 cm/s',
    (seed) => {
      expect(renalTakes({ ...PORTAL_REVERSAL_CONGESTION, organicTricuspidFraction: 0 }, seed, { diuresisMl: 500 })).toEqual({
        truth: 'biphasic',
        read: Array(31).fill('biphasic'),
      });
    },
  );

  // Decisión 571. Tras retirar 500 mL la vena del grave se para entre la S y la D, pero su valle se traza en el suelo + 1 bin (2,5 cm/s):
  // contado como flujo, salían «continuas» 8 de 12 tomas con la escala y el filtro con que la app abre el riñón.
  it.each(SEEDS)(
    'congestión grave tras retirar 500 mL, semilla %i: la renal sale bifásica con el ajuste de partida (decisión 571)',
    (seed) => {
      const prfHz = prfFromNyquistCms(40, CONVEX_C35.f0Doppler);
      const { truth, read } = renalTakes(SEVERE_CONGESTION, seed, { diuresisMl: 500, prfHz, wallFilterHz: 20 });
      expect(truth).toBe('biphasic');
      expect(read).toHaveLength(31);
      expect(read.filter((p) => p !== 'biphasic')).toEqual([]);
    },
  );
});
