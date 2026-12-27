import { describe, expect, it } from 'vitest';
import { personShader } from '../anatomy/gpu/personShader';
import { gastricGlsl, GASTRIC_WALL } from '../anatomy/organs/abdomen';
import { GASTRIC_312 } from '../anatomy/people/s0028/cpu';
import { S0028_BUNDLE } from '../anatomy/people/s0028/descriptor';
import { S0028_TISSUE_LOOK } from '../anatomy/people/s0028/gpu';
import { Tissue } from '../anatomy/tissues';
import { glslFloat } from '../ultrasound/receiver';
import { FRAG_RAWFIELD, FRAG_RAWFIELD_CACHED, FRAG_RAWFIELD_CACHED_STEERED } from '../ultrasound/shaders/passes.glsl';
import { strongScatter } from '../ultrasound/speckleField';

describe('estómago de s0028 como víscera hueca (decisión 312)', () => {
  it('s0028 conserva las capas de la 312 y los dispersores puntuales en ambas miradas de B', () => {
    expect([GASTRIC_312.muscularisMm, GASTRIC_312.submucosaMm, GASTRIC_312.submucosaFoldMm]).toEqual([1.2, 2.8, 0.4]);
    const source = FRAG_RAWFIELD;
    expect(source).toContain(gastricGlsl(GASTRIC_WALL));
    expect(source).toMatch(/if \(t == T_GASTRIC_CONTENTS\) return/);
    const params = strongScatter(Tissue.GastricContents).map(glslFloat).join(', ');
    for (const shader of [source, FRAG_RAWFIELD_CACHED, FRAG_RAWFIELD_CACHED_STEERED]) {
      const s0028 = personShader(shader, { person: 's0028', bundle: S0028_BUNDLE });
      expect(s0028).toContain(gastricGlsl(GASTRIC_312));
      expect(s0028).not.toContain(gastricGlsl(GASTRIC_WALL));
      expect(s0028).toContain(`if (t == T_GASTRIC_CONTENTS) return vec3(${params});`);
    }
  });

  it('s0028 mantiene un fondo oscuro con ecos finos y densos de brillo moderado', () => {
    const [p, particle, background] = strongScatter(Tissue.GastricContents);
    const db = (v: number) => 20 * Math.log10(v * S0028_TISSUE_LOOK[Tissue.GastricContents].backscatter);
    // Banda de diseño [ESTIMADO] en los nodos, antes de la PSF. El 0,3 % a ×80 de la 332 llegaría a +17 dB con la retrodispersión
    // 0,45 de esta persona, y un 0,6 % a ×24 (+8,6 dB) daba puntos sueltos y regulares, como un estampado. Con un 3 % a +2 dB los
    // ecos se funden en una suspensión fina; sin partículas el fondo solo sería una masa.
    expect(p).toBeGreaterThan(0.02);
    expect(p).toBeLessThan(0.05);
    expect(db(background)).toBeGreaterThan(-20);
    expect(db(background)).toBeLessThan(-15);
    expect(db(particle)).toBeGreaterThan(0);
    expect(db(particle)).toBeLessThan(5);
  });
});
