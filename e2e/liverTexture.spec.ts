import { expect, test } from '@playwright/test';
import { bootWithoutErrors, budget, checkAfterEach } from './support';

checkAfterEach();

/** La epigástrica inclinada 28°: un corte con mucho hígado lejos de sus vasos (37 parches; de 0 a 9 en las ventanas de partida). */
const CLEAR_LIVER = { startPoint: 'epigastric', pose: { tiltDeg: 28 } } as const;

test('el banco de fidelidad mide el moteado del hígado despejado: el de un campo ideal con la textura del hígado', async ({ page }) => {
  // Banco de fidelidad (decisión 52), una mirada: compuesto apagado (decisión 58). Con GPU real (M4): SNR 1,78, fracción oscura 0,07,
  // grietas 0,06, grano axial 0,75 mm y lateral 1,01–1,02 × la PSF. Un defecto del moteado (magnitudes antes del haz, retícula
  // periódica), una sombra dentro de la máscara o una lectura de la imagen al revés lo sacan de estas bandas
  // (src/validation/fidelity*.test.ts). En el gemelo con la textura del hígado (decisión 89, `parenchymaTextureTwin.test.ts`) la intensidad en
  // vez de la amplitud da SNR 0,78–0,87, oscuros 0,19–0,20 y grietas 0,29–0,41, y suavizar la envolvente, SNR 2,09–2,59.
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  const s = await page.evaluate((plane) => window.__vexusTest!.fidelity({ ...plane, display: true, compound: false }), CLEAR_LIVER);
  const e = s.envelope;
  const tag = JSON.stringify(e);
  test.info().annotations.push({ type: 'envolvente', description: tag });
  expect(e.patches, tag).toBeGreaterThanOrEqual(20);
  expect(e.snr, tag).toBeGreaterThan(1.45);
  expect(e.snr, tag).toBeLessThan(1.9);
  expect(e.darkFraction, tag).toBeGreaterThan(0.05);
  expect(e.darkFraction, tag).toBeLessThan(0.11);
  expect(e.crackIndex, tag).toBeLessThan(0.25);
  expect(e.secondaryLobeAxial, tag).toBeLessThan(0.15);
  expect(e.secondaryLobeLateral, tag).toBeLessThan(0.15);
  expect(e.fwhmAxialMm, tag).toBeGreaterThan(0.5);
  expect(e.fwhmAxialMm, tag).toBeLessThan(1.0);
  const bands = s.bands.filter((b) => b.patches >= 5);
  expect(bands.length, JSON.stringify(s.bands)).toBeGreaterThan(0);
  for (const b of bands) {
    expect(b.fwhmLateralMm / b.beamFwhmMm, JSON.stringify(b)).toBeGreaterThan(0.8);
    expect(b.fwhmLateralMm / b.beamFwhmMm, JSON.stringify(b)).toBeLessThan(1.4);
  }
  // la imagen mostrada se lee con la orientación correcta (la máscara del hígado cae en hígado) y el preajuste abdominal (decisión 53)
  // deja el hígado a media escala: mediana 97, desviación 17,3 con GPU real; la luz, casi negra (7)
  const d = s.display!;
  const dtag = JSON.stringify({ liver: d.liver, lumen: d.lumen });
  expect(d.liver.pixels, dtag).toBeGreaterThan(1000);
  expect(d.liver.p50, dtag).toBeGreaterThan(85);
  expect(d.liver.p50, dtag).toBeLessThan(120);
  expect(d.liver.sd, dtag).toBeLessThan(21);
  expect(d.lumen.p50, dtag).toBeLessThan(30);
  expect(d.colorOn).toBe(false);
  expect(errors).toEqual([]);
});

test('composición espacial: más SNR con el mismo grano, sin huecos, y la mirada dirigida de la GPU igual a su gemelo', async ({ page }) => {
  // Decisión 58. Tres miradas intercaladas (0, ±θ) formadas en la rejilla común y promediadas en lineal: la SNR de la envolvente sube
  // como √N_eff (Burckhardt 1978) sin agrandar el grano (no es un filtro, §23), y la fracción oscura y las grietas del moteado casi
  // desaparecen. La textura del hígado (decisión 89) es la misma en las tres, así que la composición no la promedia.
  budget(240_000);
  const errors = await bootWithoutErrors(page);
  const s = await page.evaluate((plane) => window.__vexusTest!.fidelity({ ...plane, display: true, compound: true }), CLEAR_LIVER);
  const c = s.compound!;
  expect(c, 'el banco devuelve la composición').toBeTruthy();
  const bands = c.bands.filter((b) => b.compound.patches >= 5 && b.look0.patches >= 5);
  expect(bands.length, JSON.stringify(c.bands.map((b) => [b.r0, b.compound.patches]))).toBeGreaterThan(0);
  for (const b of c.bands)
    test.info().annotations.push({
      type: `compuesto ${b.r0}–${b.r1} mm`,
      description:
        `parches ${b.compound.patches}; SNR ${b.look0.snr.toFixed(2)} → ${b.compound.snr.toFixed(2)} (×${b.snrGain.toFixed(3)}, √N_eff ${Math.sqrt(b.nEff).toFixed(3)}); ` +
        `ρ(0,+) ${b.rho0p.toFixed(3)} ρ(0,−) ${b.rho0m.toFixed(3)} ley ${b.law1.toFixed(3)}; ρ(−,+) ${b.rhoPm.toFixed(3)} ley ${b.law2.toFixed(3)}; ` +
        `N_eff ${b.nEff.toFixed(2)} ley ${b.nEffLaw.toFixed(2)}; oscuros ${b.look0.darkFraction.toFixed(3)} → ${b.compound.darkFraction.toFixed(3)}; ` +
        `grietas ${b.compound.crackIndex.toFixed(3)}; grano ${b.grainRatioLateral.toFixed(3)} × ${b.grainRatioAxial.toFixed(3)}; ` +
        `por mirada SNR ${b.perLook.map((t) => t.snr.toFixed(2)).join('/')} media ${b.perLook.map((t) => t.meanRatio.toFixed(3)).join('/')}`,
    });
  for (const seam of c.seam)
    test.info().annotations.push({
      type: `costura ${seam.r0}–${seam.r1} mm`,
      description: `SNR 2 miradas ${seam.snr2.toFixed(2)} (${seam.patches2}) / 3 miradas ${seam.snr3.toFixed(2)} (${seam.patches3}) = ${seam.ratio.toFixed(3)}`,
    });
  for (const b of bands) {
    const tag = JSON.stringify({
      r0: b.r0,
      compound: b.compound,
      look0: b.look0,
      snrGain: b.snrGain,
      nEff: b.nEff,
      grain: [b.grainRatioLateral, b.grainRatioAxial],
    });
    // G1: SNR del compuesto (GPU: 2,33–2,47 a 20–60 mm y 2,16–2,18 a 60–100 mm) y su coherencia con N_eff medido (1,03–1,06)
    expect(b.compound.snr, tag).toBeGreaterThanOrEqual(b.r0 < 60 || b.r0 >= 140 ? 1.7 : 1.6);
    expect(b.compound.snr, tag).toBeLessThanOrEqual(3.0);
    expect(Math.abs(b.snrGain / Math.sqrt(b.nEff) - 1), tag).toBeLessThanOrEqual(0.1);
    // G2 y G3: sin los huecos oscuros (GPU: 0,005–0,010; 0,07 en una mirada) ni las grietas del moteado de una mirada; una sola
    // muestra oscura alargada da un índice de 0,13
    expect(b.compound.darkFraction, tag).toBeLessThanOrEqual(0.035);
    expect(b.compound.crackIndex, tag).toBeLessThanOrEqual(0.2);
    // el grano del compuesto es el de la mirada 0 (GPU: 1,03–1,11): no es un suavizado (§23), que lo agranda a 1,31–1,59. Con menos
    // de 10 parches la razón oscila más
    for (const g of [b.grainRatioLateral, b.grainRatioAxial]) {
      expect(g, tag).toBeGreaterThanOrEqual(0.9);
      expect(g, tag).toBeLessThanOrEqual(b.compound.patches < 10 ? 1.2 : 1.15);
    }
    // K5: cada mirada tiene la estadística de la mirada 0 (algo pre-Rayleigh con la textura) y su misma media
    for (const t of b.perLook) {
      expect(t.snr, tag).toBeGreaterThan(1.45);
      expect(t.snr, tag).toBeLessThan(1.9);
      expect(Math.abs(t.meanRatio - 1), tag).toBeLessThanOrEqual(0.05);
    }
  }
  // K1: el grano lateral del compuesto sigue a la PSF, con el pedestal de la densidad del hígado (decisión 89; GPU: 1,04–1,07)
  for (const b of s.bands.filter((x) => x.patches >= 5)) {
    expect(b.fwhmLateralMm / b.beamFwhmMm, JSON.stringify(b)).toBeGreaterThan(0.8);
    expect(b.fwhmLateralMm / b.beamFwhmMm, JSON.stringify(b)).toBeLessThan(1.4);
  }
  // G4: el gris del hígado puro, a media escala y con la desviación de un equipo (10–16 en las referencias, 10,9–17,0 en los paneles
  // reales del juez): 12,6–13,1 con GPU, frente a 17,3 con una sola mirada. Por bandas de ≥ 1000 píxeles; si ninguna llega, el hígado
  // puro entero. La media escala es la del foco por defecto (decisión 84), en la banda que lo contiene si llega a 1000 píxeles
  const d = s.display!;
  expect(d.liver.pixels, JSON.stringify(d.liver)).toBeGreaterThan(1000);
  const atFocus = d.liverBands.find((b) => b.r0 <= 90 && 90 < b.r1 && b.pixels >= 1000) ?? d.liver;
  expect(atFocus.p50, JSON.stringify(atFocus)).toBeGreaterThanOrEqual(90);
  expect(atFocus.p50, JSON.stringify(atFocus)).toBeLessThanOrEqual(110);
  for (const b of d.liverBands)
    test.info().annotations.push({
      type: `gris ${b.r0}–${b.r1} mm`,
      description: `mediana ${b.p50}, desviación ${b.sd.toFixed(2)} (${b.pixels} px)`,
    });
  const lb = d.liverBands.filter((b) => b.pixels >= 1000);
  for (const b of lb.length ? lb : [d.liver]) {
    expect(b.sd, JSON.stringify(b)).toBeGreaterThanOrEqual(11);
    expect(b.sd, JSON.stringify(b)).toBeLessThanOrEqual(15.5);
  }
  // G8: A2 y A dirigidos de la GPU frente a sus gemelos de TS sobre los mismos segmentos de A1
  const parity = await page.evaluate(() =>
    window.__vexusTest!.transmissionParity({ startPoint: 'subxiphoid', every: 8, compound: true, look: 1 }),
  );
  const ptag = JSON.stringify(parity);
  test.info().annotations.push({ type: 'paridad de la mirada +θ', description: ptag });
  expect(parity.samples, ptag).toBeGreaterThan(500);
  // empates de redondeo: 0,04–0,31 % en las rejillas de CPU de las cuatro vistas (steeredParity.test.ts)
  expect(parity.ambiguous!, ptag).toBeLessThanOrEqual(0.01 * parity.samples);
  expect(parity.maxDiffDb, ptag).toBeLessThan(0.01);
  expect(parity.apertureMaxDiffDb!, ptag).toBeLessThan(0.01);
  // y la de sus ecos especulares (A o2.w, decisión 91): sus pares en la apertura mezclados con ella. Cada canal se
  // compara donde él mismo pasa de −60 dB: no puede quedar en 0 porque no se comparó nada
  expect(parity.apertureSamples!, ptag).toBeGreaterThan(500);
  expect(parity.specularSamples!, ptag).toBeGreaterThan(500);
  expect(parity.specularMaxDiffDb!, ptag).toBeLessThan(0.01);
  // una guarda de una mirada no puede medir en silencio una envolvente de otro cuadro
  const guard = await page.evaluate(() => window.__vexusTest!.envelopeGuard({ startPoint: 'subxiphoid' }));
  expect(guard.look, JSON.stringify(guard)).not.toBe(0);
  expect(guard.threw, JSON.stringify(guard)).toBe(true);
  expect(guard.message).toMatch(/la mirada 0 no es del último cuadro/);
  expect(errors).toEqual([]);
});
