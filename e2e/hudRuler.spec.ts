import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, withinFrames } from './support';

// La regla cae en el margen del lienzo o, si el sector es más estrecho, en su borde: los rótulos la siguen (decisión 593).
for (const [width, height] of [
  [1440, 900],
  [1500, 620],
] as const)
  test(`los rótulos de la derecha no tapan la regla de profundidad a ${width}×${height}, en vivo y congelado`, async ({ page }) => {
    budget(120_000);
    await page.setViewportSize({ width, height });
    const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028');
    await page.locator('#mode-pw').click();
    await expect(page.locator('#hud-br')).toContainText('Puerta PW');
    // Lo que hay en pantalla en este instante: el lienzo ya reajustado al espectro y la regla del cuadro mostrado.
    const read = () =>
      page.evaluate(() => {
        const s = window.__vexusTest!.sim();
        const cv = document.getElementById('overlay') as HTMLCanvasElement;
        const box = cv.getBoundingClientRect();
        const k = cv.width / box.width;
        const tr = s.renderer.displayedFrame?.anatomy.transducer ?? s.transducer;
        const sector = s.renderer.beamToPixel(-tr.halfSector, s.displayed.bmode.depthMm, tr).x;
        const right = (id: string) => {
          const spans = [...document.querySelectorAll(`#${id} span`)].map((e) => e.getBoundingClientRect());
          return spans.some((b) => b.width > 0 && b.height > 0) ? Math.max(...spans.map((b) => b.right)) : null;
        };
        return {
          canvas: `${cv.width}×${cv.height}`,
          spectrum: document.getElementById('spectrum')?.getBoundingClientRect().height ?? 0,
          ruler: box.left + Math.min(cv.width - 34 * k, sector) / k,
          top: right('hud-tr'),
          bottom: right('hud-br'),
        };
      });
    for (const frozen of [false, true]) {
      if (frozen) {
        await page.locator('#freeze').click();
        await withinFrames(
          page,
          3,
          'Congelado',
          async () => (await page.locator('#live-chip').textContent()) === 'Congelado' || 'aún en vivo',
        );
      }
      // El espectro encoge el contenedor al instante y el lienzo se reajusta en el cuadro siguiente: se espera a que la
      // lectura se repita igual, con el espectro en pantalla y los dos rótulos visibles.
      let last = '';
      await withinFrames(page, 20, 'geometría reajustada con el espectro', async () => {
        const now = JSON.stringify(await read());
        const stable = now === last;
        last = now;
        return stable || now;
      });
      const r = await read();
      expect(r.spectrum, JSON.stringify(r)).toBeGreaterThan(50);
      expect(r.top, JSON.stringify(r)).not.toBeNull();
      expect(r.bottom, JSON.stringify(r)).not.toBeNull();
      expect(r.top!, JSON.stringify(r)).toBeLessThanOrEqual(r.ruler);
      expect(r.bottom!, JSON.stringify(r)).toBeLessThanOrEqual(r.ruler);
      console.log('regla', width, height, frozen ? 'congelado' : 'vivo', JSON.stringify(r));
    }
    expect(errors).toEqual([]);
  });
