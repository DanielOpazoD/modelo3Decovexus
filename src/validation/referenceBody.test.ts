import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { torsoDepth, torsoNormal, torsoSkinPoint, type Torso } from '../anatomy/primitives';
import { NORMAL_ADULT } from '../cases';
import {
  BODY_COEFFICIENT_STRIDE,
  BODY_ROWS,
  BODY_SECTORS,
  BODY_STRIDE,
  BODY_SUBDIVISIONS,
  bodyCoefficients,
  bodyDepth,
  bodyGradient,
  bodySection,
  bodyStride,
  COSTAL_BODY_ROWS,
  COSTAL_BODY_STRIDE,
  validateReferenceBody,
} from './support/legacyPerson/referenceBody';
import { AnatomyScene } from './support/legacyPerson/scene';

// Oráculo completo previo a 242: conserva su localizador y no llama al evaluador optimizado.
// Solo los coeficientes inmutables (no modificados por 242) siguen siendo compartidos.
const previousPolynomial = (a: ArrayLike<number>, offset: number, t: number): number =>
  ((a[offset + 3] * t + a[offset + 2]) * t + a[offset + 1]) * t + a[offset];
const previousDifferential = (a: ArrayLike<number>, offset: number, t: number): number =>
  (3 * a[offset + 3] * t + 2 * a[offset + 2]) * t + a[offset + 1];
function previousBodySection(phi: number, z: number, data: Float32Array): [number, number, number, number, number] {
  const rows = BODY_SUBDIVISIONS * (data.length / bodyStride(data) - 1) + 1,
    minZ = data.length === BODY_ROWS * BODY_STRIDE ? -160 : -400;
  const step = (120 - minZ) / (rows - 1);
  const zz = Math.max(0, Math.min(rows - 1, (z - minZ) / step));
  const row = Math.min(rows - 2, Math.floor(zz)),
    f = zz - row;
  const angle = ((((phi / (2 * Math.PI)) % 1) + 1) % 1) * BODY_SECTORS;
  const i = Math.floor(angle),
    g = angle - i;
  const c = bodyCoefficients(data),
    base = row * BODY_COEFFICIENT_STRIDE + i * 16;
  const r = [],
    dp = [];
  for (let k = 0; k < 4; k++) {
    r.push(previousPolynomial(c, base + k * 4, g));
    dp.push(previousDifferential(c, base + k * 4, g));
  }
  const center = (row + 1) * BODY_COEFFICIENT_STRIDE - 4;
  const scale = z >= minZ && z <= 120 ? 1 / step : 0;
  return [
    previousPolynomial(r, 0, f),
    (previousPolynomial(dp, 0, f) * BODY_SECTORS) / (2 * Math.PI),
    scale ? previousDifferential(r, 0, f) * scale : 0,
    previousPolynomial(c, center, f),
    scale ? previousDifferential(c, center, f) * scale : 0,
  ];
}

const bytes = readFileSync('src/anatomy/abdominal-body.bin');
const profile = validateReferenceBody(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
const base = new AnatomyScene(NORMAL_ADULT);
const t: Torso = { ...base.torso, profile };
describe('campo cutáneo, mismo mm/LAS que los órganos', () => {
  it('rechaza tamaño, datos no finitos y radios inválidos sin fallback silencioso', () => {
    expect(() => validateReferenceBody(new Float32Array(10))).toThrow();
    for (const v of [NaN, 0, 400]) {
      const bad = profile.slice();
      bad[1] = v;
      expect(() => validateReferenceBody(bad)).toThrow();
    }
  });
  it('la piel 3D y la piel de adquisición son el mismo campo a múltiples alturas y ángulos', () => {
    for (const z of [-180, -157, -82, -38, 3, 43, 117, 160])
      for (const phi of [-3.14, -1.03, 0.05, 1.1, 2.7, 6.8]) {
        const p = torsoSkinPoint(phi, z, t);
        expect(Math.abs(torsoDepth(p, t))).toBeLessThan(1e-8);
        const n = torsoNormal(p, t);
        expect(Math.hypot(...n)).toBeCloseTo(1, 12);
        expect(bodyDepth([p[0] + n[0], p[1] + n[1], p[2] + n[2]], profile)).toBeGreaterThan(0);
      }
  });
  it('conserva exactamente la profundidad del campo completo en los cuatro formatos de perfil', () => {
    // Perfiles sintéticos válidos: ejercitan la tabla corta, ambos strides costales, centro variable y sector periódico.
    const synthetic = (bodyRows: number, stride: number) =>
      validateReferenceBody(
        Float32Array.from({ length: bodyRows * stride }, (_, i) => {
          const row = Math.floor(i / stride),
            column = i % stride,
            angle = ((column - 1) * 2 * Math.PI) / (stride - 1);
          return column === 0
            ? 10 + 8 * Math.sin(row * 0.37)
            : 115 + 14 * Math.cos(angle) + 18 * Math.sin(2 * angle) + row * 0.21 + 3 * Math.sin(row * 0.3);
        }),
      );
    for (const data of [
      synthetic(BODY_ROWS, BODY_STRIDE),
      profile,
      synthetic(COSTAL_BODY_ROWS, BODY_STRIDE),
      synthetic(COSTAL_BODY_ROWS, COSTAL_BODY_STRIDE),
    ]) {
      const rows = BODY_SUBDIVISIONS * (data.length / bodyStride(data) - 1) + 1,
        minZ = data.length === BODY_ROWS * BODY_STRIDE ? -160 : -400,
        step = (120 - minZ) / (rows - 1);
      const zs = [
        minZ - 100,
        220,
        ...[0, 1, 3, Math.floor(rows / 2), rows - 2, rows - 1].flatMap((row) =>
          [-1e-7, 0, 1e-7].map((offset) => minZ + row * step + offset),
        ),
      ];
      const angles = [-Math.PI, -0.5 * Math.PI, 0, (37 * 2 * Math.PI) / 128, Math.PI].flatMap((a) =>
        [-1e-8, 0, 1e-8].map((offset) => a + offset),
      );
      for (const z of zs)
        for (const angle of angles)
          for (const radius of [0, 40, 150, 300]) {
            const cy = previousBodySection(0, z, data)[3];
            const p: [number, number, number] = [radius * Math.cos(angle), cy + radius * Math.sin(angle), z];
            const y = p[1] - previousBodySection(0, p[2], data)[3];
            const phi = Math.atan2(y, p[0]);
            const previous = previousBodySection(phi, p[2], data);
            // Incluye las derivadas, para que compartir el localizador no oculte una regresión de las normales.
            expect(bodySection(phi, p[2], data)).toEqual(previous);
            expect(bodyDepth(p, data)).toBe(Math.hypot(p[0], y) - previous[0]);
          }
    }
  });
  it('incluye pendiente craneocaudal y deriva el gradiente de su distancia, sin doble registro', () => {
    for (const p of [
      [110, 50, -77],
      [-115, 40, 6],
      [60, 82, 51],
    ] as [number, number, number][]) {
      const g = bodyGradient(p, profile);
      for (let k = 0; k < 3; k++) {
        const a = [...p] as typeof p,
          b = [...p] as typeof p;
        a[k] += 0.001;
        b[k] -= 0.001;
        expect(g[k]).toBeCloseTo((bodyDepth(a, profile) - bodyDepth(b, profile)) / 0.002, 5);
      }
    }
    expect(bodySection(0.71, -420, profile)[2]).toBe(0);
    expect(bodySection(0.71, 200, profile)[4]).toBe(0);
    expect(bodySection(0.71 + 2 * Math.PI, 1, profile)).toEqual(bodySection(0.71, 1, profile));
  });
});
