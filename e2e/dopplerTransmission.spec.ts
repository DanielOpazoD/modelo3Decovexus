import { expect, test } from '@playwright/test';
import { TISSUES } from '../src/anatomy/tissues';
import { bootWithoutErrors, budget } from './support';

test('GPU acoustic prefixes integrate tissue-specific Doppler loss without altering B', async ({ page }, info) => {
  budget(240_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=legacy');
  const report = await page.evaluate(
    (tissues) => {
      const t = window.__vexusTest!,
        sim = t.sim();
      t.setCompound(false);
      let checked = 0,
        boneChecks = 0,
        gasChecks = 0,
        maxErrorDb = 0,
        maxBError = 0;
      for (const window of ['intercostal', 'renal', 'portal', 'subxiphoid'] as const) {
        t.goToStartPoint(window);
        sim.render();
        const tr = sim.renderer.readTransmission();
        const step = sim.bmode.depthMm / tr.samples;
        for (let line = 0; line < tr.lines; line += 5) {
          const theta = -sim.transducer.halfSector + (2 * sim.transducer.halfSector * (line + 0.5)) / tr.lines;
          const dir = sim.frame.axial.map((a, i) => a * Math.cos(theta) + sim.frame.lateral[i] * Math.sin(theta));
          let entered = false,
            bone = false,
            gas = false,
            lung = false,
            doppler = 0,
            ambiguous = false;
          for (let row = 0; row < tr.samples; row++) {
            const k = row * tr.lines + line;
            if (tr.mirrorHit[k] >= 0) break; // PW oracle is a direct path, not a reflected diaphragm path.
            const r = (row + 0.5) * step;
            const p = sim.frame.curvatureCenter.map((c, i) => c + (sim.transducer.curvatureRadius + r) * dir[i]);
            const q = sim.anatomy.classifyWorld(p as [number, number, number], sim.sample);
            if (q.boundaryDistance < 0.03) ambiguous = true;
            if (Number(q.tissue) === 0 && !entered) continue;
            entered = true;
            if ([0, 10, 13].includes(q.tissue)) {
              doppler += (60 * step) / 10;
              gas = true;
            } else {
              const props = tissues[q.tissue];
              doppler += (2 * props.alpha1 * sim.profile.dopplerEffectiveMHz ** props.b * step) / 10;
            }
            if ([11, 22].includes(q.tissue) && !bone) {
              doppler += 100;
              bone = true;
            }
            if (Number(q.tissue) === 10 && !lung) {
              doppler += 60; // pérdida de transmisión ida y vuelta al entrar en el pulmón aireado
              lung = true;
            }
            if (ambiguous || row % 4) continue;
            checked++;
            boneChecks += Number(bone);
            gasChecks += Number(gas);
            maxErrorDb = Math.max(maxErrorDb, Math.abs(tr.dopplerDb![k] - doppler));
            // Original B amplitude must still be the exponential of its unchanged total loss.
            maxBError = Math.max(maxBError, Math.abs(tr.single[k] - Math.pow(10, -tr.prefixDb![k] / 20)));
          }
        }
      }
      return { checked, boneChecks, gasChecks, maxErrorDb, maxBError };
    },
    TISSUES.map(({ alpha1, b }) => ({ alpha1, b })),
  );
  await info.attach('tissue-doppler-prefixes.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  const tag = JSON.stringify(report);
  expect(report.checked, tag).toBeGreaterThan(1000);
  expect(report.boneChecks, tag).toBeGreaterThan(30);
  expect(report.gasChecks, tag).toBeGreaterThan(30);
  expect(report.maxErrorDb, tag).toBeLessThan(0.01);
  expect(report.maxBError, tag).toBeLessThan(1e-6);
  expect(errors).toEqual([]);
});

test('el pulmón corta ambos Doppler y la ventana se recupera al espirar en s0028', async ({ page }) => {
  budget(240_000);
  const errors = await bootWithoutErrors(page, '?e2e=1&abdomen=s0028');
  const phases = await page.evaluate(() => {
    const hooks = window.__vexusTest!;
    const sim = hooks.sim();
    const vesselPoint: [number, number, number] = [-19.1166, -5.3655, -25.7314];
    hooks.setCompound(false);
    // El mismo punto de la suprahepática, con la sonda 5 mm más arriba: con la pared ideal (559), más fina aquí, el receso del pulmón
    // cruza la línea a esa altura.
    hooks.setPose({ phi: 3.59994, z: -55.0445, lift: 0, yaw: -0.15573, rock: -0.02762, tilt: -0.3669 });
    return ['Apnea esp', 'Apnea insp', 'Apnea esp'].map((phase) => {
      const button = Array.from(document.querySelectorAll('button')).find((node) => node.textContent?.trim().startsWith(phase));
      if (!button) throw new Error(`Mando ausente: ${phase}`);
      button.click();
      hooks.advance(4);
      const { frame, transducer, sample } = sim;
      const p = sim.anatomy.deformation.toWorld(vesselPoint, sample.resp).map((x, i) => x - frame.curvatureCenter[i]);
      const along = (axis: readonly number[]) => axis.reduce((sum, x, i) => sum + x * p[i], 0);
      const ax = along(frame.axial);
      const lat = along(frame.lateral);
      const theta = Math.atan2(lat, ax);
      const r = Math.hypot(ax, lat) - transducer.curvatureRadius;
      const at = (d: number) =>
        sim.anatomy.classifyWorld(
          frame.curvatureCenter.map(
            (c, i) => c + (d + transducer.curvatureRadius) * (frame.axial[i] * Math.cos(theta) + frame.lateral[i] * Math.sin(theta)),
          ) as [number, number, number],
          sample,
        );
      let lung = 0;
      for (let d = 1.25; d < r; d += 2.5) lung += Number(Number(at(d).tissue) === 10);
      hooks.placeGateAt(theta, r);
      const { color, pw } = hooks.gateTransmissionDb();
      return { lung, vessel: at(r).vessel, color, pw };
    });
  });
  const tag = JSON.stringify(phases);
  expect(
    phases.map((p) => p.vessel),
    tag,
  ).toEqual(['hvRight', 'hvRight', 'hvRight']);
  expect(
    phases.map((p) => p.lung > 0),
    tag,
  ).toEqual([false, true, false]);
  // La pérdida debe afectar a la señal adquirida, aunque la posición de la puerta siga dentro de la luz.
  for (const key of ['color', 'pw'] as const) {
    expect(Math.min(phases[0][key], phases[2][key]), tag).toBeGreaterThan(-45);
    expect(phases[1][key], tag).toBeLessThan(-85);
  }
  expect(errors).toEqual([]);
});
