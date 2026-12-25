import { beforeAll, describe, expect, it } from 'vitest';
import { tubeGridReach } from '../anatomy/gpu/tubeGrid';
import { AnatomyQuery } from '../anatomy/query';
import { Tissue } from '../anatomy/tissues';
import { NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import { PhysiologyEngine } from '../physiology/engine';
import type { VesselId } from '../physiology/vessels';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { AnatomyScene } from './support/legacyPerson/scene';
import { junctionWitness } from './support/vascularJunctions';

describe.each([false, true])('aorta, atlas=%s', (withAtlas) => {
  beforeAll(() => {
    if (withAtlas) loadS0028Fixture();
  }, 60_000);

  it.each([NORMAL_ADULT, SEVERE_CONGESTION])(`$id: esfera, alcance y ostia todo el ciclo, atlas=${withAtlas}`, (patient) => {
    const scene = new AnatomyScene(patient);
    expect(scene.identity.person === 's0028').toBe(withAtlas);
    const query = new AnatomyQuery(scene);
    const engine = new PhysiologyEngine(patient, scene.vesselAreas());
    const aorta = scene.vesselById.get('aorta')!;
    const sphere = scene.tubeBounds[scene.vessels.indexOf(aorta)];
    const rMax = Math.max(...aorta.tube.nodes.map((n) => n.r));
    for (let step = 0; step < 3000; step++) {
      const s = engine.step();
      const cal = query.caliberFor(s);
      const h = [0, aorta.tube.nodes.length, 1, cal.radiusScale('aorta'), aorta.wallMm, ...Array<number>(15).fill(0)];
      const reach = tubeGridReach(new Float32Array(h), rMax);
      expect(reach).toBeGreaterThanOrEqual(rMax * s.aortaRadiusScale + aorta.wallMm);
      for (const n of aorta.tube.nodes) {
        const distance = Math.hypot(...n.p.map((v, k) => v - sphere.center[k]));
        expect(distance + n.r * s.aortaRadiusScale + aorta.wallMm).toBeLessThanOrEqual(sphere.r);
      }
      if (step % 10) continue;
      for (const id of (withAtlas
        ? ['celiacTrunk', 'sma', 'renalArteryRight', 'renalArteryLeft', 'ima', 'iliacArteryRight', 'iliacArteryLeft']
        : ['celiacTrunk', 'sma', 'renalArteryRight', 'renalArteryLeft']) as VesselId[]) {
        const witness = junctionWitness(scene.vesselById, cal, [id, 'aorta', 0]);
        expect(witness.fieldMargin, `${id} t=${s.t}`).toBeGreaterThan(1e-6);
        for (const point of witness.path) expect(scene.classify(point, cal).tissue, `${id} t=${s.t}`).toBe(Tissue.Blood);
      }
    }
  });
});
