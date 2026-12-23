import { blindCaseNames, caseVignette } from '../../app/blindMode';
import { errorLog } from '../../app/errorLog';
import { modeHasPw } from '../../app/equipment';
import { M_MAX_GAP_S } from '../../ultrasound/mmode';
import { ivcFromCalipers, ivcPixelInterval, ivcTruth, hasRespiratoryCycle, type IvcCollapse } from '../../vexus/ivcCollapse';
import type { MMark } from '../mModeView';
import type { AppState, MeasureTool } from '../../app/store';
import { CAPTURE_BEATS } from '../../doppler/spectral';
import type { MeasurementQuality } from '../../doppler/measureQuality';
import type { ObservedHepatic, ObservedPortal, ObservedRenal, SpectrumAnalysisCache } from '../../doppler/spectralMeasure';
import type * as CaptureMeasurements from '../../doppler/capture';
import type { PwAcquiredEquipment, PwPresentation } from '../../doppler/pwChain';
import type { ProtocolVessel } from '../../doppler/vesselIdentity';
import type { SpectralInterval } from '../../doppler/renalStasis';
import { captureOverlay, type CaptureOverlay, type PwReplay } from '../captureOverlay';
import { portalBeatSummary } from '../portalBeatSummary';
import { classifyModifiedVexus, classifyVexusC, type Territory, type VexusContext, type VexusResult } from '../../vexus/classification';
import { button, element, note, row } from '../controls';
import type { PanelContext } from './context';
import type { CineArchive } from '../../ultrasound/renderer';
import type { Simulator, EquipmentSettings } from '../../app/simulator';
import type { ProbePose } from '../../probe/probe';
import type { RespiratoryPattern } from '../../physiology/patientState';
import {
  CONTEXT_FLAGS,
  CONTEXT_LABELS,
  contextResultLines,
  excludedTerritories,
  gradeValueText,
  hepaticPeaksText,
  ivcDiameterText,
  patternText,
  portalText,
  portalPulsatilityText,
  renalText,
  rvsiText,
  resultStatusText,
  velocityText,
  unconfirmedVessel,
  type ContextFlag,
} from './vexusText';

interface AcquisitionContext {
  epoch: number;
  time: number;
  respiration: RespiratoryPattern;
  pose: ProbePose;
  equipment: EquipmentSettings;
}
type AcquisitionStamp = AcquisitionContext &
  ({ kind: 'image' } | { kind: 'pw'; revision: number; acquiredEquipment: PwAcquiredEquipment; presentation: PwPresentation });
type Stamps = Partial<Record<'ivc' | 'mmode' | 'hepatic' | 'portal' | 'renal', AcquisitionStamp>>;

export interface PreparedPw {
  readonly sim: Simulator;
  readonly observation: CaptureMeasurements.CaptureResult[ProtocolVessel];
  readonly overlay: CaptureOverlay;
  readonly stamp: Extract<AcquisitionStamp, { kind: 'pw' }>;
  readonly beats: readonly SpectralInterval[];
  readonly start: number;
  readonly replay: PwReplay;
}

export interface SavedPw {
  readonly sim: Simulator;
  readonly renderer: Simulator['renderer'];
  readonly label: string;
  readonly archive: CineArchive;
  readonly replay: PwReplay;
}

const PW_LABELS = { hepatic: 'Suprahepática', portal: 'Porta', renal: 'Vena interlobar' } as const;
const PW_LINKS = { hepatic: 'Ver toma suprahepática', portal: 'Ver toma de la porta', renal: 'Ver toma renal' } as const;

const OLD_SERIES = 'Imagen de la serie anterior: reanuda y adquiere una imagen nueva antes de medir.';
/** Aviso del calibrador que volvió a empezar: da por primero el punto pendiente, así que se retira cuando se suelta. */
const CALIPER_RESTARTED = 'La imagen cambió entre los dos puntos: este pasa a ser el primero. Marca las dos paredes en el mismo cuadro.';

function acquisitionStamp(sim: Simulator, image = false): AcquisitionStamp {
  const frame = image ? sim.renderer.displayedFrame : null;
  return structuredClone({
    kind: 'image',
    epoch: sim.acquisitionEpoch,
    time: frame?.t ?? sim.physiology.clock.t,
    respiration: sim.patient.respiratoryPattern,
    pose: frame?.anatomy.pose ?? sim.pose,
    equipment: { ...sim.equipment, ...(frame ? { bmode: frame.bmode, color: frame.color } : { pw: sim.pw }) },
  });
}

/**
 * Pestaña Resultado: contexto clínico del caso (viñeta y confusores que marca el alumno, decisión 82) y resultado.
 * Guarda las mediciones adquiridas y da a cada paso del examen la suya (`examResult`, decisión 534);
 * `clearMeasurements` las borra al cambiar de caso para no mezclar pacientes, y el contexto marcado se borra con el
 * caso. Con el calibrador armado, `captureCard` lo dice sobre la imagen.
 */
export class MeasureTab {
  #observations: typeof CaptureMeasurements | null = null;
  #spectrumCache?: SpectrumAnalysisCache;
  #observationLoad: Promise<void> | null = null;
  #loadFailed = false;
  /** Aviso del calibrador armado; el arranque lo pone sobre la imagen, donde se mide. */
  readonly captureCard = element('div');
  #resultEl!: HTMLElement;
  /**
   * Resumen del grado para los lectores de pantalla (`aria-live`): cambia al medir o al marcar un confusor. El arranque lo
   * pone en el examen, a la vista: dentro de los ajustes cerrados no se anunciaría.
   */
  readonly liveEl = element('div');
  /** Cava recién medida, por anunciar: nada más dice su diámetro (el del PW lo dice su línea). */
  #ivcNew = false;
  #examGrade = '';
  private lastHepatic: ObservedHepatic | null = null;
  private lastPortal: ObservedPortal | null = null;
  private lastRenal: ObservedRenal | null = null;
  #lastOverlay: CaptureOverlay | null = null;
  #savedPw: Partial<Record<ProtocolVessel, SavedPw>> = {};
  #presentedPwRevision = -1;
  #captureWait!: HTMLElement;
  #ivcCaliperMm: number | null = null;
  /** VCI en modo M (decisión 80): los puntos de los calibres y el resultado con la verdad de su ventana. */
  #mPoints: MMark[] = [];
  #ivcM: (IvcCollapse & { truth: IvcCollapse | null; pixels: [number, number]; respiratoryCycle: boolean }) | null = null;
  /** Confusores marcados por el alumno (decisión 82): empiezan sin marcar y se borran al cambiar de caso. */
  #context: VexusContext = {};
  /** Caso de la viñeta y del contexto marcado. */
  #caseId = '';
  #vignetteEl!: HTMLElement;
  #stamps: Stamps = {};
  #historyEl!: HTMLElement;
  #history: Array<{
    stamps: Stamps;
    hepatic: ObservedHepatic | null;
    portal: ObservedPortal | null;
    renal: ObservedRenal | null;
    ivcMm: number | null;
    ivcM: IvcCollapse | null;
    context: VexusContext;
  }> = [];
  #seriesNote = '';
  #reviewed = false;
  readonly #blind = blindCaseNames(globalThis.location?.search ?? '');
  #reviewButton!: HTMLButtonElement;
  #manualNotes: Partial<Record<ProtocolVessel, string>> = {};
  /**
   * La verdad del motor (decisión 80) solo con el modo docente, también en el DOM (decisión 82): el HTML del resultado y de
   * cada serie se guarda con ella y se pinta sin ella fuera de ese modo; `#shownDebug`, el modo con que se pintó.
   */
  #shownDebug = false;
  #painted: readonly [html: string, truth: string] = ['', ''];
  #historyViews: Array<[HTMLElement, readonly [string, string]]> = [];
  /** Mando que armó el calibrador con el teclado y el control al que pasó el foco. */
  #focusBack: [HTMLElement, HTMLElement] | null = null;
  #shownTool: MeasureTool = 'none';

  readonly #ctx: PanelContext;
  readonly #badge: HTMLElement;

  constructor(ctx: PanelContext, host: HTMLElement, badge: HTMLElement) {
    this.#ctx = ctx;
    this.#badge = badge;
    this.#build(host);
  }

  applyStore(st: AppState): void {
    if (modeHasPw(st.mode)) this.#loadObservations();
    if (st.tool !== this.#shownTool) {
      this.#shownTool = st.tool;
      this.#renderCapture();
    }
    // desarmada: el foco que sigue donde se medía, o que se perdió al ocultarse el aviso, vuelve a su mando
    const back = this.#focusBack;
    if (st.tool === 'none' && back) {
      this.#focusBack = null;
      const a = document.activeElement;
      if (!a || a === document.body || a === back[1] || this.captureCard.contains(a)) back[0].focus();
    }
    // calibres del modo M a medio poner: se descartan al cancelar la herramienta
    if (st.tool !== 'mmode' && this.#mPoints.length < 4) this.#mPoints = [];
    // el modo docente pone o quita la verdad del motor en el resultado y en las series archivadas
    if (st.debug !== this.#shownDebug) {
      this.renderResult();
      for (const [body, painted] of this.#historyViews) this.#paint(body, painted);
    }
  }

  /**
   * Borra toda medición adquirida (cambio de caso, intervención docente o «Borrar»): nunca se mezclan pacientes ni el
   * antes y el después de una intervención. Devuelve si había alguna.
   */
  clearMeasurements(): boolean {
    const had =
      this.#lastOverlay !== null ||
      this.lastHepatic !== null ||
      this.lastPortal !== null ||
      this.lastRenal !== null ||
      this.#ivcCaliperMm !== null ||
      this.#ivcM !== null ||
      this.#mPoints.length > 0;
    if (Object.keys(this.#savedPw).length) this.#ctx.onReviewPw?.(null);
    for (const saved of Object.values(this.#savedPw)) saved.renderer.releaseCineArchive(saved.archive);
    this.#savedPw = {};
    this.lastHepatic = null;
    this.lastPortal = null;
    this.lastRenal = null;
    this.#lastOverlay = null;
    this.#ivcCaliperMm = null;
    this.#ivcM = null;
    this.#mPoints = [];
    this.#stamps = {};
    this.#manualNotes = {};
    this.#closeReview();
    this.#ctx.sync();
    this.renderResult();
    return had;
  }

  /** Tras restaurar WebGL los handles del contexto anterior ya se liberaron. Conserva las medidas. */
  forgetPwCines(): void {
    if (!Object.keys(this.#savedPw).length) return;
    this.#savedPw = {};
    this.#seriesNote = 'Cine guardado perdido al recuperar la GPU.';
    this.renderResult();
  }

  /**
   * Otra respiración conserva lo medido (decisión 535), no los calibres sobre una franja M que empieza de nuevo ni la cava de la
   * apnea inspiratoria que termina, donde es más estrecha. Con presión positiva es al revés: ahí está su máximo y se queda.
   * Devuelve el aviso si con ello la cava queda sin medir.
   */
  onRespiration(): string {
    this.#mPoints = [];
    const measured = this.#ivcMaxMm !== null;
    if (this.#ctx.sim().patient.ventilation === 'spontaneous')
      for (const key of ['ivc', 'mmode'] as const)
        if (this.#stamps[key]?.respiration === 'apnea-inspiratory') {
          delete this.#stamps[key];
          if (key === 'ivc') this.#ivcCaliperMm = null;
          else this.#ivcM = null;
        }
    const notice = measured && this.#ivcMaxMm === null ? 'En apnea inspiratoria la cava mide menos: repítela.' : '';
    if (notice) this.#seriesNote = notice;
    this.renderResult();
    return notice;
  }

  /** Respirando, la imagen se congela en cualquier fase: manda el mayor de los diámetros medidos, en ella o en la franja M. */
  get #ivcMaxMm(): number | null {
    const image = this.#ivcCaliperMm,
      strip = this.#ivcM?.maxMm ?? null;
    return image === null || (strip !== null && strip > image) ? strip : image;
  }

  /** Historial de sesión: instantánea independiente de lo medido antes de una intervención, excluida del grado actual. */
  archiveMeasurements(): boolean {
    const result = this.#painted;
    const record = structuredClone({
      stamps: this.#stamps,
      hepatic: this.lastHepatic,
      portal: this.lastPortal,
      renal: this.lastRenal,
      ivcMm: this.#ivcCaliperMm,
      ivcM: this.#ivcM,
      context: this.#context,
    });
    const had = this.clearMeasurements();
    this.#seriesNote = 'Nueva serie: adquiere señal y repite las mediciones.';
    if (had) {
      this.#history.push(record);
      const entry = element('details');
      const title = element('summary');
      title.textContent = `Serie ${this.#history.length} · anterior a intervención · excluida del resultado actual`;
      const body = element('div');
      this.#paint(body, result);
      this.#historyViews.push([body, result]);
      const provenance = element('p');
      provenance.className = 'small';
      provenance.textContent = Object.entries(record.stamps)
        .map(([kind, s]) => `${kind}: ${s.time.toFixed(1)} s · ${s.respiration}`)
        .join(' / ');
      entry.append(title, provenance, body);
      this.#historyEl.appendChild(entry);
    }
    this.renderResult();
    return had;
  }

  /**
   * El simulador cambió (caso nuevo o «Reiniciar paciente»): se borran las mediciones; con otro caso, además, el
   * contexto marcado y la viñeta pasan a los suyos. Reiniciar el mismo paciente o intervenir no cambia su historia: lo
   * marcado sigue.
   */
  onSimulatorChanged(): void {
    // Un calibrador armado marcaría sobre la franja vacía del paciente nuevo.
    this.#ctx.store.set({ tool: 'none' });
    this.#history = [];
    this.#historyViews = [];
    this.#historyEl.innerHTML = '';
    this.#seriesNote = '';
    const id = this.#ctx.sim().patient.id;
    if (id !== this.#caseId) {
      this.#caseId = id;
      this.#context = {};
      this.#vignetteEl.textContent = caseVignette(id);
    }
    this.clearMeasurements(); // sincroniza las casillas y vuelve a pintar el resultado
  }

  /**
   * El calibre de la VCI medido. null no borra la medida anterior, que sigue hasta que otra la sustituye (repetir y
   * cancelar la conserva); con `frameChanged`, el calibrador volvió a empezar porque el cuadro cambió entre sus dos
   * puntos; sin él, el punto pendiente se soltó. Devuelve el aviso que falta sobre la imagen, o vacío.
   */
  setIvcCaliper(mm: number | null, frameChanged = false): string {
    const sim = this.#ctx.sim();
    if (mm !== null && sim.acquisitionFrameAfter !== null && (sim.renderer.displayedFrame?.n ?? 0) <= sim.acquisitionFrameAfter) {
      this.#seriesNote = OLD_SERIES;
      this.renderResult();
      return OLD_SERIES;
    }
    if (mm !== null) {
      this.#ivcCaliperMm = mm;
      this.#ivcNew = true;
      this.#stamps.ivc = acquisitionStamp(sim, true);
      this.#closeReview();
      this.#seriesNote = '';
    }
    // armado, lo dice su aviso; con ⌘/Ctrl+clic, el resultado y quien llama
    const armed = this.#ctx.store.get().tool !== 'none';
    if (frameChanged) {
      if (armed) this.#captureWait.textContent = CALIPER_RESTARTED;
      else this.#seriesNote = CALIPER_RESTARTED;
    } else if (mm === null && this.#seriesNote === CALIPER_RESTARTED) this.#seriesNote = '';
    this.renderResult();
    return frameChanged && !armed ? CALIPER_RESTARTED : '';
  }

  /** Trazado de la última captura sobre el espectro (null sin captura o tras borrar). */
  get captureOverlay(): CaptureOverlay | null {
    return this.#lastOverlay?.revision === this.#ctx.sim().pwChain.revision ? this.#lastOverlay : null;
  }

  syncAcquisition(): void {
    const revision = this.#ctx.sim().pwChain.revision;
    if (revision === this.#presentedPwRevision) return;
    this.#presentedPwRevision = revision;
    this.renderResult();
  }

  /** Calibres del modo M a la vista en la franja (los del último resultado o los que se están poniendo). */
  get mMarks(): readonly MMark[] {
    return this.#mPoints;
  }

  /**
   * Arma el calibrador de la cava: sobre la imagen o, en modo M, sobre su franja, que se congela en el mismo gesto. Con
   * `keyboard` (el teclado o un lector de pantalla) el foco pasa adonde se mide: la imagen, que se mide con sus flechas,
   * o el aviso. Con el ratón no se mueve: congelada, ← → siguen en el cine. Ya armado, empieza de nuevo: suelta los
   * puntos y su aviso.
   */
  arm(tool: 'caliper' | 'mmode', trigger: HTMLElement, keyboard: boolean): void {
    this.#ctx.cancelCaliper?.();
    if (tool === 'mmode') this.#mPoints = [];
    this.#ctx.store.set(tool === 'mmode' ? { tool, frozen: true } : { tool });
    this.#renderCapture();
    const to = keyboard ? (tool === 'caliper' && this.#ctx.measureImage) || this.captureCard.querySelector<HTMLElement>('button') : null;
    to?.focus();
    this.#focusBack = to ? [trigger, to] : null;
  }

  /** Lo medido en un paso del examen, vacío si no se midió; una captura rechazada no muestra patrón (el del ruido es «grave»). */
  examResult(step: Territory): string {
    if (step === 'ivc') {
      const m = this.#ivcM;
      const mm = this.#ivcMaxMm;
      if (mm === null) return '';
      return `${ivcDiameterText(mm, ',')} mm${m ? ` · ${m.respiratoryCycle ? `${m.ciPct.toFixed(0)} %` : 'sin ciclo respiratorio'}` : ''}`;
    }
    const m = step === 'hepatic' ? this.lastHepatic : step === 'portal' ? this.lastPortal : this.lastRenal;
    if (!m) return '';
    if (m.quality.issue) return 'no medible';
    if (m.kind === 'portal') return portalPulsatilityText(m.pulsatilityFraction, m.pulsatilityLowerBound);
    if (this.awaitingReview) return 'Guardada';
    return m.kind === 'hepatic' ? patternText(m.pattern) : renalText(m.pattern);
  }

  /** El grado de lo medido hasta ahora, para la lista del examen; vacío sin medidas. */
  get examGrade(): string {
    return this.#examGrade;
  }

  /**
   * Un punto sobre la franja M con la herramienta «VCI modo M» (decisión 80). Cada calibre son dos puntos en el
   * mismo instante (una vertical: pared anterior y posterior); un calibre de menos de 1 mm (dos clics en el mismo
   * sitio) se descarta. Con dos calibres se calcula la colapsabilidad y se compara con la verdad del motor en la
   * ventana que muestra la franja.
   */
  addMPoint(p: MMark, window: [number, number]): void {
    if (this.#ctx.store.get().tool !== 'mmode') return;
    const pts = this.#mPoints.length >= 4 ? [] : this.#mPoints;
    const k = pts.length;
    pts.push(k % 2 ? { ...p, t: pts[k - 1].t } : p);
    const d = (i: number) => Math.abs(pts[i + 1].r - pts[i].r);
    if (k % 2 && d(k - 1) < 1) pts.length = k - 1;
    this.#mPoints = pts;
    if (pts.length === 4) {
      const sim = this.#ctx.sim();
      const samples = sim.physiology.samples;
      const strip = sim.renderer.mStrip;
      // Solo el último tramo continuo adquirido: una línea recién cambiada o un hueco no hereda ciclos del motor.
      let last = strip.count - 1;
      while (last >= 0 && strip.time(last) > window[1]) last--;
      let first = last;
      while (first > 0 && strip.time(first) - strip.time(first - 1) <= M_MAX_GAP_S) first--;
      const from = last >= 0 ? Math.max(window[0], strip.time(first)) : Infinity;
      const to = last >= 0 ? strip.time(last) : -Infinity;
      const respiratoryCycle = hasRespiratoryCycle(samples, from, to);
      const truth = respiratoryCycle ? ivcTruth(samples, from, to) : null;
      const measured = ivcFromCalipers(d(0), d(2));
      this.#ivcM = {
        ...measured,
        truth,
        respiratoryCycle,
        pixels: ivcPixelInterval(measured.maxMm, measured.minMm, Math.max(...pts.map((p) => p.pixelMm ?? 0))),
      };
      this.#ivcNew = true;
      this.#stamps.mmode = acquisitionStamp(sim);
      this.#closeReview();
      this.#seriesNote = '';
      this.#ctx.store.set({ tool: 'none' });
      this.renderResult();
    } else this.#renderCapture();
  }

  #build(p: HTMLElement): void {
    this.captureCard.className = 'measure-hint';
    this.captureCard.hidden = true;
    this.liveEl.className = 'sr-only';
    this.liveEl.setAttribute('aria-live', 'polite');
    this.#buildContext(p);
    const res = this.#ctx.section(p, 'Resultado');
    this.#reviewButton = button(row(res), 'Revisar intento', () => this.review()).el;
    this.#resultEl = element('div');
    this.#resultEl.className = 'result';
    this.#resultEl.tabIndex = -1;
    this.#resultEl.onclick = ({ target }) => {
      if (!(target instanceof HTMLButtonElement) || this.awaitingReview) return;
      const saved = this.#savedPw[target.dataset.reviewPw as ProtocolVessel];
      if (saved) this.#ctx.onReviewPw?.(saved, target);
    };
    res.appendChild(this.#resultEl);
    button(row(res), 'Borrar mediciones', () => {
      this.#ctx.store.set({ tool: 'none' });
      this.#ctx.cancelCaliper?.(); // también el punto de ⌘/Ctrl+clic, que no arma herramienta
      this.clearMeasurements();
    });
    this.#historyEl = element('div');
    this.#historyEl.className = 'measurement-history';
    res.appendChild(this.#historyEl);
    this.renderResult();
  }

  /**
   * «Contexto clínico» (decisión 82): la viñeta del caso, que ve también el alumno, y una casilla por confusor. Lo
   * marcado entra en el grado (`classifyVexusC` con el contexto): un territorio poco fiable cuenta como no evaluado y
   * el resultado dice por qué.
   */
  #buildContext(parent: HTMLElement): void {
    const sec = this.#ctx.section(parent, 'Contexto clínico', {
      info:
        'Marca los confusores del paciente. Cada uno deja sin evaluar solo el hallazgo que puede falsear, y el grado pasa a ' +
        'intervalo: la ERC avanzada o la diálisis, un riñón grave; el deportista, una porta grave; la cirrosis, la porta ' +
        'siempre y la suprahepática si no está invertida. La FA, la falta de ECG y la ventilación con presión positiva solo ' +
        'avisan; con presión intraabdominal alta, una VCI < 20 mm no cierra el grado en 0. mVExUS: el grado sin el riñón ' +
        '(Martin 2025).',
    });
    this.#caseId = this.#ctx.sim().patient.id;
    this.#vignetteEl = element('p');
    this.#vignetteEl.className = 'vignette';
    this.#vignetteEl.textContent = caseVignette(this.#caseId);
    sec.appendChild(this.#vignetteEl);
    const group = element('fieldset');
    group.className = 'checks';
    const legend = element('legend');
    legend.textContent = 'Confusores del paciente';
    group.appendChild(legend);
    for (const flag of CONTEXT_FLAGS) {
      const label = element('label');
      const box = element('input');
      box.type = 'checkbox';
      box.addEventListener('change', () => this.#setContextFlag(flag, box.checked));
      label.append(box, document.createTextNode(CONTEXT_LABELS[flag]));
      group.appendChild(label);
      this.#ctx.track({ sync: () => (box.checked = this.#context[flag] === true) });
    }
    sec.appendChild(group);
  }

  #setContextFlag(flag: ContextFlag, on: boolean): void {
    const next = { ...this.#context };
    if (on) next[flag] = true;
    else delete next[flag];
    this.#context = next;
    this.renderResult();
  }

  #renderCapture(): void {
    const { tool } = this.#ctx.store.get();
    this.captureCard.hidden = tool === 'none';
    this.captureCard.replaceChildren();
    if (tool === 'none') return;
    this.#captureWait = note(
      this.captureCard,
      tool === 'caliper'
        ? 'Marca las dos paredes de la cava cuando es más ancha, perpendicular a su eje. Con teclado, flechas e Intro.'
        : `Marca las dos paredes de la cava en el tramo más ancho y en el más estrecho. Calibre ${(this.#mPoints.length >> 1) + 1}/2, punto ${(this.#mPoints.length % 2) + 1}/2.`,
    );
    this.#captureWait.setAttribute('role', 'status');
    button(this.captureCard, 'Cancelar (Esc)', () => this.#ctx.store.set({ tool: 'none' }));
  }

  /** Se prepara al armar PW; la captura sigue siendo síncrona sobre el espectro del clic, sin carrera de paciente/equipo. */
  #loadObservations(): void {
    if (this.#observationLoad) return;
    this.#observationLoad = import('../../doppler/capture')
      .then((m) => {
        this.#observations = m;
      })
      .catch((e: unknown) => {
        this.#loadFailed = true;
        errorLog.report('ui', e);
      });
  }

  get awaitingReview(): boolean {
    return this.#blind && !this.#ctx.store.get().debug && !this.#reviewed;
  }

  #closeReview(): void {
    if (!this.#reviewed) return;
    this.#reviewed = false;
    for (const [body, painted] of this.#historyViews) this.#paint(body, painted);
  }

  review(): void {
    this.#reviewed = true;
    this.#ctx.store.set({ tool: 'none' });
    this.renderResult();
    for (const [body, painted] of this.#historyViews) this.#paint(body, painted);
    this.showResult();
  }

  /** Abre el resultado completo y le da el foco: en una pantalla estrecha queda bajo la imagen y hay que llegar a él. */
  showResult(): void {
    this.#ctx.store.set({ tab: 'medir', settings: true });
    this.#resultEl.focus();
  }

  pwQuality(quality: MeasurementQuality): string {
    if (this.#blind && !this.#ctx.store.get().debug && unconfirmedVessel(quality))
      return 'La muestra no es adecuada. En apnea, recoloca la puerta y repite.';
    return this.#observations?.qualityText(quality) ?? 'No se pudo verificar la calidad de la toma.';
  }

  observePw(kind: ProtocolVessel, after: number, end: number) {
    if (!this.#observations) return this.#loadFailed ? 'Medición no disponible. Recarga la aplicación.' : 'Preparando medición…';
    const sim = this.#ctx.sim();
    const source = sim.pwChain.readCapture(after);
    if (source.kind === 'waiting') {
      return source.reason === 'samples'
        ? 'Adquiere señal nueva antes de capturar. Si está congelada, reanuda el PW.'
        : 'Estabilizando señal nueva. Espera antes de capturar.';
    }
    const display = { angleCorrectionRad: sim.pw.angleCorrection, invert: sim.pw.invert };
    const acquired = end < sim.physiology.clock.t ? { ...source, columns: source.columns.filter(({ t }) => t <= end) } : source;
    this.#spectrumCache ??= { smooth: new WeakMap(), noise: new WeakMap() };
    const observation = this.#observations.captureProtocolVessel(
      kind,
      acquired,
      sim.physiology.rhythm,
      end,
      display,
      sim.gateTrack,
      this.#spectrumCache,
    );
    // sin un latido completo de señal nueva no hay captura: como la espera, conserva la medición guardada (decisión 292)
    if (!observation)
      return 'Adquiere señal nueva: aún no hay un latido completo. Espera 4 latidos con la puerta quieta; si está congelada, reanuda el PW.';
    return { observation, source, display };
  }

  preparePw(kind: ProtocolVessel, after = -Infinity, end = this.#ctx.sim().physiology.clock.t): PreparedPw | string {
    const observed = this.observePw(kind, after, end);
    if (typeof observed === 'string') return observed;
    const { source, display } = observed;
    let { observation } = observed;
    const sim = this.#ctx.sim();
    const span = sim.pwChain.captureSpan(after, end);
    const beats = span
      ? sim.physiology.rhythm
          .beatsBetween(...span)
          .slice(-CAPTURE_BEATS)
          .map(({ tR, rr }) => [tR, tR + rr] as const)
      : [];
    if (observation.kind === 'renal') {
      const { fftSize, prfHz } = source.acquiredEquipment;
      const rvsi = this.#observations!.automaticRenalStasis(
        observation,
        sim.gateTrack,
        fftSize / prfHz,
        sim.physiology.rhythm.beatsBetween(end - 12, end),
        sim.patient.rhythm === 'atrial-fibrillation',
      );
      observation = { ...observation, rvsi };
    }
    const start = span?.[0] ?? source.columns[0].t;
    const overlay = captureOverlay(
      observation,
      { ...source.acquiredEquipment, ...display },
      source.acquiredEquipment.prfHz,
      source.revision,
    );
    return {
      sim,
      observation,
      beats,
      start,
      replay: {
        end,
        pw: sim.pw,
        fftSize: source.acquiredEquipment.fftSize,
        hop: sim.spectral.hop,
        baseline: sim.pwDisplayBaseline,
        nyquist: sim.pwNyquistCms(),
        columns: source.columns.filter(({ t }) => t >= start && t <= end),
        ecg: sim.physiology.samples.filter(({ t }) => t >= start && t <= end),
        overlay,
        stasis: observation.kind === 'renal' && observation.rvsi && !('issue' in observation.rvsi) ? observation.rvsi.cycles : null,
      },
      stamp: {
        ...acquisitionStamp(sim),
        time: end,
        kind: 'pw',
        revision: source.revision,
        acquiredEquipment: source.acquiredEquipment,
        presentation: display,
      },
      overlay,
    };
  }

  savePw(draft: PreparedPw, manual?: string): boolean {
    const { sim, observation: m, stamp, overlay } = draft;
    if (sim !== this.#ctx.sim() || sim.acquisitionEpoch !== stamp.epoch || sim.pwChain.revision !== stamp.revision) return false;
    if (m.kind === 'hepatic') this.lastHepatic = m;
    else if (m.kind === 'portal') this.lastPortal = m;
    else this.lastRenal = m;
    this.#stamps[m.kind] = stamp;
    if (manual) this.#manualNotes[m.kind] = manual;
    else delete this.#manualNotes[m.kind];
    this.#seriesNote = '';
    const previous = this.#savedPw[m.kind];
    if (previous) {
      previous.renderer.releaseCineArchive(previous.archive);
      delete this.#savedPw[m.kind];
    }
    if (!m.quality.issue) {
      try {
        const renderer = sim.renderer;
        const archive = renderer.archiveCine(draft.start, stamp.time, draft.replay.pw);
        if (archive) this.#savedPw[m.kind] = { sim, renderer, label: PW_LABELS[m.kind], archive, replay: draft.replay };
        else this.#seriesNote = 'Medida guardada sin cuadros del cine.';
      } catch (e) {
        errorLog.report('ui', e);
        this.#seriesNote = 'Medida guardada. No se pudo guardar el cine.';
      }
    }
    this.#closeReview();
    this.#lastOverlay = overlay;
    this.#ctx.store.set({ tool: 'none' });
    this.renderResult();
    this.#ctx.onCapture?.();
    return true;
  }

  #paint(el: HTMLElement, [html, truth]: readonly [string, string]): void {
    if (this.awaitingReview) el.textContent = 'La interpretación está disponible al revisar el intento.';
    else el.innerHTML = this.#shownDebug ? html : html.replace(truth, '');
  }

  renderResult(): void {
    if (!this.#resultEl) return;
    // una captura sin calidad no entra en el grado («no medible» nunca es normal)
    const usable = <T extends { quality: { issue: unknown } }>(m: T | null) => (m && m.quality.issue === null ? m : null);
    const h = usable(this.lastHepatic);
    const p = usable(this.lastPortal);
    const k = usable(this.lastRenal);
    const renalHint =
      k?.pattern === 'indeterminate'
        ? 'Prueba a bajar el filtro de pared. Reduce la escala PW si la onda D cabe completa y sin plegamiento. Vuelve a capturar.'
        : '';
    const ivcMax = this.#ivcMaxMm;
    // el contexto marcado entra en el grado: un territorio poco fiable cuenta como no evaluado (decisión 82)
    const veins = {
      ivcMaxDiameterMm: ivcMax,
      hepatic: h ? h.pattern : 'not-assessed',
      portalPulsatilityFraction: p ? p.pulsatilityFraction : null,
    } as const;
    const res: VexusResult = classifyVexusC({ ...veins, renal: k ? k.pattern : 'not-assessed' }, this.#context);
    const literal = classifyVexusC({ ...veins, renal: k ? k.pattern : 'not-assessed' });
    const modified = classifyModifiedVexus(veins, this.#context);
    const excluded = excludedTerritories(res);
    // una línea por territorio, marcada si el contexto la vuelve poco fiable
    const line = (t: Territory, inner: string) => {
      const stamp = this.#stamps[t];
      const previous = stamp?.kind === 'pw' && stamp.revision !== this.#ctx.sim().pwChain.revision;
      const saved = this.#savedPw[t as ProtocolVessel];
      const link = saved
        ? ` <button type="button" class="secondary" data-review-pw="${t}" data-native-space>${PW_LINKS[t as ProtocolVessel]}</button>`
        : '';
      return `<div>${inner}${link}${excluded.has(t) ? ' <span class="small unreliable">· no fiable</span>' : ''}${previous ? ' <span class="small">· captura previa</span>' : ''}</div>`;
    };
    const rejected = (m: { quality: MeasurementQuality } | null, name: string) =>
      m && m.quality.issue ? `${name}: <b>${this.pwQuality(m.quality)}</b>` : null;
    const n = (h ? 1 : 0) + (p ? 1 : 0) + (k ? 1 : 0) + (this.#ivcCaliperMm !== null ? 1 : 0) + (this.#ivcM ? 1 : 0);
    const mM = this.#ivcM;
    const mm = (v: number) => ivcDiameterText(v, ',');
    const beatSummary = p ? portalBeatSummary(p) : '';
    const [hvS, hvD] = h ? hepaticPeaksText(h.sPeak, h.dPeak) : [];
    // la verdad del motor, como las demás, solo con el modo docente (la quita `#paint`)
    const mTruth = mM?.truth
      ? ` <span class="small">(verdad ${mm(mM.truth.maxMm)}/${mm(mM.truth.minMm)} mm → ${mM.truth.ciPct.toFixed(0)} %)</span>`
      : '';
    this.#badge.textContent = String(n);
    this.#badge.hidden = n === 0;
    this.#examGrade = !n ? '' : this.awaitingReview ? 'Revisar intento' : `VExUS ${gradeValueText(res)} · ${resultStatusText(res)}`;
    this.#reviewButton.hidden = !this.awaitingReview || !(n || this.#history.length || Object.keys(this.#context).length);
    const lines = [
      `<div class="small">Cálculo literal: VExUS ${gradeValueText(literal)} · ${resultStatusText(literal)}</div>`,
      '<div class="small">Interpretación contextual · adaptación local</div>',
      `<div class="grade">VExUS ${gradeValueText(res)} <span class="small">${resultStatusText(res)}</span></div>`,
      this.#seriesNote ? `<div class="small">${this.#seriesNote}</div>` : '',
      `<div>VCI: ${ivcMax !== null ? ivcDiameterText(ivcMax) + ' mm' : '—'} ${res.ivcDilated === null ? '' : res.ivcDilated ? '<span class="small">(≥ 20 mm: dilatada)</span>' : '<span class="small">(< 20 mm)</span>'}</div>`,
      mM
        ? !mM.respiratoryCycle
          ? '<div>VCI modo M: sin ciclo respiratorio completo. Sin apnea, reanuda y espera un ciclo; si no cabe, reduce el barrido.</div>'
          : `<div>VCI modo M: máx ${mm(mM.maxMm)} · mín ${mm(mM.minMm)} mm → ${this.#context.positivePressureVentilation ? 'variación respiratoria' : 'colapso'} <b>${mM.ciPct.toFixed(0)} %</b>${mTruth}<div class="small">Resolución: ${mM.pixels.map((v) => v.toFixed(1).replace('.', ',')).join('–')} %; excluye pared y error físico.</div></div>`
        : '',
      line(
        'hepatic',
        rejected(this.lastHepatic, 'VSH') ??
          (h
            ? `VSH: S ${hvS} · D ${hvD} · A ${velocityText(h.aPeak)} cm/s → <b>${patternText(h.pattern)}</b> <span class="small">(${h.beats} latidos)</span>`
            : 'VSH: —'),
      ),
      line(
        'portal',
        rejected(this.lastPortal, 'Porta') ??
          (p
            ? `Porta: ${velocityText(p.vMax)}/${velocityText(p.vMin)} cm/s → PF <b>${portalPulsatilityText(p.pulsatilityFraction, p.pulsatilityLowerBound)}</b> <span class="small">(${portalText(res.portalClass)}${res.portalNearThreshold ? ', próximo al umbral' : ''}${p.pulsatilityLowerBound ? '; el valle cae en el filtro de pared: la PF real es mayor' : ''})${beatSummary ? ` · ${beatSummary}` : ''}. Sentido dominante; confirma la dirección anatómica.</span>`
            : 'Porta: —'),
      ),
      line(
        'renal',
        rejected(this.lastRenal, 'Renal') ??
          (k
            ? `Renal: máx. sist. ${velocityText(k.sPeak)} · diást. ${velocityText(k.dPeak)} · mín ${velocityText(k.vMin)} cm/s → <b>${renalText(k.pattern)}</b> <span class="small">(${k.beats} latidos)${k.rvsi ? ` · ${rvsiText(k.rvsi)}` : ''}</span>`
            : '<span class="small">Renal: no evaluado; el clasificador devuelve el intervalo compatible.</span>'),
      ),
      renalHint ? `<div class="small">${renalHint}</div>` : '',
      ...Object.values(this.#manualNotes).map((text) => `<div class="small">${text}</div>`),
      ...contextResultLines(res, modified),
    ];
    this.#shownDebug = this.#ctx.store.get().debug;
    this.#painted = [lines.join(''), mTruth]; // texto generado por el programa a partir de números
    this.#paint(this.#resultEl, this.#painted);
    // el lector de pantalla oye el grado nuevo al medir o al marcar un confusor, no cada repintado
    const summary = this.awaitingReview
      ? `${n} medidas guardadas. La interpretación está disponible al revisar el intento.`
      : `VExUS ${gradeValueText(res)}, ${resultStatusText(res)}${renalHint ? `. Fases renales no resolubles. ${renalHint}` : ''}`;
    if (this.#ivcNew || !this.liveEl.textContent.endsWith(summary))
      this.liveEl.textContent = (this.#ivcNew ? `Cava ${this.examResult('ivc')}. ` : '') + summary;
    this.#ivcNew = false;
    this.#ctx.sync();
  }
}
