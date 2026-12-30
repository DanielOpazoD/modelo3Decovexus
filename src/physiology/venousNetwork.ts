import type { PatientState } from './patientState';
import { stepCoupledOutflows } from './coupledOutflow';

/**
 * Red venosa de parámetros concentrados (base D.7, «red mínima propuesta»):
 *
 *   arteria → esplácnico (C_sp) → porta (R_pv) → sinusoides (C_h) → suprahepáticas
 *   (R_hv, L_hv) → unión cavoauricular (nodo resistivo R_j, sin volumen) → AD
 *   arteria → arteria hepática (R_ha) → sinusoides
 *   arteria → cuerpo inferior (C_lb) → VCI abdominal (ley de tubo, P_ext = P_abd)
 *   → (R_ivc, L_ivc) → unión cavoauricular
 *   arteria → arteria renal (R_ra) → lecho renal (C_k, ambos riñones) → vena renal
 *   (R_rv, L_rv) → VCI abdominal
 *
 * El lecho renal es un órgano encapsulado de baja distensibilidad: la presión de
 * la cava se transmite casi sin amortiguar a la vena interlobar, de donde salen
 * los patrones continuo / bifásico / monofásico del VExUS (D.9) sin regla alguna.
 *
 * Las suprahepáticas desembocan a 1–2 cm de la aurícula (B.2): su presión de
 * salida es prácticamente la auricular, sin el amortiguamiento del tramo
 * abdominal de la cava, que sí se modela como compartimento distensible.
 *
 *   dV_i/dt = ΣQ_entrada − ΣQ_salida ;  P_i = P_ext,i + P_el,i(V_i)
 *   L·dQ/dt = ΔP − R·Q   (ramas con inercia)
 *
 * Nada aquí sabe qué es «VExUS». Las velocidades salen de Q/A (invariante 10.1)
 * con las áreas geométricas del caso. Unidades: mmHg, mL, s.
 * Parámetros: [EXTRAPOLACIÓN PROPIA] / NEEDS_CALIBRATION, ajustados con
 * tools/calibrate.ts para que el avatar basal reproduzca los anclajes de D.4.
 */
export interface NetworkParams {
  /** Presión arterial media (constante del modelo). */
  pArtMean: number;
  /** Amplitud pulsátil arterial (para arteria hepática). */
  pArtPulse: number;
  rArtSplanchnic: number;
  cSplanchnic: number;
  v0Splanchnic: number;
  rPortal: number;
  rHepaticArtery: number;
  /** Distensibilidad sinusoidal a presión elástica de referencia (mL/mmHg). */
  cHepatic: number;
  /** Presión elástica de referencia (mmHg) y constante de rigidización (mmHg). */
  pRefHepatic: number;
  kHepatic: number;
  v0Hepatic: number;
  rHepaticVein: number;
  lHepaticVein: number;
  rArtLowerBody: number;
  cLowerBody: number;
  v0LowerBody: number;
  rLowerBody: number;
  /** Segmento de VCI modelado (mm). */
  ivcLengthMm: number;
  ivcDmaxMm: number;
  ivcP0: number;
  ivcW: number;
  /** Distensibilidad residual en la rama saturada (mm/mmHg). */
  ivcResidual: number;
  rIvcToRa: number;
  lIvcToRa: number;
  /** Resistencia del nodo de unión cavoauricular (sin volumen). */
  rJunction: number;
  /** Lecho renal (ambos riñones): resistencia arterial, distensibilidad, salida venosa. */
  rRenalArtery: number;
  cRenal: number;
  v0Renal: number;
  rRenalVein: number;
  lRenalVein: number;
}

export function defaultNetworkParams(p: PatientState): NetworkParams {
  const sv = p.stressedVolume;
  const reservoirCompliance = p.venousReservoirCompliance ?? 1;
  return {
    pArtMean: 90,
    pArtPulse: 18,
    rArtSplanchnic: 4.8 / sv,
    cSplanchnic: 40 * reservoirCompliance,
    v0Splanchnic: 0,
    rPortal: 0.2 * p.liver.sinusoidalResistance,
    rHepaticArtery: 16,
    cHepatic: 12 * p.liver.compliance,
    pRefHepatic: 1,
    kHepatic: 12,
    v0Hepatic: 0,
    rHepaticVein: 0.06,
    lHepaticVein: 0.004,
    rArtLowerBody: 2.4 / sv,
    cLowerBody: 60 * reservoirCompliance,
    v0LowerBody: 0,
    rLowerBody: 0.08,
    ivcLengthMm: 150,
    ivcDmaxMm: 30,
    ivcP0: 0.0,
    ivcW: 3.0,
    ivcResidual: 0.1,
    rIvcToRa: 0.03,
    lIvcToRa: 0.0015,
    rJunction: 0.01,
    // Flujo renal total ≈ 1,2 L/min (20 mL/s) con P_art − P_k ≈ 75 mmHg → R ≈ 3,75;
    // C_k y R_rv (τ ≈ 0,45 s) ajustadas para que el sano sea «continuo» (mín/máx ≈ 0,4)
    // y la congestión grave «monofásica» sin reglas (tools/calibrate.ts) [EXTRAPOLACIÓN PROPIA]
    rRenalArtery: 3.75,
    cRenal: 4.5,
    v0Renal: 0,
    rRenalVein: 0.1,
    lRenalVein: 0.002,
  };
}

export interface NetworkState {
  vSplanchnic: number;
  vHepatic: number;
  vLowerBody: number;
  vIvc: number;
  qHepaticVein: number;
  qIvcToRa: number;
  vRenal: number;
  qRenalVein: number;
}

export interface NetworkOutputs {
  pSplanchnic: number;
  pHepatic: number;
  pLowerBody: number;
  pIvc: number;
  pIvcTransmural: number;
  qPortal: number;
  qHepaticArtery: number;
  qHepaticVein: number;
  qLowerBody: number;
  qIvcToRa: number;
  /** Presión en la unión cavoauricular (salida de las suprahepáticas). */
  pJunction: number;
  ivcDiameterEqMm: number;
  ivcAreaMm2: number;
  /** Lecho renal (ambos riñones): presión venosa intrarrenal y caudales totales. */
  pRenal: number;
  qRenalArtery: number;
  qRenalVein: number;
}

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));
const logit = (y: number): number => Math.log(y / (1 - y));

/**
 * Compartimento sinusoidal con rigidización: dV/dP = C0·exp(−(P−Pref)/k), es
 * decir V(P) = V0 + C0·k·(1 − exp(−(P−Pref)/k)). Un hígado congestivo distendido
 * transmite más la presión (D.7, «amortiguación portal»); no es un ajuste por caso. El estado guarda V − V0 referido a
 * P_ref (V0 = 0), no el volumen total: por debajo de P_ref es negativo y la ley no lo acota; lo acota la cascada de la
 * salida (P_el > −4 mmHg).
 */
export function hepaticVolumeFromPressure(pEl: number, k: NetworkParams): number {
  return k.v0Hepatic + k.cHepatic * k.kHepatic * (1 - Math.exp(-(pEl - k.pRefHepatic) / k.kHepatic));
}

export function hepaticPressureFromVolume(v: number, k: NetworkParams): number {
  const x = (v - k.v0Hepatic) / (k.cHepatic * k.kHepatic);
  return k.pRefHepatic - k.kHepatic * Math.log(Math.max(1e-6, 1 - x));
}

/**
 * Escala de radio de las suprahepáticas para la anatomía, Q/A y la resistencia de salida.
 * La referencia es Ptm = 2 mmHg (P hepática 7 y PIA 5). Área residual del 25 %.
 * El parénquima sostiene la luz entre −1 y 1,7 mmHg. Con mayor compresión cede el vaso;
 * por encima de 10 mmHg la pared distendida vuelve a limitar el área [EXTRAPOLACIÓN PROPIA].
 */
export function hvRadiusScaleFromPtm(transmuralMmHg: number): number {
  const supportedMmHg = Math.min(2.7, Math.max(0, 1.7 - transmuralMmHg));
  const distendedMmHg = Math.max(0, transmuralMmHg - 10);
  return Math.sqrt(Math.max(0.25, 1 + 0.16 * (transmuralMmHg - 2) + 0.12 * supportedMmHg - 0.07 * distendedMmHg));
}

/**
 * Resistor de Starling (Fase 0, hallado por las pruebas de propiedades): una vena que
 * colapsa LIMITA el caudal. Por debajo del calibre crítico la resistencia crece como
 * Poiseuille (R ∝ 1/r⁴ ∝ 1/A²); por encima no cambia nada, así que los casos calibrados
 * (VCI ≥ 11 mm, suprahepáticas ≥ 0,9) no se alteran. Sin esto, una VCI colapsada a 0,5 mm
 * con presión auricular de −10 mmHg daba velocidades Q/A de 288 m/s.
 */
export const IVC_CRITICAL_DIAMETER_MM = 8;
/** Diámetro del lumen residual de una VCI totalmente colapsada (mm). */
export const IVC_RESIDUAL_LUMEN_MM = 3;
export const HV_CRITICAL_RADIUS_SCALE = 0.8;
/**
 * Cascada abdominal de la salida hepática: con la PIA por encima de la presión hepática, la salida intraabdominal colapsa
 * como la VCI, desde la transmural de su calibre crítico (8 mm ↔ −3 mmHg), con el área relativa lineal hasta cerrarse
 * `HV_COLLAPSE_WIDTH_MMHG` más abajo. La presión hepática sigue entonces a la PIA (≈ PIA − 3,6) y la esplácnica con ella
 * [EXTRAPOLACIÓN PROPIA].
 */
export const HV_COLLAPSE_TRANSMURAL_MMHG = -3;
const HV_COLLAPSE_WIDTH_MMHG = 1;
export function collapseResistanceFactor(caliberRatio: number): number {
  const r = Math.max(1e-3, caliberRatio);
  return r >= 1 ? 1 : 1 / (r * r * r * r);
}

/** Diámetro equivalente de la VCI en función de la presión transmural (ley de tubo). */
export function ivcDiameterFromPtm(ptm: number, k: NetworkParams): number {
  const s = sigmoid((ptm - k.ivcP0) / k.ivcW);
  const residual = k.ivcResidual * Math.max(0, ptm - k.ivcP0);
  return Math.max(1.5, k.ivcDmaxMm * s + residual);
}

/** Inversa numérica de la ley de tubo: diámetro → presión transmural. */
export function ivcPtmFromDiameter(d: number, k: NetworkParams): number {
  // Newton sobre f(ptm) = D(ptm) − d, partiendo de la inversa de la sigmoide.
  const y = Math.min(0.995, Math.max(0.005, d / k.ivcDmaxMm));
  let ptm = k.ivcP0 + k.ivcW * logit(y);
  for (let i = 0; i < 12; i++) {
    const f = ivcDiameterFromPtm(ptm, k) - d;
    const h = 1e-3;
    const df = (ivcDiameterFromPtm(ptm + h, k) - ivcDiameterFromPtm(ptm - h, k)) / (2 * h);
    if (Math.abs(df) < 1e-9) break;
    const step = f / df;
    ptm -= step;
    if (Math.abs(step) < 1e-6) break;
  }
  return ptm;
}

/**
 * Factor de un caudal arterial pulsátil, (1 + g·p) / (1 + g·p̄), con p̄ la media móvil causal del pulso (motor,
 * `PULSE_MEAN_TAU_S`): media 1 a cualquier FC, y p̄ cambia tan despacio frente al latido que conserva el IR.
 */
export function pulseGain(gain: number, pulse: number, pulseMean: number): number {
  return (1 + gain * pulse) / (1 + gain * pulseMean);
}

export class VenousNetwork {
  state: NetworkState;
  readonly k: NetworkParams;
  private outputs: NetworkOutputs;

  constructor(params: NetworkParams, initial: { pSplanchnic: number; pHepatic: number; pLowerBody: number; pIvcTransmural: number }) {
    this.k = params;
    const k = params;
    const dIvc = ivcDiameterFromPtm(initial.pIvcTransmural, k);
    this.state = {
      vSplanchnic: k.v0Splanchnic + k.cSplanchnic * initial.pSplanchnic,
      vHepatic: hepaticVolumeFromPressure(initial.pHepatic, k),
      vLowerBody: k.v0LowerBody + k.cLowerBody * initial.pLowerBody,
      vIvc: (Math.PI * dIvc * dIvc * 0.25 * k.ivcLengthMm) / 1000,
      qHepaticVein: 0,
      qIvcToRa: 0,
      vRenal: k.v0Renal + k.cRenal * (initial.pIvcTransmural + 1),
      qRenalVein: 0,
    };
    this.outputs = this.evaluate(0, initial.pIvcTransmural + 5, 5);
  }

  get last(): NetworkOutputs {
    return this.outputs;
  }

  private ivcGeometry(vIvc: number): { d: number; area: number; ptm: number } {
    const k = this.k;
    const areaMm2 = (Math.max(1e-3, vIvc) * 1000) / k.ivcLengthMm;
    const d = 2 * Math.sqrt(areaMm2 / Math.PI);
    return { d, area: areaMm2, ptm: ivcPtmFromDiameter(d, k) };
  }

  /**
   * Evalúa presiones y caudales para el estado actual. `pArtMean`: presión arterial media (mmHg); por omisión la
   * del modelo, y la del lazo cerrado cuando una intervención cambia el gasto (decisión 79). `pArtPulseMean`: media
   * móvil causal del pulso; el pulso entra centrado en ella, así que la media de la red no depende de la FC.
   */
  evaluate(
    pArtPulseFactor: number,
    pRa: number,
    pAbd: number,
    pArtMean = this.k.pArtMean,
    pArtPulseMean = 0,
    hepaticFactor = pulseGain(1.1, pArtPulseFactor, pArtPulseMean),
  ): NetworkOutputs {
    const k = this.k;
    const s = this.state;
    const pSplanchnic = (s.vSplanchnic - k.v0Splanchnic) / k.cSplanchnic;
    const pHepatic = pAbd + hepaticPressureFromVolume(s.vHepatic, k);
    const pLowerBody = (s.vLowerBody - k.v0LowerBody) / k.cLowerBody;
    const geo = this.ivcGeometry(s.vIvc);
    const pIvc = pAbd + geo.ptm;
    const qPortal = (pSplanchnic + pAbd - pHepatic) / k.rPortal;
    const qHepaticArtery = Math.max(0, (pArtMean - pHepatic) / k.rHepaticArtery) * hepaticFactor;
    // El cuerpo inferior está fuera del abdomen: su presión externa es ~0, por lo
    // que una presión abdominal alta reduce su retorno hacia la VCI.
    const qLowerBody = (pLowerBody - pIvc) / k.rLowerBody;
    const pJunction = pRa + k.rJunction * (s.qHepaticVein + s.qIvcToRa);
    // Lecho renal: presión elástica lineal + presión abdominal; la arteria renal es
    // un lecho de baja resistencia (factor 0,8 sobre el pulso → IR 0,53 medido; el mismo en los tres
    // casos porque el pulso es multiplicativo y fijo, `fixed-arterial-resistive-index`).
    const pRenal = pAbd + (s.vRenal - k.v0Renal) / k.cRenal;
    const qRenalArtery = Math.max(0, (pArtMean - pRenal) / k.rRenalArtery) * pulseGain(0.8, pArtPulseFactor, pArtPulseMean);
    return {
      pSplanchnic: pSplanchnic + pAbd,
      pHepatic,
      pLowerBody,
      pIvc,
      pIvcTransmural: geo.ptm,
      qPortal,
      qHepaticArtery,
      qHepaticVein: s.qHepaticVein,
      qLowerBody,
      qIvcToRa: s.qIvcToRa,
      pJunction,
      ivcDiameterEqMm: geo.d,
      ivcAreaMm2: geo.area,
      pRenal,
      qRenalArtery,
      qRenalVein: s.qRenalVein,
    };
  }

  /**
   * Sube (o baja, con `dP` < 0) en `dP` mmHg la presión elástica de todos los compartimentos venosos añadiendo o
   * quitando su volumen: el volumen estresado que el lazo cerrado infunde o retira (decisión 79), repartido como se
   * repartiría sin flujo (la Pmsf sube ΔV/C y cada compartimento con ella). El hígado y la VCI usan su ley no lineal,
   * así que el hígado rígido no se llena de más. Devuelve el volumen movido (mL).
   */
  shiftVenousPressures(dP: number): number {
    const k = this.k;
    const s = this.state;
    const ivcVolume = (ptm: number) => (Math.PI * ivcDiameterFromPtm(ptm, k) ** 2 * 0.25 * k.ivcLengthMm) / 1000;
    const ivcPtm = this.ivcGeometry(s.vIvc).ptm;
    const moved = {
      vSplanchnic: k.cSplanchnic * dP,
      vHepatic: hepaticVolumeFromPressure(hepaticPressureFromVolume(s.vHepatic, k) + dP, k) - s.vHepatic,
      vLowerBody: k.cLowerBody * dP,
      vIvc: ivcVolume(ivcPtm + dP) - ivcVolume(ivcPtm),
      vRenal: k.cRenal * dP,
    };
    let total = 0;
    for (const key of Object.keys(moved) as Array<keyof typeof moved>) {
      s[key] += moved[key];
      total += moved[key];
    }
    return total;
  }

  /**
   * Integra un paso `dt` (s) con Euler semi-implícito y subpasos. `pRa`, `pAbd`, `pArtMean` y
   * `pArtPulseMean` son condiciones de contorno del paso; `pArtPulseFactor` ∈ [−0,5, 1].
   */
  step(
    dt: number,
    pArtPulseFactor: number,
    pRa: number,
    pAbd: number,
    pArtMean = this.k.pArtMean,
    pArtPulseMean = 0,
    hepaticFactor = pulseGain(1.1, pArtPulseFactor, pArtPulseMean),
  ): NetworkOutputs {
    const k = this.k;
    const sub = 4;
    const h = dt / sub;
    for (let i = 0; i < sub; i++) {
      const o = this.evaluate(pArtPulseFactor, pRa, pAbd, pArtMean, pArtPulseMean, hepaticFactor);
      const s = this.state;
      const pArtIn = pArtMean + k.pArtPulse * (pArtPulseFactor - pArtPulseMean);
      const qArtSp = (pArtIn - o.pSplanchnic) / k.rArtSplanchnic;
      const qArtLb = (pArtIn - o.pLowerBody) / k.rArtLowerBody;
      // Ramas con inercia
      // Resistores de Starling: suprahepáticas y VCI colapsadas limitan su propio caudal; la salida hepática, además,
      // por su transmural (cascada abdominal)
      const hvTransmural = o.pHepatic - pAbd;
      const hvArea = Math.max(0, 1 + (hvTransmural - HV_COLLAPSE_TRANSMURAL_MMHG) / HV_COLLAPSE_WIDTH_MMHG);
      const rHv =
        k.rHepaticVein *
        collapseResistanceFactor(hvRadiusScaleFromPtm(hvTransmural) / HV_CRITICAL_RADIUS_SCALE) *
        collapseResistanceFactor(Math.sqrt(hvArea));
      const rIvc = k.rIvcToRa * collapseResistanceFactor(o.ivcDiameterEqMm / IVC_CRITICAL_DIAMETER_MM);
      // Término resistivo implícito: estable aunque el colapso multiplique R por 10⁴
      // (explícito exigiría h·R/L < 2); para calibres normales difiere en O((h·R/L)²).
      // Pérdida adicional de carga al superar tres veces el flujo bilateral nominal (20 mL/s).
      // 0,002 mmHg·s²/mL² aporta 1,4 mmHg a ±70 mL/s, opuesta al flujo en los dos sentidos.
      // Aproximación agregada, sin umbral clínico (610). Tratar el término adicional de forma implícita.
      const excessResistance = 0.002 * Math.max(0, Math.abs(s.qRenalVein) - 60);
      const dQrv = (o.pRenal - o.pIvc - k.rRenalVein * s.qRenalVein) / k.lRenalVein;
      [s.qHepaticVein, s.qIvcToRa] = stepCoupledOutflows(
        h,
        { flow: s.qHepaticVein, pressure: o.pHepatic, resistance: rHv, inertance: k.lHepaticVein },
        { flow: s.qIvcToRa, pressure: o.pIvc, resistance: rIvc, inertance: k.lIvcToRa },
        pRa,
        k.rJunction,
      );
      s.qRenalVein = (s.qRenalVein + dQrv * h) / (1 + (h * excessResistance) / k.lRenalVein);
      // Compartimentos
      s.vSplanchnic += (qArtSp - o.qPortal) * h;
      s.vHepatic += (o.qPortal + o.qHepaticArtery - s.qHepaticVein) * h;
      s.vLowerBody += (qArtLb - o.qLowerBody) * h;
      s.vRenal += (o.qRenalArtery - s.qRenalVein) * h;
      s.vIvc += (o.qLowerBody + s.qRenalVein - s.qIvcToRa) * h;
      // Lumen residual de la VCI colapsada (pliegues de la pared, ≈ 3 mm): nunca se vacía del
      // todo; con el resistor de Starling el caudal de salida ya es mínimo a ese calibre.
      const vIvcMin = (Math.PI * (IVC_RESIDUAL_LUMEN_MM / 2) ** 2 * k.ivcLengthMm) / 1000;
      if (s.vIvc < vIvcMin) s.vIvc = vIvcMin;
    }
    this.outputs = this.evaluate(pArtPulseFactor, pRa, pAbd, pArtMean, pArtPulseMean, hepaticFactor);
    return this.outputs;
  }
}
