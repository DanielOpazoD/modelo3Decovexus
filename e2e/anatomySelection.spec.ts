import { expect, test, type Page } from '@playwright/test';
import { bootWithoutErrors, budget, checkAfterEach, expectSameImage, pickWindow, windowAcquired, withinFrames } from './support';

checkAfterEach();
async function liverPoint(page: Page) {
  return page.locator('#cutmap').evaluate((el) => {
    const c = el as HTMLCanvasElement,
      data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const pixels: number[] = [];
    for (let i = 0; i < data.length; i += 4) if (data[i] === 140 && data[i + 1] === 90 && data[i + 2] === 60) pixels.push(i / 4);
    if (!pixels.length) return null;
    const index = pixels[Math.floor(pixels.length / 2)],
      box = c.getBoundingClientRect();
    return {
      x: box.x + (((index % c.width) + 0.5) / c.width) * box.width,
      y: box.y + ((Math.floor(index / c.width) + 0.5) / c.height) * box.height,
    };
  });
}

test('clic permanece en mapas/cine y salir; cancelación explícita sin alterar señal', async ({ page }, info) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app');
  await pickWindow(page, 'portal');
  await windowAcquired(page, 'portal');
  await page.locator('#freeze').click();
  await withinFrames(page, 30, 'mapa hepático del cuadro congelado', async () => {
    const matches = await page
      .locator('#cutmap')
      .evaluate((el) => el.dataset.acquiredFrame === String(window.__vexusTest!.sim().renderer.displayedFrame!.n));
    return (matches && (await liverPoint(page)) !== null) || 'mapa aún pendiente del cuadro';
  });
  const snapshot = () =>
    page.evaluate(() => {
      const s = window.__vexusTest!.sim();
      return { gray: Array.from(s.renderer.readDisplay().gray), pose: s.pose, equipment: s.equipment, time: s.physiology.clock.t };
    });
  const { gray: held, ...before } = await snapshot(),
    point = (await liverPoint(page))!;
  expect(held.some((x) => x !== 0)).toBe(true);
  await page.mouse.click(point.x, point.y);
  await page.mouse.move(750, 25);
  await expect(page.locator('#cutmap')).toHaveAttribute('data-selected-key', 'o:1');
  await expect(page.locator('#overlay')).toHaveAttribute('data-anatomy-hover', 'Hígado');
  const { gray: shown, ...after } = await snapshot();
  expect(after).toEqual(before);
  expectSameImage(shown, held);
  await page.screenshot({ path: info.outputPath('selected-liver.png') });
  await page.locator('#cutmap').press('Escape');
  await expect(page.locator('#cutmap')).not.toHaveAttribute('data-selected-key');
  await page.mouse.click(point.x, point.y);
  await page.mouse.move(750, 25);
  await page.locator('#freeze').click();
  let previousMap = await page.locator('#cutmap').getAttribute('data-acquired-frame');
  let renewedMaps = 0;
  // Two actually replaced maps prove persistence; a fixed JS-frame count need not contain a new map.
  await withinFrames(page, 30, 'selección sobre dos mapas vivos nuevos', async () => {
    const next = await page.locator('#cutmap').getAttribute('data-acquired-frame');
    if (next && next !== previousMap) {
      renewedMaps++;
      previousMap = next;
    }
    expect(await page.locator('#cutmap').getAttribute('data-selected-key')).toBe('o:1');
    return renewedMaps >= 2 || 'faltan mapas adquiridos';
  });
  await expect(page.locator('#cutmap')).toHaveAttribute('data-selected-key', 'o:1');
  await page.selectOption('#case-select', 'severe-congestion');
  await withinFrames(page, 3, 'selección borrada al presentar el nuevo paciente', async () =>
    page.evaluate(
      () =>
        (window.__vexusTest!.sim().patient.id === 'severe-congestion' &&
          !document.querySelector('#cutmap')!.hasAttribute('data-selected-key') &&
          !document.querySelector('#overlay')!.hasAttribute('data-anatomy-hover')) ||
        'selección del paciente anterior pendiente',
    ),
  );
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => window.__vexusTest!.loggedErrors())).toEqual([]);
});
