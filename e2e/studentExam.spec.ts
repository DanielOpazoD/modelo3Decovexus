import { expect, test, type Page } from '@playwright/test';
import { bootWithoutErrors, budget, checkAfterEach, frames, windowAcquired, withinFrames } from './support';

checkAfterEach();
test.use({ viewport: { width: 1280, height: 720 } });

// Fracciones del lienzo elegidas al mirar los planos en apnea. No consultamos el diámetro del motor
// ni la identidad o las coordenadas internas de los vasos. Un cambio de plano exige volver a mirarlo.
async function point(page: Page, x: number, y: number) {
  const box = (await page.locator('#gl').boundingBox())!;
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
}

async function calipers(page: Page, x: number, y1: number, y2: number) {
  await page.locator('#measure').click();
  await point(page, x, y1);
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  await point(page, x, y2);
  await expect(page.locator('#exam-value')).toHaveText('Revisar');
  await page.locator('#exam-grade').click();
}

// Avanza el reloj de adquisición sin esperar al renderizado de cada cuadro en SwiftShader.
// La consola detecta la nueva puerta antes de contar los latidos.
async function sample(page: Page, x: number, y: number, hint: string, depthMm?: number) {
  const progress = page.locator('#pw-progress');
  const gate = async () => (await page.locator('#hud-br').innerText()).match(/Puerta PW [\d.,]+ cm/)?.[0];
  // Las cuatro colocaciones cambian la profundidad. El HUD pertenece al cuadro adquirido.
  await withinFrames(page, 3, 'puerta PW en el cuadro', async () => (await gate()) !== undefined || 'sin puerta');
  const previous = await gate();
  await point(page, x, y);
  await withinFrames(page, 3, 'puerta nueva y contador reiniciado', async () => {
    const current = await gate();
    return (!!current && current !== previous && (await progress.textContent()) === '0/4 latidos') || 'sigue la toma anterior';
  });
  if (depthMm) {
    const depth = page.getByRole('slider', { name: 'Profundidad', exact: true });
    await depth.fill(String(depthMm));
    await expect(depth).toHaveValue(String(depthMm));
    await withinFrames(
      page,
      3,
      'profundidad adquirida',
      async () => (await page.locator('#hud-tr').innerText()).replace(',', '.').includes(`${depthMm / 10} cm`) || 'profundidad pendiente',
    );
  }
  // La autoescala puede reiniciar el recuento. Guía y contador deben coincidir en el mismo cuadro, también en tejido.
  const capture = page.locator('#pw-placement, #pw-progress');
  const complete = '4/4 latidos';
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.__vexusTest!.advance(5.5));
    for (let frame = 0; frame < 2; frame++) {
      await frames(page, 1);
      const [placement, count] = await capture.allTextContents();
      if (placement === hint && count === complete) return;
    }
  }
  await expect(capture).toHaveText([hint, complete]);
}

for (const patient of ['A', 'D']) {
  test(`Paciente ${patient}: de los dos puntos de la cava y las tres puertas PW al grado revisado`, async ({ page }) => {
    budget(180_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&alumno&apnea', { desk: false });
    const result = page.locator('.result');
    const grade = page.locator('#exam-value');
    const measure = page.locator('#measure');
    await expect(page.locator('.exam [aria-live="polite"]')).toHaveText('Empieza por la VCI');
    const severe = patient === 'D';
    if (severe) {
      await page.selectOption('#case-select', { label: 'Paciente D' });
      await withinFrames(page, 3, 'primera adquisición de D', () =>
        page.evaluate(() => {
          const s = window.__vexusTest!.sim();
          return (
            (s.patient.id === 'refractory-right-heart-failure' && s.renderer.displayedAnatomy?.seed === s.patient.seed) ||
            'sigue el caso anterior'
          );
        }),
      );
      // Dos puntos en tejido dan una distancia real. Repetir en el mismo cuadro cambia la interpretación.
      await calipers(page, 0.4263, 0.2313, 0.2866);
      await expect(result).toContainText('10,8 mm · centro fuera de la VCI. Repite entre paredes.');
      await expect(result).toContainText('Falta VCI');
      await expect(result).not.toContainText(/VCI:|VExUS/);
      await expect(result).not.toContainText('VExUS 0');
      await expect(grade).toHaveText('Ver medidas');
      await page.locator('#settings-toggle').click();
      await frames(page);
      await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
      // Aunque el centro esté en la cava, un tramo interior no acredita un diámetro (632).
      for (const [y1, y2, mm] of [
        [0.565, 0.6327, '13,2'],
        [0.55, 0.6477, '19,1'],
      ] as const) {
        await calipers(page, 0.5737, y1, y2);
        await expect(result).toContainText(`${mm} mm · revisa extremos y ángulo. Repite entre paredes.`);
        await expect(result).toContainText('Falta VCI');
        await expect(result).not.toContainText(/VCI:|VExUS/);
        await expect(result).not.toContainText('VExUS 0');
        await expect(grade).toHaveText('Ver medidas');
        await page.locator('#settings-toggle').click();
        await frames(page);
        await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
      }
      await calipers(page, 0.5737, 0.5279, 0.6698);
      await expect(grade).toHaveText('VExUS 1–3 · incompleto');
      await expect(result).not.toContainText('centro fuera de la VCI');
    } else {
      await calipers(page, 0.5737, 0.5648, 0.6385);
      await expect(grade).toHaveText('VExUS 0 · cava < 2 cm');
    }
    const diameter = await page.locator('[data-step="ivc"] .step-value').innerText();
    expect(diameter).toBe(severe ? '27,7 mm' : '14,4 mm');

    const shown = () =>
      page.evaluate(() => {
        const f = window.__vexusTest!.sim().renderer.displayedFrame!;
        return {
          t: f.t,
          pose: f.anatomy.pose,
          gate: f.pwCursor,
          depth: f.bmode.depthMm,
          scale: document.querySelector('#pw-scale')!.getAttribute('aria-label'),
        };
      });
    const takes: Awaited<ReturnType<typeof shown>>[] = [];
    for (const [vessel, view, x, y] of [
      ['hepatic', 'intercostal', 0.527, 0.415],
      ['portal', 'portal', 0.5262, 0.5351],
      ['renal', 'renal', 0.4915, 0.4691],
    ] as const) {
      await page.locator(`[data-step="${vessel}"]`).click();
      await windowAcquired(page, view);
      if (vessel !== 'renal') await page.locator('#mode-color').click();
      await measure.click();
      await expect(page.locator('#pw-target')).toHaveValue(vessel);
      await expect(page.locator('#mode-color')).toHaveAttribute('aria-pressed', 'true');
      // Esperar la adquisición tríplex en el nuevo encuadre, sin exigir dos cuadros más
      // si la GPU ya terminó mientras se comprobaban los mandos.
      await withinFrames(page, 3, 'tríplex en el sector redimensionado', () =>
        page.evaluate(() => {
          const r = window.__vexusTest!.sim().renderer,
            f = r.displayedFrame;
          const sector = document.getElementById('sector-wrap')!;
          return (
            (f?.pwCursor && f.colorFrame && r.display.height === Math.floor(sector.clientHeight * Math.min(devicePixelRatio, 2))) ||
            'falta el cuadro tríplex'
          );
        }),
      );
      const placement = page.locator('#pw-placement');
      if (severe && vessel === 'renal') {
        await sample(page, 0.5, 0.125, 'Sin señal · Recoloca la puerta');
        await expect(placement).toBeVisible();
        await measure.click();
        await expect(placement).toContainText('no hay flujo');
        await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('[data-step="renal"] .step-value')).toBeEmpty();
      }
      // En D la porta está a 9,5 cm. Tras colocar la puerta, acortar el campo deja margen a la autoescala
      // para que el pico no se pliegue en tríplex. Un aviso de profundidad sigue invalidando la captura.
      const ready = 'Listo · 4/4 válidos';
      await sample(page, x, y, ready, severe && vessel === 'portal' ? 115 : undefined);
      await expect(placement).toBeVisible();
      await expect(placement).toHaveText(ready);
      await measure.click();
      const status = page.locator('#pw-review-status');
      await expect(status).toBeVisible();
      if (severe) takes.push(await shown());
      await expect(status).toContainText('4/4 válidos');
      if (vessel === 'renal') await expect(status).toHaveText(/^Máx\. sist\. \d+,\d · diást\. \d+,\d cm\/s · 4\/4 válidos$/);
      if (severe && vessel === 'hepatic') await expect(status).toHaveText(/^S -\d+,\d · D \d+,\d cm\/s · 4\/4 válidos$/);
      if (severe && vessel === 'portal')
        await expect(status).toHaveText(/^PF mediana 1\d\d,\d % · rango \d+,\d–1\d\d,\d % · 4\/4 válidos$/);
      expect(await status.evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
      await expect(grade).toHaveText('Revisar');
      if (vessel !== 'portal') {
        const step = page.locator(`[data-step="${vessel}"]`);
        await expect(step).toHaveAccessibleName(/Guardada/);
        await expect(step.locator('.step-value')).toHaveCSS('clip-path', 'inset(50%)');
        expect(await step.evaluate((el) => getComputedStyle(el, '::after').content)).toContain('✓');
      }
    }
    await page.locator('#exam-grade').click();
    await expect(result).toContainText(`VCI: ${diameter}`);
    await expect(result).toContainText(severe ? 'Suprahepática: grave (S invertida)' : 'Suprahepática: normal (S>D)');
    await expect(result).toContainText(severe ? /Porta: PF 1\d\d,\d %/ : /Porta: PF [12]?\d,\d %/);
    await expect(result).toContainText(severe ? 'Renal: monofásico (solo D)' : 'Renal: continuo');
    await expect(result.locator('[data-review-pw]')).toHaveCount(3);
    await expect(grade).toHaveText(severe ? 'VExUS 3 · completo' : 'VExUS 0 · cava < 2 cm');
    if (severe) {
      // Leer las marcas realmente dibujadas en el espectro de esta presentación. Cambiar solo
      // el nombre o incluso el cuadro B sin cambiar la curva no debe bastar.
      const marks = await page.evaluateHandle(() => {
        const ctx = document.querySelector<HTMLCanvasElement>('#spectrum')!.getContext('2d')!;
        const draw = ctx.fillText.bind(ctx);
        const labels = new Set<string>();
        ctx.fillText = (...args) => {
          if (args[0].startsWith('PW ±')) labels.clear();
          else labels.add(args[0]);
          draw(...args);
        };
        return labels;
      });
      for (const [width, height] of [
        [1280, 720],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height });
        await frames(page);
        await expect(result.locator('.grade')).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: test.info().outputPath(`grado-${width}x${height}.png`) });
        const context = page.locator('#tabpanel-medir summary').first();
        const panel = page.locator('.console-scroll');
        const fits = async () => {
          const excess = await panel.evaluate((el) => Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth));
          expect(excess).toBe(0);
        };
        await expect(context).toHaveText('Caso');
        await expect(page.locator('.vignette')).toBeVisible();
        await fits();
        const rows = result.locator('summary');
        await expect(rows).toHaveCount(3);
        for (let i = 0; i < 3; i++) {
          const row = rows.nth(i);
          await row.press(i === 1 ? 'Space' : 'Enter');
          const territory = ['hepatic', 'portal', 'renal'][i];
          await expect(page.locator('#pw-archive-label')).toHaveText('Toma guardada · ' + ['Suprahepática', 'Porta', 'Renal'][i]);
          await expect(page.locator('#pw-archive')).toBeVisible();
          await expect(page.locator('#pw-capture')).toBeHidden();
          await expect(page.locator('.step.active .step-head')).toHaveAttribute('data-step', territory);
          await expect(page.locator('.win-options:visible')).toHaveCount(0);
          await expect(row).toBeFocused();
          expect(await shown()).toEqual(takes[i]);
          await expect(page.locator('#image-knobs')).toBeHidden();
          await expect(page.locator('#hud-tr')).toContainText(String(takes[i].depth / 10).replace('.', ',') + ' cm ·');
          await frames(page, 1);
          expect(await shown()).toEqual(takes[i]);
          const labels = await marks.evaluate((set) => Array.from(set));
          if (territory === 'portal') expect(labels).toEqual(expect.arrayContaining(['Vmáx', 'Vmín']));
          else {
            expect(labels).toContain('D');
            expect(labels).not.toContain('Vmáx');
          }
          await expect(page.locator('.vignette')).toBeHidden();
          await expect(result.locator('details[open] summary')).toHaveText(await row.innerText());
          await expect(result.locator('.grade')).toBeInViewport({ ratio: 1 });
          await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
          await fits();
          if (i === 1) await page.screenshot({ path: test.info().outputPath(`detalle-porta-${width}x${height}.png`) });
        }
        await context.press('Space');
        await expect(page.locator('#pw-archive')).toBeHidden();
        await expect(page.locator('[data-step="renal"]')).toHaveAttribute('aria-expanded', 'true');
        expect(await shown()).toEqual(takes[2]);
        await expect(context).toBeFocused();
        await expect(page.locator('#image-knobs')).toBeVisible();
        await expect(result.locator('details[open]')).toHaveCount(0);
        await expect(page.locator('.vignette')).toBeVisible();
        await fits();
      }
      const portal = result.locator('[data-review-pw="portal"] summary');
      await portal.click();
      await expect(result.locator('[data-review-pw="portal"]')).toContainText('Inversión transitoria');
      await expect(result.locator('[data-review-pw="portal"]')).toContainText('dirección y aliasing');
      await expect(page.locator('#pw-archive')).toBeVisible();
      expect(await shown()).toEqual(takes[1]);
      await page.getByRole('button', { name: 'Cerrar toma' }).click();
      await expect(portal).toBeFocused();
      await expect(result.locator('details[open]')).toHaveCount(0);
      expect(await shown()).toEqual(takes[2]);
      await expect(grade).toHaveText('VExUS 3 · completo');
    }
    expect(errors).toEqual([]);
  });
}
