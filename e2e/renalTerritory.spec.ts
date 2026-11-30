import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget } from './support';

for (const [id, pattern] of [
  ['normal-adult', 'continuo'],
  ['severe-congestion', 'monofásico'],
] as const) {
  test(`calibración territorial renal: captura adquirida ${id}`, async ({ page }, testInfo) => {
    budget(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=legacy&docente=1');
    await page.selectOption('#case-select', id);
    await page
      .locator('button', { hasText: /Apnea\s*esp/ })
      .first()
      .click();
    await page.locator('#mode-pw').click();
    expect(
      await page.evaluate(() => {
        const t = window.__vexusTest!;
        t.goToStartPoint('renal');
        return t.placeGate(['interlobarVein1', 'interlobarVein2', 'interlobarVein3']);
      }),
    ).toBe(true);
    await page.getByRole('tab', { name: 'Doppler', exact: true }).click();
    await page
      .getByRole('slider', { name: 'Escala', exact: true })
      .last()
      .evaluate((el: HTMLInputElement) => {
        el.value = '50';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const population = await page.evaluate(() => {
      const t = window.__vexusTest!;
      t.advance(30);
      t.advance(8);
      t.sim().render();
      const v = t.sim().sampleVolume;
      return { particles: v.particleCount, refined: v.refinedVessels.size, extras: v.extrasInRefinedBlood };
    });
    // Refinamiento dirigido (decisión 403): la sangre del vaso pequeño lleva cuatro veces más dispersores; el resto, los 320.
    expect(population.refined).toBeGreaterThan(0);
    expect(population.particles).toBeGreaterThan(320);
    expect(population.extras).toBe(true);
    await page.locator('#freeze').click();
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
    // Activating teacher mode changes the active tab; reveal the case only after acquisition.
    await page.locator('#debug-toggle').check({ force: true });
    await page.getByRole('tab', { name: 'Medir', exact: true }).click();
    await page.getByRole('button', { name: 'Renal', exact: true }).click();
    await page.getByRole('button', { name: 'Capturar', exact: true }).click();
    await expect(page.locator('.result')).toContainText(
      new RegExp(`Renal: máx. sist. [\\d.]+ · diást. [\\d.]+ · mín [-\\d.]+ cm/s → ${pattern}`),
    );
    console.log(JSON.stringify({ case: id, result: await page.locator('.result').innerText() }));
    await page.screenshot({ path: testInfo.outputPath(`venous-renal-territory-${id}.png`) });
    expect(errors).toEqual([]);
  });
}

for (const caseId of ['normal-adult', 'severe-congestion'] as const)
  test(`puerta arterial renal ${caseId}: no certifica continuidad venosa por error`, async ({ page }, testInfo) => {
    budget(240_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028&docente=1');
    await page.selectOption('#case-select', caseId);
    await page
      .locator('button', { hasText: /Apnea\s*esp/ })
      .first()
      .click();
    await page.locator('#mode-pw').click();
    expect(
      await page.evaluate(() => {
        const t = window.__vexusTest!;
        t.goToStartPoint('renal');
        t.setPose({ ...t.sim().pose, tilt: t.sim().pose.tilt - (2 * Math.PI) / 180 });
        // Search the actual acquired artery after moving the probe caudal to rib 11.
        // Its 0.5–1.35 mm radius requires the same 0.2 mm interior margin as the paired audit.
        return t.placeGate(['interlobarArtery1', 'interlobarArtery2', 'interlobarArtery3'], 0.2);
      }),
    ).toBe(true);
    await page.getByRole('tab', { name: 'Doppler', exact: true }).click();
    await page
      .getByRole('slider', { name: 'Escala', exact: true })
      .last()
      .evaluate((el: HTMLInputElement) => {
        el.value = '50';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const vessel = await page.evaluate(() => {
      const t = window.__vexusTest!;
      t.advance(30);
      t.advance(8);
      t.sim().render();
      const v = t.sim().sampleVolume;
      return {
        vessel: t.sim().gateInfo?.vessel,
        particles: v.particleCount,
        refined: [...v.refinedVessels],
        extras: v.extrasInRefinedBlood,
      };
    });
    expect(vessel.vessel).toMatch(/^interlobarArtery/);
    // Refinamiento dirigido (decisión 403): la sangre de la arteria pequeña lleva cuatro veces más dispersores; el resto, los 320.
    expect(vessel.refined.some((id) => id.startsWith('interlobarArtery'))).toBe(true);
    expect(vessel.particles).toBeGreaterThan(320);
    expect(vessel.extras).toBe(true);
    await page.locator('#freeze').click();
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
    // Activating teacher mode changes the active tab; reveal the case only after acquisition.
    await page.locator('#debug-toggle').check({ force: true });
    await page.getByRole('tab', { name: 'Doppler', exact: true }).click();
    await page.screenshot({ path: testInfo.outputPath(`venous-renal-arterial-spectrum-${caseId}.png`) });
    await page.getByRole('tab', { name: 'Medir', exact: true }).click();
    await page.getByRole('button', { name: 'Renal', exact: true }).click();
    await page.getByRole('button', { name: 'Capturar', exact: true }).click();
    await expect(page.locator('.result')).toContainText('no medible automáticamente');
    await expect(page.locator('.result')).toContainText('arteria');
    await expect(page.locator('.result')).not.toContainText('→ continuo');
    await page.screenshot({ path: testInfo.outputPath(`venous-renal-arterial-rejected-${caseId}.png`) });
    expect(errors).toEqual([]);
  });

test('Medir orienta al alumno cuando el PW deja la fase renal sin resolver', async ({ page }, testInfo) => {
  budget(240_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  const setSlider = (name: string, value: number) =>
    page
      .getByRole('slider', { name, exact: true })
      .last()
      .evaluate((el: HTMLInputElement, v) => {
        el.value = String(v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);

  await page.selectOption('#case-select', 'severe-congestion');
  await expect.poll(() => page.evaluate(() => window.__vexusTest!.sim().patient.id)).toBe('severe-congestion');
  await page.getByRole('button', { name: 'Apnea espiratoria', exact: true }).click();
  await page.evaluate(() => {
    const t = window.__vexusTest!;
    t.advance(Math.max(0, 30 - t.sim().physiology.clock.t));
    t.goToStartPoint('renal');
    // Deslizar el apoyo 3 mm hacia craneal evita la costilla en el mismo corte oblicuo tras idealizar la piel.
    t.setPose({ phi: 3.2661, z: -127.0311, yaw: -0.549, rock: 0.22655, tilt: -0.14592, lift: 0 });
    t.setFocus(90);
    // El mismo punto material de la tercera vena interlobar (489).
    t.placeGateAt(0.06241, 86.1);
  });
  await page.getByRole('tab', { name: 'Adquirir', exact: true }).click();
  await setSlider('Profundidad', 100);
  await page.locator('#mode-pw').click();
  const dopplerTab = page.getByRole('tab', { name: 'Doppler', exact: true });
  await dopplerTab.click();
  await setSlider('Escala', 60);

  const freeze = page.locator('#freeze');
  const capture = async (filter: number) => {
    await setSlider('Filtro de pared', filter);
    if ((await freeze.getAttribute('aria-pressed')) === 'true') await freeze.click();
    const acquired = await page.evaluate(() => {
      const t = window.__vexusTest!;
      t.advance(8);
      const sim = t.sim();
      sim.render();
      return { nyquist: sim.pwNyquistCms(), vessel: sim.gateInfo?.vessel, filter: sim.pw.wallFilterHz };
    });
    expect(acquired.nyquist).toBeCloseTo(60, 1);
    expect(acquired.vessel).toBe('interlobarVein3');
    expect(acquired.filter).toBe(filter);
    await freeze.click();
    await expect(freeze).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: /^Medir/ }).click();
    await page.getByRole('button', { name: 'Renal', exact: true }).click();
    await page.getByRole('button', { name: 'Capturar', exact: true }).click();
  };

  await capture(95);
  const result = page.locator('.result');
  const hint = 'Prueba a bajar el filtro de pared. Reduce la escala PW si la onda D cabe completa y sin plegamiento. Vuelve a capturar.';
  const announcement = page.locator('[aria-live="polite"]').filter({ hasText: hint });
  await expect(result).toContainText('fases no resolubles');
  await expect(result).toContainText(hint);
  await expect(announcement).toHaveCount(1);
  await result.screenshot({ path: testInfo.outputPath('renal-escala-aviso.png') });

  await dopplerTab.click();
  await capture(20);
  await expect(result).toContainText('monofásico (solo D)');
  await expect(result).not.toContainText(hint);
  await expect(announcement).toHaveCount(0);
  expect(errors).toEqual([]);
});
