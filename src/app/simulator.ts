import type { ProbeCompression } from '../anatomy/compression';
import type { InstalledPerson } from '../anatomy/person';
import { AnatomyQuery } from '../anatomy/query';
import { AnatomyScene } from '../anatomy/scene';
import { DopplerAudio } from '../audio/dopplerAudio';
import { C_RECONSTRUCTION_MM_S, dopplerShiftHz, nyquistVelocityCms } from '../core/units';
import type { Vec3 } from '../core/vec3';
import { AutoPwBaseline } from '../doppler/autoBaseline';
import { PwDopplerChain } from '../doppler/pwChain';
import type { GateGeometry } from '../doppler/sampleVolume';
import type { GateVesselSample } from '../doppler/vesselIdentity';
import { PhysiologyEngine, type PhysiologySample } from '../physiology/engine';
import type { PatientState } from '../physiology/patientState';
import { probeContact, type ProbeContact } from '../probe/contact';
import { clampPose, defaultPose, probeVelocity, type ProbeFrame, type ProbePose, type Transducer } from '../probe/probe';
import type { ColorTiming } from '../ultrasound/colorTiming';
import {
  DEFAULT_BMODE,
  DEFAULT_COLOR,
  UltrasoundRenderer,
  type BModeSettings,
  type ColorSettings,
  type GpuPointQuery,
  type PassRepeat,
  type PwCursor,
} from '../ultrasound/renderer';
import { CONVEX_C35_PROFILE, type TransducerProfile } from '../ultrasound/transducerProfile';
import { AcquisitionEquipment } from './acquisitionEquipment';
import { pwGate, type PwGateInfo } from './pwGate';

/**
 * Segundos de composición de la puerta que se guardan: más que los 7 s de una captura. Por tiempo, no por número: la
 * puerta se actualiza en cada cuadro (60 por segundo) y cada 8 pasos.
 */
const GATE_TRACK_SECONDS = 10;

/** Misma pose, campo a campo (el contacto se reutiliza con la sonda quieta). */
function samePose(a: ProbePose, b: ProbePose): boolean {
  return a.phi === b.phi && a.z === b.z && a.lift === b.lift && a.yaw === b.yaw && a.rock === b.rock && a.tilt === b.tilt;
}

/** Ajustes del Doppler pulsado (guía §9, §16). */
export interface PwSettings extends PwCursor {
  enabled: boolean;
  prfHz: number;
  wallFilterHz: number;
  /** Desplazamiento de la línea de base como fracción de PRF (−0,5…0,5). */
  baselineShift: number;
  /** En ausencia de ajuste guardado, encuadra las bandas de PW en la pantalla. */
  baselineAuto?: boolean;
  /** Escala automática del espectro en vivo de la vena elegida (decisión 551). */
  scaleAuto?: boolean;
  invert: boolean;
  /** Corrección angular del usuario (rad). */
  angleCorrection: number;
  /** Ganancia espectral (dB). */
  gainDb: number;
  sweepMmS: number;
}

export const DEFAULT_PW: PwSettings = {
  enabled: false,
  theta: 0,
  depthMm: 90,
  gateMm: 4,
  prfHz: 2600,
  wallFilterHz: 25,
  baselineShift: 0,
  baselineAuto: true,
  invert: false,
  angleCorrection: 0,
  gainDb: 0,
  sweepMmS: 50,
};

/** Modo M (decisión 80): encendido y ángulo de la línea M (rad, el de las líneas del sector). */
export interface MModeSettings {
  enabled: boolean;
  theta: number;
}

export interface EquipmentSettings {
  bmode: BModeSettings;
  color: ColorSettings;
  pw: PwSettings;
  mmode: MModeSettings;
}

/**
 * Opciones de medida de `Simulator.render`, solo para los ganchos de prueba y el banco (la aplicación
 * llama a `render()` sin ellas, así que su comportamiento no cambia):
 *  - `forceColor`: dibuja el cuadro entero con la pasada de color aunque la cadencia física del color
 *    (decisión 39) lo saltaría. Exige la caja encendida: sin ella no hay pasada que forzar.
 *  - `repeat`: repite el dibujo de una pasada dentro del cuadro (`PassRepeat`).
 */
export interface RenderMeasureOptions {
  forceColor?: boolean;
  repeat?: PassRepeat;
}

/** Límites del equipo (deslizadores y atajos comparten estos valores). */
export function defaultEquipment(): EquipmentSettings {
  return {
    bmode: { ...DEFAULT_BMODE, tgcDb: [...DEFAULT_BMODE.tgcDb] },
    color: { ...DEFAULT_COLOR },
    pw: { ...DEFAULT_PW },
    mmode: { enabled: false, theta: 0 },
  };
}

/**
 * Orquestador de un caso: un reloj (el de la fisiología) gobierna latido,
 * respiración, deformación, adquisición IQ, espectro, color, ECG y audio.
 *
 * Responsabilidades separadas (guía §3, §19):
 *  - PhysiologyEngine: estado del paciente y señales continuas;
 *  - AnatomyScene/AnatomyQuery: geometría, deformación y campo de velocidades;
 *  - UltrasoundRenderer: adquisición/imagen en GPU (modo B, color);
 *  - PwDopplerChain: puerta física, IQ, espectro y audio.
 * La UI solo lee estado y modifica sonda y ajustes del equipo; nunca toca el
 * PatientState en marcha salvo maniobras respiratorias explícitas.
 */
export class Simulator {
  readonly patient: PatientState;
  readonly scene: AnatomyScene;
  readonly anatomy: AnatomyQuery;
  readonly physiology: PhysiologyEngine;
  /** Perfil del transductor (geometría, haz, frecuencias efectivas): una sola fuente. */
  readonly profile: TransducerProfile = CONVEX_C35_PROFILE;
  get transducer(): Transducer {
    return this.profile.geometry;
  }
  readonly pwChain: PwDopplerChain;
  renderer: UltrasoundRenderer;
  pose: ProbePose = defaultPose();
  /** Instantánea inmutable que asigna `EquipmentController` (sobrevive a los cambios de caso). */
  #requestedEquipment: EquipmentSettings = defaultEquipment();
  frozen = false;
  acquisitionEpoch = 0;
  acquisitionFrameAfter: number | null = null;
  /** Marco del último avance físico, conservado para estimar la velocidad aunque se dibuje entre pasos. */
  #lastFrame: ProbeFrame;
  /** Origen del haz al comienzo del último lote físico (para Color). */
  #previousCurvatureCenter: Vec3;
  #motionSeconds = 0;
  /** Contacto de la sonda del cuadro (decisión 63): el marco efectivo (hundido), la compresión y el acoplamiento. */
  #lastContact: ProbeContact;
  #contactPose: ProbePose;
  #probeVel: Vec3 = [0, 0, 0];
  #lastColorUpdate = -Infinity;
  readonly #acquisition = new AcquisitionEquipment();
  readonly #autoBaseline = new AutoPwBaseline();
  #lastGate: GateGeometry | null = null;
  /** Información de la puerta para la UI/depuración. */
  gateInfo: PwGateInfo | null = null;
  /** Sangre de cada vaso en el volumen de muestra en cada actualización de la puerta (identidad del vaso, decisión 93). */
  readonly gateTrack: GateVesselSample[] = [];

  /** Salida de audio del navegador; la cadena PW solo ve su interfaz `AudioSink`. */
  readonly audio: DopplerAudio;

  /**
   * `renderer`: el de otro simulador (cambio de caso), que se queda con sus programas compilados y
   * recibe esta escena al FINAL, cuando todo lo demás se ha construido sin errores.
   */
  constructor(
    patient: PatientState,
    canvas: HTMLCanvasElement,
    audio?: DopplerAudio,
    renderer?: UltrasoundRenderer,
    readonly person?: InstalledPerson,
  ) {
    if (!person) throw new Error('Simulador sin persona instalada');
    this.patient = patient;
    this.audio = audio ?? new DopplerAudio();
    this.scene = new AnatomyScene(patient, undefined, person);
    this.anatomy = new AnatomyQuery(this.scene);
    this.physiology = new PhysiologyEngine(patient, this.scene.vesselAreas(), { hepaticEjection: person.identity.person === 's0028' });
    this.pwChain = new PwDopplerChain(this.anatomy, patient.seed, this.audio);
    this.equipment = this.#requestedEquipment;
    this.#lastContact = probeContact(this.pose, this.transducer, this.scene.torso);
    this.#lastFrame = this.#lastContact.frame;
    this.#previousCurvatureCenter = this.#lastFrame.curvatureCenter;
    this.#contactPose = this.pose;
    this.anatomy.setProbeCompression(this.#lastContact);
    if (renderer) renderer.setScene(this.scene);
    this.renderer = renderer ?? new UltrasoundRenderer(canvas, this.scene, this.profile, this.person?.gpu);
  }

  get equipment(): EquipmentSettings {
    return this.#requestedEquipment;
  }

  set equipment(next: EquipmentSettings) {
    const { pw } = this.#acquisition.get(next, this.transducer.lines, this.profile.colorLineSpacingRad, C_RECONSTRUCTION_MM_S);
    this.pwChain.configure({ prfHz: pw.prfHz, f0Hz: this.transducer.f0Doppler, gainDb: pw.gainDb, wallFilterHz: pw.wallFilterHz });
    this.#requestedEquipment = next;
  }

  // Ajustes de solo lectura: se cambian con comandos (`EquipmentController`), nunca en sitio
  get bmode(): Readonly<BModeSettings> {
    return this.equipment.bmode;
  }
  get color(): Readonly<ColorSettings> {
    return this.#acquiredEquipment.color;
  }
  get pw(): Readonly<PwSettings> {
    return this.#acquiredEquipment.pw;
  }
  get pwDisplayBaseline(): number {
    const pw = this.pw;
    if (!pw.enabled || pw.baselineAuto === false) return pw.baselineShift;
    return this.#autoBaseline.update(this.spectral.columns, pw.prfHz, pw.wallFilterHz, this.pwChain.revision);
  }
  get mmode(): Readonly<MModeSettings> {
    return this.equipment.mmode;
  }
  /** Los mandos se mueven en vivo; en pausa las guías pertenecen al cuadro mostrado. */
  get displayedPwCursor(): Readonly<PwCursor> | undefined {
    if (this.frozen) return this.renderer.displayedFrame?.pwCursor;
    const pw = this.pw;
    return pw.enabled ? pw : undefined;
  }
  get displayedMLine(): number | undefined {
    if (this.frozen) return this.renderer.displayedFrame?.mline;
    return this.mmode.enabled ? this.mmode.theta : undefined;
  }
  /**
   * Ajustes y cadencia del cuadro adquirido en pantalla, también entre adquisiciones y en cine.
   * Antes del primer cuadro se usan los del equipo, sin cadencia.
   */
  get displayed(): { bmode: Readonly<BModeSettings>; color: Readonly<ColorSettings>; frameHz?: number } {
    return (
      this.renderer.displayedFrame ?? (this.color === this.equipment.color ? this.equipment : { bmode: this.bmode, color: this.color })
    );
  }
  get spectral(): PwDopplerChain['spectral'] {
    return this.pwChain.spectral;
  }
  get sampleVolume(): PwDopplerChain['sampleVolume'] {
    return this.pwChain.sampleVolume;
  }
  get sample(): PhysiologySample {
    return this.physiology.sample;
  }
  /** Marco efectivo de la sonda: el de la pose hundido lo que aprieta el operador (decisión 63). */
  get frame(): ProbeFrame {
    return this.#lastContact.frame;
  }
  /** Contacto de la sonda del último marco (decisión 63): la misma compresión que ven la CPU y la GPU. */
  get contact(): ProbeContact {
    return this.#lastContact;
  }
  get probeVelocity(): Vec3 {
    return this.#probeVel;
  }

  setPose(p: ProbePose): void {
    this.pose = clampPose(p, this.scene.torso);
    this.syncProbeContact();
  }

  /**
   * Pide una pose sin resolver todavía su contacto: `pose` cambia ya, pero el marco y la compresión siguen siendo los
   * adquiridos hasta `settleContact()`. El bucle de la aplicación la usa para enviar la ecografía a la GPU antes de
   * gastar los milisegundos de CPU del contacto (decisión 342); la imagen sigue a la mano con un cuadro de retraso.
   */
  requestPose(p: ProbePose): void {
    this.pose = clampPose(p, this.scene.torso);
  }

  /** Resuelve el contacto de la pose pedida con `requestPose`, si cambió. */
  settleContact(): void {
    this.syncProbeContact();
  }

  /** Apnea al final de la espiración, la del botón «Apnea»; en la inspiratoria es falso, aunque tampoco respire. */
  get apnea(): boolean {
    return this.patient.respiratoryPattern === 'apnea-expiratory';
  }

  /** Respira, tranquilo o profundo: ninguna de las dos apneas. */
  get breathing(): boolean {
    return !this.patient.respiratoryPattern.startsWith('apnea');
  }

  /** Cambia el régimen de adquisición, conservando paciente, dinámica y reloj. */
  beginAcquisitionEpoch(): void {
    this.acquisitionEpoch++;
    this.acquisitionFrameAfter = this.renderer.acquisitionSerial;
    this.pwChain.reset();
    this.gateTrack.length = 0;
    this.renderer.mStrip.clear();
  }

  /** El contacto depende de la pose, no de que el reloj haya integrado otro paso (decisión 179). */
  private syncProbeContact(): void {
    if (samePose(this.pose, this.#contactPose)) return;
    this.#lastContact = probeContact(this.pose, this.transducer, this.scene.torso);
    this.#contactPose = this.pose;
    this.anatomy.setProbeCompression(this.#lastContact);
  }

  /** Reconstruye el renderizador tras una pérdida de contexto GPU; el estado del paciente se conserva. */
  rebuildRenderer(canvas: HTMLCanvasElement): void {
    // The browser already released the lost context's resources. Deleting those
    // invalid handles after restoration sets INVALID_OPERATION in the new context.
    this.renderer = new UltrasoundRenderer(canvas, this.scene, this.profile, this.person?.gpu);
    this.beginAcquisitionEpoch();
  }

  /**
   * Libera los recursos GPU; el simulador no debe usarse después. Con `keepRenderer` (cambio de
   * caso) el renderizador sigue vivo porque ya lo usa el simulador siguiente.
   */
  dispose(opts: { keepRenderer?: boolean } = {}): void {
    if (!opts.keepRenderer) this.renderer.dispose();
  }

  /**
   * Avanza la simulación el tiempo real transcurrido y genera la IQ correspondiente. Con `keepContact` adquiere con el
   * contacto ya resuelto aunque haya una pose pedida pendiente (`requestPose`): el bucle lo resuelve después del cuadro.
   */
  advance(elapsedSeconds: number, opts: { keepContact?: boolean } = {}): void {
    if (this.frozen) return;
    const clock = this.physiology.clock;
    const t0 = clock.t;
    const steps = clock.requestSteps(elapsedSeconds);
    if (steps === 0) return;
    // la compresión sigue a la sonda (decisión 63): todo el cuadro (CPU, GPU, puerta) ve el mismo tejido y el
    // mismo marco, el efectivo (la sonda hundida). Con la sonda quieta el contacto no cambia (sale solo de la
    // pose): se reutiliza
    if (!opts.keepContact) this.syncProbeContact();
    const newFrame = this.#lastContact.frame;
    // Las dos poses delimitan este lote. PW usa la huella, Color el origen de sus líneas radiales.
    this.#motionSeconds = steps * clock.dt;
    this.#previousCurvatureCenter = this.#lastFrame.curvatureCenter;
    this.#probeVel = probeVelocity(this.#lastFrame.face, newFrame.face, this.#motionSeconds);
    this.#lastFrame = newFrame;

    const pw = this.pw;
    if (pw.enabled) this.pwChain.begin(pw.prfHz, this.transducer.f0Doppler, pw.gainDb, pw.wallFilterHz, t0 + clock.dt);
    for (let i = 0; i < steps; i++) {
      const s = this.physiology.step();
      if (!pw.enabled) continue;
      if (i === 0 || i % 8 === 0) this.updateGate(s);
      this.pwChain.step(s, this.#probeVel, clock.dt);
    }
    if (pw.enabled) this.pwChain.flush();
  }

  /** Geometría de la puerta a partir del cursor PW y la pose actual (`pwGate`, la misma que la cadena del alumno). */
  private updateGate(s: PhysiologySample): void {
    const { gate, info } = pwGate(this.anatomy, this.#lastFrame, this.#lastContact, this.profile, this.bmode.focusMm, this.pw, s);
    this.pwChain.setGate(gate, s);
    this.#lastGate = gate;
    this.gateInfo = info;
    // la sangre que ve la puerta, para la identidad del vaso de una captura (decisión 93)
    const { vessels, renalProjection } = this.pwChain.sampleVolume.lastComposition;
    this.gateTrack.push({ t: s.t, vessels, renalProjection });
    let old = 0;
    while (old < this.gateTrack.length && this.gateTrack[old].t < s.t - GATE_TRACK_SECONDS) old++;
    if (old > 0) this.gateTrack.splice(0, old);
  }

  get #acquiredEquipment() {
    return this.#acquisition.get(this.equipment, this.transducer.lines, this.profile.colorLineSpacingRad, C_RECONSTRUCTION_MM_S);
  }

  /** Cadencia compartida por B/Color/PW, con líneas y ensembles completos. */
  get colorTiming(): ColorTiming {
    return this.#acquiredEquipment.timing;
  }

  /** Dibuja un cuadro con el estado actual; `measure` solo lo pasan los ganchos de medida. */
  render(measure?: RenderMeasureOptions): void {
    if (this.frozen) return;
    const s = this.sample;
    const t = this.physiology.clock.t;
    // Con Doppler, cada imagen reserva todas las recepciones B/Color/PW.
    // La UI puede responder entre adquisiciones sin inventar un cuadro nuevo.
    const { color, pw, schedule, timing } = this.#acquiredEquipment;
    const colorPeriod = color.enabled || pw.enabled ? schedule.frameS : 0;
    const forceColor = measure?.forceColor === true;
    if (forceColor && !color.enabled) throw new Error('render({ forceColor }) exige la caja de color encendida');
    const updateColor = forceColor || t - this.#lastColorUpdate >= colorPeriod;
    if ((color.enabled || pw.enabled) && !updateColor) return;
    if (updateColor) this.#lastColorUpdate = t;
    this.renderer.render(
      {
        sample: s,
        frame: this.#lastContact.frame,
        // La pose de ESTE contacto: coincide con `pose` salvo mientras una pose pedida espera su contacto.
        pose: this.#contactPose,
        compression: this.#lastContact,
        transducer: this.transducer,
        caliber: this.anatomy.caliberFor(s),
        // d(|p − C| − R)/dt = (v_p − v_C) · dir. Al bascular, C se mueve aunque la huella se quede en su sitio.
        probeVelocity: color.enabled
          ? probeVelocity(this.#previousCurvatureCenter, this.#lastFrame.curvatureCenter, this.#motionSeconds)
          : this.#probeVel,
        bmode: this.bmode,
        color,
        updateColor,
        frameHz: timing.frameHz,
        seed: this.patient.seed,
        pwCursor: pw.enabled ? pw : undefined,
        mline: this.mmode.enabled ? this.mmode.theta : undefined,
      },
      measure?.repeat,
    );
  }

  /**
   * Mapa de tejidos del plano según la GPU (asíncrono; null hasta que haya uno),
   * para el instante indicado (muestra, marco, profundidad): así la comparación
   * TS ↔ GLSL no confunde calibre pulsátil o respiración con desacuerdo.
   * Solo docente/depuración.
   */
  gpuTissueMap(at: {
    sample: PhysiologySample;
    frame: ProbeFrame;
    depthMm: number;
    compression?: ProbeCompression;
    transducer?: Transducer;
    pose?: ProbePose;
  }): ReturnType<UltrasoundRenderer['tissueMap']> {
    const s = at.sample;
    return this.renderer.tissueMap({
      sample: s,
      frame: at.frame,
      pose: at.pose ?? this.pose,
      compression: at.compression ?? this.#lastContact,
      transducer: at.transducer ?? this.transducer,
      caliber: this.anatomy.caliberFor(s),
      probeVelocity: this.#probeVel,
      bmode: { ...this.bmode, depthMm: at.depthMm },
      color: this.color,
      updateColor: false,
      seed: this.patient.seed,
    });
  }

  /**
   * Consulta la anatomía GLSL en puntos del mundo con el estado fisiológico actual y el
   * plano `frame` (que decide qué tubos entran en la lista por cuadro). Solo para el
   * gate de equivalencia y la e2e de normales (`normals`); bloqueante. `compression`: el contacto de la sonda
   * que deforma el tejido (decisión 63); por omisión, el del último marco.
   */
  gpuQuery(
    points: Float32Array,
    frame: ProbeFrame,
    allTubes = false,
    opts: { normals?: boolean; compression?: ProbeCompression } = {},
  ): GpuPointQuery {
    const s = this.sample;
    return this.renderer.queryPoints(
      points,
      {
        sample: s,
        frame,
        pose: this.pose,
        compression: opts.compression ?? this.#lastContact,
        transducer: this.transducer,
        caliber: this.anatomy.caliberFor(s),
        probeVelocity: [0, 0, 0],
        bmode: this.bmode,
        color: this.color,
        updateColor: false,
        seed: this.patient.seed,
      },
      allTubes,
      opts,
    );
  }

  /** `respWeight` y su gradiente GLSL en puntos MATERIALES (xyzw por punto): sólo la e2e de paridad s0028. */
  gpuRespiration(points: Float32Array): Float32Array {
    const s = this.sample;
    return this.renderer.queryRespiration(points, {
      sample: s,
      frame: this.frame,
      pose: this.pose,
      compression: this.#lastContact,
      transducer: this.transducer,
      caliber: this.anatomy.caliberFor(s),
      probeVelocity: [0, 0, 0],
      bmode: this.bmode,
      color: this.color,
      updateColor: false,
      seed: this.patient.seed,
    });
  }

  /** Velocidad de Nyquist rotulada (cm/s) para la escala PW actual. */
  pwNyquistCms(): number {
    return nyquistVelocityCms(this.pw.prfHz, this.transducer.f0Doppler, this.pw.angleCorrection);
  }

  /** Frecuencia Doppler física esperada en el centro de la puerta (Hz), para depuración. */
  gateExpectedShiftHz(): number | null {
    if (!this.#lastGate) return null;
    const q = this.anatomy.classifyWorld(this.#lastGate.center, this.sample);
    if (!q.bloodVelocity) return null;
    const b = this.#lastGate.beamDir;
    const v = q.bloodVelocity;
    const vAlong = -(v[0] * b[0] + v[1] * b[1] + v[2] * b[2]);
    return dopplerShiftHz(vAlong, this.transducer.f0Doppler);
  }
}
