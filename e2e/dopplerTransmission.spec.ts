import { expect, test } from '@playwright/test';
import { S0028_TISSUE_LOOK } from '../src/anatomy/people/s0028/gpu';
import { Tissue, TISSUES } from '../src/anatomy/tissues';
import { bootWithoutErrors, budget } from './support';

/** Factor de atenuación que la persona sube a la GPU: su estómago y su colon, llenos, atenúan más que la tabla común. */
const attenuation = (tissue: number): number =>
  (S0028_TISSUE_LOOK as Readonly<Record<number, { readonly attenuation?: number }>>)[tissue]?.attenuation ?? 1;

test('GPU acoustic prefixes integrate tissue-specific Doppler loss without altering B', async ({ page }, info) => {
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  const report = await page.evaluate(
    ({ tissues, content }) => {
      const t = window.__vexusTest!,
        sim = t.sim();
      t.setCompound(false);
      const tissueAt = (p: number[]) => sim.anatomy.classifyWorld(p as [number, number, number], sim.sample);
      let checked = 0,
        boneChecks = 0,
        gasChecks = 0,
        stomachChecks = 0,
        colonChecks = 0,
        maxErrorDb = 0,
        maxBErrorDb = 0,
        maxBError = 0;
      for (const window of ['intercostal', 'renal', 'portal', 'hepatorenal', 'subxiphoid'] as const) {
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
            stomach = false,
            colon = false,
            doppler = 0,
            bmode = 0,
            ambiguous = false;
          for (let row = 0; row < tr.samples; row++) {
            const k = row * tr.lines + line;
            if (tr.mirrorHit[k] >= 0) break; // PW oracle is a direct path, not a reflected diaphragm path.
            const r = (row + 0.5) * step;
            const p = sim.frame.curvatureCenter.map((c, i) => c + (sim.transducer.curvatureRadius + r) * dir[i]);
            const q = tissueAt(p);
            // Otro tejido a 0,03 mm: float32 y float64 pueden caer a lados distintos. Se mira el tejido:
            // `boundaryDistance` no siempre mide la distancia a otro.
            for (const axis of [0, 1, 2])
              for (const e of [-0.03, 0.03]) ambiguous ||= tissueAt(p.map((c, i) => c + (i === axis ? e : 0))).tissue !== q.tissue;
            if (Number(q.tissue) === 0 && !entered) continue;
            entered = true;
            if ([0, 10, 13].includes(q.tissue)) {
              doppler += (60 * step) / 10;
              bmode += (60 * step) / 10;
              gas = true;
            } else {
              const props = tissues[q.tissue];
              doppler += (2 * props.alpha1 * sim.profile.dopplerEffectiveMHz ** props.b * step) / 10;
              bmode += (2 * props.alpha1 * sim.profile.bEffectiveMHz ** props.b * step) / 10;
              stomach ||= Number(q.tissue) === content.stomach;
              colon ||= Number(q.tissue) === content.colon;
            }
            if ([11, 22].includes(q.tissue) && !bone) {
              doppler += 100;
              bmode += 100;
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
            stomachChecks += Number(stomach);
            colonChecks += Number(colon);
            maxErrorDb = Math.max(maxErrorDb, Math.abs(tr.dopplerDb![k] - doppler));
            maxBErrorDb = Math.max(maxBErrorDb, Math.abs(tr.prefixDb![k] - bmode));
            // Original B amplitude must still be the exponential of its unchanged total loss.
            maxBError = Math.max(maxBError, Math.abs(tr.single[k] - Math.pow(10, -tr.prefixDb![k] / 20)));
          }
        }
      }
      return { checked, boneChecks, gasChecks, stomachChecks, colonChecks, maxErrorDb, maxBErrorDb, maxBError };
    },
    {
      tissues: TISSUES.map(({ alpha1, b }, tissue) => ({ alpha1: alpha1 * attenuation(tissue), b })),
      content: { stomach: Number(Tissue.GastricContents), colon: Number(Tissue.ColonicContents) },
    },
  );
  await info.attach('tissue-doppler-prefixes.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  const tag = JSON.stringify(report);
  // medido: 3 341–3 424 muestras, 419–447 tras hueso y 193–198 tras gas
  expect(report.checked, tag).toBeGreaterThan(2000);
  expect(report.boneChecks, tag).toBeGreaterThan(200);
  expect(report.gasChecks, tag).toBeGreaterThan(100);
  // La sombra de estómago y colon llenos: sin su factor propio, en B o en Doppler, el error pasa de 3 dB.
  expect(report.stomachChecks, tag).toBeGreaterThan(40);
  expect(report.colonChecks, tag).toBeGreaterThan(20);
  expect(report.maxErrorDb, tag).toBeLessThan(0.01);
  expect(report.maxBErrorDb, tag).toBeLessThan(0.01);
  expect(report.maxBError, tag).toBeLessThan(1e-6);
  expect(errors).toEqual([]);
});

test('el pulmón corta ambos Doppler y la ventana se recupera al espirar en s0028', async ({ page }) => {
  budget(240_000);
  const errors = await bootWithoutErrors(page);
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
