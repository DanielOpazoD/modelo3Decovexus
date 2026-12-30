import { expect, test } from '@playwright/test';
import { M_SAMPLES } from '../src/ultrasound/mmode';
import { bootWithoutErrors, budget, withinSimSeconds } from './support';

test('modo M: el tejido quieto tiene grano de pulso a pulso, acotado (decisión 593)', async ({ page }) => {
  budget(240_000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  // `?e2e=1` arranca en apnea: sin respiración, lo que cambia de una columna a la siguiente es el pulso.
  const errors = await bootWithoutErrors(page);
  await page.evaluate(() => {
    window.__vexusTest!.setCompound(false);
    window.__vexusTest!.goToStartPoint('subxiphoid');
  });
  await page.locator('#mode-m').click();
  await expect(page.locator('#mmode')).toBeVisible();
  await withinSimSeconds(page, 8, 'la franja M cubre más de 2 s', async () => {
    const x = await page.evaluate(() => {
      const m = window.__vexusTest!.sim().renderer.mStrip;
      return m.count > 1 ? m.time(m.count - 1) - m.time(0) : 0;
    });
    return x > 2 || `${x.toFixed(2)} s en la franja`;
  });
  const rows = await page.evaluate(() => {
    const cv = document.getElementById('mmode') as HTMLCanvasElement;
    const [W, H] = [cv.width, cv.height];
    const img = cv.getContext('2d')!.getImageData(0, 0, W, H).data;
    // Las columnas con franja: las de la derecha, lejos de la escala del borde.
    const xs = Array.from({ length: 60 }, (_, i) => W - 60 - 2 * i);
    return Array.from({ length: H }, (_, y) => {
      const g = xs.map((x) => img[(y * W + x) * 4]);
      const mean = g.reduce((a, b) => a + b, 0) / g.length;
      return { mean, sd: Math.sqrt(g.reduce((a, b) => a + (b - mean) ** 2, 0) / g.length) };
    });
  });
  const median = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const tissue = rows.filter((r) => r.mean > 60 && r.mean < 170).map((r) => r.sd);
  console.log('modo M: filas de tejido', tissue.length, 'σ mediana', median(tissue).toFixed(2));
  // Sin grano, el tejido quieto daba σ 0,18 (rayas lisas); con ±3 dB, 6,3 niveles de gris en GPU real.
  expect(tissue.length).toBeGreaterThan(40);
  expect(median(tissue)).toBeGreaterThan(3);
  expect(median(tissue)).toBeLessThan(14);

  // Misma adquisición y eje temporal. Leer en la GPU una fila por muestra y comparar con las dos alturas de la consola.
  const sampling = await page.evaluate((samples) => {
    const r = window.__vexusTest!.sim().renderer;
    const gl = r.gl;
    const end = r.mStrip.time(r.mStrip.count - 1);
    const span = end - r.mStrip.time(0) + 0.5; // incluir también el negro anterior al primer pulso
    const width = 32;
    const slots = r.mStrip.pixelSlots(end, span, width);
    const read = (height: number) => {
      if (height > gl.drawingBufferHeight) throw new Error('No cabe la franja de referencia');
      r.drawMStrip(end, span, width, height);
      const rgba = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      return (x: number, y: number) => rgba[(y * width + x) * 4];
    };
    const native = read(samples);
    let worst = 0,
      gap = 0,
      contrast = 0;
    for (const height of [245, 306]) {
      const at = read(height);
      for (let y = 0; y < height; y++) {
        const pos = ((y + 0.5) * samples) / height - 0.5;
        const row = Math.floor(pos);
        for (let x = 0; x < width; x++) {
          const a = native(x, row),
            b = native(x, row + 1);
          if (slots[x] < 0) gap = Math.max(gap, at(x, y));
          contrast = Math.max(contrast, Math.abs(b - a));
          worst = Math.max(worst, Math.abs(at(x, y) - Math.round(a + (b - a) * (pos - row))));
        }
      }
    }
    r.represent();
    return { worst, gap, contrast, missing: slots.includes(-1), error: gl.getError() };
  }, M_SAMPLES);
  expect(sampling.error).toBe(0);
  expect(sampling.missing).toBe(true);
  expect(sampling.gap).toBe(0);
  expect(sampling.contrast).toBeGreaterThan(10);
  expect(sampling.worst).toBeLessThanOrEqual(1); // redondeo de la textura R8
  expect(errors).toEqual([]);
});
