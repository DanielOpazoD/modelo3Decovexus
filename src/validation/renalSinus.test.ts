import { describe, expect, it } from 'vitest';
import { ANATOMY_GLSL } from '../anatomy/gpu/anatomy.glsl';
import {
  KIDNEY_GLSL,
  KIDNEY_SINUS,
  PYRAMIDS,
  SINUS_FINGER,
  SINUS_FINGERS,
  kidneyOuterSdf,
  kidneyWorld,
  type Kidney,
} from '../anatomy/organs/kidney';
import { classifyKidneys } from './support/legacyPerson/default/classifier';
import { kidneyQuery } from './support/legacyPerson/default/kidneyInterior';
import { sdEllipsoidLocal } from '../anatomy/primitives';
import { Tissue } from '../anatomy/tissues';
import { CASES } from '../cases';
import type { Vec3 } from '../core/vec3';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

const PATIENT = { ...CASES.find((c) => c.id === 'normal-adult')!, respiratoryPattern: 'apnea-expiratory' as const };

describe('seno digitado y médula del riñón (decisión 305)', () => {
  it('crecer las pirámides deja ≥ 2 mm de columna entre vecinas; solo se funden las compuestas de los polos', () => {
    const n = PYRAMIDS.length;
    // las dos últimas son las de los polos, que se funden con la última de la fila que mira a ellos
    const lateralPoles = new Set([`0-${n - 1}`, `3-${n - 2}`]);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if (lateralPoles.has(`${i}-${j}`)) continue;
        const [a, b] = [PYRAMIDS[i], PYRAMIDS[j]];
        const gap = Math.hypot(a.base[0] - b.base[0], a.base[1] - b.base[1], a.base[2] - b.base[2]) - a.baseR - b.baseR;
        expect(gap, `${i}-${j}`).toBeGreaterThanOrEqual(1.95);
      }
  });

  it('los dedos nacen pegados al seno, no cruzan la cápsula en ningún tramo y sus puntas quedan a ≥ 5 mm', () => {
    const scene = new AnatomyScene(PATIENT);
    for (const k of [scene.kidneyRight, scene.kidneyLeft])
      for (const f of SINUS_FINGERS) {
        expect(-kidneyOuterSdf(f.b, k) - SINUS_FINGER.radiusMm).toBeGreaterThanOrEqual(5);
        expect(sdEllipsoidLocal([f.a[0], f.a[1] - KIDNEY_SINUS.offsetV, f.a[2]], KIDNEY_SINUS.radii)).toBeLessThan(SINUS_FINGER.radiusMm);
        for (let t = 0; t <= 1; t += 0.05) {
          const q: Vec3 = [0, 1, 2].map((i) => f.a[i] + (f.b[i] - f.a[i]) * t) as Vec3;
          expect(-kidneyOuterSdf(q, k) - SINUS_FINGER.radiusMm).toBeGreaterThan(0);
        }
      }
  });

  it('la frontera de la clasificación no se cruza: moverse 0,95 × boundaryDistance no cambia de tejido renal', () => {
    const RENAL = new Set<Tissue>([Tissue.RenalCortex, Tissue.RenalMedulla, Tissue.RenalSinus, Tissue.RenalPelvis, Tissue.RenalCapsule]);
    // los tubos no descuentan esa frontera (limitación `kidney-boundary-ignores-tubes`)
    const VESSEL = new Set<Tissue>([Tissue.Blood, Tissue.VesselWallThin, Tissue.ArteryWall]);
    const scan = (scene: AnatomyScene, k: Kidney, witnesses: readonly (readonly [Vec3, Tissue, number])[]) => {
      const at = (q: Vec3) => {
        const p = kidneyWorld(q, k);
        return { p, c: scene.classify(p, BASELINE_CALIBER) };
      };
      // contraejemplos de las revisiones: (punto, tejido, salida real por bisección, mm)
      for (const [q, tissue, exit] of witnesses) {
        const { p } = at(q);
        // Cota del tejido renal antes de los vasos: una raíz segmentaria puede ocupar el testigo.
        const c = classifyKidneys(scene, p).cls!;
        expect(c.tissue).toBe(tissue);
        expect(c.boundaryDistance).toBeLessThan(exit);
      }
      let state = 20261031;
      const rnd = () => (state = (state * 16807) % 2147483647) / 2147483647;
      const dirs: Vec3[] = Array.from({ length: 32 }, (_, i) => {
        const z = 1 - (2 * (i + 0.5)) / 32;
        const r = Math.sqrt(1 - z * z);
        const ph = i * 2.399963229728653;
        return [r * Math.cos(ph), r * Math.sin(ph), z];
      });
      let crossings = 0;
      let regionCrossings = 0;
      let trials = 0;
      for (let i = 0; i < 1500; i++) {
        const q: Vec3 = [-54 + 108 * rnd(), -28 + 56 * rnd(), -24 + 48 * rnd()];
        const { p, c } = at(q);
        if (!RENAL.has(c.tissue) || c.boundaryDistance < 0.05) continue;
        const s = 0.95 * c.boundaryDistance;
        const h = kidneyQuery(p, k);
        const sq = 0.95 * h.inner * 0.75;
        for (const d of dirs) {
          trials++;
          const after = scene.classify([p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s], BASELINE_CALIBER).tissue;
          if (after !== c.tissue && !VESSEL.has(after)) crossings++;
          // los arcuatos son del riñón: su pared arterial no se distingue de la de un tubo en el clasificador, sí aquí
          const hq = kidneyQuery(kidneyWorld([q[0] + d[0] * sq, q[1] + d[1] * sq, q[2] + d[2] * sq], k), k);
          if (hq.dOuter >= 0 || hq.region !== h.region) regionCrossings++;
        }
      }
      expect(trials).toBeGreaterThan(5000);
      expect(crossings).toBe(0);
      expect(regionCrossings).toBe(0);
    };
    const scene = new AnatomyScene(PATIENT);
    scan(scene, scene.kidneyRight, [[[0.5, 7, 0], Tissue.RenalPelvis, 1.197]]);
    scan(scene, scene.kidneyLeft, []);
  });
  it('la GLSL aplica las mismas fronteras que TS', () => {
    expect(KIDNEY_GLSL).toContain('float lp = (length(vec3(q.x, q.y - uKidSinus[k].w - PELVIS.w, q.z) / PELVIS.xyz) - 1.0) * PELVIS.z;');
    expect(KIDNEY_GLSL).toContain('inner = min(min(-dSinus, -dOuter), lp); return 2;');
    expect(ANATOMY_GLSL).toMatch(/int region = kidneyQuery\(m, k, inner, dOuter\);\s+inner \*= 0\.75;/);
  });
});
