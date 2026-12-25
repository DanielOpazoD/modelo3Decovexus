import { test, expect } from '@playwright/test';
import { bootWithoutErrors, budget, checkAfterEach } from './support';
import { Interface } from '../src/anatomy/interfaces';
checkAfterEach();
for (const reference of [false, true])
  test(`eje diafragmático sin singularidad CPU/GPU (${reference ? 'referencia' : 's0028'})`, async ({ page }, info) => {
    budget(180_000);
    await bootWithoutErrors(page, reference ? '?e2e=1&abdomen=legacy&reference=1' : '?e2e=1&abdomen=s0028');
    const points = await page.evaluate(() => {
      const sim = window.__vexusTest!.sim(),
        cal = sim.anatomy.caliberFor(sim.sample),
        y0 = sim.scene.torso.y0 ?? 0;
      const points: [number, number, number][] = [];
      // El eje del cuerpo y la cúpula izquierda: en la línea media de s0028, tras la cava, casi no queda pulmón (decisión 558), y en la
      // derecha el hígado ocupa la lámina.
      for (const x0 of [0, 60])
        for (const radius of [0, 0.03, 0.3, 3, 6, 14])
          for (let i = 0; i < (radius === 0 ? 1 : 12); i++) {
            const phi = (i * Math.PI) / 6,
              x = x0 + radius * Math.cos(phi),
              y = y0 + radius * Math.sin(phi);
            for (const target of [-0.75, 0.5, 1.75, 2.75]) {
              let lo = -150,
                hi = 150;
              for (let j = 0; j < 35; j++) {
                const z = (lo + hi) / 2;
                if (sim.scene.faceSdf([x, y, z], cal, 'dome')! > target) lo = z;
                else hi = z;
              }
              points.push([x, y, (lo + hi) / 2]);
            }
          }
      return points;
    });
    const { rows } = await page.evaluate((p) => window.__vexusTest!.corticalSamples(p), points);
    expect(rows).toHaveLength(488);
    // el eje (los 244 primeros) y la cúpula, por separado: la singularidad que se vigila está en el eje
    const faces = [0, 0];
    let minDot = 1,
      maxError = 0,
      maxNormError = 0;
    for (const [i, r] of rows.entries()) {
      expect(r.every(Number.isFinite), `muestra ${i}`).toBe(true);
      expect(r[7], `tejido ${i}`).toBe(r[0]);
      expect(r[8], `cara ${i}`).toBe(r[1]);
      if (r[1] !== Number(Interface.DiaphragmLiver)) continue;
      faces[i < 244 ? 0 : 1]++;
      maxError = Math.max(maxError, Math.abs(r[2] - r[9]));
      minDot = Math.min(minDot, r[3] * r[10] + r[4] * r[11] + r[5] * r[12]);
      maxNormError = Math.max(maxNormError, Math.abs(r[6] - r[13]));
    }
    expect(faces[0]).toBeGreaterThan(reference ? 20 : 5);
    expect(faces[1]).toBeGreaterThan(20);
    expect(maxError).toBeLessThan(0.02);
    expect(minDot).toBeGreaterThan(0.99);
    expect(maxNormError).toBeLessThan(0.01);
    info.annotations.push({
      type: 'diaphragm-axis-parity',
      description: JSON.stringify({ samples: rows.length, faces, minDot, maxError, maxNormError }),
    });
  });
