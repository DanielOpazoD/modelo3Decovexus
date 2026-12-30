import { describe, expect, it } from 'vitest';
import { consoleGrey, consolePower, presentationPower, spectralGrey } from '../ui/spectralPresentation';
import { spectralDisplayOffsetDb, type SpectralColumn } from '../doppler/spectral';
import { receiverNoiseDb } from '../doppler/sampleVolume';
const col = (t: number, db: number, prfHz = 2000): SpectralColumn => ({ t, powerDb: new Float32Array([db, db - 10]), prfHz });
describe('presentación PW de potencia observada', () => {
  it('promedia potencia lineal y conserva una entrada constante, con sus unidades', () => {
    const same = [col(0, -30), col(0.008, -30), col(0.016, -30)];
    expect([...presentationPower(same, 1)]).toEqual([-30, -40]);
    const varying = [col(0, -40), col(0.008, -20), col(0.016, -40)];
    expect(presentationPower(varying, 1)[0]).toBeCloseTo(10 * Math.log10(0.25 * 0.0001 + 0.5 * 0.01 + 0.25 * 0.0001), 5);
  });
  it('no conecta huecos temporales ni mezcla PRF distintas', () => {
    const current = col(0.008, -30);
    expect([...presentationPower([col(-1, 0), current, col(0.016, 0, 3000)], 1)]).toEqual([-30, -40]);
  });
  it('conserva bins, tiempos y señal de entrada; actualiza el extremo al llegar una columna', () => {
    const columns = [col(0, -40), col(0.008, -20)];
    const before = JSON.stringify(columns);
    const first = presentationPower(columns, 1);
    expect(presentationPower(columns, 1)).toBe(first);
    expect(JSON.stringify(columns)).toBe(before);
    columns.push(col(0.016, -40));
    const next = presentationPower(columns, 1);
    expect(next).not.toBe(first);
    expect(next).toHaveLength(2);
    expect(columns[1].t).toBe(0.008);
    expect([...columns[1].powerDb]).toEqual([-20, -30]);
  });
  it('la consola llena los ceros de una FFT aislada con sus vecinos y conserva la potencia (decisión 557)', () => {
    const flat = { t: 0, powerDb: new Float32Array(8).fill(-20), prfHz: 2000 };
    for (const v of consolePower(flat, undefined, 0.008)) expect(v).toBeCloseTo(-20, 5);
    const hole = { ...flat, powerDb: Float32Array.from(flat.powerDb, (v, k) => (k === 3 ? -80 : v)) };
    const shown = consolePower(hole, undefined, 0.008);
    expect(shown[3]).toBeCloseTo(-23, 1);
    const sum = (db: Float32Array) => db.reduce((p, v) => p + 10 ** (v / 10), 0);
    expect(sum(shown)).toBeCloseTo(sum(hole.powerDb), 6);
    expect(hole.powerDb[3]).toBe(-80);
    // la columna anterior cuenta la mitad; una de otra escala o anterior a una pausa, nada
    expect(consolePower({ ...hole, t: 0.008 }, flat, 0.008)[3]).toBeCloseTo(10 * Math.log10(0.0075), 1);
    expect(consolePower({ ...hole, t: 0.1 }, flat, 0.008)[3]).toBeCloseTo(-23, 1);
    expect(consolePower({ ...hole, t: 0.008 }, { ...flat, prfHz: 3000 }, 0.008)[3]).toBeCloseTo(-23, 1);
  });
  it('la consola preserva el blanco y separa señales débiles del ruido a distintas FFT (614)', () => {
    for (const n of [64, 128, 256]) {
      const floor = receiverNoiseDb(0, n) + spectralDisplayOffsetDb(n);
      expect(consoleGrey(floor - 1)).toBe(0);
      expect(consoleGrey(floor)).toBe(1);
      expect(consoleGrey(floor + 12)).toBeGreaterThan(90);
    }
    const levels = Array.from({ length: 101 }, (_, i) => consoleGrey(i - 90));
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(consoleGrey(-8)).toBeLessThan(255);
    expect(consoleGrey(-7)).toBe(255);
    expect(consoleGrey(10)).toBe(255);
  });
  it('la compresión es monótona y recorta solamente brillo, no frecuencia ni velocidad', () => {
    for (const gainDb of [-6, 0, 15, 24])
      for (const dynamicRangeDb of [20, 25, 45, 60]) {
        const p = { gainDb, dynamicRangeDb };
        const values = Array.from({ length: 151 }, (_, i) => spectralGrey(i - 100, p));
        expect(values).toEqual([...values].sort((a, b) => a - b));
        expect(values.every((v) => v >= 0 && v <= 255)).toBe(true);
        expect(spectralGrey(-200, p)).toBe(0);
        expect(spectralGrey(100, p)).toBe(255);
      }
  });
});
