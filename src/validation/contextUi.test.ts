import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { qualityText } from '../doppler/qualityMessages';
import { SimulationSession } from '../app/session';
import { caseTeacherNotes } from '../app/teacherNotes';
import { defaultEquipment, type Simulator } from '../app/simulator';
import { defaultPose } from '../probe/probe';
import { Store } from '../app/store';
import { CASE_IDS } from '../cases';
import { CASE_TEACHING } from '../cases/teaching';
import { CASE_VIGNETTES } from '../cases/vignettes';
import type { Syncable } from '../ui/controls';
import type { PanelContext } from '../ui/panel/context';
import { MeasureTab } from '../ui/panel/measureTab';
import { TeacherTab, renderCaseNotes } from '../ui/panel/teacherTab';
import { CONTEXT_FLAGS, CONTEXT_LABELS, contextResultLines } from '../ui/panel/vexusText';
import { classifyModifiedVexus, classifyVexusC } from '../vexus/classification';
import { FakeElement, fakeDocument, findAll } from './support/fakeDom';
import { fixtureInstalled } from './support/legacyPerson/state';
import { recordingGl } from './support/recordingGl';

/**
 * Cableado del contexto clínico en la consola (decisión 82), con un DOM falso: la sección «Contexto clínico» de la
 * pestaña Resultado (viñeta, mediciones sin ajustes manuales y borrado al cambiar de caso) y lo que
 * solo ve el docente en su pestaña. Las pestañas son las de la app; el panel se sustituye por lo mínimo que la pestaña le
 * pide (secciones, sincronización, estado y un simulador con el id del caso). Con el mismo panel, la pestaña Medir sobre una
 * sesión real comprueba también la serie de adquisición que abre un cambio de caso.
 */
const trigger = () => new FakeElement('button') as unknown as HTMLElement;
beforeEach(() => vi.stubGlobal('document', fakeDocument()));
afterEach(() => vi.unstubAllGlobals());

function fakePanel(sim: object, debug = false) {
  const syncables: Syncable[] = [];
  const store = new Store({
    mode: 'B',
    tab: 'medir',
    frozen: false,
    debug,
    audio: false,
    caseId: 'normal-adult',
    torso: true,
    settings: false,
    tool: 'none',
  });
  const ctx: PanelContext = {
    setPose: vi.fn(),
    setRespiration: vi.fn(),
    sim: () => sim as unknown as Simulator,
    store,
    dispatch: () => undefined,
    track: <T extends Syncable>(s: T): T => {
      syncables.push(s);
      return s;
    },
    sync: () => syncables.forEach((s) => s.sync()),
    section: (parent, title, opts) => {
      const sec = document.createElement('section');
      const body = document.createElement('div');
      sec.append(title, body);
      if (opts?.info) sec.append(opts.info);
      parent.appendChild(sec);
      return body;
    },
    // como Panel.segmented: un botón por opción que llama a `set` en cada clic, también en el ya pulsado
    segmented: (parent, options, get, set) => {
      const seg = document.createElement('div');
      for (const [v, label] of options) {
        const b = document.createElement('button');
        b.textContent = label;
        b.addEventListener('click', () => {
          set(v);
          ctx.sync();
        });
        seg.appendChild(b);
        ctx.track({ sync: () => b.setAttribute('aria-pressed', String(get() === v)) });
      }
      parent.appendChild(seg);
      return seg;
    },
    cancelCaliper: vi.fn(),
  };
  return { ctx, store };
}

function mountMeasure(caseId: string, debug = false) {
  const sim = {
    patient: {
      id: caseId,
      ventilation: caseId === 'mechanical-ventilation' ? 'positive-pressure' : 'spontaneous',
      respiratoryPattern: 'quiet',
    },
    pw: { enabled: false },
    acquisitionEpoch: 0,
    acquisitionFrameAfter: null as number | null,
    physiology: { clock: { t: 5 } },
    pose: defaultPose(),
    equipment: defaultEquipment(),
    renderer: { displayedFrame: null as { n: number } | null },
  };
  const { ctx, store } = fakePanel(sim, debug);
  const host = new FakeElement('div');
  const tab = new MeasureTab(ctx, host as unknown as HTMLElement, new FakeElement('span') as unknown as HTMLElement);
  const byClass = (c: string) => findAll(host, (e) => e.classList.contains(c));
  const boxes = () => findAll(host, (e) => e.tagName === 'INPUT' && e.type === 'checkbox');
  return {
    tab,
    sim,
    store,
    cancelCaliper: ctx.cancelCaliper,
    /** El aviso del calibrador armado, sobre la imagen (role=status). */
    status: () => findAll(tab.captureCard as unknown as FakeElement, (e) => e.getAttribute('role') === 'status')[0],
    history: () => byClass('measurement-history')[0],
    sections: host.children.map((section) => section.childNodes[0].textContent),
    context: host.children[0] as unknown as HTMLDetailsElement,
    boxes,
    result: () => byClass('result')[0].innerHTML,
    /** El anunciador del grado no queda en la pestaña: con los ajustes cerrados no se anunciaría. El arranque lo pone en el examen. */
    live: () => {
      expect(findAll(host, (e) => e.classList.contains('sr-only'))).toHaveLength(0);
      return tab.liveEl as unknown as FakeElement;
    },
    vignette: () => byClass('vignette')[0].textContent,
    /** Otro caso (la sesión reconstruye el simulador y el panel avisa a la pestaña) o el mismo reiniciado. */
    load: (id: string) => {
      sim.patient = { id, ventilation: id === 'mechanical-ventilation' ? 'positive-pressure' : 'spontaneous', respiratoryPattern: 'quiet' };
      tab.onSimulatorChanged();
    },
    button: (text: string) => findAll(host, (e) => e.tagName === 'BUTTON' && e.textContent === text)[0],
    /**
     * Capturas ya hechas. Las de la pestaña salen del espectro adquirido, que aquí no hay: se ponen en sus campos, y lo
     * que se prueba es lo que la pestaña hace con ellas (grado con el contexto, líneas y avisos).
     */
    measured: (m: { hepatic?: unknown; portal?: unknown; renal?: unknown }) => {
      const t = tab as unknown as { lastHepatic: unknown; lastPortal: unknown; lastRenal: unknown };
      const kept = (kind: string, o: unknown) => (o ? { kind, ...o } : null);
      t.lastHepatic = kept('hepatic', m.hepatic);
      t.lastPortal = kept('portal', m.portal);
      t.lastRenal = kept('renal', m.renal);
    },
    /** Calibres públicos sobre un ciclo M continuo; la verdad sintética difiere de lo medido. */
    measureM: () => {
      Object.assign(sim, {
        physiology: {
          clock: { t: 5 },
          samples: Array.from({ length: 9 }, (_, i) => ({
            t: i / 8,
            resp: { cycling: true, phase: (i / 8) % 1, volume: (1 - Math.cos((i * Math.PI) / 4)) / 2 },
            ivc: { dApMm: 40 - i },
          })),
        },
        renderer: { mStrip: { count: 9, time: (i: number) => i / 8 } },
      });
      ctx.store.set({ tool: 'mmode' });
      for (const p of [
        { t: 0, r: 50 },
        { t: 0, r: 74 },
        { t: 1, r: 50 },
        { t: 1, r: 68 },
      ])
        tab.addMPoint({ ...p, pixelMm: 0.2 }, [0, 1]);
    },
  };
}

// capturas con el visto bueno de la calidad, con los valores del caso de la presión intraabdominal alta
const OK = { quality: { issue: null } };
const SEVERE_HV = { ...OK, pattern: 'severe', sPeak: -9, dPeak: 27, aPeak: 2, beats: 4 };
const NORMAL_HV = { ...OK, pattern: 'normal', sPeak: 25, dPeak: 15, aPeak: -4, beats: 4 };
const NORMAL_PV = { ...OK, vMax: 21, vMin: 16, pulsatilityFraction: 22 };
const CONTINUOUS_RV = { ...OK, pattern: 'continuous', sPeak: 13, dPeak: 22, vMin: 6, beats: 4 };
const MONOPHASIC_RV = { ...CONTINUOUS_RV, pattern: 'monophasic', sPeak: 8, dPeak: 36, vMin: -6 };

describe('Pestaña Medir: contexto clínico (decisión 82)', () => {
  it('archiva una copia y excluye la serie previa; una imagen antigua no puede convertirse en un calibre nuevo', () => {
    const m = mountMeasure('normal-adult');
    m.measured({ hepatic: NORMAL_HV, portal: NORMAL_PV, renal: CONTINUOUS_RV });
    m.tab.setIvcCaliper(25);
    expect(m.tab.archiveMeasurements()).toBe(true);
    expect(m.result()).toContain('Nueva serie');
    expect(m.result()).toContain('Empieza por la VCI');
    expect(m.result()).not.toContain('VCI:');
    expect(m.history().children).toHaveLength(1);
    const saved = m.history().children[0].children[2].innerHTML;
    expect(saved).toContain('25,0 mm');
    expect(m.history().textContent).toContain('excluida del resultado actual');
    m.sim.acquisitionFrameAfter = 42;
    m.sim.renderer.displayedFrame = { n: 12 };
    // el rechazo vuelve a quien llama: el resultado puede estar cerrado y se dice sobre la imagen
    expect(m.tab.setIvcCaliper(30)).toBe('Imagen de la serie anterior: reanuda y adquiere una imagen nueva antes de medir.');
    expect(m.result()).toContain('Imagen de la serie anterior');
    expect(m.result()).toContain('Empieza por la VCI');
    expect(m.result()).not.toContain('VCI:');
    expect(m.history().children[0].children[2].innerHTML).toBe(saved);
    m.load('severe-congestion');
    expect(m.history().children).toHaveLength(0);
  });

  it('no presenta entradas inválidas ni fases indeterminadas como un estudio normal', () => {
    const m = mountMeasure('normal-adult');
    m.tab.setIvcCaliper(-1);
    expect(m.result()).toContain('entrada inválida');
    expect(m.result()).not.toContain('Medida guardada');
    expect(m.result()).not.toContain('VExUS 0 ');
    m.measured({
      hepatic: { ...NORMAL_HV, sPeak: 0, pattern: 'indeterminate' },
      portal: NORMAL_PV,
      renal: { ...CONTINUOUS_RV, dPeak: 0, pattern: 'systolic-only' },
    });
    m.tab.setIvcCaliper(25);
    expect(m.result()).toContain('indeterminado: fase no identificable');
    expect(m.result()).toContain('solo S: fuera del esquema');
    expect(m.result()).toContain('incompleto');
    expect(m.result()).not.toContain('S invertida');
    expect(m.result()).not.toContain('bifásico (S+D)');
  });

  it('dos puntos coincidentes no cuentan como medida ni sustituyen la anterior en modo alumno', () => {
    vi.stubGlobal('location', { search: '?alumno' });
    const m = mountMeasure('normal-adult');
    expect(m.tab.setIvcCaliper(0)).toContain('Los puntos coinciden');
    expect(m.tab.examResult('ivc')).toBe('');
    expect(m.tab.examGrade).toBe('');
    expect(m.live().textContent).not.toContain('1 medida guardada');
    m.tab.setIvcCaliper(14);
    expect(m.tab.setIvcCaliper(0)).toContain('Repite la medida');
    expect(m.tab.examResult('ivc')).toBe('14,0 mm');
    expect(m.tab.examGrade).toBe('Revisar intento');
  });

  it('en tejido conserva la distancia pero excluye la toma del grado y permite repetir sin revelar la respuesta', () => {
    vi.stubGlobal('location', { search: '?alumno' });
    const m = mountMeasure('refractory-right-heart-failure');
    m.tab.setIvcCaliper(27.7);
    m.tab.setIvcCaliper(10.8, false, true);
    expect(m.tab.examGrade).toBe('Revisar intento');
    expect(m.result()).not.toContain('fuera de la VCI');
    expect(m.live().textContent).not.toContain('fuera de la VCI');
    m.tab.review();
    expect(m.result()).toContain('10,8 mm');
    expect(m.result()).toContain('centro fuera de la VCI');
    expect(m.live().textContent).toContain('centro fuera de la VCI');
    expect(m.tab.examGrade).toBe('Ver medidas');
    expect(m.result()).toContain('Falta VCI');
    expect(m.result()).not.toContain('VExUS');
    expect(m.result()).not.toContain('cava < 2 cm');
    m.tab.setIvcCaliper(27.7);
    m.tab.review();
    expect(m.tab.examGrade).toBe('VExUS 1–3 · incompleto');
    expect(m.result()).not.toContain('centro fuera de la VCI');
    m.tab.setIvcCaliper(10.8, false, true);
    m.tab.clearMeasurements();
    m.tab.review();
    expect(m.result()).not.toContain('centro fuera de la VCI');
  });

  it('pide comprobar las paredes sin certificar la técnica ni revelar el grado antes de revisar', () => {
    vi.stubGlobal('location', { search: '?alumno' });
    const m = mountMeasure('refractory-right-heart-failure');
    const prompt = '¿Un punto en cada pared?';
    for (const [mm, grade] of [
      [10.8, '0'],
      [27.7, '1–3'],
    ] as const) {
      m.tab.setIvcCaliper(mm);
      expect(m.tab.examGrade).toBe('Revisar intento');
      expect(m.live().textContent).toContain('¿Un punto en cada pared? 1 medida guardada.');
      expect(m.live().textContent).not.toContain('VExUS');
      m.tab.review();
      expect(m.result()).toContain(prompt);
      expect(m.result()).toContain(`VExUS ${grade} `);
    }
    m.tab.clearMeasurements();
    m.tab.review();
    expect(m.result()).not.toContain(prompt);
  });

  it('FA: advierte el cruce en la fila cerrada solo al revisar, sin dividir medianas ni cambiar el grado', () => {
    vi.stubGlobal('location', { search: '?alumno' });
    const m = mountMeasure('af-moderate-congestion');
    for (const [pf, values, limit, grade] of [
      [29.1, [28.7, 30.5, 29.5, 27.8], 30, 1],
      [50, [48, 49, 51, 52], 50, 2],
    ] as const) {
      const portal = { ...NORMAL_PV, beats: 4, pulsatilityFraction: pf, pulsatilityByBeat: values };
      m.measured({ hepatic: NORMAL_HV, portal, renal: CONTINUOUS_RV });
      m.tab.setIvcCaliper(25);
      expect(m.result()).not.toMatch(/cruza/i);
      expect(m.tab.examResult('portal')).not.toMatch(/cruza/i);
      m.tab.review();
      expect(m.result()).toContain(`VExUS ${grade} `);
      expect(m.result()).toContain(
        `Porta: PF ${pf.toFixed(1).replace('.', ',')} % <span>Cruza ${limit} % · Repite</span> · sin cine</summary>`,
      );
      expect(m.result()).toContain('Medianas · máx');
      expect(m.result()).not.toContain('cm/s → PF');
    }
  });

  it('una sola toma ocupa una fila y el mínimo negativo explica la inversión sin atribuir sentido anatómico', () => {
    const m = mountMeasure('normal-adult');
    // El simulador falso no arma el PW que importa los mensajes de calidad.
    vi.spyOn(m.tab, 'pwQuality').mockImplementation(qualityText);
    const reversed = { ...NORMAL_PV, vMax: 20, vMin: -10, pulsatilityFraction: 150 };
    for (const anterogradeSign of [1, -1]) {
      m.measured({ portal: { ...reversed, anterogradeSign } });
      m.tab.renderResult();
      expect(m.result()).toContain('Falta VCI');
      expect(m.result()).not.toMatch(/VExUS|VSH|Renal|hepatófug|—/);
      expect(m.result().match(/150,0 %/g)).toHaveLength(1);
      expect(m.result()).toContain('mín -10.0 cm/s');
      expect(m.result()).toContain('Inversión transitoria');
      expect(m.result()).toContain('dirección y aliasing');
    }
    for (const portal of [
      { ...NORMAL_PV, anterogradeSign: -1 },
      { ...reversed, vMin: 0, pulsatilityFraction: 100 },
      { ...reversed, pulsatilityLowerBound: true },
      { ...reversed, quality: { issue: 'aliasing' } },
    ]) {
      m.measured({ portal });
      m.tab.renderResult();
      expect(m.result()).not.toContain('Inversión');
    }
    expect(m.result()).toContain('aliasing');
    expect(m.result()).not.toContain('150,0 %');
  });

  it('una PF inmediatamente inferior al umbral no se presenta redondeada en la siguiente categoría', () => {
    const m = mountMeasure('normal-adult');
    for (const [pf, threshold, label, below] of [
      [29.999, 30, 'normal', '29,9'],
      [49.999, 50, 'leve', '49,9'],
    ] as const) {
      // con los latidos, también el resumen de su variabilidad en la misma línea
      const portal = { ...NORMAL_PV, pulsatilityFraction: pf, beats: 4, pulsatilityByBeat: [pf, pf, pf, pf] };
      m.measured({ hepatic: NORMAL_HV, portal, renal: CONTINUOUS_RV });
      m.tab.setIvcCaliper(25);
      expect(m.result()).toContain(`PF menos de ${threshold} %`);
      expect(m.result()).toContain(`<b>${label}</b> · cerca del corte`);
      expect(m.result()).toContain(` · 4 latidos · ${below}–${below} %`);
      expect(m.result()).not.toContain(`PF ${threshold} %`);
      expect(m.result()).not.toMatch(/cruza/i);
    }
  });

  it('una VCI inmediatamente inferior al corte no se presenta redondeada a 20 mm junto a un grado 0', () => {
    const m = mountMeasure('normal-adult');
    m.measured({ hepatic: SEVERE_HV, portal: { ...NORMAL_PV, pulsatilityFraction: 60 }, renal: MONOPHASIC_RV });
    m.tab.setIvcCaliper(19.97);
    expect(m.result()).toContain('VExUS 0');
    expect(m.result()).toContain('VCI: 19,9 mm <span class="small">(< 20 mm)</span>');
    expect(m.result()).not.toContain('20,0 mm');
    expect(m.tab.examResult('ivc')).toBe('19,9 mm');
    m.tab.setIvcCaliper(20);
    expect(m.result()).toContain('VCI: 20,0 mm <span class="small">(≥ 20 mm: dilatada)</span>');
    expect(m.tab.examResult('ivc')).toBe('20,0 mm');
  });

  it('la onda A ausente de la FA y un mínimo renal sin latido creíble se muestran «—», nunca «NaN»', () => {
    const m = mountMeasure('af-moderate-congestion');
    m.measured({ hepatic: { ...NORMAL_HV, aPeak: NaN }, portal: NORMAL_PV, renal: { ...CONTINUOUS_RV, vMin: NaN } });
    m.tab.setIvcCaliper(25);
    expect(m.result()).not.toContain('NaN');
    expect(m.result()).toContain('S 25.0 · D 15.0 · A — cm/s');
    expect(m.result()).toContain('mín — cm/s');
  });

  it('una S invertida que redondea a cero conserva el signo junto a «grave (S invertida)» (decisión 272)', () => {
    const m = mountMeasure('severe-congestion');
    m.measured({ hepatic: { ...SEVERE_HV, sPeak: -0.04 }, portal: NORMAL_PV, renal: MONOPHASIC_RV });
    m.tab.setIvcCaliper(25);
    expect(m.result()).toContain('S -0.0 · D 27.0');
    expect(m.result()).toContain('grave (S invertida)');
  });

  it('una S apenas mayor que D no se presenta igual que D junto a «normal (S>D)»', () => {
    const m = mountMeasure('normal-adult');
    m.measured({ hepatic: { ...NORMAL_HV, sPeak: 25.04, dPeak: 25 }, portal: NORMAL_PV, renal: CONTINUOUS_RV });
    m.tab.setIvcCaliper(15);
    expect(m.result()).toContain('S 25.04 · D 25.00 · A -4.0 cm/s');
    expect(m.result()).toContain('Suprahepática: normal (S>D)');
  });

  it('una PF medida con el valle en el filtro de pared se presenta como cota inferior y cuenta como grave', () => {
    const m = mountMeasure('severe-congestion');
    const portal = { ...OK, vMax: 20, vMin: 2.4, pulsatilityFraction: 88, pulsatilityLowerBound: true };
    m.measured({ hepatic: SEVERE_HV, portal, renal: MONOPHASIC_RV });
    m.tab.setIvcCaliper(25);
    expect(m.result()).toContain('PF ≥ 88,0 %');
    expect(m.result()).toContain('<b>grave</b>');
    expect(m.result()).toContain('PF mínima · valle bajo el filtro de pared');
    expect(m.tab.examResult('portal')).toBe('≥ 88,0 %');
    expect(m.tab.examGrade).toBe('VExUS 3 · completo');
    expect(m.result()).toContain('VExUS 3');
  });

  it('la cota inferior con el filtro de pared alto no afirma que el valle llegue a la línea de base', () => {
    // a 200 Hz el suelo de la traza está a ~10 cm/s: un Vmín de 6,9 es el borde del filtro, no la línea de base
    const m = mountMeasure('severe-congestion');
    const portal = { ...OK, vMax: 24, vMin: 6.9, pulsatilityFraction: 71, pulsatilityLowerBound: true };
    m.measured({ hepatic: SEVERE_HV, portal, renal: MONOPHASIC_RV });
    m.tab.setIvcCaliper(25);
    expect(m.result()).toContain('PF ≥ 71,0 %');
    expect(m.result()).toContain('PF mínima · valle bajo el filtro de pared');
    expect(m.result()).not.toContain('línea de base');
  });

  it('«Contexto clínico» va antes del resultado, con la viñeta del caso sin casillas ni ajustes implícitos', () => {
    const m = mountMeasure('abdominal-hypertension');
    expect(m.sections).toEqual(['Caso', 'Medidas']);
    expect(m.context.tagName).toBe('DETAILS');
    expect(m.context.name).toBe('medidas');
    expect(m.context.open).toBe(true);
    expect(m.vignette()).toBe(CASE_VIGNETTES['abdominal-hypertension']);
    expect(m.boxes()).toHaveLength(0);
    expect(m.result()).not.toContain('ctx-warn');
    expect(m.result()).toContain('Empieza por la VCI');
    expect(m.result()).not.toMatch(/VExUS|—/);
    // el resumen para el lector de pantalla está en una región viva
    expect(m.live().getAttribute('aria-live')).toBe('polite');
    expect(m.live().textContent).toBe('VExUS —, VCI no medida');
  });

  it('«Cirrosis» quita la porta en los dos sentidos y la suprahepática solo si no está invertida', () => {
    const m = mountMeasure('cirrhosis-pulmonary-hypertension');
    const portal = { ...OK, vMax: 13, vMin: 8, pulsatilityFraction: 38 };
    m.measured({ hepatic: SEVERE_HV, portal, renal: MONOPHASIC_RV });
    m.tab.setIvcCaliper(31);
    expect(m.result()).toContain('VExUS 3 <span class="small">completo</span>');
    expect(m.result()).toContain('Medianas · máx 13.0 · mín 8.0 cm/s');
    expect(m.result()).toContain('Porta: PF 38,0 %');
    expect(m.result()).toContain('<b>leve</b>');
    expect(m.live().textContent).toBe('Cava 31,0 mm. Medida guardada. ¿Un punto en cada pared? VExUS 3, completo');
    expect(m.result()).not.toContain('no fiable');
    expect(m.result()).not.toContain('cirrosis');
    // En la interpretación con contexto del docente se conservan las dos direcciones del sesgo.
    const ctx = { cirrhosis: true };
    const input = { ivcMaxDiameterMm: 31, hepatic: 'severe', portalPulsatilityFraction: 38, renal: 'monophasic' } as const;
    const r = classifyVexusC(input, ctx);
    expect(r.grade).toBe(3);
    const lines = contextResultLines(r, classifyModifiedVexus(input, ctx)).join('');
    expect(lines).toContain('<b>Porta · no fiable</b> — cirrosis: la pulsatilidad portal no sigue a la PAD');
    expect(lines).toContain('<b>Suprahepática · aviso</b> — cirrosis:');
    const normal = { ...input, hepatic: 'normal' } as const;
    const alt = classifyVexusC(normal, ctx);
    expect(alt.gradeRange).toEqual([2, 3]);
    expect(contextResultLines(alt, classifyModifiedVexus(normal, ctx)).join('')).toContain('<b>Suprahepática · no fiable</b> — cirrosis:');
    m.measured({ hepatic: NORMAL_HV, portal, renal: MONOPHASIC_RV });
    m.tab.renderResult();
    expect(m.result()).toContain('VExUS 2 <span class="small">completo</span>');
    expect(m.result()).not.toContain('no fiable');
  });

  it('la presión abdominal del caso no ajusta automáticamente el grado ni el mVExUS del alumno', () => {
    const m = mountMeasure('abdominal-hypertension');
    m.measured({ hepatic: SEVERE_HV, portal: NORMAL_PV, renal: CONTINUOUS_RV });
    m.tab.setIvcCaliper(14.5);
    expect(m.result()).toContain('VExUS 0 <span class="small">cava < 2 cm</span>');
    expect(m.result()).toContain('mVExUS (sin riñón): <b>0</b>');
    expect(m.live().textContent).toBe('Cava 14,5 mm. Medida guardada. ¿Un punto en cada pared? VExUS 0, cava < 2 cm');
    expect(m.result()).not.toContain('presión intraabdominal alta');
    expect(m.result()).not.toContain('del corte de 20 mm');
    const input = { ivcMaxDiameterMm: 14.5, hepatic: 'severe', portalPulsatilityFraction: 22, renal: 'continuous' } as const;
    const ctx = { raisedIntraAbdominalPressure: true };
    const res = classifyVexusC(input, ctx);
    expect(res.gradeRange).toEqual([0, 2]);
    const lines = contextResultLines(res, classifyModifiedVexus(input, ctx)).join('');
    expect(lines).toContain('<b>VCI · aviso</b> — presión intraabdominal alta: la VCI puede ser pequeña con la PAD alta');
    expect(lines).toContain('mVExUS (sin riñón): <b>0–2</b> <span class="small">intervalo por el contexto</span>');
    const missing = classifyVexusC({ ...input, renal: 'not-assessed' }, ctx);
    expect(missing.gradeRange).toEqual([0, 3]);
    expect(missing.status).toBe('incomplete');
    m.tab.setIvcCaliper(21);
    expect(m.result()).toContain('VCI a ±2 mm del corte de 20 mm');
  });

  it('ERC y deportista mantienen los avisos del clasificador sin volcarlos al intento', () => {
    const m = mountMeasure('normal-adult');
    m.measured({ hepatic: NORMAL_HV, portal: NORMAL_PV, renal: CONTINUOUS_RV });
    m.tab.setIvcCaliper(24);
    expect(m.result()).toContain('VExUS 1 <span class="small">completo</span>');
    expect(m.result()).not.toContain('ctx-warn');
    const input = { ivcMaxDiameterMm: 24, hepatic: 'normal', portalPulsatilityFraction: 22, renal: 'continuous' } as const;
    const ctx = { advancedCkd: true, athlete: true };
    const res = classifyVexusC(input, ctx);
    expect(res.grade).toBe(1);
    const lines = contextResultLines(res, classifyModifiedVexus(input, ctx)).join('');
    expect(lines).not.toContain('no fiable');
    expect(lines).toContain('<b>Renal · aviso</b>');
    expect(lines).toContain('<b>VCI · aviso</b> — deportista: la VCI puede estar dilatada sin PAD alta');
  });

  it('borrar, intervenir o reiniciar limpia las medidas y conserva la viñeta hasta cambiar el caso', () => {
    const m = mountMeasure('abdominal-hypertension');
    for (const clear of [() => m.tab.clearMeasurements(), () => m.button('Borrar').click(), () => m.load('abdominal-hypertension')]) {
      m.tab.setIvcCaliper(9);
      expect(m.result()).toContain('9,0 mm');
      clear();
      expect(m.result()).toContain('Empieza por la VCI');
      expect(m.result()).not.toContain('VCI:');
      expect(m.boxes()).toHaveLength(0);
      expect(m.vignette()).toBe(CASE_VIGNETTES['abdominal-hypertension']);
    }
    m.load('normal-adult');
    expect(m.boxes()).toHaveLength(0);
    expect(m.result()).not.toContain('ctx-warn');
    expect(m.vignette()).toBe(CASE_VIGNETTES['normal-adult']);
  });

  it('el rótulo de VCI M respeta la ventilación, conserva los calibres y no revela la verdad ni ajusta el grado', () => {
    const m = mountMeasure('normal-adult');
    m.measureM();
    const grade = m.live().textContent;
    expect(m.result()).toContain('máx 24,0 · mín 18,0 mm → colapso <b>25 %</b>');
    expect(m.result()).not.toContain('variación respiratoria');
    expect(m.result()).not.toContain('verdad');
    m.load('mechanical-ventilation');
    m.measureM();
    expect(m.result()).toContain('máx 24,0 · mín 18,0 mm → variación respiratoria <b>25 %</b>');
    expect(m.result()).not.toContain('colapso');
    expect(m.result()).not.toContain('verdad');
    expect(m.result()).not.toContain('ctx-warn');
    expect(m.live().textContent).toBe(grade);
    m.load('normal-adult');
    m.measureM();
    expect(m.result()).toContain('colapso <b>25 %</b>');
  });

  it('la verdad del modo M sigue al modo docente al encenderlo y al apagarlo, también en las series archivadas', () => {
    const m = mountMeasure('normal-adult', true);
    // como ControlPanel: cada cambio del estado llega a la pestaña
    m.store.subscribe((st) => m.tab.applyStore(st));
    const truth = '(verdad 40,0/32,0 mm → 20 %)';
    m.measureM();
    expect(m.result()).toContain(truth);
    m.store.set({ debug: false });
    expect(m.result()).not.toContain('verdad');
    m.store.set({ debug: true });
    expect(m.result()).toContain(truth);
    expect(m.tab.archiveMeasurements()).toBe(true);
    expect(m.history().textContent).toContain(truth);
    m.store.set({ debug: false });
    expect(m.history().textContent).not.toContain('verdad');
    expect(m.history().textContent).toContain('máx 24,0 · mín 18,0 mm');
    m.store.set({ debug: true });
    expect(m.history().textContent).toContain(truth);
    // medida sin el modo docente: la verdad aparece al encenderlo
    m.store.set({ debug: false });
    m.measureM();
    expect(m.result()).not.toContain('verdad');
    m.store.set({ debug: true });
    expect(m.result()).toContain(truth);
  });
});

describe('Pestaña Medir sobre la sesión: serie de adquisición al cambiar de caso', () => {
  /** Sesión y simulador reales sobre un WebGL falso, con la pestaña avisada como en bootstrap; un cuadro adquirido y congelado. */
  function frozenSession() {
    const rec = recordingGl({ width: 320, height: 240 });
    const session = new SimulationSession(rec.canvas, 'normal-adult', fixtureInstalled());
    const { ctx } = fakePanel(session.sim);
    ctx.sim = () => session.sim;
    const host = new FakeElement('div');
    const tab = new MeasureTab(ctx, host as unknown as HTMLElement, new FakeElement('span') as unknown as HTMLElement);
    session.onSimulatorChanged(() => tab.onSimulatorChanged());
    session.sim.render();
    session.sim.frozen = true;
    return { rec, session, tab, result: () => findAll(host, (e) => e.classList.contains('result'))[0].innerHTML };
  }

  it('con la imagen congelada, otro caso o «Reiniciar paciente» no dejan calibrar la imagen del paciente anterior', () => {
    const { rec, session, tab, result } = frozenSession();
    for (const change of [() => session.loadCase('severe-congestion'), () => session.reloadCase()]) {
      expect(change()).toBeNull();
      expect(session.sim.frozen).toBe(true);
      // la pantalla tampoco conserva la imagen anterior: lo último que se limpia es el lienzo
      expect(rec.clears.at(-1)).toBeNull();
      tab.setIvcCaliper(15);
      expect(result()).toContain('Imagen de la serie anterior');
      expect(result()).toContain('Empieza por la VCI');
      expect(result()).not.toContain('VCI:');
    }
    // el primer cuadro del paciente nuevo sí se mide
    session.sim.frozen = false;
    session.sim.render();
    tab.setIvcCaliper(15);
    expect(result()).toContain('15,0 mm');
    expect(result()).not.toContain('Imagen de la serie anterior');
  });

  it('el cuadro mostrado es el mismo al congelar y al volver al último del cine: el calibrador lo compara entre sus puntos', () => {
    const rec = recordingGl({ width: 320, height: 240 });
    const { sim } = new SimulationSession(rec.canvas, 'normal-adult', fixtureInstalled());
    const renderer = sim.renderer;
    for (let i = 0; i < 3; i++) {
      sim.advance(0.05);
      sim.render();
    }
    const live = renderer.displayedFrame;
    sim.frozen = true;
    renderer.cineSeal();
    renderer.showCine(renderer.cineCount - 1);
    expect(renderer.displayedFrame).toBe(live);
    renderer.showCine(renderer.cineCount - 2);
    expect(renderer.displayedFrame).not.toBe(live);
  });

  it('un cambio de caso que falla tras cambiar la escena deja el caso anterior sin calibres sobre el lienzo ya limpio', () => {
    const { rec, session, tab, result } = frozenSession();
    const prev = session.sim;
    const setScene = prev.renderer.setScene.bind(prev.renderer);
    vi.spyOn(prev.renderer, 'setScene').mockImplementationOnce((scene) => {
      setScene(scene);
      throw new Error('fallo provocado tras cambiar la escena');
    });
    expect(session.loadCase('severe-congestion')).toBeInstanceOf(Error);
    // sigue el caso anterior, con su escena, pero su imagen congelada ya no está en pantalla
    expect(session.sim).toBe(prev);
    expect(prev.renderer.scene).toBe(prev.scene);
    expect(rec.clears.at(-1)).toBeNull();
    tab.setIvcCaliper(15);
    expect(result()).toContain('Imagen de la serie anterior');
    expect(result()).toContain('Empieza por la VCI');
    expect(result()).not.toContain('VCI:');
  });
});

describe('Pestaña Medir: captura sin un latido completo (decisión 292)', () => {
  it.each([
    ['Suprahepática', 'hepatic', NORMAL_HV],
    ['Renal', 'renal', CONTINUOUS_RV],
  ] as const)('«Medir» en %s antes del primer latido conserva la medición guardada y lo dice', async (_, tool, saved) => {
    const m = mountMeasure('normal-adult');
    // espectro recién reiniciado: la lectura está lista, pero aún no cubre ningún latido
    Object.assign(m.sim, {
      pw: { enabled: true, angleCorrection: 0, invert: false },
      pwChain: {
        revision: 1,
        readCapture: () => ({
          kind: 'ready',
          revision: 1,
          columns: [],
          acquiredEquipment: { prfHz: 4000, f0Hz: 2.5e6, gainDb: 0, wallFilterHz: 25, fftSize: 128 },
        }),
      },
      gateTrack: [],
    });
    Object.assign(m.sim.physiology, { rhythm: { beatsBetween: () => [] } });
    m.measured({ [tool]: saved });
    m.tab.renderResult();
    const before = m.result();
    m.tab.applyStore({ ...m.store.get(), mode: 'pw' });
    await vi.waitFor(() => expect(m.tab.preparePw(tool)).not.toBe('Preparando medición…'));
    const message = m.tab.preparePw(tool);
    expect(message).toMatch(/^Sin latidos completos\. Espera 4 con la puerta fija\./);
    expect(message).toContain('Si está congelada, reanuda PW.');
    m.tab.renderResult();
    expect(m.result()).toBe(before);
  });

  it('el calibrador que vuelve a empezar porque cambió el cuadro lo dice donde se mira: su aviso o el resultado', () => {
    const m = mountMeasure('normal-adult');
    const restarted = /La imagen cambió entre los dos puntos: este pasa a ser el primero/;
    m.tab.arm('caliper', trigger(), false);
    m.tab.applyStore(m.store.get());
    expect(m.tab.setIvcCaliper(null, true)).toBe('');
    expect(m.status().textContent).toMatch(restarted);
    // ⌘/Ctrl+clic sin armarlo: el aviso está oculto y lo dice quien llama, sobre la imagen
    m.store.set({ tool: 'none' });
    expect(m.tab.setIvcCaliper(null, true)).toMatch(restarted);
    expect(m.result()).toMatch(restarted);
    // Esc, armar el calibrador o «Borrar» sueltan ese punto: el aviso, que lo daba por primero, se retira
    m.tab.setIvcCaliper(null);
    expect(m.result()).not.toMatch(restarted);
    m.tab.setIvcCaliper(null, true);
    m.tab.setIvcCaliper(18);
    expect(m.result()).not.toMatch(restarted);
  });

  it('«Borrar mediciones» suelta también el punto de ⌘/Ctrl+clic, que no arma herramienta', () => {
    const m = mountMeasure('normal-adult');
    m.button('Borrar').click();
    expect(m.cancelCaliper).toHaveBeenCalledTimes(1);
  });

  it('«Medir» con el calibrador ya armado empieza de nuevo: suelta el punto pendiente y el aviso vuelve al primero', () => {
    const m = mountMeasure('normal-adult');
    m.tab.arm('caliper', trigger(), false);
    m.tab.arm('caliper', trigger(), false);
    expect(m.cancelCaliper).toHaveBeenCalledTimes(2);
    m.tab.arm('mmode', trigger(), false);
    expect(m.status().textContent).toMatch(/^Marca las dos paredes de la cava .* Calibre 1\/2, punto 1\/2\.$/);
    m.tab.addMPoint({ t: 0, r: 50 }, [0, 1]);
    expect(m.status().textContent).toContain('punto 2/2');
    m.tab.arm('mmode', trigger(), false);
    expect(m.tab.mMarks).toHaveLength(0);
    expect(m.status().textContent).toContain('punto 1/2');
  });

  it('otro caso desarma el calibrador: no puede marcar sobre la franja vacía del paciente nuevo', () => {
    const m = mountMeasure('severe-congestion');
    m.store.subscribe((st) => m.tab.applyStore(st));
    m.tab.arm('mmode', trigger(), false);
    m.tab.addMPoint({ t: 0, r: 50 }, [0, 1]);
    m.load('normal-adult');
    expect(m.store.get().tool).toBe('none');
    expect(m.tab.captureCard.hidden).toBe(true);
    m.tab.addMPoint({ t: 0, r: 50 }, [0, 1]);
    expect(m.tab.mMarks).toHaveLength(0);
  });

  it('la cava recién medida se anuncia con su diámetro delante del grado; el grado siguiente, solo', () => {
    const m = mountMeasure('normal-adult');
    m.tab.setIvcCaliper(18);
    expect(m.live().textContent).toBe('Cava 18,0 mm. Medida guardada. ¿Un punto en cada pared? VExUS 0, cava < 2 cm');
    m.button('Borrar').click();
    expect(m.live().textContent).toBe('VExUS —, VCI no medida');
  });

  it('ver el resultado abre los ajustes en su pestaña y le da el foco: en una pantalla estrecha queda fuera de la vista', () => {
    const m = mountMeasure('normal-adult');
    m.store.set({ tab: 'adquirir' });
    m.tab.showResult();
    expect(m.store.get()).toMatchObject({ settings: true, tab: 'medir' });
    const { activeElement } = document as unknown as { activeElement: FakeElement };
    expect(activeElement.classList.contains('result')).toBe(true);
  });

  it('repetir la VCI y cancelar conserva la medida anterior: el calibre que vuelve a empezar no la borra', () => {
    const m = mountMeasure('normal-adult');
    m.tab.setIvcCaliper(22.4);
    m.tab.arm('caliper', trigger(), false);
    m.tab.applyStore(m.store.get());
    m.tab.setIvcCaliper(null, true);
    m.store.set({ tool: 'none' });
    m.tab.applyStore(m.store.get());
    expect(m.tab.examResult('ivc')).toBe('22,4 mm');
    expect(m.result()).toContain('VCI: 22,4 mm <span class="small">(≥ 20 mm: dilatada)</span>');
  });
});

describe('Pestaña Medir con el teclado', () => {
  it('armar el calibrador con el teclado lleva el foco adonde se mide (la imagen o su aviso) y desarmarlo lo devuelve al botón', () => {
    const sim = { patient: { id: 'normal-adult' }, pw: { enabled: false } };
    const { ctx, store } = fakePanel(sim);
    const image = new FakeElement('canvas');
    const tab = new MeasureTab(
      { ...ctx, measureImage: image as unknown as HTMLElement },
      new FakeElement('div') as unknown as HTMLElement,
      new FakeElement('span') as unknown as HTMLElement,
    );
    store.subscribe((st) => tab.applyStore(st));
    const measure = new FakeElement('button');
    const arm = (tool: 'caliper' | 'mmode', keyboard = true) => tab.arm(tool, measure as unknown as HTMLElement, keyboard);
    const cancel = () =>
      findAll(tab.captureCard as unknown as FakeElement, (e) => e.textContent === 'Cancelar (Esc)' && e.tagName === 'BUTTON')[0];
    const focused = () => (document as unknown as { activeElement: unknown }).activeElement;
    arm('caliper');
    expect(focused()).toBe(image);
    expect(tab.captureCard.hidden).toBe(false);
    store.set({ tool: 'none' }); // Esc, o el segundo punto del calibrador
    expect(focused()).toBe(measure);
    expect(tab.captureCard.hidden).toBe(true);
    arm('mmode');
    expect(store.get().frozen).toBe(true); // la franja se mide quieta
    expect(focused()).toBe(cancel());
    cancel().click();
    expect(focused()).toBe(measure);
    // el foco que el alumno llevó a otro sitio no se mueve
    arm('caliper');
    const other = new FakeElement('button');
    other.focus();
    store.set({ tool: 'none' });
    expect(focused()).toBe(other);
    // con el ratón el foco no salta a la imagen: ← → siguen siendo del cine
    measure.focus();
    arm('caliper', false);
    expect(store.get().tool).toBe('caliper');
    expect(focused()).toBe(measure);
  });
});

describe('Resultado con el contexto: textos (decisión 82)', () => {
  it('cada confusor tiene su rótulo y cada aviso su territorio y su motivo', () => {
    expect(CONTEXT_FLAGS).toHaveLength(7);
    for (const f of CONTEXT_FLAGS) expect(CONTEXT_LABELS[f].length).toBeGreaterThan(3);
    const all = Object.fromEntries(CONTEXT_FLAGS.map((f) => [f, true]));
    const input = { ivcMaxDiameterMm: 24, hepatic: 'severe', portalPulsatilityFraction: 60, renal: 'monophasic' } as const;
    const lines = contextResultLines(classifyVexusC(input, all), classifyModifiedVexus(input, all));
    const warn = lines.filter((l) => l.includes('ctx-warn'));
    expect(warn).toHaveLength(9); // la cirrosis y el deportista avisan de dos territorios cada uno
    // quitan: el riñón grave (ERC) y la porta (cirrosis y deportista); la S invertida sigue contando
    expect(warn.filter((l) => l.includes('· no fiable'))).toHaveLength(3);
    expect(lines[0]).toMatch(/^<div>mVExUS \(sin riñón\): <b>/);
    // la nota de la VCI solo a ±2 mm del corte: 24 mm no, 21,5 sí
    expect(lines.some((l) => l.includes('del corte de 20 mm'))).toBe(false);
    const near = { ...input, ivcMaxDiameterMm: 21.5 };
    expect(contextResultLines(classifyVexusC(near), classifyModifiedVexus(near)).some((l) => l.includes('del corte de 20 mm'))).toBe(true);
  });
});

/** Un simulador con lo que lee la pestaña Docente al construirse: el id del caso y el estado del lazo cerrado. */
function fakeTeacherSim(caseId: string) {
  return {
    patient: { id: caseId },
    physiology: {
      clock: { t: 0 },
      circulation: {
        state: {
          rapMeanMmHg: 14,
          cardiacOutputMlS: 80,
          fluidDeltaMl: 0,
          fluidTargetMl: 0,
          peepCmH2O: 0,
          peepTargetCmH2O: 0,
          tricuspidRegurgitation: 0.7,
        },
        loop: { rap0: 14, co0: 80, tr0: 0.7 },
        interventions: [],
        fluidRoom: () => 500,
      },
    },
  };
}

describe('Pestaña Docente: lo que solo ve el docente (decisión 82)', () => {
  it('cada caso deja el mecanismo y la pregunta a la vista y reserva la explicación para el ⓘ', () => {
    const el = new FakeElement('div');
    const info = document.createTextNode('');
    for (const id of CASE_IDS) {
      const notes = CASE_TEACHING[id];
      renderCaseNotes(el as unknown as HTMLElement, info, caseTeacherNotes(id, true));
      expect(notes.mechanism, id).toMatch(/\S/);
      expect(notes.question, id).toMatch(/^¿.+\?$/);
      expect(el.textContent, id).toContain(notes.mechanism);
      expect(el.textContent, id).toContain(notes.question);
      const explanation = notes.trap === null ? notes.reference : notes.trap;
      expect(info.textContent, id).toContain(explanation);
      expect(el.textContent, id).not.toContain(explanation);
      expect(el.textContent + info.textContent, id).not.toMatch(/\b(?:casillas?|marca(?:r|da|do)?|selecciona(?:r|da|do)?)\b/i);
      expect(info.textContent, id).toContain('caso inicial');
      if (id === 'abdominal-hypertension') {
        expect(info.textContent).toContain('0–2');
        expect(info.textContent).toContain('sin comprimir el riñón ni su vena');
      } else if (id === 'cirrhosis-pulmonary-hypertension') {
        expect(info.textContent).toContain('excluye la porta y conserva la S invertida');
        expect(info.textContent).toContain('efecto ausente del modelo');
      }
    }
  });

  it('distingue el grado de los últimos 6 s del motor, la estimación docente y las medidas del alumno', () => {
    const rec = recordingGl({ width: 320, height: 240 });
    const { sim } = new SimulationSession(rec.canvas, 'abdominal-hypertension', fixtureInstalled(), true);
    const { ctx, store } = fakePanel(sim, true);
    const host = new FakeElement('div');
    const tab = new TeacherTab(ctx, host as unknown as HTMLElement);
    store.set({ tab: 'docente' });
    ctx.sync();
    for (let i = 0; i < 90; i++) sim.advance(0.1);
    tab.renderDebug();
    const text = findAll(host, (e) => e.classList.contains('debug'))[0].textContent;
    expect(text).toContain('últimos 6 s');
    expect(text).toContain('Grado C de referencia: 0 (motor)');
    expect(text).toContain('Con el contexto del caso, el proyecto estima C 0–2 y mVExUS 0–2');
    expect(text).toContain('«Resultado» usa solo las medidas del alumno');
  });

  it('las notas y su ayuda cambian con el paciente y ambas se borran al volver al alumno', () => {
    const el = new FakeElement('div');
    const info = document.createTextNode('');
    renderCaseNotes(el as unknown as HTMLElement, info, caseTeacherNotes('abdominal-hypertension', true));
    const pia = CASE_TEACHING['abdominal-hypertension'];
    expect(el.children.map((c) => c.textContent)).toEqual([
      'Trampa · PIA alta con fallo derecho',
      'Contexto real: Presión intraabdominal alta',
      pia.mechanism,
      pia.question,
    ]);
    expect(info.textContent).toContain(pia.trap);
    renderCaseNotes(el as unknown as HTMLElement, info, caseTeacherNotes('af-moderate-congestion', true));
    const af = CASE_TEACHING['af-moderate-congestion'];
    expect(el.children.map((c) => c.textContent).slice(1)).toEqual(['Contexto real: Fibrilación auricular', af.mechanism, af.question]);
    expect(info.textContent).toContain('Caso de referencia, sin trampa.');
    expect(info.textContent).not.toContain(pia.trap);
    renderCaseNotes(el as unknown as HTMLElement, info, caseTeacherNotes('af-moderate-congestion', false));
    expect(el.childNodes).toHaveLength(0);
    expect(el.textContent).toBe('');
    expect(info.textContent).toBe('');
  });

  it('pulsar la PEEP ya pedida no es una intervención: ni la registra ni archiva las mediciones', () => {
    vi.useFakeTimers();
    try {
      const sim = fakeTeacherSim('normal-adult');
      const intervene = vi.fn(() => ({ kind: 'peep', cmH2O: 10, t0: 0 }));
      Object.assign(sim.physiology, { intervene });
      const { ctx } = fakePanel(sim, true);
      const host = new FakeElement('div');
      const tab = new TeacherTab(ctx, host as unknown as HTMLElement);
      const onIntervention = vi.fn(() => true);
      tab.onIntervention = onIntervention;
      ctx.sync();
      const peep = (v: string) => findAll(host, (e) => e.tagName === 'BUTTON' && e.textContent === v)[0];
      const status = () => findAll(host, (e) => e.getAttribute('role') === 'status')[0].textContent;
      expect(peep('0').getAttribute('aria-pressed')).toBe('true');
      peep('0').click();
      vi.advanceTimersByTime(60);
      expect(intervene).not.toHaveBeenCalled();
      expect(onIntervention).not.toHaveBeenCalled();
      expect(status()).toBe('Sin cambios: la PEEP pedida ya es de 0 cmH₂O.');
      peep('10').click();
      vi.advanceTimersByTime(60);
      expect(intervene).toHaveBeenCalledWith({ kind: 'peep', cmH2O: 10 });
      expect(onIntervention).toHaveBeenCalledTimes(1);
      expect(status()).toContain('Mediciones archivadas');
      // en la transición hacia 10, repetir «10» tampoco reinicia nada
      sim.physiology.circulation.state.peepTargetCmH2O = 10;
      ctx.sync();
      expect(peep('10').getAttribute('aria-pressed')).toBe('true');
      peep('10').click();
      expect(intervene).toHaveBeenCalledTimes(1);
      expect(onIntervention).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('al cambiar de caso borra las lecturas previas antes del siguiente cuadro docente', () => {
    const sim = fakeTeacherSim('abdominal-hypertension');
    const { ctx } = fakePanel(sim, true);
    const host = new FakeElement('div');
    const tab = new TeacherTab(ctx, host as unknown as HTMLElement);
    ctx.sync();
    const readings = findAll(host, (e) => e.classList.contains('debug') || e.classList.contains('readings'));
    expect(readings).toHaveLength(3);
    for (const el of readings) el.textContent = 'lectura anterior';
    sim.patient = { id: 'cirrhosis-pulmonary-hypertension' };
    tab.onSimulatorChanged();
    expect(host.textContent).toContain(CASE_TEACHING['cirrhosis-pulmonary-hypertension'].question);
    for (const el of readings) expect(el.textContent).toBe('');
  });

  it('al apagar el modo docente se vacían las notas y el estado del lazo, también en el DOM oculto', () => {
    const sim = fakeTeacherSim('abdominal-hypertension');
    const { ctx, store } = fakePanel(sim, true);
    const host = new FakeElement('div');
    const tab = new TeacherTab(ctx, host as unknown as HTMLElement);
    ctx.sync();
    const notes = () => findAll(host, (e) => e.classList.contains('case-notes'))[0].textContent;
    const loop = () => findAll(host, (e) => e.classList.contains('loop-state'))[0].textContent;
    const explanation = 'VCI comprimida: el cálculo literal de grado 0';
    expect(notes()).toContain(CASE_TEACHING['abdominal-hypertension'].question);
    expect(host.textContent).toContain(explanation);
    expect(loop()).toContain('14.0 mmHg · caso 14.0');
    // la verdad que pintó el bucle (`renderDebug`, que aquí no corre: necesita el simulador entero)
    const truth = findAll(host, (e) => e.classList.contains('debug'))[0];
    truth.textContent = 'VERDAD FISIOLÓGICA (últimos 6 s)';
    store.set({ debug: false });
    ctx.sync();
    expect(notes()).toBe('');
    expect(host.textContent).not.toContain(explanation);
    expect(truth.textContent).toBe('');
    // quedan los rótulos de las filas, sin ningún valor del caso
    expect(loop()).not.toMatch(/\d/);
    // tampoco al cambiar de caso en modo alumno (la pestaña ya cargada sigue recibiendo el aviso)
    sim.patient = { id: 'cirrhosis-pulmonary-hypertension' };
    tab.onSimulatorChanged();
    ctx.sync();
    expect(loop()).not.toMatch(/\d/);
    expect(notes()).toBe('');
    expect(host.textContent).not.toContain(explanation);
    expect(host.textContent).not.toContain('La porta subestima');
    // y al volver al modo docente, todo otra vez
    store.set({ debug: true });
    ctx.sync();
    expect(notes()).toContain(CASE_TEACHING['cirrhosis-pulmonary-hypertension'].question);
    expect(host.textContent).toContain('La porta subestima');
    expect(host.textContent).not.toContain(explanation);
    expect(loop()).toContain('caso 14.0');
  });
});
