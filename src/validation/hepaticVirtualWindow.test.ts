import { describe, expect, it } from 'vitest';
import { AnatomyQuery } from '../anatomy/query';
import { VenousSpectralAcquisition } from './support/legacyPerson/venousSpectral';
import { NORMAL_ADULT } from '../cases';
import { PhysiologyEngine } from '../physiology/engine';
import { DEFAULT_BMODE } from '../ultrasound/renderer';
import { AnatomyScene } from './support/legacyPerson/scene';

describe('inclinación física de la ventana suprahepática virtual', () => {
  it('la opción habitual conserva la IQ anterior y la inclinación no cambia los otros dos haces', () => {
    const p = { ...NORMAL_ADULT, respiratoryPattern: 'apnea-expiratory' as const };
    const query = new AnatomyQuery(new AnatomyScene(p));
    const engine = new PhysiologyEngine(p, query.scene.vesselAreas());
    for (let i = 0; i < 7500; i++) engine.step();
    const a = new VenousSpectralAcquisition(query, engine.sample, p.seed, p, DEFAULT_BMODE);
    const b = new VenousSpectralAcquisition(query, engine.sample, p.seed, p, DEFAULT_BMODE, 'venous', 'standard');
    const c = new VenousSpectralAcquisition(query, engine.sample, p.seed, p, DEFAULT_BMODE, 'venous', 'tilted');
    expect(a.gateInfo).toEqual(b.gateInfo);
    expect(c.gateInfo.slice(1)).toEqual(a.gateInfo.slice(1));
    expect(c.gate(0, engine.sample).beamDir).not.toEqual(a.gate(0, engine.sample).beamDir);
    const history = Array.from({ length: 100 }, () => engine.step());
    const before = JSON.stringify({ patient: p, history });
    const time = engine.clock.t;
    for (const acquisition of [a, b, c]) acquisition.push(history, engine.clock.dt);
    expect(b.chains.map((x) => x.spectral.columns)).toEqual(a.chains.map((x) => x.spectral.columns));
    expect(c.chains.slice(1).map((x) => x.spectral.columns)).toEqual(a.chains.slice(1).map((x) => x.spectral.columns));
    expect(JSON.stringify({ patient: p, history })).toBe(before);
    expect(engine.clock.t).toBe(time);
  });
});
