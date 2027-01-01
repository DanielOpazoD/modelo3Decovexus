import { expect, test, type Page } from '@playwright/test';
import {
  bootWithoutErrors,
  budget,
  checkAfterEach,
  clockRuns,
  expectLoggedErrors,
  windowAcquired,
  withinSimSeconds,
  pickWindow,
} from './support';

checkAfterEach();

// El ajuste inicial ya coincide con el tríplex. Pedimos ±35 explícitamente para seguir
// comprobando el aviso cuando el reloj obliga a cambiar una escala elegida a mano (607).
async function manualPortalScale(page: Page) {
  const overlay = page.locator('#overlay');
  await expect(overlay).toHaveAccessibleDescription('Escala Color de −40 a +40 cm/s');
  await page.getByRole('tab', { name: 'Doppler', exact: true }).click();
  const bar = page.locator('[id^="ctl-seccion-doppler-color-"]').getByRole('slider', { name: 'Escala', exact: true });
  await bar.evaluate((el: HTMLInputElement) => {
    el.value = '35';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(overlay).toHaveAccessibleDescription('Escala Color de −35 a +35 cm/s');
  await page.getByRole('tab', { name: 'Adquirir', exact: true }).click();
}

async function acquired(page: Page) {
  await withinSimSeconds(page, 8, 'cuatro latidos después de colocar la puerta', async () => {
    const status = await page.locator('#pw-progress').textContent();
    return status === '4 de 4 latidos adquiridos' || (status ?? 'sin adquisición');
  });
}

test('una toma sin flujo dice por qué sin encoger la imagen', async ({ page }) => {
  budget(90_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
  // El riñón con Ajustes abierto es donde menos sitio queda para el aviso, y el suyo es el más largo.
  await expect(page.locator('#settings')).toBeVisible();
  await pickWindow(page, 'renal');
  await windowAcquired(page, 'renal');
  await page.locator('#measure').click();
  await expect(page.locator('#pw-placement')).toBeVisible();
  // Parénquima hepático, sin vasos.
  await page.evaluate(() => window.__vexusTest!.placeGateAt(-0.3, 60));
  const sector = page.locator('#sector-wrap');
  const height = (await sector.boundingBox())!.height;
  await acquired(page);
  await expect(page.locator('#pw-placement')).toHaveText('Sin señal · Recoloca la puerta');
  await page.locator('#measure').click();
  await expect(page.locator('#pw-placement')).toHaveText('no medible: no hay flujo en la puerta (¿está sobre el vaso?)');
  expect((await sector.boundingBox())!.height).toBe(height);
  // Nada que descartar: la imagen sigue viva y basta con mover la puerta (decisión 540).
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#pw-repeat')).toBeHidden();
  await page.evaluate(() => window.__vexusTest!.placeGateAt(-0.28, 62));
  await expect(page.locator('#pw-placement')).toHaveText('Pulsa sobre el par arteria-vena');
  expect(errors).toEqual([]);
});

test('consola PW de la porta: escalas, teclas, guardado y revisión en modo alumno', async ({ page }, info) => {
  budget(120_000, 2);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028&alumno');
  await pickWindow(page, 'portalSubcostal');
  await windowAcquired(page, 'portalSubcostal');
  await page.locator('#torso-toggle').click();
  await expect(page.locator('#nav-block')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Volver al inicio de esta ventana' })).toBeVisible();
  await page.locator('#mode-color').click();
  await manualPortalScale(page);
  const modebar = page.getByRole('toolbar', { name: 'Modo y equipo' });
  await expect(modebar).not.toContainText(/cm\/s|mm\/s|Puerta/);
  const sector = page.locator('#gl');
  const colorHeight = (await sector.boundingBox())!.height;
  // «Activar PW» abre el PW del paso y «Medir» congela y mide.
  await expect(page.locator('#measure')).toHaveAccessibleName('Activar PW');
  await page.locator('#measure').click();
  await expect(page.locator('#measure')).toHaveAccessibleName('Medir');
  await expect(page.locator('#doppler-change')).toHaveText('Ajuste automático · Color ±40 cm/s');
  await expect(page.locator('#overlay')).toHaveAccessibleDescription('Escala Color de −40 a +40 cm/s');
  // Con el Color abierto, la puerta nace en el centro de su caja (decisión 66), no a los 4 cm de partida.
  await expect(page.locator('#hud-br')).toContainText('Puerta PW 9,5 cm · 4,0 mm');
  await expect(page.locator('#pw-scale')).toHaveAccessibleName(/^Escala PW en cm\/s: -\d+\.\d a \d+\.\d, cero en la línea de base$/);
  await expect(modebar).not.toContainText(/cm\/s|mm\/s|Puerta/);
  await expect(page.locator('#pw-placement')).toBeVisible();
  const liveHeight = (await sector.boundingBox())!.height;
  expect(liveHeight).toBeGreaterThanOrEqual(0.7 * colorHeight);
  const trace = page.locator('#spectrum');
  const compactHeight = (await trace.boundingBox())!.height;
  expect((await page.locator('#ecg').boundingBox())!.height).toBeGreaterThanOrEqual(48);
  expect(compactHeight).toBeGreaterThanOrEqual(72);
  const gate = () =>
    page.evaluate(() => {
      const { theta, depthMm, gateMm } = window.__vexusTest!.sim().pw;
      return { theta, depthMm, gateMm };
    });
  // La puerta de partida no elige la vena (decisión 555): la pone el alumno.
  await expect(page.locator('#pw-placement')).toHaveText('Pulsa sobre la vena');
  expect(await page.evaluate(() => window.__vexusTest!.placeGate(['pvTrunk']))).toBe(true);
  const placed = await gate();
  const expand = page.getByRole('button', { name: 'Ampliar espectro', exact: true });
  await expand.press('Enter');
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  await expect(expand).toBeFocused();
  expect((await trace.boundingBox())!.height).toBeGreaterThan(compactHeight);
  expect((await trace.boundingBox())!.height).toBeGreaterThanOrEqual(164);
  expect(await gate()).toEqual(placed);
  await expand.press('Space');
  await expect(expand).toHaveAttribute('aria-pressed', 'false');
  expect(await gate()).toEqual(placed);
  await acquired(page);
  const tools = page.locator('#pw-capture');
  await page.locator('#measure').click();
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  // La imagen y el espectro no cambian de tamaño al medir (decisión 534).
  expect((await trace.boundingBox())!.height).toBe(compactHeight);
  expect((await sector.boundingBox())!.height).toBe(liveHeight);
  await expect(page.locator('#pw-placement')).toBeHidden();
  await expect(tools.locator('#pw-review-status')).toHaveText(/^PF mediana \d+,\d % · rango \d+,\d–\d+,\d % · 4 de 4 latidos utilizables$/);
  // Válida, queda guardada: «Guardar» solo vuelve para una lectura a mano (decisión 540).
  await expect(tools.getByRole('button', { name: 'Guardar', exact: true })).toBeHidden();
  // Con Ajustes abierto en una ventana estrecha los botones bajan de línea: ninguno queda bajo el cajón.
  const desk = page.viewportSize()!;
  await expect(page.locator('#settings')).toBeVisible();
  for (const width of [1024, 1001]) {
    await page.setViewportSize({ width, height: 768 });
    for (const name of ['Calibradores PW', 'Repetir toma']) await tools.getByRole('button', { name, exact: true }).click({ trial: true });
  }
  await page.setViewportSize(desk);
  const edit = tools.getByRole('button', { name: 'Calibradores PW', exact: true });
  // Con la toma congelada, Espacio activa el botón enfocado y no reanuda el examen.
  await edit.press('Space');
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  await expect(tools.locator('#pw-beat')).toBeFocused();
  await edit.press('Space');
  await expect(edit).toHaveAttribute('aria-expanded', 'false');
  await expect(edit).toBeFocused();
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  await edit.click();
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
  await trace.press('ArrowDown');
  await trace.press('Enter');
  await trace.press('ArrowRight');
  await trace.press('ArrowDown');
  await expect(tools.locator('#pw-manual-value')).toHaveText(/Vmáx -?[\d.]+ cm\/s · Vmín -?[\d.]+ cm\/s · Δt \d+ ms/);
  await page.screenshot({ path: info.outputPath('captura-portal-calibradores.png') });
  const shownFrame = () =>
    page.evaluate(() => {
      const { renderer } = window.__vexusTest!.sim();
      const f = renderer.displayedFrame!;
      return { t: f.t, n: f.n, pose: f.anatomy.pose, gate: f.pwCursor, color: f.colorFrame, depthMm: f.bmode.depthMm };
    });
  const original = await shownFrame();
  const originalScale = await page.locator('#pw-scale').getAttribute('aria-label');
  await tools.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(tools.locator('#pw-review-status')).toContainText(/latidos utilizables · Manual PW/);
  await expect(page.locator('.result').first()).toBeEmpty();
  await expect(page.locator('#exam-value')).toHaveText('Revisar intento');
  await tools.getByRole('button', { name: 'Revisar intento', exact: true }).click();
  await expect(page.locator('#exam-value')).toHaveText('Ver medidas');
  await expect(page.locator('.result').first()).toContainText('Falta VCI');
  await expect(page.locator('.result').first()).not.toContainText(/VExUS|VCI:|VSH:|Renal:/);
  await expect(page.locator('.result details')).toHaveCount(1);
  const manualResult = /Porta: PF \d+,\d %.*Manual PW · Vmáx -?\d+\.\d cm\/s · Vmín -?\d+\.\d cm\/s · Δt \d+ ms/s;
  await expect(page.locator('.result').first()).toContainText(manualResult);
  await tools.getByRole('button', { name: 'Repetir toma', exact: true }).click();
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
  await expect(tools.locator('#pw-progress')).toHaveText('0 de 4 latidos adquiridos');
  await expect(page.locator('#measure')).toBeDisabled();
  // Tras un clic del ratón, Espacio sigue siendo «Congelar».
  await expect(page.locator('#measure')).not.toBeFocused();
  await page.getByRole('tab', { name: 'Adquirir', exact: true }).click();
  const depth = page.getByRole('slider', { name: 'Profundidad', exact: true });
  await depth.press('ArrowRight');
  await expect(depth).toHaveValue('195');
  await page.evaluate(() => window.__vexusTest!.goToStartPoint('renal'));
  await windowAcquired(page, 'renal');
  await page.getByRole('button', { name: 'Volver al inicio de esta ventana', exact: true }).click();
  await windowAcquired(page, 'portalSubcostal');
  await expect(page.locator('#mode-pw')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mode-color')).toHaveAttribute('aria-pressed', 'true');
  await expect(depth).toHaveValue('195');
  await page.evaluate(() => window.__vexusTest!.advance(8));
  // Avanzar la fisiología no presenta un cuadro de la nueva adquisición.
  await withinSimSeconds(page, 2, 'cuadro en vivo posterior al cine guardado', async () => {
    const { t } = await shownFrame();
    return t > original.t + 6 || `cuadro en vivo a ${t.toFixed(3)} s · toma a ${original.t.toFixed(3)} s`;
  });
  await page.locator('#mode-b').click();
  await page.getByRole('tab', { name: /^Resultado/ }).click();
  await page.locator('.result [data-review-pw="portal"] summary').click();
  await expect(page.locator('#pw-archive-label')).toHaveText('Toma guardada · Porta');
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pw-scale')).toHaveAttribute('aria-label', originalScale!);
  expect(await shownFrame()).toEqual(original);
  // La revisión permite cambiar de fila, pero mantiene bloqueados el equipo y la medición.
  await expect(page.locator('#panel [role=tablist]')).toHaveAttribute('inert', '');
  await expect(page.locator('#measure')).toHaveAttribute('inert', '');
  await expect(page.locator('.result [data-review-pw="portal"] summary')).toBeFocused();
  await page.screenshot({ path: info.outputPath('toma-portal-recuperada.png') });
  await page.locator('#cine').press('Home');
  expect((await shownFrame()).t).toBeLessThan(original.t);
  await page.getByRole('button', { name: 'Cerrar toma' }).click();
  await expect(page.locator('#pw-archive')).toBeHidden();
  await expect(page.locator('#panel [role=tablist]')).not.toHaveAttribute('inert', '');
  await expect(page.locator('#measure')).not.toHaveAttribute('inert', '');
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#mode-b')).toHaveAttribute('aria-pressed', 'true');
  expect((await shownFrame()).t).toBeGreaterThan(original.t + 6);
  const openSaved = page.locator('.result [data-review-pw="portal"] summary');
  await openSaved.click();
  await expect(page.locator('#pw-archive')).toBeVisible();
  expectLoggedErrors(page, [/^gpu: contexto WebGL perdido$/]);
  await page.evaluate(() => {
    const loss = window.__vexusTest!.sim().renderer.gl.getExtension('WEBGL_lose_context')!;
    window.addEventListener('test:restore-ultrasound', () => loss.restoreContext(), { once: true });
    loss.loseContext();
  });
  await expect(page.locator('.banner')).toContainText('Contexto GPU perdido');
  await page.evaluate(() => window.dispatchEvent(new Event('test:restore-ultrasound')));
  await expect(page.locator('#pw-archive')).toBeHidden();
  await expect(openSaved).toBeHidden();
  await expect(page.locator('.result').first()).toContainText(manualResult);
  await expect(page.locator('.result').first()).toContainText('Cine guardado perdido al recuperar la GPU.');
  await clockRuns(page, 'reanuda la exploración tras perder el cine guardado');
  expect(errors).toEqual([]);
});

test('de Color a tríplex, a B + PW y vuelta, con la misma puerta', async ({ page }) => {
  budget(90_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028&alumno');
  await pickWindow(page, 'renal');
  await windowAcquired(page, 'renal');
  const color = page.locator('#mode-color');
  const pw = page.locator('#mode-pw');
  // Las venas del riñón no se ven en 2D: su ventana entra con Color (decisión 540).
  await expect(color).toHaveAttribute('aria-pressed', 'true');
  const expectFrame = (enabled: boolean) =>
    withinSimSeconds(page, 2, 'cuadro adquirido en el modo pedido', () =>
      page.evaluate((enabled) => {
        const f = window.__vexusTest!.sim().renderer.displayedFrame;
        return (f?.pwCursor && !!f.colorFrame === enabled) || 'el cuadro todavía pertenece al modo anterior';
      }, enabled),
    );
  await page.locator('#measure').press('Enter');
  await expect(pw).toHaveAttribute('aria-pressed', 'true');
  await expect(color).toHaveAttribute('aria-pressed', 'true');
  await expectFrame(true);
  const gate = () =>
    page.evaluate(() => {
      const { theta, depthMm, gateMm } = window.__vexusTest!.sim().pw;
      return { theta, depthMm, gateMm };
    });
  const placed = await gate();
  await color.press('Enter');
  await expect(color).toHaveAttribute('aria-pressed', 'false');
  await expect(color).toBeFocused();
  await expectFrame(false);
  expect(await gate()).toEqual(placed);
  await color.click();
  await expectFrame(true);
  expect(await gate()).toEqual(placed);

  const tab = page.getByRole('tab', { name: 'Doppler', exact: true });
  const panel = page.locator('#tabpanel-doppler');
  const settings = (mode: string) => panel.getByRole('button', { name: `Ajustes de ${mode}`, exact: true });
  const fits = async () => {
    const scroll = page.locator('#panel .console-scroll');
    expect(await scroll.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    expect(await scroll.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  };
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(panel.getByRole('slider')).toHaveCount(5);
    await expect(panel.getByRole('button', { name: 'Autoescala' })).toBeVisible();
    await expect(panel.locator('#pw-target')).toHaveValue('renal');
    await fits();
    await settings('Color').press('Enter');
    await expect(panel.getByRole('button', { name: 'Invertir mapa' })).toBeVisible();
    await fits();
    await settings('PW').press('Enter');
    await expect(settings('PW')).toBeFocused();
    await expect(settings('Color')).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByRole('slider', { name: 'Volumen del audio' })).toBeVisible();
    await fits();
    await settings('PW').press('Enter');
  }
  expect(await gate()).toEqual(placed);
  // Al arrancar desde el panel, el botón desaparece. El foco sigue en la sección que se acaba de activar.
  for (const [mode, section, button] of [
    ['Color', 'Doppler color', color],
    ['PW', 'Doppler pulsado', pw],
  ] as const) {
    await page.locator('#mode-b').click();
    await tab.click();
    await panel.getByRole('button', { name: `Activar ${mode}` }).press('Enter');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('button', { name: section, exact: true })).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test.describe('PW en pantalla táctil', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('la calidad avisa de una puerta en tejido y se recupera al apuntar a la porta', async ({ page }) => {
    budget(120_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028&alumno');
    await pickWindow(page, 'portalSubcostal', 'tap');
    await windowAcquired(page, 'portalSubcostal');
    await page.locator('#mode-color').tap();
    await manualPortalScale(page);
    await page.locator('#mode-pw').tap();
    await expect(page.locator('#overlay')).toHaveAccessibleDescription('Escala Color de −40 a +40 cm/s');
    // El aviso del ajuste automático no tapa la lectura de la puerta.
    await expect(page.locator('#doppler-change')).not.toHaveText('');
    await expect(page.locator('#hud-br')).toContainText('Puerta PW');
    expect(
      await page.evaluate(() => {
        const notice = document.querySelector('#doppler-change')!.getBoundingClientRect();
        return [...document.querySelectorAll('.img-hud span')].filter((line) => {
          const box = line.getBoundingClientRect();
          return box.left < notice.right && box.right > notice.left && box.top < notice.bottom && box.bottom > notice.top;
        }).length;
      }),
    ).toBe(0);
    await expect(page.locator('#pw-scale')).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Modo y equipo' })).not.toContainText(/cm\/s|mm\/s|Puerta/);
    const target = page.locator('#pw-target');
    const trace = page.locator('#spectrum');
    const portalHeight = (await trace.boundingBox())!.height;
    await target.selectOption('renal');
    // La doble banda renal gana alto al elegirla; el espectro portal ya arranca legible (decisión 534).
    expect(portalHeight).toBeGreaterThanOrEqual(160);
    expect((await trace.boundingBox())!.height).toBeGreaterThan(1.2 * portalHeight);
    expect((await page.locator('#gl').boundingBox())!.height).toBeGreaterThan(100);
    await target.selectOption('portal');
    expect((await trace.boundingBox())!.height).toBe(portalHeight);
    const sector = page.locator('#gl');
    const placeGate = async (theta: number, depth: number) => {
      await sector.scrollIntoViewIfNeeded();
      const position = await page.evaluate(
        ([theta, depth]) => {
          const s = window.__vexusTest!.sim();
          const canvas = s.renderer.gl.canvas as HTMLCanvasElement;
          const { width, height } = canvas.getBoundingClientRect();
          const p = s.renderer.beamToPixel(theta, depth, s.transducer);
          return { x: (p.x * width) / canvas.width, y: (p.y * height) / canvas.height };
        },
        [theta, depth] as const,
      );
      await sector.tap({ position });
    };
    const quality = page.locator('#pw-placement');
    await placeGate(Math.PI / 6, 125);
    await withinSimSeconds(page, 4, 'la puerta en tejido avisa durante la adquisición', async () => {
      const value = await quality.innerText();
      return value === 'Sin señal · Recoloca la puerta' || value;
    });
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
    await placeGate(0, 90);
    await withinSimSeconds(page, 8, 'la nueva puerta acumula cuatro latidos utilizables', async () => {
      const value = await quality.innerText();
      return value === 'Pulsa «Medir» · 4 de 4 latidos utilizables' || value;
    });
    await expect(page.locator('#pw-progress')).toBeHidden();
    await page.locator('#measure').tap();
    await expect(page.locator('#pw-review-status')).toHaveText(
      /^PF mediana \d+,\d % · rango \d+,\d–\d+,\d % · 4 de 4 latidos utilizables$/,
    );
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
  });

  test('arrastrar con el dedo la escala Color no la hace saltar de ida y vuelta (decisión 557)', async ({ page }) => {
    budget(90_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
    await pickWindow(page, 'portalSubcostal', 'tap');
    await windowAcquired(page, 'portalSubcostal');
    await page.locator('#mode-color').tap();
    await expect(page.locator('#overlay')).toHaveAccessibleDescription('Escala Color de −40 a +40 cm/s');
    await page.locator('#mode-pw').tap();
    await expect(page.locator('#doppler-change')).toHaveText('');
    await expect(page.locator('#overlay')).toHaveAccessibleDescription('Escala Color de −40 a +40 cm/s');
    await page.getByRole('tab', { name: 'Doppler', exact: true }).tap();
    const bar = page.locator('[id^="ctl-seccion-doppler-color-"]').getByRole('slider', { name: 'Escala', exact: true });
    await bar.scrollIntoViewIfNeeded();
    // Toques reales: el navegador no mantiene `:active` en la barra mientras el dedo arrastra, y un DOM falso no lo reproduce.
    const box = (await bar.boundingBox())!;
    const [min, max] = await bar.evaluate((el: HTMLInputElement) => [+el.min, +el.max]);
    const at = (v: number) => [{ x: box.x + 8 + ((box.width - 16) * (v - min)) / (max - min), y: box.y + box.height / 2 }];
    const prf = () => page.evaluate(() => window.__vexusTest!.sim().color.prfHz);
    const cdp = await page.context().newCDPSession(page);
    const seen = [await prf()];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(40) });
    for (let v = 38; v >= 10; v -= 2) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(v) });
      seen.push(await prf());
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(seen.at(-1)!, seen.join(' ')).toBeLessThan(seen[0] / 2);
    expect(seen, seen.join(' ')).toEqual([...seen].sort((a, b) => b - a));
    expect(errors).toEqual([]);
  });
});

test('consola PW renal: índice manual, cambio de latido y rechazo técnico', async ({ page }, info) => {
  budget(150_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028&alumno');
  await pickWindow(page, 'renal');
  await windowAcquired(page, 'renal');
  // La ventana entra con Color (decisión 540); aquí se mide sin él.
  await page.locator('#mode-color').click();
  await page.locator('#mode-pw').click();
  await page.getByRole('tab', { name: 'Doppler', exact: true }).click();
  const scale = page.getByRole('slider', { name: 'Escala', exact: true });
  const automatic = page.getByRole('button', { name: 'Autoescala', exact: true });
  await scale.press('Home');
  await expect(automatic).toHaveAttribute('aria-pressed', 'false');
  const narrow = await page.evaluate(() => window.__vexusTest!.sim().pw.prfHz);
  await automatic.click();
  await expect(automatic).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.__vexusTest!.sim().pw.prfHz)).toBeGreaterThan(narrow * 2);
  const spectrum = page.locator('#spectrum');
  const liveHeight = (await spectrum.boundingBox())!.height;
  expect(liveHeight).toBeGreaterThanOrEqual(160);
  await page.getByRole('button', { name: 'Ampliar espectro' }).click();
  expect((await spectrum.boundingBox())!.height).toBeGreaterThan(liveHeight);
  await page.locator('#pw-spectrum-size').click();
  expect(await page.evaluate(() => window.__vexusTest!.placeGate(['interlobarVein1', 'interlobarVein2', 'interlobarVein3']))).toBe(true);
  await acquired(page);
  const tools = page.locator('#pw-capture');
  await page.locator('#measure').click();
  await expect(page.locator('#freeze'), await tools.locator('#pw-placement').innerText()).toHaveAttribute('aria-pressed', 'true');
  const rvsi = tools.getByRole('button', { name: 'RVSI 0 %', exact: true });
  await rvsi.press('Enter');
  await expect(rvsi).toHaveAttribute('aria-expanded', 'true');
  await expect(tools.locator('#pw-rvsi-span')).toHaveText('3 latidos · flujo continuo');
  await rvsi.press('Space');
  await expect(tools.locator('#pw-rvsi-span')).toBeHidden();
  await tools.getByRole('button', { name: 'Calibradores PW', exact: true }).click();
  await tools.getByRole('button', { name: 'Índice renal (RVSI)', exact: true }).click();
  await tools.getByRole('button', { name: 'Flujo continuo', exact: true }).click();
  await expect(tools.locator('#pw-manual-value')).toHaveText('RVSI 0.0 %');
  await page.screenshot({ path: info.outputPath('captura-renal-rvsi.png') });
  const beat = tools.getByRole('combobox', { name: 'Latido', exact: true });
  const previous = await beat.inputValue();
  await beat.selectOption(previous === '2' ? '1' : '2');
  await expect(tools.locator('#pw-manual-value')).not.toHaveText('RVSI 0.0 %');
  // Se vuelve a adquirir en la misma puerta y se elige porta a propósito. El modo alumno permite equivocarse de vaso.
  await tools.getByRole('button', { name: 'Repetir toma', exact: true }).click();
  await page.locator('#pw-target').selectOption('portal');
  await expect(tools.locator('#pw-progress')).toHaveText('0 de 4 latidos adquiridos');
  // La primera toma espera la adquisición del bucle en vivo. Para la segunda se integra la misma cadena IQ
  // de la sesión, con la sonda quieta. Cinco segundos cubren cuatro latidos de 70 lpm con margen de fase.
  await page.evaluate(() => window.__vexusTest!.advance(5));
  await acquired(page);
  await page.locator('#measure').click();
  await expect(tools.locator('#pw-placement')).toHaveText('La muestra no es adecuada. En apnea, recoloca la puerta.');
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'false');
  await expect(tools.getByRole('button', { name: 'Repetir toma', exact: true })).toBeHidden();
  expect(errors).toEqual([]);
});
