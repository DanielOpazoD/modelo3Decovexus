import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcquisitionEquipment } from '../app/acquisitionEquipment';
import { windowPwPrfHz } from '../app/dopplerScale';
import type { EquipmentCommand } from '../app/equipment';
import { DEFAULT_PW, defaultEquipment, type Simulator } from '../app/simulator';
import { C_RECONSTRUCTION_MM_S, nyquistVelocityCms, prfFromNyquistCms } from '../core/units';
import type { SpectralColumn } from '../doppler/spectral';
import { Store } from '../app/store';
import type { MeasureTab, PreparedPw } from '../ui/panel/measureTab';
import { SpectralConsole } from '../ui/panel/spectralConsole';
import { CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import { FakeElement, fakeDocument } from './support/fakeDom';

/**
 * Consola PW bajo la imagen: cuándo se puede medir, qué dice la línea y dónde queda el foco, con un DOM falso. La señal es
 * una ventana desde el último cambio de la puerta con un latido por segundo; la medida, una toma portal ya aceptada. El paciente
 * sostiene la apnea espiratoria salvo que la prueba lo ponga a respirar.
 */
beforeEach(() => vi.stubGlobal('document', fakeDocument()));
afterEach(() => vi.unstubAllGlobals());

type Fake = FakeElement & { ariaDisabled: string | null; onclick: (e: { detail: number }) => void };

const F0 = CONVEX_C35_PROFILE.geometry.f0Doppler;
const PW = { ...DEFAULT_PW, enabled: true, prfHz: windowPwPrfHz(F0) };

function mount(pulsatilityByBeat?: number[]) {
  const ids = new Map<string, Fake>();
  const el = (id: string) => {
    if (!ids.has(id)) ids.set(id, Object.assign(new FakeElement('button'), { ariaDisabled: null, onclick: () => undefined }));
    return ids.get(id)!;
  };
  document.body.querySelector = (selector: string) => el(selector.slice(1));
  const patient = (t: number) => ({
    acquisitionEpoch: 0,
    frozen: false,
    apnea: true,
    breathing: false,
    sample: { resp: { cycling: false, volumeRate: 0 } },
    pose: {},
    bmode: { focusMm: 90 },
    mmode: { enabled: false },
    pw: { ...PW },
    equipment: { ...defaultEquipment(), pw: { ...PW } },
    profile: CONVEX_C35_PROFILE,
    transducer: CONVEX_C35_PROFILE.geometry,
    spectral: { columns: [] as SpectralColumn[] },
    pwNyquistCms(): number {
      return nyquistVelocityCms(this.pw.prfHz, F0);
    },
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
  let loaded = false;
  const savePw = vi.fn(() => true);
  /** Como la real: los cuatro últimos latidos, y menos de tres válidos no bastan. */
  const qualityOf = (after: number, end: number) => {
    const beats = Math.min(4, Math.floor(end - Math.max(after, 0)));
    // Incluso con sangre en todos los latidos, el plegado o el filtro pueden invalidar la toma.
    const validBeats = issue && issue !== 'aliasing' && issue !== 'wall-filter' ? 0 : beats;
    return { issue: issue ?? (beats < 3 ? 'few-beats' : null), validBeats, beats };
  };
  const preparePw = vi.fn(
    (_: string, after: number, end: number): PreparedPw =>
      ({
        sim,
        stamp: { epoch: sim.acquisitionEpoch, revision: sim.pwChain.revision },
        observation: {
          kind: 'portal',
          beats: qualityOf(after, end).beats,
          pulsatilityByBeat,
          pulsatilityFraction: 17.1,
          quality: qualityOf(after, end),
        },
        beats: [],
        overlay: {},
      }) as unknown as PreparedPw,
  );
  const measurements = {
    observePw: (_: string, after: number, end: number) =>
      loaded ? { observation: { quality: qualityOf(after, end) } } : 'Preparando medición…',
    preparePw,
    savePw,
    pwQuality: ({ issue }: { issue: string }, breathed = false) => `motivo ${issue}${breathed ? ' respirando' : ''}`,
    awaitingReview: false,
  };
  const holdBreath = vi.fn(() => {
    Object.assign(sim, { apnea: true, breathing: false, acquisitionEpoch: sim.acquisitionEpoch + 1 });
    sim.sample.resp = { cycling: false, volumeRate: -0.6 };
  });
  /** Ajustes que pide la consola: se aplican como en el equipo y dejan constancia. */
  const patches: Extract<EquipmentCommand, { type: 'pw' }>['patch'][] = [];
  const apply = () => {
    const { geometry, colorLineSpacingRad } = CONVEX_C35_PROFILE;
    sim.pw = new AcquisitionEquipment().get(sim.equipment, geometry.lines, colorLineSpacingRad, C_RECONSTRUCTION_MM_S).pw;
    sim.pwChain.revision++;
  };
  const dispatch = (command: EquipmentCommand) => {
    if (command.type !== 'pw') return;
    patches.push(command.patch);
    sim.equipment = { ...sim.equipment, pw: { ...sim.equipment.pw, ...command.patch } };
    apply();
    view.sync(); // El equipo notifica a la consola antes de volver al cuadro que pidió la escala.
  };
  const measure = Object.assign(new FakeElement('button'), { ariaDisabled: null }) as unknown as HTMLButtonElement;
  const view = new SpectralConsole(
    measure,
    () => sim as unknown as Simulator,
    store,
    measurements as unknown as MeasureTab,
    dispatch,
    () => sim.physiology.clock.t,
    () => undefined,
    holdBreath,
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
    holdBreath,
    /** Llega el análisis de la toma, que se descarga al abrir el PW. */
    load: () => (loaded = true),
    /** El motivo por el que las tomas siguientes no valen; null, valen. */
    reject: (reason: string | null) => (issue = reason),
    advance: (dt: number) => {
      sim.physiology.clock.t += dt;
      view.sync();
    },
    breathe: (apnea: boolean, breathing: boolean, volumeRate: number) =>
      Object.assign(sim, { apnea, breathing, sample: { resp: { cycling: breathing, volumeRate } } }),
    /** Otro cuarto de segundo del bucle, con el paciente ya quieto. */
    tick: (dt: number, visible = true) => {
      sim.sample.resp.volumeRate = 0;
      sim.physiology.clock.t += dt;
      view.tick(visible);
    },
    /** Otra serie del mismo paciente: un bolo, por ejemplo. */
    intervene: () => sim.acquisitionEpoch++,
    patches,
    scale: () => Math.round(sim.pwNyquistCms()),
    /** Una vena de velocidad constante (cm/s) desde ahora; se registra a la PRF de cada momento. */
    flow: (dt: number, cms: number, sync = true) => {
      const fft = 128;
      const fraction = cms / (2 * sim.pwNyquistCms());
      for (let t = 0; t < dt; t += 0.02) {
        const powerDb = new Float32Array(fft).fill(-54);
        for (let k = 0; k < fft; k++) {
          const f = k / fft - 0.5;
          if (f > 0.03 && f <= fraction) powerDb[k] = -29;
        }
        sim.spectral.columns.push({ t: sim.physiology.clock.t + t, prfHz: sim.pw.prfHz, powerDb });
      }
      sim.physiology.clock.t += dt;
      if (!sync) return;
      view.sync();
      const first = { progress: el('pw-progress').textContent, disabled: measure.ariaDisabled };
      view.tick(true);
      return first;
    },
    setPw: (enabled: boolean) => (sim.pw.enabled = enabled),
    manualScale: () => (sim.pw.scaleAuto = false),
    askScale: (cms: number) => {
      sim.equipment = { ...sim.equipment, pw: { ...sim.equipment.pw, prfHz: prfFromNyquistCms(cms, F0), scaleAuto: false } };
      apply();
      view.sync();
    },
    gate: (depthMm: number, gateMm: number) => {
      sim.equipment = { ...sim.equipment, pw: { ...sim.equipment.pw, depthMm, gateMm } };
      apply();
      view.sync();
    },
    imageDepth: (depthMm: number) => {
      sim.equipment = { ...sim.equipment, bmode: { ...sim.equipment.bmode, depthMm } };
      apply();
      view.sync();
    },
    moveGate: () => {
      sim.pw.depthMm++;
      view.sync();
    },
    nextPatient: () => {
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
    ['inspiratoria', false, 'Pide apnea espiratoria y pulsa sobre la vena'],
  ])('no cuenta los latidos de camino a la apnea %s; respirando sí los cuenta', (_, apnea, hint) => {
    const m = mount();
    m.breathe(false, true, 0.6);
    m.advance(3);
    expect(m.el('pw-progress').textContent).toBe('3 de 4 latidos adquiridos');
    expect(m.el('pw-placement').textContent).toBe('Pulsa sobre la vena');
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

describe('Consola PW: guía en vivo', () => {
  it('en apnea inspiratoria guía a la espiratoria aunque ya haya cuatro latidos con señal', () => {
    const m = mount();
    m.load();
    m.breathe(false, false, 0);
    m.advance(4);
    expect(m.el('pw-placement').textContent).toBe('Pide apnea espiratoria');
    expect(m.el('pw-progress').textContent).toBe('4 de 4 latidos adquiridos');
    expect(m.savePw).not.toHaveBeenCalled();
  });

  it('muestra la dispersión de la PF observada sin adelantar la interpretación del cruce', () => {
    const m = mount([12, 16, 18.2, 35]);
    m.load();
    m.advance(4);
    m.view.measure();
    expect(m.status()).toBe('PF mediana 17,1 % · rango 12,0–35,0 % · 4 de 4 latidos utilizables');
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it('distingue la espera de una muestra que ya se puede medir a mano y solo muestra un recuento', () => {
    const m = mount();
    m.load();
    m.advance(2);
    expect(m.el('pw-placement').textContent).toBe('Espera sin mover la puerta');
    expect(m.el('pw-progress').hidden).toBe(false);
    expect(m.el('pw-progress').textContent).toBe('2 de 4 latidos adquiridos');
    m.advance(1);
    expect(m.el('pw-placement').textContent).toBe('Pulsa «Medir» · 3 de 3 latidos utilizables');
    expect(m.el('pw-progress').hidden).toBe(true);
    m.view.measure();
    expect(m.savePw).toHaveBeenCalledTimes(1);
    expect(m.status()).toBe('PF mediana 17,1 % · 3 de 3 latidos utilizables');
  });

  it.each([
    ['no-signal', 'Sin señal · Recoloca la puerta'],
    ['intermittent', 'Señal inestable · Recoloca la puerta'],
    ['inconsistent', 'Señal inestable · Recoloca la puerta'],
    ['wall-filter', 'Baja el filtro de pared'],
  ])('un rechazo por %s no presenta los latidos adquiridos como utilizables', (issue, hint) => {
    const m = mount();
    m.load();
    m.reject(issue);
    m.advance(4);
    expect(m.el('pw-placement').textContent).toBe(hint);
    expect(m.el('pw-progress').hidden).toBe(false);
    expect(m.el('pw-progress').textContent).toBe('4 de 4 latidos adquiridos');
    m.view.measure();
    expect(m.savePw).not.toHaveBeenCalled();
    expect(m.store.get().frozen).toBe(false);
  });
});

describe('Consola PW: la escala acompaña a la vena (decisión 551)', () => {
  it.each(['válida', 'plegada', 'otra serie'])('entre la guía y Medir llega un pico nuevo con señal %s', (signal) => {
    const m = mount();
    m.load();
    m.view.selectStep('renal');
    m.imageDepth(110);
    m.flow(4.1, 20);
    expect(m.el('pw-placement').textContent).toBe('Pulsa «Medir» · 4 de 4 latidos utilizables');
    // La adquisición avanza entre dos actualizaciones de la guía. El pico pediría otra PRF en vivo.
    m.flow(1, 39, false);
    if (signal === 'plegada') m.reject('aliasing');
    if (signal === 'otra serie') m.intervene();
    m.view.measure();
    expect(m.patches).toHaveLength(0);
    expect(m.store.get().frozen).toBe(signal === 'válida');
    expect(m.savePw).toHaveBeenCalledTimes(signal === 'válida' ? 1 : 0);
    if (signal === 'otra serie') {
      expect(m.preparePw).not.toHaveBeenCalled();
      expect(m.available()).toBe(false);
    } else {
      expect(m.preparePw).toHaveBeenCalledWith('renal', expect.any(Number), 5.1);
      if (signal === 'plegada') expect(m.el('pw-placement').textContent).toBe('motivo aliasing');
    }
  });

  it('al reajustar la escala descarta los cuatro latidos y bloquea Medir en ese mismo cuadro', () => {
    const m = mount();
    m.load();
    m.imageDepth(110);
    expect(m.scale()).toBe(40);
    const first = m.flow(4.1, 39);
    expect(m.scale()).toBeGreaterThan(50);
    expect(first).toEqual({ progress: '0 de 4 latidos adquiridos', disabled: 'true' });
    m.view.measure();
    expect(m.preparePw).not.toHaveBeenCalled();
    expect(m.savePw).not.toHaveBeenCalled();
    expect(m.store.get().frozen).toBe(false);
    m.flow(4.1, 39);
    expect(m.available()).toBe(true);
    expect(m.el('pw-placement').textContent).toBe('Pulsa «Medir» · 4 de 4 latidos utilizables');
  });

  it('la porta que llega al borde amplía la escala en el primer latido; una vena lenta la devuelve a la de su ventana', () => {
    const m = mount();
    m.load();
    m.imageDepth(110);
    expect(m.scale()).toBe(40);
    m.flow(1.1, 39);
    const wide = m.scale();
    expect(wide).toBeGreaterThan(50);
    expect(m.patches[0]).toMatchObject({ scaleAuto: true });
    expect(m.el('pw-progress').textContent).toBe('0 de 4 latidos adquiridos');
    m.flow(4.1, 39);
    expect(m.scale()).toBe(wide);
    expect(m.el('pw-placement').textContent).toBe('Pulsa «Medir» · 4 de 4 latidos utilizables');
    m.moveGate();
    m.flow(2.1, 12);
    expect(m.scale()).toBe(wide);
    m.flow(1.1, 12);
    expect(m.scale()).toBe(40);
    m.flow(4.1, 12);
    expect(m.patches).toHaveLength(2);
  });

  it('en el tope que permite la profundidad pide reducirla; si la escala aún puede subir, revisar la escala', () => {
    const m = mount();
    m.load();
    m.reject('aliasing');
    m.imageDepth(200);
    for (let i = 0; i < 4; i++) m.flow(1.1, 60);
    const top = m.scale();
    expect(top).toBeLessThan(45);
    const asked = m.patches.length;
    m.flow(4.1, 60);
    expect(m.patches).toHaveLength(asked);
    expect(m.el('pw-placement').textContent).toBe('Plegado · Prueba 11 cm de profundidad');
    expect(m.el('pw-progress').hidden).toBe(false);
    expect(m.el('pw-progress').textContent).toBe('4 de 4 latidos adquiridos');
    m.view.measure();
    expect(m.store.get().frozen).toBe(false);
    expect(m.savePw).not.toHaveBeenCalled();
    m.imageDepth(110);
    m.flow(1.1, 60);
    expect(m.scale()).toBeGreaterThan(top);

    const manual = mount();
    manual.load();
    manual.reject('aliasing');
    manual.manualScale();
    manual.flow(4.1, 60);
    expect(manual.patches).toHaveLength(0);
    expect(manual.scale()).toBe(40);
    expect(manual.el('pw-placement').textContent).toBe('Plegado · Sube la escala PW');
    manual.imageDepth(200);
    manual.askScale(80);
    manual.flow(4.1, 60);
    expect(manual.scale()).toBe(top);
    expect(manual.el('pw-placement').textContent).toBe('Plegado · Prueba 11 cm de profundidad');

    // La calidad de la porta declara plegado antes de que el trazado llegue al borde: la autoescala no actúa y la profundidad no ayuda.
    const inside = mount();
    inside.load();
    inside.reject('aliasing');
    inside.imageDepth(110);
    inside.flow(4.1, 20);
    expect(inside.patches).toHaveLength(0);
    expect(inside.el('pw-placement').textContent).toBe('Plegado · Sube la escala PW');
  });

  it.each([
    // Puertas en mm. La anchura importa cuando el extremo distal cruza el paso de cm.
    [200, 77, 4, 10],
    [220, 95, 4, 12],
    [200, 82, 4, 10],
    [200, 82, 10, 11],
    [200, 15, 4, 6],
  ])('con campo %i y puerta a %i de %i propone %i cm sin tocar la escala manual', (field, depth, width, cm) => {
    const m = mount();
    m.load();
    m.reject('aliasing');
    m.imageDepth(field);
    m.gate(depth, width);
    m.askScale(120);
    const top = m.scale();
    m.flow(4.1, 60);
    expect(m.el('pw-placement').textContent).toBe(`Plegado · Prueba ${cm} cm de profundidad`);
    expect(m.patches).toHaveLength(0);
    expect(m.scale()).toBe(top);
    expect(cm * 10).toBeGreaterThanOrEqual(depth + width / 2 + 15);
    m.imageDepth(cm * 10);
    expect(m.scale()).toBeGreaterThan(top);
  });

  it.each([
    [110, 90],
    [200, 195],
    [75, 10],
  ])('sin margen de campo o de escala a %i mm y puerta a %i no pide recortar', (field, depth) => {
    const m = mount();
    m.load();
    m.reject('aliasing');
    m.imageDepth(field);
    m.gate(depth, 4);
    m.askScale(120);
    m.flow(4.1, 60);
    expect(m.el('pw-placement').textContent).toBe('Plegado · Prueba otro plano');
    expect(m.patches).toHaveLength(0);
  });

  it('las muestras del sitio anterior, aún en las primeras columnas tras mover la puerta, no cambian la escala', () => {
    const m = mount();
    m.load();
    m.imageDepth(110);
    m.moveGate();
    m.flow(0.06, 60);
    m.flow(1.1, 20);
    expect(m.patches).toHaveLength(0);
  });
});

describe('Consola PW: «Medir» con el paciente respirando', () => {
  function breathing() {
    const m = mount();
    m.load();
    m.breathe(false, true, 0.6);
    m.view.sync();
    return m;
  }

  it('pide la apnea, espera a que el paciente se quede quieto y toma la medida al cuarto latido', () => {
    const m = breathing();
    m.moveGate();
    expect(m.available()).toBe(true); // aún sin latidos: lo que hace es pedir la apnea
    m.view.measure();
    expect(m.holdBreath).toHaveBeenCalledTimes(1);
    expect(m.preparePw).not.toHaveBeenCalled();
    expect(m.el('pw-placement').textContent).toBe('Midiendo en apnea');
    expect(m.available()).toBe(false);
    m.view.measure(); // un doble clic no pierde la toma pedida ni mide sin latidos
    m.advance(1.5); // suelta el aire
    expect(m.el('pw-progress').textContent).toBe('0 de 4 latidos adquiridos');
    m.tick(3);
    expect(m.el('pw-placement').textContent).toBe('Midiendo en apnea');
    expect(m.el('pw-progress').hidden).toBe(false);
    expect(m.el('pw-progress').textContent).toBe('3 de 4 latidos adquiridos');
    expect(m.preparePw).not.toHaveBeenCalled();
    m.tick(1);
    expect(m.savePw).toHaveBeenCalledTimes(1);
    expect(m.store.get().frozen).toBe(true);
    expect(m.status()).toMatch(/^PF mediana 17,1 %/);
    m.tick(5);
    expect(m.savePw).toHaveBeenCalledTimes(1);
    expect(m.holdBreath).toHaveBeenCalledTimes(1);
  });

  it('si se recoloca la puerta mientras espera, cuenta otra vez y mide donde quedó', () => {
    const m = breathing();
    m.view.measure();
    m.tick(3);
    m.moveGate();
    m.tick(3);
    expect(m.preparePw).not.toHaveBeenCalled();
    m.tick(1);
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it('si la puerta no vale, sigue pendiente y guía: basta recolocarla', () => {
    const m = breathing();
    m.reject('no-signal');
    m.view.measure();
    for (let i = 0; i < 6; i++) m.tick(1);
    expect(m.preparePw).not.toHaveBeenCalled();
    expect(m.el('pw-placement').textContent).toBe('Sin señal · Recoloca la puerta');
    m.reject(null);
    m.moveGate();
    expect(m.el('pw-placement').textContent).toBe('Midiendo en apnea');
    m.tick(3);
    expect(m.preparePw).not.toHaveBeenCalled();
    m.tick(1);
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it('sobre otro vaso dice cuál es el motivo a quien ya pidió medir; antes, solo que revise la puerta', () => {
    const m = mount();
    m.load();
    m.reject('wrong-vessel');
    m.tick(2);
    expect(m.el('pw-placement').textContent).toBe('Revisa la puerta y la señal');
    m.breathe(false, true, 0.6);
    m.view.measure();
    for (let i = 0; i < 5; i++) m.tick(1);
    expect(m.el('pw-placement').textContent).toBe('motivo wrong-vessel');
    expect(m.preparePw).not.toHaveBeenCalled();
    m.reject(null);
    m.moveGate();
    m.tick(4);
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it('pulsado otra vez antes de tiempo, dice por qué aún no vale y la toma sigue pendiente', () => {
    const m = breathing();
    m.view.measure();
    m.tick(1);
    m.view.measure();
    expect(m.el('pw-placement').textContent).toBe('motivo few-beats');
    // El motivo no retrasa la toma: la guía vuelve con el latido siguiente y se guarda en el cuarto.
    m.tick(1);
    m.tick(1);
    expect(m.el('pw-placement').textContent).toBe('Midiendo en apnea');
    expect(m.el('pw-progress').hidden).toBe(false);
    expect(m.el('pw-progress').textContent).toBe('3 de 4 latidos adquiridos');
    expect(m.savePw).not.toHaveBeenCalled();
    m.tick(1);
    expect(m.savePw).toHaveBeenCalledTimes(1);
    expect(m.holdBreath).toHaveBeenCalledTimes(1);
  });

  it('espera también a que termine de descargarse el análisis', () => {
    const m = mount();
    m.breathe(false, true, 0.6);
    m.view.measure();
    for (let i = 0; i < 5; i++) m.tick(1);
    expect(m.preparePw).not.toHaveBeenCalled();
    // Lo que falta no son latidos: dice que se está preparando, o que no se pudo y hay que recargar.
    expect(m.el('pw-placement').textContent).toBe('Preparando medición…');
    m.load();
    m.tick(1);
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it('pulsado otra vez con latidos bastantes, mide ya, y una sola vez', () => {
    const m = breathing();
    m.view.measure();
    m.tick(3);
    m.view.measure();
    expect(m.savePw).toHaveBeenCalledTimes(1);
    m.store.set({ frozen: false });
    m.tick(6);
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it.each<[string, (m: ReturnType<typeof mount>) => void, (m: ReturnType<typeof mount>) => void]>([
    ['congelar', (m) => m.store.set({ frozen: true }), (m) => m.store.set({ frozen: false })],
    ['soltar la apnea', (m) => m.breathe(false, true, 0.6), (m) => m.breathe(true, false, 0)],
    ['salir del PW', (m) => m.setPw(false), (m) => m.setPw(true)],
    ['empezar otra serie', (m) => m.intervene(), () => undefined],
  ])('%s la cancela, aunque después se deshaga', (_, leave, back) => {
    const m = breathing();
    m.view.measure();
    m.tick(2);
    leave(m);
    m.view.sync();
    back(m);
    m.view.sync();
    m.tick(8);
    expect(m.preparePw).not.toHaveBeenCalled();
    expect(m.store.get().frozen).toBe(false);
  });

  it.each([
    ['congelada, mide lo adquirido', true, true],
    ['en la apnea inspiratoria que se eligió, mide en ella', false, false],
  ])('%s', (_, respira, frozen) => {
    const m = mount();
    m.breathe(false, respira, 0);
    m.advance(3);
    m.store.set({ frozen });
    m.view.measure();
    expect(m.holdBreath).not.toHaveBeenCalled();
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it('con la imagen tapada por un visor o sin GPU, la toma espera a que se vea', () => {
    const m = breathing();
    m.view.measure();
    m.tick(5, false);
    expect(m.preparePw).not.toHaveBeenCalled();
    m.tick(1);
    expect(m.savePw).toHaveBeenCalledTimes(1);
  });

  it('respirando y con la señal inestable, manda a «Medir»; congelada, el motivo sabe que respiraba', () => {
    const m = breathing();
    expect(m.el('pw-placement').textContent).toBe('Pulsa sobre la vena');
    m.reject('intermittent');
    m.advance(4);
    expect(m.el('pw-placement').textContent).toBe('El paciente respira: pulsa «Medir»');
    // Tampoco es culpa del filtro ni de la escala lo que hace el borde del vaso al entrar y salir de la puerta.
    for (const reason of ['wall-filter', 'aliasing']) {
      m.reject(reason);
      m.advance(1);
      expect(m.el('pw-placement').textContent).toBe('El paciente respira: pulsa «Medir»');
    }
    m.reject('few-beats');
    m.advance(1);
    expect(m.el('pw-placement').textContent).toBe('Espera sin mover la puerta');
    expect(m.el('pw-progress').hidden).toBe(false);
    m.reject('intermittent');
    m.store.set({ frozen: true });
    m.view.measure();
    expect(m.status()).toBe('motivo intermittent respirando');
    expect(m.el('pw-repeat').hidden).toBe(false);
  });

  it('congelada y sin latidos no se puede pulsar: no reanuda por su cuenta', () => {
    const m = breathing();
    m.moveGate();
    m.store.set({ frozen: true });
    expect(m.available()).toBe(false);
    m.view.measure();
    expect(m.holdBreath).not.toHaveBeenCalled();
  });
});

describe('Consola PW: una toma que no vale', () => {
  it('no congela ni se guarda: dice por qué, deja medir otra vez y vuelve a la guía al mover la puerta', () => {
    const m = mount();
    m.load();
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
    expect(m.el('pw-placement').textContent).toBe('Pulsa sobre la vena');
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
    m.nextPatient();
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
    expect(m.status()).toMatch(/^PF mediana 17,1 %/);
    m.nextPatient();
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
