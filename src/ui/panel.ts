import type { EquivalenceReport } from '../app/equivalenceCheck';
import { errorLog, errorMessage } from '../app/errorLog';
import type { Simulator } from '../app/simulator';
import type { AppState, ImagingMode, PanelTab, Store } from '../app/store';
import type { RespiratoryPattern } from '../physiology/patientState';
import { controlId, element, note, type Syncable } from './controls';
import { bindCollapsible } from './disclosure';
import { buildAcquireTab } from './panel/acquireTab';
import { modeHasColor, modeHasPw, toggleM, toggleMode, type EquipmentCommand } from '../app/equipment';
import type { PanelContext, SectionOptions } from './panel/context';
import { buildDopplerTab, type DopplerPanels } from './panel/dopplerTab';
import { MeasureTab } from './panel/measureTab';
import type { CaptureOverlay } from './captureOverlay';
import type { MMark } from './mModeView';
import type { TeacherTab } from './panel/teacherTab';

const ICONS: Record<PanelTab, string> = {
  adquirir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h4v6l3 4v4q-5 3-10 0v-4l3-4Z"/><path d="M12 3v6"/></svg>',
  doppler: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h4l3-7 4 14 3-7h6"/></svg>',
  medir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20 20 4"/><path d="M4 12v8h8"/><path d="M12 4h8v8"/></svg>',
  docente: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v6l4 9H5l4-9Z"/><path d="M8 15h8"/></svg>',
};
const LABELS: Record<PanelTab, string> = { adquirir: 'Adquirir', doppler: 'Doppler', medir: 'Resultado', docente: 'Docente' };
const TAB_ORDER: PanelTab[] = ['adquirir', 'doppler', 'medir', 'docente'];

/**
 * La pestaña sigue la intención del modo (botones y teclado): con Color o PW, «Doppler»; al volver a 2D o al modo
 * M (decisión 80), de «Doppler» a «Adquirir», donde están los mandos de la imagen (y los del modo M); cualquier otra
 * pestaña se queda.
 */
export function tabAfterMode(mode: ImagingMode, tab: PanelTab): PanelTab {
  return modeHasColor(mode) || modeHasPw(mode) ? 'doppler' : tab === 'doppler' ? 'adquirir' : tab;
}

/**
 * Los cuatro modos, con su botón o su tecla: 2D apaga todo; Color y PW alternan su función y conservan la otra (tríplex, decisión 66);
 * M, el modo M (80).
 */
export function pressMode(store: Store, key: 'B' | 'M' | 'color' | 'pw', patch?: Partial<AppState>): void {
  const st = store.get();
  const mode = key === 'B' ? 'B' : key === 'M' ? toggleM(st.mode) : toggleMode(st.mode, key);
  store.set({ mode, tab: tabAfterMode(mode, st.tab), ...patch });
}

/**
 * Cajón de ajustes por pestañas (guía §16–§17), cerrado al empezar (decisión 534): cada control actúa en su etapa
 * física; la pestaña sigue la intención (activar Color o PW lleva a Doppler). Esta
 * clase solo compone las pestañas (`./panel/*`) y reparte el estado de UI. Cada
 * pestaña se ordena en secciones plegables: lo básico arriba y abierto, lo avanzado
 * plegado, y las explicaciones largas detrás del ⓘ de la sección.
 */
export class ControlPanel implements PanelContext {
  onCapture?: () => void;
  /** Aviso que se ve sobre la imagen, también con Ajustes cerrado. */
  onNotice?: (text: string) => void;
  onReviewPw?: PanelContext['onReviewPw'];
  measureImage?: HTMLElement;
  cancelCaliper?: () => void;
  #syncables: Syncable[] = [];
  #tabs = new Map<PanelTab, HTMLButtonElement>();
  #panels = new Map<PanelTab, HTMLElement>();
  #doppler: DopplerPanels;
  #mSection: HTMLElement;
  #measure: MeasureTab;
  /** La pestaña Docente se carga la primera vez que se activa el modo docente (`loadTeacher`): el alumno no la descarga. */
  #teacher: TeacherTab | null = null;
  #teacherLoad: Promise<void> | null = null;
  #exportDiagnostics: (() => void) | null = null;
  #resetPatient: (() => unknown) | null = null;
  #equivalence: EquivalenceReport | null = null;
  set onExportDiagnostics(f: () => void) {
    this.#exportDiagnostics = f;
    if (this.#teacher) this.#teacher.onExportDiagnostics = f;
  }
  set onResetPatient(f: () => unknown) {
    this.#resetPatient = f;
    if (this.#teacher) this.#teacher.onResetPatient = f;
  }

  constructor(
    root: HTMLElement,
    readonly sim: () => Simulator,
    readonly store: Store,
    readonly dispatch: (cmd: EquipmentCommand) => void,
    readonly setPose: Simulator['setPose'],
  ) {
    root.innerHTML = '';
    const bar = element('div');
    bar.className = 'console-tabs';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Consola');
    const scroll = element('div');
    scroll.className = 'console-scroll';
    root.append(bar, scroll);
    for (const id of TAB_ORDER) {
      const b = element('button');
      b.type = 'button';
      b.className = 'tab';
      b.id = `tab-${id}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', `tabpanel-${id}`);
      b.innerHTML = `${ICONS[id]}<span>${LABELS[id]}</span>`; // iconos estáticos del programa
      b.addEventListener('click', () => this.store.set({ tab: id }));
      bar.appendChild(b);
      this.#tabs.set(id, b);
      const p = element('div');
      p.className = 'tab-panel';
      p.id = `tabpanel-${id}`;
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', b.id);
      p.hidden = true;
      scroll.appendChild(p);
      this.#panels.set(id, p);
    }
    const badge = element('span');
    badge.className = 'tab-badge';
    badge.hidden = true;
    this.#tabs.get('medir')!.appendChild(badge);

    // Esc descarta el ⓘ que se esté viendo (WCAG 1.4.13) y, si había uno, no sigue hasta los atajos
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const shown = [...root.querySelectorAll<HTMLElement>('.info')].filter(
        (i) =>
          !i.classList.contains('dismissed') &&
          (i.classList.contains('show') || i.matches(':hover, :focus-visible') || !!i.nextElementSibling?.matches(':hover')),
      );
      for (const i of shown) {
        i.classList.remove('show');
        i.classList.add('dismissed');
      }
      if (shown.length) e.stopPropagation();
    });

    this.#mSection = buildAcquireTab(this, this.#panels.get('adquirir')!);
    this.#doppler = buildDopplerTab(this, this.#panels.get('doppler')!);
    this.#measure = new MeasureTab(this, this.#panels.get('medir')!, badge);
    this.#applyStore(store.get());
    store.subscribe((st) => this.#applyStore(st));
  }

  #applyStore(st: AppState): void {
    for (const [id, b] of this.#tabs) {
      b.classList.toggle('active', id === st.tab);
      b.setAttribute('aria-selected', String(id === st.tab));
    }
    for (const [id, p] of this.#panels) p.hidden = id !== st.tab;
    this.#tabs.get('docente')!.hidden = !st.debug;
    if (st.debug) void this.#loadTeacher();
    this.#doppler.empty.hidden = modeHasColor(st.mode) || modeHasPw(st.mode);
    this.#doppler.color.hidden = !modeHasColor(st.mode);
    this.#doppler.pw.hidden = !modeHasPw(st.mode);
    this.#mSection.hidden = st.mode !== 'M';
    this.#measure.applyStore(st);
    this.sync();
  }

  sync(): void {
    this.#measure?.syncAcquisition();
    for (const s of this.#syncables) s.sync();
  }

  /**
   * Carga la pestaña Docente (verdad fisiológica, intervenciones y diagnóstico) en su propio chunk, una sola vez. Solo
   * se ve en modo docente, así que el alumno no descarga su código. Si la carga falla, lo dice en la pestaña y en el
   * registro de errores.
   */
  #loadTeacher(): Promise<void> {
    this.#teacherLoad ??= import('./panel/teacherTab')
      .then(({ TeacherTab }) => {
        const t = new TeacherTab(this, this.#panels.get('docente')!);
        // una intervención cambia al paciente: las mediciones de antes no entran en el grado de después
        t.onIntervention = () => this.onIntervention();
        if (this.#exportDiagnostics) t.onExportDiagnostics = this.#exportDiagnostics;
        if (this.#resetPatient) t.onResetPatient = this.#resetPatient;
        t.equivalence = this.#equivalence;
        this.#teacher = t;
        this.sync();
      })
      .catch((e: unknown) => {
        errorLog.report('ui', e);
        note(this.#panels.get('docente')!, `No se pudo cargar la pestaña Docente: ${errorMessage(e)}`).setAttribute('role', 'alert');
      });
    return this.#teacherLoad;
  }

  /**
   * Borra las mediciones adquiridas y el aviso de la última intervención (cambio de caso o reinicio); con otro caso,
   * también el contexto clínico marcado, y la viñeta y las notas del docente pasan a las suyas (decisión 82).
   */
  onSimulatorChanged(): void {
    this.#measure.onSimulatorChanged();
    this.#teacher?.onSimulatorChanged();
  }

  onIntervention(): boolean {
    this.sim().beginAcquisitionEpoch();
    this.store.set({ tool: 'none' });
    const had = this.#measure.archiveMeasurements();
    this.onCapture?.();
    return had;
  }

  /**
   * Otra respiración es otra adquisición: el espectro y la franja M empiezan de nuevo y, si estaba congelada, la imagen se
   * reanuda. Lo ya medido se conserva: es el mismo paciente, y la cava se mide respirando y el Doppler en apnea (decisión 535).
   */
  setRespiration(pattern: RespiratoryPattern): void {
    const s = this.sim();
    if (s.patient.respiratoryPattern === pattern) return;
    s.patient.respiratoryPattern = pattern;
    s.beginAcquisitionEpoch();
    const notice = this.#measure.onRespiration();
    if (notice) this.onNotice?.(notice);
    this.store.set({ tool: 'none', frozen: false });
    // Actualiza rótulos y espectro en el mismo evento, sin esperar otro cuadro GPU.
    this.sync();
    this.onCapture?.();
  }

  setIvcCaliper(mm: number | null, frameChanged = false): string {
    return this.#measure.setIvcCaliper(mm, frameChanged);
  }

  /** Lo medido en la última captura PW, para el espectro (decisión 94). */
  get captureOverlay(): CaptureOverlay | null {
    return this.#measure.captureOverlay;
  }

  get measurements(): MeasureTab {
    return this.#measure;
  }

  /** Modo M (decisión 80): calibres a la vista en la franja y un punto nuevo sobre ella. */
  get mMarks(): readonly MMark[] {
    return this.#measure.mMarks;
  }

  addMPoint(p: MMark, window: [number, number]): void {
    this.#measure.addMPoint(p, window);
  }

  renderResult(): void {
    this.#measure.renderResult();
  }

  renderDebug(): void {
    this.#teacher?.renderDebug();
  }

  renderVenous(): void {
    this.#teacher?.renderVenous();
  }

  get venousComparisonOpen(): boolean {
    return this.#teacher?.comparisonOpen ?? false;
  }

  setEquivalence(report: EquivalenceReport | null): void {
    this.#equivalence = report;
    if (this.#teacher) this.#teacher.equivalence = report;
  }

  track<T extends Syncable>(s: T): T {
    this.#syncables.push(s);
    return s;
  }

  section(parent: HTMLElement, title: string, opts: SectionOptions = {}): HTMLElement {
    const s = element('section');
    s.className = 'section';
    const head = element('div');
    head.className = 'section-head';
    // patrón acordeón: el encabezado contiene el botón que pliega (un botón no admite un encabezado dentro)
    const h = element('h3');
    h.className = 'section-title';
    const toggle = element('button');
    toggle.type = 'button';
    toggle.className = 'section-toggle';
    const chevron = element('span');
    chevron.className = 'chevron';
    chevron.setAttribute('aria-hidden', 'true');
    toggle.append(chevron, title);
    h.appendChild(toggle);
    head.appendChild(h);
    if (opts.info) head.append(...infoTip(title, opts.info));
    const body = element('div');
    body.className = 'section-body';
    body.id = controlId(`seccion-${title}`);
    toggle.setAttribute('aria-controls', body.id);
    s.append(head, body);
    parent.appendChild(s);
    bindCollapsible(toggle, s, !opts.collapsed);
    return body;
  }

  segmented<T extends string>(parent: HTMLElement, options: Array<[T, string]>, get: () => T, set: (v: T) => void): HTMLElement {
    const seg = element('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    const buttons: HTMLButtonElement[] = [];
    for (const [v, label] of options) {
      const b = element('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => {
        set(v);
        this.sync();
      });
      seg.appendChild(b);
      buttons.push(b);
    }
    parent.appendChild(seg);
    this.track({
      sync: () =>
        buttons.forEach((b, i) => {
          const on = options[i][0] === get();
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', String(on));
        }),
    });
    return seg;
  }
}

/**
 * ⓘ con la explicación larga de una sección: el texto se ve al pasar el ratón o con el foco (teclado) y un
 * clic lo fija hasta perder el foco (pantallas táctiles). Es la descripción accesible del botón
 * (`aria-describedby`); el nombre queda corto, «Ayuda: <sección>».
 */
function infoTip(title: string, text: string): [HTMLButtonElement, HTMLElement] {
  const tip = element('div');
  tip.className = 'tip';
  tip.id = controlId(`ayuda-${title}`);
  tip.setAttribute('role', 'tooltip');
  tip.textContent = text;
  const b = element('button');
  b.type = 'button';
  b.className = 'info';
  b.textContent = 'i';
  b.setAttribute('aria-label', `Ayuda: ${title}`);
  b.setAttribute('aria-describedby', tip.id);
  b.addEventListener('click', () => {
    b.classList.remove('dismissed');
    b.classList.toggle('show');
  });
  b.addEventListener('blur', () => b.classList.remove('show', 'dismissed'));
  b.addEventListener('pointerenter', () => b.classList.remove('dismissed'));
  return [b, tip];
}
