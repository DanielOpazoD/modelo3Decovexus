import { errorLog } from '../../app/errorLog';
import type { Simulator } from '../../app/simulator';
import type { StartPoint } from '../../app/startPoints';
import type { Store } from '../../app/store';
import { CAPTURE_BEATS } from '../../doppler/qualityMessages';
import type { SpectralInterval } from '../../doppler/renalStasis';
import type { ProtocolVessel } from '../../doppler/vesselIdentity';
import { portalPulsatilityText, velocityText } from './vexusText';
import type { MeasureTab, PreparedPw } from './measureTab';
import type { CaliperLayer } from '../spectralCalipers';
import type { SpectralEditor } from './spectralEditor';

/** Captura contextual. El protocolo de la consola derecha y esta vista comparten el mismo medidor. */
export class SpectralConsole {
  #draft: PreparedPw | null = null;
  #scope: unknown[] = [];
  #after = -Infinity;
  #span: SpectralInterval | null = null;
  #message = '';
  #editor: SpectralEditor | null = null;
  #editorFailure = '';
  #saved = false;
  #savedMarks: CaliperLayer | null = null;
  #target: HTMLSelectElement;
  #progress: HTMLElement;
  #capture: HTMLButtonElement;
  #save: HTMLButtonElement;
  #repeat: HTMLButtonElement;
  #review: HTMLButtonElement;
  #manual: HTMLButtonElement;
  #status: HTMLOutputElement;

  constructor(
    host: HTMLElement,
    private readonly sim: () => Simulator,
    private readonly store: Store,
    private readonly measurements: MeasureTab,
    private readonly displayedTime: () => number,
    private readonly redraw: () => void,
    private readonly createEditor: () => Promise<SpectralEditor>,
  ) {
    this.#target = host.querySelector('#pw-target')!;
    this.#progress = host.querySelector('#pw-progress')!;
    this.#capture = host.querySelector('#pw-freeze-measure')!;
    this.#save = host.querySelector('#pw-save')!;
    this.#repeat = host.querySelector('#pw-repeat')!;
    this.#review = host.querySelector('#pw-review')!;
    this.#manual = host.querySelector('#pw-manual-toggle')!;
    this.#status = host.querySelector('#pw-review-status')!;
    this.#target.onchange = () => {
      this.#clear();
      this.sync();
    };
    this.#capture.onclick = () => this.#inspect();
    this.#manual.onclick = () => void this.#toggleEditor();
    this.#save.onclick = () => this.#storeCapture();
    this.#repeat.onclick = () => {
      this.#clear();
      this.#after = this.sim().physiology.clock.t;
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
    this.#savedMarks = null;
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
    const n = this.#span ? Math.min(CAPTURE_BEATS, s.physiology.rhythm.beatsBetween(...this.#span).length) : 0;
    const progress = `${n} de ${CAPTURE_BEATS} latidos adquiridos`;
    if (this.#progress.textContent !== progress) this.#progress.textContent = progress;
    this.#progress.hidden = !!this.#draft || this.#saved;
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
      if (s === this.sim() && revision === s.pwChain.revision && s.frozen && !this.#manual.hidden)
        this.#editor.toggle(this.#draft, this.#span);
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
