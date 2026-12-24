import { expect, test, type Page } from '@playwright/test';
import { budget } from './support';

/** Abre la aplicación como el alumno, sin ganchos, con la descarga del análisis retenida hasta `release`. */
async function heldAnalysis(page: Page) {
  const held = { requests: 0, release: () => {} };
  const ready = new Promise<void>((resolve) => (held.release = resolve));
  await page.route('**/pwMeasurements-*.js', async (route) => {
    held.requests++;
    await ready;
    await route.continue();
  });
  await page.goto('/');
  await expect(page.locator('#status')).toContainText(/\d+ fps/, { timeout: 300_000 });
  return held;
}

test('PW diferido: no se descarga al arrancar y la toma preparada es síncrona', async ({ page }) => {
  budget(90_000);
  const held = await heldAnalysis(page);
  expect(held.requests).toBe(0);
  await page.locator('[data-step="hepatic"]').click();
  expect(held.requests).toBe(0);
  await page.locator('#mode-pw').click();
  await expect.poll(() => held.requests).toBe(1);
  // La lectura y el resultado ocurren en el mismo turno del clic, sin await ni ventana para medir otro paciente u otro equipo; la
  // cadena con flujo válido la cubre smoke.spec. El botón espera un latido completo de señal nueva (decisión 292). El plazo es el
  // de la prueba: armar el PW compila sus programas y en SwiftShader el reloj puede pasar > 15 s sin moverse (decisión 304).
  const measure = () =>
    page.evaluate(() => {
      const el = (id: string) => document.getElementById(id) as HTMLButtonElement;
      if (el('measure').disabled || el('measure').ariaDisabled === 'true') return { said: '', frozen: false };
      el('measure').click();
      // Una toma válida congela y queda guardada; si no, la línea del vivo dice por qué (decisión 540).
      const frozen = el('freeze').ariaPressed === 'true';
      const said = el(frozen ? 'pw-review-status' : 'pw-placement').textContent;
      if (frozen) el('pw-repeat').click();
      return { said, frozen };
    });
  let taken = { said: '', frozen: false };
  const next = async () => (taken = await measure()).said;
  await expect.poll(next, { timeout: 0 }).toBe('Preparando medición…');
  held.release();
  await expect.poll(next, { timeout: 0 }).toMatch(/^(no medible|La vena salió)| latidos utilizables$/);
  expect(taken.frozen).toBe(/latidos utilizables$/.test(taken.said ?? ''));
  // Medir y repetir reutiliza la petición.
  expect(held.requests).toBe(1);
});

test('PW diferido: completar la descarga no toca el calibrador armado entretanto', async ({ page }) => {
  budget(90_000);
  const held = await heldAnalysis(page);
  await page.locator('#mode-pw').click();
  await expect.poll(() => held.requests).toBe(1);
  await page.locator('[data-step="ivc"]').click();
  await page.locator('#measure').click();
  const cancel = page.getByRole('button', { name: 'Cancelar (Esc)' });
  await cancel.evaluate((b) => b.setAttribute('data-same-control', 'yes'));
  await cancel.focus();
  const response = page.waitForResponse((r) => /\/pwMeasurements-[^/]+\.js$/.test(r.url()));
  held.release();
  // Esperar el mismo módulo cacheado, sin acceder a verdad ni invocar medición, garantiza que la descarga completó también cuando
  // la herramienta actual ya no es PW.
  await page.evaluate(
    async (url) => {
      await import(url);
      await Promise.resolve();
      await Promise.resolve();
    },
    (await response).url(),
  );
  await expect(cancel).toHaveAttribute('data-same-control', 'yes');
  await expect(cancel).toBeFocused();
  await expect(page.locator('.measure-hint')).toContainText('Marca las dos paredes de la cava');
});
