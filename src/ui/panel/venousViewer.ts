import { VenousExperiment } from '../../app/venousExperiment';
import {
  AcousticWindowUnavailableError,
  VENOUS_FORWARD_SIGN,
  VENOUS_GATE_LENGTHS_MM,
  VENOUS_HISTORY_S,
  VENOUS_SPECTRAL_SCALES,
  VenousSpectralAcquisition,
  venousCatchUpBatch,
  venousMeasurementBeats,
  type HepaticSpectralWindow,
  type RenalSpectralWindow,
} from '../../app/venousSpectral';
import { captureProtocolVessel } from '../../doppler/capture';
import { AutoPwBaseline } from '../../doppler/autoBaseline';
import { qualityText } from '../../doppler/qualityMessages';
import type { CaptureMark } from '../../doppler/spectralMeasure';
import { spectralSampling } from '../../doppler/spectralSampling';
import type { PhysiologySample } from '../../physiology/engine';
import type { Beat } from '../../physiology/rhythm';
import { VENOUS_COMPARISON_CHANNELS, venousComparisonTrace, type VenousComparisonPoint } from '../../physiology/venousComparison';
import { classifyVexusC } from '../../vexus/classification';
import { measurePhysiologyTruth } from '../../vexus/measurements';
import { button, controlId, element, note, row } from '../controls';
import { observedVelocitySummary } from '../observedVelocitySummary';
import { VENOUS_PW_PRESENTATION } from '../spectralPresentation';
import { spectralTimeAxis } from '../spectralTimeAxis';
import { drawVenousSpectrum } from '../venousSpectralPlot';
import type { PanelContext } from './context';
import { VenousExperimentControls } from './venousExperimentControls';
import { gradeValueText, ivcDiameterText, portalPulsatilityText } from './vexusText';

const NS = 'http://www.w3.org/2000/svg';
/** Atraso de la IQ por encima del cual la fila se está reconstruyendo (estado «Reconstruyendo señal IQ…»). */
const REALTIME_LAG_S = 0.2;
// Fixed axes make changes of pressure/amplitude visible across experiments. These
// are display ranges, not normality thresholds or calibration of an invasive monitor.
const REFERENCE_SIGNALS = [
  { key: 'ecgMv', label: 'ECG', detail: 'Reloj cardíaco común', unit: 'mV', min: -2, max: 2, limits: '+2 / 0 / −2 mV' },
  {
    key: 'rightAtrialMmHg',
    label: 'Presión auricular derecha',
    detail: 'PAD instantánea del modelo · misma muestra que ECG y flujo',
    unit: 'mmHg',
    min: -10,
    max: 50,
    limits: '+50 / +20 / −10 mmHg · escala fija, no umbrales clínicos',
  },
  {
    key: 'inspiredFraction',
    label: 'Respiración',
    detail: 'Fracción inspirada del modelo',
    unit: '0–1',
    min: 0,
    max: 1,
    limits: '0 = espiración · 1 = inspiración',
  },
] as const;
const svg = (tag: string, attrs: Record<string, string>) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

/** Vista docente observadora. Pausar esta ventana no pausa ni altera al paciente. */
export class VenousViewer {
  readonly dialog = element('dialog');
  readonly #ctx: PanelContext;
  readonly #header = element('header');
  readonly #headerSize = new ResizeObserver(() => {
    this.dialog.style.setProperty('--venous-header-height', `${this.#header.offsetHeight + 12}px`);
  });
  readonly #cursor = element('input');
  readonly #status: HTMLElement;
  readonly #case: HTMLElement;
  readonly #readout: HTMLElement;
  readonly #paths: Element[] = [];
  readonly #markers: Element[] = [];
  readonly #values: HTMLElement[] = [];
  readonly #limits: HTMLElement[] = [];
  readonly #pause: HTMLButtonElement;
  #points: readonly VenousComparisonPoint[] = [];
  #paused = false;
  #scale = 60;
  #visibleSeconds = 6;
  #spectralMode = true;
  #annotations = false;
  readonly #spectral: (VenousSpectralAcquisition | null)[] = [null, null, null];
  readonly #processedT = [-Infinity, -Infinity, -Infinity];
  readonly #unavailable: (AcousticWindowUnavailableError | null)[] = [null, null, null];
  readonly #retryAt = [-Infinity, -Infinity, -Infinity];
  #rawSamples: readonly PhysiologySample[] = [];
  /** Reloj de la actualización anterior: lo llegado después se procesa entero (∞ al abrir: nada llegado). */
  #updateT = Infinity;
  #beats: Beat[] = [];
  #spectralScales: number[] = [...VENOUS_SPECTRAL_SCALES];
  #gateLengthsMm = [...VENOUS_GATE_LENGTHS_MM];
  #wallFilters = [15, 15, 15];
  #renalWindow: RenalSpectralWindow = 'venous';
  #hepaticWindow: HepaticSpectralWindow = 'standard';
  #canvases: HTMLCanvasElement[] = [];
  #paintKeys = ['', '', ''];
  #baselines: (number | null)[] = [null, null, null];
  readonly #autoBaselines = [new AutoPwBaseline(), new AutoPwBaseline(), new AutoPwBaseline()];
  readonly #baselineSliders: HTMLInputElement[] = [];
  #inverted = [false, false, false];
  readonly #presentation = VENOUS_PW_PRESENTATION.map((p) => ({ ...p }));
  #spectralControls: HTMLElement[] = [];
  #samplingNotes: HTMLElement[] = [];
  #plots: Element[] = [];
  #marks: CaptureMark[][] = [[], [], []];
  readonly #marksT = [-Infinity, -Infinity, -Infinity];
  #measurementIssues = ['insuficiente', 'insuficiente', 'insuficiente'];
  #velocitySummaries = ['', '', ''];
  readonly #description: HTMLElement;
  readonly #experimentControls: VenousExperimentControls;
  #experiment: VenousExperiment | null = null;
  #experimentWallTime = 0;
  #gradeT = -Infinity;
  #experimentGrade = '—';
  #experimentError = '';
  #experimentPrimed = false;

  constructor(ctx: PanelContext, host: HTMLElement) {
    this.#ctx = ctx;
    const d = this.dialog;
    d.className = 'venous-viewer';
    const header = this.#header;
    header.className = 'venous-header';
    d.appendChild(header);
    this.#experimentControls = new VenousExperimentControls((parameters) => {
      this.clear(false);
      try {
        this.#experiment = parameters ? new VenousExperiment(parameters, this.#ctx.sim().scene.person) : null;
      } catch (error) {
        this.#experiment = null;
        this.#experimentError = String(error);
      }
      this.#experimentWallTime = 0;
      this.update();
    });
    const heading = element('h2');
    heading.id = controlId('comparacion-venosa');
    heading.textContent = 'Comparación venosa';
    d.setAttribute('aria-labelledby', heading.id);
    const actions = row(header);
    actions.classList.add('venous-actions');
    actions.appendChild(heading);
    this.#case = note(header);
    this.#case.className = 'venous-case';
    const description = note(d, 'Referencia fisiológica · velocidad media Q/A, no espectro PW adquirido. Simultaneidad virtual docente.');
    this.#description = description;
    description.id = controlId('referencia-fisiologica');
    d.setAttribute('aria-describedby', description.id);
    const controls = row(d);
    const mode = element('select');
    mode.setAttribute('aria-label', 'Tipo de visualización venosa');
    for (const [value, label] of [
      ['pw', 'Espectro PW'],
      ['reference', 'Referencia Q/A'],
    ])
      mode.add(new Option(label, value));
    mode.addEventListener('change', () => {
      this.#spectralMode = mode.value === 'pw';
      this.#rebuildEquipment();
    });
    controls.appendChild(mode);
    const sweepLabel = element('label');
    sweepLabel.textContent = 'Ventana visible ';
    const sweep = element('select');
    sweep.setAttribute('aria-label', 'Ventana temporal visible');
    sweep.title = 'Solo barrido: no cambia IQ, frecuencia cardíaca ni los cuatro latidos de medición';
    for (const seconds of [3, 6]) sweep.add(new Option(`${seconds} s`, String(seconds)));
    sweep.value = String(this.#visibleSeconds);
    sweep.addEventListener('change', () => {
      this.#visibleSeconds = Number(sweep.value);
      this.#syncCursorRange();
      this.#draw();
    });
    sweepLabel.appendChild(sweep);
    controls.appendChild(sweepLabel);
    const annotationLabel = element('label');
    const annotations = element('input');
    annotations.type = 'checkbox';
    annotations.addEventListener('change', () => {
      this.#annotations = annotations.checked;
      this.#marksT.fill(-Infinity);
      this.#drawSpectra();
    });
    annotationLabel.append(annotations, ' Marcas A/S/D y máximos/mínimos');
    controls.appendChild(annotationLabel);
    this.#pause = button(actions, 'Pausar vista', () => {
      this.#paused = !this.#paused;
      this.#pause.textContent = this.#paused ? 'Reanudar vista' : 'Pausar vista';
      this.#cursor.disabled = !this.#paused;
      this.update();
    }).el;
    const label = element('label');
    label.textContent = 'Escala común ';
    const scale = element('select');
    scale.setAttribute('aria-label', 'Escala común de velocidad');
    for (const n of [10, 20, 60, 120]) scale.add(new Option(`±${n} cm/s`, String(n)));
    scale.value = '60';
    scale.addEventListener('change', () => {
      this.#scale = Number(scale.value);
      this.#draw();
    });
    label.className = 'venous-reference-scale';
    label.appendChild(scale);
    controls.appendChild(label);
    button(actions, 'Cerrar', () => {
      this.clear();
      d.close();
    });
    this.#status = note(d);
    this.#status.className = 'venous-status';
    d.appendChild(this.#experimentControls.element);
    const trace = venousComparisonTrace([]);
    const rows = [...trace.channels.map((c) => ({ label: c.label, detail: `+ ${c.forward}`, unit: 'cm/s' })), ...REFERENCE_SIGNALS];
    for (const [i, r] of rows.entries()) {
      const figure = element('figure');
      figure.className = i < 3 ? 'venous-row' : 'venous-row venous-marker-row';
      const signal = i < 3 ? null : REFERENCE_SIGNALS[i - 3];
      if (signal?.key === 'rightAtrialMmHg') figure.classList.add('venous-pressure-row');
      const caption = element('figcaption');
      const name = element('strong');
      name.textContent = r.label;
      const value = element('span');
      this.#values.push(value);
      caption.append(name, value);
      const detail = element('small');
      detail.textContent = r.detail;
      detail.className = 'venous-direction';
      const plot = svg('svg', {
        viewBox: '0 0 800 90',
        preserveAspectRatio: 'none',
        role: 'img',
        'aria-label': `${r.label}, ${r.unit}, mismo eje temporal`,
      });
      this.#plots.push(plot);
      const zeroY = signal ? 85 + (80 * signal.min) / (signal.max - signal.min) : 45;
      plot.appendChild(svg('path', { d: `M0 ${zeroY}H800 M200 0V90 M400 0V90 M600 0V90`, class: 'venous-grid' }));
      const path = svg('path', { class: 'venous-wave', d: '' });
      const marker = svg('path', { class: 'venous-cursor', d: '' });
      this.#paths.push(path);
      this.#markers.push(marker);
      plot.append(path, marker);
      const limit = element('small');
      limit.className = 'venous-limits';
      this.#limits.push(limit);
      figure.append(caption, detail, plot, limit);
      if (i < 3) {
        const canvas = element('canvas');
        canvas.width = 800;
        canvas.height = 184;
        canvas.className = 'venous-spectrum';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `${r.label}: espectro Doppler pulsado simulado y reloj ECG compartido`);
        this.#canvases.push(canvas);
        figure.insertBefore(canvas, limit);
        const controls = row(figure);
        if (i === 0 || i === 2) {
          const hepatic = i === 0;
          const label = element('label');
          label.textContent = hepatic ? 'Ventana VSH ' : 'Ventana renal ';
          const select = element('select');
          select.setAttribute('aria-label', hepatic ? 'Ventana suprahepática PW' : 'Ventana renal PW');
          const options = hepatic
            ? [
                ['standard', 'Habitual'],
                ['tilted', 'Inclinación 2°'],
              ]
            : [
                ['venous', 'Vena: medición'],
                ['paired', 'Arteria: contraste'],
              ];
          for (const [value, text] of options) select.add(new Option(text, value));
          select.addEventListener('change', () => {
            if (hepatic) this.#hepaticWindow = select.value as HepaticSpectralWindow;
            else this.#renalWindow = select.value as RenalSpectralWindow;
            this.#experimentPrimed = false;
            this.#spectral[i] = null;
            this.#rebuildEquipment(i);
          });
          label.appendChild(select);
          controls.appendChild(label);
        }
        const gateLabel = element('label');
        gateLabel.textContent = 'Puerta ';
        const gateSize = element('select');
        gateSize.setAttribute('aria-label', `Longitud de puerta PW ${r.label}`);
        for (const mm of [2, 4, 6]) gateSize.add(new Option(`${mm} mm`, String(mm)));
        gateSize.value = String(this.#gateLengthsMm[i]);
        gateSize.addEventListener('change', () => {
          this.#gateLengthsMm[i] = Number(gateSize.value);
          this.#rebuildEquipment(i);
        });
        gateLabel.appendChild(gateSize);
        controls.appendChild(gateLabel);
        const scaleLabel = element('label');
        scaleLabel.textContent = 'Nyquist solicitado ';
        const selector = element('select');
        selector.setAttribute('aria-label', `Escala PW ${r.label}`);
        for (const n of [10, 20, 30, 40, 50, 60, 80, 120]) selector.add(new Option(`±${n} cm/s`, String(n)));
        selector.value = String(this.#spectralScales[i]);
        selector.addEventListener('change', () => {
          this.#spectralScales[i] = Number(selector.value);
          this.#rebuildEquipment(i);
        });
        const filterLabel = element('label');
        filterLabel.textContent = 'Filtro de pared ';
        const filter = element('select');
        filter.setAttribute('aria-label', `Filtro PW ${r.label}`);
        for (const hz of [5, 10, 15, 25, 50]) filter.add(new Option(`${hz} Hz`, String(hz)));
        filter.value = String(this.#wallFilters[i]);
        filter.addEventListener('change', () => {
          this.#wallFilters[i] = Number(filter.value);
          this.#rebuildEquipment(i);
        });
        filterLabel.appendChild(filter);
        controls.appendChild(filterLabel);
        scaleLabel.appendChild(selector);
        controls.appendChild(scaleLabel);
        const baselineLabel = element('label');
        baselineLabel.textContent = 'Línea de base ';
        const baseline = element('input');
        baseline.type = 'range';
        baseline.min = '-0.4';
        baseline.max = '0.4';
        baseline.step = '0.05';
        baseline.value = String(this.#baselines[i] ?? 0);
        baseline.setAttribute('aria-label', `Línea de base ${r.label}`);
        const autoLabel = element('label');
        const auto = element('input');
        auto.type = 'checkbox';
        auto.checked = this.#baselines[i] === null;
        auto.setAttribute('aria-label', `Base automática ${r.label}`);
        auto.addEventListener('change', () => {
          this.#baselines[i] = auto.checked ? null : Number(baseline.value);
          this.#drawSpectra();
        });
        baseline.addEventListener('input', () => {
          this.#baselines[i] = Number(baseline.value);
          auto.checked = false;
          this.#drawSpectra();
        });
        this.#baselineSliders[i] = baseline;
        baselineLabel.appendChild(baseline);
        autoLabel.append(auto, ' Base automática');
        controls.append(baselineLabel, autoLabel);
        const image = element('details');
        const summary = element('summary');
        summary.textContent = 'Imagen y muestreo';
        image.appendChild(summary);
        const invertLabel = element('label');
        const invert = element('input');
        invert.type = 'checkbox';
        invert.setAttribute('aria-label', `Invertir espectro ${r.label}`);
        invert.addEventListener('change', () => {
          this.#inverted[i] = invert.checked;
          this.#marksT[i] = -Infinity;
          this.#draw();
        });
        invertLabel.append(invert, ' Invertir espectro (solo pantalla)');
        image.appendChild(invertLabel);
        for (const [key, text, values] of [
          ['gainDb', 'Ganancia de imagen (dB)', [-6, 0, 6, 9, 12, 15, 18, 24]],
          ['dynamicRangeDb', 'Rango dinámico (dB)', [20, 25, 30, 35, 45, 60]],
        ] as const) {
          const label = element('label');
          label.textContent = text;
          const select = element('select');
          select.setAttribute('aria-label', `${text} ${r.label}`);
          for (const v of values) select.add(new Option(String(v), String(v)));
          select.value = String(this.#presentation[i][key]);
          select.addEventListener('change', () => {
            this.#presentation[i][key] = Number(select.value);
            this.#drawSpectra();
          });
          label.appendChild(select);
          image.appendChild(label);
        }
        const sampling = note(image, 'Sin datos de muestreo');
        sampling.classList.add('venous-sampling');
        this.#samplingNotes.push(sampling);
        controls.appendChild(image);
        this.#spectralControls.push(controls);
      }
      d.appendChild(figure);
    }
    const cursorLabel = element('label');
    cursorLabel.textContent = 'Cursor sincronizado (pausa la vista para explorar)';
    this.#cursor.type = 'range';
    this.#cursor.min = '0';
    this.#cursor.max = '0';
    this.#cursor.step = '1';
    this.#cursor.disabled = true;
    this.#cursor.setAttribute('aria-label', 'Cursor sincronizado');
    this.#cursor.addEventListener('input', () => this.#showCursor());
    cursorLabel.appendChild(this.#cursor);
    d.appendChild(cursorLabel);
    this.#readout = note(d);
    this.#readout.className = 'venous-readout';
    note(
      d,
      'Modelo en desarrollo: taponamiento y compliance diastólica VD aún no implementados. Esta vista no cambia la congelación del paciente.',
    );
    // El modal nativo maneja foco y Escape. Sus teclas no disparan atajos del ecógrafo de fondo.
    d.addEventListener('keydown', (e) => e.stopPropagation());
    d.addEventListener('cancel', () => this.clear());
    d.addEventListener('close', () => {
      this.#headerSize.disconnect();
      this.clear();
    });
    host.appendChild(d);
  }

  open(): void {
    if (!this.#ctx.store.get().debug || this.dialog.open) return;
    this.clear();
    this.dialog.showModal();
    this.#headerSize.observe(this.#header);
    this.dialog.scrollTop = 0;
    this.update();
  }

  #rebuildEquipment(index?: number): void {
    this.#experimentPrimed = false;
    for (const i of index === undefined ? [0, 1, 2] : [index]) {
      this.#unavailable[i] = null;
      this.#retryAt[i] = -Infinity;
      const acquisition = this.#spectral[i];
      if (acquisition) {
        acquisition.scales[0] = this.#spectralScales[i];
        acquisition.wallFilters[0] = this.#wallFilters[i];
        acquisition.setGateLengthMm(0, this.#gateLengthsMm[i]);
        acquisition.reacquire();
      }
      this.#processedT[i] = -Infinity;
      this.#marksT[i] = -Infinity;
      this.#marks[i] = [];
      this.#velocitySummaries[i] = '';
      this.#paintKeys[i] = '';
    }
    this.update();
  }

  clear(resetExperiment = true): void {
    this.#unavailable.fill(null);
    this.#retryAt.fill(-Infinity);
    this.#experimentError = '';
    this.#experimentGrade = '—';
    this.#experimentPrimed = false;
    if (resetExperiment) {
      this.#experiment = null;
      this.#experimentControls.reset();
    }
    this.#gradeT = -Infinity;
    this.#points = [];
    this.#paintKeys = ['', '', ''];
    this.#rawSamples = [];
    this.#updateT = Infinity;
    this.#beats = [];
    this.#spectral.fill(null);
    this.#processedT.fill(-Infinity);
    this.#marksT.fill(-Infinity);
    this.#marks = [[], [], []];
    this.#velocitySummaries = ['', '', ''];
    this.#clearCanvases();
    this.#paused = false;
    this.#pause.textContent = 'Pausar vista';
    this.#cursor.disabled = true;
    this.#cursor.min = '0';
    this.#cursor.max = '0';
    this.#cursor.value = '0';
    for (const p of [...this.#paths, ...this.#markers]) p.setAttribute('d', '');
    for (const plot of this.#plots) {
      (plot as SVGElement).dataset.timeStart = '';
      (plot as SVGElement).dataset.timeEnd = '';
    }
    for (const el of [...this.#values, ...this.#limits, this.#status, this.#readout, this.#case]) el.textContent = '';
  }

  #clearCanvases(): void {
    for (let i = 0; i < 3; i++) this.#clearCanvas(i);
  }

  #clearCanvas(i: number): void {
    this.#samplingNotes[i].textContent = 'Sin datos de muestreo';
    const canvas = this.#canvases[i];
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    canvas.dataset.columns = '0';
    for (const key of ['marks', 'lastTime', 'gateCenter', 'prfHz', 'nyquistCms', 'gateLengthMm', 'gateDepthMm', 'timeStart', 'timeEnd'])
      canvas.dataset[key] = '';
  }

  update(): void {
    if (!this.#ctx.store.get().debug) {
      this.dialog.close();
      this.clear();
      return;
    }
    if (!this.dialog.open) return;
    if (this.#experimentError) {
      this.#status.textContent = `Experimento fuera de dominio: ${this.#experimentError}`;
      return;
    }
    const sim = this.#ctx.sim();
    if (this.#experiment) {
      const now = performance.now();
      try {
        this.#experiment.advance(
          this.#experiment.ready && !this.#experimentPrimed
            ? 0
            : this.#experimentWallTime
              ? Math.max(0, (now - this.#experimentWallTime) / 1000)
              : 0,
        );
      } catch (error) {
        this.#experimentError = String(error);
        this.#status.textContent = `Experimento fuera de dominio: ${this.#experimentError}`;
        return;
      }
      this.#experimentWallTime = now;
      if (!this.#experiment.ready) {
        this.#status.textContent = 'Calculando estado estable experimental…';
        return;
      }
    }
    const e = this.#experiment?.engine ?? sim.physiology;
    this.#case.textContent = this.#experiment?.patient.label ?? sim.patient.label;
    if (this.#experiment && !this.#paused && e.clock.t - this.#gradeT > 0.5) {
      const m = measurePhysiologyTruth(e, { fromT: e.clock.t - 6, toT: e.clock.t });
      const grade = classifyVexusC(
        {
          ivcMaxDiameterMm: m.ivcMaxMm,
          hepatic: m.hepaticPattern,
          portalPulsatilityFraction: m.portalPF,
          renal: m.renalPattern,
        },
        { raisedIntraAbdominalPressure: this.#experiment.patient.intraAbdominalPressureMmHg >= 12 },
      );
      this.#experimentGrade = gradeValueText(grade);
      this.#experimentControls.status.textContent = `VExUS de referencia calculado: ${gradeValueText(grade)} · VCI ${ivcDiameterText(m.ivcMaxMm)} mm · PF portal ${portalPulsatilityText(m.portalPF)}${this.#experiment.patient.intraAbdominalPressureMmHg >= 12 ? ' · PIA alta: interpretación limitada' : ''}`;
      this.#gradeT = e.clock.t;
    }
    this.#case.textContent = this.#experiment
      ? `${this.#experiment.patient.label} · VExUS ref. ${this.#experimentGrade}`
      : sim.patient.label;
    if (!this.#paused) {
      this.#beats = venousMeasurementBeats(e.rhythm, e.clock.t);
      this.#rawSamples = e.samples.filter((s) => s.t >= e.clock.t - VENOUS_HISTORY_S);
      this.#points = venousComparisonTrace(this.#rawSamples).points;
      this.#syncCursorRange();
    }
    if (this.#spectralMode && this.#rawSamples.length) {
      for (let i = 0; i < 3; i++) {
        if (!this.#spectral[i] && e.clock.t >= this.#retryAt[i]) {
          try {
            const acquisition = new VenousSpectralAcquisition(
              this.#experiment?.anatomy ?? sim.anatomy,
              // la puerta va donde está el vaso ahora: la muestra más antigua puede ser de otra respiración
              this.#rawSamples.at(-1)!,
              this.#experiment?.patient.seed ?? sim.patient.seed,
              this.#experiment?.patient ?? sim.patient,
              sim.bmode,
              this.#renalWindow,
              this.#hepaticWindow,
              i,
            );
            acquisition.scales[0] = this.#spectralScales[i];
            acquisition.wallFilters[0] = this.#wallFilters[i];
            acquisition.setGateLengthMm(0, this.#gateLengthsMm[i]);
            this.#spectral[i] = acquisition;
            this.#unavailable[i] = null;
            this.#processedT[i] = -Infinity;
          } catch (error) {
            if (!(error instanceof AcousticWindowUnavailableError)) throw error;
            this.#unavailable[i] = error;
            this.#retryAt[i] = e.clock.t + 0.5;
          }
        }
        const acquisition = this.#spectral[i];
        if (!acquisition) continue;
        // Each territory catches up independently; a missing window cannot erase another signal.
        // En pausa se procesa la instantánea congelada; en vivo, los 12 s del motor (holgura frente al hueco).
        const next = venousCatchUpBatch(
          this.#paused ? this.#rawSamples : e.samples,
          this.#rawSamples[0].t,
          this.#processedT[i],
          this.#updateT,
        );
        acquisition.push(next, sim.physiology.clock.dt);
        if (next.length) this.#processedT[i] = next.at(-1)!.t;
      }
    }
    this.#updateT = e.clock.t;
    if (this.#experiment && this.#spectral.every((a, i) => !a || this.#processedT[i] >= (this.#rawSamples.at(-1)?.t ?? e.clock.t) - 0.15))
      this.#experimentPrimed = true;
    this.#draw();
  }

  #drawSpectra(): void {
    if (!this.#spectralMode || !this.#points.length) return;
    const end = this.#points.at(-1)!.t;
    const { start } = spectralTimeAxis(end, this.#visibleSeconds);
    const rhythm = { beatsBetween: (from: number, to: number) => this.#beats.filter((b) => b.tR >= from && b.tR + b.rr <= to) };
    const cursor = this.#points[Number(this.#cursor.value)];
    for (let i = 0; i < 3; i++) {
      const acquisition = this.#spectral[i];
      if (!acquisition) {
        this.#clearCanvas(i);
        this.#values[i].textContent = 'Sin adquisición';
        this.#limits[i].textContent = `Sin medición PW · ventana no disponible (${this.#unavailable[i]?.window ?? 'pendiente'})`;
        continue;
      }
      // Se mide al día: durante la reconstrucción cada captura (~50 ms) mediría una ventana vieja que la siguiente sustituye.
      if (end - this.#processedT[i] > REALTIME_LAG_S) {
        this.#measurementIssues[i] = 'Esperando la reconstrucción IQ';
        this.#velocitySummaries[i] = '';
        this.#marks[i] = [];
        this.#marksT[i] = -Infinity;
      } else if (this.#processedT[i] - this.#marksT[i] >= 0.5) {
        const m = captureProtocolVessel(
          VENOUS_COMPARISON_CHANNELS[i].id,
          acquisition.chains[0].readCapture(),
          rhythm,
          Math.min(end, this.#processedT[i]),
          { angleCorrectionRad: 0, invert: false },
          acquisition.gateTracks[0],
        );
        this.#velocitySummaries[i] = observedVelocitySummary(m, this.#inverted[i]);
        // El historial en pantalla contiene los latidos medidos.
        const breathed = this.#rawSamples.some(({ resp }) => resp.cycling);
        this.#measurementIssues[i] = m ? (m.quality.issue ? qualityText(m.quality, breathed) : '') : 'Esperando cuatro latidos';
        this.#marks[i] = m?.quality.issue === null ? m.marks : [];
        this.#marksT[i] = this.#processedT[i];
      }
      const columns = acquisition.chains[0].spectral.columns;
      const canvas = this.#canvases[i];
      const scale = acquisition.nyquistCms(0);
      const baseline =
        this.#baselines[i] ??
        this.#autoBaselines[i].update(columns, acquisition.prfHz(0), this.#wallFilters[i], acquisition.chains[0]) *
          (this.#inverted[i] ? -1 : 1);
      if (Number(this.#baselineSliders[i].value) !== baseline) this.#baselineSliders[i].value = String(baseline);
      const sampling = spectralSampling(columns.at(-1), acquisition.f0Hz);
      const samplingText = sampling
        ? `FFT ${sampling.fftSize} · paso ${sampling.binCms.toFixed(2)} cm/s por bin · ventana ${sampling.windowMs.toFixed(1)} ms. No equivale a exactitud clínica ni a resolución efectiva.`
        : 'Sin datos de muestreo';
      if (this.#samplingNotes[i].textContent !== samplingText) this.#samplingNotes[i].textContent = samplingText;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(canvas.clientWidth || 800));
      const targetW = Math.round(width * ratio),
        targetH = Math.round(184 * ratio);
      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;
      const paintKey = `${targetW}/${targetH}/${scale}/${baseline}/${this.#inverted[i]}/${this.#presentation[i].gainDb}/${this.#presentation[i].dynamicRangeDb}/${start}/${end}/${columns.at(-1)?.t}/${this.#marksT[i]}/${this.#annotations}/${this.#paused ? cursor?.t : ''}`;
      if (paintKey !== this.#paintKeys[i])
        drawVenousSpectrum(
          this.#canvases[i],
          columns,
          start,
          end,
          scale,
          this.#annotations ? this.#marks[i] : [],
          this.#paused ? (cursor?.t ?? null) : null,
          ratio,
          baseline,
          this.#presentation[i],
          this.#inverted[i],
          acquisition.chains[0].spectral.hop,
        );
      this.#paintKeys[i] = paintKey;
      canvas.dataset.nyquistCms = String(scale);
      canvas.dataset.inverted = String(this.#inverted[i]);
      canvas.dataset.timeStart = String(start);
      canvas.dataset.timeEnd = String(end);
      canvas.dataset.prfHz = String(acquisition.prfHz(0));
      canvas.dataset.gateLengthMm = String(acquisition.gateLengthMm(0));
      canvas.dataset.gateDepthMm = String(acquisition.gateDepthsMm[0]);
      canvas.dataset.baseline = String(baseline);
      this.#canvases[i].dataset.columns = String(columns.length);
      this.#canvases[i].dataset.lastTime = String(columns.at(-1)?.t ?? '');
      this.#canvases[i].dataset.gateCenter = JSON.stringify(acquisition.gateInfo[0].world);
      this.#canvases[i].dataset.marks = this.#annotations ? this.#marks[i].map((m) => m.label).join(',') : '';
      this.#limits[i].textContent =
        `2,5 MHz · PRF ${columns.at(-1)?.prfHz.toFixed(0) ?? '—'} Hz · puerta ${this.#gateLengthsMm[i]} mm · filtro ${this.#wallFilters[i]} Hz · θ ${acquisition.gateInfo[0].beamAngleToFlowDeg?.toFixed(0) ?? '—'}° · velocidad axial · ${scale.toFixed(1)} cm/s Nyquist${scale < this.#spectralScales[i] - 1e-6 ? ' (límite por profundidad)' : ''} · imagen ${this.#presentation[i].gainDb} dB / RD ${this.#presentation[i].dynamicRangeDb}${this.#measurementIssues[i] ? ` · ${this.#measurementIssues[i]}` : ''}`;
      this.#values[i].textContent = this.#annotations && this.#velocitySummaries[i] ? this.#velocitySummaries[i] : 'PW simulado';
    }
  }

  #value(p: VenousComparisonPoint, row: number): number {
    return row < 3 ? p.meanVelocityCmS[row] : p[REFERENCE_SIGNALS[row - 3].key];
  }

  #syncCursorRange(): void {
    const axis = spectralTimeAxis(this.#points.at(-1)?.t ?? 0, this.#visibleSeconds);
    const first = Math.max(
      0,
      this.#points.findIndex((p) => p.t >= axis.start),
    );
    const last = Math.max(0, this.#points.length - 1);
    this.#cursor.min = String(first);
    this.#cursor.max = String(last);
    this.#cursor.value = String(this.#paused ? Math.max(first, Math.min(last, Number(this.#cursor.value))) : last);
  }

  #draw(): void {
    this.#description.textContent = this.#spectralMode
      ? 'PW simulado · IQ → filtro → espectro. Tres ventanas anatómicas virtuales: haz, puerta y atenuación del ecógrafo. Velocidad axial sin corrección angular. Sin validación clínica.'
      : 'Referencia fisiológica · velocidad media Q/A, no espectro PW adquirido. Simultaneidad virtual docente.';
    (this.dialog.querySelector('.venous-reference-scale') as HTMLElement).hidden = this.#spectralMode;
    this.dialog.classList.toggle('venous-pw-mode', this.#spectralMode);
    for (let i = 0; i < 3; i++) {
      this.#plots[i].setAttribute('style', this.#spectralMode ? 'display:none' : '');
      this.#canvases[i].hidden = !this.#spectralMode;
      this.#spectralControls[i].hidden = !this.#spectralMode;
      const arterialRenalGate = i === 2 && this.#spectralMode && this.#renalWindow === 'paired';
      if (i === 2) {
        const label = arterialRenalGate ? 'Arteria interlobar derecha · contraste' : 'Vena interlobar derecha';
        this.dialog.querySelectorAll('.venous-row figcaption strong')[i].textContent = label;
        this.#canvases[i].setAttribute('aria-label', `${label}: espectro Doppler pulsado simulado y reloj ECG compartido`);
      }
      const detail = this.dialog.querySelectorAll('.venous-direction')[i];
      detail.textContent =
        i === 2 && this.#spectralMode
          ? arterialRenalGate
            ? `${this.#inverted[i] ? '−' : '+'} flujo arterial · puerta centrada en arteria. No interpretar como trazado venoso.`
            : `${this.#inverted[i] ? '+' : '−'} hacia el hilio renal · puerta centrada en vena`
          : `${this.#spectralMode && VENOUS_FORWARD_SIGN[i] * (this.#inverted[i] ? -1 : 1) < 0 ? '−' : '+'} ${VENOUS_COMPARISON_CHANNELS[i].forward}${this.#spectralMode ? ' · orientación virtual' : ''}`;
      if (this.#spectralMode && this.#inverted[i]) detail.textContent += ' · INV: presentación';
    }
    if (!this.#points.length) {
      this.#status.textContent = 'Acumulando historial…';
      return;
    }
    const a = this.#points[0],
      b = this.#points.at(-1)!;
    const axis = spectralTimeAxis(b.t, this.#visibleSeconds);
    let clipped = false;
    for (let i = 0; i < this.#paths.length; i++) {
      (this.#plots[i] as SVGElement).dataset.timeStart = String(axis.start);
      (this.#plots[i] as SVGElement).dataset.timeEnd = String(axis.end);
      if (i < 3 && this.#spectralMode) continue;
      const signal = i < 3 ? null : REFERENCE_SIGNALS[i - 3];
      const min = signal?.min ?? -this.#scale,
        max = signal?.max ?? this.#scale;
      let d = '',
        previous = -Infinity;
      for (const p of this.#points) {
        if (p.t < axis.start) continue;
        const value = this.#value(p, i);
        if (value < min || value > max) clipped = true;
        const y = 85 - ((value - min) / (max - min)) * 80;
        // No conectar huecos de adquisición como si fueran datos continuos.
        d += `${p.t - previous > 0.0081 ? 'M' : 'L'}${(800 * axis.fractionOf(p.t)).toFixed(1)},${y.toFixed(1)}`;
        previous = p.t;
      }
      this.#paths[i].setAttribute('d', d);
      this.#limits[i].textContent = signal?.limits ?? `+${this.#scale} / 0 / −${this.#scale} cm/s`;
    }
    this.#status.textContent = `${this.#paused ? 'Vista pausada (solo esta ventana)' : this.#experiment ? 'Experimento en vivo' : this.#ctx.sim().frozen ? 'Paciente congelado' : 'En vivo'} · ${Math.max(a.t, axis.start).toFixed(2)}–${b.t.toFixed(2)} s · ${b.respiratoryCycling ? 'Respiración activa' : 'Respiración sin ciclo'}${clipped ? ' · Hay valores fuera de escala: consulta la lectura del cursor' : ''}`;
    if (this.#spectralMode && this.#spectral.some((a, i) => a && b.t - this.#processedT[i] > REALTIME_LAG_S))
      this.#status.textContent += ' · Reconstruyendo señal IQ…';
    if (this.#spectralMode && this.#unavailable.some(Boolean))
      this.#status.textContent += ` · Ventana PW no disponible (${this.#unavailable
        .filter(Boolean)
        .map((e) => e!.window)
        .join(', ')}). Cada fila se evalúa por separado; cambia ventana o pide apnea.`;
    this.#showCursor();
  }

  #showCursor(): void {
    const p = this.#points[Number(this.#cursor.value)];
    if (!p) return;
    const x = (800 * spectralTimeAxis(this.#points.at(-1)!.t, this.#visibleSeconds).fractionOf(p.t)).toFixed(1);
    for (let i = 0; i < this.#paths.length; i++) {
      this.#markers[i].setAttribute('d', `M${x} 0V90`);
      this.#values[i].textContent =
        i < 3 && this.#spectralMode && !this.#spectral[i]
          ? 'Sin adquisición'
          : `${this.#value(p, i).toFixed(2)} ${i < 3 ? 'cm/s' : REFERENCE_SIGNALS[i - 3].unit}`;
    }
    this.#drawSpectra();
    this.#cursor.setAttribute('aria-valuetext', `${p.t.toFixed(3)} segundos`);
    this.#readout.textContent = `t ${p.t.toFixed(3)} s · latido ${p.beatIndex} · PAD instantánea ${p.rightAtrialMmHg.toFixed(1)} mmHg · PIA instantánea ${p.abdominalMmHg.toFixed(1)} mmHg`;
  }
}
