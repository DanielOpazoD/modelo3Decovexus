import { cmH2OToMmHg } from '../core/units';
import type { PatientState, RespiratoryPattern } from './patientState';

/**
 * Modelo respiratorio (guía §15; base B.4 y D.6): una fase compartida que
 * produce (1) fracción de volumen inspirado v(t) ∈ [0,1], (2) presión pleural,
 * (3) presión abdominal y (4) amplitud de desplazamiento diafragmático.
 *
 * Espontánea: inspiración activa (presión pleural más negativa, presión
 * abdominal algo mayor por descenso diafragmático). Presión positiva: la
 * inspiración eleva la presión pleural. La PEEP se transmite a la pleura con
 * una fracción (hoja consolidada) en los dos modos: con respiración espontánea
 * es una CPAP (decisión 79); lo que sube la PAD lo decide el lazo cerrado
 * (`circulation.ts`). Todos los coeficientes son [EXTRAPOLACIÓN PROPIA] /
 * NEEDS_CALIBRATION.
 *
 * Al pedir otra maniobra el paciente termina de soltar el aire desde donde está, sin saltos de posición ni de velocidad, y la
 * empieza al final de esa espiración (decisión 536).
 */
export interface RespiratorySample {
  /** Hay un ciclo activo: ni la pausa, que sostiene su referencia, ni la espiración con la que empieza otra maniobra lo son. */
  cycling: boolean;
  /** Fase 0–1 del ciclo respiratorio; en pausa es la fase sostenida. */
  phase: number;
  /** Fracción de volumen inspirado 0–1. */
  volume: number;
  /** dv/dt (1/s), útil para velocidades tisulares. */
  volumeRate: number;
  pleuralMmHg: number;
  abdominalMmHg: number;
  /** Desplazamiento caudal del diafragma/hígado respecto a espiración, mm (≥0). */
  diaphragmCaudalMm: number;
  /** Velocidad caudal del diafragma, mm/s. */
  diaphragmVelocityMmS: number;
}

const PLEURAL_BASELINE_MMHG = cmH2OToMmHg(-5);
const PLEURAL_SWING_SPONT_MMHG = cmH2OToMmHg(-3);
const PLEURAL_SWING_PPV_MMHG = cmH2OToMmHg(6);
/** Fracción de la PEEP que llega a la pleura (hoja consolidada). */
export const PEEP_PLEURAL_TRANSMISSION = 0.4;
const ABDOMINAL_SWING_MMHG = 1.0;
/** Fracción del ciclo que inspira (coseno elevado) y que espira (decaimiento suave); el 10 % restante es la pausa espiratoria. */
const TI = 0.4;
const TE = 0.5;

/** Subida de la presión pleural de fin de espiración que da una PEEP (mmHg). */
export function peepPleuralShiftMmHg(peepCmH2O: number): number {
  return cmH2OToMmHg(peepCmH2O) * PEEP_PLEURAL_TRANSMISSION;
}

export class RespiratoryModel {
  /** PEEP vigente (cmH₂O): la del caso; el motor la cambia con la intervención (decisión 79). */
  peepCmH2O: number;
  /** Maniobra en curso y su comienzo (s), siempre al final de una espiración; la apnea inicial ya estaba sostenida. */
  #pattern: RespiratoryPattern;
  #start: number;
  /** Lo que tarda en soltar el aire de la maniobra anterior (s) y la muestra de la que parte. */
  #exhaleS = 0;
  #from!: RespiratorySample;
  #last: RespiratorySample;
  #lastT = 0;

  constructor(private readonly patient: PatientState) {
    this.peepCmH2O = patient.peepCmH2O;
    this.#pattern = patient.respiratoryPattern;
    this.#start = this.#pattern.startsWith('apnea') ? -Infinity : 0;
    this.#last = this.sample(0);
  }

  /** Excursión craneocaudal del diafragma para el patrón (B.6: 10 mm tranquila). */
  excursionMm(): number {
    const pattern = this.patient.respiratoryPattern;
    return pattern === 'deep' || pattern === 'apnea-inspiratory' ? 30 : 10;
  }

  sample(t: number): RespiratorySample {
    const p = this.patient;
    const period = 60 / p.respiratoryRateMin;
    if (p.respiratoryPattern !== this.#pattern) {
      this.#pattern = p.respiratoryPattern;
      const { volume, volumeRate } = (this.#from = this.#last);
      // La parte del arco que queda por soltar, al ritmo de la inspiración: así nunca pasa de un extremo. Si ya baja más deprisa
      // (otro cambio en plena espiración), el tiempo en que la cúbica llega a cero sin cruzarlo.
      this.#exhaleS = Math.min(
        ((TI * period * 2) / Math.PI) * Math.asin(Math.sqrt(volume)),
        volumeRate < 0 ? (-3 * volume) / volumeRate : Infinity,
      );
      this.#start = this.#lastT + this.#exhaleS;
    }
    const pattern = this.#pattern;
    const cycles = (t - this.#start) / period;
    const hold = pattern === 'apnea-expiratory' ? 0 : pattern === 'apnea-inspiratory' ? TI : Infinity;
    const phase = cycles < hold ? ((cycles % 1) + 1) % 1 : hold;
    let excursion = this.excursionMm();
    let volume = 0;
    let volumeRate = 0;
    const left = this.#exhaleS && (this.#start - t) / this.#exhaleS;
    if (left > 0) {
      // Cúbica con la posición y la velocidad de partida, que llega al reposo en el final de la espiración.
      const { volume: v0, volumeRate: r0, diaphragmCaudalMm } = this.#from;
      const slope = Math.max(-v0, 2 * v0 + r0 * this.#exhaleS); // el máximo solo recoge el redondeo
      const line = v0 + (1 - left) * slope;
      volume = left * left * line;
      volumeRate = (left * (left * slope - 2 * line)) / this.#exhaleS;
      excursion = diaphragmCaudalMm / v0;
    } else if (phase < TI) {
      const u = phase / TI;
      volume = 0.5 - 0.5 * Math.cos(Math.PI * u);
      volumeRate = (0.5 * Math.PI * Math.sin(Math.PI * u)) / (TI * period);
    } else if (phase < TI + TE) {
      const u = (phase - TI) / TE;
      volume = 0.5 + 0.5 * Math.cos(Math.PI * u);
      volumeRate = 0 - (0.5 * Math.PI * Math.sin(Math.PI * u)) / (TE * period);
    }
    const swing = p.ventilation === 'spontaneous' ? PLEURAL_SWING_SPONT_MMHG : PLEURAL_SWING_PPV_MMHG;
    this.#lastT = t;
    return (this.#last = {
      cycling: hold > 1 && left <= 0,
      phase,
      volume,
      volumeRate,
      pleuralMmHg: this.pleuralAtEndExpiration() + swing * volume,
      abdominalMmHg: p.intraAbdominalPressureMmHg + ABDOMINAL_SWING_MMHG * volume,
      diaphragmCaudalMm: excursion * volume,
      diaphragmVelocityMmS: excursion * volumeRate,
    });
  }

  /** Presión pleural de fin de espiración (para centrar la PAD «al final de espiración»). */
  pleuralAtEndExpiration(): number {
    return PLEURAL_BASELINE_MMHG + peepPleuralShiftMmHg(this.peepCmH2O);
  }
}
