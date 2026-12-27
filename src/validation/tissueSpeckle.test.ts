import { describe, expect, it } from 'vitest';
import { TISSUES, Tissue } from '../anatomy/tissues';
import type { Vec3 } from '../core/vec3';
import {
  ElevationAnchor,
  CLUMP_CELL_MM,
  TISSUE_SALT_STEP,
  clumpGain,
  anchoredClumpGain,
  heterogeneityDb,
  speckleSliceField,
  type SpeckleAnchorState,
} from '../ultrasound/speckleField';

/**
 * Moteado por tejido (decisión 56) con el gemelo TS de la pasada B. Antes un solo campo servía a
 * todos los tejidos (solo cambiaba la amplitud): el patrón continuaba a través de las paredes y el
 * seno renal era «hígado más brillante»; y la heterogeneidad del parénquima eran cubos de 6,25 mm
 * con saltos de hasta 4 dB en sus caras.
 */
const H = 0.42;
const SEED = (1234 % 1000) / 7;
const anchor: SpeckleAnchorState = new ElevationAnchor().update([0, 0, 0], [0, 0, 1], 0);
const field = (m: Vec3, tissue: Tissue) => speckleSliceField(m, H, 2, SEED + tissue * TISSUE_SALT_STEP, anchor);

/** Puntos separados 1,5 mm (> célula de grumo y de retícula): muestras casi independientes. */
function grid(n: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push([-60 + 1.5 * i, 20 + 1.5 * j, -40 + 0.37 * i]);
  return out;
}

function corr(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return sab / Math.sqrt(saa * sbb);
}

const snr = (amp: number[]) => {
  const mean = amp.reduce((s, v) => s + v, 0) / amp.length;
  const sd = Math.sqrt(amp.reduce((s, v) => s + (v - mean) ** 2, 0) / amp.length);
  return mean / sd;
};

describe('moteado por tejido (decisión 56)', () => {
  it('la concentración no salta en caras de celda sin interfaz anatómica, en ninguno de los tres ejes', () => {
    let worstDb = 0;
    // Testigos de caras, no de centros: la implementación previa salta aunque ε tienda a cero.
    // ±0,00001 mm y 0,001 dB son tolerancias numéricas; no calibración de resolución clínica.
    for (const clump of [TISSUES[Tissue.RenalSinus].speckleClump!, 0.5, 0.6, 1])
      for (let axis = 0; axis < 3; axis++)
        for (let i = -20; i <= 20; i++) {
          const a: Vec3 = [13.17, -7.39, 4.21];
          a[axis] = i * CLUMP_CELL_MM - 0.00001;
          const b: Vec3 = [...a];
          b[axis] += 0.00002;
          worstDb = Math.max(worstDb, Math.abs(20 * Math.log10(clumpGain(a, clump, SEED) / clumpGain(b, clump, SEED))));
        }
    expect(worstDb).toBeLessThan(0.001);
  });

  it('conserva potencia media, heterogeneidad y retorno material sin cambiar el tejido de agrupación cero', () => {
    let seed = 20261007;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296;
    const points: Vec3[] = Array.from({ length: 20000 }, () => [rnd() * 300 - 150, rnd() * 300 - 150, rnd() * 300 - 150]);
    for (const clump of [TISSUES[Tissue.RenalSinus].speckleClump!, 0.5, 0.6, 1]) {
      const powers = points.map((p) => clumpGain(p, clump, SEED) ** 2);
      const mean = powers.reduce((sum, p) => sum + p, 0) / powers.length;
      // 5 % cubre el muestreo finito independiente; ningún promedio por ventana corrige el campo.
      expect(mean).toBeGreaterThan(0.95);
      expect(mean).toBeLessThan(1.05);
      expect(Math.max(...powers) - Math.min(...powers)).toBeGreaterThan(0.5);
    }
    for (const p of points.slice(0, 100)) {
      expect(clumpGain(p, 0, SEED)).toBe(1);
      expect(clumpGain([...p], 1, SEED)).toBe(clumpGain(p, 1, SEED));
    }
  });

  it('cada tejido es otra población: el moteado no continúa a través de un borde', () => {
    // la independencia se mide en el campo complejo (parte real): la magnitud de un campo
    // interpolado en retícula comparte entre realizaciones la modulación de varianza por posición
    const pts = grid(40);
    const liver = pts.map((m) => field(m, Tissue.Liver)[0]);
    const wall = pts.map((m) => field(m, Tissue.VesselWallPortal)[0]);
    const sinus = pts.map((m) => field(m, Tissue.RenalSinus)[0]);
    expect(Math.abs(corr(liver, wall))).toBeLessThan(0.08);
    expect(Math.abs(corr(liver, sinus))).toBeLessThan(0.08);
    // el mismo tejido en el mismo punto, idéntico (el medio está fijo)
    expect(pts.map((m) => field(m, Tissue.Liver)[0])).toEqual(liver);
  });

  it('la heterogeneidad del parénquima es continua y conserva su desviación (1,15 dB)', () => {
    let maxJump = 0;
    const vals: number[] = [];
    for (let i = 0; i < 4000; i++) {
      const m: Vec3 = [-150 + 0.077 * i, 30 + 0.051 * i, -90 + 0.033 * i];
      const v = heterogeneityDb(m, SEED);
      vals.push(v);
      maxJump = Math.max(maxJump, Math.abs(heterogeneityDb([m[0] + 0.1, m[1], m[2]], SEED) - v));
    }
    // antes, en las caras de los cubos: saltos de hasta 4 dB en cualquier distancia
    expect(maxJump).toBeLessThan(0.2);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length);
    expect(sd).toBeGreaterThan(0.9);
    expect(sd).toBeLessThan(1.4);
  });

  // Como la pasada B: amplitud ¼ ½ ¼ de los tres planos de elevación y UN grumo por píxel, del
  // plano central, sobre la coordenada anclada. Con un grumo por plano la grasa salía 0,5 dB más
  // oscura (se promediaban tres células) y el grano del seno parpadeaba al inclinar.
  const passB = (m: Vec3, tissue: Tissue, st: SpeckleAnchorState, e: Vec3, se = 2): number => {
    const at = (k: number) =>
      Math.hypot(
        ...speckleSliceField(
          [m[0] + e[0] * se * k, m[1] + e[1] * se * k, m[2] + e[2] * se * k],
          H,
          se,
          SEED + tissue * TISSUE_SALT_STEP,
          st,
        ),
      );
    const amp = 0.5 * at(0) + 0.25 * (at(1) + at(-1));
    return amp * anchoredClumpGain(m, se, TISSUES[tissue].speckleClump ?? 0, SEED, tissue * TISSUE_SALT_STEP, st);
  };

  it('los grumos del seno renal dan estadística K con la misma potencia media; el hígado sigue Rayleigh', () => {
    expect(TISSUES[Tissue.Liver].speckleClump ?? 0).toBe(0);
    expect(TISSUES[Tissue.RenalSinus].speckleClump ?? 0).toBeGreaterThan(0);
    const pts = grid(70);
    const e: Vec3 = [0, 0, 1];
    const sinus = pts.map((m) => passB(m, Tissue.RenalSinus, anchor, e));
    const noClump = pts.map((m) => {
      const at = (k: number) =>
        Math.hypot(...speckleSliceField([m[0], m[1], m[2] + 2 * k], H, 2, SEED + Tissue.RenalSinus * TISSUE_SALT_STEP, anchor));
      return 0.5 * at(0) + 0.25 * (at(1) + at(-1));
    });
    const power = (a: number[]) => a.reduce((s, v) => s + v * v, 0) / a.length;
    // potencia media: la misma (±6 %) tras los tres planos, así que la ecogenicidad no cambia
    expect(power(sinus) / power(noClump)).toBeGreaterThan(0.94);
    expect(power(sinus) / power(noClump)).toBeLessThan(1.06);
    // Agrupación leve antes de sumar los lóbulos. El límite anterior (>0,3) exigía el exceso de contraste de σ=1
    // (pérdida de SNR 0,43). La banda [ESTIMADO] excluye ese caso y el campo sin grumos (pérdida cero).
    const loss = snr(noClump) - snr(sinus);
    expect(loss).toBeGreaterThan(0.05);
    expect(loss).toBeLessThan(0.18);
  });

  it('los grumos del seno siguen al medio anclado: inclinar medio grado no los hace parpadear', () => {
    // plano a 100 mm de la sonda, inclinado 0,5° alrededor de un eje del plano: los puntos se mueven
    // en elevación 0,87 mm a esa profundidad, menos que el grosor de corte
    const st = new ElevationAnchor().update([0, 0, 0], [0, 0, 1], 0);
    const tilt = (0.5 * Math.PI) / 180;
    const base: Vec3[] = [];
    for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) base.push([-30 + i, 100, -30 + j]);
    const moved = base.map((p): Vec3 => [p[0], p[1] * Math.cos(tilt), p[2] + p[1] * Math.sin(tilt)]);
    // Conservar también el control de alto contraste de la 56.
    for (const clump of [TISSUES[Tissue.RenalSinus].speckleClump!, 1]) {
      const g0 = base.map((m) => anchoredClumpGain(m, 2.2, clump, SEED, 0, st));
      const g1 = moved.map((m) => anchoredClumpGain(m, 2.2, clump, SEED, 0, st));
      expect(corr(g0, g1)).toBeGreaterThan(0.7);
    }
  });
});
