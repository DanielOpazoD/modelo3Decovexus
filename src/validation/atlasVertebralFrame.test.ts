import { expect, it } from 'vitest';
import { boneSurfaceFrame } from './support/legacyPerson/thoracicAtlas';

it('el marco estima curvatura de esfera, plano y campo constante sin generar valores no finitos', () => {
  const sphere = boneSurfaceFrame([30, 0, 0], (p) => Math.hypot(...p) - 30);
  // Central second differences over h=3 mm: relative truncation O(h²/R²).
  expect(sphere.curvature).toBeCloseTo(1 / 30, 3);
  expect(boneSurfaceFrame([0, 0, 0], (p) => p[1]).curvature).toBe(0);
  expect(boneSurfaceFrame([0, 0, 0], () => 16)).toEqual({ axis: [0, 0, 1], curvature: 0 });
});
