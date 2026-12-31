import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../core/vec3';
import { BOWEL_GAS_GLSL, bowelGas, bowelGasTail, GAS_FACE } from '../ultrasound/gasFace';
import { levelOfGrey } from '../ultrasound/greyMap';
import { noiseGain } from '../ultrasound/harmonic';
import { CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import { glslFloat, RECEIVER_NOISE } from '../ultrasound/receiver';
import { DEFAULT_BMODE, DISPLAY_REF_DB, nominalTgcDbPerCm } from '../ultrasound/renderer';
import * as PASSES from '../ultrasound/shaders/passes.glsl';

// Los programas de B que dibujan lo de detrás del gas: los que llevan las réplicas de su reverberación.
const gasPrograms = Object.entries(PASSES).filter(
  ([name, source]) => name.startsWith('FRAG_') && typeof source === 'string' && source.includes('pow(Tg, float(k))'),
) as [string, string][];

describe('gas intestinal (decisión 325)', () => {
  it('la gaussiana de reverberación permanece definida antes y después de cada réplica', () => {
    expect(gasPrograms.length).toBeGreaterThan(0);
    for (const [name, source] of gasPrograms) {
      // GLSL ES no define pow(x, y) para x negativo, incluso con y = 2: z·z en lugar de pow(r − k·gasHit, 2.0).
      const gaussian = source.match(/for \(int k = 2; k <= 4; k\+\+\) \{([^}]+)\}/)?.[1];
      expect(gaussian, name).toBeDefined();
      expect(gaussian, name).toContain('exp(-0.5 * z * z)');
      expect(gaussian, name).not.toMatch(/pow\(\s*\(/);
    }
  });

  it('la pasada B de las dos miradas dibuja la cara y las estrías del gas intestinal', () => {
    const names = gasPrograms.map(([n]) => n);
    expect(names).toContain('FRAG_RAWFIELD');
    expect(names).toContain('FRAG_RAWFIELD_STEERED');
    for (const [name, source] of gasPrograms) {
      // la cara con el perfil y la R de la pleura (tejido/aire) y la cola con su estría, solo en el gas intestinal (tipo 2)
      expect(source, name).toContain('vec3 bowelGas(vec3 p, float step)');
      expect(source, name).toMatch(/spec \+= g\.y \* interfaceProfileEcho\(IF_PLEURA, 1\.0, 1\.0, /);
      expect(source, name).toContain('bowelGasTail(g.z, ');
    }
  });

  it('la GLSL del gas lleva las constantes y las expresiones de su gemelo', () => {
    for (const v of [
      GAS_FACE.cellMm,
      GAS_FACE.streakCellMm,
      GAS_FACE.faceMin,
      1 - GAS_FACE.faceMin,
      GAS_FACE.tailBase,
      GAS_FACE.tailStreak,
      GAS_FACE.ringDownMm,
      GAS_FACE.salt,
      GAS_FACE.salt + 7,
      GAS_FACE.salt + 13,
    ])
      expect(BOWEL_GAS_GLSL).toContain(glslFloat(v));
    expect(BOWEL_GAS_GLSL).toContain('smoothstep(0.2, 0.8, v) * step');
    expect(BOWEL_GAS_GLSL).toContain('smoothstep(0.3, 0.7, u)');
    expect(BOWEL_GAS_GLSL).toContain('smoothstep(0.55, 0.75, w)');
    expect(BOWEL_GAS_GLSL).toContain('(1.0 + (band - 1.0) * w)');
    const fade = GAS_FACE.smoothFaceFadeMm.map(glslFloat).join(', ');
    expect(BOWEL_GAS_GLSL).toContain(
      `if (w < 0.0) return mix(${glslFloat(GAS_FACE.smoothFaceTail)}, ${glslFloat(GAS_FACE.tailBase)}, smoothstep(${fade}, gasHit));`,
    );
  });

  // Una cara de gas de 80 mm, muestreada cada 0,7 mm (la separación de las líneas a 8–10 cm con el convexo).
  const face = Array.from({ length: 115 }, (_, i): Vec3 => [-30 + 0.7 * i * 0.8, 40 + 0.7 * i * 0.2, -110 + 0.7 * i * 0.56]);
  const step = 1.125; // paso de A0 con 18 cm

  it('la cara es irregular: tramos brillantes y huecos, ni uniforme ni una fila regular', () => {
    const gains = face.map((p) => bowelGas(p, step)[1]);
    const back = face.map((p) => bowelGas(p, step)[0]);
    // huecos (≤ 0,4) y tramos brillantes (≥ 0,8), cada uno entre el 10 y el 70 % de la cara
    const holes = gains.filter((g) => g <= 0.4).length / gains.length;
    const bright = gains.filter((g) => g >= 0.8).length / gains.length;
    expect(holes).toBeGreaterThan(0.1);
    expect(holes).toBeLessThan(0.7);
    expect(bright).toBeGreaterThan(0.1);
    expect(bright).toBeLessThan(0.7);
    expect(Math.min(...gains)).toBeGreaterThanOrEqual(GAS_FACE.faceMin);
    // la cara cae dentro del segmento de A0 en que empieza el gas, a profundidades distintas por línea
    expect(Math.min(...back)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...back)).toBeLessThan(step);
    expect(Math.max(...back) - Math.min(...back)).toBeGreaterThan(0.5 * step);
    // no periódica: los tramos brillantes no se repiten a intervalos fijos
    const runs: number[] = [];
    for (let i = 1; i < gains.length; i++) if (gains[i] >= 0.8 && gains[i - 1] < 0.8) runs.push(i);
    const gaps = runs.slice(1).map((v, i) => v - runs[i]);
    expect(new Set(gaps).size).toBeGreaterThan(1);
  });

  it('la sombra sucia lleva estrías en algunas líneas y la cola de antes en el resto', () => {
    const streaks = face.map((p) => bowelGas(p, step)[2]);
    const lit = streaks.filter((s) => s > 0.5).length / streaks.length;
    expect(lit).toBeGreaterThan(0.05);
    expect(lit).toBeLessThan(0.5);
    // sin estría, la cola de la decisión anterior, sin bandas
    for (const d of [0, 0.4, 3, 17]) expect(bowelGasTail(0, d, 35)).toBeCloseTo(GAS_FACE.tailBase, 12);
    // con estría, más fuerte de media y en bandas del periodo de la reverberación
    const n = 600;
    const mean = Array.from({ length: n }, (_, i) => bowelGasTail(1, (i * GAS_FACE.ringDownMm) / 100, 35)).reduce((a, b) => a + b) / n;
    expect(20 * Math.log10(mean / GAS_FACE.tailBase)).toBeGreaterThan(4);
    expect(bowelGasTail(1, 0, 35)).toBeGreaterThan(bowelGasTail(1, GAS_FACE.ringDownMm / 2, 35) * 5);
  });

  it('el refuerzo intercostal cabe entre el fondo solicitado y el contraste de las líneas A', () => {
    // [ESTIMADO] Intercostal sana, e8267376, x = 190 a 700×623. Invertir la curva y subir solo la potencia atribuible
    // a la cola, dejando fijos el ruido en armónica y los picos. La suma compleja real se comprueba en GPU.
    const db = (grey: number) => DEFAULT_BMODE.dynamicRangeDb * (levelOfGrey(grey / 255) - 1);
    const rxDb = 20 * Math.log10(Math.SQRT2 * RECEIVER_NOISE * noiseGain(true)) + DISPLAY_REF_DB;
    const tgc = nominalTgcDbPerCm(CONVEX_C35_PROFILE.bEffectiveMHz) / 10;
    for (const depth of [28, 35, 42]) {
      const backgroundDb = (grey: number, r: number) => {
        const gain = bowelGasTail(-1, r - depth, depth) / 0.3; // nivel anterior de la 575
        const noise = 10 ** ((rxDb + tgc * r) / 10);
        return 10 * Math.log10(noise + Math.max(0, 10 ** (db(grey) / 10) - noise) * gain ** 2);
      };
      // Medianas (gris, mm) de las dos bandas oscuras, y = 178–210 y 231–261. Objetivos del encargo en gris y dB.
      expect(backgroundDb(20, 85.8)).toBeGreaterThanOrEqual(db(35));
      expect(backgroundDb(11, 105.7)).toBeGreaterThanOrEqual(db(22));
      // Picos conservadores del encargo. Fondo de A1 en y = 130–151, de A2 en el extremo alto comunicado.
      expect(db(147) - backgroundDb(36, 66.3)).toBeGreaterThanOrEqual(6);
      expect(db(67) - backgroundDb(24, 85.8)).toBeGreaterThanOrEqual(6);
      // A3 en y = 268 frente a sus dos flancos a 8–14 px.
      expect(db(34) - (backgroundDb(11, 109.9) + backgroundDb(12, 118.5)) / 2).toBeGreaterThanOrEqual(6);
    }
  });

  it('la pleura sigue sin estrías y conserva el fondo del espejo y de la pleura profunda', () => {
    // Tipo 1,5 (espejo con cola): g.z = 0. La pleura lisa (−1) tras la cava y en la portal subcostal conserva el 0,3 de la 575.
    for (const d of [0, 0.4, 3, 17, 60]) {
      expect(bowelGasTail(0, d, 35)).toBe(0.3);
      expect(bowelGasTail(-1, d, 35)).toBe(GAS_FACE.smoothFaceTail);
      for (const depth of [125, 175]) expect(bowelGasTail(-1, d, depth)).toBe(0.3);
      expect(bowelGasTail(1, d, 35)).toBe(bowelGasTail(1, d, 125));
    }
    const [near, far] = GAS_FACE.smoothFaceFadeMm;
    expect(bowelGasTail(-1, 0, (near + far) / 2)).toBeCloseTo((GAS_FACE.smoothFaceTail + GAS_FACE.tailBase) / 2, 12);
  });

  it('la cola se apaga más deprisa de lo que la TGC la amplifica, en las tres miradas (decisión 575)', () => {
    // dB/mm de la caída frente a la compensación nominal de ida y vuelta a la frecuencia de la imagen (0,30 dB/mm): con los 40 mm de
    // antes (0,22 dB/mm) la cola crecía en pantalla con la profundidad.
    const decayDbPerMm = (20 * Math.log10(Math.E)) / GAS_FACE.tailEfoldMm;
    const tgcDbPerMm = nominalTgcDbPerCm(CONVEX_C35_PROFILE.bEffectiveMHz) / 10;
    expect(tgcDbPerMm).toBeGreaterThan(0.25);
    expect(decayDbPerMm).toBeGreaterThan(tgcDbPerMm + 0.2);
    expect((20 * Math.log10(Math.E)) / 40).toBeLessThan(tgcDbPerMm);
    // a 60 mm del gas, en pantalla, 14 dB o más por debajo de su nivel junto al gas; y no tan deprisa que desaparezca a 1 cm
    expect(60 * (decayDbPerMm - tgcDbPerMm)).toBeGreaterThan(14);
    expect(10 * decayDbPerMm).toBeLessThan(9);
    const efold = glslFloat(GAS_FACE.tailEfoldMm);
    expect(PASSES.FRAG_RAWFIELD).toContain(`bowelGasTail(g.z, r - gasHit, gasHit) * Tg * exp(-(r - gasHit) / ${efold});`);
    expect(PASSES.STEERED_FIELD_GLSL).toContain(`bowelGasTail(g.z, s - sGas, sGas) * Tg * exp(-(s - sGas) / ${efold});`);
  });

  it('las réplicas siguen el brillo y la profundidad exacta de la cara de su línea, en la mirada 0 (decisión 575)', () => {
    // (0,9 + ganancia · cara): sin cara (espejo con cola, 565) quedan como antes; con la pleura lisa de frente (8), 46 veces más
    expect(PASSES.FRAG_RAWFIELD).toContain(`tissue += vec2(a * (0.9 + ${glslFloat(GAS_FACE.replicaGain)} * g.y), 0.0);`);
    expect((0.9 + GAS_FACE.replicaGain * 8) / 0.9).toBeGreaterThan(40);
    // a múltiplos de la profundidad de la cara, no del centro de su fila gruesa: si no, la réplica sale a escalones entre líneas
    for (const source of [PASSES.FRAG_RAWFIELD, PASSES.STEERED_FIELD_GLSL]) {
      expect(source).toContain('float widthMm = g.z < 0.0 ? float(k) * IFACE_SIGMA_H : 1.2;');
      expect(source).toContain('exp(-0.5 * z * z) * (1.2 / widthMm);');
    }
    expect(PASSES.FRAG_RAWFIELD).toContain('float z = (r - float(k) * (gasHit - g.x)) / widthMm;');
    // las miradas dirigidas conservan las suyas: la pleura refleja fuera del eje
    expect(PASSES.STEERED_FIELD_GLSL).toContain('tissue += vec2(amp * 0.9, 0.0);');
    expect(PASSES.STEERED_FIELD_GLSL).toContain('float z = (s - float(k) * (sGas - (g.z < 0.0 ? g.x : 0.0))) / widthMm;');
  });
});
