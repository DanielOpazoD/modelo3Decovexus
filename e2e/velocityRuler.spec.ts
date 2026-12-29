import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, windowAcquired, withinSimSeconds, pickWindow } from './support';

test('escala PW lateral: cero, inversión, tamaño y ECG alineados', async ({ page }, testInfo) => {
  budget(180_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  await page
    .locator('button', { hasText: /Apnea\s*esp/ })
    .first()
    .click();
  // Settle physiology before enabling the expensive IQ observer. Only the following
  // eight seconds are needed for this ruler/viewport test, not thirty discarded seconds.
  const warmup = await page.evaluate(() => {
    const sim = window.__vexusTest!.sim();
    const before = sim.physiology.clock.t;
    const enabled = sim.pw.enabled;
    window.__vexusTest!.advance(30);
    return { enabled, elapsed: sim.physiology.clock.t - before, columns: sim.pwChain.spectral.columns.length };
  });
  expect(warmup.enabled).toBe(false);
  expect(warmup.elapsed).toBeGreaterThanOrEqual(29.99);
  expect(warmup.columns).toBe(0);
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
      el.value = '40';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const settings = page.getByRole('button', { name: 'Ajustes de PW', exact: true });
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('slider', { name: 'Línea de base', exact: true })).toBeHidden();
  await settings.click();
  await expect(page.getByRole('slider', { name: 'Línea de base', exact: true })).toBeVisible();
  await page.getByRole('slider', { name: 'Línea de base', exact: true }).evaluate((el: HTMLInputElement) => {
    el.value = '0.25';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('#pw-scale')).toHaveAttribute('aria-label', /-20\.0 a 60\.0/);
  const acquired = await page.evaluate(() => {
    window.__vexusTest!.advance(8);
    const sim = window.__vexusTest!.sim();
    sim.render();
    const columns = sim.pwChain.spectral.columns;
    return {
      count: columns.length,
      span: columns.at(-1)!.t - columns[0].t,
      age: sim.physiology.clock.t - columns.at(-1)!.t,
      finite: columns.every((c) => c.powerDb.every(Number.isFinite)),
    };
  });
  expect(acquired.count).toBeGreaterThan(100);
  expect(acquired.span).toBeGreaterThanOrEqual(6);
  expect(acquired.age).toBeGreaterThanOrEqual(0);
  expect(acquired.age).toBeLessThan(0.15);
  expect(acquired.finite).toBe(true);
  await page.locator('#freeze').click();
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('venous-pw-lateral-scale-shift.png') });
  async function geometry() {
    return page.evaluate(() => {
      const box = (id: string) => {
        const r = document.getElementById(id)!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right };
      };
      return { ecg: box('ecg'), spectrum: box('spectrum'), scale: box('pw-scale') };
    });
  }
  for (const width of [1440, 800]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(async () => {
        const g = await geometry();
        return Math.abs(g.ecg.width - g.spectrum.width) + Math.abs(g.scale.height - g.spectrum.height) + Math.abs(g.scale.y - g.spectrum.y);
      })
      .toBeLessThan(1);
    const g = await geometry();
    expect(g.scale.x).toBeGreaterThanOrEqual(g.spectrum.right - 1);
    expect(g.scale.width).toBeGreaterThanOrEqual(50);
  }
  await page.getByRole('button', { name: 'Invertir espectro', exact: true }).click();
  await expect(page.locator('#pw-scale')).toHaveAttribute('aria-label', /-60\.0 a 20\.0/);
  await page.screenshot({ path: testInfo.outputPath('venous-pw-lateral-scale.png') });
  // Request a wider band; the B/PW flight schedule may limit the acquired PRF.
  // The asymmetric example above verifies ruler geometry, not a clinical velocity threshold.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Invertir espectro', exact: true }).click();
  await page
    .getByRole('slider', { name: 'Escala', exact: true })
    .last()
    .evaluate((el: HTMLInputElement) => {
      el.value = '80';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await page.getByRole('slider', { name: 'Línea de base', exact: true }).evaluate((el: HTMLInputElement) => {
    el.value = '0';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#freeze').click();
  await page.evaluate(() => {
    window.__vexusTest!.advance(8);
    window.__vexusTest!.sim().render();
  });
  await page.locator('#freeze').click();
  const sampling = await page.evaluate(() => {
    const sim = window.__vexusTest!.sim(),
      columns = sim.pwChain.spectral.columns,
      last = columns.at(-1)!;
    return {
      acquiredPrf: last.prfHz,
      effectivePrf: sim.pw.prfHz,
      requestedPrf: sim.equipment.pw.prfHz,
      f0Hz: sim.transducer.f0Doppler,
      bDepthMm: sim.bmode.depthMm,
      gateFarMm: sim.pw.depthMm + sim.pw.gateMm / 2,
      angle: sim.pw.angleCorrection,
      baseline: sim.pw.baselineShift,
      invert: sim.pw.invert,
      count: columns.filter((c) => c.prfHz === last.prfHz).length,
    };
  });
  // Independent Doppler/flight identities, read from actual spectral columns.
  // Displaying the unattainable request must fail this comparison.
  expect(sampling.angle).toBe(0);
  expect(sampling.baseline).toBe(0);
  expect(sampling.invert).toBe(false);
  expect(sampling.count).toBeGreaterThan(100);
  expect(sampling.acquiredPrf).toBe(sampling.effectivePrf);
  expect(sampling.acquiredPrf).toBeLessThan(sampling.requestedPrf);
  expect(sampling.acquiredPrf).toBeLessThanOrEqual(1540000 / (2 * (sampling.bDepthMm + sampling.gateFarMm)));
  expect((sampling.requestedPrf * 154000) / (4 * sampling.f0Hz)).toBeCloseTo(80, 1);
  const nyquist = (sampling.acquiredPrf * 154000) / (4 * sampling.f0Hz);
  const label = `Escala PW en cm/s: ${(-nyquist).toFixed(1)} a ${nyquist.toFixed(1)}, cero en la línea de base`;
  await expect(page.locator('#pw-scale')).toHaveAttribute('aria-label', label);
  expect(label).not.toContain('-80.0 a 80.0');
  await testInfo.attach('acquired-scale', { body: JSON.stringify(sampling, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: testInfo.outputPath('venous-pw-lateral-scale-renal.png') });
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('slider', { name: 'Corrección angular', exact: true }).fill('60');
  // La corrección de 60° duplica la velocidad rotulada para la misma PRF adquirida.
  await expect(page.locator('#pw-scale')).toHaveAccessibleName(
    `Escala PW en cm/s: ${(-2 * nyquist).toFixed(1)} a ${(2 * nyquist).toFixed(1)}, cero en la línea de base`,
  );
  await page.locator('#mode-pw').click();
  await expect(page.locator('#pw-scale')).not.toBeVisible();
  expect(errors).toEqual([]);
});

test('la línea de base PW se encuadra en ambos sentidos y cede al mando manual', async ({ page }) => {
  budget(220_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  await page.getByRole('button', { name: 'Apnea espiratoria', exact: true }).click();
  await pickWindow(page, 'splenorenal');
  await windowAcquired(page, 'splenorenal');
  await page.evaluate(() => window.__vexusTest!.advance(8));
  await page.locator('#mode-pw').click();
  await page.getByRole('tab', { name: 'Doppler', exact: true }).click();
  await page
    .getByRole('slider', { name: 'Escala', exact: true })
    .last()
    .evaluate((input: HTMLInputElement) => {
      input.value = '65';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await page.getByRole('button', { name: 'Ajustes de PW', exact: true }).click();
  const auto = page.getByRole('button', { name: 'Base automática', exact: true });
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  const state = () =>
    page.evaluate(() => {
      const s = window.__vexusTest!.sim();
      return { shift: s.pwDisplayBaseline, prf: s.pw.prfHz, acquired: s.spectral.columns.at(-1)?.prfHz, vessel: s.gateInfo?.vessel };
    });
  await page.evaluate(() => window.__vexusTest!.placeGateAt(0.078, 79.5));
  await withinSimSeconds(page, 8, 'base desplazada para la arteria', async () => {
    const q = await state();
    return (q.vessel === 'interlobarArteryLeft' && q.shift > 0.04 && q.acquired === q.prf) || JSON.stringify(q);
  });
  // Dentro de la vena: en (0,07; 75) la puerta tocaba también la arteria y la base se quedaba a cero según el latido.
  await page.evaluate(() => window.__vexusTest!.placeGateAt(0.066, 74.5));
  await withinSimSeconds(page, 8, 'base desplazada para la vena', async () => {
    const q = await state();
    return (q.vessel === 'interlobarVeinLeft' && q.shift < -0.04 && q.acquired === q.prf) || JSON.stringify(q);
  });
  await page.locator('#freeze').click();
  const venous = await state();
  expect(await state()).toEqual(venous);
  await page.getByRole('slider', { name: 'Línea de base', exact: true }).evaluate((input: HTMLInputElement) => {
    input.value = '0.2';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  expect(await state()).toEqual({ ...venous, shift: 0.2 });
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  expect(await state()).toEqual(venous);
  expect(errors).toEqual([]);
});
