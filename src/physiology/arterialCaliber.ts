import { gauss, type Beat } from './rhythm';
import { LV_EJECTION_DELAY_S } from './ventricles';

export interface ArterialMechanics {
  pulsePressureMmHg: number;
  diastolicPulse: number;
  compliancePerMmHg: number;
}

// Apertura aórtica, tránsito a la hepática y dos constantes arteriales en serie [EXTRAPOLACIÓN PROPIA].
const HEPATIC_DELAY_S = LV_EJECTION_DELAY_S + 0.017;
const HEPATIC_RISE_S = 0.026;
const HEPATIC_RUNOFF_S = 0.175;

/** Respuesta causal de la presión pulsátil a la eyección; el caudal se calcula en la red (decisión 485). */
export class HepaticArterialPulse {
  private slow = 0;
  private fast = 0;
  private onset = -Infinity;
  private mean: number;
  private readonly slowDecay: number;
  private readonly fastDecay: number;

  constructor(dt: number, rr: number) {
    this.slowDecay = Math.exp(-dt / HEPATIC_RUNOFF_S);
    this.fastDecay = Math.exp(-dt / HEPATIC_RISE_S);
    this.mean = ((HEPATIC_RUNOFF_S - HEPATIC_RISE_S) * Math.sqrt(rr / 0.8)) / rr;
  }

  step(t: number, beat: Beat, meanWeight: number): number {
    this.slow *= this.slowDecay;
    this.fast *= this.fastDecay;
    const onset = beat.tR + HEPATIC_DELAY_S;
    if (onset > this.onset && t >= onset) {
      this.onset = onset;
      this.slow += beat.systoleScale * Math.exp((onset - t) / HEPATIC_RUNOFF_S);
      this.fast += beat.systoleScale * Math.exp((onset - t) / HEPATIC_RISE_S);
    }
    const pulse = this.slow - this.fast;
    this.mean += (pulse - this.mean) * meanWeight;
    return (0.67 + 1.82 * pulse) / (0.67 + 1.82 * this.mean);
  }
}

/**
 * Ddiast = 20 mm, ΔD nominal = 1,6 mm (8 %); 2 mm falla PSV sin compensar Q. EXTRAPOLACIÓN PROPIA / NEEDS_CALIBRATION.
 * El máximo nominal de las dos gaussianas es 1,0569487134195235 sobre el pie −0,3.
 * Referencia fija: NO se renormaliza con el máximo futuro de cada latido (FA incluida).
 * P* = Pmedia + 18·pulse; PdiastRef = Pmedia − 5,4 mmHg. Decisión 313.
 */
export const AORTA_MECHANICS: Readonly<ArterialMechanics> = {
  pulsePressureMmHg: 18,
  diastolicPulse: -0.3,
  compliancePerMmHg: 0.08 / (18 * 1.0569487134195235),
};

/** Área de las dos gaussianas de un latido con escala sistólica 1 (s). */
const PULSE_AREA_S = Math.sqrt(2 * Math.PI) * (0.06 + 0.4 * 0.09);

/**
 * Media del pulso crudo con RR regular `rr0` (área del latido, ∝ su escala sistólica, sobre el RR): solo es cero a
 * ≈ 75 lpm. Arranca la media móvil causal con la que el motor centra lo que entra en la red.
 */
export function nominalPulseMean(rr0: number): number {
  return -0.3 + (PULSE_AREA_S * Math.sqrt(rr0 / 0.8)) / rr0;
}

/** Mismo contorno arterial de la red; el retraso mecánico ya está en los centros de las gaussianas. */
export function arterialCaliberAt({ t, beats, mechanics }: { t: number; beats: readonly Beat[]; mechanics: ArterialMechanics }): {
  pulse: number;
  radiusScale: number;
  radiusScaleRateS: number;
} {
  let pulse = -0.3;
  let rate = 0;
  for (const b of beats) {
    const s = b.systoleScale;
    const tau = t - b.tR;
    const a = gauss(tau - 0.12 * s, 0.06 * s);
    const c = 0.4 * gauss(tau - 0.3 * s, 0.09 * s);
    pulse += a + c;
    rate -= (a * (tau - 0.12 * s)) / (0.06 * s) ** 2 + (c * (tau - 0.3 * s)) / (0.09 * s) ** 2;
  }
  const gain = mechanics.compliancePerMmHg * mechanics.pulsePressureMmHg;
  return { pulse, radiusScale: 1 + gain * (pulse - mechanics.diastolicPulse), radiusScaleRateS: gain * rate };
}
