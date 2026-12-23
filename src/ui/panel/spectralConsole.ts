import { controlsById, setUnavailable, syncText } from '../controls';
import { dopplerScaleBounds, dopplerScaleCommand } from '../../app/dopplerScale';
import type { EquipmentCommand } from '../../app/equipment';
import { renalScaleFactor } from '../../doppler/autoBaseline';
import { errorLog } from '../../app/errorLog';
import type { Simulator } from '../../app/simulator';
import type { Store } from '../../app/store';
import type { MeasurementQuality } from '../../doppler/measureQuality';
import { CAPTURE_BEATS } from '../../doppler/spectral';
import type { AutomaticRenalStasis, RenalStasisCycle, SpectralInterval } from '../../doppler/renalStasis';
import type { ProtocolVessel } from '../../doppler/vesselIdentity';
import type { Territory } from '../../vexus/classification';
import { portalPulsatilityText, rvsiPercentText, rvsiText, unconfirmedVessel, velocityText } from './vexusText';
import type { MeasureTab, PreparedPw } from './measureTab';
import type { CaliperLayer } from '../spectralCalipers';
import type { SpectralEditor } from './spectralEditor';

function acquiredBeatsText(count: number): string {
  return `${count} de ${CAPTURE_BEATS} latidos adquiridos`;
}

function usableBeatsText(q: MeasurementQuality): string {
  return `${q.validBeats} de ${q.beats} latidos utilizables`;
}

/**
 * Captura PW en una línea bajo la imagen: qué falta, lo medido y qué hacer con ello. La toma el botón «Medir» de la barra; el
 * vaso lo fija el paso del examen y se puede cambiar en Ajustes › Doppler.
 */
export class SpectralConsole {
  #draft: PreparedPw | null = null;
  #scope: unknown[] = [];
  #after = -Infinity;
  #span: SpectralInterval | null = null;
  #liveBeat = -Infinity;
  #liveMessage: [text: string, includesCount: boolean] | null = null;
  #message = '';
  #editor: SpectralEditor | null = null;
  #editorFailure = '';
  #saved = false;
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
    this.#save.onclick = () => this.#storeCapture();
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
    this.#saved = false;
    this.#rvsi = null;
    this.#rvsiOpen = false;
    this.#savedMarks = null;
    this.#liveBeat = -Infinity;
    this.#liveMessage = null;
  }

  #liveQuality(beat: number, end: number, count: number): void {
    const kind = this.#target.value as ProtocolVessel | '';
    if (!kind || beat === this.#liveBeat) return;
    this.#liveBeat = beat;
    const s = this.sim();
    if (kind === 'renal' && s.pw.scaleAuto !== false && count >= 3) {
      // El encuadre también funciona cuando el componente venoso todavía no es medible.
      const start = Math.max(this.#after, end - 3.5);
      const columns = s.spectral.columns.filter((c) => c.t >= start && c.t <= end && c.prfHz === s.pw.prfHz);
      const factor = renalScaleFactor(columns, s.pw.prfHz, s.pw.wallFilterHz);
      const scale = Math.round(s.pwNyquistCms());
      const [min, max] = dopplerScaleBounds('pw', s.pw.angleCorrection);
      const target = Math.max(min, Math.min(max, Math.round(scale * factor)));
      if (factor !== 1 && (target - scale) * (factor - 1) > 0) {
        const command = dopplerScaleCommand(s.equipment, s.profile, 'pw', target);
        if (command.type === 'pw' && command.patch.prfHz !== s.equipment.pw.prfHz) {
          this.dispatch({ type: 'pw', patch: { ...command.patch, scaleAuto: true } });
          this.#liveMessage = null;
          return;
        }
      }
    }
    const observed = this.measurements.observePw(kind, this.#after, end);
    if (typeof observed === 'string') return;
    const { quality } = observed.observation;
    if (unconfirmedVessel(quality)) {
      this.#liveMessage = [s.apnea ? 'Revisa la puerta y la señal' : 'Pide apnea y revisa la puerta', false];
      return;
    }
    const { issue } = quality;
    const lost = quality.renalGateExit
      ? 'Recoloca la puerta · '
      : issue === 'no-signal'
        ? 'Buscando señal en la puerta · '
        : issue === 'intermittent' || issue === 'inconsistent'
          ? 'Señal variable · '
          : '';
    // Respirando, el vaso entra y sale de la puerta: la apnea va antes que recolocarla
    const hint =
      lost && !s.apnea
        ? 'Pide apnea · '
        : lost || (issue === 'aliasing' ? 'Revisa la escala PW · ' : issue === 'wall-filter' ? 'Revisa el filtro de pared · ' : '');
    this.#liveMessage = [hint + usableBeatsText(quality), true];
  }

  sync(): void {
    const s = this.sim();
    const pw = s.pw;
    const st = this.store.get();
    const scope = [s, pw.enabled, s.acquisitionEpoch, s.pwChain.revision, s.pose, pw.theta, pw.depthMm, pw.gateMm, s.bmode.focusMm];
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
    if (!st.frozen && ((!cycling && volumeRate) || this.#draft || this.#saved || this.#editor?.marks || this.#message)) {
      this.#after = s.physiology.clock.t;
      this.#clear();
    }
    const end = this.displayedTime();
    this.#span = pw.enabled && !this.#draft && !this.#saved ? s.pwChain.captureSpan(this.#after, end) : null;
    const beats = this.#span && s.physiology.rhythm.beatsBetween(...this.#span);
    const n = beats ? Math.min(CAPTURE_BEATS, beats.length) : 0;
    if (!st.frozen && beats?.length) this.#liveQuality(beats.at(-1)!.tR, end, n);
    const live = !st.frozen && n ? this.#liveMessage : null;
    syncText(
      this.#placement,
      live?.[0] ??
        (!this.#target.value
          ? 'La cava se mide en 2D o en M. Para el PW, elige otro paso del examen.'
          : (s.apnea ? 'Centra la puerta ' : 'Pide apnea y centra la puerta ') +
            (this.#target.value === 'renal' ? 'sobre el par arteria-vena.' : 'en el vaso.')),
    );
    if (!pw.enabled && this.#expand.ariaPressed === 'true') this.#expand.ariaPressed = 'false';
    this.#placement.hidden = st.frozen;
    syncText(this.#progress, acquiredBeatsText(n));
    this.#progress.hidden = !this.#target.value || !!(this.#draft || this.#saved || live?.[1]);
    this.#target.disabled = !!this.#draft || this.#saved;
    // en modo M decide la franja; sin PW, el botón siempre arma algo
    if (!s.mmode.enabled) setUnavailable(this.capture, pw.enabled && (this.#target.disabled || !this.#target.value || n === 0));
    this.#save.hidden = !this.#draft || this.#draft.observation.quality.issue !== null;
    this.#repeat.hidden = !this.#draft && !this.#saved && !this.#message;
    this.#review.hidden = !this.#saved || !this.measurements.awaitingReview;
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
    this.#status.toggleAttribute(
      'data-rejected',
      !!this.#message && !this.#saved && (!this.#draft || !!this.#draft.observation.quality.issue),
    );
  }

  async #toggleEditor(): Promise<void> {
    const s = this.sim();
    const revision = s.pwChain.revision;
    this.#editorFailure = '';
    this.#manual.disabled = true;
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

  /** Congela y mide el vaso del paso sobre el espectro adquirido. */
  measure(): void {
    this.sync();
    if (this.capture.ariaDisabled === 'true') return;
    this.#editor?.reset();
    const kind = this.#target.value as ProtocolVessel;
    const end = this.displayedTime();
    this.store.set({ frozen: true, tool: 'none' });
    const draft = this.measurements.preparePw(kind, this.#after, end);
    if (typeof draft === 'string') this.#message = draft;
    else {
      this.#draft = draft;
      const m = draft.observation;
      const beats = unconfirmedVessel(m.quality) ? acquiredBeatsText(m.quality.beats) : usableBeatsText(m.quality);
      const value =
        m.kind === 'portal'
          ? `Pulsatilidad ${portalPulsatilityText(m.pulsatilityFraction, m.pulsatilityLowerBound)}`
          : `S ${velocityText(m.sPeak)} · D ${velocityText(m.dPeak)} cm/s`;
      this.#message = m.quality.issue ? `${this.measurements.pwQuality(m.quality)} · ${beats}` : `${value} · ${beats}`;
      if (m.kind === 'renal' && m.rvsi) {
        if ('issue' in m.rvsi) this.#message += ` · ${m.quality.issue ? 'RVSI indeterminado' : rvsiText(m.rvsi)}`;
        else {
          this.#rvsi = m.rvsi;
          this.#rvsiDetail.textContent = rvsiPercentText(m.rvsi.fraction);
          this.#rvsiSpan.textContent = `${m.rvsi.beats === 1 ? 'Latido índice' : '3 latidos'} · ${m.rvsi.cycles.some(({ pauses }) => pauses.length) ? 'pausas marcadas' : 'flujo continuo'}`;
        }
      }
    }
    this.sync();
    this.redraw();
    (this.#save.hidden ? this.#repeat : this.#save).focus();
  }

  #storeCapture(): void {
    const draft = this.#draft;
    if (!draft || draft.observation.quality.issue || !this.sim().frozen) return;
    const manual = this.#editor?.annotation;
    if (!this.measurements.savePw(draft, manual)) {
      this.#clear();
      this.#message = 'La adquisición cambió. Repite la toma.';
    } else {
      this.#savedMarks = manual ? (this.#editor?.marks ?? null) : null;
      this.#editor?.reset();
      this.#draft = null;
      this.#saved = true;
      this.#message = `Medida guardada · ${this.#message}${manual ? ` · ${manual}` : ''}`;
    }
    this.sync();
    this.redraw();
    (this.#review.hidden ? this.#repeat : this.#review).focus();
  }
}
