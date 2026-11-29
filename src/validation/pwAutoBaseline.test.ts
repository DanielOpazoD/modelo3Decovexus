import { describe, expect, it } from 'vitest';
import { AutoPwBaseline } from '../doppler/autoBaseline';
import type { SpectralColumn } from '../doppler/spectral';

const prf = 2000;
const fft = 128;
function trace(bands: readonly (readonly [number, number])[], last = 2): SpectralColumn[] {
  return Array.from({ length: 81 }, (_, i) => {
    const powerDb = new Float32Array(fft).fill(-54);
    for (const [lo, hi] of bands)
      for (let k = 0; k < fft; k++) {
        const f = (k - fft / 2) / fft;
        if (f >= lo && f <= hi) powerDb[k] = -29;
      }
    return { t: last - 1.6 + i / 50, prfHz: prf, powerDb };
  });
}

function settled(bands: readonly (readonly [number, number])[]): number {
  const view = new AutoPwBaseline();
  view.update(trace(bands), prf, 20, 1);
  return view.update(trace(bands, 2.5), prf, 20, 1);
}

describe('línea de base PW automática', () => {
  it('abre espacio en el sentido adquirido, también para el flujo negativo', () => {
    expect(settled([[0.13, 0.38]])).toBeGreaterThan(0.16);
    expect(settled([[-0.38, -0.13]])).toBeLessThan(-0.16);
  });

  it('conserva ambas bandas y el margen a los extremos de Nyquist', () => {
    const shift = settled([
      [-0.26, -0.12],
      [0.15, 0.34],
    ]);
    expect(shift).toBeGreaterThan(-0.1);
    expect(shift).toBeLessThan(0.1);
    expect(
      settled([
        [-0.5, -0.4],
        [0.4, 0.499],
      ]),
    ).toBe(0);
  });

  it('se queda en el centro con ruido o ecos en el filtro de pared', () => {
    expect(settled([])).toBe(0);
    expect(settled([[-0.02, 0.02]])).toBe(0);
  });

  it('sigue una señal estable, conserva la posición en una pausa y descarta una adquisición anterior', () => {
    const view = new AutoPwBaseline();
    const forward = trace([[0.13, 0.36]]);
    expect(view.update(forward, prf, 20, 1)).toBe(0);
    const stable = trace([[0.14, 0.36]], 2.55);
    const shifted = view.update(stable, prf, 20, 1);
    expect(shifted).toBeGreaterThan(0.15);
    expect(view.update(stable, prf, 20, 1)).toBe(shifted);
    expect(view.update(forward, 1500, 20, 2)).toBe(0);
    expect(view.update([], prf, 20, 3)).toBe(0);
  });
});
