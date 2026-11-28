import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, withinSimSeconds } from './support';

test('compara dos cuadros propios del cine con el corte y el tiempo de cada adquisición', async ({ page }) => {
  budget(90_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028&alumno');
  await withinSimSeconds(page, 1.5, 'cine previo al abanico', () =>
    page.evaluate(() => window.__vexusTest!.sim().renderer.cineCount >= 2 || 'faltan cuadros del primer plano'),
  );
  await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    s.setPose({ ...s.pose, rock: s.pose.rock + 0.08 });
  });
  await withinSimSeconds(page, 1.5, 'segundo plano adquirido por el bucle', () =>
    page.evaluate(() => {
      const s = window.__vexusTest!.sim();
      return s.renderer.displayedAnatomy?.pose.rock === s.pose.rock || 'sigue en pantalla el primer plano';
    }),
  );

  const freeze = page.locator('#freeze');
  const slider = page.getByRole('slider', { name: /Cuadro del cine/ });
  const mark = page.getByRole('button', { name: 'Marcar A' });
  const cut = page.locator('#cutmap');
  await freeze.click();
  await expect(mark).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Ver A' })).toBeDisabled();
  const frames = await page.evaluate(() => {
    const r = window.__vexusTest!.sim().renderer;
    const a = r.cineFrame(0),
      b = r.cineFrame(r.cineCount - 1);
    return { a: { n: a.n, t: a.t, pose: a.anatomy.pose }, b: { n: b.n, t: b.t, pose: b.anatomy.pose } };
  });
  expect(frames.a.t).toBeLessThan(frames.b.t);
  expect(frames.a.pose.rock).not.toBe(frames.b.pose.rock);

  await slider.press('Home');
  await mark.press('Space');
  await expect(freeze).toHaveAttribute('aria-pressed', 'true');
  await expect(slider).toHaveAttribute('aria-valuetext', /^A · /);
  await slider.press('End');
  await page.getByRole('button', { name: 'Ver A' }).press('Space');
  await expect(slider).toHaveAttribute('aria-valuetext', /^A · /);
  await expect(cut).toHaveAttribute('data-acquired-frame', String(frames.a.n));
  expect(await page.evaluate(() => window.__vexusTest!.sim().renderer.displayedFrame?.t)).toBe(frames.a.t);
  await page.getByRole('button', { name: 'Ver B' }).press('Enter');
  await expect(slider).toHaveAttribute('aria-valuetext', /^B · /);
  await expect(cut).toHaveAttribute('data-acquired-frame', String(frames.b.n));
  expect(await page.evaluate(() => window.__vexusTest!.sim().renderer.displayedFrame?.t)).toBe(frames.b.t);

  await page.locator('#case-select').selectOption('severe-congestion');
  await expect(slider).toBeHidden();
  await freeze.click();
  await withinSimSeconds(page, 1.5, 'cine del siguiente paciente', () =>
    page.evaluate(() => window.__vexusTest!.sim().renderer.cineCount >= 2 || 'faltan cuadros propios'),
  );
  await freeze.click();
  await expect(mark).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Ver A' })).toBeDisabled();
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => window.__vexusTest!.loggedErrors())).toEqual([]);
});
