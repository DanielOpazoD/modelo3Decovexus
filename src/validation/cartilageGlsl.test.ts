import { expect, it } from 'vitest';
import { CARTILAGE_GLSL } from '../anatomy/gpu/referenceCartilage.glsl';
import { CARTILAGE_ROWS, CARTILAGE_X0, CARTILAGE_X1 } from '../anatomy/referenceCartilageData';

it('cartílago costal: la GLSL lee las secciones de la TS y cierra la misma distancia', () => {
  const glsl = CARTILAGE_GLSL(7),
    last = CARTILAGE_ROWS.length - 1;
  expect(glsl).toContain(`float u = clamp((x - ${CARTILAGE_X0}) / stepX, 0.0, ${last}.0);`);
  expect(glsl).toContain(`stepX = ${(CARTILAGE_X1 - CARTILAGE_X0) / last};`);
  expect(glsl).toContain('vec4 a = sceneTexel(7 + i), b = sceneTexel(7 + i + 1), q = mix(a, b, u - float(i));');
  expect(glsl).toContain(`return max((rho - 1.0) * min(q.z, q.w), max(${CARTILAGE_X0} - x, x - ${CARTILAGE_X1}));`);
});
