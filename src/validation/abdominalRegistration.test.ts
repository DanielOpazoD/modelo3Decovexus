import { describe, expect, it } from 'vitest';
import { abdominalRegistrationAudit } from '../../tools/fidelity/abdominalRegistrationAudit';
import { PSOAS_NODES } from '../anatomy/organs/retroperitoneum';
import { Tissue } from '../anatomy/tissues';
import { NORMAL_ADULT } from '../cases';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

describe('renal registration and posterior compartment, before tissue precedence', () => {
  it('posterior kidneys with a free anterior abdomen', () => {
    const scene = new AnatomyScene(NORMAL_ADULT),
      report = abdominalRegistrationAudit(scene);
    expect(scene.kidneyRight.center[2]).toBeLessThan(scene.kidneyLeft.center[2]);
    for (const k of report.kidneys) {
      expect(k.anteriorSkinGapMm).toBeGreaterThan(90);
      expect(k.posteriorSkinGapMm).toBeLessThan(k.anteriorSkinGapMm / 2);
      expect(k.renalCenterAnteriorToSpineMm).toBeGreaterThan(0);
      expect(k.renalCenterAnteriorToSpineMm).toBeLessThan(12);
      expect(k.sampledWallClearanceMm).toBeGreaterThan(0.5);
      expect(k.sampledPsoasClearanceMm).toBeGreaterThan(5);
      expect(k.capsuleSamplesAheadOfPosteriorPeritoneum).toBe(0);
    }
    // Anatomical landmark in T12-L1: the psoas follows the vertebral frame in the actual classifier.
    const [x, y, z] = PSOAS_NODES[0];
    expect(scene.classify([x, y + scene.spine.y0 + 46, z], BASELINE_CALIBER).tissue).toBe(Tissue.Psoas);
  });
});
