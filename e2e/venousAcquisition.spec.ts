import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, checkAfterEach, withinFrames } from './support';

checkAfterEach();
for (const caseId of ['normal-adult', 'severe-congestion'])
  test(
    'ventana renal pareada: cambia puerta, conserva paciente y no oculta calidad' +
      (caseId === 'severe-congestion' ? ' (congestión grave)' : ''),
    async ({ page }, info) => {
      budget(120_000);
      const errors = await bootWithoutErrors(page, '?e2e=1&docente=1');
      await page.selectOption('#case-select', caseId);
      await page
        .locator('button', { hasText: /Apnea\s*esp/ })
        .first()
        .click();
      await page.locator('#debug-toggle').check({ force: true });
      await page.getByRole('tab', { name: 'Docente' }).click({ force: true });
      await page.evaluate(() => window.__vexusTest!.advance(30));
      await page.locator('#freeze').click({ force: true });
      const before = await page.evaluate(() => ({
        t: window.__vexusTest!.sim().physiology.clock.t,
        frozen: window.__vexusTest!.sim().frozen,
      }));
      await page.getByRole('button', { name: 'Abrir comparación venosa' }).click({ force: true });
      const dialog = page.getByRole('dialog', { name: 'Comparación venosa' });
      const selector = dialog.getByRole('combobox', { name: 'Ventana renal PW' });
      const renal = dialog.locator('.venous-row').nth(2);
      const canvas = renal.locator('canvas');
      const ready = () =>
        withinFrames(
          page,
          140,
          'ventana renal adquirida',
          async () =>
            (await canvas.evaluate((el) => Number((el as HTMLCanvasElement).dataset.lastTime))) > before.t - 0.15 || 'IQ incompleta',
        );
      await expect(selector).toHaveValue('venous');
      await ready();
      await renal.screenshot({ path: info.outputPath('venous-renal-selected.png') });
      await expect(renal.locator('figcaption strong')).toHaveText('Vena interlobar derecha');
      await expect(canvas).toHaveAttribute('aria-label', /^Vena interlobar derecha:/);
      await expect(renal).toContainText('centrada en vena');
      const original = await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL());
      await selector.selectOption('paired');
      await ready();
      await expect(renal.locator('figcaption strong')).toHaveText('Arteria interlobar derecha · contraste');
      await expect(canvas).toHaveAttribute('aria-label', /^Arteria interlobar derecha · contraste:/);
      await expect(renal).toContainText('No interpretar como trazado venoso');
      await expect(renal.locator('.venous-limits')).toContainText(/arterial|arteria/i);
      expect(await canvas.evaluate((el) => (el as HTMLCanvasElement).toDataURL())).not.toBe(original);
      await expect(canvas).toHaveAttribute('data-marks', '');
      await page.setViewportSize({ width: 1280, height: 1380 });
      await renal.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('venous-paired-renal-window.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await renal.scrollIntoViewIfNeeded();
      // Compact persistent context/actions must not cover the Doppler or its keyboard-focused controls.
      const header = dialog.locator('.venous-header');
      const headerBounds = await header.boundingBox();
      expect(headerBounds!.height).toBeLessThan(170);
      await selector.focus();
      await selector.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const selectorBounds = await selector.boundingBox();
      const stuckBounds = await header.boundingBox();
      expect(selectorBounds!.y).toBeGreaterThanOrEqual(stuckBounds!.y + stuckBounds!.height);
      await expect(header.getByRole('button', { name: 'Cerrar', exact: true })).toBeInViewport();
      await expect(header.getByRole('button', { name: 'Pausar vista', exact: true })).toBeInViewport();
      await page.screenshot({ path: info.outputPath('venous-paired-renal-mobile.png') });
      await selector.selectOption('venous');
      await ready();
      await expect(renal.locator('figcaption strong')).toHaveText('Vena interlobar derecha');
      await expect(renal).toContainText('centrada en vena');
      await expect(renal.locator('.venous-limits')).not.toContainText('domina la arteria');
      expect(
        await page.evaluate(() => ({ t: window.__vexusTest!.sim().physiology.clock.t, frozen: window.__vexusTest!.sim().frozen })),
      ).toEqual(before);
      await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
      expect(errors).toEqual([]);
    },
  );

test('ventana ausente: aviso de adquisición, bucle estable y recuperación sin cambiar el paciente', async ({ page }, info) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&docente=1');
  await page.locator('#freeze').click({ force: true });
  await page.locator('#debug-toggle').check({ force: true });
  await page.getByRole('tab', { name: 'Docente' }).click({ force: true });
  await page.evaluate(() => {
    const sim = window.__vexusTest!.sim();
    while (sim.physiology.clock.t < 8.6) sim.physiology.step();
  });
  const open = page.getByRole('button', { name: 'Abrir comparación venosa' });
  await open.click({ force: true });
  const dialog = page.getByRole('dialog', { name: 'Comparación venosa' });
  const renalWindow = dialog.getByRole('combobox', { name: 'Ventana renal PW' });
  const renal = dialog.locator('.venous-spectrum').nth(2);
  await expect(dialog.locator('.venous-status')).not.toContainText('Ventana PW no disponible');
  // Al respirar, la vena interlobar deja la puerta virtual a ratos, de hasta 0,2 s. Con la imagen congelada se avanza la fisiología
  // hasta el primer instante en que el visor la pierde.
  const lost = await renalWindow.evaluate((select) => {
    const sim = window.__vexusTest!.sim();
    const status = document.querySelector('.venous-viewer .venous-status')!;
    sim.patient.respiratoryPattern = 'quiet';
    const end = sim.physiology.clock.t + 60 / sim.patient.respiratoryRateMin;
    while (sim.physiology.clock.t < end) {
      for (let i = 0; i < 12; i++) sim.physiology.step();
      select.dispatchEvent(new Event('change'));
      if (status.textContent.includes('no disponible'))
        return { t: sim.physiology.clock.t, volume: sim.physiology.samples.at(-1)!.resp.volume };
    }
    return null;
  });
  expect(lost, 'la ventana renal se pierde en algún momento del ciclo').not.toBeNull();
  await info.attach('ventana-perdida.json', { body: JSON.stringify(lost), contentType: 'application/json' });
  await expect(dialog.locator('.venous-status')).toContainText('Ventana PW no disponible (renal)');
  await expect(dialog.locator('.venous-sampling').nth(2)).toHaveText('Sin datos de muestreo');
  await expect(dialog.locator('.venous-row figcaption span').nth(2)).toHaveText('Sin adquisición');
  await expect(renal).toHaveAttribute('data-columns', '0');
  await withinFrames(page, 140, 'suprahepática y porta conservan adquisiciones independientes', async () => {
    const times = await dialog
      .locator('.venous-spectrum')
      .evaluateAll((els) => els.slice(0, 2).map((e) => Number((e as HTMLElement).dataset.lastTime)));
    return times.every((t) => t >= lost!.t - 0.15) || 'reconstruyendo las ventanas disponibles';
  });
  for (const index of [0, 1]) await expect(dialog.locator('.venous-sampling').nth(index)).toContainText('FFT 128');
  const available = () =>
    dialog.locator('.venous-spectrum').evaluateAll((els) =>
      els.slice(0, 2).map((el) => {
        const canvas = el as HTMLCanvasElement;
        let hash = 2166136261;
        for (const char of canvas.toDataURL()) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
        return {
          hash,
          columns: canvas.dataset.columns,
          time: canvas.dataset.lastTime,
          gate: canvas.dataset.gateCenter,
          prf: canvas.dataset.prfHz,
        };
      }),
    );
  const frames = await page.evaluate(() => window.__vexusTest!.framesRendered());
  await withinFrames(
    page,
    20,
    'el fallo de ventana no degrada el bucle',
    async () => (await page.evaluate(() => window.__vexusTest!.framesRendered())) > frames || 'sin cuadros nuevos',
  );
  // Tras ese cuadro ya está procesada la última muestra del historial.
  const availableBefore = await available();
  await dialog.getByRole('button', { name: 'Pausar vista', exact: true }).click();
  const cursor = dialog.getByRole('slider', { name: 'Cursor sincronizado' });
  await cursor.focus();
  await page.keyboard.press('ArrowLeft');
  expect(
    await dialog
      .locator('.venous-row figcaption span')
      .allTextContents()
      .then((v) => v.slice(0, 3)),
  ).toEqual(['PW simulado', 'PW simulado', 'Sin adquisición']);
  await dialog.getByRole('button', { name: 'Reanudar vista', exact: true }).click();
  await dialog.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.screenshot({ path: info.outputPath('venous-window-unavailable.png') });
  const samePatient = await page.evaluate(() => ({
    t: window.__vexusTest!.sim().physiology.clock.t,
    patient: JSON.stringify(window.__vexusTest!.sim().patient),
  }));
  await renalWindow.selectOption('paired');
  await withinFrames(
    page,
    140,
    'otra puerta física recupera la señal sin cambiar el paciente',
    async () =>
      (await renal.evaluate((el) => Number((el as HTMLCanvasElement).dataset.lastTime))) >= samePatient.t - 0.15 ||
      'historial IQ incompleto',
  );
  await expect(dialog.locator('.venous-status')).not.toContainText('Ventana PW no disponible');
  expect(
    await page.evaluate(() => ({
      t: window.__vexusTest!.sim().physiology.clock.t,
      patient: JSON.stringify(window.__vexusTest!.sim().patient),
    })),
  ).toEqual(samePatient);
  await dialog.evaluate((el) => {
    el.scrollTop = 0;
  });
  expect(await available()).toEqual(availableBefore);
  await page.screenshot({ path: info.outputPath('venous-renal-recovered.png') });
  await renalWindow.selectOption('venous');
  await expect(dialog.locator('.venous-status')).toContainText('Ventana PW no disponible (renal)');
  await expect(dialog.locator('.venous-sampling').nth(2)).toHaveText('Sin datos de muestreo');
  expect(await available()).toEqual(availableBefore);
  const mode = dialog.getByRole('combobox', { name: 'Tipo de visualización venosa' });
  await mode.selectOption('reference');
  await expect(dialog.locator('.venous-status')).not.toContainText('Ventana PW no disponible');
  await expect(dialog.locator('.venous-wave').nth(2)).toHaveAttribute('d', /L/);
  await page.evaluate(() => {
    const sim = window.__vexusTest!.sim();
    sim.patient.respiratoryPattern = 'apnea-expiratory';
    while (sim.physiology.clock.t < 16 - 1e-9) sim.physiology.step();
  });
  const before = await page.evaluate(() => ({ t: window.__vexusTest!.sim().physiology.clock.t, frozen: window.__vexusTest!.sim().frozen }));
  await mode.selectOption('pw');
  await withinFrames(
    page,
    140,
    'recuperación real de IQ después de corregir la respiración',
    async () => (await renal.evaluate((el) => Number((el as HTMLCanvasElement).dataset.columns))) > 30 || 'sin IQ',
  );
  // La inclinación suprahepática mueve solo su puerta.
  const gates = () =>
    dialog.locator('.venous-spectrum').evaluateAll((els) => els.map((el) => (el as HTMLCanvasElement).dataset.gateCenter));
  const habitual = await gates();
  await dialog.getByRole('combobox', { name: 'Ventana suprahepática PW' }).selectOption('tilted');
  const tilted = await gates();
  expect(tilted[0]).toMatch(/^\[/);
  expect(tilted[0]).not.toBe(habitual[0]);
  expect(tilted.slice(1)).toEqual(habitual.slice(1));
  await expect(dialog.locator('.venous-status')).not.toContainText('Ventana PW no disponible');
  expect(
    await page.evaluate(() => ({ t: window.__vexusTest!.sim().physiology.clock.t, frozen: window.__vexusTest!.sim().frozen })),
  ).toEqual(before);
  await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(open).toBeFocused();
  expect(errors).toEqual([]);
});
