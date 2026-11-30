import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, windowAcquired } from './support';

test.use({ trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true } });
for (const caseId of ['normal-adult', 'severe-congestion'])
  test(`Color de filtro bajo conserva respuesta al corte en fases idénticas, ${caseId}`, async ({ page }, info) => {
    budget(180_000);
    const errors = await bootWithoutErrors(page, '?e2e=app&abdomen=s0028');
    if (caseId !== 'normal-adult') await page.selectOption('#case-select', caseId);
    for (const id of ['renal', 'portal'] as const) {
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
        const cycleStart = (Math.floor(s.sample.t / period) + 1) * period;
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
        if (id === 'portal') expect(r.nb).toBeGreaterThan(0);
        expect(r.partial).toBeGreaterThan(0);
        if (r.cutoff === 20) expect(r.partialPower).toBeGreaterThan(0);
      }
      await info.attach(`${id}-paired-filter.json`, {
        body: JSON.stringify(observations.map(({ image: _image, ...r }) => r)),
        contentType: 'application/json',
      });
      // Al final de la inspiración el tejido está quieto y el receptor sigue aportando ruido.
      // La comparación del filtro mide el exceso de señal sobre ese control, en la misma ventana y con la misma ganancia.
      const still = observations.find((r) => r.phase === 1 && r.cutoff === 20)!;
      expect(Math.abs(still.velocity)).toBeLessThan(0.1);
      const moving = observations.filter((r) => r.cutoff === 20 && Math.abs(r.velocity) > 1 && r.tissuePower > still.tissuePower);
      // Desde la ventana renal de la decisión 309 el riñón se mueve casi perpendicular al haz: apenas hay destello de tejido que comparar
      if (id === 'portal') expect(moving.length).toBeGreaterThan(0);
      for (const low of moving) {
        const high = observations.find((r) => r.phase === low.phase && r.cutoff === 200)!;
        expect(high.tissuePower - still.tissuePower).toBeLessThan((low.tissuePower - still.tissuePower) / 2);
      }
    }
    expect(errors).toEqual([]);
  });
