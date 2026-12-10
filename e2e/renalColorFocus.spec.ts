import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget } from './support';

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
