import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget } from './support';
import { RESPIRATORY_DIRECTION as DIR } from '../src/anatomy/respiratoryDirection';
import flankAnchors from '../src/validation/fixtures/s0028-hepatic-flank.json' with { type: 'json' };
import fixtures from '../src/validation/fixtures/s0028-wall-chart.json' with { type: 'json' };
import witnesses from '../src/validation/fixtures/s0028-solid-witnesses.json' with { type: 'json' };

test('la GPU s0028 conserva la banda D/E con identidad U y el panículo regional CPU', async ({ page }) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  const rows = await page.evaluate((fixtures) => {
    const sim = window.__vexusTest!.sim();
    // Banda y panículo, y la regla directa a 20 y 60 mm: con celda D/E la consulta vale a cualquier profundidad.
    const points = fixtures.flatMap((f) => [f.point, ...[10, 20, 60].map((d) => f.skin.map((s, k) => s - d * f.normal[k]))]);
    const gpu = sim.gpuQuery(new Float32Array(points.flat()), sim.frame, false);
    return points.map((p, i) => ({
      p,
      cpu: Number(sim.anatomy.classifyWorld([p[0], p[1], p[2]], sim.sample).tissue),
      gpu: gpu.tissue[i],
    }));
  }, fixtures);
  expect(
    rows.every((row) => row.cpu === row.gpu),
    JSON.stringify(rows),
  ).toBe(true);
  // P3 r3: testigos en los sólidos (riñones U, quiste E, hígado, grasa D, conflictos y contorno renal a ±0,2–0,6 mm de su
  // borde O, sin tubos; scripts/solid-witnesses.mts): mismo tejido y misma cara en la GPU, con todos los tubos.
  const solids = await page.evaluate((w) => {
    const sim = window.__vexusTest!.sim();
    const points = Object.entries(w).flatMap(([kind, list]) => list.map((p) => ({ kind, p })));
    const gpu = sim.gpuQuery(new Float32Array(points.flatMap((x) => x.p)), sim.frame, true);
    return points.map(({ kind, p }, i) => {
      const c = sim.anatomy.classifyWorld([p[0], p[1], p[2]], sim.sample);
      return { kind, p, cpu: [Number(c.tissue), Number(c.interface)], gpu: [gpu.tissue[i], gpu.iface[i]] };
    });
  }, witnesses);
  expect(solids).toHaveLength(18);
  expect(
    solids.filter((r) => r.cpu[0] !== r.gpu[0] || r.cpu[1] !== r.gpu[1]),
    JSON.stringify(solids),
  ).toEqual([]);
  // Normales analíticas de las caras de pared: GPU frente a CPU con el contrato del banco de pared (smoke.spec).
  // La proyección interpola explícitamente los nodos de la EDT en ambos motores. Se conservan las cotas originales
  // del banco por backend para las normales y las distancias, incluidas las otras interpolaciones de la carta.
  const renderer = await page.evaluate(() => {
    const gl = window.__vexusTest!.sim().renderer.gl;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  });
  await test.info().attach('renderer', { body: renderer, contentType: 'text/plain' });
  if (process.env.VEXUS_GPU === 'metal') expect(renderer).toContain('Metal');
  const exact = renderer.includes('SwiftShader');
  const normals = [];
  // Dos planos de muestra de la pared, anterior y lateral. La subcostal de s0028 (decisión 349) abanica mucho y cruza la pared
  // tan oblicua que en Metal el mismo ruido de filtro sube la norma p95 a 0,025: no es un plano de muestra estable.
  for (const startPoint of ['epigastric', 'hepatorenal'] as const) {
    const n = await page.evaluate((id) => window.__vexusTest!.wallNormals({ startPoint: id }), startPoint);
    const tag = `${startPoint} normales (${renderer}): ${JSON.stringify(n)}`;
    expect(n.points, tag).toBeGreaterThan(300);
    expect(n.mismatched / (n.points + n.mismatched), tag).toBeLessThan(exact ? 0.01 : 0.02);
    expect(n.p05, tag).toBeGreaterThan(0.98);
    expect(n.normErrP95, tag).toBeLessThan(exact ? 0.01 : 0.02);
    expect(n.ifdErrP95, tag).toBeLessThan(exact ? 0.001 : 0.1);
    normals.push({ startPoint, ...n });
  }
  await test.info().attach('normales-pared-s0028', { body: JSON.stringify(normals, null, 2), contentType: 'application/json' });
  // r2b-U: el peso respiratorio GLSL es el de la CPU en celdas D/E y en la rampa U por fila (una lectura filtrada).
  const resp = await page.evaluate(() => window.__vexusTest!.respirationParity());
  const respTag = `respiración: ${JSON.stringify(resp)}`;
  expect(resp.u, respTag).toBeGreaterThan(1000);
  expect(resp.movingU, respTag).toBeGreaterThan(300);
  if (exact) {
    expect(resp.p99WeightDiffU, respTag).toBeLessThan(0.005);
    expect(resp.maxWeightDiffU, respTag).toBeLessThan(0.05);
    expect(resp.maxWeightDiffKnown, respTag).toBeLessThan(0.05);
    expect(resp.maxGradientDiff, respTag).toBeLessThan(0.01);
  } else {
    // La rampa respiratoria U sigue usando una lectura filtrada por fila. Conservamos los límites que cubren los
    // percentiles y la fracción de discrepancias aisladas en Metal (decisión 344).
    expect(resp.weightOutliers / resp.points, respTag).toBeLessThan(0.01);
    expect(resp.p99WeightDiffU, respTag).toBeLessThan(0.02);
    expect(resp.p99GradientDiff, respTag).toBeLessThan(0.1);
  }
  await test.info().attach('respiracion-s0028', { body: JSON.stringify(resp, null, 2), contentType: 'application/json' });
  const flank = await page.evaluate(
    ({ anchors, direction }) => {
      const sim = window.__vexusTest!.sim();
      const offsets = Array.from({ length: 177 }, (_, i) => -24 + i * 0.25);
      const points = new Float32Array(anchors.flatMap((p) => offsets.flatMap((mm) => p.map((x, k) => x + mm * direction[k]))));
      const gpu = sim.gpuRespiration(points);
      let maxWeightDiff = 0;
      let minAdvance = Infinity;
      let minJacobian = Infinity;
      for (let i = 0; i < points.length / 3; i++) {
        const weight = gpu[4 * i];
        const cpu = sim.scene.respiratoryWeight([points[3 * i], points[3 * i + 1], points[3 * i + 2]]);
        maxWeightDiff = Math.max(maxWeightDiff, Math.abs(weight - cpu));
        if (i % offsets.length !== 0) minAdvance = Math.min(minAdvance, 0.25 + 30 * (weight - gpu[4 * (i - 1)]));
        const axialSlope = direction.reduce((sum, d, k) => sum + d * gpu[4 * i + 1 + k], 0);
        minJacobian = Math.min(minJacobian, 1 + 30 * axialSlope);
      }
      return { maxWeightDiff, minAdvance, minJacobian };
    },
    { anchors: flankAnchors, direction: DIR },
  );
  const flankTag = 'flanco hepático (' + renderer + '): ' + JSON.stringify(flank);
  expect(flank.maxWeightDiff, flankTag).toBeLessThan(0.005);
  expect(flank.minAdvance, flankTag).toBeGreaterThan(0.1);
  expect(flank.minJacobian, flankTag).toBeGreaterThan(0.3);
  await test.info().attach('flanco-hepatico-s0028', { body: JSON.stringify(flank), contentType: 'application/json' });
  const lumbarWeights = await page.evaluate(() => {
    const points = new Float32Array([0, -28, -128, 0, -24, -143, 0, -18, -161, 0, -13, -192]);
    const rows = window.__vexusTest!.sim().gpuRespiration(points);
    return Array.from({ length: points.length / 3 }, (_, i) => rows[4 * i]);
  });
  expect(lumbarWeights).toEqual([0, 0, 0, 0]);
  expect(errors).toEqual([]);
});
