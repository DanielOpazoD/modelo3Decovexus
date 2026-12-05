import { dopplerScaleBounds, dopplerScaleCommand } from '../../app/dopplerScale';
import type { EquipmentCommand } from '../../app/equipment';
import { renalScaleFactor } from '../../doppler/autoBaseline';
import { errorLog } from '../../app/errorLog';
import type { Simulator } from '../../app/simulator';
import type { StartPoint } from '../../app/startPoints';
import type { Store } from '../../app/store';
import { CAPTURE_BEATS } from '../../doppler/spectral';
import type { AutomaticRenalStasis, RenalStasisCycle, SpectralInterval } from '../../doppler/renalStasis';
import type { ProtocolVessel } from '../../doppler/vesselIdentity';
import { portalPulsatilityText, rvsiPercentText, rvsiText, velocityText } from './vexusText';
import type { MeasureTab, PreparedPw } from './measureTab';
import type { CaliperLayer } from '../spectralCalipers';
import type { SpectralEditor } from './spectralEditor';

/** Captura contextual. El protocolo de la consola derecha y esta vista comparten el mismo medidor. */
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
  #capture: HTMLButtonElement;
  #expand: HTMLButtonElement;
  #save: HTMLButtonElement;
  #repeat: HTMLButtonElement;
  #review: HTMLButtonElement;
  #manual: HTMLButtonElement;
  #status: HTMLOutputElement;
  #rvsiDetail: HTMLButtonElement;
  #rvsiSpan: HTMLOutputElement;

  constructor(
    host: HTMLElement,
    private readonly sim: () => Simulator,
    private readonly store: Store,
    private readonly measurements: MeasureTab,
    private readonly dispatch: (command: EquipmentCommand) => void,
    private readonly displayedTime: () => number,
    private readonly redraw: () => void,
    private readonly createEditor: () => Promise<SpectralEditor>,
  ) {
    this.#target = host.querySelector('#pw-target')!;
    this.#progress = host.querySelector('#pw-progress')!;
    this.#placement = host.querySelector('#pw-placement')!;
    this.#capture = host.querySelector('#pw-freeze-measure')!;
    this.#expand = host.querySelector('#pw-spectrum-size')!;
    this.#save = host.querySelector('#pw-save')!;
    this.#repeat = host.querySelector('#pw-repeat')!;
    this.#review = host.querySelector('#pw-review')!;
    this.#manual = host.querySelector('#pw-manual-toggle')!;
    this.#status = host.querySelector('#pw-review-status')!;
    this.#rvsiDetail = host.querySelector('#pw-rvsi-detail')!;
    this.#rvsiSpan = host.querySelector('#pw-rvsi-span')!;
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
    this.#capture.onclick = () => this.#inspect();
    this.#expand.onclick = () => {
      this.#expand.setAttribute('aria-pressed', String(this.#expand.getAttribute('aria-pressed') !== 'true'));
      this.redraw();
    };
    this.#manual.onclick = () => void this.#toggleEditor();
    this.#save.onclick = () => this.#storeCapture();
    this.#repeat.onclick = () => {
      this.#clear();
      this.#after = this.sim().physiology.clock.t;
      this.#expand.setAttribute('aria-pressed', 'false');
      this.store.set({ frozen: false });
      this.redraw();
      this.#target.focus();
    };
    this.#review.onclick = () => {
      this.measurements.review();
      this.sync();
    };
  }

  selectWindow(id: StartPoint['id']): void {
    this.#target.value = id.startsWith('portal')
      ? 'portal'
      : id === 'intercostal' || id === 'subcostal'
        ? 'hepatic'
        : id === 'renal' || id === 'hepatorenal' || id === 'splenorenal'
          ? 'renal'
          : '';
    this.#clear();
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
    if (quality.issue === 'wrong-vessel' || quality.issue === 'renal-identity' || quality.renalArterialDominance) {
      this.#liveMessage = ['Revisa la puerta y la señal', false];
      return;
    }
    const hint =
      quality.issue === 'no-signal'
        ? 'Buscando señal en la puerta · '
        : quality.issue === 'aliasing'
          ? 'Revisa la escala PW · '
          : quality.issue === 'wall-filter'
            ? 'Revisa el filtro de pared · '
            : quality.issue === 'intermittent' || quality.issue === 'inconsistent'
              ? 'Señal variable · '
              : '';
    this.#liveMessage = [`${hint}${quality.validBeats} de ${quality.beats} latidos utilizables`, true];
  }

  sync(): void {
    const s = this.sim();
    const pw = s.pw;
    const st = this.store.get();
    const scope = [s, pw.enabled, s.acquisitionEpoch, s.pwChain.revision, s.pose, pw.theta, pw.depthMm, pw.gateMm, s.bmode.focusMm];
    if (scope.some((value, i) => value !== this.#scope[i])) {
      const hadHistory = this.#scope.length > 0;
      this.#scope = scope;
      // En congelado, los mandos de sonda/VExUS pertenecen a la próxima adquisición. Una revisión
      // preparada sigue siendo válida para su espectro hasta que cambien el equipo adquirido o la serie.
      if (!st.frozen) this.#after = hadHistory ? s.physiology.clock.t : -Infinity;
      if (
        !st.frozen ||
        !pw.enabled ||
        (this.#draft &&
          (this.#draft.sim !== s || this.#draft.stamp.epoch !== s.acquisitionEpoch || this.#draft.stamp.revision !== s.pwChain.revision))
      ) {
        this.#clear();
      }
    }
    if (!st.frozen && (this.#draft || this.#saved || this.#editor?.marks || this.#message)) {
      this.#after = s.physiology.clock.t;
      this.#clear();
    }
    const end = this.displayedTime();
    this.#span = pw.enabled && !this.#draft && !this.#saved ? s.pwChain.captureSpan(this.#after, end) : null;
    const beats = this.#span && s.physiology.rhythm.beatsBetween(...this.#span);
    const n = beats ? Math.min(CAPTURE_BEATS, beats.length) : 0;
    if (!st.frozen && beats?.length) this.#liveQuality(beats.at(-1)!.tR, end, n);
    const live = !st.frozen && n ? this.#liveMessage : null;
    const placement = live?.[0] ?? 'Coloca la puerta en la imagen.';
    if (this.#placement.textContent !== placement) this.#placement.textContent = placement;
    if (!pw.enabled && this.#expand.getAttribute('aria-pressed') === 'true') this.#expand.setAttribute('aria-pressed', 'false');
    this.#placement.hidden = this.#expand.hidden = st.frozen;
    const progress = `${n} de ${CAPTURE_BEATS} latidos adquiridos`;
    if (this.#progress.textContent !== progress) this.#progress.textContent = progress;
    this.#progress.hidden = !!(this.#draft || this.#saved || live?.[1]);
    this.#capture.hidden = !!this.#draft || this.#saved;
    this.#capture.disabled = !pw.enabled || !this.#target.value || n === 0;
    this.#capture.textContent = st.frozen ? 'Medir espectro' : 'Congelar y medir';
    this.#target.disabled = !!this.#draft || this.#saved;
    this.#save.hidden = !this.#draft || this.#draft.observation.quality.issue !== null;
    this.#repeat.hidden = !this.#draft && !this.#saved && !this.#message;
    this.#review.hidden = !this.#saved || !this.measurements.awaitingReview;
    this.#manual.hidden = st.frozen ? !(this.#draft?.beats.length || this.#span) : true;
    this.#manual.setAttribute('aria-expanded', String(!!this.#editor?.visible));
    const message = [this.#message, this.#editorFailure].filter(Boolean).join(' · ');
    if (this.#status.textContent !== message) this.#status.textContent = message;
    this.#status.hidden = !message;
    this.#rvsiDetail.hidden = !this.#rvsi || !st.frozen;
    const expanded = st.frozen && this.#rvsiOpen;
    this.#rvsiDetail.setAttribute('aria-expanded', String(expanded));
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

  #inspect(): void {
    this.sync();
    if (this.#capture.disabled) return;
    this.#editor?.reset();
    const kind = this.#target.value as ProtocolVessel;
    const end = this.displayedTime();
    this.store.set({ frozen: true, tool: 'none' });
    const draft = this.measurements.preparePw(kind, this.#after, end);
    if (typeof draft === 'string') this.#message = draft;
    else {
      this.#draft = draft;
      const m = draft.observation;
      const beats = `${m.quality.validBeats} de ${m.quality.beats} latidos utilizables`;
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
