import { expect, test } from '@playwright/test';
import { bootWithoutErrors, requestExpiratoryApnea, budget, windowAcquired, withinFrames, withinSimSeconds, pickWindow } from './support';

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
      const readout = slider.locator('..').locator('output');
      // El cambio de caso borra el cuadro anterior. Que el cambio de tamaño tampoco cuente como cambio de presión.
      const serial = await page.evaluate(() => window.__vexusTest!.sim().renderer.acquisitionSerial);
      await withinFrames(page, 12, 'primer cuadro del caso a este tamaño', async () =>
        page.evaluate(
          ({ id, serial }) => {
            const s = window.__vexusTest!.sim();
            const frame = s.renderer.displayedFrame;
            return (s.patient.id === id && frame && frame.n > serial && frame.anatomy.pose.lift === 0) || 'falta la referencia sin presión';
          },
          { id: caseId, serial },
        ),
      );
      for (const [key, pressure, reading] of [
        ['End', 6, 'Compresión 6,0 mm'],
        ['Home', -25, 'Separación 25,0 mm'],
      ] as const) {
        await slider.focus();
        const epoch = await page.evaluate(() => window.__vexusTest!.sim().renderer.displayedFrame!.persistenceEpoch);
        await slider.press(key);
        await expect(slider).toHaveValue(String(pressure));
        await expect(readout).toHaveText(reading);
        await expect(slider).toHaveAttribute('aria-valuetext', reading);
        await withinFrames(page, 12, `adquisición de presión ${pressure}`, async () =>
          page.evaluate((p) => {
            const s = window.__vexusTest!.sim();
            const acquired = s.renderer.displayedAnatomy;
            return (s.pose.lift === -p && acquired?.pose.lift === -p) || 'mando y adquisición aún no coinciden';
          }, pressure),
        );
        // La imagen adquirida con el nuevo apoyo ya no arrastra los ecos del anterior.
        expect(await page.evaluate(() => window.__vexusTest!.sim().renderer.displayedFrame!.persistenceEpoch)).toBeGreaterThan(epoch);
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
      await expect(readout).toHaveText('0,0 mm');
      await slider.press('ArrowRight');
      await expect(slider).toHaveCSS('outline-style', 'solid');
      await expect(slider).toHaveValue('0.5');
      await expect(readout).toHaveText('Compresión 0,5 mm');
      await slider.press('ArrowLeft');
      await expect(slider).toHaveValue('0');
      await expect(readout).toHaveText('0,0 mm');
      await page.screenshot({ path: info.outputPath(`pressure-${caseId}-${viewport.width}.png`) });
    }
    expect(errors).toEqual([]);
  });

test('la hepatorrenal avisa en el lado con poco apoyo y retira el aviso al recuperarlo', async ({ page }) => {
  budget(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028&alumno');
  await pickWindow(page, 'hepatorenal');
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

test('la intercostal distingue la pérdida de apoyo de la sombra costal', async ({ page }) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028&alumno');
  await pickWindow(page, 'intercostal');
  await windowAcquired(page, 'intercostal');
  await requestExpiratoryApnea(page);
  const pose = await page.evaluate(() => window.__vexusTest!.sim().pose);
  const rock = pose.rock - (8 * Math.PI) / 180;
  const warning = page.locator('#contact-warning');

  async function acquire(lift: number) {
    await page.evaluate((p) => window.__vexusTest!.sim().requestPose(p), { ...pose, lift, rock });
    await withinSimSeconds(page, 0.75, 'pose intercostal adquirida', () =>
      page.evaluate(
        ({ lift, rock }) => {
          const acquired = window.__vexusTest!.sim().renderer.displayedAnatomy?.pose;
          return (acquired?.lift === lift && acquired.rock === rock) || 'sonda en transición';
        },
        { lift, rock },
      ),
    );
  }

  async function shadowWithContact() {
    const sample = await page.evaluate(() => {
      const sim = window.__vexusTest!.sim();
      const r = sim.renderer;
      const grid = r.readSegments(sim.displayed.bmode.depthMm);
      const tx = r.readTransmission();
      const third = Math.floor(grid.lines / 3);
      let ribShadow = 0;
      // Las primeras líneas del haz quedan a la derecha de la pantalla. Exigir hueso antes que gas
      // y una caída detrás de la cortical en rayos que sí entraron por la piel.
      for (let line = 0; line < third; line++) {
        const hit = grid.hitBoneSeg![line];
        const gas = grid.hitGasSeg![line];
        if (hit < 3 || hit + 5 >= grid.rows || hit * grid.stepMm > 40 || (gas >= 0 && gas <= hit)) continue;
        const loss = tx.prefixDb![(hit + 5) * tx.lines + line] - tx.prefixDb![(hit - 3) * tx.lines + line];
        if (loss >= 60 && r.meanCoupling(line, line + 1) >= 0.95) ribShadow++;
      }
      return { ribShadow, right: r.meanCoupling(0, third), left: r.meanCoupling(grid.lines - third) };
    });
    expect(sample.ribShadow).toBeGreaterThanOrEqual(10);
    expect(sample.right).toBeGreaterThan(0.95);
    expect(sample.left).toBeGreaterThan(0.95);
    await expect(warning).toBeEmpty();
  }

  await acquire(0);
  await shadowWithContact();
  await acquire(2);
  const contact = await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    const lines = s.transducer.lines;
    const third = Math.floor(lines / 3);
    return { right: s.renderer.meanCoupling(0, third), left: s.renderer.meanCoupling(lines - third) };
  });
  expect(contact.right).toBeLessThan(0.25);
  expect(contact.left).toBeGreaterThan(0.75);
  await expect(warning).toHaveText('Poco apoyo a la derecha');
  await acquire(0);
  await shadowWithContact();
  expect(errors).toEqual([]);
});
