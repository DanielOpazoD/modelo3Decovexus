import { expect, test, type Page } from '@playwright/test';
import { Interface } from '../src/anatomy/interfaces';
import { Tissue } from '../src/anatomy/tissues';
import { startupEntry } from '../src/app/startupTrace';
import {
  BOOT_MS,
  bootWithoutErrors,
  requestExpiratoryApnea,
  budget,
  checkAfterEach,
  stashLoggedErrors,
  clockRuns,
  expectLoggedErrors,
  expectSameImage,
  simTime,
  withinFrames,
  withinSimSeconds,
  measurePw,
  frames,
} from './support';

/**
 * Humo de extremo a extremo: lo que ninguna prueba unitaria puede ver — que el
 * módulo arranca en el navegador, que WebGL2 renderiza cuadros, que la UI está
 * cableada (caso, modos, medición) y que no hay errores de consola. Las esperas son en
 * cuadros del bucle o en tiempo de simulación (`e2e/support.ts`); los plazos de cada
 * prueba son un arranque (`BOOT_MS`, la compilación con SwiftShader) más su trabajo.
 */
checkAfterEach();

/** Texto de un elemento, o su ausencia, para los mensajes de error. */
const textOf = async (page: Page, sel: string): Promise<string> => (await page.locator(sel).textContent()) ?? '';

/** `true` si el elemento contiene `text`; si no, lo que contiene (para el mensaje de `withinFrames`). */
const contains = (page: Page, sel: string, text: string | RegExp) => async (): Promise<true | string> => {
  const s = await textOf(page, sel);
  return (typeof text === 'string' ? s.includes(text) : text.test(s)) || `${sel} = «${s}»`;
};

test('arranca, renderiza cuadros y no emite errores', async ({ page }) => {
  budget(60_000);
  const gpuStages: string[] = [];
  page.on('console', (message) => {
    const stage = startupEntry(message.text())?.stage;
    if (stage?.startsWith('ultrasound:gpu-')) gpuStages.push(stage);
  });
  // Control negativo: el bucle sigue, pero la primera valla aún no puede dar éxito.
  await page.addInitScript(() => {
    const control = { polls: 0, release: false };
    Object.assign(window, { gpuStartupTest: control });
    const proto = WebGL2RenderingContext.prototype;
    // Los originales se invocan exclusivamente con .call(this, ...) para conservar su contexto GL.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const fence = proto.fenceSync;
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const wait = proto.clientWaitSync;
    const debug = console.debug.bind(console);
    let armed = false,
      held: WebGLSync | null = null;
    console.debug = (...args: unknown[]) => {
      if (typeof args[0] === 'string' && args[0].includes('"stage":"ultrasound:gpu-submitted"')) armed = true;
      debug(...args);
    };
    proto.fenceSync = function (condition, flags) {
      const sync = fence.call(this, condition, flags);
      if (armed) {
        held = sync;
        armed = false;
      }
      return sync;
    };
    proto.clientWaitSync = function (sync, flags, timeout) {
      if (sync === held && !control.release) {
        control.polls++;
        return this.TIMEOUT_EXPIRED;
      }
      return wait.call(this, sync, flags, timeout);
    };
  });
  let bootCompleted = false;
  const boot = bootWithoutErrors(page, '?e2e=1&abdomen=s0028').then((errors) => {
    bootCompleted = true;
    return errors;
  });
  const negativeControl = async (): Promise<void> => {
    await page.waitForFunction(
      () =>
        ((window as Window & { gpuStartupTest?: { polls: number } }).gpuStartupTest?.polls ?? 0) >= 3 &&
        (window.__vexusTest?.framesRendered() ?? 0) >= 2,
      null,
      { timeout: BOOT_MS },
    );
    expect(await page.evaluate(() => window.__vexusTest!.framesRendered())).toBeGreaterThanOrEqual(2);
    expect(gpuStages).toEqual(['ultrasound:gpu-submitted']);
    expect(bootCompleted).toBe(false);
    await page.evaluate(() => {
      const control = (window as Window & { gpuStartupTest?: { release: boolean } }).gpuStartupTest;
      if (!control) throw new Error('Falta el control de valla');
      control.release = true;
    });
  };
  const [errors] = await Promise.all([boot, negativeControl()]);
  expect(gpuStages).toEqual(['ultrasound:gpu-submitted', 'ultrasound:gpu-ready']);
  // El reloj de simulación avanza con los cuadros (≤ 0,25 s por cuadro): en tres cuadros, algo; los fps redondeados
  // pueden ser 0 con SwiftShader y no se exigen
  await clockRuns(page, 'el reloj de la simulación avanza con cuadros completos');
  expect(errors).toEqual([]);
});

test('cambia de caso y el HUD lo refleja', async ({ page }) => {
  budget(90_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  // Si el HUD no cambia, el mensaje dice por qué: caso vivo, selector, avisos y errores de consola
  // (en CI el paso a FA falló dos veces sin más pista que «esperaba FA»).
  const hudOr = (sel: string, text: string) => async (): Promise<true | string> => {
    const hud = await textOf(page, sel);
    if (hud.includes(text)) return true;
    const banner = await page.locator('.banner').allTextContents();
    const value = await page.locator('#case-select').inputValue();
    return `hud=${hud} · selector=${value} · avisos=${JSON.stringify(banner)} · errores=${JSON.stringify(errors)}`;
  };
  // el HUD se escribe en cada cuadro: el caso nuevo se ve en el cuadro siguiente al cambio (dos, por si el cambio
  // llega a mitad de uno)
  await page.selectOption('#case-select', 'severe-congestion');
  // por defecto el caso lleva su nombre descriptivo (decisión 393); «Paciente B» solo con ?alumno
  await withinFrames(page, 2, 'HUD con el nombre del caso', hudOr('#hud-tl', 'Congestión venosa grave'));
  await page.selectOption('#case-select', 'af-moderate-congestion');
  await withinFrames(page, 2, 'HUD con «FA»', hudOr('#hud-tr', 'FA'));

  // El nombre largo debe caber en el selector cerrado, también al cambiar de caso con el teclado.
  const cases = page.getByRole('combobox', { name: 'Caso', exact: true });
  await cases.press('ArrowDown');
  await expect(cases).toHaveValue('refractory-right-heart-failure');
  await expect(cases).toBeFocused();
  const name = page.locator('#case-name');
  await expect(name).toHaveText('Congestión venosa grave con flujo portal invertido');
  await expect(name).toBeVisible();
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const lines = await name.evaluate((el) => {
      const box = document.querySelector('#case-select')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(
        range.getClientRects(),
        (r) => r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom,
      );
    });
    expect(lines).toEqual([true, true]);
  }
  expect(errors).toEqual([]);
});

test('lo que ve el usuario en apnea (?e2e=app&apnea&abdomen=s0028): subxifoidea en armónica con composición, hígado a media escala y la VCI negra', async ({
  page,
}) => {
  // El resto de la e2e arranca en la pose por defecto y en fundamental (`?e2e=1`, la física calibrada de sus pruebas);
  // la aplicación arranca en la ventana subxifoidea, en armónica y con la composición espacial (main.ts). Aquí, esa
  // configuración con los ganchos cargados y la apnea pedida (535), que fija la fase: medida como el banco (decisiones 52 y 58).
  // Con SwiftShader (local, 27-09): hígado mediana 91, desviación 15,1; luz 7.
  budget(120_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
  await withinFrames(page, 2, 'HUD en armónica', contains(page, '#hud-tr', 'THI 3,5 MHz'));
  expect(await page.evaluate(() => window.__vexusTest!.sim().displayed.bmode.compound)).toBe(true);
  await withinFrames(page, 20, 'la tarjeta subxifoidea resaltada', async () => {
    const cur = await page
      .locator('.win-card[aria-current="true"]')
      .evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.window));
    return (cur.length === 1 && cur[0] === 'subxiphoid') || `resaltadas: ${JSON.stringify(cur)}`;
  });
  const s = await page.evaluate(() => {
    const T = window.__vexusTest!;
    const sim = T.sim();
    // sin `startPoint`: la pose en que arrancó la aplicación; `compound: true` es el conmutador tal como está
    const f = T.fidelity({ compound: sim.bmode.compound, display: true });
    return { harmonic: sim.bmode.harmonic, compound: sim.bmode.compound, liver: f.display!.liver, lumen: f.display!.lumen };
  });
  const tag = JSON.stringify(s);
  test.info().annotations.push({ type: 'imagen del usuario', description: tag });
  expect(s.harmonic, tag).toBe(true);
  expect(s.compound, tag).toBe(true);
  // las bandas de la imagen mostrada de las pruebas en fundamental (banco, G4 del compuesto): hígado a media escala con
  // la desviación de un equipo, y la luz de la VCI casi negra
  expect(s.liver.pixels, tag).toBeGreaterThan(1000);
  expect(s.liver.p50, tag).toBeGreaterThan(85);
  expect(s.liver.p50, tag).toBeLessThan(120);
  expect(s.liver.sd, tag).toBeGreaterThanOrEqual(12.5);
  expect(s.liver.sd, tag).toBeLessThanOrEqual(17.5);
  expect(s.lumen.pixels, tag).toBeGreaterThan(500);
  expect(s.lumen.p50, tag).toBeLessThan(30);
  // y el Doppler pulsado se abre desde ahí, con el reloj en marcha
  await page.keyboard.press('p');
  await withinFrames(page, 2, 'HUD con «PW»', contains(page, '#hud-br', 'PW'));
  await clockRuns(page, 'el reloj de la simulación avanza con cuadros completos');
  expect(errors).toEqual([]);
});

test('ventanas (decisión 83): Intro en una tarjeta, mantenida como con el dedo, desliza la sonda hasta su ventana', async ({ page }) => {
  budget(90_000);
  const errors = await bootWithoutErrors(page);
  const card = page.locator('[data-window="epigastric"]');
  const readout = page.getByText(/^φ -?\d+° · z -?\d+,\d cm · acoplamiento/);
  const readoutIs = (want: string, yes: boolean) => async (): Promise<true | string> => {
    const s = (await readout.textContent()) ?? '';
    return s.includes(want) === yes || `lectura «${s}»`;
  };
  // la e2e arranca en la pose por defecto (φ 166°, z 0,8 cm), lejos de la epigástrica (φ 89°, z −3,7 cm); la lectura se
  // escribe con la cadencia de 250 ms del panel
  await withinFrames(page, 20, 'la sonda empieza lejos de la epigástrica', readoutIs('φ 89° · z -3,7 cm', false));
  // el eje corto es la segunda ventana de la cava, el paso abierto al arrancar
  await card.focus();
  // Intro mantenida unos cuadros, como con el dedo (≈ 0,1 s son 6 cuadros a 60 fps): antes cualquier tecla mantenida
  // pasaba por la entrada de la sonda como un gesto manual y cancelaba en el cuadro siguiente el deslizamiento que la
  // tarjeta acababa de pedir. Con SwiftShader un cuadro tarda casi un segundo: se mantiene hasta que el reloj de la
  // simulación avanza medio segundo (dos cuadros al menos, a ≤ 0,25 s por cuadro)
  await page.keyboard.down('Enter');
  const t0 = await simTime(page);
  await withinFrames(
    page,
    40,
    'Intro mantenida medio segundo de simulación',
    async () => (await simTime(page)) > t0 + 0.5 || 'reloj parado',
  );
  await page.keyboard.up('Enter');
  // el deslizamiento acerca la pose con una constante de 0,3 s (`ProbeAnimator`): de 77° de distancia a < 0,2° en
  // ~1,8 s de simulación; se le dan 4, más la cadencia del panel
  await withinSimSeconds(page, 4, 'la sonda llega a la epigástrica', readoutIs('φ 89° · z -3,7 cm', true));
  // llegada: la tarjeta queda resaltada como la ventana en la que está la sonda (su punto y su giro)
  await withinFrames(
    page,
    20,
    'la tarjeta resaltada',
    async () => (await card.getAttribute('aria-current')) === 'true' || 'sin aria-current',
  );
  expect(errors).toEqual([]);
});

test('lo medido a la vista sobre el espectro y el vaso equivocado (decisión 94)', async ({ page }) => {
  // CI observó operaciones GPU de20–46s: plazo operativo de arranque+trabajo, no tolerancia de señal.
  budget(120_000);
  const errors = await bootWithoutErrors(page);
  await requestExpiratoryApnea(page);
  await page.keyboard.press('p');
  // píxeles del trazado de la captura (ámbar, #ffd166) en el espectro: el mapa de grises del espectro no llega a ese tono
  const tracePixels = () =>
    page.evaluate(() => {
      const c = document.getElementById('spectrum') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 180 && d[i + 1] < 235 && d[i + 2] < 150) n++;
      return n;
    });
  // la fila «Suprahepática» con la puerta en el tronco portal: rechazada, con dónde está la puerta
  expect(
    await page.evaluate(() => {
      window.__vexusTest!.goToStartPoint('portalTrunk');
      return window.__vexusTest!.placeGate(['pvTrunk']);
    }),
  ).toBe(true);
  await frames(page);
  await page.evaluate(() => window.__vexusTest!.advance(8));
  const wrong = await measurePw(page, 'hepatic');
  expect(wrong.said).toContain('vaso equivocado, la puerta está en la porta');
  expect(wrong.saved).toBe(false);
  await expect(page.locator('.result')).not.toContainText(/Suprahepática|VSH/);
  await expect(page.locator('[data-step="hepatic"] .step-value')).toBeEmpty();
  // el paso de la porta sobre el mismo vaso sí mide, y su traza queda dibujada sobre el espectro congelado
  await frames(page);
  await page.evaluate(() => window.__vexusTest!.advance(8));
  await measurePw(page, 'portal');
  // La PF visible conserva un decimal con coma (272); no vuelve al entero que podía cruzar un umbral.
  await expect(page.locator('.result')).toContainText(/Porta: PF \d+,\d %[\s\S]*Medianas · máx \d+\.\d · mín \d+\.\d cm\/s/);
  await withinFrames(page, 3, 'traza de captura >30 píxeles', async () => {
    const n = await tracePixels();
    return n > 30 || `traza: ${n} píxeles`;
  });
  expect(errors).toEqual([]);
});

test('modos por teclado, «Medir» y una toma rechazada que no borra la buena', async ({ page }) => {
  budget(180_000);
  // ?docente: al final se abre la pestaña Docente (en producción la casilla solo aparece así)
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028&docente=1');
  // Técnica del operador: apnea espiratoria (pestaña Adquirir) antes de medir la suprahepática
  await requestExpiratoryApnea(page);
  await page.keyboard.press('p');
  await expect(page.locator('#mode-pw')).toHaveClass(/active/);
  // el HUD se escribe en cada cuadro
  await withinFrames(page, 2, 'HUD con «PW»', contains(page, '#hud-br', 'PW'));
  const capture = async () => {
    const { said, saved } = await measurePw(page, 'hepatic');
    // La adquisición que falló sigue entera en el espectro y se adjunta sin repetirla.
    if (said.includes('la onda cambia entre latidos')) {
      const body = await page.evaluate(() => {
        const sim = window.__vexusTest!.sim();
        const t = sim.physiology.clock.t;
        return JSON.stringify({
          t,
          patient: sim.patient,
          pose: sim.pose,
          frame: sim.frame,
          equipment: sim.equipment,
          sample: sim.sample,
          gateInfo: sim.gateInfo,
          composition: sim.sampleVolume.lastComposition,
          gateTrack: sim.gateTrack,
          beats: sim.physiology.rhythm.beatsBetween(t - 7, t),
          f0Hz: sim.transducer.f0Doppler,
          fftSize: sim.spectral.fftSize,
          columns: sim.spectral.columns.map((column) => ({ ...column, powerDb: Array.from(column.powerDb) })),
        });
      });
      await test.info().attach('hepatic-inconsistent-acquisition', { body, contentType: 'application/json' });
    }
    return { said, saved };
  };
  // Ventana intercostal (la del protocolo) y la puerta sobre la suprahepática en un punto sin
  // sombras (técnica del operador); 7 s de espectro sin renderizar (`advance`: tiempo de simulación, no de reloj).
  // Antes la puerta caía en la sombra de la cortina pulmonar y se «medía» el ruido; ahora sería no medible. Medido con
  // GPU: banda 28 dB sobre el suelo (desde la pose inicial la VSH queda a 11 cm con −32 dB y solo 15 dB de banda).
  expect(
    await page.evaluate(() => {
      window.__vexusTest!.goToStartPoint('intercostal');
      return window.__vexusTest!.placeGate(['hvRight', 'hvMiddle']);
    }),
  ).toBe(true);
  await frames(page);
  await page.evaluate(() => window.__vexusTest!.advance(7));
  await expect(page.locator('.result')).not.toContainText(/Suprahepática|VSH/);
  await expect(page.locator('[data-step="hepatic"] .step-value')).toBeEmpty();
  const taken = await capture();
  expect(taken.said).toMatch(/^S -?\d+,\d · D -?\d+,\d/);
  expect(taken.saved).toBe(true);
  // Un valor numérico con el visto bueno de la calidad: una fila vacía o «no medible» no pasan
  const good = /Suprahepática: .*S -?\d+\.\d · D -?\d+\.\d/;
  await expect(page.locator('.result')).toContainText(good);
  const step = page.locator('[data-step="hepatic"] .step-value');
  await expect(step).not.toHaveText('');
  const pattern = await step.innerText();
  // Sin contacto no hay flujo en la puerta: la toma es no medible, con el motivo, y no sustituye a la guardada
  await page.locator('#pw-repeat').click();
  await page.evaluate(() => window.__vexusTest!.liftProbe(10));
  await frames(page);
  await page.evaluate(() => window.__vexusTest!.advance(7));
  const rejected = await capture();
  expect(rejected.said).toContain('no hay flujo en la puerta');
  expect(rejected.saved).toBe(false);
  await expect(page.locator('.result')).toContainText(good);
  await expect(step).toHaveText(pattern);
  // Docente: el panel de depuración existe y se actualiza, y con más de 8 s de simulación (los dos `advance` de 7 s)
  // muestra la verdad fisiológica de los últimos 6 s con su grado. Antes la prueba lo daba por «inalcanzable con
  // SwiftShader»: el reloj de la simulación no depende de los fps.
  // `force`: con render por software el hilo principal no deja al elemento «estable».
  await page.locator('#debug-toggle').check({ force: true });
  await page.getByRole('tab', { name: 'Docente' }).click({ force: true });
  expect(await simTime(page)).toBeGreaterThan(8);
  await page.getByRole('button', { name: 'Verdad fisiológica', exact: true }).click({ force: true });
  await withinFrames(
    page,
    20,
    'panel docente con el reloj y la verdad',
    contains(page, '.debug', /t [\d.]+ s · latido[\s\S]*VERDAD FISIOLÓGICA \(últimos 6 s\)[\s\S]*Grado C de referencia: /),
  );
  await expect(page.locator('.debug')).toBeVisible();
  expect(errors).toEqual([]);
});

test('sobrevive a la pérdida del contexto WebGL: avisa, se recupera y el reloj sigue (s0028)', async ({ page }) => {
  // la recuperación vuelve a compilar todos los programas: dos arranques
  budget(60_000, 2);
  // sin abrir Ajustes: la imagen no debe estar cambiando de tamaño cuando se pierde el contexto
  const errors = await bootWithoutErrors(page, '?e2e=1', { desk: false });
  // la pérdida provocada queda en el registro de errores de la aplicación, como debe
  expectLoggedErrors(page, [/^gpu: contexto WebGL perdido$/]);
  await page.evaluate(() => {
    const gl = (document.getElementById('gl') as HTMLCanvasElement).getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    (window as unknown as { __lc: WEBGL_lose_context }).__lc = ext;
    ext.loseContext();
  });
  // el evento de pérdida llega del proceso de la GPU, sin cuadros de por medio; el aviso se anuncia
  await expect(page.locator('.banner[role="alert"]')).toContainText('Contexto GPU perdido', { timeout: 30_000 });
  await page.evaluate(() => (window as unknown as { __lc: WEBGL_lose_context }).__lc.restoreContext());
  // recompila los programas, como al arrancar
  await expect(page.locator('.banner')).toHaveCount(0, { timeout: BOOT_MS });
  await clockRuns(page, 'el reloj sigue, con cuadros completos, tras recuperar el contexto');
  expect(errors).toEqual([]);
});

test('el navegador 3D sobrevive a la pérdida de su contexto WebGL: la registra y vuelve a dibujarse sin tocar nada', async ({ page }) => {
  // la restauración vuelve a compilar los programas de three y a subir la anatomía: dos arranques
  budget(60_000, 2);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  expectLoggedErrors(page, [/^navegador3d: contexto WebGL 3D perdido$/]);
  // el bucle solo pone valla en el contexto 3D cuando este envió un dibujo (`renderRevision`)
  const navFences = () => page.evaluate(() => window.gpuProgress?.find((row) => row.canvas === 'nav3d')?.fences ?? 0);
  await expect.poll(navFences, { timeout: BOOT_MS }).toBeGreaterThan(0);
  const notice = page.locator('#nav3d').getByRole('alert');
  const layers = page.locator('#nav-layers');
  await layers.focus();
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('#nav3d canvas')!.getContext('webgl2')!;
    const ext = gl.getExtension('WEBGL_lose_context')!;
    (window as unknown as { __lc3d: WEBGL_lose_context }).__lc3d = ext;
    ext.loseContext();
  });
  await expect
    .poll(() => page.evaluate(() => window.__vexusTest!.loggedErrors()), { timeout: 30_000 })
    .toContain('navegador3d: contexto WebGL 3D perdido');
  await expect(page.locator('#nav3d canvas')).toBeHidden();
  await expect(notice).toHaveText('Recuperando 3D…');
  await expect(notice).toBeVisible();
  await expect(layers).toBeFocused();
  const lost = await navFences();
  await page.evaluate(() => (window as unknown as { __lc3d: WEBGL_lose_context }).__lc3d.restoreContext());
  // sin interacción: la restauración marca la escena estática y el bucle la vuelve a enviar
  await expect.poll(navFences, { timeout: BOOT_MS }).toBeGreaterThan(lost);
  await expect(page.locator('#nav3d canvas')).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect(layers).toBeFocused();
  await test.info().attach('navegador-3d-restaurado', { body: await page.locator('#nav3d canvas').screenshot(), contentType: 'image/png' });
  await clockRuns(page, 'el reloj sigue tras recuperar el contexto 3D');
  expect(errors).toEqual([]);
});

test('el speckle del parénquima hepático tiene la estadística del hígado: casi de Rayleigh, con la cola de sus dispersores fuertes', async ({
  page,
}) => {
  // Guarda de fidelidad de imagen: la envolvente de un speckle plenamente desarrollado tiene SNR = 1,91. El hígado es algo
  // pre-Rayleigh a propósito (sus dispersores fuertes y la densidad de 4 mm, decisión 89): con GPU real, 1,68–1,97 en las diez
  // ventanas que lo ven y 1,78–1,97 en estas tres. Detectar intensidad (≈ 1,0), sumar magnitudes antes del haz (≈ 9) o suavizar
  // la envolvente (≈ 3) salen de la banda (src/validation/speckle.test.ts).
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  for (const startPoint of ['epigastric', 'flank', 'portalSubcostal'] as const) {
    // guarda de una mirada (decisión 58): compuesto apagado
    const s = await page.evaluate((id) => window.__vexusTest!.speckle({ startPoint: id, compound: false }), startPoint);
    const tag = `${startPoint}: ${JSON.stringify(s)}`;
    expect(s.patches, tag).toBeGreaterThan(80);
    expect(s.snr, tag).toBeGreaterThan(1.5);
    expect(s.snr, tag).toBeLessThan(2.1);
  }
  expect(errors).toEqual([]);
});

test('foco (decisión 84): la banda del foco es algo más clara y se mueve con el deslizador', async ({ page }) => {
  // La intensidad de la emisión en el eje culmina en el foco (`focalGain`, con la potencia emitida fija y la referencia
  // en el foco del preajuste): con el foco somero se aclara el hígado somero y se oscurece el hondo, y al revés.
  // Subxifoidea abanicada 25° hacia la derecha: hígado puro de 2 a 18 cm (el que hay a 14–18 cm no se ve desde ninguna
  // ventana sin abanicar, salvo la portal subcostal). Fundamental y una mirada. Con GPU real, gris a 20–60 / 100–140 /
  // 140–180 mm: 113 / 85 / 77 con el foco a 50 mm y 95 / 96 / 94 a 140 mm.
  budget(300_000);
  const errors = await bootWithoutErrors(page);
  const bandsAt = (focusMm: number) =>
    page.evaluate((f) => {
      window.__vexusTest!.setFocus(f);
      const s = window.__vexusTest!.fidelity({ startPoint: 'subxiphoid', pose: { tiltDeg: -25 }, display: true, compound: false });
      return s.display!.liverBands.map((b) => ({ r0: b.r0, p50: b.p50, pixels: b.pixels }));
    }, focusMm);
  const shallowFocus = await bandsAt(50);
  const deepFocus = await bandsAt(140);
  await page.evaluate(() => window.__vexusTest!.setFocus(90));
  const tag = JSON.stringify({ shallowFocus, deepFocus });
  const band = (bands: typeof shallowFocus, r0: number) => bands.find((b) => b.r0 === r0 && b.pixels >= 300);
  for (const bands of [shallowFocus, deepFocus]) {
    expect(band(bands, 20), tag).toBeTruthy();
    expect(band(bands, 140), tag).toBeTruthy();
  }
  // modelo: +4,9 dB a 40 mm con el foco a 50 frente a 140 mm, y +4,6 dB a 160 mm al revés
  expect(band(shallowFocus, 20)!.p50 - band(deepFocus, 20)!.p50, tag).toBeGreaterThanOrEqual(8);
  expect(band(deepFocus, 140)!.p50 - band(shallowFocus, 140)!.p50, tag).toBeGreaterThanOrEqual(8);
  expect(errors).toEqual([]);
});

test('las normales de la GPU coinciden con el gradiente de la distancia de TS en las caras que dan brillo', async ({ page }) => {
  // El eco de una cara lisa depende de la incidencia sobre su normal (decisión 57). Dos comparaciones por vista, en los
  // puntos del plano a 0,02–0,4 mm de una cara que la GPU y la CPU clasifican igual:
  //  - `faceNormals`: la normal que usa el eco (`faceGradient` de la GPU) frente al gradiente numérico de `faceSdf`, y el
  //    error relativo de su norma (con ella el eco pasa ifd a distancia por la normal). En tubos, cápsula hepática y
  //    vesícula es el mismo cálculo. El pulmón bajo la cúpula (decisión 362) y el riñón llevan a propósito una normal
  //    promediada en unos milímetros, que sigue al gradiente solo en la mediana (0,96–1,00);
  //  - `corticalSamples`: en las caras de órgano, la misma normal y norma que su gemelo de TS (`scene.faceGradient`).
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  // apnea espiratoria: los planos cortan la anatomía en la misma posición que el gemelo de TS
  await requestExpiratoryApnea(page);
  const views = [
    { startPoint: 'subxiphoid' },
    { startPoint: 'intercostal' },
    { startPoint: 'flank' },
    { startPoint: 'renal' },
    // la vesícula no corta ningún plano de partida: portal abanicada 18°
    { startPoint: 'portal', pose: { tiltDeg: 18 } },
  ] as const;
  // límites de p01, p50 y p95 del error de la norma. La de la cápsula hepática sale de un campo interpolado por el filtro de
  // texturas: 0,09–0,12, que en su eco son centésimas de milímetro
  const exact = { p01: 0.98, p50: 0.99, norm: 0.01 };
  const smoothed = { p01: -1, p50: 0.9, norm: Infinity };
  const limits = {
    // (en las uniones de tubos la normal salta: p05 en lugar de p01)
    tube: { ...exact, p01: -1 },
    tubeIvcBody: { ...exact, p01: -1 },
    liverSurface: { ...exact, norm: 0.15 },
    gallbladder: exact,
    dome: smoothed,
    kidneyOuter: smoothed,
  };
  const twinFaces = [Interface.DiaphragmLiver, Interface.RenalCapsule, Interface.Pericardium, Interface.GallbladderLumen];
  const seen = new Map<string, number>();
  for (const view of views) {
    const r = await page.evaluate((v) => window.__vexusTest!.faceNormals(v), view);
    for (const row of Object.keys(limits) as (keyof typeof limits)[]) {
      const f = r[row];
      const tag = `${row} ${JSON.stringify(view)}: ${JSON.stringify(f)}`;
      // la GPU y la CPU clasifican igual los puntos de la banda (si no, la comparación sería vacía)
      expect(f.mismatched, tag).toBeLessThanOrEqual(0.05 * (f.points + f.mismatched));
      if (f.points < 50) continue;
      test.info().annotations.push({
        type: `normales · ${row}`,
        description: `${JSON.stringify(view)}: ${f.points} puntos, p01 ${f.p01.toFixed(3)}, p05 ${f.p05.toFixed(3)}, p50 ${f.p50.toFixed(4)}, < 0,98 en ${(100 * f.below098).toFixed(1)} %, norma p95 ${f.normErrP95.toExponential(1)} máx ${f.normErrMax.toExponential(1)}; peor ${f.worst}`,
      });
      seen.set(row, (seen.get(row) ?? 0) + 1);
      expect(f.p50, tag).toBeGreaterThanOrEqual(limits[row].p50);
      expect(f.p01, tag).toBeGreaterThanOrEqual(limits[row].p01);
      if (row === 'tube' || row === 'tubeIvcBody') expect(f.p05, tag).toBeGreaterThanOrEqual(0.99);
      expect(f.normErrP95, tag).toBeLessThanOrEqual(limits[row].norm);
    }
    const rows = await page.evaluate((faces) => {
      const T = window.__vexusTest!;
      const sim = T.sim();
      const { halfSector, lines, curvatureRadius } = sim.transducer;
      const { axial, lateral, curvatureCenter } = sim.frame;
      const points = [];
      for (let line = 0; line < lines; line += 3) {
        const th = halfSector * ((2 * line + 1) / lines - 1);
        for (let r = 0.1; r < sim.bmode.depthMm; r += 0.25) {
          const at = (k: number) => curvatureCenter[k] + (curvatureRadius + r) * (axial[k] * Math.cos(th) + lateral[k] * Math.sin(th));
          const c = sim.anatomy.classifyWorld([at(0), at(1), at(2)], sim.sample);
          if (faces.includes(c.interface) && c.interfaceDistance > 0.02 && c.interfaceDistance < 0.4) points.push(c.material);
        }
      }
      return T.corticalSamples(points).rows;
    }, twinFaces);
    for (const face of twinFaces) {
      const all = rows.filter((c) => c[1] === Number(face));
      const same = all.filter((c) => c[7] === c[0] && c[8] === c[1]);
      if (same.length < 20) continue;
      const dots = same.map((c) => c[3] * c[10] + c[4] * c[11] + c[5] * c[12]).sort((a, b) => a - b);
      const norms = same.map((c) => Math.abs(c[13] / c[6] - 1)).sort((a, b) => a - b);
      const name = `gemelo ${Interface[face]}`;
      const tag = `${name} ${JSON.stringify(view)}: ${same.length} de ${all.length} puntos, mínimo ${dots[0]}, norma máx ${norms.at(-1)}`;
      seen.set(name, (seen.get(name) ?? 0) + 1);
      expect(same.length, tag).toBeGreaterThanOrEqual(0.95 * all.length);
      expect(dots[Math.floor(0.01 * dots.length)], tag).toBeGreaterThanOrEqual(0.99);
      expect(norms[Math.floor(0.95 * norms.length)], tag).toBeLessThanOrEqual(0.01);
    }
  }
  // cada cara con brillo se comprobó en al menos una vista (la prueba no puede pasar vacía)
  for (const face of [...Object.keys(limits), ...twinFaces.map((f) => `gemelo ${Interface[f]}`)])
    expect(seen.get(face) ?? 0, `${face} sin vista con puntos suficientes`).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('ecos de interfaz: paredes y cápsula brillan y el espejo diafragmático no deja costura', async ({ page }) => {
  // Decisión 57: una pose por vista y solo los tramos que se llenan (≥ 10 registros; el diafragma, ≥ 5). Con GPU real la cápsula
  // da 1,75–2,00 a 0–20° y el peritoneo, 1,58–1,93 (el banco mide como `peritoneum` la cápsula bajo la pared, con la grasa
  // preperitoneal y el peritoneo parietal a 0,7 mm), con techo para que no se blanquee; el espejo queda a ≤ 0,01 mm de la pleura.
  budget(300_000);
  const errors = await bootWithoutErrors(page);
  await requestExpiratoryApnea(page);
  const seen = { peritoneum: 0, diaphragm: 0, lumen: 0 };
  // paredes de vaso casi perpendiculares (< 15°): +14 dB con GPU real; sin eco de interfaz, el moteado solo da ~4 dB
  const tubePeaks: number[] = [];
  // la portal ve el hígado bajo la cúpula, con el pulmón encima
  for (const view of [
    { startPoint: 'subxiphoid' },
    { startPoint: 'intercostal' },
    { startPoint: 'flank' },
    { startPoint: 'portal' },
  ] as const) {
    const s = await page.evaluate((v) => window.__vexusTest!.fidelity({ ...v, display: true, samples: true, compound: false }), view);
    const d = s.display!;
    const tag = `${JSON.stringify(view)}: ${JSON.stringify({ lumen: d.lumen, capsule: d.capsule, peritoneum: d.peritoneum, walls: d.wallSystems, diaphragm: d.diaphragm, saturated: d.faceSaturated })}`;
    // la imagen sigue en su sitio: hígado a media escala y el centro de la luz casi negro
    expect(d.liver.p50, tag).toBeGreaterThan(85);
    expect(d.liver.p50, tag).toBeLessThan(120);
    // (la luz es la de VCI, suprahepáticas y porta con toda la rodaja en sangre, decisión 62)
    if (d.lumen.pixels >= 50) {
      seen.lumen++;
      expect(d.lumen.p50, tag).toBeLessThan(30);
    }
    // ninguna cara de órgano se blanquea (el diafragma, Morison y la vesícula son las más reflectantes). En la subxifoidea el haz
    // llega perpendicular a la cúpula y a la línea pleural, que satura en su centro: 0,16 de los píxeles a ≤ 1 mm desde que la
    // línea se dibuja entera (decisión 573; eran 0,09 con la línea cortada en tramos). El eco propio del diafragma sigue en 0
    const limits = { diaphragm: view.startPoint === 'subxiphoid' ? 0.2 : 0.02, morison: 0.02, gallbladder: 0.02 };
    for (const face of ['diaphragm', 'morison', 'gallbladder'] as const)
      if (Number.isFinite(d.faceSaturated[face])) expect(d.faceSaturated[face], tag).toBeLessThanOrEqual(limits[face]);
    // el eco propio del diafragma, sin la pleura que tiene detrás: 0 en las cuatro vistas
    if (Number.isFinite(d.diaphragmSaturated)) expect(d.diaphragmSaturated, tag).toBeLessThanOrEqual(0.02);
    // La cápsula anterior bajo la grasa preperitoneal es una línea discreta desde la 589 (era una franja blanca, ≥ 1,4):
    // sigue por encima de su entorno, sin exigirle el brillo de antes.
    const capsule = d.capsule[0];
    if (capsule.walls >= 10) expect(capsule.ratio, tag).toBeGreaterThanOrEqual(1.25);
    const peritoneum = d.peritoneum[0];
    if (peritoneum.walls >= 10) {
      seen.peritoneum++;
      expect(peritoneum.ratio, tag).toBeGreaterThanOrEqual(1.25); // la misma línea discreta, vista desde la pared (589)
      expect(peritoneum.ratio, tag).toBeLessThanOrEqual(2.4);
    }
    for (const r of s.faceSamples ?? [])
      if ((r.kind === 'ivc' || r.kind === 'hepaticVein' || r.kind === 'portal') && r.incidenceDeg < 15 && Number.isFinite(r.peakDb))
        tubePeaks.push(r.peakDb);
    for (const bin of d.diaphragm.filter((b) => b.walls >= 5)) {
      seen.diaphragm++;
      // ≤ 2 % de costuras; hasta dos en un tramo de ≥ 15 registros, por un valle del moteado del espejo justo tras la línea. La
      // guarda directa de la costura de verdad (el espejo dentro del pulmón) es su desfase, abajo
      const seams = Math.round(bin.seamFraction * bin.walls);
      expect(seams, tag).toBeLessThanOrEqual(bin.walls >= 15 ? Math.max(2, Math.floor(0.02 * bin.walls)) : Math.floor(0.02 * bin.walls));
      // el desfase del espejo sobre el suelo del banco (su emulación en CPU del espejo de la GPU): a incidencia rasante la
      // referencia del banco toma otro cruce y los dos valen lo mismo
      expect(bin.mirrorOffsetMm - bin.mirrorFloorMm, tag).toBeLessThanOrEqual(0.05);
    }
  }
  // La vesícula no corta ninguna de las cuatro vistas: aquí sí (0,014–0,017; con su eco 30 dB más alto, 0,30). Sin vesícula da NaN y falla.
  const gallbladder = await page.evaluate(
    () =>
      window.__vexusTest!.fidelity({ startPoint: 'portal', pose: { tiltDeg: 18 }, display: true, compound: false }).display!.faceSaturated
        .gallbladder,
  );
  expect(gallbladder, 'saturación junto a la vesícula').toBeLessThanOrEqual(0.05);
  // la prueba no puede pasar vacía: la línea del peritoneo, la luz y el diafragma se midieron
  expect(seen.peritoneum).toBeGreaterThan(0);
  expect(seen.lumen).toBeGreaterThanOrEqual(2);
  const sorted = [...tubePeaks].sort((a, b) => a - b);
  expect(sorted.length, JSON.stringify(sorted)).toBeGreaterThanOrEqual(5);
  expect(sorted[Math.floor(sorted.length / 2)], JSON.stringify(sorted)).toBeGreaterThanOrEqual(8);
  expect(seen.diaphragm).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('cara del pulmón: la línea pleural brilla y bajo ella hay neblina, ni un rectángulo negro ni un duplicado', async ({ page }) => {
  // El pulmón cuya cara no hace espejo (decisión 547): una línea lisa donde empieza y, debajo, la sombra sucia del gas. Dos vistas
  // de una mirada: el pulmón sobre el diafragma en la subxifoidea, a 12–13 cm (58 líneas), y el que baja a 3–4 cm de la piel en la
  // intercostal en apnea inspiratoria (17). El cruce con el pulmón sale de la CPU; el brillo, de la imagen mostrada. Con GPU real la
  // línea da 255 y 242 de gris (127 y 75 sin ella; 147 y 140 con la cara a tramos del gas intestinal) y la neblina, 71 y 68 (15 y 0
  // sin la sombra sucia). Las réplicas (líneas A) y el apagado de la neblina con la profundidad se miden en `pleuralFace.spec.ts` (decisión 575).
  budget(300_000);
  const errors = await bootWithoutErrors(page);
  const lungFace = (startPoint: 'subxiphoid' | 'intercostal', respiration: 'apnea-expiratory' | 'apnea-inspiratory') =>
    page.evaluate(
      ({ startPoint, respiration, lung }) => {
        const T = window.__vexusTest!;
        const sim = T.sim();
        sim.patient.respiratoryPattern = respiration;
        const held = +(respiration === 'apnea-inspiratory');
        for (let i = 0; i < 99 && sim.sample.resp.volume !== held; i++) sim.advance(0.05);
        T.setCompound(false);
        T.goToStartPoint(startPoint);
        // la persistencia deja < 1 % de la vista anterior
        for (let i = 0; i < 5; i++) sim.render();
        const depth = sim.bmode.depthMm;
        const g = sim.renderer.readSegments(depth);
        const env = sim.renderer.readEnvelope();
        const img = sim.renderer.readDisplay();
        const { apexX, apexY, scale } = sim.renderer.display;
        const { halfSector, lines, curvatureRadius } = sim.transducer;
        const { axial, lateral, curvatureCenter } = sim.frame;
        const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
        const found: { above: number; line: number; haze: number; decayDb: number }[] = [];
        for (let line = 0; line < lines; line++) {
          const seg = g.hitGasSeg![line];
          const bone = g.hitBoneSeg![line];
          // primero el gas, sin hueso delante; con espejo, solo al inspirar, cuando el haz reflejado saldría por la piel (565)
          if (seg < 0 || (g.mirrorSeg[line] >= 0 && !held) || (bone >= 0 && bone < seg)) continue;
          const th = halfSector * ((2 * line + 1) / lines - 1);
          const at = (r: number, k: number) =>
            curvatureCenter[k] + (curvatureRadius + r) * (axial[k] * Math.cos(th) + lateral[k] * Math.sin(th));
          const cls = (r: number) => sim.anatomy.classifyWorld([at(r, 0), at(r, 1), at(r, 2)], sim.sample);
          let lo = (seg - 0.5) * g.stepMm;
          let D = (seg + 0.5) * g.stepMm;
          if (cls(D).tissue !== lung || D + 45 > depth) continue;
          for (let i = 0; i < 12; i++) {
            const mid = (lo + D) / 2;
            if (cls(mid).tissue === lung) D = mid;
            else lo = mid;
          }
          // la cara se apaga cuando el haz la roza: solo a ≤ 53° de su normal
          const gap = (r: number) => sim.scene.person.cpu.regional!.s0028SourceValue(cls(r).material, 'lung').d;
          if ((gap(D - 2) - gap(D)) / 2 < 0.6) continue;
          const grey = (a: number, b: number) => {
            const out: number[] = [];
            for (let r = D + a; r <= D + b; r += 0.2) {
              const rho = (curvatureRadius + r) * scale;
              out.push(img.gray[Math.round(apexY + Math.cos(th) * rho) * img.width + Math.round(apexX - Math.sin(th) * rho)]);
            }
            return out;
          };
          const medianDb = (a: number, b: number) => {
            const out: number[] = [];
            for (let q = Math.round(((D + a) / depth) * env.samples); q < Math.min(env.samples, ((D + b) / depth) * env.samples); q++)
              out.push(20 * Math.log10(Math.max(env.data[q * env.lines + line], 1e-9)));
            return median(out);
          };
          found.push({
            above: median(grey(-8, -2)),
            line: Math.max(...grey(-1.5, 1.5)),
            haze: median(grey(4, 12)),
            decayDb: medianDb(4, 12) - medianDb(25, 45),
          });
        }
        const of = (k: 'above' | 'line' | 'haze' | 'decayDb') => (found.length ? median(found.map((f) => f[k])) : Number.NaN);
        return {
          lines: found.length,
          continuous: found.filter((f) => f.line > f.above + 40).length / found.length,
          above: of('above'),
          line: of('line'),
          haze: of('haze'),
          decayDb: of('decayDb'),
        };
      },
      { startPoint, respiration, lung: Tissue.Lung },
    );
  for (const [startPoint, respiration, lines] of [
    ['subxiphoid', 'apnea-expiratory', 30],
    ['intercostal', 'apnea-inspiratory', 8],
  ] as const) {
    const s = await lungFace(startPoint, respiration);
    const tag = `${startPoint} ${respiration}: ${JSON.stringify(s)}`;
    // el pulmón está a la vista
    expect(s.lines, tag).toBeGreaterThan(lines);
    // la línea pleural, casi blanca y continua: destaca sobre el tejido de encima en casi todas las líneas
    expect(s.line, tag).toBeGreaterThanOrEqual(200);
    expect(s.continuous, tag).toBeGreaterThanOrEqual(0.8);
    // bajo ella, neblina gris que se apaga con la profundidad: ni negro ni el gris del tejido repetido (≈ 145)
    expect(s.haze, tag).toBeGreaterThanOrEqual(40);
    expect(s.haze, tag).toBeLessThanOrEqual(110);
    expect(s.decayDb, tag).toBeGreaterThan(2);
  }
  expect(errors).toEqual([]);
});

test('pared (decisión 62): líneas brillantes, grasa hipoecoica con septos, músculo con estrías, cortical costal y sus normales', async ({
  page,
}) => {
  // Una mirada en tres vistas de partida. De las definiciones del banco (`display.wall`), con GPU real: la grasa a 0,73–0,77 del
  // hígado, septos +5,2–5,8 dB, las líneas a incidencia normal a +6–10 dB del hígado, sin picos saturados, y la cortical del flanco
  // a +36 dB. Las líneas y las estrías se miden aquí: el banco cuenta como línea cualquier escalón entre capas (da 2–3 también sin
  // el eco de las caras) y no conoce la carta de las estrías de esta persona. La fascia profunda y el peritoneo, el pico sobre lo
  // que tienen a 1–3 mm: 18–22 dB, y 6–8 sin eco. Las estrías, la dispersión del brillo dentro del músculo (p90 − p50): 9,7 y
  // 12,7 dB, y 6,8 el moteado solo.
  budget(300_000);
  const errors = await bootWithoutErrors(page);
  await requestExpiratoryApnea(page);
  for (const startPoint of ['subxiphoid', 'epigastric', 'flank'] as const) {
    const s = await page.evaluate((id) => window.__vexusTest!.fidelity({ startPoint: id, display: true, compound: false }), startPoint);
    const w = s.display!.wall;
    const tag = `${startPoint}: ${JSON.stringify({ ...w, profileDb: undefined })}`;
    expect(w.profileLines, tag).toBeGreaterThanOrEqual(5);
    expect(w.fatToLiver, tag).toBeLessThan(0.95);
    expect(w.septumDb, tag).toBeGreaterThan(2);
    // las líneas no se blanquean: bajo la pleura y la cortical, que son las más brillantes (W7)
    expect(w.lineSaturated, tag).toBeLessThanOrEqual(0.035);
    expect(w.lineLevelDb, tag).toBeLessThanOrEqual(16);
    const layers = await page.evaluate(
      ({ muscle, faces }) => {
        const T = window.__vexusTest!;
        const sim = T.sim();
        T.setCompound(false);
        sim.render();
        const env = sim.renderer.readEnvelope();
        const step = sim.bmode.depthMm / env.samples;
        const { halfSector, lines, curvatureRadius } = sim.transducer;
        const { axial, lateral, curvatureCenter } = sim.frame;
        const quantile = (a: number[], q: number) => a.sort((x, y) => x - y)[Math.floor(q * a.length)];
        const inMuscle: number[] = [];
        const peaks: number[][] = faces.map(() => []);
        for (let line = 20; line < lines - 20; line += 2) {
          const th = halfSector * ((2 * line + 1) / lines - 1);
          const dB = (from: number, to: number) => {
            const out: number[] = [];
            for (let q = Math.max(0, from); q <= to; q++) out.push(20 * Math.log10(Math.max(env.data[q * env.lines + line], 1e-9)));
            return out;
          };
          // la muestra más cercana a cada cara
          const nearest = faces.map(() => ({ mm: 0.12, q: -1 }));
          for (let q = 0; q < 45 / step; q++) {
            const rho = curvatureRadius + (q + 0.5) * step;
            const at = (k: number) => curvatureCenter[k] + rho * (axial[k] * Math.cos(th) + lateral[k] * Math.sin(th));
            const c = sim.anatomy.classifyWorld([at(0), at(1), at(2)], sim.sample);
            if (c.tissue === muscle && c.interfaceDistance > 1) inMuscle.push(...dB(q, q));
            const f = nearest[faces.indexOf(c.interface)];
            if (f && c.interfaceDistance < f.mm) Object.assign(f, { mm: c.interfaceDistance, q });
          }
          const near = Math.round(0.5 / step);
          const [inner, outer] = [Math.round(1 / step), Math.round(3 / step)];
          nearest.forEach(({ q }, i) => {
            if (q < 0) return;
            const around = quantile([...dB(q - outer, q - inner), ...dB(q + inner, q + outer)], 0.5);
            peaks[i].push(Math.max(...dB(q - near, q + near)) - around);
          });
        }
        return {
          muscle: inMuscle.length,
          striationDb: quantile(inMuscle, 0.9) - quantile(inMuscle, 0.5),
          faceLines: peaks.map((p) => p.length),
          faceDb: peaks.map((p) => quantile(p, 0.5)),
        };
      },
      { muscle: Tissue.Muscle, faces: [Interface.DeepFascia, Interface.Peritoneum] },
    );
    const ltag = `${startPoint} capas: ${JSON.stringify(layers)}`;
    for (const i of [0, 1]) {
      expect(layers.faceLines[i], ltag).toBeGreaterThan(30);
      // El peritoneo apoyado en el hígado comparte la línea discreta de la cápsula (589): 8 dB. La fascia profunda, 13.
      expect(layers.faceDb[i], ltag).toBeGreaterThan(i === 1 ? 8 : 13);
    }
    if (startPoint === 'flank') {
      // la cortical, donde las costillas cruzan el plano bajo la sonda (W4)
      expect(w.ribLines, tag).toBeGreaterThanOrEqual(20);
      expect(w.ribPeakDb, tag).toBeGreaterThanOrEqual(20);
    } else {
      // (en el flanco las costillas ensanchan la distribución por sí solas)
      expect(layers.muscle, ltag).toBeGreaterThan(500);
      expect(layers.striationDb, ltag).toBeGreaterThan(8.3);
    }
    // las caras de la pared y de las costillas: la misma cara, normal y norma del gradiente en la GPU que en TS
    const n = await page.evaluate((id) => window.__vexusTest!.wallNormals({ startPoint: id }), startPoint);
    const ntag = `${startPoint} normales: ${JSON.stringify(n)}`;
    expect(n.points, ntag).toBeGreaterThan(300);
    expect(n.mismatched / (n.points + n.mismatched), ntag).toBeLessThan(0.01);
    expect(n.p05, ntag).toBeGreaterThan(0.98);
    expect(n.normErrP95, ntag).toBeLessThan(0.01);
  }
  expect(errors).toEqual([]);
});

test('la pasada A en cuatro etapas da la misma transmisión de un solo rayo que el modelo de CPU; la de la imagen, la de sus gemelos', async ({
  page,
}) => {
  // Decisión 54: impactos por línea, segmentos y suma acumulada reproducen `rayAttenuationDb` en los mismos puntos (las líneas con
  // espejo no: la CPU no sigue el rayo reflejado), a ≤ 0,0001 dB. Cada línea se compara hasta su primer segmento ambiguo (otro
  // tejido a ±0,02 mm). El rayo único, en ventanas que no cruzan el estómago ni el colon: su contenido se atenúa más en la GPU
  // (`S0028_TISSUE_LOOK`) que en la tabla de la CPU. Los gemelos de la imagen parten de los segmentos de la GPU y valen en todas.
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  for (const [startPoint, singleRay] of [
    ['subxiphoid', true],
    ['renal', true],
    ['splenorenal', true],
    ['flank', false],
  ] as const) {
    const r = await page.evaluate(
      (id) => window.__vexusTest!.transmissionParity({ startPoint: id, every: 8, compound: false }),
      startPoint,
    );
    const tag = `${startPoint}: ${JSON.stringify(r)}`;
    expect(r.lines, tag).toBeGreaterThan(5);
    expect(r.samples, tag).toBeGreaterThan(500);
    if (singleRay) expect(r.maxDiffDb, tag).toBeLessThan(0.01);
    // la transmisión de la imagen (penumbra con la emisión apodizada y refracción de las luces, decisiones 54, 86 y 91)
    // frente a sus gemelos sobre los segmentos de la GPU, sin las muestras en empate de redondeo de los tramos de la
    // refracción, y la de los ecos especulares (A o2.w, decisión 91: bajo las costillas del flanco, sus pares)
    expect(r.apertureSamples!, tag).toBeGreaterThan(500);
    expect(r.specularSamples!, tag).toBeGreaterThan(500);
    expect(r.apertureMaxDiffDb!, tag).toBeLessThan(0.01);
    expect(r.specularMaxDiffDb!, tag).toBeLessThan(0.01);
    expect(r.ambiguous!, tag).toBeLessThanOrEqual(0.01 * r.apertureSamples!);
  }
  // Decisión 86: detrás de la vesícula (portal subcostal abanicada −18°) la bilis, más lenta que el hígado, es
  // una lente convergente: los rayos del haz enfocado que cruzan su borde se desvían y dejan de solaparse, así que el borde deja una
  // sombra, y el centro, sin foco, algo menos. La ganancia es la transmisión de la imagen sobre la del rayo único, en las muestras
  // sin gas ni hueso de A0 al alcance de la penumbra (±40 líneas por encima): ahí solo queda la refracción.
  const gb = await page.evaluate((gallbladder) => {
    const T = window.__vexusTest!;
    T.setCompound(false);
    T.goToStartPoint('portalSubcostal');
    const sim = T.sim();
    T.setPose({ ...sim.pose, tilt: sim.pose.tilt - Math.PI / 10 });
    sim.render();
    const t = sim.renderer.readTransmission();
    const g = sim.renderer.readSegments(sim.bmode.depthMm);
    const rows = g.rows;
    const bile = 0.05 * g.stepMm; // la bilis deja 0,08 mm por segmento; la sangre, 0,006
    const { halfSector, curvatureRadius } = sim.transducer;
    const { axial, lateral, curvatureCenter } = sim.frame;
    // el contenido del estómago y del colon también retrasa: solo cuenta el de la vesícula
    const inGallbladder = (l: number, s: number) => {
      const th = halfSector * ((2 * l + 1) / g.lines - 1);
      const rho = curvatureRadius + (s + 0.5) * g.stepMm;
      const at = (k: number) => curvatureCenter[k] + rho * (axial[k] * Math.cos(th) + lateral[k] * Math.sin(th));
      return sim.anatomy.classifyWorld([at(0), at(1), at(2)], sim.sample).interface === gallbladder;
    };
    const onGb: number[] = [];
    let exit = 0;
    for (let l = 0; l < g.lines; l++) {
      let n = 0;
      for (let s = 0; s < rows; s++)
        if (g.excess[l * rows + s] > bile && inGallbladder(l, s)) {
          n++;
          exit = Math.max(exit, s);
        }
      if (n * g.stepMm >= 8) onGb.push(l);
    }
    if (onGb.length < 2) return { lines: onGb.length, edgeSamples: 0, centerSamples: 0, edgeMinDb: 0, centerMeanDb: 0, centerMaxDb: 0 };
    const l0 = onGb[0];
    const l1 = onGb[onGb.length - 1];
    const gainDb = (l: number, k: number) => 20 * Math.log10(t.aperture[k * t.lines + l] / t.single[k * t.lines + l]);
    const penumbra = (l: number, k: number) => {
      for (let m = Math.max(0, l - 40); m <= Math.min(g.lines - 1, l + 40); m++) {
        const gas = g.hitGasSeg![m];
        const bone = g.hitBoneSeg![m];
        if ((gas >= 0 && gas < k) || (bone >= 0 && bone < k)) return true;
      }
      return false;
    };
    let edgeMinDb = 0;
    let centerMaxDb = -99;
    let centerSum = 0;
    let edgeSamples = 0;
    let centerSamples = 0;
    for (let k = exit + Math.round(20 / g.stepMm); k <= Math.min(rows - 1, exit + Math.round(40 / g.stepMm)); k++)
      for (let l = Math.max(0, l0 - 6); l <= Math.min(g.lines - 1, l1 + 6); l++) {
        if (penumbra(l, k)) continue;
        if (Math.abs(l - l0) <= 6 || Math.abs(l - l1) <= 6) {
          edgeMinDb = Math.min(edgeMinDb, gainDb(l, k));
          edgeSamples++;
        }
        if (Math.abs(l - (l0 + l1) / 2) <= (l1 - l0) / 6) {
          centerMaxDb = Math.max(centerMaxDb, gainDb(l, k));
          centerSum += gainDb(l, k);
          centerSamples++;
        }
      }
    return { lines: onGb.length, edgeSamples, centerSamples, edgeMinDb, centerMeanDb: centerSum / centerSamples, centerMaxDb };
  }, Interface.GallbladderLumen);
  const gtag = JSON.stringify(gb);
  expect(gb.lines, gtag).toBeGreaterThan(10);
  expect(gb.edgeSamples, gtag).toBeGreaterThan(50);
  expect(gb.centerSamples, gtag).toBeGreaterThan(20);
  // el banco de ondas da −7 a −9 dB en el borde y de −3 a +1 en el centro; el modelo, algo menos hondo en el borde
  expect(gb.edgeMinDb, gtag).toBeLessThan(-4);
  expect(gb.edgeMinDb, gtag).toBeLessThan(gb.centerMeanDb - 1.5);
  expect(gb.centerMaxDb, gtag).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('el moteado del hígado persiste al inclinar la sonda medio grado y se renueva con 8°', async ({ page }) => {
  // Decisión 55: el medio de dispersores está anclado y no sigue a la normal del plano. Antes, con
  // el eje de compresión en la normal actual y el pivote en el origen del mundo, 0,5° de inclinación
  // cambiaba todo el moteado (gemelo: correlación −0,01); en un equipo el grano se conserva un grosor
  // de corte y se renueva cuando el plano ya atraviesa otro tejido. La correlación se toma sin la
  // tendencia de profundidad. El hígado llena la intercostal de borde a borde: girar 1° mueve el tejido
  // fuera del plano 0,64 mm de mediana, como inclinar 0,5° (0,73). Medido: 0,89 / 0,85 / −0,02 con
  // 0,5° / 1° de giro / 8°.
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  // apnea espiratoria: entre cuadros solo se mueve la sonda
  await requestExpiratoryApnea(page);
  const r = await page.evaluate(() => {
    const h = window.__vexusTest!;
    return {
      small: h.speckleMotion({ startPoint: 'intercostal', tiltDeg: 0.5, compound: false }),
      yaw: h.speckleMotion({ startPoint: 'intercostal', yawDeg: 1, compound: false }),
      big: h.speckleMotion({ startPoint: 'intercostal', tiltDeg: 8, compound: false }),
    };
  });
  const tag = JSON.stringify(r);
  expect(r.small.samples, tag).toBeGreaterThan(300);
  // volver a la pose: el mismo medio (con uno nuevo daría ~0; el ruido del receptor cambia por cuadro)
  expect(r.small.back, tag).toBeGreaterThan(0.9);
  expect(r.small.moved, tag).toBeGreaterThan(0.8);
  expect(r.yaw.moved, tag).toBeGreaterThan(0.7);
  expect(r.big.moved, tag).toBeLessThan(0.3);
  expect(errors).toEqual([]);
});

test('el fundido del ancla del moteado no da saltos: la textura y la correlación entre cuadros se mantienen', async ({ page }) => {
  // Decisión 55: girar la sonda 1° por cuadro pasa el umbral de reanclaje; durante los cuadros del
  // fundido (peso < 1) la GPU mezcla dos medios. La SNR del hígado no debe cambiar y cada cuadro debe
  // parecerse al anterior (un fundido mal cableado daría un destello o un salto de grano).
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  await requestExpiratoryApnea(page);
  // Hacia los dos lados: hasta la 561 el apoyo de la sonda saltaba 2,7 mm a +15° y la imagen con él.
  for (const stepDeg of [-1, 1]) {
    const frames = await page.evaluate(
      (step) => window.__vexusTest!.speckleCrossfade({ startPoint: 'intercostal', stepDeg: step, frames: 20, compound: false }),
      stepDeg,
    );
    const tag = `${stepDeg}° por cuadro: ${JSON.stringify(frames)}`;
    expect(
      frames.some((f) => f.w < 1),
      tag,
    ).toBe(true);
    const snr0 = frames[0].snr;
    // Lo que el fundido le cuesta a la correlación con el cuadro anterior, de sus pesos: el medio de un cuadro es
    // √w·N + √(1 − w)·V (N el ancla nueva, V la anterior; `SpeckleAnchor`). Si el fundido sigue, las dos anclas son
    // las mismas: ρ = √(w₀·w) + √((1 − w₀)(1 − w)) ≈ 0,99. Si empieza uno (w baja), la nueva del cuadro anterior es
    // la vieja de este: ρ = √(w₀)·√(1 − w). La transición temporal empieza en w=0 y termina en w=1. La envolvente de un moteado de Rayleigh correlaciona ≈ ρ² (0,876 y 0,770, Monte Carlo; ρ² da
    // 0,889 y 0,790, algo más exigente).
    const fade = frames.map((f, i) => {
      const w0 = i === 0 ? 1 : frames[i - 1].w;
      const rho = f.w < w0 ? Math.sqrt(w0 * (1 - f.w)) : Math.sqrt(w0 * f.w) + Math.sqrt((1 - w0) * (1 - f.w));
      return rho * rho;
    });
    // La correlación que da el giro de 1° por cuadro, sin el fundido, cambia a lo largo del barrido (lo que se
    // ve del hígado cambia: 0,82 → 0,75 en 16°): cada cuadro se compara con los de su entorno (±3), no con los
    // primeros. Un fundido mal cableado (un destello, un salto de grano, soltar el
    // medio de golpe) da mucho menos que lo que el fundido cuesta.
    const motion = frames.map((f, i) => f.corrPrev / fade[i]);
    const localBase = (i: number) => {
      const v = motion.filter((_, j) => j !== i && Math.abs(j - i) <= 3).sort((a, b) => a - b);
      return v[Math.floor(v.length / 2)];
    };
    // sin destellos: el nivel del hígado no salta entre cuadros (soltar el medio viejo un cuadro antes
    // sumaba el mismo medio dos veces: +2,1 dB en el último cuadro de cada fundido)
    for (let i = 1; i < frames.length; i++) expect(Math.abs(frames[i].levelDb - frames[i - 1].levelDb), tag).toBeLessThan(0.8);
    frames.forEach((f, i) => {
      expect(f.snr / snr0, tag).toBeGreaterThan(0.85);
      expect(f.snr / snr0, tag).toBeLessThan(1.15);
      // Se conserva la guarda previa de correlación para este barrido a 60 Hz; reanclar a mitad de un fundido
      // soltaba de golpe el medio viejo (w 0,44 → 0,11: ρ² = 0,39; en GPU, correlación 0,65)
      expect(fade[i], `cuadro ${i}: ${tag}`).toBeGreaterThan(0.78);
      // el fundido no baja la correlación con el cuadro anterior más de lo que cuesta (hígado puro, intercostal en
      // espiración: 0,975–1,02 de su entorno en todos los cuadros)
      expect(motion[i] / localBase(i), `cuadro ${i}: ${tag}`).toBeGreaterThan(0.85);
    });
  }
  expect(errors).toEqual([]);
});

test('sin contacto no hay Doppler: el color y el espectro se apagan al levantar la sonda', async ({ page }) => {
  // Invariante de §23 de la guía. Medido con GPU real: color ≥ 119 celdas en contacto y 0 levantada;
  // PW 24 dB sobre el suelo en contacto y 7,5 dB (el valor del ruido puro) levantada.
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  await requestExpiratoryApnea(page);
  const r = await page.evaluate(() => {
    const T = window.__vexusTest!;
    const out: Record<string, number | boolean | null> = {};
    const veins = ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'] as const;
    T.goToStartPoint('renal');
    document.querySelector<HTMLButtonElement>('#mode-color')!.click();
    // Un latido y medio de color (8 cuadros), no un cuadro suelto: en contacto, TODOS con color en las interlobares
    // (medido desde diez fases del latido: 119–357 celdas); levantada, NINGUNO.
    const first = T.colorOnVessel([...veins]);
    let contact = first ?? 0;
    for (let i = 1; i < 8; i++) contact = Math.min(contact, T.colorCells());
    out.colorContact = first === null ? null : contact;
    T.liftProbe(10);
    let lifted = 0;
    for (let i = 0; i < 8; i++) lifted = Math.max(lifted, T.colorCells());
    out.colorLifted = lifted;
    T.liftProbe(0);
    // PW con el color encendido: el tríplex (decisión 66); el espectro se mide igual
    document.querySelector<HTMLButtonElement>('#mode-pw')!.click();
    out.gate = T.placeGate([...veins]);
    T.advance(3);
    out.pwContact = T.pwBandOverFloorDb(2);
    T.liftProbe(10);
    T.advance(3);
    out.pwLifted = T.pwBandOverFloorDb(2);
    return out;
  });
  const tag = JSON.stringify(r);
  expect(r.colorContact, tag).toBeGreaterThan(50);
  expect(r.colorLifted, tag).toBe(0);
  expect(r.gate, tag).toBe(true);
  expect(r.pwContact! as number, tag).toBeGreaterThan((r.pwLifted as number) + 8);
  expect(r.pwLifted as number, tag).toBeLessThan(11);
  expect(errors).toEqual([]);
});

test('tríplex (decisión 66): el color sigue en pantalla con el PW, la puerta nace en la caja y la caja la acompaña', async ({ page }) => {
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  await requestExpiratoryApnea(page);
  await page.evaluate(() => window.__vexusTest!.goToStartPoint('renal'));
  await page.locator('#mode-color').click();
  // con el color solo, una puerta fuera de la caja no la mueve (la caja no sigue a una puerta que no se ve)
  const colorOnly = await page.evaluate(() => {
    const T = window.__vexusTest!;
    T.placeGateAt(0.4, 150);
    return T.modeState();
  });
  await page.locator('#mode-pw').click();
  await expect(page.locator('#mode-color')).toHaveClass(/active/);
  await expect(page.locator('#mode-pw')).toHaveClass(/active/);
  // el HUD se escribe con cada imagen, y en tríplex se adquiere una cada `schedule.frameS` (≈ 0,13 s): plazo en su reloj
  await withinSimSeconds(page, 1, 'HUD con «Color» y «PW»', contains(page, '#hud-br', /Color[\s\S]*PW|PW[\s\S]*Color/));
  const r = await page.evaluate(() => {
    const T = window.__vexusTest!;
    // al abrir el PW la puerta saltó al centro de la caja
    const entered = T.modeState();
    // en tríplex, la puerta que sale de la caja se lleva la caja
    T.placeGateAt(-0.35, 60);
    const followed = T.modeState();
    const veins = ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'] as const;
    // un latido y medio de color (8 cuadros), todos con color en las interlobares (el mínimo de los 8; medido
    // en tríplex desde diez fases: 125–399 celdas)
    const first = T.colorOnVessel([...veins]);
    let color = first ?? 0;
    for (let i = 1; i < 8; i++) color = Math.min(color, T.colorCells());
    const gate = T.placeGate([...veins]);
    T.advance(3);
    let cells = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 8; i++) cells = Math.min(cells, T.colorCells());
    return { entered, followed, color: first === null ? null : color, gate, pw: T.pwBandOverFloorDb(2), cells, state: T.modeState() };
  });
  const tag = JSON.stringify({ colorOnly, ...r });
  expect(colorOnly.color && !colorOnly.pw, tag).toBe(true);
  expect(colorOnly.gateInBox, tag).toBe(false);
  expect(r.entered.gateInBox, tag).toBe(true);
  expect(r.entered.gate.theta, tag).toBeCloseTo(colorOnly.box.theta, 6);
  expect(r.entered.gate.r, tag).toBeCloseTo(colorOnly.box.r, 6);
  expect(r.followed.gateInBox, tag).toBe(true);
  expect(r.followed.box.theta, tag).toBeLessThan(r.entered.box.theta - 0.1);
  expect(r.gate, tag).toBe(true);
  expect(r.state.color && r.state.pw && r.state.gateInBox, tag).toBe(true);
  // el color sigue pintando el vaso y el espectro corre a la vez
  expect(r.color!, tag).toBeGreaterThan(50);
  expect(r.cells, tag).toBeGreaterThan(50);
  expect(r.pw!, tag).toBeGreaterThan(8);
  // el PW intercalado se lleva su tiempo: la imagen se refresca más despacio que con el color solo
  expect(r.state.frameHz, tag).toBeLessThan(colorOnly.frameHz);
  // volver a pulsar PW deja el color solo
  await page.locator('#mode-pw').click();
  await expect(page.locator('#mode-pw')).not.toHaveClass(/active/);
  await expect(page.locator('#mode-color')).toHaveClass(/active/);
  expect(await page.evaluate(() => window.__vexusTest!.modeState().pw)).toBe(false);
  expect(errors).toEqual([]);
});

test('color realista (decisión 70): sin bloques de celda, grano correlado y relleno moteado', async ({ page }) => {
  // Antes el estimador daba un valor constante por celda (línea de color × paquete de 1 mm), de 3–4 × 2–3 téxeles: la
  // mayoría de los pares vecinos con color eran IDÉNTICOS y el vaso se veía en bloques. Ahora cada téxel se estima en su
  // sitio y el ruido y el moteado de la sangre están correlados a la celda de resolución: vecinos parecidos pero no
  // iguales, y la correlación cae con la distancia (un grano de tamaño finito).
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  await requestExpiratoryApnea(page);
  // la suprahepática izquierda, casi a lo largo del haz
  await page.evaluate(() => window.__vexusTest!.goToStartPoint('subcostal'));
  await page.locator('#mode-color').click();
  const r = await page.evaluate(() => {
    const T = window.__vexusTest!;
    const first = T.colorOnVessel(['hvLeft']);
    // El flujo venoso es pulsátil: donde se invierte (onda a) cruza el cero y el color mengua un cuadro, como parpadea en un
    // equipo (medido desde diez fases del latido: 306–2015 celdas). Se analiza el cuadro con más color de un latido y medio
    // (8 cuadros) y se exige color en casi todos: un filtro de pared que se comiera el flujo venoso casi todo el ciclo no
    // pasa, aunque un cuadro suelto tuviera color.
    const counts = [first ?? 0];
    let best = T.colorTexture();
    counts.push(best.cells);
    for (let i = 1; i < 8; i++) {
      const t = T.colorTexture();
      if (t.visible > best.visible) best = t;
      counts.push(t.cells);
    }
    return { ...best, cells: first === null ? null : counts.slice(1).filter((c) => c > 50).length, counts };
  });
  const tag = JSON.stringify(r);
  expect(r.cells!, tag).toBeGreaterThanOrEqual(6);
  // fracción del campo con color: medido 0,13
  expect(r.visible, tag).toBeGreaterThan(0.04);
  expect(r.identicalPairs, tag).toBeLessThan(0.05);
  expect(r.corr1, tag).toBeGreaterThan(0.5);
  expect(r.corr4, tag).toBeLessThan(r.corr1 - 0.1);
  expect(errors).toEqual([]);
});

test('modo alumno ciego con ?alumno: sin diagnóstico en pantalla; el docente lo ve con ?docente', async ({ page }) => {
  // Guía §17. Nombres clínicos de los casos (no deben aparecer en modo alumno). Desde la decisión 393 el modo ciego se pide
  // con ?alumno: por defecto los casos llevan su nombre.
  // Arranca la aplicación dos veces: con SwiftShader cada arranque compila los 16 programas (decisión 58)
  budget(120_000, 2);
  const diagnoses = [
    'Adulto sano',
    'Congestión venosa',
    'patrones no graves',
    'fallo derecho',
    'Trampa',
    'sin congestión',
    'casi normal',
    'portal invertido',
  ];
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028&alumno=1');
  await expect(page.locator('#debug-toggle')).toBeHidden();
  await page.selectOption('#case-select', 'severe-congestion');
  await withinFrames(page, 2, 'HUD con «Paciente B»', contains(page, '#hud-tl', 'Paciente B'));
  await expect(page.locator('#case-name')).toHaveText('Paciente B');
  const body = await page.locator('body').innerText();
  for (const d of diagnoses) expect(body, d).not.toContain(d);
  const options = await page.locator('#case-select option').allTextContents();
  expect(options).toEqual(['Paciente A', 'Paciente B', 'Paciente C', 'Paciente D', 'Paciente E', 'Paciente F', 'Paciente G', 'Paciente H']);
  await expect(page.locator('#cutmap')).toHaveAttribute('data-labels', '0');
  await expect(page.locator('#layer-vessels')).toBeDisabled();
  expect(errors).toEqual([]);

  // Con ?docente la casilla aparece y al marcarla vuelven el nombre, los rótulos y los vasos
  const errors2 = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028&docente=1');
  await page.locator('#debug-toggle').check();
  await page.selectOption('#case-select', 'severe-congestion');
  await withinFrames(page, 2, 'HUD con el nombre del caso', contains(page, '#hud-tl', 'Congestión venosa grave'));
  await expect(page.locator('#cutmap')).toHaveAttribute('data-labels', '1');
  await expect(page.locator('#layer-vessels')).toBeEnabled();
  expect(errors2).toEqual([]);
});

test('casos trampa (decisión 82): el alumno lee la viñeta y revisa solo sus mediciones; la trampa es del docente', async ({ page }) => {
  // Dos arranques (alumno y docente), como el modo ciego: con SwiftShader cada uno compila los programas
  budget(120_000, 2);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028&alumno=1');
  await page.selectOption('#case-select', 'abdominal-hypertension');
  await withinFrames(page, 2, 'HUD con «Paciente E»', contains(page, '#hud-tl', 'Paciente E'));
  // `force`: con render por software el hilo principal no deja a los elementos «estables»
  await page.getByRole('tab', { name: 'Resultado' }).click({ force: true });
  // la viñeta del caso, con lo que el operador sabe
  await expect(page.locator('.vignette')).toContainText('Presión vesical 16 mmHg');
  await expect(page.getByRole('group', { name: 'Confusores del paciente' })).toHaveCount(0);
  await expect(page.locator('.vignette').locator('..').locator('input')).toHaveCount(0);
  // modo alumno: ni el nombre del caso ni la trampa en pantalla ni en el DOM; las explicaciones de las trampas tampoco en
  // ningún JS que haya descargado (viajan con la pestaña Docente, que no se carga). El nombre de los casos sí va en el JS
  // principal, como el de siempre (`blind-mode-screen-only`)
  const question = '¿Por qué una cava pequeña no descarta congestión?';
  const student = await page.locator('body').innerText();
  for (const leak of [question, 'Trampa', 'VCI comprimida: el cálculo literal de grado 0 no cierra la interpretación', 'Contexto real'])
    expect(student, leak).not.toContain(leak);
  const html = await page.content();
  for (const leak of [question, 'Trampa ·', 'VCI comprimida: el cálculo literal de grado 0 no cierra la interpretación', 'Contexto real'])
    expect(html, leak).not.toContain(leak);
  const scripts = await page.evaluate(() => [
    ...new Set([
      ...[...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((sc) => sc.src),
      ...performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((n) => /\.js(\?|$)/.test(n)),
    ]),
  ]);
  expect(
    scripts.some((src) => /\/index-[^/]+\.js/.test(src)),
    JSON.stringify(scripts),
  ).toBe(true);
  expect(
    scripts.some((src) => /teacherTab/.test(src)),
    JSON.stringify(scripts),
  ).toBe(false);
  for (const src of scripts) {
    const js = await (await page.request.get(src)).text();
    for (const leak of [
      question,
      'VCI comprimida: el cálculo literal de grado 0 no cierra la interpretación',
      'La porta subestima',
      'VExUS 2 con discordancia entre territorios',
    ])
      expect(js, `${src}: ${leak}`).not.toContain(leak);
  }
  // Solo una medición real habilita la revisión. Tomamos dos puntos en la imagen.
  await expect(page.getByRole('button', { name: 'Revisar intento', exact: true })).toHaveCount(0);
  await page.locator('#measure').click({ force: true });
  const sector = (await page.locator('#gl').boundingBox())!;
  // Paredes de E a 97 y 112 mm en la línea central del sector. No se consulta la identidad ni el calibre del vaso.
  const ys = await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    return [97, 112].map((r) => s.renderer.beamToPixel(0, r, s.transducer).y / s.renderer.canvas.height);
  });
  for (const y of ys) await page.mouse.click(sector.x + sector.width / 2, sector.y + sector.height * y);
  await page.getByRole('tab', { name: 'Resultado' }).click({ force: true });
  const result = page.locator('.result');
  await expect(result).toBeEmpty();
  await expect(result).not.toContainText('presión intraabdominal alta: la VCI puede ser pequeña con la PAD alta');
  await page.getByRole('button', { name: 'Revisar intento', exact: true }).click({ force: true });
  await expect(result).toContainText(/VCI: [\d,]+ mm/);
  await expect(result).not.toContainText('presión intraabdominal alta');
  await expect(result.locator('.ctx-warn')).toHaveCount(0);
  await expect(page.locator('.result')).toContainText('mVExUS (sin riñón)');
  // Otro caso vuelve a ocultar la interpretación y descarta las medidas.
  await page.selectOption('#case-select', 'normal-adult');
  await expect(page.locator('.vignette')).toContainText('taller de ecografía', { timeout: 30_000 });
  await expect(result).toHaveText('Empieza por la VCI');
  await expect(page.locator('.result')).not.toContainText('presión intraabdominal alta');
  expect(errors).toEqual([]);

  // Docente: el nombre del caso, su contexto real y la trampa
  const errors2 = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028&docente=1');
  // al marcar «Docente» la consola abre su pestaña
  await page.locator('#debug-toggle').check({ force: true });
  await page.selectOption('#case-select', 'abdominal-hypertension');
  const notes = page.locator('.case-notes');
  // las notas, la viñeta y el lazo cambian con el caso en el mismo evento (sin esperar cuadros); el plazo es el de un
  // cuadro de SwiftShader que tenga ocupado el hilo principal
  await expect(notes).toContainText('Trampa · PIA alta con fallo derecho', { timeout: 30_000 });
  await expect(notes).toContainText('Contexto real: Presión intraabdominal alta');
  await expect(notes).toContainText('La presión abdominal comprime la cava');
  await expect(notes).toContainText(question);
  const info = page.getByRole('button', { name: 'Ayuda: Caso y trampa', exact: true });
  const explanation = 'VCI comprimida: el cálculo literal de grado 0 no cierra la interpretación';
  await expect(info).toHaveAccessibleDescription(/VCI comprimida: el cálculo literal de grado 0 no cierra la interpretación/);
  await info.press('Enter');
  const tip = page.locator('.tip').filter({ hasText: explanation });
  await expect(tip).toBeVisible();
  await expect(tip).toBeInViewport({ ratio: 1 });
  await info.press('Escape');
  await expect(tip).toBeHidden();
  await expect(info).toBeFocused();
  // el panel docente se escribe con la cadencia de 250 ms; la verdad fisiológica pide más de 8 s de simulación
  // (`advance`: tiempo de simulación sin dibujar, no de reloj)
  await withinFrames(page, 20, 'estado del lazo del caso', contains(page, '.loop-state', 'caso 14.0'));
  await page.evaluate(() => window.__vexusTest!.advance(9));
  await withinFrames(page, 20, 'verdad fisiológica en el panel', contains(page, '.debug', 'VERDAD FISIOLÓGICA (últimos 6 s)'));
  // y al volver al modo alumno las notas, el estado del lazo y la verdad salen también del DOM
  await page.locator('#debug-toggle').uncheck({ force: true });
  await expect(notes).toHaveText('');
  await expect(page.locator('.loop-state')).not.toContainText('caso');
  const after = await page.content();
  for (const leak of [question, explanation, 'VERDAD FISIOLÓGICA']) expect(after, leak).not.toContain(leak);
  expect(errors2).toEqual([]);
});

test('intervenciones docentes (decisión 79): bolo y PEEP mueven el lazo del simulador vivo y «Reiniciar paciente» vuelve al caso', async ({
  page,
}) => {
  budget(180_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028&docente=1');
  // `force`: con render por software el hilo principal no deja a los elementos «estables»
  await page.locator('#debug-toggle').check({ force: true });
  await page.getByRole('tab', { name: 'Docente' }).click({ force: true });
  await page.getByRole('button', { name: 'Intervenciones', exact: true }).click({ force: true });
  const interventionStatus = page.getByRole('tabpanel', { name: 'Docente' }).getByRole('status');
  const loop = () => page.evaluate(() => window.__vexusTest!.circulation());
  expect(await loop()).toMatchObject({ caseId: 'normal-adult', rapMeanMmHg: 5, fluidTargetMl: 0, peepTargetCmH2O: 0, interventions: 0 });
  await page.getByRole('button', { name: 'Añadir 500 mL', exact: true }).click({ force: true });
  await expect(interventionStatus.filter({ hasText: 'Adición de 500 mL al modelo en curso' })).toBeVisible();
  await expect(page.locator('#tabpanel-docente .section-toggle[aria-expanded="true"]')).toHaveText('Intervenciones');
  expect(await page.locator('.console-scroll').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  expect(await loop()).toMatchObject({ fluidTargetMl: 500, interventions: 1 });
  // 30 s de simulación sin renderizar (tiempo docente acelerado: el bolo llega en ~30 s): la PAD sube ~3 mmHg
  await page.evaluate(() => window.__vexusTest!.advance(30));
  expect((await loop()).rapMeanMmHg).toBeGreaterThan(7);
  await withinFrames(
    page,
    20,
    'el bolo en el estado del lazo',
    contains(page, '.loop-state', /adición de 500 mL al modelo, hace \d+ s de simulación/),
  );
  const peep = page.getByRole('group', { name: 'PEEP' });
  await peep.getByRole('button', { name: '10', exact: true }).click({ force: true });
  expect(await loop()).toMatchObject({ peepTargetCmH2O: 10, interventions: 2 });
  await expect(peep.getByRole('button', { name: '10', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Reiniciar paciente', exact: true }).click({ force: true });
  await expect
    .poll(loop, { timeout: 30_000 })
    .toMatchObject({ caseId: 'normal-adult', rapMeanMmHg: 5, fluidTargetMl: 0, peepTargetCmH2O: 0, interventions: 0 });
  await expect(interventionStatus.filter({ hasText: 'Paciente reiniciado' })).toBeVisible();
  await withinFrames(page, 20, 'PEEP 0 pulsado', async () => {
    const v = await peep.getByRole('button', { name: '0', exact: true }).getAttribute('aria-pressed');
    return v === 'true' || `aria-pressed=${v}`;
  });
  await withinFrames(page, 20, 'sin intervenciones en el lazo', async () => {
    const v = await page.locator('.loop-state dd').last().textContent();
    return v === 'ninguna' || `última intervención «${v}»`;
  });
  // con el teclado: el sano admite −563 mL; la segunda retirada se recorta sin perder el foco
  const diuretic = page.getByRole('button', { name: 'Retirar 500 mL', exact: true });
  await diuretic.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(interventionStatus.filter({ hasText: 'recortado al límite del paciente' })).toBeVisible();
  await expect(diuretic).toHaveAttribute('aria-disabled', 'true');
  expect(await diuretic.evaluate((el) => el === document.activeElement)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(interventionStatus.filter({ hasText: 'Sin efecto' })).toBeVisible();
  // otro caso: el aviso de la intervención anterior desaparece
  await page.selectOption('#case-select', 'severe-congestion');
  await expect.poll(loop, { timeout: 30_000 }).toMatchObject({ caseId: 'severe-congestion', interventions: 0 });
  await expect(interventionStatus).toHaveText('');
  expect(errors).toEqual([]);
});

test('el anuncio docente no mueve Reiniciar paciente entre apuntar y hacer clic', async ({ page }) => {
  budget(60_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028&docente=1');
  await page.locator('#debug-toggle').check({ force: true });
  await page.getByRole('tab', { name: 'Docente' }).click({ force: true });
  await page.getByRole('button', { name: 'Intervenciones', exact: true }).click({ force: true });
  const reset = page.getByRole('button', { name: 'Reiniciar paciente', exact: true });
  await reset.scrollIntoViewIfNeeded();
  // El handler vacía el anuncio y lo repone 50 ms después. Medir en el mismo turno observa la región vacía,
  // sin sustituir el timer ni el bucle: el clic real conserva las coordenadas a las que el usuario apuntó.
  const aimedAt = await page
    .getByRole('group', { name: 'PEEP' })
    .getByRole('button', { name: '10', exact: true })
    .evaluate((b) => {
      (b as HTMLButtonElement).click();
      const reset = [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Reiniciar paciente')!;
      const r = reset.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
  await expect(page.getByRole('status').filter({ hasText: 'PEEP a 10 cmH₂O.' })).toBeVisible();
  expect(await reset.boundingBox(), 'el anuncio no desplaza el botón ya apuntado').toEqual(aimedAt);
  await page.mouse.click(aimedAt.x + aimedAt.width / 2, aimedAt.y + aimedAt.height / 2);
  expect(await page.evaluate(() => window.__vexusTest!.circulation())).toMatchObject({
    caseId: 'normal-adult',
    rapMeanMmHg: 5,
    fluidTargetMl: 0,
    peepTargetCmH2O: 0,
    interventions: 0,
  });
  await expect(page.getByRole('status').filter({ hasText: 'Paciente reiniciado' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('color: la misma transmisión que el PW y una ganancia que alcanza el ruido del equipo', async ({ page }) => {
  // El modelo, en el mismo punto: el téxel de la pasada A que lee el color en la puerta (convertido a la
  // frecuencia Doppler y con el acoplamiento que muestrea el color) frente al mismo téxel en la CPU, a ≤ 0,1 dB
  // (antes el color usaba un exponente fijo, 0,714, y veía menos atenuación: 3–4 dB aquí). La diferencia con
  // el PW en la puerta exacta es informativa, con una cota holgada: el téxel es el de la línea y la fila que
  // contienen la puerta (hasta ½ línea al lado y 1,125 mm antes) y el PW marcha a pasos de 2,5 mm hasta el
  // múltiplo siguiente; con las capas de la pared (decisión 62) esas discretizaciones cruzan más fronteras.
  // CPU, 40 fases de la respiración tranquila: |color − PW| ≤ 0,88 dB y, en el mismo punto, ≤ 0,77 dB; la
  // e2e llegó a medir 1,16 dB (1 de cada ~6 corridas pasaba de 1 dB, la cota de antes). Ruido puro 0 % de
  // celdas a 0 dB y 64 % a +24 dB (antes el máximo del deslizador no mostraba ruido nunca).
  budget(240_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  const r = await page.evaluate(() => {
    const T = window.__vexusTest!;
    document.querySelector<HTMLButtonElement>('#mode-pw')!.click();
    T.goToStartPoint('renal');
    const gate = T.placeGate(['interlobarVein1', 'interlobarVein2', 'interlobarVein3']);
    const t = T.gateTransmissionDb();
    // 2D antes de Color: el color solo, como se calibró el ruido (desde el PW, Color daría el tríplex, decisión 66)
    document.querySelector<HTMLButtonElement>('#mode-b')!.click();
    document.querySelector<HTMLButtonElement>('#mode-color')!.click();
    T.liftProbe(10);
    T.setColorGainDb(0);
    const noiseDefault = T.colorCellFraction();
    T.setColorGainDb(24);
    const noiseMax = T.colorCellFraction();
    return { gate, ...t, noiseDefault, noiseMax };
  });
  const tag = JSON.stringify(r);
  expect(r.gate, tag).toBe(true);
  expect(r.color, tag).toBeGreaterThanOrEqual(r.cpu[0] - 0.1);
  expect(r.color, tag).toBeLessThanOrEqual(r.cpu[1] + 0.1);
  expect(Math.abs(r.color - r.pw), tag).toBeLessThan(2);
  expect(r.noiseDefault, tag).toBeLessThan(0.001);
  expect(r.noiseMax, tag).toBeGreaterThan(0.05);
  expect(errors).toEqual([]);
});

test('armónica tisular (decisión 77): campo cercano limpio, el mismo tejido y más ruido; el conmutador y el HUD', async ({ page }) => {
  // cuatro cuadros con lectura de la envolvente (dos modos × contacto y sonda levantada) con SwiftShader, y un segundo
  // arranque sin ?e2e
  budget(240_000, 2);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  // la e2e arranca en fundamental, la física calibrada de sus pruebas (la aplicación, en armónica)
  await withinFrames(
    page,
    2,
    'HUD sin THI',
    async () => !(await textOf(page, '#hud-tr')).includes('THI') || (await textOf(page, '#hud-tr')),
  );
  const r = await page.evaluate(() => window.__vexusTest!.harmonicContrast({ startPoint: 'subxiphoid' }));
  const tag = JSON.stringify(r);
  const db = (x: { fundamental: number; harmonic: number }) => 20 * Math.log10(x.harmonic / x.fundamental);
  // el campo cercano (piel, grasa y transitorio): la acumulación y el rechazo del transitorio lo oscurecen, y la
  // ganancia focal de la emisión (decisión 84), algo más en armónica, cuya fuente es p1² (−6,5 frente a −4,9 dB a
  // 2 mm con el foco por defecto). Sin acumulación ni rechazo del transitorio la armónica quedaría por encima
  expect(db(r.near), tag).toBeLessThan(-2);
  // el tejido (sin la ganancia focal de cada modo): la acumulación compensada y la misma atenuación, el mismo nivel
  expect(Math.abs(db(r.tissue)), tag).toBeLessThan(1.5);
  // el ruido del receptor solo (sonda levantada), en toda la profundidad: +3 dB respecto al eco (HARMONIC.noiseDb)
  expect(db(r.noise), tag).toBeGreaterThan(2.3);
  expect(db(r.noise), tag).toBeLessThan(3.7);
  // el conmutador de la consola cambia el modo y el HUD lo dice (la sección Avanzado está plegada: fuera del
  // árbol de accesibilidad, así que se busca por su texto)
  const toggle = page.locator('button', { hasText: 'Armónica (THI)' });
  await expect(toggle).toHaveCount(1);
  await toggle.evaluate((b) => (b as HTMLButtonElement).click());
  await withinFrames(page, 2, 'HUD con THI', contains(page, '#hud-tr', 'THI 3,5 MHz'));
  await toggle.evaluate((b) => (b as HTMLButtonElement).click());
  await withinFrames(
    page,
    2,
    'HUD sin THI',
    async () => !(await textOf(page, '#hud-tr')).includes('THI') || (await textOf(page, '#hud-tr')),
  );
  expect(errors).toEqual([]);
  // y la aplicación, sin ?e2e (sin ganchos: se espera a su primer cuadro, dominado por la compilación), arranca en
  // armónica (main.ts), como un preajuste abdominal moderno; el HUD se escribe en el mismo cuadro que el estado
  await stashLoggedErrors(page);
  await page.goto('/?docente=1');
  await expect(page.locator('#status')).toContainText(/\d+ fps/, { timeout: BOOT_MS });
  await expect(page.locator('#hud-tr')).toContainText('THI 3,5 MHz');
});

/** Cursor del ECG (su x media), o null sin cursor: se lee sin tocar la GPU. */
const ecgCursorX = (page: Page) =>
  page.evaluate(() => {
    const ecg = document.getElementById('ecg') as HTMLCanvasElement;
    const px = ecg.getContext('2d')!.getImageData(0, 0, ecg.width, ecg.height).data;
    const y = Math.floor(ecg.height / 2);
    let sx = 0;
    let nx = 0;
    // el cursor es celeste (#5cc8ff, con su borde suavizado); la traza del ECG es verde y la respiración, azul oscuro
    for (let x = 0; x < ecg.width; x++) {
      const i = (y * ecg.width + x) * 4;
      if (px[i + 2] > 180 && px[i + 1] > 140 && px[i] < 150) {
        sx += x;
        nx++;
      }
    }
    return nx ? sx / nx : null;
  });

/** Imagen mostrada (una muestra de sus píxeles), cuadro del cine en pantalla y cursor del ECG. */
async function cineShot(page: Page) {
  const shot = await page.evaluate(() => {
    const r = window.__vexusTest!.sim().renderer;
    const d = r.readDisplay();
    const gray: number[] = [];
    for (let i = 0; i < d.gray.length; i += 13) gray.push(d.gray[i]);
    return {
      gray,
      t: r.cineShownFrame?.t ?? null,
      tEnd: r.cineCount ? r.cineFrame(r.cineCount - 1).t : null,
      times: Array.from({ length: r.cineCount }, (_, i) => r.cineFrame(i).t),
    };
  });
  return { ...shot, cursorX: await ecgCursorX(page) };
}

test('cine (decisión 80): congelar y retroceder ~1 s cambia la imagen y mueve el cursor del ECG; al final, el cuadro congelado', async ({
  page,
}) => {
  budget(300_000);
  const errors = await bootWithoutErrors(page, '?e2e=app');
  await expect(page.locator('#live-chip')).toHaveText('En vivo');
  // el anillo guarda cuadros a ≤ 20 Hz del reloj de la simulación (con SwiftShader, todos: ≤ 0,25 s por cuadro)
  const span = () =>
    page.evaluate(() => {
      const r = window.__vexusTest!.sim().renderer;
      return r.cineCount > 1 ? r.cineFrame(r.cineCount - 1).t - r.cineFrame(0).t : 0;
    });
  await withinSimSeconds(page, 4, 'el cine guarda más de 1,6 s', async () => {
    const x = await span();
    return x > 1.6 || `${x.toFixed(2)} s guardados`;
  });
  // El cuadro del cine en pantalla (su instante): se lee sin tocar la GPU. `cineShot` lee la imagen con readPixels, que
  // espera a que la GPU acabe lo pendiente (con SwiftShader, hasta 35 s en CI): antes se sondeaba con él y una sola
  // lectura agotaba el plazo de 30 s con el valor de antes del primer cuadro congelado (null)
  const shownT = () => page.evaluate(() => window.__vexusTest!.sim().renderer.cineShownFrame?.t ?? null);
  await page.keyboard.press(' ');
  // el rótulo y el cine se dibujan en el cuadro siguiente
  await withinFrames(
    page,
    2,
    'Congelado',
    async () => (await textOf(page, '#live-chip')) === 'Congelado' || (await textOf(page, '#live-chip')),
  );
  await expect(page.locator('#cine')).toBeVisible();
  // congelada, el cine está en su último cuadro: el congelado
  await withinFrames(page, 2, 'el cine muestra un cuadro', async () => (await shownT()) !== null || 'ninguno');
  const end = await cineShot(page);
  expect(end.t, JSON.stringify(end.times)).toBe(end.tEnd);
  expect(end.cursorX, 'cursor del ECG').not.toBeNull();
  // ~1 s atrás con ←: el cuadro más cercano a t_final − 1 s
  const target = end.times.reduce(
    (best, t, i) => (Math.abs(t - (end.tEnd! - 1)) < Math.abs(end.times[best] - (end.tEnd! - 1)) ? i : best),
    0,
  );
  for (let k = 0; k < end.times.length - 1 - target; k++) await page.keyboard.press('ArrowLeft');
  await withinFrames(page, 2, 'el cine ~1 s atrás', async () => {
    const t = await shownT();
    return t === end.times[target] || `cuadro en ${t} s (se esperaba ${end.times[target]} s)`;
  });
  await withinFrames(page, 2, 'el instante del cuadro', contains(page, '#cine-time', /^−\d,\d\d s$/));
  // La tecla cambia el cuadro en su propio evento; las franjas se redibujan en la vuelta siguiente del bucle
  await withinFrames(page, 2, 'el cursor del ECG deja el cuadro final', async () => {
    const x = await ecgCursorX(page);
    return (x !== null && x < end.cursorX!) || `cursor en ${x}, el final en ${end.cursorX}`;
  });
  const back = await cineShot(page);
  const tag = JSON.stringify({ end: { t: end.t, x: end.cursorX }, back: { t: back.t, x: back.cursorX }, target, times: end.times });
  expect(Math.abs(back.t! - (end.tEnd! - 1)), tag).toBeLessThan(0.3);
  // otra imagen: respirando, el tejido se mueve en 1 s (de 2,6 a 8,8 grises de media según la fase; si el cine enseñara siempre el
  // último cuadro, como mucho 1,3) y el cursor, ~1 s a la izquierda
  const mad = back.gray.reduce((a, g, i) => a + Math.abs(g - end.gray[i]), 0) / back.gray.length;
  expect(mad, tag).toBeGreaterThan(2);
  const pxPerSec = await page.evaluate(() => {
    const s = window.__vexusTest!.sim();
    const ecg = document.getElementById('ecg') as HTMLCanvasElement;
    return ecg.width / (ecg.clientWidth / (s.pw.sweepMmS * 3.2));
  });
  expect(end.cursorX! - back.cursorX!, tag).toBeGreaterThan(0.6 * pxPerSec * (end.t! - back.t!));
  // Fin: el último cuadro, el de la congelación, idéntico píxel a píxel
  await page.keyboard.press('End');
  await withinFrames(page, 2, 'el cine en el último cuadro', async () => {
    const t = await shownT();
    return t === end.t || `cuadro en ${t} s (se esperaba ${end.t} s)`;
  });
  await withinFrames(page, 2, 'el cursor del ECG en el último cuadro', async () => {
    const x = await ecgCursorX(page);
    return x === end.cursorX || `cursor en ${x}, se esperaba ${end.cursorX}`;
  });
  const again = await cineShot(page);
  expectSameImage(again.gray, end.gray, tag);
  // al descongelar el cine se va y la imagen vuelve a correr
  await page.keyboard.press(' ');
  await expect(page.locator('#cine')).toBeHidden();
  await expect(page.locator('#live-chip')).toHaveText('En vivo');
  expect(errors).toEqual([]);
});

test('modo M (decisión 80): línea M sobre la VCI subxifoidea; su banda cambia con la respiración y el colapso medido coincide con la verdad', async ({
  page,
}) => {
  budget(360_000);
  // más alto: la franja M crece (34 % del alto) y los calibres, de píxeles enteros, son más finos
  await page.setViewportSize({ width: 1280, height: 1000 });
  const errors = await bootWithoutErrors(page);
  // `?e2e=1` arranca en apnea; este ejercicio evalúa un ciclo respiratorio adquirido.
  await page.locator('#apnea').press('Enter');
  await expect(page.locator('#apnea')).toHaveAttribute('aria-pressed', 'false');
  // una mirada: con SwiftShader (≤ 4 cuadros por segundo) la composición espacial promedia 0,75 s de cuadros y
  // suaviza la anchura de la banda (con GPU real, 50 ms)
  await page.evaluate(() => {
    window.__vexusTest!.setCompound(false);
    window.__vexusTest!.goToStartPoint('subxiphoid');
  });
  await page.locator('#mode-m').click();
  await expect(page.locator('#mode-m')).toHaveClass(/active/);
  await expect(page.locator('#mmode')).toBeVisible();
  // Barrido a 25 mm/s y, con el teclado, de 18 a 16 cm de profundidad en el banco de modo M.
  const acquire = page.locator('#tabpanel-adquirir');
  const mode = acquire.getByRole('button', { name: 'Modo M', exact: true });
  await expect(mode).toHaveAttribute('aria-expanded', 'false');
  await mode.click();
  await expect(mode).toHaveAttribute('aria-expanded', 'true');
  const speed = acquire.getByRole('group', { name: 'Barrido', exact: true }).getByRole('button', { name: '25', exact: true });
  await speed.click();
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  for (let k = 0; k < 2; k++) await page.keyboard.press('[');
  await withinFrames(page, 2, 'profundidad adquirida', contains(page, '#hud-tr', '16 cm'));
  // La franja M encoge el contenedor de la imagen al instante (CSS); el lienzo y la geometría presentada se reajustan en
  // el cuadro siguiente (`fitCanvases`): antes de él, el punto de clic sale de la presentación estirada y deja de valer.
  await withinFrames(page, 3, 'sector reajustado a la franja M', async () =>
    page.evaluate(() => {
      const c = document.getElementById('gl') as HTMLCanvasElement;
      const d = window.__vexusTest!.sim().renderer.display;
      const h = Math.max(240, Math.floor(c.clientHeight * Math.min(2, devicePixelRatio)));
      return (
        (c.height === h && d.width === c.width && d.height === c.height) ||
        `lienzo ${c.width}×${c.height}, caja ${c.clientWidth}×${c.clientHeight}, presentación ${d.width}×${d.height}`
      );
    }),
  );
  // la línea M donde la pone el operador (VExUS): a través de la VCI 2 cm por debajo de la desembocadura de la suprahepática
  // derecha (z −47), según la anatomía de CPU. La más perpendicular del tramo sobrestimaría el colapso: el eco especular de la
  // pared de enfrente, máximo de frente, se come 1–1,5 mm de la luz (decisión 80, `m-mode-lumen-blooming`)
  const line = await page.evaluate((blood) => {
    const s = window.__vexusTest!.sim();
    const tr = s.transducer;
    const fr = s.frame;
    const targetZ = -47;
    // La línea queda fija y la cava sube y baja 10 mm: el nivel se elige a media excursión, no en la fase de este instante.
    // Elegido en espiración, al inspirar barría la desembocadura, más ancha, y la banda dejaba de seguir al diámetro.
    const midway = { ...s.sample, resp: { ...s.sample.resp, diaphragmCaudalMm: 5 } };
    let best: { theta: number; r0: number; r1: number; dz: number } | null = null;
    for (let i = 0; i < tr.lines; i++) {
      const theta = -tr.halfSector + (2 * tr.halfSector * i) / (tr.lines - 1);
      const d = [0, 1, 2].map((k) => fr.axial[k] * Math.cos(theta) + fr.lateral[k] * Math.sin(theta));
      const n = Math.hypot(d[0], d[1], d[2]);
      let r0 = -1;
      let r1 = -1;
      let z = 0;
      for (let r = 60; r < s.bmode.depthMm - 5; r += 0.5) {
        const R = tr.curvatureRadius + r;
        const q = s.anatomy.classifyWorld(
          [fr.curvatureCenter[0] + (d[0] / n) * R, fr.curvatureCenter[1] + (d[1] / n) * R, fr.curvatureCenter[2] + (d[2] / n) * R],
          midway,
        );
        if ((q.vessel === 'ivcInfra' || q.vessel === 'ivcSupra') && q.tissue === blood) {
          if (r0 < 0) r0 = r;
          r1 = r;
          z = q.material[2];
        } else if (r0 >= 0) break;
      }
      if (r0 >= 0 && (!best || Math.abs(z - targetZ) < best.dz)) best = { theta, r0, r1, dz: Math.abs(z - targetZ) };
    }
    if (!best) return null;
    // el punto de la imagen donde el alumno haría clic (píxeles de la ventana)
    const p = s.renderer.beamToPixel(best.theta, (best.r0 + best.r1) / 2, tr);
    const c = document.getElementById('gl') as HTMLCanvasElement;
    const rect = c.getBoundingClientRect();
    const handle = s.renderer.beamToPixel(s.mmode.theta, (best.r0 + best.r1) / 2, tr);
    return {
      ...best,
      x: rect.left + (p.x * rect.width) / c.width,
      y: rect.top + (p.y * rect.height) / c.height,
      handleX: rect.left + (handle.x * rect.width) / c.width,
      handleY: rect.top + (handle.y * rect.height) / c.height,
    };
  }, Tissue.Blood);
  expect(line, 'ninguna línea cruza la VCI').not.toBeNull();
  expect(line!.dz, JSON.stringify(line)).toBeLessThan(3);
  // El asa se arrastra, aquí 60 px hacia el otro lado, y un clic fuera de ella lleva la línea a la VCI (a menos de 10 px la agarraría).
  const theta = () => page.evaluate(() => window.__vexusTest!.sim().mmode.theta);
  const start = await theta();
  const away = line!.x < line!.handleX ? 60 : -60;
  await page.mouse.move(line!.handleX, line!.handleY);
  await page.mouse.down();
  await page.mouse.move(line!.handleX + away, line!.handleY);
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await theta()) - start)).toBeGreaterThan(0.05);
  await page.mouse.click(line!.x, line!.y);
  await expect.poll(theta).toBeCloseTo(line!.theta, 2);
  // Un drag iniciado antes de congelar no puede mover la guía sobre una adquisición congelada.
  const heldTheta = await theta();
  await page.mouse.move(line!.x, line!.y);
  await page.mouse.down();
  await page.keyboard.press(' ');
  await withinFrames(
    page,
    2,
    'Congelado durante drag M',
    async () => (await textOf(page, '#live-chip')) === 'Congelado' || 'aún no congelado',
  );
  await page.mouse.move(line!.x + 50, line!.y);
  expect(await theta()).toBe(heldTheta);
  await page.mouse.up();
  await page.keyboard.press(' ');
  // la franja cubre un ciclo respiratorio y medio (14/min: 4,3 s; con SwiftShader, ≤ 0,25 s por cuadro): se mide sobre
  // lo que cubre, y la verdad en el mismo intervalo
  const sv = await page.evaluate(() => (document.getElementById('mmode') as HTMLCanvasElement).clientWidth / (25 * 3.2));
  const span = () =>
    page.evaluate(() => {
      const m = window.__vexusTest!.sim().renderer.mStrip;
      return m.count > 1 ? m.time(m.count - 1) - m.time(0) : 0;
    });
  await withinSimSeconds(page, 10, 'la franja M cubre más de 7 s', async () => {
    const x = await span();
    return x > 7 || `${x.toFixed(2)} s en la franja`;
  });
  const measure = page.locator('#measure');
  await measure.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.measure-hint')).toContainText('Calibre 1/2, punto 1/2');
  await withinFrames(
    page,
    2,
    'Congelado',
    async () => (await textOf(page, '#live-chip')) === 'Congelado' || (await textOf(page, '#live-chip')),
  );
  // la luz de la VCI en la franja que se ve (el lienzo #mmode), en el centro del tramo de cada columna: el núcleo oscuro
  // (la racha más larga de grises < 50 cerca de la luz) y sus bordes donde el gris cruza la mitad entre la luz y el pico
  // de la pared (en 3 mm), interpolados: donde el operador pone los calibres, de borde interno a borde interno
  const band = await page.evaluate(
    ({ r0, r1, sv }) => {
      const s = window.__vexusTest!.sim();
      const m = s.renderer.mStrip;
      const tR = s.physiology.clock.t;
      const cv = document.getElementById('mmode') as HTMLCanvasElement;
      const [W, H, depth] = [cv.width, cv.height, m.depthMm];
      const img = cv.getContext('2d')!.getImageData(0, 0, W, H).data;
      const k0 = Math.max(0, Math.floor(((r0 - 12) / depth) * H));
      const k1 = Math.min(H - 1, Math.ceil(((r1 + 12) / depth) * H));
      const w3 = Math.round((3 / depth) * H);
      const samples = s.physiology.samples;
      const out: { t: number; x: number; top: number; bottom: number; dAp: number }[] = [];
      // la primera columna cubre un intervalo desconocido: desde la segunda; lejos de la escala del borde derecho
      for (let i = 1; i < m.count; i++) {
        const t = m.time(i);
        const x = Math.floor(((m.time(i - 1) + t) / 2 - (tR - sv)) * (W / sv));
        if (t > tR || x < 0 || x >= W - 45) continue;
        const g = Array.from({ length: H }, (_, y) => img[(y * W + x) * 4]);
        let best = [0, -1];
        let start = -1;
        for (let k = k0; k <= k1 + 1; k++) {
          const dark = k <= k1 && g[k] < 50;
          if (dark && start < 0) start = k;
          if (!dark && start >= 0) {
            if (k - start > best[1] - best[0] + 1) best = [start, k - 1];
            start = -1;
          }
        }
        const run = g.slice(best[0], best[1] + 1).sort((a, b) => a - b);
        const lumen = run[Math.floor(run.length / 2)];
        const edges = [-1, 1].map((dir) => {
          const from = dir < 0 ? best[0] : best[1];
          let peak = 0;
          for (let j = 1; j <= w3; j++) peak = Math.max(peak, g[from + dir * j]);
          const mid = (lumen + peak) / 2;
          for (let j = 0; j < w3; j++) {
            const a = g[from + dir * j];
            const b = g[from + dir * (j + 1)];
            if (a < mid && b >= mid) return from + dir * (j + (mid - a) / (b - a));
          }
          return from;
        });
        let near = samples[0];
        for (const q of samples) if (Math.abs(q.t - t) < Math.abs(near.t - t)) near = q;
        // píxel y → profundidad de su centro, (y + ½)/H
        out.push({ t, x, top: ((edges[0] + 0.5) / H) * depth, bottom: ((edges[1] + 0.5) / H) * depth, dAp: near.ivc.dApMm });
      }
      const tL = out[0].t;
      let max = -Infinity;
      let min = Infinity;
      for (const q of samples)
        if (q.t >= tL && q.t <= tR) {
          max = Math.max(max, q.ivc.dApMm);
          min = Math.min(min, q.ivc.dApMm);
        }
      return { out, truth: { max, min, ci: (100 * (max - min)) / max }, tR, depth };
    },
    { r0: line!.r0, r1: line!.r1, sv },
  );
  const w = band.out.map((c) => c.bottom - c.top);
  const d = band.out.map((c) => c.dAp);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const [mw, md] = [mean(w), mean(d)];
  const corr =
    w.reduce((a, x, i) => a + (x - mw) * (d[i] - md), 0) /
    Math.sqrt(w.reduce((a, x) => a + (x - mw) ** 2, 0) * d.reduce((a, x) => a + (x - md) ** 2, 0));
  // Dónde pone el operador los calibres: en el máximo y el mínimo de la ENVOLVENTE de la banda, no en una columna suelta.
  // Cada columna de la franja es un cuadro, así que cuántas hay en 7 s depende de los fps (decenas con SwiftShader, cientos con
  // GPU real) y los extremos de columnas sueltas son extremos del ruido. La envolvente es la media de los bordes en ±0,3 s de
  // simulación alrededor de cada columna (±7 % del ciclo respiratorio de 4,3 s, que apenas achata el máximo y el mínimo),
  // independiente de los fps.
  const HALF_WINDOW_S = 0.3;
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const t0 = band.out[0].t;
  const tEnd = band.out[band.out.length - 1].t;
  const around = (i: number) => band.out.filter((c) => Math.abs(c.t - band.out[i].t) <= HALF_WINDOW_S);
  const env = band.out.map((_, i) => {
    const win = around(i);
    const top = mean(win.map((c) => c.top));
    const bottom = mean(win.map((c) => c.bottom));
    return { top, bottom, width: bottom - top, columns: win.length };
  });
  // solo columnas con la ventana entera dentro de la franja
  const inner = band.out.map((_, i) => i).filter((i) => band.out[i].t - HALF_WINDOW_S >= t0 && band.out[i].t + HALF_WINDOW_S <= tEnd);
  const iMax = inner.reduce((best, i) => (env[i].width > env[best].width ? i : best), inner[0]);
  const iMin = inner.reduce((best, i) => (env[i].width < env[best].width ? i : best), inner[0]);
  const ciBand = (100 * (env[iMax].width - env[iMin].width)) / env[iMax].width;
  // Lo que la envolvente deja de ver, columna a columna: el ruido de cada columna respecto a la recta que une su anchura
  // con la verdad (mediana del desvío absoluto: 0,07–0,13 mm con GPU real; techo 0,6). Una columna mal escrita o con el borde
  // saltando por el moteado de la pared lo sube.
  const slope = w.reduce((a, x, i) => a + (x - mw) * (d[i] - md), 0) / d.reduce((a, x) => a + (x - md) ** 2, 0);
  const residual = median(w.map((x, i) => Math.abs(x - (mw + slope * (d[i] - md)))));
  // informativo: la verdad con la misma envolvente (sus extremos en ±0,3 s); la cota es la verdad continua
  const dEnv = band.out.map((_, i) => mean(around(i).map((c) => c.dAp)));
  const jMax = inner.reduce((best, i) => (dEnv[i] > dEnv[best] ? i : best), inner[0]);
  const jMin = inner.reduce((best, i) => (dEnv[i] < dEnv[best] ? i : best), inner[0]);
  const ciTruthEnv = (100 * (dEnv[jMax] - dEnv[jMin])) / dEnv[jMax];
  // la anchura en espiración (el diámetro de la verdad por encima de su mediana) y en inspiración
  const dMed = [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)];
  const wOf = (hi: boolean) => mean(w.filter((_, i) => d[i] > dMed === hi));
  const tag = JSON.stringify({
    n: w.length,
    corr,
    ciBand,
    ciTruthEnv,
    residual,
    slope,
    truth: band.truth,
    wMax: env[iMax],
    wMin: env[iMin],
    wExp: wOf(true),
    wIns: wOf(false),
    line,
  });
  test.info().annotations.push({ type: 'modo M', description: tag });
  test.info().annotations.push({
    type: 'modo M: t, anchura, dAp',
    description: JSON.stringify(band.out.map((c, i) => [c.t, w[i], d[i]].map((v) => +v.toFixed(2)))),
  });
  // la banda es la VCI en todas las columnas y su anchura sigue a la respiración (el diámetro AP de la verdad)
  expect(w.length, tag).toBeGreaterThan(12);
  expect(Math.min(...w), tag).toBeGreaterThan(5);
  expect(Math.max(...w), tag).toBeLessThan(25);
  expect(env[iMax].width - env[iMin].width, tag).toBeGreaterThan(2);
  expect(env[iMax].columns, tag).toBeGreaterThanOrEqual(2);
  expect(env[iMin].columns, tag).toBeGreaterThanOrEqual(2);
  expect(wOf(true) - wOf(false), tag).toBeGreaterThan(1);
  expect(corr, tag).toBeGreaterThan(0.6);
  expect(residual, tag).toBeLessThan(0.6);
  expect(Math.abs(ciBand - band.truth.ci), tag).toBeLessThanOrEqual(5);
  // los calibres de la pestaña Medir sobre la franja congelada: de borde a borde de la envolvente en la columna más ancha
  // y en la más estrecha, con clics enteros accesibles al alumno. Su incertidumbre de resolución es visible.
  const box = (await page.locator('#mmode').boundingBox())!;
  const clicked: number[] = [];
  const pixels: number[] = [];
  for (const i of [iMax, iMin]) {
    const c = band.out[i];
    // el lienzo tiene densidad 1: su píxel x es el de la ventana
    const x = Math.round(box.x + c.x + 0.5);
    for (const r of [env[i].top, env[i].bottom]) {
      // El segundo extremo tiene peor resolución: verifica que no se pierden sus metadatos al fijar t.
      await page.locator('#mmode').evaluate((el, h) => (el.style.height = `${h}px`), clicked.length % 2 ? box.height / 2 : box.height);
      const pointBox = (await page.locator('#mmode').boundingBox())!;
      const y = Math.round(pointBox.y + (r / band.depth) * pointBox.height);
      clicked.push(((y - pointBox.y) / pointBox.height) * band.depth);
      pixels.push(band.depth / pointBox.height);
      await page.mouse.click(x, y);
    }
  }
  const result = page.locator('.result');
  await expect(result).toContainText(/VCI modo M: máx \d+,\d · mín \d+,\d mm → colapso \d+ %/);
  const ci = Number(/colapso (\d+) %/.exec((await result.textContent()) ?? '')![1]);
  // Separar calibración UI, redondeo de presentación y error físico. La tolerancia física sigue en ±5 puntos.
  const [d1, d2] = [Math.abs(clicked[1] - clicked[0]), Math.abs(clicked[3] - clicked[2])];
  const ciClicks = (100 * (Math.max(d1, d2) - Math.min(d1, d2))) / Math.max(d1, d2);
  expect(Math.abs(ci - ciClicks), `${tag} · calibres ${ci} % (puntos ${ciClicks.toFixed(1)} %)`).toBeLessThanOrEqual(0.51);
  const interval = /Resolución: ([\d,]+)–([\d,]+) %/.exec((await result.textContent()) ?? '')!;
  expect(interval, 'La incertidumbre de los clics debe ser visible al alumno').not.toBeNull();
  const [lo, hi] = [Number(interval[1].replace(',', '.')), Number(interval[2].replace(',', '.'))];
  const pixel = Math.max(...pixels);
  const max = Math.max(d1, d2);
  const min = Math.min(d1, d2);
  expect(lo).toBeCloseTo(Math.max(0, (100 * (max - pixel - min - pixel)) / (max - pixel)), 1);
  expect(hi).toBeCloseTo((100 * (max + pixel - Math.max(0, min - pixel))) / (max + pixel), 1);
  // ±0,05 exclusivamente por mostrar el intervalo con un decimal. La banda mantiene su gate físico ±5 arriba.
  expect(ciBand).toBeGreaterThanOrEqual(lo - 0.05);
  expect(ciBand).toBeLessThanOrEqual(hi + 0.05);
  expect(Math.max(lo - band.truth.ci, band.truth.ci - hi, 0), tag).toBeLessThanOrEqual(5);
  await test.info().attach('VCI M: resolución distinta por extremo', { body: await page.screenshot(), contentType: 'image/png' });
  // Un calibre de un píxel a baja altura CSS supera el mínimo de 1 mm, pero no resuelve colapso.
  await page.locator('#measure').click();
  await page.locator('#mmode').evaluate((el) => (el.style.height = '80px'));
  const smallBox = (await page.locator('#mmode').boundingBox())!;
  for (const dx of [40, 80]) {
    for (const dy of [40, 41]) await page.mouse.click(Math.round(smallBox.x + dx), Math.round(smallBox.y + dy));
  }
  await expect(result).toContainText('Resolución: 0,0–100,0 %');
  await expect(result).not.toContainText('NaN');
  expect(errors).toEqual([]);
});
