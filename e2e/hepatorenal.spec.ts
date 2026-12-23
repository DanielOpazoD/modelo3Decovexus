import { test, expect, type Page } from '@playwright/test';
import { Tissue } from '../src/anatomy/tissues';
import { bootWithoutErrors, budget, checkAfterEach, pickWindow } from './support';
import { matchedBands, measureHepatorenal, type MatchedSample } from '../tools/fidelity/hepatorenalMeasurements';

async function acquiredTissueSamples(page: Page) {
  return page.evaluate(
    ({ liver, cortex, sinus }) => {
      const sim = window.__vexusTest!.sim();
      const renderer = sim.renderer;
      const shown = renderer.displayedAnatomy;
      if (!shown || !sim.frozen || sim.scene.identity.person !== 's0028') throw new Error('Falta la adquisición congelada de s0028');
      const { gray, width, height } = renderer.readDisplay();
      const transmission = renderer.readTransmission();
      const { frame, transducer, sample } = shown;
      const depth = sim.displayed.bmode.depthMm;
      const samples: MatchedSample[] = [];
      const sinusBands: { fat: number[]; other: number[] }[] = [];
      for (let y = 0; y < height; y += 2)
        for (let x = 0; x < width; x += 2) {
          const beam = renderer.pixelToBeam(x + 0.5, y + 0.5, transducer, depth);
          if (!beam || beam.r < 30 || beam.r > 160) continue;
          const { theta, r } = beam;
          const row = Math.min(transmission.samples - 1, Math.floor((r / depth) * transmission.samples));
          const line = Math.min(transmission.lines - 1, Math.floor((theta / (2 * transducer.halfSector) + 0.5) * transmission.lines));
          if (!(transmission.single[row * transmission.lines + line] > 0.01)) continue;
          const rho = transducer.curvatureRadius + r;
          const world = frame.curvatureCenter.map(
            (v, i) => v + rho * (frame.axial[i] * Math.cos(theta) + frame.lateral[i] * Math.sin(theta)),
          ) as [number, number, number];
          const c = sim.anatomy.classifyWorld(world, sample);
          if (c.tissue === sinus) {
            const label = sim.scene.person.cpu.regional!.s0028RenalInterior(c.material);
            const band = (sinusBands[Math.floor(r / 5)] ??= { fat: [], other: [] });
            (label === 3 ? band.fat : band.other).push(gray[y * width + x]);
          }
          if (c.boundaryDistance < 2 || c.interfaceDistance < 2 || (c.tissue !== liver && c.tissue !== cortex)) continue;
          samples.push({ tissue: c.tissue === liver ? 'liver' : 'cortex', depthMm: r, gray: gray[y * width + x] });
        }
      return { samples, sinusBands };
    },
    { liver: Tissue.Liver, cortex: Tissue.RenalCortex, sinus: Tissue.RenalSinus },
  );
}

checkAfterEach();
for (const reference of [false, true])
  test(`ventana hepatorrenal normal: adquisición y contraste emparejado (${reference ? 'referencia' : 's0028'})`, async ({
    page,
  }, info) => {
    budget(240_000);
    await bootWithoutErrors(page, reference ? '?e2e=1&abdomen=legacy&reference=1' : '?e2e=1&abdomen=s0028');
    const card = page.locator('[data-window="hepatorenal"]');
    await pickWindow(page, 'hepatorenal');
    await expect(card).toHaveAttribute('aria-current', 'true');
    await page.evaluate(() => {
      const t = window.__vexusTest!;
      t.goToStartPoint('hepatorenal');
      t.setCompound(true);
      t.setHarmonic(true);
      t.frameCostMs(6);
    });
    await page.locator('#freeze').evaluate((b: HTMLButtonElement) => b.click());
    await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#gl').evaluate((c: HTMLCanvasElement) => c.getContext('webgl2')!.finish());
    const clip = await page.locator('#gl').boundingBox();
    expect(clip).not.toBeNull();
    const path = info.outputPath('hepatorenal.png');
    await page.screenshot({ path, clip: clip!, animations: 'disabled' });
    // La máscara de s0028 se calcula en el plano mostrado. La referencia conserva el protocolo histórico de 18 cm.
    const acquisition = reference ? null : await acquiredTissueSamples(page);
    if (acquisition) {
      const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
      const bands = acquisition.sinusBands.filter((b) => b && b.fat.length >= 30 && b.other.length >= 30);
      expect(bands.length).toBeGreaterThanOrEqual(2);
      for (const band of bands) expect(mean(band.fat)).toBeGreaterThan(mean(band.other));
    }
    const r = !acquisition
      ? measureHepatorenal(path, { phi: 3.2, z: -80, yaw: 0, tilt: -0.4, rock: -0.2, lift: 0 }, true)
      : matchedBands(acquisition.samples);
    expect(r.bands.length).toBeGreaterThanOrEqual(3);
    expect(r.matchedPixels).toBeGreaterThan(150);
    expect(r.ratio).not.toBeNull();
    // Guarda de apariencia sintética del caso normal, no umbral diagnóstico de esteatosis.
    expect(r.ratio!).toBeGreaterThan(0.85);
    expect(r.ratio!).toBeLessThan(1.35);
    for (const b of r.bands) {
      expect(b.liver.saturated).toBeLessThan(0.01);
      expect(b.cortex.saturated).toBeLessThan(0.01);
    }
    info.annotations.push({ type: 'hepatorenal-matched-depth', description: JSON.stringify(r) });
  });
