import { expect, test, type Page } from '@playwright/test';
import { S0028_POINTS } from '../src/app/startPoints';
import { bootWithoutErrors, budget, checkAfterEach, windowAcquired, withinFrames, withinSimSeconds, pickWindow } from './support';

checkAfterEach();

test('el examen son cuatro pasos con once ventanas, y Enter abre la porta subcostal en 2D', async ({ page }, info) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028&apnea', { desk: false });
  const exam = page.getByRole('heading', { name: 'Examen', exact: true });
  await expect(exam).toBeVisible();
  await expect(exam).toHaveCSS('clip-path', 'inset(50%)');
  await expect(page).toHaveTitle('VExUS LAB');
  await expect(page.locator('.brand')).toHaveText('VExUS LAB');
  expect(await page.locator('.brand img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // Lo que el alumno encuentra: el paso de la cava abierto, los ajustes y el plano cerrados (decisión 534).
  await expect(page.locator('#settings')).toBeHidden();
  await expect(page.locator('#cut-block')).toBeHidden();
  await expect(page.locator('.step-head').first()).toHaveAttribute('aria-expanded', 'true');
  const grade = page.locator('#exam-grade');
  await expect(grade).toBeInViewport();
  await expect(grade).toBeDisabled();
  await expect(grade.locator('.step-name')).toHaveText('Grado');
  await expect(grade.locator('.step-value')).toHaveText('Pendiente');
  await expect(grade).toHaveAccessibleName(/Grado Pendiente/);
  await expect(grade.locator('.step-value')).toHaveCSS('clip-path', 'inset(50%)');
  // «Medir VCI» con el ratón no se queda el foco. Espacio congela y los dos puntos dan el diámetro en el paso.
  const freeze = page.locator('#freeze');
  const measure = page.locator('#measure');
  await expect(measure).toHaveAccessibleName('Medir VCI');
  await measure.click();
  await expect(page.locator('.measure-hint')).toContainText('las dos paredes de la cava');
  await page.keyboard.press('Space');
  await expect(freeze).toHaveAttribute('aria-pressed', 'true');
  const image = (await page.locator('#gl').boundingBox())!;
  // Paredes a 95 y 113 mm en apnea en la línea central del sector. No se consulta la identidad ni el calibre del vaso.
  const ys = await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    return [95, 113].map((r) => s.renderer.beamToPixel(0, r, s.transducer).y / s.renderer.canvas.height);
  });
  for (const y of ys) await page.mouse.click(image.x + image.width / 2, image.y + image.height * y);
  const cava = page.locator('[data-step="ivc"] .step-value');
  await expect(cava).toHaveText(/^\d+,\d mm$/);
  await expect(grade).toBeEnabled();
  await expect(grade.locator('.step-value')).toHaveCSS('clip-path', 'none');
  await expect(grade.locator('.step-value')).toHaveText(/^VExUS \d/);
  // El lector de pantalla lo oye con los ajustes cerrados: el anunciador está en el examen.
  await expect(page.locator('.exam [aria-live="polite"]')).toHaveText(
    `Cava ${await cava.innerText()}. Medida guardada. ¿Un punto en cada pared? VExUS 0, cava < 2 cm`,
  );
  await expect(measure).toHaveAccessibleName('Repetir VCI');
  // El acceso desde Grado recupera la revisión aunque se haya plegado y cerrado Ajustes.
  await grade.click();
  const heading = page.getByRole('button', { name: 'Medidas', exact: true });
  await heading.click();
  await expect(page.locator('.result')).toBeHidden();
  await page.locator('#settings-toggle').click();
  await grade.press('Enter');
  await expect(heading).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.result')).toBeFocused();
  await expect(page.locator('.result')).toContainText('¿Un punto en cada pared?');
  await page.locator('#settings-toggle').click();
  // En M, fuera de la cava, el botón ofrece abrir el PW y no guarda otra cava.
  const before = await cava.innerText();
  await page.locator('[data-step="portal"]').click();
  await page.locator('#mode-m').click();
  await expect(measure).toBeEnabled();
  await expect(measure).toHaveAccessibleName('Activar PW');
  await measure.click();
  await expect(page.locator('#mode-pw')).toHaveAttribute('aria-pressed', 'true');
  await expect(measure).toHaveAccessibleName('Medir');
  await expect(page.locator('.measure-hint')).toBeHidden();
  await expect(cava).toHaveText(before);
  const menu = page.locator('#start-points');
  const expected = [
    ['Subcostal', ['Eje largo', 'Eje corto', 'Corazón', 'Aorta']],
    ['Suprahepática', ['Intercostal', 'Subcostal']],
    ['Porta', ['Intrahepática', 'Subcostal']],
    ['Riñón', ['Focalizada', 'Hepatorrenal', 'Esplenorrenal']],
  ] as const;
  const steps = menu.locator('.step-head');
  await expect(steps).toHaveCount(4);
  await expect(menu.locator('.win-card')).toHaveCount(11);
  for (const [k, [name, labels]] of expected.entries()) {
    const step = steps.nth(k);
    await expect(step.locator('.step-name')).toHaveText(name);
    expect((await step.boundingBox())!.height).toBeGreaterThanOrEqual(32);
    await step.click();
    await expect(measure).toHaveAccessibleName(k === 0 ? 'Repetir VCI' : 'Activar PW');
    // Solo el paso activo enseña sus ventanas.
    await expect(menu.locator('.step-head[aria-expanded="true"]')).toHaveCount(1);
    await expect(menu.locator('.win-card:visible')).toHaveText(k === 0 ? ['Largo', 'Corto', 'Corazón', 'Aorta'] : [...labels]);
    for (const label of labels) {
      const box = await menu.getByRole('button', { name: `${label} · ${name}`, exact: true }).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(32);
    }
  }
  // En «Corazón» no hay cava que medir. Al repetir vuelve al eje largo y no guarda una cámara como cava.
  await steps.first().click();
  await menu.getByRole('button', { name: 'Corazón · Subcostal', exact: true }).click();
  await windowAcquired(page, 'heart4c');
  await page.locator('#measure').click();
  await windowAcquired(page, 'subxiphoid');
  await expect(page.locator('.measure-hint')).toContainText('las dos paredes de la cava');
  await expect(cava).toHaveText(before);
  // La simplificación no exige desplazarse para encontrar un paso en escritorio.
  expect(await menu.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
  await steps.nth(2).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('button', { name: 'Intrahepática · Porta', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  const subcostal = menu.getByRole('button', { name: 'Subcostal · Porta', exact: true });
  await expect(subcostal).toBeFocused();
  await page.locator('#settings-toggle').click();
  await page.locator('#cut-toggle').click();
  await page.locator('#mode-color').click();
  await page.locator('#mode-pw').click();
  await page.locator('#freeze').click();
  await subcostal.focus();
  await page.keyboard.press('Enter');
  await windowAcquired(page, 'portalSubcostal');
  await expect(subcostal).toHaveAttribute('aria-current', 'true');
  // La tarjeta de la ventana actual lleva el color de su anillo en el torso.
  const ring = S0028_POINTS.find(({ id }) => id === 'portalSubcostal')!.color;
  expect(await subcostal.evaluate((card) => getComputedStyle(card).getPropertyValue('--win'))).toBe(ring);
  await expect(subcostal).toHaveCSS('border-color', `rgb(${[1, 3, 5].map((i) => parseInt(ring.slice(i, i + 2), 16)).join(', ')})`);
  await expect(page.locator('#mode-b')).toHaveAttribute('aria-pressed', 'true');
  for (const mode of ['m', 'color', 'pw']) await expect(page.locator(`#mode-${mode}`)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#cine-bar')).toBeHidden();
  await expect(page.getByLabel('Profundidad', { exact: true })).toHaveValue('190');
  await expect(page.getByLabel('Foco', { exact: true })).toHaveValue('100');
  await page.locator('#freeze').click();
  await withinFrames(page, 90, 'corte de la adquisición portal subcostal congelada', async () =>
    page.evaluate(
      () =>
        Number(document.querySelector<HTMLElement>('#cutmap')!.dataset.acquiredFrame) ===
          window.__vexusTest!.sim().renderer.displayedFrame!.n || 'pendiente',
    ),
  );
  const result = await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    return {
      pose: s.pose,
      shown: s.renderer.displayedAnatomy!.pose,
      color: s.renderer.displayedFrame!.color.enabled,
      acquiredFrame: s.renderer.displayedFrame!.n,
      cutFrame: Number(document.querySelector<HTMLElement>('#cutmap')!.dataset.acquiredFrame),
      errors: window.__vexusTest!.loggedErrors(),
    };
  });
  expect(result.shown).toEqual(result.pose);
  expect(result.color).toBe(false);
  expect(result.cutFrame).toBe(result.acquiredFrame);
  expect(result.errors).toEqual([]);
  expect(errors).toEqual([]);
  await page.screenshot({ path: info.outputPath('selector-portal-subcostal.png') });
  await info.attach('selector.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
});

test.describe('Ventanas en pantalla táctil', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const shownPose = (page: Page) => page.evaluate(() => window.__vexusTest!.sim().renderer.displayedAnatomy!.pose);

  /** Abre la intercostal, mueve la sonda con los mandos y marca ese plano. */
  async function markOwnPlane(page: Page) {
    const mark = page.getByRole('button', { name: 'Marcar mi plano', exact: true });
    const restore = page.getByRole('button', { name: 'Volver a mi plano', exact: true });
    const home = page.getByRole('button', { name: 'Volver al inicio de esta ventana', exact: true });
    await expect(page.locator('#window-bookmarks button')).toHaveText(['Marcar', 'Volver', 'Inicio']);
    await expect(page.locator('#biotype')).toBeHidden();
    for (const control of [mark, restore, home]) await expect(page.locator('#settings').locator(control)).toBeVisible();
    await pickWindow(page, 'intercostal', 'tap');
    await windowAcquired(page, 'intercostal');
    const preset = await shownPose(page);
    await expect(restore).toBeDisabled();
    const rock = page.getByRole('slider', { name: 'Basculación', exact: true });
    for (let step = 0; step < 8; step++) await rock.press('ArrowLeft');
    await page.getByRole('slider', { name: 'Presión', exact: true }).press('ArrowRight');
    await withinSimSeconds(page, 1, 'la imagen muestra el ángulo y la presión modificados', async () => {
      const acquired = await shownPose(page);
      return (acquired.rock < preset.rock && acquired.lift < preset.lift) || JSON.stringify(acquired);
    });
    const marked = await shownPose(page);
    await mark.tap();
    await expect(restore).toBeEnabled();
    return { restore, home, preset, marked };
  }

  // Dos pruebas y no una: juntas llegaban al plazo en un corredor lento de la CI (5,0 min de 5).
  test('un plano marcado recupera la pose visible al volver a su ventana', async ({ page }) => {
    budget(120_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028');
    const { restore, preset, marked } = await markOwnPlane(page);
    await pickWindow(page, 'portalSubcostal', 'tap');
    await windowAcquired(page, 'portalSubcostal');
    await expect(restore).toBeDisabled();
    await pickWindow(page, 'intercostal', 'tap');
    await windowAcquired(page, 'intercostal');
    expect(await shownPose(page)).toEqual(preset);
    await restore.tap();
    await withinSimSeconds(page, 3, 'la adquisición recupera los seis parámetros marcados', async () => {
      const recovered = JSON.stringify(await shownPose(page));
      return recovered === JSON.stringify(marked) || recovered;
    });
    expect(errors).toEqual([]);
  });

  test('un plano marcado sobrevive al giro de pantalla y al inicio de la ventana, y queda asociado a su caso', async ({ page }) => {
    budget(120_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028');
    const cases = page.locator('#case-select');
    const initialCase = await cases.inputValue();
    const { restore, home, preset } = await markOwnPlane(page);
    await restore.focus();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(restore).toBeVisible();
    await expect(restore).toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(restore).toBeVisible();
    await expect(restore).toBeFocused();
    await home.tap();
    await windowAcquired(page, 'intercostal');
    expect(await shownPose(page)).toEqual(preset);
    await expect(restore).toBeEnabled();

    await cases.selectOption('severe-congestion');
    await expect(restore).toBeDisabled();
    await cases.selectOption(initialCase);
    await expect(restore).toBeEnabled();
    expect(errors).toEqual([]);
  });
});
