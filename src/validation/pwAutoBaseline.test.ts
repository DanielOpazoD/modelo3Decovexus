import { describe, expect, it } from 'vitest';
import { AutoPwBaseline, autoScaleFactor } from '../doppler/autoBaseline';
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

it('la escala renal reserva el pico arterial aunque la banda venosa continua sea lenta', () => {
  const samples = trace([[-0.08, -0.035]]);
  for (const c of samples) {
    if (c.t % 0.8 < 0.18) c.powerDb.fill(-35, 103, 112);
  }
  expect(autoScaleFactor(samples, prf, 20)).toBe(1);
  for (const c of samples) c.powerDb.fill(-32, 118, 124);
  expect(autoScaleFactor(samples, prf, 20)).toBeGreaterThan(1);
  expect(
    autoScaleFactor(
      trace([
        [-0.13, -0.045],
        [0.06, 0.15],
      ]),
      prf,
      20,
    ),
  ).toBeLessThan(1);
  expect(autoScaleFactor(trace([[-0.49, -0.44]]), prf, 20)).toBeGreaterThan(1);
  expect(autoScaleFactor(trace([]), prf, 20)).toBe(1);
  const flash = trace([]);
  flash[0].powerDb.fill(-22, 118, 124);
  expect(autoScaleFactor(flash, prf, 20)).toBe(1);
});

it('conserva la escala renal si al abanicar queda una banda lenta aislada con ecos contralaterales breves', () => {
  for (const polarity of [-1, 1]) {
    const one = trace([polarity === 1 ? [0.04, 0.12] : [-0.12, -0.04]]);
    const bin = polarity === 1 ? 49 : 76;
    for (const c of one.slice(0, 6)) c.powerDb.fill(-30, bin, bin + 3);
    expect(autoScaleFactor(one, prf, 20)).toBe(1);
  }
});

it('las demás venas amplían la escala al llegar al borde y vuelven a la de su ventana, nunca por debajo', () => {
  const wide = 1.6 * prf;
  const fast = trace([[0.12, 0.47]]);
  expect(autoScaleFactor(fast, prf, 20, prf)).toBe(1.6);
  // Ampliada, la misma vena ocupa menos banda y la escala se queda donde está.
  expect(autoScaleFactor(trace([[0.08, 0.3]]), wide, 20, prf)).toBe(1);
  // Una vena lenta tras rozar una arteria recupera la escala de la ventana, y también una puerta que se quedó sin señal.
  const slow = trace([[-0.1, -0.05]]);
  expect(autoScaleFactor(slow, wide, 20, prf)).toBeCloseTo(prf / wide, 6);
  expect(autoScaleFactor(slow, prf, 20, prf)).toBe(1);
  expect(autoScaleFactor(trace([]), wide, 20, prf)).toBeCloseTo(prf / wide, 6);
  expect(autoScaleFactor(trace([]), prf, 20, prf)).toBe(1);
});
