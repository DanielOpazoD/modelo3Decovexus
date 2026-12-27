import { describe, expect, it } from 'vitest';
import { personShader } from '../anatomy/gpu/personShader';
import { gastricGlsl, GASTRIC_WALL } from '../anatomy/organs/abdomen';
import { GASTRIC_312 } from '../anatomy/people/s0028/cpu';
import { S0028_BUNDLE } from '../anatomy/people/s0028/descriptor';
import { S0028_TISSUE_LOOK } from '../anatomy/people/s0028/gpu';
import type { PersonGpuPlan } from '../anatomy/person';
import { Tissue, TISSUES } from '../anatomy/tissues';
import type { Vec3 } from '../core/vec3';
import { glslFloat } from '../ultrasound/receiver';
import { FRAG_RAWFIELD, FRAG_RAWFIELD_CACHED, FRAG_RAWFIELD_CACHED_STEERED } from '../ultrasound/shaders/passes.glsl';
import {
  clumpGain,
  GASTRIC_SUSPENSION,
  gastricSuspension,
  SPECKLE_TISSUE_GLSL,
  strongScatter,
  TISSUE_SALT_STEP,
} from '../ultrasound/speckleField';
import { rng } from './syntheticSpeckle';

const lumen = Tissue.GastricContents;
const look: NonNullable<PersonGpuPlan['tissueLook']> = S0028_TISSUE_LOOK;
const back = (t: Tissue) => look[t]?.backscatter ?? TISSUES[t].backscatter;
const h = 0.42; // [ESTIMADO] Paso de uLattice en renderer.ts.

describe('estómago de s0028 como víscera hueca (decisión 312)', () => {
  it('s0028 conserva las capas de la 312 y los dispersores puntuales en ambas miradas de B', () => {
    expect([GASTRIC_312.muscularisMm, GASTRIC_312.submucosaMm, GASTRIC_312.submucosaFoldMm]).toEqual([1.2, 2.8, 0.4]);
    const source = FRAG_RAWFIELD;
    expect(source).toContain(gastricGlsl(GASTRIC_WALL));
    expect(source).toMatch(/if \(t == T_GASTRIC_CONTENTS\) return/);
    const params = strongScatter(lumen).map(glslFloat).join(', ');
    for (const shader of [source, FRAG_RAWFIELD_CACHED, FRAG_RAWFIELD_CACHED_STEERED]) {
      const s0028 = personShader(shader, { person: 's0028', bundle: S0028_BUNDLE });
      expect(s0028).toContain(gastricGlsl(GASTRIC_312));
      expect(s0028).not.toContain(gastricGlsl(GASTRIC_WALL));
      expect(s0028).toContain(`if (t == T_GASTRIC_CONTENTS) return vec3(${params});`);
    }
  });

  it('la suspensión gástrica comparte desplazamiento y ganancia en ambas miradas de B', () => {
    const { cellMm, mean, norm, logGain } = GASTRIC_SUSPENSION;
    expect(SPECKLE_TISSUE_GLSL).toContain(`float gastricSuspension(inout vec3 m, float h) {
  float gastricFluctuation = valueNoise(m / ${glslFloat(cellMm)}, uSeed) - ${glslFloat(mean)};
  m += h * gastricFluctuation;
  return ${glslFloat(norm)} * exp(${glslFloat(logGain)} * gastricFluctuation);
}`);
    // El bloque se compila también sin la pasada B (gemelos de pared en e2e): la retícula entra por parámetro.
    expect(SPECKLE_TISSUE_GLSL).not.toContain('uLattice');
    // Solo en la luz, antes de consultar los dispersores del plano.
    for (const [shader, field] of [
      [FRAG_RAWFIELD_CACHED, 'fieldForBase'],
      [FRAG_RAWFIELD_CACHED_STEERED, 'fieldForPhBase'],
    ]) {
      const source = personShader(shader, { person: 's0028', bundle: S0028_BUNDLE });
      expect(source).toContain(`if (tissue == T_GASTRIC_CONTENTS) gain *= gastricSuspension(m, uLattice);\n  return ${field}(m,`);
    }
  });

  it('s0028 mantiene un fondo oscuro con ecos finos y densos de brillo moderado', () => {
    const [p, particle, background] = strongScatter(lumen);
    const db = (v: number) => 20 * Math.log10(v * back(lumen));
    // Banda nominal [ESTIMADO] de la 578, antes de modular la concentración. El 0,3 % a ×80 de la 332 llegaría a +17 dB
    // con la retrodispersión 0,45 de esta persona, y un 0,6 % a ×24 (+8,6 dB) daba puntos sueltos y regulares.
    expect(p).toBeGreaterThan(0.02);
    expect(p).toBeLessThan(0.05);
    expect(db(background)).toBeGreaterThan(-20);
    expect(db(background)).toBeLessThan(-15);
    expect(db(particle)).toBeGreaterThan(0);
    expect(db(particle)).toBeLessThan(5);
  });

  it('desplaza los nodos y varía la concentración sin perder potencia media ni contraste con la pared', () => {
    const [p, particle, background] = strongScatter(lumen);
    const nominal = back(lumen) ** 2 * ((1 - p) * background ** 2 + p * particle ** 2);
    const clump = look[lumen]?.speckleClump ?? TISSUES[lumen].speckleClump ?? 0;
    // [ESTIMADO] Muestreo reproducible del material en un cubo de 300 mm.
    const random = rng(578);
    const gains: number[] = [];
    let sumPower = 0;
    let minShift = Infinity;
    let maxShift = -Infinity;
    const n = 40_000;
    for (let i = 0; i < n; i++) {
      const m: Vec3 = [random() * 300 - 150, random() * 300 - 150, random() * 300 - 150];
      const { point, gain } = gastricSuspension(m, h, 17);
      minShift = Math.min(minShift, point[0] - m[0]);
      maxShift = Math.max(maxShift, point[0] - m[0]);
      gains.push(gain);
      sumPower += (gain * clumpGain(m, clump, 17, lumen * TISSUE_SALT_STEP)) ** 2;
    }
    // [ESTIMADO] Ambos sentidos, hasta medio paso, y un factor 4–8 entre P10 y P90. La 578 sola da cero y uno.
    expect(minShift).toBeGreaterThanOrEqual(-h / 2);
    expect(minShift).toBeLessThan(-h / 4);
    expect(maxShift).toBeGreaterThan(h / 4);
    expect(maxShift).toBeLessThanOrEqual(h / 2);
    gains.sort((a, b) => a - b);
    const spread = gains[0.9 * n] / gains[0.1 * n];
    expect(spread).toBeGreaterThan(4);
    expect(spread).toBeLessThan(8);
    // [ESTIMADO] Potencia relativa antes del haz. La 578 da 0,061965 frente al hígado nominal, con 1,62 dB
    // hasta la muscular, 12,08 hasta la mucosa y 20,38 hasta la submucosa. Margen de medio dB en la media.
    const power = nominal * (sumPower / n);
    const contrast = (t: Tissue) => 10 * Math.log10(back(t) ** 2 / power);
    expect(Math.abs(contrast(Tissue.Liver) - 12.08)).toBeLessThan(0.5);
    expect(contrast(Tissue.GutMuscularis)).toBeGreaterThan(1);
    expect(contrast(Tissue.Bowel)).toBeGreaterThan(11);
    expect(contrast(Tissue.GutSubmucosa)).toBeGreaterThan(19);
    expect(contrast(Tissue.SoftCapsule)).toBeGreaterThan(15);
  });
});
