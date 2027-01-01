import { expect, test, type Page } from '@playwright/test';
import { WINDOW_GROUPS } from '../src/app/windowGroups';
import { BOOT_MS, bootWithoutErrors, budget, checkAfterEach, withinFrames } from './support';

checkAfterEach();

/** Una caja recortada no se arregla ocultando el overflow del documento. */
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    // Un píxel admite el redondeo de rejillas fraccionarias, no un control recortado.
    if (document.documentElement.scrollWidth > width + 1) problems.push(`documento: ${document.documentElement.scrollWidth} > ${width}`);
    if (document.body.scrollWidth > width + 1) problems.push(`body: ${document.body.scrollWidth} > ${width}`);
    for (const element of document.querySelectorAll<HTMLElement>(
      'button, input, select, .console-tabs, .steps, .modebar, .img-hud > div > span, .cine-bar, .field, #build-info',
    )) {
      const box = element.getBoundingClientRect();
      if (!element.getClientRects().length || getComputedStyle(element).visibility === 'hidden') continue;
      const name = element.id || element.getAttribute('aria-label') || element.textContent?.trim().slice(0, 70) || element.tagName;
      if (box.width <= 0 || box.height <= 0 || box.left < -1 || box.right > width + 1)
        problems.push(`${name}: caja ${box.left}, ${box.right}, ${box.width} × ${box.height}; viewport ${width}`);
      if (element.scrollWidth > element.clientWidth + 1)
        problems.push(`${name}: contenido ${element.scrollWidth} > ${element.clientWidth}`);
      if (width <= 600 && element.id === 'case-select' && box.height < 44)
        problems.push(`${name}: área táctil de ${box.height} px, se requieren 44`);
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (!['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX)) continue;
        const bounds = parent.getBoundingClientRect();
        const left = bounds.left + parent.clientLeft;
        const right = left + parent.clientWidth;
        if (box.left < left - 1 || box.right > right + 1) problems.push(`${name}: recortado por ${parent.id || parent.className}`);
      }
    }
    for (const selector of ['#gl', '#overlay', '#ecg', '#nav3d canvas', '#cutmap']) {
      const canvas = document.querySelector<HTMLCanvasElement>(selector)!;
      const box = canvas.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0 || canvas.width <= 0 || canvas.height <= 0)
        problems.push(`${selector}: ${box.width} × ${box.height}; bitmap ${canvas.width} × ${canvas.height}`);
    }
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>('.traces canvas')) {
      if (!canvas.getClientRects().length) continue;
      const box = canvas.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0 || canvas.width <= 0 || canvas.height <= 0)
        problems.push(`${canvas.id}: ${box.width} × ${box.height}; bitmap ${canvas.width} × ${canvas.height}`);
    }
    return problems;
  });
}

/**
 * Espera en cuadros a que la disposición no tenga problemas y, si quedan, los dice. Con `expect.poll` el plazo eran 15 s de
 * reloj para una comprobación que necesita el hilo principal: tras cambiar de tamaño con la imagen congelada, SwiftShader lo
 * tuvo ocupado 15,16 s en un corredor lento y el sondeo caducó sin recibir la lista, que era [] (CI 44059006458). La rejilla
 * de escritorio cambia de columnas con una transición de 0,25 s, 15 cuadros a 60 fps: se dan 30.
 */
async function layoutSettles(page: Page, what: string): Promise<void> {
  await expect(page.locator('#nav-layers')).toBeEnabled({ timeout: BOOT_MS });
  await withinFrames(page, 30, what, async () => {
    const problems = await layoutProblems(page);
    return problems.length === 0 || JSON.stringify(problems);
  });
}

/** Contraste del texto realmente computado, incluidas las superficies translúcidas. */
async function textContrast(page: Page) {
  return page.evaluate(() => {
    const rgba = (value: string): number[] => {
      const values = value.match(/[\d.]+/g)!.map(Number);
      return [...values.slice(0, 3), values[3] ?? 1];
    };
    const over = (top: number[], bottom: number[]): number[] => top.slice(0, 3).map((v, i) => top[3] * v + (1 - top[3]) * bottom[i]);
    const luminance = (rgb: number[]) =>
      rgb
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const selectors = [
      '.brand',
      '#live-chip',
      '#case-select',
      '#case-name',
      '.tab.active',
      '#mode-b',
      '.knobs output',
      '#measure',
      '#cine-time',
      '#hud-tl span',
      '#hud-tr span',
    ];
    return selectors.map((selector) => {
      const element = document.querySelector<HTMLElement>(selector)!;
      const ancestors: HTMLElement[] = [];
      for (let node: HTMLElement | null = element; node; node = node.parentElement) ancestors.unshift(node);
      let background = [255, 255, 255];
      for (const node of ancestors) {
        // El lienzo es un hermano bajo los avisos: el peor eco posible es blanco,
        // aunque el fondo CSS del centro sea negro. No fingir contraste con ese negro.
        if (node.id === 'sector-wrap') background = [255, 255, 255];
        // El rótulo multilínea se superpone al select en la misma celda.
        const surface = node.id === 'case-name' ? document.querySelector('#case-select')! : node;
        background = over(rgba(getComputedStyle(surface).backgroundColor), background);
      }
      const color = over(rgba(getComputedStyle(element).color), background);
      const [hi, lo] = [luminance(color), luminance(background)].sort((a, b) => b - a);
      return { selector, contrast: (hi + 0.05) / (lo + 0.05), backgroundLuminance: luminance(background) };
    });
  });
}

const acquired = (page: Page) =>
  page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    const frame = s.renderer.displayedFrame;
    return { frozen: s.frozen, clock: s.physiology.clock.t, frame: frame && { t: frame.t, n: frame.n, pose: frame.anatomy.pose } };
  });

test('el espacio claro conserva mandos, lienzos y adquisición congelada de 320 a 1600 px', async ({ page }, info) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app');
  const evidence: unknown[] = [];
  try {
    const freeze = page.locator('#freeze');
    await expect(freeze).toHaveAccessibleName('Congelar');
    await expect(freeze.locator('.ice')).toBeVisible();
    await expect(freeze.locator('.play')).toBeHidden();
    await freeze.click();
    await expect(freeze).toHaveAccessibleName('Reanudar');
    await expect(freeze.locator('.play')).toBeVisible();
    await expect(freeze.locator('.ice')).toBeHidden();
    await expect(page.locator('#cine-bar')).toBeVisible();
    const frozen = await acquired(page);
    expect(frozen.frozen).toBe(true);
    expect(frozen.frame).toBeDefined();
    for (const viewport of [
      { width: 320, height: 844 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
      { width: 1600, height: 1000 },
    ]) {
      await test.step(`${viewport.width} × ${viewport.height}`, async () => {
        await page.setViewportSize(viewport);
        await layoutSettles(page, 'lienzos positivos y controles sin desborde ni recorte horizontal');
        expect(await acquired(page), 'redimensionar no cambia el reloj ni el cuadro adquirido').toEqual(frozen);
        const contrasts = await textContrast(page);
        for (const sample of contrasts) expect(sample.contrast, `${sample.selector}: WCAG AA texto normal`).toBeGreaterThanOrEqual(4.5);
        // Consola clara, con los rótulos de adquisición y del cine sobre negro.
        expect(contrasts.find((s) => s.selector === '.brand')!.backgroundLuminance).toBeGreaterThan(0.8);
        for (const selector of ['#hud-tl span', '#hud-tr span', '#cine-time'])
          expect(contrasts.find((s) => s.selector === selector)!.backgroundLuminance, selector).toBeLessThan(0.1);
        await expect(page.locator('#sector-wrap')).not.toContainText(/pacientes sintéticos|no utilizar para diagnóstico/i);
        await expect(page.locator('.win-card')).toHaveCount(WINDOW_GROUPS.reduce((n, group) => n + group.windows.length, 0));
        // Sin mediciones, el grado se ve y queda fuera del recorrido de Tab hasta que se pueda consultar.
        await expect(page.locator('#exam-grade')).toBeVisible();
        await expect(page.locator('#exam-grade')).toBeDisabled();
        const lastStep = page.locator('#start-points .step-head').last();
        await lastStep.focus();
        await expect(lastStep).toBeFocused();
        await expect(lastStep).toBeInViewport();
        const cases = page.locator('#case-select');
        await cases.focus();
        await expect(cases).toBeFocused();
        await expect(cases).toBeInViewport();
        // El DOM sigue el recorrido del alumno: caso → pasos (el activo, con sus ventanas) → imagen → cine → modos.
        // Tab real detecta saltos al carril del fondo que focus() directo no ve.
        await cases.press('Tab');
        for (const { id, windows } of WINDOW_GROUPS) {
          const head = page.locator(`[data-step="${id}"]`);
          await expect(head).toBeFocused();
          await head.press('Tab');
          if (id !== WINDOW_GROUPS[0].id) continue;
          for (const [name] of windows) {
            const card = page.locator(`[data-window="${name}"]`);
            await expect(card).toBeFocused();
            await card.press('Tab');
          }
        }
        const image = page.locator('#overlay');
        await expect(image).toBeFocused();
        await expect(image).toHaveCSS('outline-style', 'solid');
        expect(
          await image.evaluate((e) => {
            const style = getComputedStyle(e);
            return parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
          }),
          'el contorno queda dentro del sector incluso si se recorta al congelar',
        ).toBeLessThanOrEqual(0);
        await image.press('Tab');
        await expect(page.locator('#cine')).toBeFocused();
        await page.locator('#cine').press('Tab');
        const mode = page.locator('#mode-b');
        await expect(mode).toBeFocused();
        await expect(mode).toHaveAttribute('aria-pressed', 'true');
        await expect(mode).not.toHaveCSS('box-shadow', 'none');
        if (viewport.width === 1280) {
          const knobs = page.locator('#image-knobs');
          const depth = knobs.getByRole('slider', { name: 'Profundidad', exact: true });
          const gain = knobs.getByRole('slider', { name: 'Ganancia', exact: true });
          await expect(depth).toHaveAttribute('aria-valuetext', / cm$/);
          await expect(gain).toHaveAttribute('aria-valuetext', / dB$/);
          const position = await depth.boundingBox();
          await page.locator('#mode-pw').press('Tab');
          await expect(depth).toBeFocused();
          await expect(knobs.locator('label').first()).toHaveCSS('font-size', '12px');
          expect(await depth.boundingBox()).toEqual(position);
          await depth.press('Tab');
          await expect(gain).toBeFocused();
          await expect(knobs.locator('label').last()).toHaveCSS('font-size', '12px');
          for (const [previous, id, name] of [
            ['apnea', 'freeze', 'Reanudar'],
            ['measure', 'settings-toggle', 'Ajustes'],
          ]) {
            await page.locator('#' + previous).press('Tab');
            const control = page.locator('#' + id);
            await expect(control).toBeFocused();
            await expect(control).toHaveAccessibleName(name);
            expect(await control.evaluate((el) => getComputedStyle(el, '::after').content)).toContain(name);
          }
        }
        await expect(mode).not.toHaveCSS(
          'background-color',
          await page.locator('#measure').evaluate((e) => getComputedStyle(e).backgroundColor),
        );
        expect(await cases.locator('option').evaluateAll((options) => options.map((o) => (o as HTMLOptionElement).value))).toEqual(
          expect.arrayContaining(['normal-adult', 'severe-congestion']),
        );
        for (const label of ['Doppler', 'Resultado', 'Adquirir']) {
          const tab = page.getByRole('tab', { name: label, exact: true });
          await tab.click();
          await expect(tab).toHaveAttribute('aria-selected', 'true');
          await expect(page.getByRole('tabpanel', { name: label, exact: true })).toBeVisible();
          expect(await layoutProblems(page), `controles de ${label}`).toEqual([]);
        }
        evidence.push({ viewport, contrasts, acquisition: await acquired(page) });
        if (viewport.width === 390 || viewport.width === 1600) {
          await page.evaluate(() => {
            window.scrollTo(0, 0);
            document.querySelector('#start-points')!.scrollTop = 0;
            document.querySelector('.console-scroll')!.scrollTop = 0;
          });
          const path = info.outputPath(`workspace-${viewport.width}.png`);
          await page.screenshot({ path, fullPage: true });
          await info.attach(`espacio-${viewport.width}`, { path, contentType: 'image/png' });
        }
      });
    }
    // El tamaño más estrecho conserva también los controles que cambian la disposición.
    await page.setViewportSize({ width: 320, height: 844 });
    for (const mode of ['m', 'color', 'pw', 'b']) {
      const button = page.locator(`#mode-${mode}`);
      await button.focus();
      await button.press('Enter');
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await layoutSettles(page, `mandos accesibles en modo ${mode}`);
    }
    await page.locator('#cut-toggle').click();
    await expect(page.locator('#cut-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#cut-body')).toBeHidden();
    await page.locator('#cut-toggle').click();
    await expect(page.locator('#cut-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#cut-body')).toBeVisible();
    await page.locator('#torso-toggle').click();
    await expect(page.locator('#torso-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#nav-block')).toBeHidden();
    await expect(page.locator('#start-points')).toBeVisible();
    await expect(page.locator('#cut-body')).toBeVisible();
    await expect(page.locator('#gl')).toBeVisible();
    await page.locator('#torso-toggle').click();
    await expect(page.locator('#torso-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#nav-block')).toBeVisible();
    await layoutSettles(page, 'torso y corte restaurados sin desborde');
    expect(await acquired(page), 'los modos y la disposición no adquieren ni alteran la captura congelada').toEqual(frozen);

    // Columna estrecha: las tres ventanas del riñón se reparten en filas y ninguna queda bajo la imagen.
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.locator('[data-step="renal"]').click();
    const rail = (await page.locator('.exam').boundingBox())!;
    const cards = await page.locator('.win-card:visible').all();
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      const box = (await card.boundingBox())!;
      expect(box.x + box.width, (await card.textContent()) ?? '').toBeLessThanOrEqual(rail.x + rail.width);
    }
    // La barra añade Audio con PW y pasa a Reanudar al congelar.
    await page.setViewportSize({ width: 1201, height: 800 });
    await page.locator('#mode-pw').click();
    await page.locator('#freeze').click();
    await layoutSettles(page, 'barra inferior con PW congelado a 1201 px');
    // La ayuda cabe en una ventana baja con el plano abierto y no tapa el botón que la cierra.
    await page.setViewportSize({ width: 1280, height: 640 });
    const help = page.locator('#nav-help');
    const guide = page.locator('#nav-help-pop');
    await help.click();
    const pop = (await guide.boundingBox())!;
    expect(pop.y).toBeGreaterThanOrEqual(0);
    expect(pop.y + pop.height).toBeLessThanOrEqual(640);
    await help.click();
    await expect(guide).toBeHidden();
    // En el móvil el resultado queda bajo la imagen: tocar el grado lleva hasta él.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#settings-toggle').click();
    await page.locator('[data-step="ivc"]').click();
    await page.locator('#measure').click();
    const image = (await page.locator('#gl').boundingBox())!;
    for (const dy of [0.5, 0.6]) await page.locator('#gl').click({ position: { x: image.width / 2, y: image.height * dy } });
    await page.locator('#exam-grade').click();
    await expect(page.locator('.result').first()).toBeFocused();
    await expect(page.locator('.result').first()).toBeInViewport();
    expect(errors).toEqual([]);
  } finally {
    await info.attach('responsive-workspace', { body: JSON.stringify({ evidence, errors }, null, 2), contentType: 'application/json' });
  }
});
