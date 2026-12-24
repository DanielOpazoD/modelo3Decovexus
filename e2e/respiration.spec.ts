import { expect, test, type Locator, type Page } from '@playwright/test';
import { bootWithoutErrors, budget, framesRendered, windowAcquired, withinFrames, withinSimSeconds, pickWindow } from './support';

/** Native keyboard activation avoids waiting two rendered GPU frames to prove pointer stability.
 * Visibility and enabled state remain required; this is not force-clicking a hidden control.
 */
async function activate(control: Locator): Promise<void> {
  await expect(control).toBeVisible();
  await expect(control).toBeEnabled();
  await control.press('Enter');
}

/** Espera adquisición y presentación reales antes de convertir píxeles en milímetros.
 * Enter no aporta las esperas implícitas de estabilidad del puntero.
 */
async function acquiredMFrame(page: Page): Promise<void> {
  const before = await framesRendered(page);
  await withinFrames(page, 3, 'franja M adquirida y presentada', async () =>
    page.evaluate((previous) => {
      const api = window.__vexusTest!;
      const s = api.sim();
      return (
        (api.framesRendered() > previous &&
          s.mmode.enabled &&
          s.renderer.mStrip.count > 0 &&
          s.renderer.mStrip.depthMm === s.bmode.depthMm) ||
        'sin cuadro M con profundidad vigente'
      );
    }, before),
  );
}

// Dos contratos independientes: fisiología/PW y el ciclo de configuración/medición M.
// Conserva todas las aserciones y el plazo original; evita acumular ambos flujos en180s.
for (const reference of [false, true]) {
  test(`en apnea, corazón y PW activos (${reference ? 'referencia' : 'legacy'})`, async ({ page }) => {
    test.setTimeout(180_000);
    const errors = await bootWithoutErrors(page, reference ? '?e2e=1&abdomen=legacy&reference=1' : '?e2e=1&abdomen=legacy');
    await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'true');
    const held = await page.evaluate(() => {
      const s = window.__vexusTest!.sim();
      const start = s.physiology.clock.t;
      const beat = s.sample.beatIndex;
      const values = [];
      for (let i = 0; i < 20; i++) {
        window.__vexusTest!.advance(0.1);
        values.push({
          phase: s.sample.resp.phase,
          volume: s.sample.resp.volume,
          motion: s.sample.resp.diaphragmCaudalMm,
          ecg: s.sample.ecgMv,
          flow: s.sample.qHepaticVein,
        });
      }
      return { start, end: s.physiology.clock.t, beat, lastBeat: s.sample.beatIndex, frozen: s.frozen, values };
    });
    expect(held.end - held.start).toBeGreaterThan(1.9);
    expect(held.lastBeat).toBeGreaterThan(held.beat);
    expect(held.frozen).toBe(false);
    expect(held.values.every((v) => v.phase === 0 && v.volume === 0 && v.motion === 0)).toBe(true);
    expect(Math.max(...held.values.map((v) => v.ecg)) - Math.min(...held.values.map((v) => v.ecg))).toBeGreaterThan(0.1);
    expect(Math.max(...held.values.map((v) => v.flow)) - Math.min(...held.values.map((v) => v.flow))).toBeGreaterThan(0.1);
    await page.locator('#mode-pw').click();
    expect(
      await page.evaluate(() => {
        window.__vexusTest!.goToStartPoint('portalTrunk');
        return window.__vexusTest!.placeGate(['pvTrunk']);
      }),
    ).toBe(true);
    const pw = await page.evaluate(() => {
      const s = window.__vexusTest!.sim();
      const before = s.spectral.columns.length;
      window.__vexusTest!.advance(2);
      return { before, after: s.spectral.columns.length, cycling: s.sample.resp.cycling, phase: s.sample.resp.phase };
    });
    expect(pw.after).toBeGreaterThan(pw.before + 30);
    expect(pw).toMatchObject({ cycling: false, phase: 0 });
    expect(errors).toEqual([]);
  });
  test(`respiración y M: respirar, medir y volver a la apnea (${reference ? 'referencia' : 's0028'})`, async ({ page }, info) => {
    test.setTimeout(180_000);
    const errors = await bootWithoutErrors(page, reference ? '?e2e=1&abdomen=legacy&reference=1' : '?e2e=1&abdomen=s0028');
    await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => window.__vexusTest!.goToStartPoint('subxiphoid'));
    await activate(page.locator('#mode-m'));
    await expect(page.locator('#mmode')).toBeVisible();
    await acquiredMFrame(page);
    // «Medir» congela la franja: espera a que tenga dos columnas (apagado hasta entonces).
    await withinSimSeconds(page, 2, 'dos columnas en la franja M', () =>
      page.evaluate(() => window.__vexusTest!.sim().renderer.mStrip.count >= 2 || 'franja vacía'),
    );
    await expect(page.locator('#measure')).toBeEnabled();
    await activate(page.locator('#measure'));
    const box = (await page.locator('#mmode').boundingBox())!;
    expect(box.width).toBeGreaterThan(100);
    expect(box.height).toBeGreaterThan(70);
    for (const dx of [40, 80]) for (const dy of [40, 60]) await page.mouse.click(box.x + dx, box.y + dy);
    await expect(page.locator('.result')).toContainText('sin ciclo respiratorio completo');
    await expect(page.locator('.result')).not.toContainText('colapso');
    await activate(page.locator('#freeze'));
    await activate(page.locator('#apnea'));
    await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'false');
    const gapSnapshot = await page.evaluate(() => {
      const s = window.__vexusTest!.sim();
      const values = [];
      s.render();
      for (let i = 0; i < 50; i++) {
        window.__vexusTest!.advance(0.1);
        values.push(s.sample.resp.volume);
      }
      s.render();
      // Sellar la adquisición en el mismo turno: los clics posteriores no
      // deben añadir un ciclo real y transformar el negativo en un caso válido.
      document.querySelector<HTMLButtonElement>('#freeze')!.click();
      const strip = s.renderer.mStrip;
      return {
        excursion: Math.max(...values) - Math.min(...values),
        gap: strip.time(strip.count - 1) - strip.time(strip.count - 2),
        t: s.physiology.clock.t,
        frozen: s.frozen,
      };
    });
    expect(gapSnapshot.excursion).toBeGreaterThan(0.9);
    expect(gapSnapshot.gap).toBeGreaterThan(4.9);
    expect(gapSnapshot.frozen).toBe(true);
    await info.attach('incomplete-m-acquisition.json', { body: JSON.stringify(gapSnapshot), contentType: 'application/json' });
    // El motor recorrió un ciclo; la franja congelada tiene un hueco real y no lo acredita.
    await activate(page.locator('#measure'));
    await expect(page.locator('#mmode')).toBeVisible();
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
    const freshBox = (await page.locator('#mmode').boundingBox())!;
    expect(freshBox.width).toBeGreaterThan(100);
    expect(freshBox.height).toBeGreaterThan(70);
    for (const dx of [50, 100]) for (const dy of [40, 70]) await page.mouse.click(freshBox.x + dx, freshBox.y + dy);
    await expect(page.locator('.result')).toContainText('sin ciclo respiratorio completo');
    await expect(page.locator('.result')).not.toContainText('colapso');
    expect(await page.evaluate(() => window.__vexusTest!.sim().physiology.clock.t)).toBe(gapSnapshot.t);
    await activate(page.locator('#freeze'));
    await activate(page.locator('#apnea'));
    await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'true');
    expect(
      await page.evaluate(() => {
        // termina de soltar el aire, como mucho en 0,4 ciclos, y sostiene (decisión 536)
        window.__vexusTest!.advance((0.4 * 60) / window.__vexusTest!.sim().patient.respiratoryRateMin);
        return window.__vexusTest!.sim().sample.resp;
      }),
    ).toMatchObject({ cycling: false, phase: 0, volume: 0 });
    expect(errors).toEqual([]);
  });
}

/**
 * Pide apnea en la barra y espera a adquirir la anatomía quieta, una vez soltado el aire (≤ 0,4 ciclos, 1,7 s; decisión 536).
 * El plazo va en el reloj de la simulación, no en cuadros del bucle: con Doppler la imagen se adquiere cada `schedule.frameS`
 * (≈ 0,13 s en tríplex), ocho cuadros en una GPU a 60 fps.
 */
async function holdBreath(page: Page): Promise<void> {
  await activate(page.locator('#apnea'));
  await breathHeld(page);
}

async function breathHeld(page: Page): Promise<void> {
  await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'true');
  await withinSimSeconds(page, 2.7, 'anatomía adquirida en apnea', () =>
    page.evaluate(() => {
      const resp = window.__vexusTest!.sim().renderer.displayedAnatomy?.sample.resp;
      return (resp && !resp.cycling && resp.volume === 0) || `volumen ${resp?.volume}`;
    }),
  );
}

// Tres contratos, cada uno con su arranque: ver respirar un ciclo entero en el bucle real cuesta 120–160 s con SwiftShader.
test('el paciente llega respirando: sin tocar nada, la imagen pasa por la inspiración y vuelve a la espiración', async ({ page }) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028', { desk: false });
  const volume = () => page.evaluate(() => window.__vexusTest!.sim().sample.resp.volume);
  await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'false');
  // un ciclo (14/min)
  await withinSimSeconds(page, 6, 'inspiración', async () => (await volume()) > 0.9 || 'sin inspirar');
  await withinSimSeconds(page, 6, 'espiración', async () => (await volume()) < 0.1 || 'sin espirar');
  expect(errors).toEqual([]);
});

test('el alumno mide la cava respirando y el Doppler en apnea, en el mismo grado', async ({ page }) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028', { desk: false });
  const apnea = page.locator('#apnea');
  const value = (step: string) => page.locator(`[data-step="${step}"] .step-value`);
  await expect(apnea).toHaveAttribute('aria-pressed', 'false');
  // Cava: dos puntos sobre la imagen; el primero congela.
  await activate(page.locator('#measure'));
  const sector = (await page.locator('#gl').boundingBox())!;
  for (const y of [0.45, 0.55]) await page.mouse.click(sector.x + sector.width / 2, sector.y + sector.height * y);
  await expect(value('ivc')).toHaveText(/^[\d,]+ mm$/);
  const ivc = await value('ivc').innerText();
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  // «Apnea» reanuda la imagen congelada y la cava sigue medida.
  await holdBreath(page);
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
  await expect(value('ivc')).toHaveText(ivc);
  await activate(apnea);
  await pickWindow(page, 'subcostal');
  await windowAcquired(page, 'subcostal');
  // Suprahepática: «Medir» abre el PW y pide la apnea a la vez, y la puerta se pone sobre una vena quieta (decisión 544).
  await expect(apnea).toHaveAttribute('aria-pressed', 'false');
  await activate(page.locator('#measure'));
  await expect(page.locator('#pw-placement')).toHaveText('Pulsa sobre la vena');
  await breathHeld(page);
  expect(await page.evaluate(() => window.__vexusTest!.placeGate(['hvMiddle']))).toBe(true);
  await withinSimSeconds(page, 8, 'cuatro latidos en apnea', async () => {
    const said = await page.locator('#pw-placement').innerText();
    return said === '4 de 4 latidos utilizables' || said;
  });
  await activate(page.locator('#measure'));
  await expect(value('hepatic')).not.toHaveText('');
  await expect(value('ivc')).toHaveText(ivc);
  // Otro paciente llega respirando.
  await page.selectOption('#case-select', 'severe-congestion');
  await expect(apnea).toHaveAttribute('aria-pressed', 'false');
  await expect(value('ivc')).toHaveText('');
  expect(errors).toEqual([]);
});

test('con el PW abierto y el paciente respirando, un solo «Medir» pide la apnea y guarda la toma en cuanto vale', async ({ page }) => {
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028', { desk: false });
  const apnea = page.locator('#apnea');
  const freeze = page.locator('#freeze');
  await pickWindow(page, 'subcostal');
  await windowAcquired(page, 'subcostal');
  await activate(page.locator('#mode-pw'));
  await expect(apnea).toHaveAttribute('aria-pressed', 'false');
  await activate(page.locator('#measure'));
  await breathHeld(page);
  // Lo que estaba bajo la puerta se movió al soltar el aire: recolocarla no cancela lo pedido.
  expect(await page.evaluate(() => window.__vexusTest!.placeGate(['hvMiddle']))).toBe(true);
  await expect(freeze).toHaveAttribute('aria-pressed', 'false');
  await withinSimSeconds(page, 10, 'toma guardada sin volver a pulsar', async () => {
    if ((await freeze.getAttribute('aria-pressed')) === 'true') return true;
    return page.locator('#pw-placement').innerText();
  });
  await expect(page.locator('#pw-review-status')).toHaveText(/^S [\d.]+ · D [\d.]+ cm\/s · \d de 4 latidos utilizables$/);
  await expect(page.locator('[data-step="hepatic"] .step-value')).not.toHaveText('');
  expect(errors).toEqual([]);
});
