import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, pickWindow, windowAcquired } from './support';

// Decisión 573: la cara del pulmón que no hace espejo (547), detrás de la cava en la subxifoidea de s0028. Salía a grumos de
// cuatro líneas y a un tercio de su brillo: la mirada 0 cortaba su pulso en el borde de la fila gruesa y las dirigidas no la dibujaban.
test('la línea pleural sin espejo es continua y la dibujan las tres miradas', async ({ page }) => {
  budget(180_000);
  await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
  await page.getByRole('button', { name: 'Apnea espiratoria', exact: true }).click();
  await pickWindow(page, 'subxiphoid');
  await windowAcquired(page, 'subxiphoid');
  await page.evaluate(() => window.__vexusTest!.advance(0.5));
  await page.locator('#freeze').click();
  const rows = await page.evaluate(() => {
    const sim = window.__vexusTest!.sim();
    const renderer = sim.renderer;
    const depth = sim.bmode.depthMm;
    // Pico de la envolvente por línea entre 118 y 132 mm: ahí la línea pleural es lo único brillante.
    const peaks = (env: { lines: number; samples: number; data: Float32Array }): number[] => {
      const out: number[] = [];
      for (let line = 80; line <= 120; line++) {
        let peak = 0;
        for (let y = Math.floor((118 / depth) * env.samples); y <= Math.ceil((132 / depth) * env.samples); y++)
          peak = Math.max(peak, env.data[y * env.lines + line]);
        out.push(peak);
      }
      return out;
    };
    return {
      depth,
      looks: [0, 1, 2].map((slot) => peaks(renderer.readLookEnvelope(slot))),
      compound: peaks(renderer.readEnvelope({ source: 'compound' })),
    };
  });
  expect(rows.depth).toBe(165);
  const median = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];
  // Salto relativo mayor entre líneas vecinas: a grumos pasaba de 0,7 (0,34 → 0,09); lisa no llega a 0,3.
  const jump = (v: number[]): number => Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i]) / Math.max(x, v[i])));
  const tag = JSON.stringify({
    looks: rows.looks.map((v) => [median(v), jump(v)]),
    compound: [median(rows.compound), jump(rows.compound)],
  });
  for (const v of [...rows.looks, rows.compound]) expect(jump(v), tag).toBeLessThan(0.4);
  // Las dirigidas la llevan con el brillo de la mirada 0 (antes, 40 veces menos), y el compuesto no la deja a un tercio.
  for (const slot of [1, 2]) expect(median(rows.looks[slot]) / median(rows.looks[0]), tag).toBeGreaterThan(0.6);
  expect(median(rows.compound) / median(rows.looks[0]), tag).toBeGreaterThan(0.7);
});
