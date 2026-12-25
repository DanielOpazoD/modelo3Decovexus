import { expect, it } from 'vitest';
import { attenuationDbPerCm, Tissue, TISSUES } from '../anatomy/tissues';
import { lumenExcessPerMm, rayAttenuationDb } from '../ultrasound/transmission';

it('acquires particulate scattering and finite material attenuation, with the declared fluid impedance proxy', () => {
  const c = TISSUES[Tissue.ColonicContents],
    fluid = TISSUES[Tissue.Fluid];
  expect(c.gas).toBe(false);
  expect(c.bone).toBe(false);
  expect(c.backscatter).toBeGreaterThan(fluid.backscatter);
  expect(c.speckleClump).toBeGreaterThan(0);
  expect([c.c, c.rho]).toEqual([fluid.c, fluid.rho]);
  expect(lumenExcessPerMm(Tissue.ColonicContents)).toBe(lumenExcessPerMm(Tissue.Fluid));
  const loss = rayAttenuationDb([Tissue.ColonicContents, Tissue.ColonicContents], 5, 2.5);
  expect(loss).toBeCloseTo(2 * attenuationDbPerCm(Tissue.ColonicContents, 2.5), 10);
});
