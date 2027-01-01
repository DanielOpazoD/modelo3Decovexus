import { expect, test, type Page } from '@playwright/test';
import { bootWithoutErrors, requestExpiratoryApnea, budget, measurePw, frames } from './support';

const snapshot = (page: Page) =>
  page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    return {
      t: s.physiology.clock.t,
      revision: s.pwChain.revision,
      particles: s.sampleVolume.particleCount,
      columns: s.spectral.columns.map((c) => [c.t, c.prfHz, c.powerDb.reduce((a, b) => a + b, 0)]),
    };
  });

const spectralPixels = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#spectrum')!;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let y = 35; y < canvas.height - 25; y++)
      for (let x = 80; x < canvas.width - 80; x++) {
        const i = (y * canvas.width + x) * 4,
          r = pixels[i];
        if (r >= 12 && Math.abs(pixels[i + 1] - 0.95 * r) < 2 && Math.abs(pixels[i + 2] - 0.75 * r) < 2) count++;
      }
    return count;
  });

async function setSlider(page: Page, name: string, value: string) {
  // el mando del panel: la barra lleva otra «Ganancia», la de la imagen
  await page
    .locator('#panel')
    .getByRole('slider', { name, exact: true })
    .evaluate((input, next) => {
      (input as HTMLInputElement).value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
}

test('PW congelado: filtro y ganancia invalidan la señal sin reinterpretar capturas guardadas', async ({ page }) => {
  budget(180_000);
  const errors = await bootWithoutErrors(page, '?e2e=1');
  await requestExpiratoryApnea(page);
  await page.keyboard.press('p');
  expect(
    await page.evaluate(() => {
      window.__vexusTest!.goToStartPoint('portalTrunk');
      return window.__vexusTest!.placeGate(['pvTrunk']);
    }),
  ).toBe(true);
  await frames(page);
  await page.evaluate(() => {
    window.__vexusTest!.advance(8);
    window.__vexusTest!.advance(3);
  });
  await measurePw(page, 'portal');
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.result')).toContainText(/Porta: PF \d+,\d %[\s\S]*Medianas · máx \d+\.\d · mín \d+\.\d cm\/s/);
  const captured = await page.locator('.result').textContent();
  const initial = await snapshot(page);
  expect(initial.columns.length).toBeGreaterThan(100);
  expect(await spectralPixels(page)).toBeGreaterThan(100);
  await test.info().attach('pw-before-change', { body: await page.locator('#spectrum').screenshot(), contentType: 'image/png' });
  await page.getByRole('tab', { name: 'Doppler' }).click();
  await page.getByRole('button', { name: 'Ajustes de PW', exact: true }).click();
  await setSlider(page, 'Línea de base', '0.2');
  await page.getByRole('button', { name: 'Invertir espectro', exact: true }).click();
  expect(await snapshot(page)).toEqual(initial);
  await page.getByRole('button', { name: 'Invertir espectro', exact: true }).click();
  await setSlider(page, 'Línea de base', '0');
  for (const [name, value, original] of [
    ['Filtro de pared', '100', '25'],
    ['Ganancia', '12', '0'],
  ]) {
    await page.getByRole('tab', { name: 'Doppler' }).click();
    const before = await snapshot(page);
    await setSlider(page, name, value);
    await setSlider(page, name, original);
    const after = await snapshot(page);
    expect(after.t).toBe(initial.t);
    expect(after.particles).toBe(initial.particles);
    expect(after.revision).toBeGreaterThan(before.revision);
    expect(after.columns).toEqual([]);
    await expect.poll(() => spectralPixels(page)).toBe(0);
    await test.info().attach(`pw-empty-${name}`, { body: await page.locator('#spectrum').screenshot(), contentType: 'image/png' });
    await page.getByRole('tab', { name: 'Resultado' }).click();
    // Lo medido no cambia. Se avisa de que es de antes con la fila de su toma o, si se guardó sin cuadros (sin GPU), con
    // «captura previa»: una de las dos cosas y nunca ambas (decisión 556).
    const text = (await page.locator('.result').textContent())!;
    expect(text.replace(' · captura previa', '')).toBe(captured);
    expect(text.includes('captura previa')).toBe((await page.locator('.result [data-review-pw="portal"]').count()) === 0);
    // Sin señal nueva no hay qué medir: queda repetir la toma.
    await expect(page.locator('#measure')).toBeDisabled();
    await expect(page.locator('#pw-repeat')).toBeVisible();
  }
  await page.locator('#pw-repeat').click();
  await frames(page);
  await page.evaluate(() => {
    window.__vexusTest!.advance(8);
    window.__vexusTest!.advance(3);
  });
  await measurePw(page, 'portal');
  await expect(page.locator('.result')).toContainText(/Porta: PF \d+,\d %[\s\S]*Medianas · máx \d+\.\d · mín \d+\.\d cm\/s/);
  await expect(page.locator('.result')).not.toContainText('captura previa');
  expect(errors).toEqual([]);
});
