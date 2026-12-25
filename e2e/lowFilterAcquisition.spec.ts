import { expect, test } from '@playwright/test';
import { Interface } from '../src/anatomy/interfaces';
import { Tissue } from '../src/anatomy/tissues';
import { bootWithoutErrors, budget, windowAcquired } from './support';

test.use({ trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true } });
for (const caseId of ['normal-adult', 'severe-congestion'])
  test(`Color de filtro bajo conserva respuesta al corte en fases idénticas, ${caseId}`, async ({ page }, info) => {
    budget(180_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
    if (caseId !== 'normal-adult') await page.selectOption('#case-select', caseId);
    for (const id of ['renal', 'portalSubcostal'] as const) {
      await page.evaluate((id) => {
        const h = window.__vexusTest!;
        h.sim().frozen = false;
        h.goToStartPoint(id);
      }, id);
      await windowAcquired(page, id);
      const observations = await page.evaluate(() => {
        const s = window.__vexusTest!.sim();
        s.frozen = false;
        s.patient.respiratoryPattern = 'quiet';
        s.equipment = { ...s.equipment, bmode: { ...s.bmode, persistence: 0 }, color: { ...s.color, enabled: true } };
        const period = 60 / s.patient.respiratoryRateMin;
        // El ciclo parte del momento en que el paciente vuelve a respirar, no del reloj (decisión 536).
        s.advance(s.physiology.clock.dt);
        const cycleStart = s.sample.t + (1 - s.sample.resp.phase) * period;
        const rows = [];
        // Mitad de inspiración, fin de inspiración y mitad de espiración, cualquiera que sea el instante de arranque.
        for (const [phase, fraction] of [0.2, 0.4, 0.65].entries()) {
          const target = cycleStart + fraction * period;
          const advanceBy = target - s.sample.t;
          const chunks = Math.ceil(advanceBy / 0.25);
          for (let chunk = 0; chunk < chunks; chunk++) s.advance(advanceBy / chunks);
          const t = s.sample.t;
          if (Math.abs(t - target) > s.physiology.clock.dt + 1e-9)
            throw new Error(`fase respiratoria ${fraction}: t=${t}, esperado ${target}`);
          // Control experimental: mismo campo aleatorio para aislar el filtro.
          // Sólo en el ensayo; no cambia reloj, flujo ni ganancia del producto.
          const counter = s.renderer as unknown as { frameCount: number };
          const seedFrame = counter.frameCount;
          const velocity = s.sample.resp.diaphragmVelocityMmS;
          for (const cutoff of [20, 50, 100, 200]) {
            s.equipment = { ...s.equipment, color: { ...s.color, wallFilterHz: cutoff } };
            counter.frameCount = seedFrame;
            s.render({ forceColor: true });
            s.renderer.finishForTiming();
            const { data } = s.renderer.readColorField('raw');
            let tissue = 0,
              blood = 0,
              nt = 0,
              nb = 0,
              partial = 0,
              partialPower = 0,
              nonfinite = 0;
            for (let i = 0; i < data.length; i += 4) {
              if (!Number.isFinite(data[i]) || !Number.isFinite(data[i + 1])) nonfinite++;
              if (data[i + 2] === 0) {
                tissue += data[i + 1];
                nt++;
              }
              if (data[i + 2] > 0.99) {
                blood += data[i + 1];
                nb++;
              }
              if (data[i + 2] > 0) {
                partialPower += data[i + 1];
                partial++;
              }
            }
            rows.push({
              phase,
              cutoff,
              t,
              velocity,
              actualT: s.sample.t,
              tissuePower: tissue / nt,
              bloodPower: blood / Math.max(1, nb),
              partial,
              partialPower: partialPower / Math.max(1, partial),
              nt,
              nb,
              nonfinite,
              image:
                cutoff === 20 || cutoff === 200
                  ? s.renderer.gl.canvas instanceof HTMLCanvasElement
                    ? s.renderer.gl.canvas.toDataURL('image/png')
                    : ''
                  : '',
            });
          }
        }
        s.frozen = true;
        return rows;
      });
      for (const r of observations) {
        if (r.image)
          await info.attach(`${id}-phase${r.phase}-wf${r.cutoff}.png`, {
            body: Buffer.from(r.image.split(',')[1], 'base64'),
            contentType: 'image/png',
          });
        expect(r.actualT).toBe(r.t);
        expect(r.nonfinite).toBe(0);
        expect(r.nt).toBeGreaterThan(100);
        // Con la respiración, en la ventana renal puede no haber ninguna celda de Color entera en sangre (decisión 309); sí la hay parcial
        if (id === 'portalSubcostal') expect(r.nb).toBeGreaterThan(0);
        expect(r.partial).toBeGreaterThan(0);
        if (r.cutoff === 20) expect(r.partialPower).toBeGreaterThan(0);
        // Con el corte de fábrica, el hígado que respira queda bajo el umbral que se pinta y la sangre, por encima (decisión 550).
        if (id === 'portalSubcostal' && r.cutoff === 50) {
          expect(r.tissuePower).toBeLessThan(0.0035);
          expect(r.bloodPower).toBeGreaterThan(0.0035);
        }
      }
      await info.attach(`${id}-paired-filter.json`, {
        body: JSON.stringify(observations.map(({ image: _image, ...r }) => r)),
        contentType: 'application/json',
      });
      // Al final de la inspiración el tejido está quieto y el receptor sigue aportando ruido.
      // La comparación del filtro mide el exceso de señal sobre ese control, en la misma ventana y con la misma ganancia.
      const still = observations.find((r) => r.phase === 1 && r.cutoff === 20)!;
      expect(Math.abs(still.velocity)).toBeLessThan(0.1);
      // El destello se compara donde el tejido se mueve a lo largo del haz, la porta subcostal. En la renal (309) y en la porta intercostal se
      // mueve casi de través, y el filtro que sigue al tejido (550) no deja nada que comparar: con cualquier corte queda el ruido del
      // receptor (medido, menos del 10 % sobre el control), y la diferencia entre dos ruidos no dice nada del filtro.
      if (id === 'renal') for (const r of observations) expect(r.tissuePower).toBeLessThan(1.2 * still.tissuePower);
      const moving = observations.filter((r) => r.cutoff === 20 && Math.abs(r.velocity) > 1 && r.tissuePower > 1.2 * still.tissuePower);
      if (id === 'portalSubcostal') expect(moving.length).toBeGreaterThan(1);
      for (const low of moving) {
        const high = observations.find((r) => r.phase === low.phase && r.cutoff === 200)!;
        expect(high.tissuePower - still.tissuePower).toBeLessThan((low.tissuePower - still.tissuePower) / 2);
      }
    }
    if (caseId === 'normal-adult') {
      const motion = await page.evaluate(
        ({ liver, fluid, ductLumen }) => {
          const h = window.__vexusTest!,
            s = h.sim();
          s.frozen = false;
          h.goToStartPoint('portalSubcostal');
          s.patient.respiratoryPattern = 'apnea-expiratory';
          for (let i = 0; i < 35; i++) s.advance(0.2);
          if (s.sample.resp.cycling) throw new Error('No se asentó la apnea espiratoria');
          s.equipment = {
            ...s.equipment,
            color: { ...s.color, enabled: true, wallFilterHz: 60, gainDb: 0, theta0: -0.48, theta1: 0.48, r0: 22, r1: 120 },
          };
          s.setPose({ ...s.pose, lift: -1 });
          s.advance(0.02);
          s.advance(0.02);
          s.setPose({ ...s.pose, lift: -1.14 });
          s.advance(0.02);
          s.render({ forceColor: true });
          const f = s.frame,
            c = s.color,
            { width, height, data } = s.renderer.readColorField('raw'),
            filtered = s.renderer.readColorField().data;
          const pressure = Math.hypot(...s.probeVelocity);
          const bile: number[] = [],
            displayedBile: number[] = [];
          let flash = 0,
            artery = 0;
          for (let x = 0; x < width; x++) {
            const theta = c.theta0 + ((c.theta1 - c.theta0) * (x + 0.5)) / width;
            const axis = f.axial.map((v, k) => v * Math.cos(theta) + f.lateral[k] * Math.sin(theta));
            for (let y = 0; y < height; y++) {
              const r = c.r0 + ((c.r1 - c.r0) * (y + 0.5)) / height;
              const point = f.curvatureCenter.map((v, k) => v + axis[k] * (s.transducer.curvatureRadius + r)) as [number, number, number];
              const tissue = s.anatomy.classifyWorld(point, s.sample);
              const channel = 4 * (x + y * width) + 1;
              const power = data[channel];
              if (tissue.tissue === liver && power > 0.0035) flash++;
              if (tissue.vessel === 'hepaticArtery' && filtered[channel] > 0.0035) artery++;
              // The centre leaves >1.5 mm to the wall, the largest of the five spatial offsets.
              if (
                theta > 0.16 &&
                theta < 0.26 &&
                r > 67 &&
                r < 88 &&
                tissue.tissue === fluid &&
                tissue.interface === ductLumen &&
                tissue.boundaryDistance > 1.7
              ) {
                bile.push(power);
                displayedBile.push(filtered[channel]);
              }
            }
          }
          s.frozen = true;
          bile.sort((a, b) => a - b);
          displayedBile.sort((a, b) => a - b);
          const middle = Math.floor(bile.length / 2);
          return {
            pressure,
            flash,
            artery,
            liquidCells: bile.length,
            medianLiquidPower: bile[middle],
            medianDisplayedPower: displayedBile[middle],
          };
        },
        { liver: Tissue.Liver, fluid: Tissue.Fluid, ductLumen: Interface.DuctLumen },
      );
      expect(motion.pressure).toBeGreaterThan(5);
      expect(motion.flash).toBeGreaterThan(100);
      expect(motion.artery).toBeGreaterThan(10);
      expect(motion.liquidCells).toBeGreaterThan(15);
      // The receiver floor is below the presentation threshold in the central volume of clear bile.
      expect(motion.medianLiquidPower).toBeLessThan(0.0035);
      expect(motion.medianDisplayedPower).toBeLessThan(0.0035);
    }
    expect(errors).toEqual([]);
  });
