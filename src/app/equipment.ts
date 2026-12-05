import { effectiveWallFilterCutoff } from '../core/highPass';
import type { BModeSettings, ColorSettings } from '../ultrasound/renderer';
import { TGC_BANDS } from '../ultrasound/tgcBands';
import type { EquipmentSettings, PwSettings } from './simulator';

/**
 * Estado del ecógrafo como modelo de dominio (Fase 1): inmutable, cambiado solo por comandos y
 * siempre normalizado con las invariantes físicas del equipo. Antes la UI, el teclado y el clic
 * sobre la imagen mutaban `sim.bmode/color/pw` directamente y cada uno aplicaba (o no) sus
 * propios límites: al reducir la profundidad la puerta PW o la caja de color quedaban fuera de
 * la imagen, y la PRF podía superar lo que permite la profundidad.
 */
export type ImagingMode = 'B' | 'M' | 'color' | 'pw' | 'triplex';

/** El modo lleva color: color solo o tríplex (color + PW, decisión 66). */
export const modeHasColor = (m: ImagingMode): boolean => m === 'color' || m === 'triplex';
/** El modo lleva PW: dúplex (B + PW) o tríplex. */
export const modeHasPw = (m: ImagingMode): boolean => m === 'pw' || m === 'triplex';

export function modeFrom(color: boolean, pw: boolean): ImagingMode {
  return color ? (pw ? 'triplex' : 'color') : pw ? 'pw' : 'B';
}

/**
 * Pulsar Color o PW en el equipo (decisión 66): alterna esa función y conserva la otra, como en un
 * ecógrafo real (PW con el color encendido da el tríplex; volver a pulsar PW deja el color). Desde el modo M
 * (decisión 80) enciende solo esa función.
 */
export function toggleMode(m: ImagingMode, key: 'color' | 'pw'): ImagingMode {
  const color = modeHasColor(m);
  const pw = modeHasPw(m);
  return key === 'color' ? modeFrom(!color, pw) : modeFrom(color, !pw);
}

/** Pulsar M (decisión 80): el modo M, que excluye Color y PW; otra vez, 2D. */
export const toggleM = (m: ImagingMode): ImagingMode => (m === 'M' ? 'B' : 'M');

export type EquipmentCommand =
  | { type: 'bmode'; patch: Partial<BModeSettings> }
  | { type: 'color'; patch: Partial<ColorSettings> }
  | { type: 'pw'; patch: Partial<PwSettings> }
  | { type: 'mode'; mode: ImagingMode }
  | { type: 'stepDepth'; deltaMm: number }
  | { type: 'stepGain'; deltaDb: number }
  | { type: 'tgc'; band: number; db: number }
  /**
   * Composición espacial (decisión 58): el conmutador del equipo. Solo se forma con el color apagado
   * (`compoundActive`); el conmutador se conserva al abrir y cerrar el color.
   */
  | { type: 'compound'; enabled: boolean }
  /** Armónica tisular (decisión 77): el conmutador del equipo; solo cambia el modo B. */
  | { type: 'harmonic'; enabled: boolean }
  /** Centra la caja de color en (θ, r) conservando su tamaño. */
  | { type: 'centerColorBox'; theta: number; r: number }
  /** Escala la caja de color alrededor de su centro. */
  | { type: 'scaleColorBox'; factor: number }
  /** Coloca la puerta PW; el arrastre en tríplex centra también la caja, incluso dentro de ella. */
  | { type: 'placeGate'; theta: number; r: number; withColorBox?: boolean }
  /** Coloca la línea M (decisión 80) en el ángulo de línea θ. */
  | { type: 'placeMLine'; theta: number };

/** Contexto físico que fija los límites: semiángulo del sector y velocidad de reconstrucción. */
export interface EquipmentContext {
  halfSectorRad: number;
  cMmS: number;
}

/** Límites del equipo (deslizadores, atajos y normalización comparten estos valores). */
export const EQUIPMENT_LIMITS = {
  depthMm: { min: 60, max: 240, step: 5 },
  gainDb: { min: -20, max: 20, step: 1 },
  focusMm: { min: 20, max: 240 },
  dynamicRangeDb: { min: 40, max: 80 },
  persistence: { min: 0, max: 0.8 },
  tgcDb: { min: -15, max: 15 },
  prfHz: { min: 250, max: 12_000 },
  gateMm: { min: 1, max: 20 },
  colorGainDb: { min: -20, max: 24, step: 1 },
  colorBox: { minWidthRad: 0.06, minDepthMm: 10, minR0Mm: 5 },
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * PRF máxima sin ambigüedad de profundidad para un reflector a `depthMm`: el eco debe volver
 * antes del siguiente pulso (PRF ≤ c / 2d). Sin PRF alta (HPRF), como el equipo de referencia.
 */
export function maxPrfForDepth(depthMm: number, cMmS: number): number {
  return Math.min(EQUIPMENT_LIMITS.prfHz.max, cMmS / (2 * Math.max(1, depthMm)));
}

/** Aplica todas las invariantes. Idempotente: normalizar dos veces no cambia nada. */
export function normalizeEquipment(e: EquipmentSettings, ctx: EquipmentContext): EquipmentSettings {
  const L = EQUIPMENT_LIMITS;
  const hs = ctx.halfSectorRad;
  const depth = clamp(e.bmode.depthMm, L.depthMm.min, L.depthMm.max);
  const bmode: BModeSettings = {
    ...e.bmode,
    depthMm: depth,
    focusMm: clamp(e.bmode.focusMm, L.focusMm.min, depth),
    gainDb: clamp(e.bmode.gainDb, L.gainDb.min, L.gainDb.max),
    dynamicRangeDb: clamp(e.bmode.dynamicRangeDb, L.dynamicRangeDb.min, L.dynamicRangeDb.max),
    persistence: clamp(e.bmode.persistence, L.persistence.min, L.persistence.max),
    speckleReduction: e.bmode.speckleReduction === 2 ? 2 : e.bmode.speckleReduction === 1 ? 1 : 0,
    // siempre TGC_BANDS bandas: un parche corto no deja deslizadores sin estado ni valores viejos en `uTgc`
    tgcDb: Array.from({ length: TGC_BANDS }, (_, i) => clamp(e.bmode.tgcDb[i] ?? 0, L.tgcDb.min, L.tgcDb.max)),
  };
  // Caja de color: dentro del sector y de la profundidad, con un tamaño mínimo
  const c = e.color;
  const width = clamp(Math.abs(c.theta1 - c.theta0), L.colorBox.minWidthRad, 2 * hs);
  const thetaMid = clamp((c.theta0 + c.theta1) / 2, -hs + width / 2, hs - width / 2);
  const span = clamp(Math.abs(c.r1 - c.r0), L.colorBox.minDepthMm, depth - L.colorBox.minR0Mm);
  const rMid = clamp((c.r0 + c.r1) / 2, L.colorBox.minR0Mm + span / 2, depth - span / 2);
  const r1 = rMid + span / 2;
  const colorPrf = clamp(c.prfHz, L.prfHz.min, maxPrfForDepth(r1, ctx.cMmS));
  const color: ColorSettings = {
    ...c,
    theta0: thetaMid - width / 2,
    theta1: thetaMid + width / 2,
    r0: rMid - span / 2,
    r1,
    prfHz: colorPrf,
    wallFilterHz: effectiveWallFilterCutoff(c.wallFilterHz, colorPrf),
    gainDb: clamp(c.gainDb, L.colorGainDb.min, L.colorGainDb.max),
  };
  // Puerta PW: dentro del sector y de la imagen; PRF limitada por su profundidad
  const p = e.pw;
  const gateMm = clamp(p.gateMm, L.gateMm.min, L.gateMm.max);
  const gateDepth = clamp(p.depthMm, 5 + gateMm / 2, depth - gateMm / 2);
  const pwPrf = clamp(p.prfHz, L.prfHz.min, maxPrfForDepth(gateDepth + gateMm / 2, ctx.cMmS));
  const pw: PwSettings = {
    ...p,
    gateMm,
    theta: clamp(p.theta, -hs, hs),
    depthMm: gateDepth,
    prfHz: pwPrf,
    baselineShift: clamp(p.baselineShift, -0.5, 0.5),
    baselineAuto: p.baselineAuto ?? p.baselineShift === 0,
    wallFilterHz: effectiveWallFilterCutoff(p.wallFilterHz, pwPrf),
  };
  return { bmode, color, pw, mmode: { ...e.mmode, theta: clamp(e.mmode.theta, -hs, hs) } };
}

/** El centro de la puerta PW está dentro de la caja de color. */
export function gateInColorBox(e: Pick<EquipmentSettings, 'color' | 'pw'>): boolean {
  const c = e.color;
  const p = e.pw;
  return p.theta >= c.theta0 && p.theta <= c.theta1 && p.depthMm >= c.r0 && p.depthMm <= c.r1;
}

/** Reductor puro: estado + comando → estado normalizado. */
export function reduceEquipment(e: EquipmentSettings, cmd: EquipmentCommand, ctx: EquipmentContext): EquipmentSettings {
  let next: EquipmentSettings;
  switch (cmd.type) {
    case 'bmode':
      next = { ...e, bmode: { ...e.bmode, ...cmd.patch } };
      break;
    case 'color':
      next = { ...e, color: { ...e.color, ...cmd.patch } };
      break;
    case 'pw':
      next = {
        ...e,
        pw: {
          ...e.pw,
          ...(cmd.patch.baselineShift === undefined ? {} : { baselineAuto: false }),
          ...(cmd.patch.prfHz === undefined ? {} : { scaleAuto: false }),
          ...cmd.patch,
        },
      };
      break;
    case 'mode': {
      next = {
        ...e,
        color: { ...e.color, enabled: modeHasColor(cmd.mode) },
        pw: { ...e.pw, enabled: modeHasPw(cmd.mode) },
        mmode: { ...e.mmode, enabled: cmd.mode === 'M' },
      };
      // Tríplex (decisión 66): el PW que se abre con el color encendido pone la puerta en el centro de la caja si
      // estaba fuera de ella, como el equipo real (el color señala el vaso; la puerta va a donde se mira); el color
      // que se abre con el PW encendido centra la caja en la puerta
      if (next.color.enabled && next.pw.enabled && !gateInColorBox(e)) {
        if (!e.pw.enabled) {
          next = { ...next, pw: { ...next.pw, theta: (e.color.theta0 + e.color.theta1) / 2, depthMm: (e.color.r0 + e.color.r1) / 2 } };
        } else if (!e.color.enabled) {
          next = centerBox(next, e.pw.theta, e.pw.depthMm);
        }
      }
      break;
    }
    case 'stepDepth':
      next = { ...e, bmode: { ...e.bmode, depthMm: e.bmode.depthMm + cmd.deltaMm } };
      break;
    case 'stepGain':
      next = { ...e, bmode: { ...e.bmode, gainDb: e.bmode.gainDb + cmd.deltaDb } };
      break;
    case 'compound':
      next = { ...e, bmode: { ...e.bmode, compound: cmd.enabled } };
      break;
    case 'harmonic':
      next = { ...e, bmode: { ...e.bmode, harmonic: cmd.enabled } };
      break;
    case 'tgc': {
      const tgcDb = [...e.bmode.tgcDb];
      if (cmd.band >= 0 && cmd.band < TGC_BANDS) tgcDb[cmd.band] = cmd.db;
      next = { ...e, bmode: { ...e.bmode, tgcDb } };
      break;
    }
    case 'centerColorBox':
      next = centerBox(e, cmd.theta, cmd.r);
      break;
    case 'scaleColorBox': {
      const c = e.color;
      const tm = (c.theta0 + c.theta1) / 2;
      const hw = ((c.theta1 - c.theta0) / 2) * cmd.factor;
      const rm = (c.r0 + c.r1) / 2;
      const hr = ((c.r1 - c.r0) / 2) * cmd.factor;
      next = { ...e, color: { ...c, theta0: tm - hw, theta1: tm + hw, r0: rm - hr, r1: rm + hr } };
      break;
    }
    case 'placeGate':
      next = { ...e, pw: { ...e.pw, theta: cmd.theta, depthMm: cmd.r } };
      if (cmd.withColorBox && e.color.enabled && e.pw.enabled) next = centerBox(next, cmd.theta, cmd.r);
      break;
    case 'placeMLine':
      next = { ...e, mmode: { ...e.mmode, theta: cmd.theta } };
      break;
  }
  const out = normalizeEquipment(next, ctx);
  // Invariante del tríplex (decisión 66): la puerta queda siempre dentro de la caja. Si el comando movió la caja
  // (centrarla), la puerta va a su centro; si no (mover la puerta, escalar la caja, cambiar la profundidad), la caja
  // acompaña a la puerta y se centra en ella con su tamaño
  if (out.color.enabled && out.pw.enabled && !gateInColorBox(out)) {
    const c = out.color;
    return normalizeEquipment(
      cmd.type === 'centerColorBox'
        ? { ...out, pw: { ...out.pw, theta: (c.theta0 + c.theta1) / 2, depthMm: (c.r0 + c.r1) / 2 } }
        : centerBox(out, out.pw.theta, out.pw.depthMm),
      ctx,
    );
  }
  return out;
}

/** La caja de color centrada en (θ, r), con su tamaño. */
function centerBox(e: EquipmentSettings, theta: number, r: number): EquipmentSettings {
  const hw = (e.color.theta1 - e.color.theta0) / 2;
  const hr = (e.color.r1 - e.color.r0) / 2;
  return { ...e, color: { ...e.color, theta0: theta - hw, theta1: theta + hw, r0: r - hr, r1: r + hr } };
}

type Listener = (next: EquipmentSettings, prev: EquipmentSettings, cmd: EquipmentCommand) => void;

/**
 * Dueño del estado del equipo: sobrevive a los cambios de caso (el simulador nuevo recibe el
 * mismo estado) y avisa a las vistas en cada cambio, sin sondeo.
 */
export class EquipmentController {
  private listeners = new Set<Listener>();

  constructor(
    private current: EquipmentSettings,
    private readonly ctx: EquipmentContext,
  ) {
    this.current = normalizeEquipment(current, ctx);
  }

  get state(): EquipmentSettings {
    return this.current;
  }

  dispatch(cmd: EquipmentCommand): void {
    const prev = this.current;
    this.current = reduceEquipment(prev, cmd, this.ctx);
    for (const l of this.listeners) l(this.current, prev, cmd);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}
