import { expect, test } from '@playwright/test';
import { frames, bootWithoutErrors, requestExpiratoryApnea, budget, pickWindow, windowAcquired } from './support';

// Decisión 573: la cara del pulmón que no hace espejo (547), detrás de la cava en la subxifoidea de s0028. Salía a grumos de
// cuatro líneas y a un tercio de su brillo: la mirada 0 cortaba su pulso en el borde de la fila gruesa y las dirigidas no la dibujaban.
test('la línea pleural sin espejo es continua y la dibujan las tres miradas', async ({ page }) => {
  budget(180_000);
  await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
  await requestExpiratoryApnea(page);
  await pickWindow(page, 'subxiphoid');
  await windowAcquired(page, 'subxiphoid');
  // Medio segundo sin adquirir puede dejar la historia en otra fase cardíaca (604).
  // Tomar tres cuadros a 60 Hz y congelar en la misma tarea, sin otro salto del reloj entre miradas.
  await page.evaluate(() => {
    const h = window.__vexusTest!;
    const s = h.sim();
    h.advance(0.5);
    for (let i = 0; i < 3; i++) {
      s.advance(1 / 60);
      s.render();
    }
    document.querySelector<HTMLButtonElement>('#freeze')!.click();
  });
  await expect(page.locator('#freeze')).toHaveAttribute('aria-pressed', 'true');
  const rows = await page.evaluate(() => {
    const sim = window.__vexusTest!.sim();
    const renderer = sim.renderer;
    const depth = sim.bmode.depthMm;
    // Pico de la envolvente por línea entre 118 y 132 mm: ahí la línea pleural es lo único brillante.
    const peaks = (env: { lines: number; samples: number; data: Float32Array }): number[] => {
      const out: number[] = [];
      for (let line = 80; line <= 120; line++) {
        let peak = 0;
        for (let y = Math.floor((118 / depth) * env.samples); y <= Math.ceil((132 / depth) * env.samples); y++)
          peak = Math.max(peak, env.data[y * env.lines + line]);
        out.push(peak);
      }
      return out;
    };
    return {
      depth,
      valid: renderer.compoundState().valid,
      looks: [0, 1, 2].map((slot) => peaks(renderer.readLookEnvelope(slot))),
      compound: peaks(renderer.readEnvelope({ source: 'compound' })),
    };
  });
  expect(rows.valid).toEqual([true, true, true]);
  expect(rows.depth).toBe(180);
  const median = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];
  // Salto relativo mayor entre líneas vecinas: a grumos pasaba de 0,7 (0,34 → 0,09); lisa no llega a 0,3.
  const jump = (v: number[]): number => Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i]) / Math.max(x, v[i])));
  const tag = JSON.stringify({
    looks: rows.looks.map((v) => [median(v), jump(v)]),
    compound: [median(rows.compound), jump(rows.compound)],
  });
  for (const v of [...rows.looks, rows.compound]) expect(jump(v), tag).toBeLessThan(0.4);
  // Las dirigidas la llevan con el brillo de la mirada 0 (antes, 40 veces menos), y el compuesto no la deja a un tercio.
  for (const slot of [1, 2]) expect(median(rows.looks[slot]) / median(rows.looks[0]), tag).toBeGreaterThan(0.6);
  expect(median(rows.compound) / median(rows.looks[0]), tag).toBeGreaterThan(0.7);
});

// Decisión 575: bajo el pulmón de la pared torácica (intercostal de s0028) la cola sucia decaía más despacio de lo que la TGC la
// amplifica y quedaba un abanico gris plano hasta el fondo, sin líneas A a la vista (réplicas 33 dB por debajo de su física).
test('bajo la pleura de la pared, las líneas A destacan y la neblina se apaga con la profundidad', async ({ page }) => {
  budget(180_000);
  await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
  await requestExpiratoryApnea(page);
  await pickWindow(page, 'intercostal');
  await windowAcquired(page, 'intercostal');
  await page.evaluate(() => window.__vexusTest!.advance(0.5));
  await page.locator('#freeze').click();
  const rows = await page.evaluate(() => {
    const sim = window.__vexusTest!.sim();
    const depth = sim.bmode.depthMm;
    const env = sim.renderer.readEnvelope({ source: 'compound' });
    const at = (line: number, mm: number): number => env.data[Math.round((mm / depth) * env.samples) * env.lines + line];
    const peak = (line: number, from: number, to: number): [number, number] => {
      let best = 0,
        where = from;
      for (let mm = from; mm <= to; mm += 0.1) if (at(line, mm) > best) [best, where] = [at(line, mm), mm];
      return [best, where];
    };
    const median = (line: number, from: number, to: number): number => {
      const v: number[] = [];
      for (let mm = from; mm <= to; mm += 0.2) v.push(at(line, mm));
      return v.sort((a, b) => a - b)[v.length >> 1];
    };
    // Las líneas del abanico pulmonar, a la izquierda de la primera costilla: pleura a 28–39 mm y pulmón hasta el fondo.
    const out: number[][] = [];
    for (let line = 160; line <= 186; line += 2) {
      const [pleura, D] = peak(line, 8, 45);
      const [second, position] = peak(line, 2 * D - 2.5, 2 * D + 2.5);
      const step = depth / env.samples;
      let width = step;
      for (const sign of [-1, 1]) {
        for (let i = 1; i * step < 5 && at(line, position + sign * i * step) >= second / 2; i++) width += step;
      }
      const near = median(line, D + 4, D + 10),
        hazeThird = median(line, 2.4 * D, 2.6 * D);
      out.push([
        pleura,
        second,
        median(line, 1.4 * D, 1.6 * D),
        peak(line, 3 * D - 3, 3 * D + 3)[0],
        hazeThird,
        peak(line, 4 * D - 3, 4 * D + 3)[0],
        // Caída de la neblina en pantalla entre D + 7 y 2,5·D, dos bandas sin réplicas: la envolvente se lee antes de la TGC nominal
        // (0,30 dB/mm a 2,5 MHz), que hay que restarle.
        20 * Math.log10(near / hazeThird) - 0.3 * (1.5 * D - 7),
        near,
        width,
        Math.abs(position - 2 * D),
      ]);
    }
    return { depth, lines: env.lines, out };
  });
  expect([rows.depth, rows.lines]).toEqual([200, 192]);
  const column = (i: number): number => rows.out.map((r) => r[i]).sort((a, b) => a - b)[rows.out.length >> 1];
  const [pleura, second, hazeSecond, third, hazeThird, fourth, screenDropDb, hazeNear] = [0, 1, 2, 3, 4, 5, 6, 7].map(column);
  const tag = JSON.stringify({ pleura, second, hazeSecond, third, hazeThird, fourth, screenDropDb, hazeNear });
  expect(pleura, tag).toBeGreaterThan(5);
  // [ESTIMADO] Regresión de 628 en esta escena, no un rango clínico. Antes, 3,5 mm a media altura.
  expect(column(8), tag).toBeLessThan(2.8);
  expect(column(9), tag).toBeLessThan(1);
  // La segunda línea A sale 14 dB o más sobre la neblina de entre la pleura y ella (antes no destacaba) y muy por debajo de la pleura:
  // 10 dB o más. Desde la 587 la cara lisa lleva la ganancia del espejo (−7,5 dB) y sus réplicas no: quedan 13 dB bajo ella (eran 21).
  // En pantalla la línea pleural sigue en el blanco y las líneas A no cambian.
  expect(second / hazeSecond, tag).toBeGreaterThan(5);
  // Entre la pleura y la primera réplica hay un velo granulado, no un fondo casi negro (decisión 594): la neblina junto a la pleura
  // queda a −34 dB de ella (era −42,6: 0,0074) y la segunda línea A sigue 19 dB sobre la suya (eran 27).
  expect(hazeNear / pleura, tag).toBeGreaterThan(0.013);
  expect(hazeNear / pleura, tag).toBeLessThan(0.04);
  expect(second / pleura, tag).toBeLessThan(0.3);
  // La tercera es más débil que la segunda y aún se distingue de su neblina; la cuarta, más débil que la tercera.
  expect(third / second, tag).toBeLessThan(0.5);
  // Con el velo 8 dB más alto la tercera queda 10,7 dB sobre él (eran 18,5): el suelo baja de 3 a 2,5 (8 dB).
  expect(third / hazeThird, tag).toBeGreaterThan(2.5);
  expect(fourth / third, tag).toBeLessThan(0.5);
  // La neblina se apaga en pantalla: 6 dB o más en esos ~4 cm. Antes subía 5: un gris que crecía con la profundidad.
  expect(screenDropDb, tag).toBeGreaterThan(6);
});

test('el biotipo modifica la distancia pleural en el mismo paciente y se conserva al cambiar de caso', async ({ page }) => {
  budget(180_000);
  const errors = await bootWithoutErrors(page, '?e2e=app&apnea&abdomen=s0028');
  await pickWindow(page, 'intercostal');
  await windowAcquired(page, 'intercostal');
  const select = page.locator('#biotype');
  await expect(select).toHaveValue('0');
  const patient = await page.locator('#case-select').inputValue();
  const depths: number[] = [];
  for (const delta of [-4, 0, 4]) {
    if (!(await page.locator('#settings').isVisible())) await page.locator('#settings-toggle').click();
    if (!(await select.isVisible())) await page.getByRole('tab', { name: 'Adquirir' }).click();
    if (!(await select.isVisible())) await page.getByRole('button', { name: 'Datos técnicos', exact: true }).click();
    await expect(select).toBeVisible();
    await select.selectOption(String(delta));
    await expect(page.locator('#case-select')).toHaveValue(patient);
    await windowAcquired(page, 'intercostal');
    await frames(page, 4);
    depths.push(
      await page.evaluate(() => {
        const s = window.__vexusTest!.sim(),
          env = s.renderer.readEnvelope({ source: 'compound' });
        // Mismo abanico sin costilla que en el ensayo de las líneas A.
        const peaks: number[] = [];
        const step = s.bmode.depthMm / env.samples;
        for (let line = 160; line <= 186; line += 2) {
          let best = Math.round(18 / step);
          for (let i = best + 1; i * step <= 48; i++) if (env.data[i * env.lines + line] > env.data[best * env.lines + line]) best = i;
          peaks.push(step * best);
        }
        return peaks.sort((a, b) => a - b)[peaks.length >> 1];
      }),
    );
  }
  for (let i = 1; i < 3; i++) {
    expect(depths[i] - depths[i - 1], JSON.stringify(depths)).toBeGreaterThan(2);
    expect(depths[i] - depths[i - 1], JSON.stringify(depths)).toBeLessThan(8);
  }
  await page.selectOption('#case-select', 'severe-congestion');
  await expect(select).toHaveValue('4');
  expect(await page.evaluate(() => window.__vexusTest!.sim().scene.torso.wallOffsetMm)).toBe(4);
  expect(errors).toEqual([]);
});
