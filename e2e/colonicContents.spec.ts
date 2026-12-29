import { expect, test } from '@playwright/test';
import { bootWithoutErrors, requestExpiratoryApnea, budget, windowAcquired, pickWindow } from './support';
import { Tissue } from '../src/anatomy/tissues';

test('hepatorenal colon acquires echoes without vascular flow, including probe movement (normal-adult)', async ({ page }, info) => {
  budget(120000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea');
  await requestExpiratoryApnea(page);
  await pickWindow(page, 'hepatorenal');
  await windowAcquired(page, 'hepatorenal');
  const inspect = async () => {
    // El plano que se mide es el de la sonda actual, no el del cuadro anterior a moverla.
    await page.waitForFunction(() => {
      const s = window.__vexusTest!.sim(),
        shown = s.renderer.displayedAnatomy?.pose;
      return !!shown && (Object.keys(s.pose) as (keyof typeof shown)[]).every((k) => Math.abs(shown[k] - s.pose[k]) < 1e-9);
    });
    return page.evaluate((contents) => {
      const s = window.__vexusTest!.sim();
      s.advance(0);
      s.advance(0);
      s.render();
      const a = s.renderer.displayedAnatomy!,
        r = s.renderer,
        img = r.readDisplay(),
        transmission = r.readTransmission();
      const points: number[] = [],
        lit: number[] = [];
      let flow = 0;
      for (let y = 0; y < img.height; y += 4)
        for (let x = 0; x < img.width; x += 4) {
          const b = r.pixelToBeam(x, y, s.transducer, s.bmode.depthMm);
          if (!b) continue;
          const p = a.frame.curvatureCenter.map(
            (v, i) =>
              v + (s.transducer.curvatureRadius + b.r) * (a.frame.axial[i] * Math.cos(b.theta) + a.frame.lateral[i] * Math.sin(b.theta)),
          ) as [number, number, number];
          const q = s.anatomy.classifyWorld(p, a.sample);
          // Interior witnesses exclude source-grid boundary rounding. No screenshot coordinate mask.
          if (q.tissue !== contents || q.interfaceDistance < 2) continue;
          points.push(...p);
          if (q.vessel || q.bloodVelocity || q.flowBasis) flow++;
          // El contenido atenúa mucho: su gris se mide donde aún llega haz, no en su propia sombra.
          const row = Math.min(transmission.samples - 1, Math.floor((b.r / s.bmode.depthMm) * transmission.samples));
          const line = Math.min(transmission.lines - 1, Math.floor((b.theta / (2 * s.transducer.halfSector) + 0.5) * transmission.lines));
          if (transmission.single[row * transmission.lines + line] > 0.003) lit.push(img.gray[y * img.width + x]);
        }
      const gpu = s.gpuQuery(new Float32Array(points), a.frame, true);
      lit.sort((a, b) => a - b);
      return {
        pose: { ...a.pose },
        samples: points.length / 3,
        lit: lit.length,
        median: lit[Math.floor(lit.length / 2)],
        flow,
        gpuTissues: [...new Set(gpu.tissue)],
        glError: r.gl.getError(),
      };
    }, Tissue.ColonicContents);
  };
  const reports = [await inspect()];
  await page.getByRole('button', { name: 'Sonda', exact: true }).click();
  for (const [name, field] of [
    ['Rotación', 'yaw'],
    ['Basculación', 'rock'],
    ['Inclinación', 'tilt'],
  ] as const) {
    const slider = page.getByRole('slider', { name, exact: true });
    // El panel refleja la pose con los cuadros de la aplicación, no al instante: leer el «original» antes de que se ponga al día
    // haría fallar el regreso.
    await page.waitForFunction(
      ({ name, field }) => {
        const el = [...document.querySelectorAll<HTMLInputElement>('input[type=range]')].find((e) =>
          e.labels?.[0]?.textContent?.includes(name),
        );
        const degrees = (window.__vexusTest!.sim().pose[field] * 180) / Math.PI;
        return !!el && Math.abs(Number(el.value) - degrees) <= 0.5;
      },
      { name, field },
    );
    const original = Number(await slider.inputValue());
    await slider.focus();
    for (let i = 0; i < 3; i++) await slider.press('ArrowRight');
    await page.waitForFunction(
      ({ name, value }) => {
        const el = [...document.querySelectorAll<HTMLInputElement>('input[type=range]')].find((e) =>
          e.labels?.[0]?.textContent?.includes(name),
        );
        return !!el && Number(el.value) !== value;
      },
      { name, value: original },
    );
    reports.push(await inspect());
    for (let i = 0; i < 3; i++) await slider.press('ArrowLeft');
    expect(Number(await slider.inputValue())).toBeCloseTo(original, 8);
  }
  reports.push(await inspect());
  await info.attach('colonic-contents-movement.json', { body: JSON.stringify(reports, null, 2), contentType: 'application/json' });
  for (const r of reports) {
    expect(r.samples).toBeGreaterThan(50);
    expect(r.lit).toBeGreaterThan(30);
    expect(r.median).toBeGreaterThan(40); // Reject a clear-fluid cavity, not a clinical grey-level target.
    expect(r.flow).toBe(0);
    expect(r.gpuTissues).toEqual([Tissue.ColonicContents]);
    expect(r.glError).toBe(0);
  }
  expect(errors).toEqual([]);
  await page.screenshot({ path: info.outputPath('hepatorenal-colonic-contents.png') });
});
