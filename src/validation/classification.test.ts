import { describe, expect, it } from 'vitest';
import {
  classifyPortal,
  classifyVexusC,
  hepaticPatternFromPeaks,
  portalPulsatilityFraction,
  renalPatternFromPeaks,
  type HepaticPattern,
  type RenalPattern,
} from '../vexus/classification';

describe('Clasificación VExUS C (base A.1, guía §6/§21)', () => {
  it('no deduce inversión hepática ni normalidad cuando una fase no es identificable', () => {
    for (const [s, d] of [
      [0, 20],
      [0, 0],
      [20, 0],
      [0, -10],
    ]) {
      expect(hepaticPatternFromPeaks(s, d)).toBe('indeterminate');
    }
    expect(hepaticPatternFromPeaks(-10, 20)).toBe('severe');
    const r = classifyVexusC({
      ivcMaxDiameterMm: 25,
      hepatic: hepaticPatternFromPeaks(0, 20),
      portalPulsatilityFraction: 10,
      renal: 'continuous',
    });
    expect(r.grade).toBeNull();
    expect(r.gradeRange).toEqual([1, 2]);
  });

  it('no llama S+D a flujo renal solo sistólico ni clasifica fases bajo el suelo de detección', () => {
    expect(renalPatternFromPeaks(12, 0, 0)).toBe('systolic-only');
    expect(renalPatternFromPeaks(12, 1, 0, 2)).toBe('systolic-only');
    expect(renalPatternFromPeaks(1, 1, 0, 2)).toBe('indeterminate');
    expect(renalPatternFromPeaks(12, 14, 0)).toBe('biphasic');
    expect(renalPatternFromPeaks(0, 14, 0)).toBe('monophasic');
    const r = classifyVexusC({
      ivcMaxDiameterMm: 25,
      hepatic: 'normal',
      portalPulsatilityFraction: 10,
      renal: renalPatternFromPeaks(12, 0, 0),
    });
    expect(r.gradeRange).toEqual([1, 2]);
    expect(r.missingCount).toBe(1);
  });

  it('rechaza entradas imposibles antes de que una VCI pequeña cierre en grado 0', () => {
    const normal = { hepatic: 'normal' as const, portalPulsatilityFraction: 10, renal: 'continuous' as const };
    for (const ivc of [-1, 0, Infinity, -Infinity]) {
      const r = classifyVexusC({ ivcMaxDiameterMm: ivc, ...normal });
      expect(r.status).toBe('invalid-input');
      expect(r.grade).toBeNull();
      expect(r.gradeRange).toBeNull();
    }
    for (const pf of [-10, Infinity, -Infinity]) {
      expect(classifyPortal(pf)).toBe('invalid-input');
      expect(classifyVexusC({ ivcMaxDiameterMm: 18, ...normal, portalPulsatilityFraction: pf }).status).toBe('invalid-input');
    }
    expect(portalPulsatilityFraction(10, 20)).toBeNaN();
    expect(portalPulsatilityFraction(20, -5)).toBe(125);
    expect(classifyPortal(125)).toBe('severe');
  });

  it('PF portal admite > 100 % cuando Vmín < 0 y no se recorta', () => {
    expect(portalPulsatilityFraction(30, 15)).toBeCloseTo(50, 6);
    expect(portalPulsatilityFraction(30, -15)).toBeCloseTo(150, 6);
    expect(classifyPortal(150)).toBe('severe');
  });

  it('PF no es aplicable con flujo globalmente hepatófugo (Vmáx ≤ 0)', () => {
    expect(Number.isNaN(portalPulsatilityFraction(-8, -8))).toBe(true);
    expect(classifyPortal(Number.NaN)).toBe('not-applicable');
  });

  it('PF conserva los límites matemáticos y rechaza velocidades no finitas', () => {
    for (const [vMin, pf] of [
      [16, 20],
      [14, 30],
      [10, 50],
      [-5, 125],
    ]) {
      expect(portalPulsatilityFraction(20, vMin)).toBe(pf);
    }
    for (const [vMax, vMin] of [
      [0, 0],
      [Infinity, 10],
      [20, Infinity],
      [20, -Infinity],
      [20, Number.NaN],
    ]) {
      expect(portalPulsatilityFraction(vMax, vMin)).toBeNaN();
    }
  });

  it('umbral portal 50 % inclusivo y 30 % inclusivo en leve', () => {
    expect(classifyPortal(29.9)).toBe('normal');
    expect(classifyPortal(30)).toBe('mild');
    expect(classifyPortal(49.96)).toBe('mild');
    expect(classifyPortal(50)).toBe('severe');
  });

  it('patrón suprahepático: S>D normal, S<D leve, S=D frontera→leve, S<0 grave', () => {
    expect(hepaticPatternFromPeaks(28, 18)).toBe('normal');
    expect(hepaticPatternFromPeaks(15, 24)).toBe('mild');
    expect(hepaticPatternFromPeaks(20, 20)).toBe('mild');
    expect(hepaticPatternFromPeaks(-10, 30)).toBe('severe');
  });

  it('VCI < 20 mm cierra en grado 0 aunque haya patrones graves; los hallazgos se conservan', () => {
    const r = classifyVexusC({ ivcMaxDiameterMm: 18, hepatic: 'severe', portalPulsatilityFraction: 80, renal: 'monophasic' });
    expect(r.grade).toBe(0);
    expect(r.severeCount).toBe(3);
    expect(r.portalClass).toBe('severe');
  });

  it('VCI ≥ 20 mm: 0 graves → 1, 1 → 2, ≥2 → 3', () => {
    expect(classifyVexusC({ ivcMaxDiameterMm: 22, hepatic: 'mild', portalPulsatilityFraction: 40, renal: 'biphasic' }).grade).toBe(1);
    expect(classifyVexusC({ ivcMaxDiameterMm: 22, hepatic: 'mild', portalPulsatilityFraction: 65, renal: 'biphasic' }).grade).toBe(2);
    expect(classifyVexusC({ ivcMaxDiameterMm: 22, hepatic: 'severe', portalPulsatilityFraction: 65, renal: 'continuous' }).grade).toBe(3);
  });

  it('territorio ausente → intervalo compatible y estado incompleto', () => {
    const one = classifyVexusC({ ivcMaxDiameterMm: 25, hepatic: 'severe', portalPulsatilityFraction: 40, renal: 'not-assessed' });
    expect(one.grade).toBeNull();
    expect(one.gradeRange).toEqual([2, 3]);
    expect(one.status).toBe('incomplete');
    const two = classifyVexusC({ ivcMaxDiameterMm: 25, hepatic: 'severe', portalPulsatilityFraction: 80, renal: 'not-assessed' });
    expect(two.grade).toBe(3);
    expect(two.status).toBe('incomplete');
  });

  it('inversión sistólica renal queda fuera del esquema original (no cuenta como grave)', () => {
    const r = classifyVexusC({ ivcMaxDiameterMm: 25, hepatic: 'normal', portalPulsatilityFraction: 10, renal: 'reversal-out-of-scheme' });
    expect(r.severeCount).toBe(0);
    expect(r.missingCount).toBe(1);
    expect(r.gradeRange).toEqual([1, 2]);
  });

  it('señala proximidad al umbral en vez de redondear en silencio', () => {
    expect(
      classifyVexusC({ ivcMaxDiameterMm: 25, hepatic: 'normal', portalPulsatilityFraction: 49.6, renal: 'continuous' }).portalNearThreshold,
    ).toBe(true);
  });

  it('tabla completa: de picos medidos a grado en las 27 combinaciones con VCI dilatada', () => {
    const HEP: Record<string, [number, number]> = { normal: [28, 18], mild: [15, 24], severe: [-6, 22] };
    // PF = 20, 30 EXACTO y 50 EXACTO: los dos umbrales inclusivos quedan cubiertos
    const POR: Record<string, [number, number]> = { normal: [20, 16], mild: [20, 14], severe: [20, 10] };
    const REN: Record<string, [number, number, number]> = { continuous: [20, 18, 12], biphasic: [15, 18, 0], monophasic: [2, 18, 0] };
    for (const [hName, [hs, hd]] of Object.entries(HEP)) {
      for (const [pName, [pmax, pmin]] of Object.entries(POR)) {
        for (const [rName, [rs, rd, rmin]] of Object.entries(REN)) {
          const hepatic: HepaticPattern = hepaticPatternFromPeaks(hs, hd);
          const renal: RenalPattern = renalPatternFromPeaks(rs, rd, rmin);
          const pf = portalPulsatilityFraction(pmax, pmin);
          expect(hepatic).toBe(hName);
          expect(renal).toBe(rName);
          expect(classifyPortal(pf)).toBe(pName);
          const res = classifyVexusC({ ivcMaxDiameterMm: 22, hepatic, portalPulsatilityFraction: pf, renal });
          const severe = (hName === 'severe' ? 1 : 0) + (pName === 'severe' ? 1 : 0) + (rName === 'monophasic' ? 1 : 0);
          expect(res.grade).toBe(1 + Math.min(2, severe));
          expect(res.status).toBe('complete');
          expect(res.gradeRange).toEqual([res.grade, res.grade]);
          expect(res.missingCount).toBe(0);
        }
      }
    }
  });

  // VExUS renal: continuo es que el flujo no llegue a la línea de base, por pulsátil que sea. La regla
  // antigua (mínimo ≥ 30 % del máximo) llamaba bifásico o monofásico a un flujo que nunca se detiene
  // y, con S pequeña, sumaba un componente grave al grado.
  it('renal: un flujo pulsátil que no se interrumpe es continuo y no suma al grado', () => {
    expect(renalPatternFromPeaks(20, 18, 4)).toBe('continuous');
    expect(renalPatternFromPeaks(18, 20, 4)).toBe('continuous');
    expect(renalPatternFromPeaks(5, 20, 4)).toBe('continuous');
    const g = classifyVexusC({
      ivcMaxDiameterMm: 25,
      hepatic: 'normal',
      portalPulsatilityFraction: 10,
      renal: renalPatternFromPeaks(5, 20, 4),
    });
    expect(g.severeCount).toBe(0);
    expect(g.grade).toBe(1);
    // con interrupción, S decide entre bifásico y monofásico
    expect(renalPatternFromPeaks(20, 18, 0.5)).toBe('biphasic');
    expect(renalPatternFromPeaks(2, 18, 0.5)).toBe('monophasic');
    expect(renalPatternFromPeaks(5, 20, 1.9)).toBe('monophasic');
  });

  // Decisión 447. A ±50 cm/s (bin 0,78 cm/s) la envolvente mira desde el bin 3 (2,34 cm/s) y una onda bajo ese suelo en el filtro
  // de pared, en él o hasta ½ bin más arriba (2,73 cm/s) se lee en el suelo + 1 bin, 3,125 cm/s. La S medida en un espectro se
  // juzga con esa resolución.
  it('renal: una S que no sube del suelo de su banda no es un pico, y a un bin de él no decide «bifásico» (decisión 447)', () => {
    const res = { floorCms: 2.34375, stepCms: 0.78125 };
    // en el suelo con D de 10,16: S/D 0,31, pero la onda cabe bajo el suelo + ½ bin, por debajo de 0,3·D = 3,05
    expect(renalPatternFromPeaks(3.125, 10.16, 0, 1.77)).toBe('biphasic');
    expect(renalPatternFromPeaks(3.125, 10.16, 0, 1.77, res)).toBe('monophasic');
    expect(renalPatternFromPeaks(3.125, 9.2, 0, 1.77, res)).toBe('monophasic');
    // …salvo que la frontera 0,3·D caiga también en ese intervalo: entonces no se resuelve. Con D 8,2 (0,3·D = 2,46) la onda
    // puede ser una S de 2,8 cm/s, la de una bifásica verdadera con D 8,6 (S/D 0,33): no es monofásica
    expect(renalPatternFromPeaks(3.125, 8.2, 0, 1.77, res)).toBe('indeterminate');
    expect(renalPatternFromPeaks(3.125, 7, 0, 1.77, res)).toBe('indeterminate');
    // un bin sobre esa lectura: la onda queda entre el suelo y lo leído
    expect(renalPatternFromPeaks(3.906, 12, 0, 1.77, res)).toBe('indeterminate');
    expect(renalPatternFromPeaks(3.906, 13.1, 0, 1.77, res)).toBe('monophasic');
    expect(renalPatternFromPeaks(3.906, 7.5, 0, 1.77, res)).toBe('indeterminate');
    // clara sobre el suelo, como siempre; y la continuidad no cambia
    expect(renalPatternFromPeaks(4.7, 12, 0, 1.77, res)).toBe('biphasic');
    expect(renalPatternFromPeaks(3.125, 12, 4, 1.77, res)).toBe('continuous');
  });

  // Decisión 569. A ±92 cm/s un bin son 1,44 cm/s. El espectro ensancha las dos ondas y la S, que es la pequeña, subía al 30 % de D.
  it('renal: lo que el espectro añade a S y a D no hace bifásica una vena monofásica (decisión 569)', () => {
    const res = { floorCms: 2.8875, stepCms: 1.44375 };
    // lo leído en la congestión grave y en la cirrosis, con S/D 0,22–0,23 de verdad: 5 bins de S frente a 16 de D
    expect(renalPatternFromPeaks(7.21875, 23.1, 0, 1.77)).toBe('biphasic');
    expect(renalPatternFromPeaks(7.21875, 23.1, 0, 1.77, res)).toBe('monophasic');
    // una S de un bin más ya es una bifásica, y sigue siéndolo
    expect(renalPatternFromPeaks(8.6625, 23.1, 0, 1.77, res)).toBe('biphasic');
    // la frontera es S − ½ bin = 0,3 · (D − ½ bin)
    const s = (d: number) => res.stepCms / 2 + 0.3 * (d - res.stepCms / 2);
    expect(renalPatternFromPeaks(s(23.1) + 1e-6, 23.1, 0, 1.77, res)).toBe('biphasic');
    expect(renalPatternFromPeaks(s(23.1) - 1e-6, 23.1, 0, 1.77, res)).toBe('monophasic');
    // con inversión clara, fuera del esquema como siempre
    expect(renalPatternFromPeaks(8.6625, 23.1, -5, 1.77, res)).toBe('reversal-out-of-scheme');
  });

  // Decisión 571. Con el ajuste de partida (±40 cm/s y 20 Hz: suelo 1,875 cm/s, bin 0,625) el valle de una vena que se para se traza
  // en el suelo o un bin más arriba, como la S de la 447. Contado como flujo, la bifásica del grave tras 500 mL salía «continua».
  it('renal: un valle leído junto al suelo es una pausa solo con el suelo fino del ajuste de partida (decisión 571)', () => {
    const start = { floorCms: 1.875, stepCms: 0.625, pauseCeilingCms: 2.31 };
    // sin el tope, como antes: flujo
    expect(renalPatternFromPeaks(8, 12, 2.5, 1.6, { floorCms: 1.875, stepCms: 0.625 })).toBe('continuous');
    // en el suelo y un bin más arriba, pausa: la S decide entre bifásica y monofásica
    expect(renalPatternFromPeaks(8, 12, 1.876, 1.6, start)).toBe('biphasic');
    expect(renalPatternFromPeaks(8, 12, 2.5, 1.6, start)).toBe('biphasic');
    expect(renalPatternFromPeaks(4.4, 20, 2.5, 1.6, start)).toBe('monophasic');
    // medio bin más ya es flujo
    expect(renalPatternFromPeaks(8, 12, 2.8125, 1.6, start)).toBe('continuous');
    // a ±80 cm/s (suelo 2,5 cm/s, bin 1,25) el suelo + ½ bin pasa del tope: ahí también se lee una vena que no se para
    expect(renalPatternFromPeaks(8, 12, 3.75, 1.6, { floorCms: 2.5, stepCms: 1.25, pauseCeilingCms: 2.31 })).toBe('continuous');
    // la pausa nueva pasa por las reglas de la S: con el suelo en 0,3 del pico no se decide (570) y una S junto al suelo es monofásica (447)
    expect(renalPatternFromPeaks(5, 6, 2.5, 1.6, start)).toBe('indeterminate');
    expect(renalPatternFromPeaks(2.5, 12, 2.5, 1.6, start)).toBe('monophasic');
    // el tope justo: suelo + ½ bin = 2,1875
    expect(renalPatternFromPeaks(8, 12, 2.5, 1.6, { ...start, pauseCeilingCms: 2.1875 })).toBe('biphasic');
    expect(renalPatternFromPeaks(8, 12, 2.5, 1.6, { ...start, pauseCeilingCms: 2.187 })).toBe('continuous');
  });

  // Decisión 570. En una vena lenta o casi perpendicular al haz el suelo se come el valle de un flujo continuo.
  it('renal: un valle bajo el suelo no es una pausa si el suelo pasa de 0,3 del pico (decisión 570)', () => {
    // el ajuste inicial, ±40 cm/s y 20 Hz: el suelo en 3 bins
    const res = { floorCms: 1.875, stepCms: 0.625 };
    expect(renalPatternFromPeaks(3.75, 3.75, 0, 1.6)).toBe('biphasic');
    expect(renalPatternFromPeaks(3.75, 3.75, 0, 1.6, res)).toBe('indeterminate');
    // la frontera es suelo = 0,3 · pico, sea el pico la S o la D. En ella no se resuelve: un pico de 10 bins con el valle bajo el suelo lo
    // dan la interlobar 1 bifásica del grave tras 500 mL (S de 7 bins) y la continua de la insuficiencia tricuspídea (S de 6)
    expect(renalPatternFromPeaks(7 * res.stepCms, 10 * res.stepCms, 0, 1.6, res)).toBe('indeterminate');
    expect(renalPatternFromPeaks(7 * res.stepCms, 10.5 * res.stepCms, 0, 1.6, res)).toBe('biphasic');
    const peak = res.floorCms / 0.3;
    for (const [s, d] of [
      [1, 0.8],
      [0.8, 1],
    ]) {
      expect(renalPatternFromPeaks(s * (peak + 0.01), d * (peak + 0.01), 0, 1.6, res)).toBe('biphasic');
      expect(renalPatternFromPeaks(s * (peak - 0.01), d * (peak - 0.01), 0, 1.6, res)).toBe('indeterminate');
    }
    // el valle que se ve sobre el suelo sigue siendo continuo
    expect(renalPatternFromPeaks(3.75, 3.75, 2.5, 1.6, res)).toBe('continuous');
  });

  it('fronteras: VCI 20 mm inclusiva, VCI ausente, VCI normal cierra el caso aunque falte todo, porta hepatófuga', () => {
    const normal = { hepatic: 'normal' as const, portalPulsatilityFraction: 10, renal: 'continuous' as const };
    expect(classifyVexusC({ ivcMaxDiameterMm: 20, ...normal }).grade).toBe(1);
    expect(classifyVexusC({ ivcMaxDiameterMm: 19.999, ...normal }).grade).toBe(0);
    for (const ivc of [null, Number.NaN]) {
      const r = classifyVexusC({ ivcMaxDiameterMm: ivc, ...normal });
      expect(r.grade).toBeNull();
      expect(r.gradeRange).toBeNull();
      expect(r.status).toBe('ivc-not-assessed');
      expect(r.ivcDilated).toBeNull();
    }
    const closed = classifyVexusC({
      ivcMaxDiameterMm: 18,
      hepatic: 'not-assessed',
      portalPulsatilityFraction: null,
      renal: 'not-assessed',
    });
    expect(closed.grade).toBe(0);
    expect(closed.status).toBe('complete');
    expect(closed.missingCount).toBe(3);
    const hepatofugal = classifyVexusC({
      ivcMaxDiameterMm: 22,
      hepatic: 'normal',
      portalPulsatilityFraction: portalPulsatilityFraction(-8, -8),
      renal: 'continuous',
    });
    expect(hepatofugal.portalClass).toBe('not-applicable');
    expect(hepatofugal.grade).toBeNull();
    expect(hepatofugal.gradeRange).toEqual([1, 2]);
    expect(hepatofugal.status).toBe('incomplete');
    // fronteras de los patrones: interrupción = mínimo ≤ max(2,2 cm/s, 10 % del máximo); S ≥ 30 % de D
    expect(renalPatternFromPeaks(10, 15, 2.201)).toBe('continuous');
    expect(renalPatternFromPeaks(10, 15, 2.2)).toBe('biphasic');
    expect(renalPatternFromPeaks(40, 30, 4.001)).toBe('continuous');
    expect(renalPatternFromPeaks(40, 30, 4)).toBe('biphasic');
    expect(renalPatternFromPeaks(6, 20, 0)).toBe('biphasic');
    expect(renalPatternFromPeaks(5.999, 20, 0)).toBe('monophasic');
    expect(renalPatternFromPeaks(15, 18, -3.6)).toBe('biphasic');
    expect(renalPatternFromPeaks(15, 18, -3.61)).toBe('reversal-out-of-scheme');
    expect(renalPatternFromPeaks(-5, -2, -8)).toBe('not-assessed');
    expect(hepaticPatternFromPeaks(0, 20)).toBe('indeterminate');
    expect(portalPulsatilityFraction(20, 20)).toBe(0);
    for (const [pf, near] of [
      [29, true],
      [31, true],
      [49, true],
      [51, true],
      [28.99, false],
      [31.01, false],
    ] as [number, boolean][]) {
      expect(
        classifyVexusC({ ivcMaxDiameterMm: 22, hepatic: 'normal', portalPulsatilityFraction: pf, renal: 'continuous' }).portalNearThreshold,
      ).toBe(near);
    }
  });
});
