import { describe, expect, it } from 'vitest';
import { tubeQuery } from '../anatomy/primitives';
import type { Vec3 } from '../core/vec3';
import { checkIvcWalls } from '../ui/controllers/imageClick';

function cylinder(r: number) {
  return (p: Vec3) => {
    const vesselHit = tubeQuery(p, {
      kind: 'tube',
      apScale: 1,
      nodes: [
        { p: [0, 0, -40], r },
        { p: [0, 0, 40], r },
      ],
    });
    return { vesselHit, vessel: vesselHit.d < 0 ? ('ivcInfra' as const) : null };
  };
}

describe('Calibre 2D de la VCI (632)', () => {
  it.each([3, 14.4, 19.1, 20, 20.1, 27.7])('acepta %s mm de pared a pared, en los dos sentidos', (mm) => {
    const r = mm / 2;
    for (const edge of [
      [0, r, 0],
      [r, 0, 0],
    ] as Vec3[]) {
      const opposite: Vec3 = [-edge[0], -edge[1], 0];
      expect(checkIvcWalls(edge, opposite, cylinder(r))).toBe(false);
      expect(checkIvcWalls(opposite, edge, cylinder(r))).toBe(false);
    }
  });
  it('distingue el mismo trazo en un vaso mayor y exige los dos cruces', () => {
    const sample = cylinder(14);
    expect(checkIvcWalls([0, -9.55, 0], [0, 9.55, 0], sample)).toBe('walls');
    for (const y of [10, 18]) {
      expect(checkIvcWalls([0, -14, 0], [0, y, 0], sample)).toBe('walls');
      expect(checkIvcWalls([0, y, 0], [0, -14, 0], sample)).toBe('walls');
    }
  });
  it('rechaza un corte oblicuo en eje largo y una cuerda periférica en eje corto aunque toquen ambas paredes', () => {
    expect(checkIvcWalls([0, -10, -10], [0, 10, 10], cylinder(10))).toBe('walls');
    expect(checkIvcWalls([8, -6, 0], [8, 6, 0], cylinder(10))).toBe('walls');
  });
});
