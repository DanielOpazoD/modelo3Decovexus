import { expect, test, type Page } from '@playwright/test';
import { bootWithoutErrors, budget, windowAcquired, withinFrames, pickWindow } from './support';

/** Señala el color pedido: en la fila a la fracción `at` de sus celdas, de arriba abajo, el centro del tramo más largo. */
async function pointAt(page: Page, rgb: number[], at = 0.5) {
  const p = await page.locator('#cutmap').evaluate(
    (el, { rgb, at }) => {
      const c = el as HTMLCanvasElement,
        d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const is = (k: number) => rgb.every((v, j) => d[4 * k + j] === v);
      const points = Array.from({ length: c.width * c.height }, (_, k) => k).filter(is);
      if (!points.length) return null;
      const row = Math.floor(points[Math.floor(points.length * at)] / c.width);
      let best = 0,
        centre = 0;
      for (let x = 0, run = 0; x < c.width; x++) {
        run = is(row * c.width + x) ? run + 1 : 0;
        if (run > best) [best, centre] = [run, x - (run - 1) / 2];
      }
      const box = c.getBoundingClientRect();
      return { x: box.x + ((centre + 0.5) / c.width) * box.width, y: box.y + ((row + 0.5) / c.height) * box.height };
    },
    { rgb, at },
  );
  expect(p, `estructura presente en el plano: ${rgb.join(',')}`).not.toBeNull();
  await page.mouse.move(p!.x, p!.y);
}

test('identifica y demarca hígado/porta sin alterar señal; sale, cambia plano y revisa cine', async ({ page }, info) => {
  budget(180_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea');
  await pickWindow(page, 'portal');
  await windowAcquired(page, 'portal');
  await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    for (let i = 0; i < 6; i++) {
      s.advance(s.physiology.clock.dt);
      s.render();
    }
  });
  await page.locator('#freeze').click();
  await page.locator('#cutmap').scrollIntoViewIfNeeded();
  const snapshot = () =>
    page.evaluate(() => {
      const s = window.__vexusTest!.sim(),
        pixels = s.renderer.readDisplay().gray;
      let hash = 2166136261;
      for (const v of pixels) hash = Math.imul(hash ^ v, 16777619);
      return { hash, pose: s.pose, equipment: s.equipment };
    });
  await withinFrames(page, 30, 'mapa visible del cuadro congelado con parénquima hepático', async () =>
    page.locator('#cutmap').evaluate((el) => {
      const c = el as HTMLCanvasElement,
        shown = window.__vexusTest!.sim().renderer.displayedFrame!,
        data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let liver = 0;
      for (let k = 0; k < data.length; k += 4) if (data[k] === 140 && data[k + 1] === 90 && data[k + 2] === 60) liver++;
      // Guarda de mapa presente, no umbral de fidelidad: más de una celda aislada
      // o un componente de color casual; además pertenece al cuadro presentado.
      return (liver > 50 && c.dataset.acquiredFrame === String(shown.n)) || 'mapa aún pendiente del cuadro';
    }),
  );
  const before = await snapshot();
  await pointAt(page, [140, 90, 60]);
  await expect(page.locator('.anatomy-tooltip')).toContainText('Hígado');
  await expect(page.locator('#overlay')).toHaveAttribute('data-anatomy-hover', 'Hígado');
  await expect
    .poll(() =>
      page.locator('#overlay').evaluate((el) => {
        const c = el as HTMLCanvasElement,
          d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let k = 0; k < d.length; k += 4) if (d[k] < 120 && d[k + 1] > 190 && d[k + 2] > 160 && d[k + 3] > 128) n++;
        return n;
      }),
    )
    .toBeGreaterThan(50);
  await page.screenshot({ path: info.outputPath('hover-liver.png') });
  // La mesentérica y la esplénica comparten el color de la porta: a dos quintos la fila solo cruza el tronco; en la mitad, también la mesentérica.
  await pointAt(page, [225, 120, 225], 0.4);
  await expect(page.locator('.anatomy-tooltip')).toContainText('porta');
  await expect(page.locator('#cutmap')).toHaveAttribute('data-hover-key', /v:pv/);
  await expect(page.locator('#overlay')).toHaveAttribute('data-anatomy-hover', /porta/);
  await page.screenshot({ path: info.outputPath('hover-portal.png') });
  expect(await snapshot()).toEqual(before);
  await page.mouse.move(700, 20);
  await expect(page.locator('.anatomy-tooltip')).toBeHidden();
  await expect(page.locator('#overlay')).not.toHaveAttribute('data-anatomy-hover');

  const old = await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    return { index: s.renderer.cineCount - 1, frame: s.renderer.displayedFrame!.anatomy.frame };
  });
  await page.locator('#freeze').click();
  await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    s.setPose({ ...s.pose, phi: s.pose.phi + 0.4 });
    for (let i = 0; i < 6; i++) {
      s.advance(s.physiology.clock.dt);
      s.render();
    }
  });
  await page.locator('#freeze').click();
  await page.locator('#cine').fill(String(old.index));
  await page.locator('#cine').dispatchEvent('input');
  await expect.poll(() => page.evaluate(() => window.__vexusTest!.sim().renderer.displayedFrame!.anatomy.frame)).toEqual(old.frame);
  // Plazo en cuadros: con SwiftShader el movimiento del ratón espera a un cuadro que puede pasar de 15 s de reloj
  // (ejecuciones 41141286846 y 43176136188).
  await withinFrames(page, 30, 'el mapa del cuadro viejo identifica el hígado', async () => {
    await pointAt(page, [140, 90, 60]);
    const hover = await page.locator('#overlay').getAttribute('data-anatomy-hover');
    return hover === 'Hígado' || `rótulo: ${hover}`;
  });
  await page.screenshot({ path: info.outputPath('hover-old-cine.png') });
  await page.mouse.move(700, 20);
  await page.selectOption('#case-select', 'severe-congestion');
  await expect(page.locator('#overlay')).not.toHaveAttribute('data-anatomy-hover');
  await expect(page.locator('.anatomy-tooltip')).toBeHidden();
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => window.__vexusTest!.loggedErrors())).toEqual([]);
});
