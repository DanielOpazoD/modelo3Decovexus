import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Simulator } from '../app/simulator';
import { Store } from '../app/store';
import type { MeasureTab, PreparedPw } from '../ui/panel/measureTab';
import { SpectralConsole } from '../ui/panel/spectralConsole';
import { FakeElement, fakeDocument } from './support/fakeDom';

/**
 * Consola PW bajo la imagen: cuándo se puede medir, qué dice la línea y dónde queda el foco, con un DOM falso. La señal es
 * una ventana desde el último cambio de la puerta con un latido por segundo; la medida, una toma portal ya aceptada.
 */
beforeEach(() => vi.stubGlobal('document', fakeDocument()));
afterEach(() => vi.unstubAllGlobals());

type Fake = FakeElement & { ariaDisabled: string | null; onclick: (e: { detail: number }) => void };

function mount() {
  const ids = new Map<string, Fake>();
  const el = (id: string) => {
    if (!ids.has(id)) ids.set(id, Object.assign(new FakeElement('button'), { ariaDisabled: null, onclick: () => undefined }));
    return ids.get(id)!;
  };
  document.body.querySelector = (selector: string) => el(selector.slice(1));
  const patient = (t: number) => ({
    acquisitionEpoch: 0,
    frozen: false,
    apnea: false,
    sample: { resp: { cycling: true, volumeRate: 0 } },
    pose: {},
    bmode: { focusMm: 90 },
    mmode: { enabled: false },
    pw: { enabled: true, theta: 0, depthMm: 90, gateMm: 4 },
    pwChain: { revision: 0, captureSpan: (after: number, now: number) => (now > Math.max(after, 0) ? [Math.max(after, 0), now] : null) },
    physiology: {
      clock: { t },
      rhythm: { beatsBetween: (a: number, b: number) => Array.from({ length: Math.floor(b - a) }, (_, i) => ({ tR: a + i, rr: 1 })) },
    },
  });
  let sim = patient(0);
  const store = new Store({
    mode: 'pw',
    tab: 'doppler',
    frozen: false,
    debug: false,
    audio: false,
    caseId: 'normal-adult',
    torso: true,
    settings: false,
    tool: 'none',
  });
  let issue: string | null = null;
  const savePw = vi.fn(() => true);
  const preparePw = vi.fn(
    (): PreparedPw =>
      ({
        sim,
        stamp: { epoch: sim.acquisitionEpoch, revision: sim.pwChain.revision },
        observation: { kind: 'portal', pulsatilityFraction: 17.1, quality: { issue, validBeats: 4, beats: 4 } },
        beats: [],
        overlay: {},
      }) as unknown as PreparedPw,
  );
  const measurements = {
    observePw: () => 'Preparando medición…',
    preparePw,
    savePw,
    pwQuality: () => `motivo ${issue}`,
    awaitingReview: false,
  };
  const measure = Object.assign(new FakeElement('button'), { ariaDisabled: null }) as unknown as HTMLButtonElement;
  const view = new SpectralConsole(
    measure,
    () => sim as unknown as Simulator,
    store,
    measurements as unknown as MeasureTab,
    () => undefined,
    () => sim.physiology.clock.t,
    () => undefined,
    () => Promise.reject(new Error('sin calibradores en esta prueba')),
  );
  store.subscribe((st) => {
    sim.frozen = st.frozen;
    view.sync();
  });
  view.selectStep('portal');
  return {
    el,
    store,
    view,
    measure,
    preparePw,
    savePw,
    /** El motivo por el que las tomas siguientes no valen; null, valen. */
    reject: (reason: string | null) => (issue = reason),
    advance: (dt: number) => {
      sim.physiology.clock.t += dt;
      view.sync();
    },
    breathe: (apnea: boolean, cycling: boolean, volumeRate: number) =>
      Object.assign(sim, { apnea, sample: { resp: { cycling, volumeRate } } }),
    moveGate: () => {
      sim.pw.depthMm++;
      view.sync();
    },
    load: () => {
      sim = { ...patient(0), frozen: store.get().frozen };
      view.sync();
    },
    status: () => el('pw-review-status').textContent,
    focused: () => document.activeElement as unknown,
    available: () => !measure.disabled && measure.ariaDisabled !== 'true',
  };
}

describe('Consola PW: la toma en apnea', () => {
  it.each([
    ['espiratoria', true, 'Pulsa sobre la vena'],
    ['inspiratoria', false, 'Pide apnea y pulsa sobre la vena'],
  ])('no cuenta los latidos de camino a la apnea %s; respirando sí los cuenta', (_, apnea, hint) => {
    const m = mount();
    m.breathe(false, true, 0.6);
    m.advance(3);
    expect(m.el('pw-progress').textContent).toBe('3 de 4 latidos adquiridos');
    m.breathe(apnea, false, -0.6);
    m.advance(1);
    expect(m.el('pw-progress').textContent).toBe('0 de 4 latidos adquiridos');
    expect(m.available()).toBe(false);
    expect(m.el('pw-placement').textContent).toBe(hint);
    m.breathe(apnea, false, 0);
    m.advance(2);
    expect(m.el('pw-progress').textContent).toBe('2 de 4 latidos adquiridos');
    expect(m.available()).toBe(true);
  });
});

describe('Consola PW: una toma que no vale', () => {
  it('no congela ni se guarda: dice por qué, deja medir otra vez y vuelve a la guía al mover la puerta', () => {
    const m = mount();
    m.advance(3);
    m.reject('no-signal');
    m.view.measure();
    expect(m.store.get().frozen).toBe(false);
    expect(m.savePw).not.toHaveBeenCalled();
    expect(m.el('pw-placement').textContent).toBe('motivo no-signal');
    expect(m.available()).toBe(true);
    m.advance(1); // el latido siguiente no borra el motivo
    expect(m.el('pw-placement').textContent).toBe('motivo no-signal');
    m.moveGate();
    expect(m.el('pw-placement').textContent).toBe('Pide apnea y pulsa sobre la vena');
    // congelada a mano, el motivo queda en la línea de la toma y se puede repetir
    m.advance(3);
    m.store.set({ frozen: true });
    m.view.measure();
    expect(m.status()).toBe('motivo no-signal');
    expect(m.el('pw-repeat').hidden).toBe(false);
    m.reject(null);
    m.el('pw-repeat').onclick({ detail: 1 });
    m.advance(3);
    m.view.measure();
    expect(m.savePw).toHaveBeenCalledTimes(1);
    expect(m.store.get().frozen).toBe(true);
  });
});

describe('Consola PW: cambio de caso con la imagen congelada', () => {
  it('el paciente nuevo se mide desde su primer latido, no cuando su reloj alcanza el instante de la puerta del anterior', () => {
    const m = mount();
    m.advance(17);
    m.moveGate();
    m.advance(5);
    m.store.set({ frozen: true });
    m.load();
    m.store.set({ frozen: false });
    expect(m.available()).toBe(false);
    m.advance(2);
    expect(m.el('pw-progress').textContent).toBe('2 de 4 latidos adquiridos');
    expect(m.available()).toBe(true);
  });

  it('la línea no conserva la medida guardada del paciente anterior', () => {
    const m = mount();
    m.advance(5);
    m.view.measure();
    expect(m.status()).toMatch(/^Pulsatilidad 17,1 %/);
    m.load();
    expect(m.store.get().frozen).toBe(true);
    expect(m.status()).toBe('');
  });
});

describe('Consola PW con el teclado', () => {
  it('«Medir» conserva el foco mientras no hay latidos, no mide hasta que los hay y después mide', () => {
    const m = mount();
    m.measure.focus();
    m.moveGate();
    expect(m.available()).toBe(false);
    expect(m.measure.disabled).toBe(false); // `disabled` mandaría el foco al body y el segundo Espacio congelaría
    m.view.measure();
    expect(m.preparePw).not.toHaveBeenCalled();
    expect(m.store.get().frozen).toBe(false);
    m.advance(3);
    expect(m.available()).toBe(true);
    m.view.measure();
    expect(m.preparePw).toHaveBeenCalledTimes(1);
    // La toma válida se guarda sola; el foco sigue en «Medir», que ya no mide hasta repetir.
    expect(m.savePw).toHaveBeenCalledTimes(1);
    expect(m.el('pw-save').hidden).toBe(true);
    expect(m.focused()).toBe(m.measure);
    expect(m.available()).toBe(false);
  });

  it('«Repetir toma» deja el foco en «Medir», a la vista: el selector del vaso está en los ajustes', () => {
    const m = mount();
    m.advance(5);
    m.view.measure();
    m.view.sync();
    // Con el ratón no: Espacio dejaría de congelar.
    const before = m.focused();
    m.el('pw-repeat').onclick({ detail: 1 });
    expect(m.store.get().frozen).toBe(false);
    expect(m.focused()).toBe(before);
    m.el('pw-repeat').onclick({ detail: 0 });
    expect(m.focused()).toBe(m.measure);
    expect(m.measure.disabled).toBe(false);
    expect(m.available()).toBe(false);
    m.advance(2);
    expect(m.available()).toBe(true);
  });
});
