import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { STARTUP_PREFIX, type StartupEntry } from '../src/app/startupTrace';
import { BOOT_MS, budget } from './support';
import { comparisonState } from '../tools/fidelity/comparisonState';
import { captureBMode } from '../tools/fidelity/captureBMode';

test('compara imágenes registradas pese a distinto trabajo del receptor antes de adquirir', async ({ page }, info) => {
  // Congelar al terminar el segundo cuadro, desde la página, fija el arranque incluso si Playwright tarda en responder.
  budget(360_000, 2);
  await page.addInitScript((prefix) => {
    const debug = console.debug.bind(console);
    console.debug = (...args: unknown[]) => {
      debug(...args);
      const [message] = args;
      if (typeof message !== 'string' || !message.startsWith(prefix)) return;
      const entry = JSON.parse(message.slice(prefix.length)) as StartupEntry;
      if (entry.stage !== 'frame:second') return;
      console.debug = debug;
      queueMicrotask(() => document.querySelector<HTMLButtonElement>('#freeze')!.click());
    };
  }, STARTUP_PREFIX);
  const results: {
    raw: ReturnType<typeof comparisonState>;
    registered: ReturnType<typeof comparisonState>;
    rawHash: string;
    hash: string;
  }[] = [];
  for (let trial = 0; trial < 2; trial++) {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    // La otra persona con su torso de referencia: desde el corte (decisión 340) la aplicación carga s0028 sin ?abdomen=.
    await page.goto('/?e2e=app&abdomen=atlas&reference=1');
    await page.waitForFunction(() => window.__vexusTest?.sim().frozen, undefined, { timeout: BOOT_MS });
    await page.evaluate(comparisonState, { phase: 'prepare' as const, targetSeconds: 5 });
    // Ajustes sigue cerrado: abrirlo cambiaría el tamaño de la imagen que se compara.
    await page.locator('button', { hasText: /^Apnea espiratoria$/ }).evaluate((button: HTMLButtonElement) => button.click());
    await page.evaluate((extra) => {
      const sim = window.__vexusTest!.sim(),
        button = document.querySelector<HTMLButtonElement>('#freeze')!;
      button.click();
      try {
        for (let i = 0; i < extra; i++) sim.render();
      } finally {
        if (!sim.frozen) button.click();
      }
      if (sim.sample.t !== 5) throw new Error('El control del receptor avanzó la fisiología');
    }, trial * 11);
    const raw = await page.evaluate(comparisonState, { phase: 'capture' as const, targetSeconds: 30, view: 'portal' as const, frames: 6 });
    expect(await page.evaluate(() => window.__vexusTest!.sim().renderer.gl.getError()), 'adquisición sin errores WebGL').toBe(0);
    // El PNG conservado procede del mismo framebuffer congelado y encodeBMode.
    // Evitar otra lectura GPU y un Array.from por píxel conserva los mismos bytes (253).
    const captureHash = async (name: string) => {
      const path = info.outputPath(name);
      await captureBMode(page, path);
      return createHash('sha256').update(readFileSync(path)).digest('hex');
    };
    const rawHash = await captureHash(`unregistered-${trial}.png`);
    const registered = await page.evaluate(comparisonState, {
      phase: 'capture' as const,
      targetSeconds: 60,
      view: 'portal' as const,
      frames: 6,
      historyStartFrame: 25,
    });
    expect(await page.evaluate(() => window.__vexusTest!.sim().renderer.gl.getError()), 'registro sin errores WebGL').toBe(0);
    expect(registered).toMatchObject({
      time: 60,
      frozen: true,
      renderedFrame: 31,
      protocol: { receiverPhaseRegistered: true, receiverPhaseReset: false, historyStartFrame: 25, historyEndFrame: 31, frames: 7 },
    });
    const hash = await captureHash(`registered-${trial}.png`);
    results.push({ raw, registered, rawHash, hash });
    expect(errors).toEqual([]);
  }
  await info.attach('receiver-comparison.json', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
  expect(results[0].raw.sample).toEqual(results[1].raw.sample);
  // Control negativo: mismo instante y geometría con diferente fase del receptor.
  expect(results[0].raw.renderedFrame).not.toBe(results[1].raw.renderedFrame);
  expect(results[0].rawHash).not.toBe(results[1].rawHash);
  expect(results[0].registered.sample).toEqual(results[1].registered.sample);
  expect(results[0].registered.pose).toEqual(results[1].registered.pose);
  expect(results[0].registered.bmode).toEqual(results[1].registered.bmode);
  expect(results[0].hash).toBe(results[1].hash);
});
