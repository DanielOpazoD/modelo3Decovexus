import { expect, test, type Page } from '@playwright/test';
import { bootWithoutErrors, budget, checkAfterEach, withinSimSeconds, windowAcquired } from './support';

checkAfterEach();

const live = (page: Page) =>
  page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    return { pose: s.pose, pw: { enabled: s.pw.enabled, theta: s.pw.theta, depthMm: s.pw.depthMm } };
  });

/**
 * El protocolo con el teclado (objetivo 6), sin ratón ni ganchos de posición: en vivo, las flechas sobre la imagen enfocada
 * llevan la puerta PW. «Medir VCI» pasa el foco a la imagen, flechas e Intro miden y el foco vuelve al botón.
 * En los demás pasos el botón conserva el foco cuando cambia de «Activar PW» a «Medir».
 */
test('la puerta PW y el calibrador de la VCI se colocan con el teclado sobre la imagen enfocada', async ({ page }) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028');
  const image = page.locator('#overlay');

  // ↓ baja la puerta 1 mm; la imagen se queda la flecha y la sonda no se inclina
  await page.keyboard.press('p');
  await expect.poll(async () => (await live(page)).pw.enabled).toBe(true);
  await image.focus();
  const before = await live(page);
  await page.keyboard.press('ArrowDown');
  const after = await live(page);
  expect(after.pw.depthMm).toBeCloseTo(before.pw.depthMm + 1, 6);
  expect(after.pw.theta).toBe(before.pw.theta);
  expect(after.pose).toEqual(before.pose);
  await page.keyboard.press('2');

  const row = page.locator('#measure');
  await expect(row).toHaveRole('button');
  await expect(row).toHaveAccessibleName('Medir VCI');
  const output = page.locator('[data-step="ivc"] .step-value');
  const freeze = page.locator('#freeze');
  // Intro mantenida: la primera pulsación arma y pasa el foco a la imagen; su repetición no fija puntos. El primer punto
  // congela (decisión 429) y solo el segundo mide (435): sin punto fijado, la imagen sigue en vivo y sin medida.
  await row.focus();
  await page.keyboard.down('Enter');
  await expect(image).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.locator('.measure-hint')).toBeVisible();
  await expect(freeze).toHaveAttribute('aria-pressed', 'false');
  await expect(output).toHaveText('');
  // En el eje a 98–108 mm, con el punto medio en la luz. Desde el centro (90 mm) se quedaba en tejido al respirar.
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowDown');
  // A sobre la imagen (congela, 429), diez pasos de 1 mm y B en el mismo cuadro: mide y devuelve el foco al botón
  await page.keyboard.press('Enter');
  await expect(freeze).toHaveAttribute('aria-pressed', 'true');
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(output).toHaveText('10,0 mm');
  await expect(page.locator('#exam-value')).toHaveText(/^VExUS 0 · cava < 2 cm$/);
  await expect(row).toBeFocused();
  // Esc tras el primer punto cancela sin medir, conserva la medida anterior (decisión 435) y también devuelve el foco
  await page.keyboard.press('Enter');
  await expect(image).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await expect(page.locator('.measure-hint')).toBeHidden();
  await expect(output).toHaveText('10,0 mm');

  // Intro dos veces sobre el mismo punto produce un aviso accesible y mantiene la distancia anterior.
  await expect(row).toHaveAccessibleName('Repetir VCI');
  for (const key of ['Enter', 'Enter', 'Enter']) await page.keyboard.press(key);
  await expect(page.locator('#sector-wrap .banner[role="alert"]')).toHaveText('Los puntos coinciden. Repite la medida de la VCI.');
  await expect(output).toHaveText('10,0 mm');
  await expect(row).toBeFocused();

  // Otro paciente con la imagen anterior congelada: el calibre se rechaza y lo dice sobre la imagen
  await page.selectOption('#case-select', 'severe-congestion');
  await expect(freeze).toHaveAttribute('aria-pressed', 'true');
  await row.focus();
  for (const key of ['Enter', 'Enter', 'ArrowDown', 'ArrowDown', 'Enter']) await page.keyboard.press(key);
  await expect(page.locator('#sector-wrap .banner')).toHaveText(
    'Imagen de la serie anterior: reanuda y adquiere una imagen nueva antes de medir.',
  );
  await expect(output).toHaveText('');
  await expect(page.locator('#exam-value')).toHaveText('Pendiente');
  await expect(page.locator('#exam-grade')).toBeDisabled();

  // El botón conserva el foco hasta que hay latidos y el segundo Espacio mide.
  await page.locator('[data-step="hepatic"]').press('Enter');
  await windowAcquired(page, 'intercostal');
  await expect(row).toHaveAccessibleName('Activar PW');
  await row.focus();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await live(page)).pw.enabled).toBe(true);
  await expect(row).toBeDisabled();
  await expect(row).toBeFocused();
  await expect(row).toHaveAccessibleName('Medir');
  await page.keyboard.press('Space');
  await expect(freeze).toHaveAttribute('aria-pressed', 'false');
  // «Activar PW» pidió la apnea (decisión 544). La puerta va sobre la vena para que la toma valga (decisión 540).
  await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'true');
  await withinSimSeconds(page, 3, 'anatomía adquirida en apnea', () =>
    page.evaluate(() => {
      const resp = window.__vexusTest!.sim().renderer.displayedAnatomy?.sample.resp;
      return (resp && !resp.cycling && resp.volume === 0) || `volumen ${resp?.volume}`;
    }),
  );
  expect(await page.evaluate(() => window.__vexusTest!.placeGate(['hvMiddle', 'hvRight']))).toBe(true);
  await withinSimSeconds(page, 10, 'cuatro latidos con la puerta quieta', async () => {
    const said = await page.locator('#pw-placement').innerText();
    return said === 'Pulsa «Medir» · 4 de 4 latidos utilizables' || said;
  });
  await expect(row).toBeFocused();
  await page.keyboard.press('Space');
  await expect(freeze).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pw-review-status')).not.toHaveText('');
  // «Repetir toma» lo devuelve a «Medir»
  await page.locator('#pw-repeat').press('Enter');
  await expect(freeze).toHaveAttribute('aria-pressed', 'false');
  await expect(row).toBeFocused();
  expect(errors).toEqual([]);
});
