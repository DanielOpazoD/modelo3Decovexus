import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationSession } from '../app/session';
import { Store } from '../app/store';
import type { CaseId } from '../cases';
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
function mount(held?: boolean, caseId: CaseId = 'normal-adult') {
  const rec = recordingGl({ width: 320, height: 240 });
  const session = new SimulationSession(rec.canvas, caseId, fixtureInstalled(), held);
  const store = new Store({
    mode: 'B',
    tab: 'adquirir',
    frozen: false,
    debug: false,
    audio: false,
    caseId,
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
  const acquire = () => {
    session.sim.advance(0.05);
    session.sim.render();
  };
  acquire();
  const byClass = (c: string) => findAll(host, (e) => e.classList.contains(c))[0];
  return {
    session,
    acquire,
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
  it('Adquirir abre solo la sonda y al cambiar de sección conserva la maniobra respiratoria', () => {
    const { control, pattern, store } = mount();
    const headings = ['Sonda', 'Respiración', 'Imagen', 'Datos técnicos', 'Modo M'];
    const open = () => headings.filter((label) => control(label).getAttribute('aria-expanded') === 'true');
    expect(open()).toEqual(['Sonda']);
    control('Respiración').click();
    expect(open()).toEqual(['Respiración']);
    control('Profunda').click();
    store.set({ mode: 'M' });
    for (const title of ['Imagen', 'Modo M', 'Datos técnicos', 'Sonda']) {
      control(title).click();
      expect(open()).toEqual([title]);
      expect(pattern()).toBe('deep');
    }
    control('Sonda').click();
    expect(open()).toEqual([]);
  });

  it('arranca respirando; otro caso o «Reiniciar paciente» lo encuentran respirando aunque se pidiera apnea', () => {
    const { session, panel, pattern } = mount();
    expect(session.sim.apnea).toBe(false);
    for (const change of [() => session.reloadCase(), () => session.loadCase('severe-congestion')]) {
      panel.setRespiration('apnea-expiratory');
      expect(session.sim.apnea).toBe(true);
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
    const { session, control, pattern } = mount();
    const labels = {
      quiet: 'Tranquila',
      'apnea-expiratory': 'Apnea espiratoria',
      deep: 'Profunda',
      'apnea-inspiratory': 'Apnea inspiratoria',
    };
    for (const [value, label] of Object.entries(labels)) {
      control(label).click();
      expect(pattern()).toBe(value);
      // el botón «Apnea» de la barra es la del final de la espiración, no la pausa inspiratoria
      expect(session.sim.apnea).toBe(value === 'apnea-expiratory');
      // y solo se la pide a quien respira: la inspiratoria elegida aquí se respeta (decisión 544)
      expect(session.sim.breathing).toBe(value === 'quiet' || value === 'deep');
      for (const other of Object.values(labels)) expect(control(other).getAttribute('aria-pressed')).toBe(String(other === label));
    }
  });

  it('pedir apnea reanuda, empieza otra adquisición y desarma, pero conserva la cava medida respirando', () => {
    const { session, store, panel, result, history } = mount();
    panel.setIvcCaliper(23);
    expect(result()).toContain('23,0 mm');
    const { acquisitionEpoch, pwChain, physiology } = session.sim;
    const { revision } = pwChain;
    const { t } = physiology.clock;
    store.set({ frozen: true, tool: 'caliper' });
    panel.setRespiration('apnea-expiratory');
    expect(store.get()).toMatchObject({ frozen: false, tool: 'none' });
    expect(session.sim.acquisitionEpoch).toBe(acquisitionEpoch + 1);
    expect(pwChain.revision).toBeGreaterThan(revision);
    expect(physiology.clock.t).toBe(t);
    expect(result()).toContain('23,0 mm');
    expect(history().children).toHaveLength(0);
    // la misma maniobra no abre otra adquisición ni descongela
    store.set({ frozen: true });
    panel.setRespiration('apnea-expiratory');
    expect(session.sim.acquisitionEpoch).toBe(acquisitionEpoch + 1);
    expect(store.get().frozen).toBe(true);
  });

  it('la cava medida en apnea inspiratoria no sigue como diámetro máximo al salir de ella', () => {
    const { panel, result, text, acquire } = mount();
    const notices: string[] = [];
    panel.onNotice = (notice) => notices.push(notice);
    panel.setRespiration('apnea-inspiratory');
    acquire();
    panel.setIvcCaliper(18.2);
    expect(result()).toContain('VCI: 18,2 mm');
    panel.setRespiration('apnea-expiratory');
    expect(result()).toContain('Empieza por la VCI');
    expect(result()).not.toContain('VCI:');
    expect(result()).toContain('repítela');
    expect(text()).not.toContain('18,2 mm');
    // repetida, ya no hay nada que retirar: el aviso no vuelve con la apnea del Doppler
    panel.setRespiration('quiet');
    acquire();
    panel.setIvcCaliper(23);
    panel.setRespiration('apnea-expiratory');
    expect(result()).toContain('VCI: 23,0 mm');
    expect(result()).not.toContain('repítela');
    // el resultado está en Ajustes, que suele estar cerrado: el aviso sale también sobre la imagen, y una sola vez
    expect(notices).toEqual([expect.stringContaining('repítela')]);
  });

  it('en modo M repite la cava de la apnea inspiratoria sin que el aviso reaparezca; una buena anterior se conserva', () => {
    const { store, panel, result, acquire } = mount();
    const strip = () => {
      store.set({ mode: 'M', tool: 'mmode' });
      for (const r of [50, 74.3, 50, 68.8]) panel.addMPoint({ t: 0, r, pixelMm: 0.2 }, [0, 1]);
    };
    panel.setRespiration('apnea-inspiratory');
    acquire();
    panel.setIvcCaliper(18.2);
    panel.setRespiration('quiet');
    expect(result()).toContain('repítela');
    acquire();
    strip();
    panel.setRespiration('apnea-expiratory');
    expect(result()).toContain('VCI: 24,3 mm');
    expect(result()).not.toContain('repítela');
    panel.setRespiration('apnea-inspiratory');
    acquire();
    panel.setIvcCaliper(18.2);
    panel.setRespiration('quiet');
    expect(result()).toContain('VCI: 24,3 mm');
    expect(result()).not.toContain('repítela');
  });

  it('con presión positiva la apnea inspiratoria es donde más mide la cava: se conserva', () => {
    const { panel, result, acquire } = mount(undefined, 'mechanical-ventilation');
    panel.setRespiration('apnea-inspiratory');
    acquire();
    panel.setIvcCaliper(26.1);
    panel.setRespiration('apnea-expiratory');
    expect(result()).toContain('VCI: 26,1 mm');
    expect(result()).not.toContain('repítela');
  });

  it('manda el mayor diámetro de la cava: un calibre 2D en inspiración no tapa el máximo del modo M', () => {
    const { store, panel, result } = mount();
    const strip = () => {
      store.set({ mode: 'M', tool: 'mmode' });
      for (const r of [50, 74.3, 50, 68.8]) panel.addMPoint({ t: 0, r, pixelMm: 0.2 }, [0, 1]);
    };
    panel.setIvcCaliper(19.3);
    expect(result()).toContain('VCI: 19,3 mm');
    strip();
    expect(result()).toContain('VCI: 24,3 mm');
    panel.setIvcCaliper(19.3);
    expect(result()).toContain('VCI: 24,3 mm');
    panel.setIvcCaliper(32, false, true);
    expect(result()).toContain('centro fuera de la VCI');
    expect(result()).toContain('VCI: 24,3 mm');
  });

  it('una intervención sí cambia al paciente: archiva lo medido', () => {
    const { panel, result, history } = mount();
    panel.setIvcCaliper(23);
    expect(panel.onIntervention()).toBe(true);
    expect(result()).not.toContain('23,0 mm');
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
