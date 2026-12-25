import { expect, test } from '@playwright/test';
import { GASTRIC_WALL } from '../src/anatomy/organs/abdomen';
import { S0028_BUNDLE } from '../src/anatomy/people/s0028/descriptor';
import { S0028_GUT_LAYER_FADE } from '../src/anatomy/people/s0028/solidsData';
import { Tissue } from '../src/anatomy/tissues';
import { bootWithoutErrors, budget, windowAcquired, pickWindow } from './support';

const STOMACH = 1; // su rótulo en el campo digestivo
const field = S0028_BUNDLE.fields.find((f) => f.name === 'digestiveTract')!;

test('epigastric stomach: folded wall and contents agree on CPU/GPU, without flow or a black cavity (normal-adult)', async ({
  page,
}, info) => {
  budget(120000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea');
  await page.getByRole('button', { name: 'Apnea espiratoria', exact: true }).click();
  await pickWindow(page, 'epigastric');
  await windowAcquired(page, 'epigastric');
  const result = await page.evaluate(
    ({ contents, wall, label, grid, wallMm, margin, fades }) => {
      const s = window.__vexusTest!.sim();
      s.advance(0);
      s.advance(0);
      s.render();
      const a = s.renderer.displayedAnatomy!,
        r = s.renderer,
        img = r.readDisplay();
      // El delgado lleva el mismo contenido: solo cuenta lo que la fuente rotula como estómago.
      const source = s.scene.person.cpu.regional!.s0028SourceValue;
      const points: number[] = [],
        tissues: number[] = [],
        lumen: number[] = [],
        folds: number[] = [];
      let flow = 0;
      // En el umbral en que una capa se funde con la pared (564), la normal difiere hasta 0,003 entre CPU y GPU: esos puntos no se comparan.
      const onFade = (n: readonly number[]) => fades.some((v) => Math.abs(Math.abs(n[1]) - v) < 0.005);
      for (let y = 0; y < img.height; y += 3)
        for (let x = 0; x < img.width; x += 3) {
          const b = r.pixelToBeam(x, y, s.transducer, s.bmode.depthMm);
          if (!b) continue;
          const p = a.frame.curvatureCenter.map(
            (v, i) =>
              v + (s.transducer.curvatureRadius + b.r) * (a.frame.axial[i] * Math.cos(b.theta) + a.frame.lateral[i] * Math.sin(b.theta)),
          ) as [number, number, number];
          const q = s.anatomy.classifyWorld(p, a.sample);
          const isLumen = Number(q.tissue) === contents;
          if ((!isLumen && !wall.includes(Number(q.tissue))) || source(q.material, 'digestiveTract').label % 128 !== label) continue;
          if (q.vessel || q.bloodVelocity || q.flowBasis) flow++;
          // La parte mostrada del estómago, lejos de las fronteras: con los pliegues incluidos
          if (q.boundaryDistance < 0.2 || onFade(q.boundaryNormal)) continue;
          points.push(...p);
          tissues.push(Number(q.tissue));
          (isLumen ? lumen : folds).push(img.gray[y * img.width + x]);
        }
      const gpu = s.gpuQuery(new Float32Array(points), a.frame, true);
      // La pared entera, también fuera del plano: puntos materiales hasta un poco más allá de sus pliegues, fuera de la rejilla
      // del campo y con margen frente a su filtrado. La frontera de cada capa es la que se compara.
      const wallPoints: number[] = [];
      for (let z = 0; z < grid.dimensions[2] - 1; z += 2)
        for (let y = 0; y < grid.dimensions[1] - 1; y += 2)
          for (let x = 0; x < grid.dimensions[0] - 1; x += 2) {
            const p = [x, y, z].map((v, i) => grid.originMm[i] + (v + 0.37) * grid.pitchMm) as [number, number, number];
            const q = source(p, 'digestiveTract');
            if (q.d < 0 && -q.d <= wallMm && q.label % 128 === label) wallPoints.push(...s.anatomy.deformation.toWorld(p, a.sample.resp));
          }
      const world = Float32Array.from(wallPoints);
      const gpuWall = s.gpuQuery(world, a.frame, true);
      const wallCounts: Record<number, number> = {};
      const wallMismatches: unknown[] = [];
      for (let i = 0; i < world.length / 3; i++) {
        const p = [world[3 * i], world[3 * i + 1], world[3 * i + 2]] as [number, number, number];
        const q = s.anatomy.classifyWorld(p, a.sample);
        if (q.boundaryDistance < margin || onFade(q.boundaryNormal)) continue;
        wallCounts[Number(q.tissue)] = (wallCounts[Number(q.tissue)] ?? 0) + 1;
        if (Number(q.tissue) !== gpuWall.tissue[i])
          wallMismatches.push({ p, cpu: q.tissue, gpu: gpuWall.tissue[i], bd: q.boundaryDistance });
      }
      const median = (v: number[]) => [...v].sort((x, y) => x - y)[v.length >> 1];
      return {
        samples: tissues.length,
        lumen: lumen.length,
        folds: folds.length,
        lumenMedian: median(lumen),
        foldsMedian: median(folds),
        flow,
        mismatches: tissues.filter((t, i) => t !== gpu.tissue[i]).length,
        wallCounts,
        wallMismatches,
        glError: r.gl.getError(),
        errors: window.__vexusTest!.loggedErrors(),
      };
    },
    {
      contents: Number(Tissue.GastricContents),
      wall: [Tissue.GutSubmucosa, Tissue.GutMuscularis, Tissue.Bowel] as number[],
      label: STOMACH,
      grid: { originMm: [...field.originMm], dimensions: [...field.dimensions], pitchMm: field.pitchMm },
      wallMm: GASTRIC_WALL.baseMm + GASTRIC_WALL.foldMm + 2,
      margin: 0.02,
      fades: Object.values(S0028_GUT_LAYER_FADE),
    },
  );
  await info.attach('gastric-wall.json', { body: JSON.stringify(result), contentType: 'application/json' });
  expect(result.samples).toBeGreaterThan(200);
  expect(result.lumen).toBeGreaterThan(30);
  expect(result.flow).toBe(0);
  expect(result.mismatches).toBe(0);
  expect(result.wallMismatches).toEqual([]);
  for (const t of [Tissue.GutMuscularis, Tissue.GutSubmucosa, Tissue.Bowel, Tissue.GastricContents])
    expect(result.wallCounts[t] ?? 0, Tissue[t]).toBeGreaterThan(100);
  // Ni una cavidad negra ni un tejido sólido: la luz queda por debajo de los pliegues, y por encima del negro
  expect(result.lumenMedian).toBeGreaterThan(10);
  expect(result.lumenMedian).toBeLessThan(result.foldsMedian);
  expect(result.glError).toBe(0);
  expect(result.errors).toEqual([]);
  expect(errors).toEqual([]);
});
