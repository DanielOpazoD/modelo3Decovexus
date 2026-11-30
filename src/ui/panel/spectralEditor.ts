import { renalStasis, type RenalStasis, type SpectralInterval } from '../../doppler/renalStasis';
import { portalPulsatilityFraction } from '../../vexus/classification';
import { spectrumRowOf } from '../captureOverlay';
import { setPressed } from '../controls';
import { caliperVelocity, spectrumPoint, type CaliperLayer, type SpectralPoint, type SpectrumAxes } from '../spectralCalipers';
import type { PreparedPw } from './measureTab';
import { velocityText } from './vexusText';

const STASIS_ISSUE: Record<Extract<RenalStasis, { issue: unknown }>['issue'], string> = {
  signal: 'señal venosa insuficiente para este latido',
  scale: 'la escala y el filtro no resuelven la señal lenta',
  gate: 'la vena sale de la puerta durante el latido',
  intervals: 'los límites se solapan o la pausa es más corta que la resolución',
  trace: 'revisa las pausas marcadas sobre la señal venosa',
};

/** Edición sobre las coordenadas que dibujó el espectro. Guarda frecuencia y tiempo, nunca píxeles. */
export class SpectralEditor {
  #draft: PreparedPw | null = null;
  #range: SpectralInterval | null = null;
  #shown = false;
  #axisScale = '';
  #stasis: { beat: SpectralInterval; pauses: readonly SpectralInterval[]; result: RenalStasis } | null = null;
  #mode: 'velocities' | 'rvsi' = 'velocities';
  #points: [SpectralPoint | null, SpectralPoint | null] = [null, null];
  #edges: [SpectralPoint | null, SpectralPoint | null] = [null, null];
  #pauses: SpectralInterval[] = [];
  #continuous = false;
  #layer: CaliperLayer | null = null;
  #selected: 0 | 1 = 0;
  #drag: number | null = null;
  #beat: HTMLSelectElement;
  #markButtons: [HTMLButtonElement, HTMLButtonElement];
  #modeButton: HTMLButtonElement;
  #add: HTMLButtonElement;
  #flow: HTMLButtonElement;
  #value: HTMLOutputElement;

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly axes: () => SpectrumAxes | null,
    private readonly redraw: () => void,
  ) {
    this.#beat = host.querySelector('#pw-beat')!;
    this.#markButtons = [host.querySelector('#pw-mark-a')!, host.querySelector('#pw-mark-b')!];
    this.#modeButton = host.querySelector('#pw-rvsi')!;
    this.#add = host.querySelector('#pw-add-gap')!;
    this.#flow = host.querySelector('#pw-continuous')!;
    this.#value = host.querySelector('#pw-manual-value')!;
    this.#beat.onchange = () => {
      this.#points = [null, null];
      this.#edges = [null, null];
      this.#pauses = [];
      this.#continuous = false;
      this.#select(0);
    };
    this.#markButtons.forEach((button, i) => (button.onclick = () => this.#select(i === 0 ? 0 : 1)));
    this.#modeButton.onclick = () => {
      this.#mode = this.#mode === 'rvsi' ? 'velocities' : 'rvsi';
      this.#select(0);
    };
    this.#add.onclick = () => {
      const [a, b] = this.#edges;
      if (!a || !b || a.t === b.t) return;
      this.#pauses = [...this.#pauses, [Math.min(a.t, b.t), Math.max(a.t, b.t)] as const].sort((p, q) => p[0] - q[0]);
      this.#edges = [null, null];
      this.#continuous = false;
      this.#select(0);
    };
    this.#flow.onclick = () => {
      this.#pauses = [];
      this.#edges = [null, null];
      this.#continuous = true;
      this.#select(0);
    };
    host.querySelector<HTMLButtonElement>('#pw-clear-marks')!.onclick = () => this.#clearMarks();
    canvas.addEventListener('pointerdown', (e) => this.#beginDrag(e));
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.#drag) this.#place(e);
    });
    canvas.addEventListener('lostpointercapture', (e) => {
      if (e.pointerId !== this.#drag) return;
      this.#drag = null;
      if (this.#selected === 0 && !this.#marks[1]) this.#select(1);
    });
    canvas.addEventListener('keydown', (e) => this.#key(e));
  }

  get visible(): boolean {
    return !this.host.hidden;
  }
  get layer(): CaliperLayer | null {
    return this.visible ? this.#layer : null;
  }
  get marks(): CaliperLayer | null {
    return this.#layer;
  }
  get #marks(): [SpectralPoint | null, SpectralPoint | null] {
    return this.#mode === 'rvsi' ? this.#edges : this.#points;
  }
  get #cycle(): SpectralInterval | undefined {
    if (!this.#range) return undefined;
    if (this.#draft) return this.#draft.beats[Number(this.#beat.value)];
    const axes = this.axes();
    return axes ? [Math.max(axes.start, this.#range[0]), Math.min(axes.end, this.#range[1])] : undefined;
  }
  get #labels(): [string, string] {
    return this.#mode === 'rvsi'
      ? ['Inicio de pausa', 'Fin de pausa']
      : this.#draft?.observation.kind === 'portal'
        ? ['Vmáx', 'Vmín']
        : this.#draft
          ? ['S', 'D']
          : ['A', 'B'];
  }

  toggle(draft: PreparedPw | null, range: SpectralInterval | null): void {
    if (this.visible) {
      this.#show(false);
      return;
    }
    if (!range && !draft?.beats.length) return;
    if (draft !== this.#draft || !this.#range) {
      this.#draft = draft;
      const beats = draft?.beats ?? [];
      this.#range = range ?? beats[beats.length - 1];
      this.#beat.replaceChildren(...beats.map(([a, b], i) => new Option(`${i + 1} · ${Math.round((b - a) * 1000)} ms`, String(i))));
      const axes = this.axes();
      let visible = beats.length - 1;
      while (axes && visible >= 0 && (beats[visible][0] < axes.start || beats[visible][1] > axes.end)) visible--;
      this.#beat.selectedIndex = visible >= 0 ? visible : beats.length - 1;
      this.#beat.closest('label')!.hidden = !draft;
    }
    this.#show(true);
    (draft ? this.#beat : this.canvas).focus();
  }

  /** El cine y los mandos de presentación pueden mover la regla incluso con el espectro congelado. */
  refreshPresentation(): void {
    if (!this.visible) return;
    const axes = this.axes();
    const beat = this.#cycle;
    const shown = !!beat && !!axes && beat[0] >= axes.start && beat[1] <= axes.end && beat[1] > beat[0];
    const axisScale = axes ? `${axes.nyquistCms}:${axes.invert}` : '';
    if (shown !== this.#shown || axisScale !== this.#axisScale) {
      this.#shown = shown;
      this.#axisScale = axisScale;
      this.#paint(false);
    }
  }

  reset(): void {
    if (this.#drag !== null && this.canvas.hasPointerCapture(this.#drag)) this.canvas.releasePointerCapture(this.#drag);
    this.#drag = null;
    this.#draft = null;
    this.#range = null;
    this.#stasis = null;
    this.#mode = 'velocities';
    this.#points = [null, null];
    this.#edges = [null, null];
    this.#pauses = [];
    this.#continuous = false;
    this.#selected = 0;
    this.#layer = null;
    this.host.hidden = true;
    this.canvas.removeAttribute('tabindex');
    this.canvas.removeAttribute('aria-describedby');
  }

  #show(on: boolean): void {
    this.host.hidden = !on;
    if (on) {
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('aria-describedby', 'pw-editor-help');
    } else {
      this.canvas.removeAttribute('tabindex');
      this.canvas.removeAttribute('aria-describedby');
    }
    this.#paint();
  }

  #clearMarks(): void {
    if (this.#mode === 'rvsi') {
      this.#edges = [null, null];
      this.#pauses = [];
      this.#continuous = false;
    } else this.#points = [null, null];
    this.#select(0);
  }

  #select(i: 0 | 1): void {
    this.#selected = i;
    this.#paint();
  }

  #beginDrag(e: PointerEvent): void {
    const axes = this.axes();
    if (!this.visible || !axes || !this.#cycle || e.button !== 0) return;
    const rect = this.canvas.getBoundingClientRect();
    const nearby = this.#marks.findIndex((p) => {
      if (!p) return false;
      const x = ((p.t - axes.start) / (axes.end - axes.start)) * rect.width;
      const y = spectrumRowOf(p.fHz, axes.prfHz, axes, rect.height);
      return Math.abs(e.clientX - rect.left - x) <= 10 && (this.#mode === 'rvsi' || Math.abs(e.clientY - rect.top - y) <= 12);
    });
    if (nearby >= 0) this.#selected = nearby === 0 ? 0 : 1;
    this.#drag = e.pointerId;
    this.canvas.setPointerCapture(e.pointerId);
    this.#place(e);
  }

  #place(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.#setMark((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  }

  #setMark(x: number, y: number): void {
    const axes = this.axes(),
      beat = this.#cycle;
    if (!axes || !beat || !this.#shown) return;
    const p = spectrumPoint(axes, x, Math.max(0.001, Math.min(0.999, y)));
    p.t = Math.max(beat[0], Math.min(beat[1], p.t));
    if (this.#mode === 'rvsi') {
      p.fHz = 0;
      this.#continuous = false;
    }
    this.#marks[this.#selected] = p;
    this.#paint();
  }

  #key(e: KeyboardEvent): void {
    const axes = this.axes(),
      beat = this.#cycle;
    if (!this.visible || !axes || !beat || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const p = this.#marks[this.#selected] ?? { t: (beat[0] + beat[1]) / 2, fHz: 0 };
    const step = e.shiftKey ? 1 : 5;
    const x = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const y = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    this.#setMark(
      (p.t - axes.start) / (axes.end - axes.start) + x / this.canvas.clientWidth,
      spectrumRowOf(p.fHz, axes.prfHz, axes, 1) + y / this.canvas.clientHeight,
    );
    if (e.key === 'Enter') this.#select(this.#selected === 0 ? 1 : 0);
  }

  #velocity(): string {
    const axes = this.axes();
    if (!axes) return '';
    const [a, b] = this.#points;
    const fmt = (p: SpectralPoint) => caliperVelocity(axes, p.fHz);
    const [v1, v2] = [a ? fmt(a) : NaN, b ? fmt(b) : NaN];
    const portal = this.#draft?.observation.kind === 'portal';
    const labels = portal ? ['Vmáx', 'Vmín'] : this.#draft ? ['S', 'D'] : ['A', 'B'];
    const parts = [v1, v2].flatMap((v, i) => (Number.isFinite(v) ? [`${labels[i]} ${velocityText(v)} cm/s`] : []));
    if (a && b) {
      parts.push(`Δt ${Math.round(Math.abs(b.t - a.t) * 1000)} ms`);
      const m = this.#draft?.observation;
      if (m && !m.quality.issue) {
        if (m.kind === 'portal') {
          const pf = portalPulsatilityFraction(Math.abs(v1), v2 * Math.sign(v1));
          if (!m.pulsatilityLowerBound && Number.isFinite(pf)) parts.push(`PF ${pf.toFixed(1)} %`);
        } else if (v2 !== 0) parts.push(`S/D ${(v1 / v2).toFixed(2)}`);
      }
    }
    return parts.join(' · ');
  }

  #rvsi(): string {
    const draft = this.#draft,
      beat = this.#cycle;
    if (draft?.observation.kind !== 'renal' || !beat) return '';
    if (this.#stasis?.beat !== beat || this.#stasis.pauses !== this.#pauses) {
      const { acquiredEquipment } = draft.stamp;
      this.#stasis = {
        beat,
        pauses: this.#pauses,
        result: renalStasis(
          draft.observation,
          beat,
          this.#pauses,
          draft.sim.gateTrack,
          acquiredEquipment.fftSize / acquiredEquipment.prfHz,
        ),
      };
    }
    const { result } = this.#stasis;
    if ('issue' in result) {
      if (result.issue !== 'trace' || this.#continuous || this.#pauses.length) return `RVSI indeterminado · ${STASIS_ISSUE[result.issue]}.`;
    } else if (this.#continuous || this.#pauses.length) return `RVSI ${(100 * result.fraction).toFixed(1)} %`;
    return '';
  }

  get annotation(): string | undefined {
    if (!this.#draft) return undefined;
    const result = [
      this.#points.every(Boolean) ? this.#velocity() : '',
      this.#pauses.length || this.#continuous ? this.#rvsi() : '',
    ].filter(Boolean);
    return result.length ? `Manual PW · ${result.join(' · ')}` : undefined;
  }

  #paint(redraw = true): void {
    const beat = this.#cycle,
      axes = this.axes(),
      labels = this.#labels;
    const stasis = this.#mode === 'rvsi';
    const shown = !!beat && !!axes && beat[0] >= axes.start && beat[1] <= axes.end && beat[1] > beat[0];
    this.#shown = shown;
    this.#layer =
      beat && beat[1] > beat[0] ? { beat, marks: this.#marks, labels, selected: this.#selected, pauses: stasis ? this.#pauses : [] } : null;
    this.#modeButton.hidden = this.#draft?.observation.kind !== 'renal';
    setPressed(this.#modeButton, stasis);
    this.#markButtons.forEach((button, i) => {
      button.textContent = labels[i];
      button.disabled = !shown;
      setPressed(button, i === this.#selected);
    });
    this.#add.hidden = this.#flow.hidden = !stasis;
    this.#add.disabled = !shown || !this.#edges.every(Boolean);
    this.#flow.disabled = !shown;
    this.#value.textContent = !shown
      ? 'Reduce el barrido o mueve el cine para ver el latido completo.'
      : stasis
        ? this.#rvsi() || 'Marca el inicio y el fin de cada pausa, o confirma flujo continuo.'
        : this.#velocity() || 'Marca los dos puntos del latido seleccionado.';
    if (redraw) this.redraw();
  }
}
