import { describe, expect, it } from 'vitest';
import { personShader } from '../anatomy/gpu/personShader';
import { gastricGlsl, GASTRIC_WALL } from '../anatomy/organs/abdomen';
import { GASTRIC_312 } from '../anatomy/people/s0028/cpu';
import { S0028_BUNDLE } from '../anatomy/people/s0028/descriptor';
import { FRAG_RAWFIELD } from '../ultrasound/shaders/passes.glsl';

describe('estómago de s0028 como víscera hueca (decisión 312)', () => {
  it('s0028 conserva las capas de la 312 y su contenido sin dispersores fuertes', () => {
    expect([GASTRIC_312.muscularisMm, GASTRIC_312.submucosaMm, GASTRIC_312.submucosaFoldMm]).toEqual([1.2, 2.8, 0.4]);
    const source = FRAG_RAWFIELD;
    expect(source).toContain(gastricGlsl(GASTRIC_WALL));
    expect(source).toMatch(/if \(t == T_GASTRIC_CONTENTS\) return/);
    const s0028 = personShader(source, { person: 's0028', bundle: S0028_BUNDLE });
    expect(s0028).toContain(gastricGlsl(GASTRIC_312));
    expect(s0028).not.toContain(gastricGlsl(GASTRIC_WALL));
    expect(s0028).not.toMatch(/T_GASTRIC_CONTENTS\) return/);
  });
});
