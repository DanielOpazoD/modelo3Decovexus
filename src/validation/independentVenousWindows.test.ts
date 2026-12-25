import { beforeAll, describe, expect, it } from 'vitest';
import { AnatomyQuery } from '../anatomy/query';
import { AcousticWindowUnavailableError, VenousSpectralAcquisition } from './support/legacyPerson/venousSpectral';
import { NORMAL_ADULT } from '../cases';
import { PhysiologyEngine } from '../physiology/engine';
import { DEFAULT_BMODE } from '../ultrasound/renderer';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { AnatomyScene } from './support/legacyPerson/scene';

describe('territorios PW independientes, misma cadena física', () => {
  it('separar las tres ventanas conserva puertas, semillas, IQ y replay exactamente', () => {
    const p = { ...NORMAL_ADULT, respiratoryPattern: 'apnea-expiratory' as const };
    const query = new AnatomyQuery(new AnatomyScene(p));
    const engine = new PhysiologyEngine(p, query.scene.vesselAreas());
    for (let i = 0; i < 7500; i++) engine.step();
    const all = new VenousSpectralAcquisition(query, engine.sample, p.seed, p, DEFAULT_BMODE);
    const single = [0, 1, 2].map(
      (i) => new VenousSpectralAcquisition(query, engine.sample, p.seed, p, DEFAULT_BMODE, 'venous', 'standard', i),
    );
    const history = Array.from({ length: 100 }, () => engine.step());
    const source = JSON.stringify({ p, history });
    for (let replay = 0; replay < 2; replay++) {
      if (replay) {
        all.reacquire();
        for (const a of single) a.reacquire();
      }
      all.push(history, engine.clock.dt);
      for (const [i, a] of single.entries()) {
        a.push(history.slice(0, 37), engine.clock.dt);
        a.push(history.slice(37), engine.clock.dt);
        expect(a.chains).toHaveLength(1);
        expect(a.chains[0].spectral.columns.length).toBeGreaterThan(10);
        expect(a.chains[0].spectral.columns).toEqual(all.chains[i].spectral.columns);
        expect(a.gateTracks[0]).toEqual(all.gateTracks[i]);
        expect(a.gateInfo[0]).toEqual(all.gateInfo[i]);
        expect(a.materialCenters[0]).toEqual(all.materialCenters[i]);
        expect(a.scales[0]).toBe(all.scales[i]);
        expect(a.gateLengthMm(0)).toBe(all.gateLengthMm(i));
        expect(a.prfHz(0)).toBe(all.prfHz(i));
      }
    }
    expect(JSON.stringify({ p, history })).toBe(source);
  });
  it('rechaza índices ajenos al dominio sin inventar una puerta', () => {
    const query = new AnatomyQuery(new AnatomyScene(NORMAL_ADULT));
    const engine = new PhysiologyEngine(NORMAL_ADULT, query.scene.vesselAreas());
    for (const i of [-1, 3, 0.5, NaN, Infinity])
      expect(() => new VenousSpectralAcquisition(query, engine.sample, 1, NORMAL_ADULT, DEFAULT_BMODE, 'venous', 'standard', i)).toThrow(
        RangeError,
      );
  });

  // Con la inspiración sostenida (diafragma 30 mm más bajo), las ventanas de la porta y del riñón de s0028 dejan de cortar su vaso
  describe('s0028', () => {
    beforeAll(() => {
      loadS0028Fixture();
    }, 60_000);

    it('una porta y un riñón inaccesibles no impiden adquirir la suprahepática real', () => {
      const p = { ...NORMAL_ADULT, respiratoryPattern: 'apnea-inspiratory' as const };
      const query = new AnatomyQuery(new AnatomyScene(p));
      const engine = new PhysiologyEngine(p, query.scene.vesselAreas());
      for (let i = 0; i < 500; i++) engine.step();
      const create = (i?: number) => new VenousSpectralAcquisition(query, engine.sample, p.seed, p, DEFAULT_BMODE, 'venous', 'standard', i);
      for (const missing of [undefined, 1, 2]) expect(() => create(missing), String(missing)).toThrow(AcousticWindowUnavailableError);
      const good = create(0);
      good.push(
        Array.from({ length: 50 }, () => engine.step()),
        engine.clock.dt,
      );
      expect(good.gateInfo[0].vessel).toBe('hvRight');
      expect(good.chains[0].spectral.columns.length).toBeGreaterThan(10);
      expect(good.chains[0].spectral.columns.every((c) => [...c.powerDb].every(Number.isFinite))).toBe(true);
    });
  });
});
