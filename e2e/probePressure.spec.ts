import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, windowAcquired, withinFrames, withinSimSeconds } from './support';

for (const caseId of ['normal-adult', 'severe-congestion'])
  test(`pressure control commands the full physical lift range, ${caseId}`, async ({ page }, info) => {
    budget(120_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028');
    await page.selectOption('#case-select', caseId);
    for (const viewport of [
      { width: 1440, height: 1000 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await page.getByRole('tab', { name: 'Adquirir', exact: true }).click();
      const slider = page.getByRole('slider', { name: 'Presión', exact: true });
      // La presión manda hundimiento (-lift). El modelo ya admite lift -6..25 mm;
      // el mando debe ejecutar sus extremos y exponer toda la separación.
      await expect(slider).toHaveAttribute('min', '-25');
      await expect(slider).toHaveAttribute('max', '6');
      for (const [key, pressure] of [
        ['End', 6],
        ['Home', -25],
      ] as const) {
        await slider.focus();
        await slider.press(key);
        await expect(slider).toHaveValue(String(pressure));
        await withinFrames(page, 12, `adquisición de presión ${pressure}`, async () =>
          page.evaluate((p) => {
            const s = window.__vexusTest!.sim();
            const acquired = s.renderer.displayedAnatomy;
            return (s.pose.lift === -p && acquired?.pose.lift === -p) || 'mando y adquisición aún no coinciden';
          }, pressure),
        );
      }
      // El control real debe devolver la pose y la imagen desde la separación a contacto.
      await slider.evaluate((element: HTMLInputElement) => {
        element.value = '0';
        element.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await withinFrames(page, 12, 'contacto recuperado', async () =>
        page.evaluate(() => {
          const s = window.__vexusTest!.sim();
          return (s.pose.lift === 0 && s.renderer.displayedAnatomy?.pose.lift === 0) || 'contacto pendiente';
        }),
      );
      await expect(slider).toHaveValue('0');
      await page.screenshot({ path: info.outputPath(`pressure-${caseId}-${viewport.width}.png`) });
    }
    expect(errors).toEqual([]);
  });

test('la hepatorrenal avisa en el lado con poco apoyo y retira el aviso al recuperarlo', async ({ page }) => {
  budget(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028&alumno');
  await page.locator('#window-select').selectOption('hepatorenal');
  await windowAcquired(page, 'hepatorenal');
  const pose = await page.evaluate(() => window.__vexusTest!.sim().pose);
  const warning = page.locator('#contact-warning');

  async function pressure(mm: number, message: string) {
    const slider = page.getByRole('slider', { name: 'Presión', exact: true });
    await slider.evaluate((el: HTMLInputElement, mm) => {
      el.value = String(-mm);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, mm);
    await withinSimSeconds(page, 0.75, 'ecografía y aviso de la misma adquisición', () =>
      page.evaluate(
        ({ mm, message }) => {
          const r = window.__vexusTest!.sim().renderer;
          const lift = r.displayedAnatomy?.pose.lift;
          const text = document.querySelector('#contact-warning')?.textContent ?? '';
          return (lift === mm && text === message) || `separación ${lift} mm, aviso «${text}»`;
        },
        { mm, message },
      ),
    );
  }

  await pressure(0, '');
  await pressure(2, 'Poco apoyo a la derecha');
  await expect(warning).toHaveRole('status');
  const host = (await page.locator('#sector-wrap').boundingBox())!;
  const right = (await warning.boundingBox())!;
  expect(right.x).toBeGreaterThan(host.x + host.width / 2);
  expect(right.x + right.width).toBeLessThanOrEqual(host.x + host.width);

  await page.locator('#freeze').click();
  await expect(warning).toBeEmpty();
  await page.locator('#freeze').click();
  await pressure(2, 'Poco apoyo a la derecha');
  await pressure(5, 'Poco apoyo de la sonda');
  await pressure(1, '');

  // Mismo eje del haz con el marcador invertido, de modo que el lado cambia en pantalla.
  await page.evaluate((p) => {
    window.__vexusTest!.sim().requestPose({ ...p, lift: 2, yaw: p.yaw + Math.PI, rock: -p.rock, tilt: -p.tilt });
  }, pose);
  await withinSimSeconds(page, 0.75, 'apoyo insuficiente a la izquierda', async () => {
    const message = await warning.textContent();
    return message === 'Poco apoyo a la izquierda' || message || 'pendiente';
  });
  const left = (await warning.boundingBox())!;
  expect(left.x).toBeGreaterThanOrEqual(host.x);
  expect(left.x + left.width).toBeLessThan(host.x + host.width / 2);
  await pressure(0, '');
  expect(errors).toEqual([]);
});
