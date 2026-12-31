import { expect, it } from 'vitest';
import { nyquistVelocityCms } from '../core/units';
import { peakFrequency, SpectralProcessor } from '../doppler/spectral';
import { CONVEX_C35 } from '../probe/probe';
import { caliperVelocity } from '../ui/spectralCalipers';

// Patrón de fase independiente de las conversiones del equipo. Recorrido en cm,
// velocidad de propagación 154 000 cm/s y portadora PW de 2,5 MHz.
function acquire(speed: number, angle: number, prfHz: number) {
  const fft = new SpectralProcessor();
  const iq = (fn: (phase: number) => number) =>
    Float32Array.from({ length: 2 * fft.fftSize }, (_, i) => {
      const travel = (2 * speed * Math.cos(angle) * i) / prfHz;
      return fn((2 * Math.PI * travel * 2_500_000) / 154_000);
    });
  fft.sync(0, prfHz);
  fft.push(iq(Math.cos), iq(Math.sin), 2 * fft.fftSize);
  expect(fft.columns.length).toBeGreaterThan(1);
  return fft;
}

// Proyección y corrección declaradas aparte. A 60° se observa la mitad de la velocidad.
// Se comprueban ambos lados del límite de ±15,4 cm/s a 1 kHz, sin empatar en el bin de Nyquist.
for (const prfHz of [1000, 2500])
  for (const degrees of [0, 60])
    it(`PW a ${prfHz} Hz y ${degrees}°: del desplazamiento del blanco a la velocidad rotulada`, () => {
      const angle = (degrees * Math.PI) / 180;
      const period = 30.8 * (prfHz / 1000); // Una vuelta de fase por pulso a incidencia normal, en cm/s.
      for (const speed of [-22, -15.7, -15.1, -7, 2, 12, 15.1, 15.7, 22]) {
        const fft = acquire(speed, angle, prfHz);
        const axial = degrees === 0 ? speed : speed / 2;
        const apparent = axial - period * Math.round(axial / period);
        const peaks = fft.columns.map((col) => peakFrequency(col, fft.fftSize));
        for (const correction of degrees === 0 ? [0] : [0, angle]) {
          const factor = correction === 0 ? 1 : 2;
          const nyquistCms = nyquistVelocityCms(prfHz, CONVEX_C35.f0Doppler, correction);
          const halfBin = (period * factor) / (2 * fft.fftSize);
          for (const invert of [false, true]) {
            const axes = { start: 0, end: 1, prfHz, nyquistCms, baselineShift: 0, invert };
            const expected = (invert ? -1 : 1) * apparent * factor;
            const error = Math.max(...peaks.map((f) => Math.abs(caliperVelocity(axes, f) - expected)));
            expect(error, `${speed} cm/s, factor ${factor}, invertir ${invert}`).toBeLessThanOrEqual(halfBin + 1e-10);
          }
        }
      }
    });
