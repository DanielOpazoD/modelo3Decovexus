import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationSession } from '../app/session';
import { Store } from '../app/store';
import { ControlPanel } from '../ui/panel';
import { FakeElement, fakeDocument, findAll } from './support/fakeDom';
import { fixtureInstalled } from './support/legacyPerson/state';
import { recordingGl } from './support/recordingGl';

beforeEach(() => {
  vi.stubGlobal('document', Object.assign(fakeDocument(), { addEventListener: () => undefined }));
  vi.stubGlobal('Option', function (textContent: string, value: string) {
    return Object.assign(new FakeElement('option'), { textContent, value });
  });
});
afterEach(() => vi.unstubAllGlobals());

/** Sesión, simulador y consola reales sobre un WebGL falso, con un cuadro adquirido. */
function mount(held?: boolean) {
  const rec = recordingGl({ width: 320, height: 240 });
  const session = new SimulationSession(rec.canvas, 'normal-adult', fixtureInstalled(), held);
  const store = new Store({
    mode: 'B',
    tab: 'adquirir',
    frozen: false,
    debug: false,
    audio: false,
    caseId: 'normal-adult',
    torso: true,
    settings: false,
    tool: 'none',
  });
  const host = new FakeElement('div');
  const panel = new ControlPanel(
    host as unknown as HTMLElement,
    () => session.sim,
    store,
    () => undefined,
    () => undefined,
  );
  session.onSimulatorChanged(() => panel.onSimulatorChanged());
  session.sim.advance(0.05);
  session.sim.render();
  const byClass = (c: string) => findAll(host, (e) => e.classList.contains(c))[0];
  return {
    session,
    store,
    panel,
    pattern: () => session.sim.patient.respiratoryPattern,
    control: (label: string) => findAll(host, (e) => e.tagName === 'BUTTON' && e.textContent === label)[0],
    text: () => host.textContent,
    result: () => byClass('result').innerHTML,
    history: () => byClass('measurement-history'),
  };
}

describe('respiración del paciente en la sesión (decisión 535)', () => {
  it('arranca respirando; otro caso o «Reiniciar paciente» lo encuentran respirando aunque se pidiera apnea', () => {
    const { session, panel, pattern } = mount();
    expect(session.sim.breathing).toBe(true);
    for (const change of [() => session.reloadCase(), () => session.loadCase('severe-congestion')]) {
      panel.setRespiration('apnea-expiratory');
      expect(session.sim.breathing).toBe(false);
      expect(change()).toBeNull();
      expect(pattern()).toBe('quiet');
    }
  });

  it('la e2e física lo sostiene en apnea espiratoria, también tras cambiar de caso', () => {
    const { session, pattern } = mount(true);
    expect(pattern()).toBe('apnea-expiratory');
    expect(session.loadCase('severe-congestion')).toBeNull();
    expect(pattern()).toBe('apnea-expiratory');
  });

  it('las cuatro maniobras de Ajustes publican su estado en el mismo evento, sin otro cuadro GPU', () => {
    const { session, control, text, pattern } = mount();
    const { respiratoryRateMin } = session.sim.patient;
    const labels = {
      quiet: 'Tranquila',
      'apnea-expiratory': 'Apnea espiratoria',
      deep: 'Profunda',
      'apnea-inspiratory': 'Apnea inspiratoria',
    };
    for (const [value, label] of Object.entries(labels)) {
      control(label).click();
      expect(pattern()).toBe(value);
      expect(session.sim.breathing).toBe(!value.startsWith('apnea'));
      for (const other of Object.values(labels)) expect(control(other).getAttribute('aria-pressed')).toBe(String(other === label));
      expect(text()).toContain(session.sim.breathing ? `resp ${respiratoryRateMin}/min` : 'en apnea');
    }
  });

  it('pedir apnea reanuda, empieza otra adquisición y desarma, pero conserva la cava medida respirando', () => {
    const { session, store, panel, result, history } = mount();
    panel.setIvcCaliper(23);
    expect(result()).toContain('23.0 mm');
    const { acquisitionEpoch, pwChain, physiology } = session.sim;
    const { revision } = pwChain;
    const { t } = physiology.clock;
    store.set({ frozen: true, tool: 'caliper' });
    panel.setRespiration('apnea-expiratory');
    expect(store.get()).toMatchObject({ frozen: false, tool: 'none' });
    expect(session.sim.acquisitionEpoch).toBe(acquisitionEpoch + 1);
    expect(pwChain.revision).toBeGreaterThan(revision);
    expect(physiology.clock.t).toBe(t);
    expect(result()).toContain('23.0 mm');
    expect(history().children).toHaveLength(0);
    // la misma maniobra no abre otra adquisición ni descongela
    store.set({ frozen: true });
    panel.setRespiration('apnea-expiratory');
    expect(session.sim.acquisitionEpoch).toBe(acquisitionEpoch + 1);
    expect(store.get().frozen).toBe(true);
  });

  it('una intervención sí cambia al paciente: archiva lo medido', () => {
    const { panel, result, history } = mount();
    panel.setIvcCaliper(23);
    expect(panel.onIntervention()).toBe(true);
    expect(result()).not.toContain('23.0 mm');
    expect(history().children).toHaveLength(1);
  });

  it('los calibres del modo M no quedan sobre la franja que empieza de nuevo', () => {
    const { store, panel } = mount();
    store.set({ mode: 'M', tool: 'mmode' });
    panel.addMPoint({ t: 0, r: 50, pixelMm: 0.2 }, [0, 1]);
    panel.addMPoint({ t: 0, r: 74, pixelMm: 0.2 }, [0, 1]);
    expect(panel.mMarks).toHaveLength(2);
    panel.setRespiration('apnea-expiratory');
    expect(panel.mMarks).toHaveLength(0);
  });
});
