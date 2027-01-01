import { portalBeatSummary } from '../portalBeatSummary';
import { controlsById, setUnavailable, syncText } from '../controls';
import { dopplerScaleBounds, dopplerScaleCommand, windowPwPrfHz } from '../../app/dopplerScale';
import { EQUIPMENT_LIMITS, type EquipmentCommand } from '../../app/equipment';
import { clamp } from '../../core/vec3';
import { autoScaleFactor } from '../../doppler/autoBaseline';
import { errorLog } from '../../app/errorLog';
import type { Simulator } from '../../app/simulator';
import type { Store } from '../../app/store';
import type { MeasurementQuality } from '../../doppler/measureQuality';
import { unsteady } from '../../doppler/qualityIssue';
import { CAPTURE_BEATS, WALL_SETTLE_S } from '../../doppler/spectral';
import type { AutomaticRenalStasis, RenalStasisCycle, SpectralInterval } from '../../doppler/renalStasis';
import type { ProtocolVessel } from '../../doppler/vesselIdentity';
import type { Territory } from '../../vexus/classification';
import { portalPulsatilityText, rvsiPercentText, rvsiText, unconfirmedVessel, velocityText } from './vexusText';
import type { MeasureTab, PreparedPw } from './measureTab';
import type { CaliperLayer } from '../spectralCalipers';
import type { SpectralEditor } from './spectralEditor';

/** Lo que dura en pantalla el motivo de una toma rechazada en vivo, salvo que antes se mueva la puerta. */
const REFUSAL_SECONDS = 4;

function acquiredBeatsText(count: number): string {
  return `${count}/${CAPTURE_BEATS} latidos`;
}

function usableBeatsText(q: MeasurementQuality): string {
  return `${q.validBeats}/${q.beats} válidos`;
}

/**
 * Captura PW en una línea bajo la imagen: qué falta y lo medido. La toma el botón «Medir» de la barra: si vale, congela y queda
 * guardada; si no, la imagen sigue viva y la línea dice qué corregir hasta que se mueve la puerta (decisión 540). Si el paciente
 * respira, «Medir» le pide la apnea y la toma llega sola en cuanto vale (decisión 544). El vaso lo fija el paso del examen y se
 * puede cambiar en Ajustes › Doppler.
 */
export class SpectralConsole {
  #draft: PreparedPw | null = null;
  #scope: unknown[] = [];
  #after = -Infinity;
  /** Serie en la que falta la toma que «Medir» pidió en apnea; 0, ninguna. */
  #waiting = 0;
  /** Los últimos latidos ya dan una toma completa y válida. */
  #ready = false;
  #span: SpectralInterval | null = null;
  #liveBeat = -Infinity;
  #liveMessage: [text: string, hideProgress: boolean] | null = null;
  #message = '';
  #editor: SpectralEditor | null = null;
  #editorFailure = '';
  #rvsi: Extract<AutomaticRenalStasis, { beats: number }> | null = null;
  #rvsiOpen = false;
  #savedMarks: CaliperLayer | null = null;
  #target: HTMLSelectElement;
  #progress: HTMLElement;
  #placement: HTMLOutputElement;
  #expand: HTMLButtonElement;
  #save: HTMLButtonElement;
  #repeat: HTMLButtonElement;
  #review: HTMLButtonElement;
  #manual: HTMLButtonElement;
  #status: HTMLOutputElement;
  #rvsiDetail: HTMLButtonElement;
  #rvsiSpan: HTMLOutputElement;

  constructor(
    private readonly capture: HTMLButtonElement,
    private readonly sim: () => Simulator,
    private readonly store: Store,
    private readonly measurements: MeasureTab,
    private readonly dispatch: (command: EquipmentCommand) => void,
    private readonly displayedTime: () => number,
    private readonly redraw: () => void,
    private readonly holdBreath: () => void,
    private readonly createEditor: () => Promise<SpectralEditor>,
  ) {
    const find = controlsById(document.body, 'pw-');
    this.#target = find('target');
    this.#progress = find('progress');
    this.#placement = find('placement');
    this.#expand = find('spectrum-size');
    this.#save = find('save');
    this.#repeat = find('repeat');
    this.#review = find('review');
    this.#manual = find('manual-toggle');
    this.#status = find('review-status');
    this.#rvsiDetail = find('rvsi-detail');
    this.#rvsiSpan = find('rvsi-span');
    this.#rvsiDetail.onclick = () => {
      this.#rvsiOpen = !this.#rvsiOpen;
      if (this.#rvsiOpen) this.#editor?.reset();
      this.sync();
      this.redraw();
    };
    this.#target.onchange = () => {
      this.#clear();
      this.sync();
    };
    this.#expand.onclick = () => {
      this.#expand.ariaPressed = String(this.#expand.ariaPressed !== 'true');
      this.redraw();
    };
    this.#manual.onclick = () => void this.#toggleEditor();
    this.#save.onclick = () => {
      this.#store();
      this.sync();
      this.redraw();
    };
    this.#repeat.onclick = (e) => {
      this.#clear();
      this.#after = this.sim().physiology.clock.t;
      this.#expand.ariaPressed = 'false';
      this.store.set({ frozen: false });
      this.redraw();
      // Con el ratón, Espacio debe seguir congelando: solo el teclado (`detail` 0) lleva el foco a «Medir». Aún sin latidos se queda
      // en `aria-disabled` y sirve en cuanto haya señal.
      if (e.detail) return;
      this.capture.disabled = false;
      this.capture.focus();
    };
    this.#review.onclick = () => {
      this.measurements.review();
      this.sync();
    };
  }

  /** El paso del examen fija el vaso que se mide; la cava no se mide con PW. */
  selectStep(step: Territory): void {
    this.#target.value = step === 'ivc' ? '' : step;
    this.#clear();
    this.sync();
  }

  get overlay(): PreparedPw['overlay'] | null {
    return this.#draft?.overlay ?? null;
  }

  get stasis(): readonly RenalStasisCycle[] | null {
    return this.#rvsiOpen ? (this.#rvsi?.cycles ?? null) : null;
  }

  get calipers(): CaliperLayer | null {
    return this.#editor?.layer ?? this.#savedMarks;
  }

  refreshPresentation(): void {
    this.#editor?.refreshPresentation();
  }

  #clear(): void {
    this.#editor?.reset();
    this.#draft = null;
    this.#message = '';
    this.#editorFailure = '';
    this.#rvsi = null;
    this.#rvsiOpen = false;
    this.#savedMarks = null;
    this.#liveBeat = -Infinity;
    this.#liveMessage = null;
    this.#ready = false;
  }

  /** Dónde poner la puerta, con el gesto que la pone. La apnea la pide «Medir», salvo que se haya elegido la inspiratoria. */
  #aim(): string {
    const vein = this.#target.value === 'renal' ? 'el par arteria-vena' : 'la vena';
    const s = this.sim();
    return `${s.apnea || s.breathing ? 'Pulsa' : 'Pide apnea espiratoria y pulsa'} sobre ${vein}`;
  }

  #liveQuality(beat: number, end: number, count: number): void {
    const kind = this.#target.value as ProtocolVessel | '';
    if (!kind || beat <= this.#liveBeat) return;
    this.#liveBeat = beat;
    const s = this.sim();
    const scale = Math.round(s.pwNyquistCms());
    /** La petición que lleva la escala hacia `target`; null si la profundidad no deja moverla. */
    const rescale = (target: number) => {
      const command = dopplerScaleCommand(s.equipment, s.profile, 'pw', target);
      return command.type === 'pw' && command.patch.prfHz !== s.equipment.pw.prfHz ? command.patch : null;
    };
    if (s.pw.scaleAuto !== false) {
      // El encuadre también funciona cuando el componente venoso todavía no es medible. Las primeras columnas tras mover la puerta
      // aún contienen muestras del sitio anterior.
      const start = Math.max(this.#after + WALL_SETTLE_S, end - 3.5);
      const columns = s.spectral.columns.filter((c) => c.t >= start && c.t <= end && c.prfHz === s.pw.prfHz);
      const factor = autoScaleFactor(
        columns,
        s.pw.prfHz,
        s.pw.wallFilterHz,
        kind === 'renal' ? undefined : windowPwPrfHz(s.transducer.f0Doppler),
      );
      const [min, max] = dopplerScaleBounds('pw', s.pw.angleCorrection);
      const target = clamp(Math.round(scale * factor), min, max);
      // Un latido plegado basta para ampliar; reducir exige tres, por si falta el pico de alguno.
      const patch = target !== scale && (factor > 1 || count >= 3) ? rescale(target) : null;
      if (patch) {
        this.dispatch({ type: 'pw', patch: { ...patch, scaleAuto: true } });
        this.#liveMessage = null;
        return;
      }
    }
    const observed = this.measurements.observePw(kind, this.#after, end);
    if (typeof observed === 'string') {
      // Con los latidos completos, lo que falta es el análisis: se está descargando o no se pudo.
      if (this.#waiting && count === CAPTURE_BEATS) this.#liveMessage = [observed, false];
      return;
    }
    const { quality } = observed.observation;
    this.#ready = quality.beats === CAPTURE_BEATS && !quality.issue;
    if (unconfirmedVessel(quality)) {
      // Quien ya pidió medir lee el motivo completo, como al pulsar «Medir» en apnea.
      this.#liveMessage = this.#waiting ? [this.measurements.pwQuality(quality), true] : ['Revisa la puerta y la señal', false];
      return;
    }
    // Respirando, el vaso puede salir de la puerta y volver. Al pasar su borde también se ven velocidades nulas o plegadas.
    // Los latidos adquiridos siguen contando, pero solo una toma medible los presenta como utilizables.
    if (s.breathing && quality.issue !== 'few-beats') {
      this.#liveMessage = ['El paciente respira: pulsa «Medir»', false];
    } else if (unsteady(quality.issue)) {
      const signal = quality.issue === 'no-signal' ? 'Sin señal' : 'Señal inestable';
      this.#liveMessage = [`${signal} · Recoloca la puerta`, false];
    } else if (quality.issue === 'aliasing') {
      // En el tope físico, dejar al menos 15 mm tras la puerta completa al proponer un campo más corto (613).
      const far = s.pw.depthMm + s.pw.gateMm / 2;
      const cm = Math.ceil(Math.max(EQUIPMENT_LIMITS.depthMm.min, far + 15) / 10);
      const canShorten = cm * 10 < s.equipment.bmode.depthMm && scale < dopplerScaleBounds('pw', s.pw.angleCorrection)[1];
      const advice = rescale(scale + 1) ? 'Sube la escala PW' : canShorten ? `Prueba ${cm} cm de profundidad` : 'Prueba otro plano';
      this.#liveMessage = [`Plegado · ${advice}`, false];
    } else if (quality.issue === 'wall-filter') {
      this.#liveMessage = [quality.wallFilterLow ? 'Filtro ya bajo · Repite en apnea' : 'Baja el filtro de pared', false];
    } else if (!s.apnea && !s.breathing) {
      this.#liveMessage = ['Pide apnea espiratoria', false];
    } else if (this.#waiting || quality.issue === 'few-beats') {
      this.#liveMessage = [this.#waiting ? 'Midiendo en apnea' : 'Mantén la puerta fija', false];
    } else {
      this.#liveMessage = [`Listo · ${usableBeatsText(quality)}`, true];
    }
  }

  sync(measuring = false): void {
    const s = this.sim();
    const pw = s.pw;
    const st = this.store.get();
    const revision = s.pwChain.revision;
    const scope = [s, pw.enabled, s.acquisitionEpoch, revision, s.pose, pw.theta, pw.depthMm, pw.gateMm, s.bmode.focusMm];
    if (scope.some((value, i) => value !== this.#scope[i])) {
      const newSim = s !== this.#scope[0];
      const newSeries = newSim || s.acquisitionEpoch !== this.#scope[2];
      this.#scope = scope;
      // Otro simulador trae su propio reloj: el instante del anterior no le sirve, tampoco congelado.
      if (newSim) this.#after = -Infinity;
      else if (!st.frozen) this.#after = s.physiology.clock.t;
      // En congelado, los mandos de sonda/VExUS pertenecen a la próxima adquisición. Una revisión
      // preparada sigue siendo válida para su espectro hasta que cambien el equipo adquirido o la serie.
      if (!st.frozen || !pw.enabled || newSeries || (this.#draft && this.#draft.stamp.revision !== s.pwChain.revision)) this.#clear();
    }
    // Pedida una maniobra, la toma empieza cuando el paciente termina de moverse hasta ella (decisión 536).
    const { cycling, volumeRate } = s.sample.resp;
    if (!st.frozen && ((!cycling && volumeRate) || this.#draft || this.#editor?.marks || this.#message)) {
      this.#after = s.physiology.clock.t;
      this.#clear();
    }
    const end = this.displayedTime();
    this.#span = pw.enabled && !this.#draft ? s.pwChain.captureSpan(this.#after, end) : null;
    const beats = this.#span && s.physiology.rhythm.beatsBetween(...this.#span);
    const n = beats ? Math.min(CAPTURE_BEATS, beats.length) : 0;
    if (!s.apnea || !pw.enabled || st.frozen || this.#waiting !== s.acquisitionEpoch) this.#waiting = 0;
    // Entre la guía y el clic puede llegar otro latido. Cambiar la PRF aquí borraría la toma
    // anunciada antes de que preparePw compruebe la señal actual (decisión 609).
    const taking = measuring && this.#ready && s.apnea;
    if (!st.frozen && beats?.length && !taking) {
      this.#liveQuality(beats.at(-1)!.tR, end, n);
      // Al cambiar la escala, el equipo ya llamó a sync() con la nueva toma. No volver a publicar la anterior.
      if (s.pwChain.revision !== revision) return;
    }
    const live = !st.frozen && n ? this.#liveMessage : null;
    syncText(
      this.#placement,
      live?.[0] ?? (!this.#target.value ? 'VCI en 2D o M · Elige otra vena para PW' : this.#waiting ? 'Midiendo en apnea' : this.#aim()),
    );
    if (!pw.enabled && this.#expand.ariaPressed === 'true') this.#expand.ariaPressed = 'false';
    this.#placement.hidden = st.frozen;
    syncText(this.#progress, acquiredBeatsText(n));
    this.#progress.hidden = !this.#target.value || !!(this.#draft || live?.[1]);
    this.#target.disabled = !!this.#draft;
    // en modo M decide la franja; sin PW, el botón siempre arma algo; respirando, pide la apnea
    const idle = !n && (st.frozen || !s.breathing);
    if (!s.mmode.enabled) setUnavailable(this.capture, pw.enabled && (this.#target.disabled || !this.#target.value || idle));
    this.#save.hidden = !this.#draft || !this.#editor?.annotation;
    // Congelada y sin latidos que medir (lo medido, o la señal que borró un ajuste), queda adquirir de nuevo.
    this.#repeat.hidden = !this.#message && !(st.frozen && !n);
    this.#review.hidden = !this.#draft || !this.measurements.awaitingReview;
    this.#manual.hidden = st.frozen ? !(this.#draft?.beats.length || this.#span) : true;
    this.#manual.ariaExpanded = String(!!this.#editor?.visible);
    const message = [this.#editorFailure, this.#message].filter(Boolean).join(' · ');
    syncText(this.#status, message);
    if (this.#status.title !== message) this.#status.title = message;
    this.#status.hidden = !message;
    this.#rvsiDetail.hidden = !this.#rvsi || !st.frozen;
    const expanded = st.frozen && this.#rvsiOpen;
    this.#rvsiDetail.ariaExpanded = String(expanded);
    this.#rvsiSpan.hidden = !expanded;
    this.#status.toggleAttribute('data-rejected', !!this.#message && !this.#draft);
  }

  async #toggleEditor(): Promise<void> {
    const s = this.sim();
    const revision = s.pwChain.revision;
    this.#editorFailure = '';
    // Solo la primera apertura espera una carga. Deshabilitar el botón al cerrar le quita el foco.
    this.#manual.disabled = !this.#editor;
    try {
      this.#editor ??= await this.createEditor();
      if (s === this.sim() && revision === s.pwChain.revision && s.frozen && !this.#manual.hidden) {
        this.#rvsiOpen = false;
        this.#editor.toggle(this.#draft, this.#span);
        this.redraw();
      }
    } catch (e) {
      errorLog.report('ui', e);
      if (s === this.sim() && s.frozen) this.#editorFailure = 'No se pudieron abrir los calibradores. Prueba otra vez.';
    } finally {
      this.#manual.disabled = false;
      this.sync();
    }
  }

  /** El bucle, con el PW activo: pedida la apnea desde «Medir», la toma llega en cuanto vale. */
  tick(visible: boolean): void {
    this.sync();
    if (visible && this.#waiting && this.#ready) this.measure();
  }

  /**
   * Mide el vaso del paso sobre el espectro adquirido. Una toma válida congela y se guarda; si no, se sigue adquiriendo. En vivo y
   * respirando, pide la apnea y la toma queda pendiente hasta congelar, soltar la apnea, salir del PW o empezar otra serie.
   */
  measure(): void {
    this.sync(true);
    if (this.capture.ariaDisabled === 'true') return;
    const s = this.sim();
    if (s.breathing && !s.frozen) {
      this.holdBreath();
      this.#waiting = s.acquisitionEpoch;
      this.sync();
      return;
    }
    const end = this.displayedTime();
    const draft = this.measurements.preparePw(this.#target.value as ProtocolVessel, this.#after, end);
    this.#editor?.reset();
    if (typeof draft === 'string') this.#refuse(draft);
    // Aquí solo se llega respirando con la imagen congelada: lo adquirido fue respirando.
    else if (draft.observation.quality.issue)
      this.#refuse(this.measurements.pwQuality(draft.observation.quality, s.breathing), end + REFUSAL_SECONDS);
    else {
      this.store.set({ frozen: true, tool: 'none' });
      this.#draft = draft;
      this.#store();
    }
    this.sync();
    this.redraw();
  }

  /**
   * Por qué no vale la toma. En vivo se sigue adquiriendo y el motivo espera a `until` antes de volver a la guía; con una toma
   * pendiente no espera: retrasaría la que está por llegar.
   */
  #refuse(reason: string, until = this.#liveBeat): void {
    this.#ready = false;
    if (this.sim().frozen) this.#message = reason;
    else {
      this.#liveMessage = [reason, true];
      if (!this.#waiting) this.#liveBeat = until;
    }
  }

  /** Guarda la toma con lo que midan los calibradores a mano, si los hay, y la resume en la línea. */
  #store(): void {
    const draft = this.#draft!;
    const manual = this.#editor?.annotation;
    if (!this.measurements.savePw(draft, manual)) {
      this.#clear();
      this.#message = 'Cambió la toma · Repite';
      return;
    }
    this.#savedMarks = manual ? (this.#editor?.marks ?? null) : null;
    this.#editor?.reset();
    const m = draft.observation;
    const speed = (v: number) => velocityText(v).replace('.', ',');
    const value =
      m.kind === 'portal'
        ? `PF mediana ${portalPulsatilityText(m.pulsatilityFraction, m.pulsatilityLowerBound)}${portalBeatSummary(m, 'compact')}`
        : m.kind === 'renal'
          ? `Máx. sist. ${speed(m.sPeak)} · diást. ${speed(m.dPeak)} cm/s`
          : `S ${speed(m.sPeak)} · D ${speed(m.dPeak)} cm/s`;
    this.#message = `${value} · ${usableBeatsText(m.quality)}`;
    if (m.kind === 'renal' && m.rvsi) {
      if ('issue' in m.rvsi) this.#message += ` · ${rvsiText(m.rvsi)}`;
      else {
        this.#rvsi = m.rvsi;
        this.#rvsiDetail.textContent = rvsiPercentText(m.rvsi.fraction);
        this.#rvsiSpan.textContent = `${m.rvsi.beats === 1 ? 'Latido índice' : '3 latidos'} · ${m.rvsi.cycles.some(({ pauses }) => pauses.length) ? 'pausas marcadas' : 'flujo continuo'}`;
      }
    }
    if (manual) this.#message += ` · ${manual}`;
  }
}
