import { expect, test } from '@playwright/test';
import { captureNoiseFloorsDb, columnBandEnvelopes } from '../src/doppler/spectral';
import { COLOR_DISPLAY_THRESHOLD } from '../src/ultrasound/renderer';
import { bootWithoutErrors, budget, pickWindow, windowAcquired } from './support';

test('el foco electrónico cambia el volumen de Color en el par interlobar de s0028', async ({ page }) => {
  budget(180_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028');
  const result = await page.evaluate(() => {
    const h = window.__vexusTest!;
    const s = h.sim();
    h.goToStartPoint('renal');
    h.setPose({ phi: 3.31368, z: -107.547, lift: 0, yaw: -0.48515, rock: -0.31897, tilt: -0.214226 });
    if (!s.color.enabled) document.querySelector<HTMLButtonElement>('#mode-color')!.click();
    s.equipment = { ...s.equipment, color: { ...s.color, theta0: -0.13, theta1: 0.1, r0: 82, r1: 102 } };
    function blood(focus: number) {
      h.setFocus(focus);
      s.render({ forceColor: true });
      return s.renderer.readColorField('raw').data.filter((_, k) => k % 4 === 2);
    }
    const center = blood(90);
    const near = blood(45);
    h.setHarmonic(!s.bmode.harmonic);
    const restored = blood(90);
    return {
      occupied: center.filter((f) => f > 0).length,
      changed: center.filter((f, i) => f !== near[i]).length,
      restored: center.every((f, i) => f === restored[i]),
    };
  });
  expect(result.occupied).toBeGreaterThan(0);
  expect(result.changed).toBeGreaterThan(0);
  expect(result.restored).toBe(true);
  expect(errors).toEqual([]);
});

test('en el par interlobar una sola puerta recoge las dos bandas que localiza el Color', async ({ page }) => {
  budget(180_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028&alumno');
  await page.selectOption('#case-select', 'normal-adult');
  await pickWindow(page, 'hepatorenal');
  await page.getByRole('button', { name: 'Apnea espiratoria', exact: true }).first().click();
  await page.locator('#mode-color').click();
  await page.locator('#mode-pw').click();
  const result = await page.evaluate((threshold) => {
    const h = window.__vexusTest!,
      s = h.sim();
    h.setPose({ phi: 3.31368, z: -107.547, lift: 0, yaw: -0.48515, rock: -0.31897, tilt: -0.214226 });
    // En este corte de la columna, el centro arterial está a 70,4 mm y el venoso a 73,6 mm.
    h.placeGateAt(0.142, 72);
    h.advance(2);
    let pairedFrames = 0;
    for (let i = 0; i < 12; i++) {
      h.advance(0.1);
      s.render({ forceColor: true });
      const { width, height, data } = s.renderer.readColorField();
      const box = s.color;
      const x = Math.floor(((s.pw.theta - box.theta0) * width) / (box.theta1 - box.theta0));
      const seen = (depth: number, sign: number) => {
        const y = Math.floor(((depth - box.r0) * height) / (box.r1 - box.r0));
        for (let j = y - 1; j <= y + 1; j++)
          for (let k = x - 1; k <= x + 1; k++) {
            const p = 4 * (j * width + k);
            if (data[p + 2] > 0 && data[p + 1] > threshold && sign * data[p] > 0) return true;
          }
        return false;
      };
      if (seen(70.4, 1) && seen(73.6, -1)) pairedFrames++;
    }
    const recent = () => s.spectral.columns.filter((c) => c.t > s.sample.t - 0.8).map((c) => ({ ...c, powerDb: Array.from(c.powerDb) }));
    const paired = recent(),
      composition = s.sampleVolume.lastComposition.vessels;
    h.placeGateAt(0, 45);
    h.advance(2);
    return { pairedFrames, paired, tissue: recent(), composition, outside: s.sampleVolume.lastComposition.bloodFraction };
  }, COLOR_DISPLAY_THRESHOLD);
  const pairedFraction = (rows: typeof result.paired) => {
    const cols = rows.map((c) => ({ ...c, powerDb: Float32Array.from(c.powerDb) }));
    expect(cols.length).toBeGreaterThan(20);
    const floors = captureNoiseFloorsDb(cols);
    return (
      cols.filter((c, i) => {
        const bands = columnBandEnvelopes(c, c.powerDb.length, floors[i]);
        return Math.min(bands.posHz, bands.negHz) > (2 * c.prfHz) / c.powerDb.length;
      }).length / cols.length
    );
  };
  expect(result.pairedFrames).toBeGreaterThan(0);
  expect(result.composition.interlobarArtery2).toBeGreaterThan(0.1);
  expect(result.composition.interlobarVein2).toBeGreaterThan(0.1);
  expect(pairedFraction(result.paired)).toBeGreaterThan(0.5);
  expect(result.outside).toBe(0);
  expect(pairedFraction(result.tissue)).toBeLessThan(0.1);
  expect(errors).toEqual([]);
});

test('la imagen final conserva los dos sentidos del Color renal en cada cuadro (decisión 592)', async ({ page }) => {
  budget(240_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
  await page.selectOption('#case-select', 'normal-adult');
  await page.getByRole('button', { name: 'Apnea espiratoria', exact: true }).click();
  await pickWindow(page, 'renal');
  // La ventana del riñón entra con Color (decisión 540): se espera a su anatomía antes de contar.
  await windowAcquired(page, 'renal');
  const frames = await page.evaluate(() => {
    const h = window.__vexusTest!,
      s = h.sim();
    h.advance(1);
    type Target = { fbo: WebGLFramebuffer; width: number; height: number };
    const r = s.renderer as unknown as { gl: WebGL2RenderingContext; presented?: Target; tPersist: Target[]; persistIndex: number };
    const out: [number, number][] = [];
    // Ocho cuadros en un segundo: un latido entero, con su diástole.
    for (let i = 0; i < 8; i++) {
      h.advance(0.125);
      s.render({ forceColor: true });
      // Lo que ve el alumno: el destino presentado, después de componer el color sobre el B.
      const t = r.presented ?? r.tPersist[r.persistIndex];
      const px = new Uint8Array(t.width * t.height * 4);
      r.gl.bindFramebuffer(r.gl.FRAMEBUFFER, t.fbo);
      r.gl.readPixels(0, 0, t.width, t.height, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px);
      r.gl.bindFramebuffer(r.gl.FRAMEBUFFER, null);
      let red = 0,
        blue = 0;
      for (let k = 0; k < px.length; k += 4) {
        const d = px[k] - px[k + 2];
        if (d > 40) red++;
        else if (d < -40) blue++;
      }
      out.push([red, blue]);
    }
    return out;
  });
  console.log('color renal final (rojo, azul) mínimo', Math.min(...frames.map((f) => f[0])), Math.min(...frames.map((f) => f[1])));
  // Mínimos de un latido en GPU real (por software, un 3–5 % más). Corte duro de un píxel: 174 rojos y 928 azules. Banda que
  // desvanecía hacia dentro: 130 y 756. Entrada gradual hacia fuera: 250 y 1051. El azul no pierde y el rojo gana.
  for (const [red, blue] of frames) {
    expect(red).toBeGreaterThan(210);
    expect(blue).toBeGreaterThan(900);
  }
  expect(errors).toEqual([]);
});
