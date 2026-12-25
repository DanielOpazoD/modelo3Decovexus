import { Vector3, type Mesh } from 'three';
import { expect, it } from 'vitest';
import type { Vec3 } from '../core/vec3';
import { CONVEX_C35, pointOnLine } from '../probe/probe';
import { disposeObject } from '../ui/navigator3d/common';
import { buildProbe } from '../ui/navigator3d/probe';

it('places every physical lens element at its radial acoustic origin', () => {
  const { probe } = buildProbe(CONVEX_C35);
  probe.updateMatrixWorld(true);
  const lens = probe.children[0] as Mesh,
    positions = lens.geometry.getAttribute('position');
  const frame = {
    face: [0, 0, 0] as Vec3,
    axial: [0, 0, 1] as Vec3,
    lateral: [1, 0, 0] as Vec3,
    elevation: [0, 1, 0] as Vec3,
    curvatureCenter: [0, 0, -60] as Vec3,
    skinPoint: [0, 0, 0] as Vec3,
    skinNormal: [0, 0, -1] as Vec3,
  };
  for (let i = 0; i < positions.count; i++) {
    const p = new Vector3().fromBufferAttribute(positions, i).applyMatrix4(lens.matrixWorld).multiplyScalar(10);
    const theta = Math.atan2(p.x, p.z + 60),
      origin = pointOnLine(frame, CONVEX_C35, theta, 0);
    expect(Math.hypot(p.x - origin[0], p.z - origin[2])).toBeLessThan(0.00001);
    expect(Math.abs(p.y)).toBeLessThanOrEqual(CONVEX_C35.elevationMm / 2 + 0.00001);
    expect(Math.abs(theta)).toBeLessThanOrEqual(CONVEX_C35.halfSector + 0.00001);
  }
  expect(2 * CONVEX_C35.curvatureRadius * Math.sin(CONVEX_C35.halfSector)).toBeCloseTo(CONVEX_C35.footprintMm, 10);
  disposeObject(probe);
});
