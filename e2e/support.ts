import { startPointsFor, type StartPoint } from '../src/app/startPoints';
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';
import { startupEntry, type StartupEntry } from '../src/app/startupTrace';
import { startupEvidenceSink } from '../tools/ci/e2eStartupEvidence';
import { gpuDiagnostic, observeGpuProgress } from './gpuProgress';

/**
 * Esperas de la e2e. Corre con SwiftShader (WebGL2 por CPU: el corredor de GitHub no tiene GPU) y lo que tarda un
 * cuadro cambia de un corredor a otro y de un día a otro (de décimas a varios segundos). Regla: se espera en cuadros
 * del bucle de la aplicación (`framesRendered`) o en tiempo de simulación, que es lo que la aplicación promete («el
 * HUD cambia en el cuadro siguiente», «la sonda llega en ~2 s»); nunca «n segundos de reloj». Los plazos en
 * milisegundos que quedan son del arranque (dominado por la compilación) o detectan un cuelgue.
 */

/**
 * Plazo del arranque hasta los primeros cuadros. Lo domina la compilación de los programas GLSL con SwiftShader: en el
 * corredor de GitHub, 23–26 s con una sola página (una caché de programas mayor, `--gpu-program-cache-size-kb`, no lo
 * cambia) y 15–35 s por prueba con un trabajador por corredor; con dos trabajadores eran 40–60 s (27-09-2026; 18,6 s a
 * mediados de septiembre, antes de las decisiones 84–90): en CI, 180 s. En un Mac con varias e2e a la vez (carga 20–60)
 * pasa de 120 s y llegó a agotar 180: en local, 300. El plazo solo detecta un arranque colgado.
 */
export const BOOT_MS = process.env.CI ? 180_000 : 300_000;

/** Plazo de una prueba: `boots` arranques más `workMs` de trabajo (medido en el corredor, con margen ×2 o más). */
export function budget(workMs: number, boots = 1): void {
  test.setTimeout(boots * BOOT_MS + workMs);
}

/**
 * Dos imágenes iguales, muestra a muestra. No uses `toEqual`: si difieren, calcular la diferencia de cientos de miles de números
 * bloquea Node y el plazo de la prueba, que corre en el mismo proceso, no salta (un fragmento de la CI estuvo 33 min colgado).
 */
export function expectSameImage(got: readonly number[], want: readonly number[], tag = 'imagen'): void {
  expect(got.length, `${tag}: muestras`).toBe(want.length);
  expect(
    got.findIndex((v, i) => v !== want[i]),
    `${tag}: primera muestra distinta`,
  ).toBe(-1);
}

/** Wait for the selected physical pose to be acquired, not fifty unnecessary software-rendered frames. */
export async function windowAcquired(page: Page, id: StartPoint['id']) {
  // La pose de la persona cargada: con s0028 (E2E_ABDOMEN=s0028, el corte) son las suyas, no las de la otra persona.
  const { person, ...torso } = await page.evaluate(() => {
    const s = window.__vexusTest!.sim().scene,
      t = s.torso;
    return { person: s.identity.person, a: t.a, b: t.b, profile: t.profile ? Array.from(t.profile) : undefined };
  });
  const target = startPointsFor({ ...torso, profile: torso.profile ? new Float32Array(torso.profile) : undefined }, { person }).find(
    (p) => p.id === id,
  )!;
  const expected = { phi: target.phi, z: target.z, yaw: target.yaw, rock: target.rock ?? 0, tilt: target.tilt ?? 0, lift: 0 };
  // ProbeAnimator converges in simulation time and snaps all six fields to the target.
  // Require BOTH the current probe and the displayed acquisition, with the existing test budget unchanged.
  await withinSimSeconds(page, 3, `pose adquirida de ${id}`, async () =>
    page.evaluate((expected) => {
      const s = window.__vexusTest!.sim(),
        a = s.renderer.displayedAnatomy;
      const matches = (pose: typeof expected) =>
        (Object.keys(expected) as Array<keyof typeof expected>).every((k) => Math.abs(pose[k] - expected[k]) < 1e-10);
      return (!!a && matches(s.pose) && matches(a.pose)) || 'sonda o adquisición aún en transición';
    }, expected),
  );
}

/** Elige una ventana como el alumno: abre su paso del examen, si está plegado, y la pulsa. */
export async function pickWindow(page: Page, id: string, act: 'click' | 'tap' = 'click'): Promise<void> {
  const card = page.locator(`[data-window="${id}"]`);
  const step = page.locator('.step', { has: card }).locator('.step-head');
  if ((await step.getAttribute('aria-expanded')) !== 'true') await step[act]();
  await card[act]();
}

/** Deja pasar `n` cuadros: la consola PW cuenta la señal nueva desde el cuadro que vio el último cambio de puerta. */
export async function frames(page: Page, n = 2): Promise<void> {
  const from = await framesRendered(page);
  await withinFrames(page, n + 1, `${n} cuadros`, async () => (await framesRendered(page)) >= from + n || 'pendiente');
}

/** Mide el vaso pedido con «Medir» y guarda la toma si es válida; devuelve lo que dice la línea del espectro y si guardó. */
export async function measurePw(page: Page, vessel: 'hepatic' | 'portal' | 'renal'): Promise<{ said: string; saved: boolean }> {
  const repeat = page.locator('#pw-repeat');
  if (await repeat.isVisible()) await repeat.click();
  const target = page.locator('#pw-target');
  if ((await target.inputValue()) !== vessel) {
    if (!(await target.isVisible())) await page.getByRole('tab', { name: 'Doppler', exact: true }).click();
    await target.selectOption(vessel);
  }
  await page.locator('#measure').click();
  const said = await page.locator('#pw-review-status').innerText();
  // «Guardar» solo se ofrece con una toma válida
  const saved = await page.locator('#pw-save').isVisible();
  if (saved) await page.locator('#pw-save').click();
  return { said, saved };
}

/**
 * Pide apnea en la barra, como el alumno antes del Doppler, y espera a adquirir la anatomía quieta. `?e2e=app` arranca con el
 * paciente respirando (decisión 535): la usan las pruebas de una medida, un plano o una imagen que no debe moverse.
 */
export async function holdBreath(page: Page): Promise<void> {
  const apnea = page.locator('#apnea');
  await apnea.press('Enter');
  await expect(apnea).toHaveAttribute('aria-pressed', 'true');
  await withinFrames(page, 3, 'anatomía adquirida en apnea', () =>
    page.evaluate(() => {
      const resp = window.__vexusTest!.sim().renderer.displayedAnatomy?.sample.resp;
      return (resp && !resp.cycling && resp.volume === 0) || `volumen ${resp?.volume}`;
    }),
  );
}

/** Cuadros completos del bucle de la aplicación desde el arranque (no cuenta los que dibujan los ganchos). */
export const framesRendered = (page: Page): Promise<number> => page.evaluate(() => window.__vexusTest!.framesRendered());

/** Reloj de la simulación (s). */
export const simTime = (page: Page): Promise<number> => page.evaluate(() => window.__vexusTest!.sim().physiology.clock.t);

const paces = new WeakMap<Page, { bootMs: number; t0: number; f0: number }>();

/**
 * Arranca la aplicación con los ganchos de prueba (`?e2e=1`: pose por defecto, fundamental y apnea; `?e2e=app`: como el
 * usuario, con el paciente respirando) y espera dos vueltas JS y la finalización GPU del primer cuadro. Devuelve la lista de errores de página y de consola, que cada prueba
 * exige vacía al final. Con `desk` abre además Ajustes y el plano anatómico, que el alumno encuentra cerrados (decisión 534): las
 * pruebas usan sus mandos.
 */
/**
 * Repite una prueba con otra persona del abdomen (`E2E_ABDOMEN=s0028`): fija ese `abdomen` en la consulta del
 * arranque. Sin la variable, la consulta del spec sin cambios.
 */
export function withAbdomen(query: string, abdomen = process.env.E2E_ABDOMEN): string {
  if (!abdomen) return query;
  const params = new URLSearchParams(query.replace(/^\?/, ''));
  params.set('abdomen', abdomen);
  return `?${params.toString()}`;
}

export async function bootWithoutErrors(page: Page, query = '?e2e=1&abdomen=legacy', { desk = true } = {}): Promise<string[]> {
  query = withAbdomen(query);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  // el registro de errores de la página anterior (una prueba con dos arranques) se guarda antes de dejarla
  await stashLoggedErrors(page);
  const t0 = Date.now();
  const evidence = startupEvidenceSink(process.env.E2E_STARTUP_EVIDENCE, {
    sourceSha: process.env.E2E_SOURCE_SHA ?? '',
    testId: test.info().testId,
    retry: test.info().retry,
    query,
  });
  evidence({ type: 'boot:begin' });
  const startup: StartupEntry[] = [];
  const collectStartup = (message: ConsoleMessage): void => {
    const entry = startupEntry(message.text());
    if (entry) {
      startup.push(entry);
      evidence({ type: 'boot:stage', entry });
    }
  };
  page.on('console', collectStartup);
  let bootCompleted = false;
  try {
    await observeGpuProgress(page);
    await page.goto(`/${query}`);
    // Dos vueltas JS pueden haber encolado trabajo que aún no completó la GPU.
    // La valla se registra en el host; el adjunto conserva el bloqueo aun sin respuesta de la página.
    let ready = { frames: false, gpu: false };
    await expect
      .poll(
        async () => {
          // Un error explícito ya es terminal: no consumir BOOT_MS esperando
          // cuadros que ese shader no puede producir. La aprobación sigue
          // exigiendo cero errores, dos vueltas JS y la valla GPU (223).
          if (errors.length || startup.some((entry) => entry.stage === 'ultrasound:gpu-failed')) return true;
          ready = {
            frames: (await page.evaluate(() => window.__vexusTest?.framesRendered() ?? -1)) >= 2,
            gpu: startup.some((entry) => entry.stage === 'ultrasound:gpu-ready'),
          };
          return ready.frames && ready.gpu;
        },
        {
          timeout: BOOT_MS,
          message: 'arranque: cuadro GPU listo o error explícito',
        },
      )
      .toBe(true);
    if (startup.some((entry) => entry.stage === 'ultrasound:gpu-failed'))
      throw new Error('arranque: ultrasound:gpu-failed; el primer cuadro no puede completar');
    expect(errors, 'arranque sin errores de página ni consola').toEqual([]);
    expect(ready, 'arranque: dos vueltas JS y primer cuadro confirmado por la GPU').toEqual({ frames: true, gpu: true });
    // El estado se escribe en el primer cuadro con más de250ms desde el anterior.
    await withinFrames(page, 30, 'estado con fps', async () => {
      const s = (await page.locator('#status').textContent()) ?? '';
      return /\d+ fps/.test(s) || `estado «${s}»`;
    });
    if (desk) {
      await page.evaluate(() => {
        for (const id of ['settings-toggle', 'cut-toggle'])
          document.querySelector<HTMLButtonElement>(`#${id}[aria-expanded='false']`)?.click();
      });
      // La columna de Ajustes estrecha la imagen al instante, pero el lienzo se ajusta en el cuadro siguiente, que con SwiftShader
      // (el 3D compila entonces sus programas) tarda más que los 15 s de `expect`: sin esperarlo se mide el lienzo de antes.
      await withinFrames(page, 3, 'lienzo ajustado con Ajustes abierto', async () =>
        page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('#gl')!;
          const width = Math.max(320, Math.floor(canvas.parentElement!.clientWidth * Math.min(2, devicePixelRatio)));
          return canvas.width === width || `lienzo de ${canvas.width} px para ${width}`;
        }),
      );
    }
    bootCompleted = true;
  } finally {
    page.off('console', collectStartup);
    evidence({ type: 'boot:end', completed: bootCompleted });
    // Ya está en el proceso de Playwright: conserva la última etapa aunque
    // el hilo de la página esté bloqueado y no pueda contestar page.evaluate.
    await test.info().attach('startup-stages', {
      body: JSON.stringify({ query, bootCompleted, stages: startup, lastObserved: startup.at(-1) ?? null }, null, 2),
      contentType: 'application/json',
    });
  }
  paces.set(page, { bootMs: Date.now() - t0, t0: Date.now(), f0: await framesRendered(page) });
  return errors;
}

/**
 * Si en `STALL_MS` no se completa ningún cuadro, el bucle está colgado o lanza en cada cuadro (un cuadro que lanza no
 * cuenta), y la espera falla con ese motivo en vez de agotar el plazo de la prueba. Un cuadro normal tarda 0,5–12 s en
 * el corredor, pero el primero tras recuperar el contexto recompila los programas, como el arranque (en un Mac cargado
 * pasó de 90 s): el mismo plazo que el arranque.
 */
const STALL_MS = BOOT_MS;

/**
 * Espera a que `check` se cumpla (devuelve `true`, o una descripción del estado para el mensaje de error) con un
 * plazo en cuadros: si el bucle completa `frames` cuadros más y sigue sin cumplirse, falla. Lo que dependa de la
 * cadencia de 250 ms del estado y el panel (la lectura de la sonda, las tarjetas, el panel docente) pide ≥ 20
 * cuadros: con GPU real son 15 a 60 fps; con SwiftShader cada cuadro ya pasa de 250 ms.
 */
export async function withinFrames(page: Page, frames: number, what: string, check: () => Promise<true | string>): Promise<void> {
  await test.step(`${what} (≤ ${frames} cuadros)`, async () => {
    const f0 = await framesRendered(page);
    let fSeen = f0;
    let seenAt = Date.now();
    for (;;) {
      if ((await check()) === true) return;
      const f = await framesRendered(page);
      if (f >= f0 + frames) {
        const last = await check();
        if (last === true) return;
        throw new Error(`${what}: no se cumple tras ${f - f0} cuadros del bucle — ${last}`);
      }
      if (f !== fSeen) [fSeen, seenAt] = [f, Date.now()];
      else if (Date.now() - seenAt > STALL_MS)
        throw new Error(`${what}: el bucle no completa ningún cuadro en ${STALL_MS / 1000} s (${f - f0} de ${frames}) — ${await check()}`);
      await page.waitForTimeout(100);
    }
  });
}

/**
 * Como `withinFrames`, con el plazo en segundos del reloj de la simulación (el bucle lo avanza con el tiempo real
 * entre cuadros, ≤ 0,25 s por cuadro): para lo que la aplicación hace en un tiempo dado, como la sonda que se desliza.
 * Exige cuadros completos (el reloj avanza antes de dibujar: un cuadro que lanza lo movería sin dibujar) y falla si
 * el reloj vuelve atrás (otro caso es otro simulador, con su reloj en cero) o si el bucle se cuelga.
 */
export async function withinSimSeconds(page: Page, seconds: number, what: string, check: () => Promise<true | string>): Promise<void> {
  await test.step(`${what} (≤ ${seconds} s de simulación)`, async () => {
    const t0 = await simTime(page);
    let fSeen = await framesRendered(page);
    let seenAt = Date.now();
    let tSeen = t0;
    let fAtT = fSeen;
    for (;;) {
      if ((await check()) === true) return;
      const t = await simTime(page);
      if (t < t0) throw new Error(`${what}: el reloj de la simulación volvió atrás (${t0} → ${t} s): ¿otro simulador?`);
      // la imagen congelada completa cuadros sin mover el reloj: la espera no acabaría nunca
      if (t !== tSeen) [tSeen, fAtT] = [t, await framesRendered(page)];
      else if ((await framesRendered(page)) - fAtT >= 20) throw new Error(`${what}: el reloj no avanza en 20 cuadros (¿imagen congelada?)`);
      if (t >= t0 + seconds) {
        const last = await check();
        if (last === true) return;
        throw new Error(`${what}: no se cumple tras ${(t - t0).toFixed(2)} s de simulación — ${last}`);
      }
      const f = await framesRendered(page);
      if (f !== fSeen) [fSeen, seenAt] = [f, Date.now()];
      else if (Date.now() - seenAt > STALL_MS)
        throw new Error(`${what}: el bucle no completa ningún cuadro en ${STALL_MS / 1000} s (t ${t} s) — ${await check()}`);
      await page.waitForTimeout(100);
    }
  });
}

/**
 * El reloj de la simulación avanza con cuadros completos: `frames` cuadros más y el reloj por delante. Un cuadro que
 * lanza (y lo informa al registro de errores, no a la consola) avanza el reloj antes de dibujar: no basta con el reloj.
 */
export async function clockRuns(page: Page, what: string, frames = 3): Promise<void> {
  const t1 = await simTime(page);
  const f1 = await framesRendered(page);
  await withinFrames(page, frames, what, async () => {
    const [t, f] = [await simTime(page), await framesRendered(page)];
    return (t > t1 && f >= f1 + 2) || `t ${t1} → ${t} s en ${f - f1} cuadros`;
  });
}

const allowedLogged = new WeakMap<Page, RegExp[]>();
const stashedLogged = new WeakMap<Page, string[]>();

/**
 * Guarda el registro de errores de la página actual antes de dejarla (otro arranque u otra dirección): `checkAfterEach`
 * lo exige vacío junto con el de la última página.
 */
export async function stashLoggedErrors(page: Page): Promise<void> {
  const logged = await page.evaluate(() => window.__vexusTest?.loggedErrors() ?? null).catch(() => null);
  if (logged) stashedLogged.set(page, [...(stashedLogged.get(page) ?? []), ...logged]);
}

/** Entradas del registro de errores de la aplicación que esta prueba provoca a propósito (p. ej. el contexto perdido). */
export function expectLoggedErrors(page: Page, patterns: RegExp[]): void {
  allowedLogged.set(page, [...(allowedLogged.get(page) ?? []), ...patterns]);
}

/**
 * Tras cada prueba: anota el arranque y el ritmo del bucle (lo que tarda un cuadro en el corredor, para calibrar los
 * plazos con datos) y, si la prueba pasó, exige vacío el registro de errores de la aplicación (`errorLog`), salvo lo
 * que la prueba declaró con `expectLoggedErrors`. Un `catch` informa ahí y no a la consola (CLAUDE.md, invariante 6):
 * sin esto, un bucle que lanza en cada cuadro pasaba por «sin errores».
 */
export function checkAfterEach(): void {
  test.afterEach(async ({ page }, info) => {
    const p = paces.get(page);
    if (!p) return;
    const f = await page.evaluate(() => window.__vexusTest?.framesRendered() ?? null).catch(() => null);
    const dt = (Date.now() - p.t0) / 1000;
    const n = f === null ? null : f - p.f0;
    info.annotations.push({
      type: 'ritmo del bucle',
      description: `arranque ${(p.bootMs / 1000).toFixed(1)} s; después ${n ?? '?'} cuadros en ${dt.toFixed(1)} s${n ? ` (${(dt / n).toFixed(2)} s/cuadro)` : ''}`,
    });
    if (info.status !== info.expectedStatus) {
      const diagnostic = await gpuDiagnostic(page).catch((error: unknown) => ({ unavailable: String(error) }));
      const body = JSON.stringify(diagnostic);
      await info.attach('failed-acquisition', { body, contentType: 'application/json' });
      // El reporte conserva también los errores internos: no van a la consola de la app.
      info.annotations.push({ type: 'adquisición al fallar', description: body });
      console.log(`::notice title=Adquisición al fallar::${body.replaceAll('%', '%25').replaceAll('\n', '%0A').replaceAll('\r', '%0D')}`);
      return;
    }
    const logged = [...(stashedLogged.get(page) ?? []), ...((await page.evaluate(() => window.__vexusTest?.loggedErrors() ?? null)) ?? [])];
    const allowed = allowedLogged.get(page) ?? [];
    expect(
      logged.filter((e) => !allowed.some((r) => r.test(e))),
      'registro de errores de la aplicación (errorLog)',
    ).toEqual([]);
  });
}
