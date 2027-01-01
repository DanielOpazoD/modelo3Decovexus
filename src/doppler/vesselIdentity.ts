import { classifyPortal } from '../vexus/classification';
import { VESSEL_META, type VesselId, type VesselSystem } from '../physiology/vessels';
import type { GateComposition } from './sampleVolume';

/**
 * Identidad del vaso de la puerta (decisión 94). La fila del protocolo dice qué vaso se mide y la medición lee su onda
 * con las reglas de ESE vaso (S/D de la suprahepática, PF de la porta, continuidad de la interlobar): medida sobre otro
 * vaso, una porta daba «leve (S<D)» en la fila de la suprahepática, una suprahepática «PF 117 %, grave» en la de la
 * porta y «bifásico» en la renal, todo con el visto bueno de la calidad. Un equipo no sabe qué vaso hay bajo la
 * puerta; el simulador sí (la sangre del volumen de muestra, la misma que forma el espectro) y lo usa como lo haría el
 * supervisor junto al alumno: la captura se rechaza con un mensaje formativo y no entra en el grado.
 */
export type ProtocolVessel = 'hepatic' | 'portal' | 'renal';

/** Sistemas que valen para cada fila: la interlobar comparte la puerta con su arteria (la medición elige la vena). */
const EXPECTED: Record<ProtocolVessel, readonly VesselSystem[]> = {
  hepatic: ['hepaticVein'],
  portal: ['portal'],
  renal: ['interlobarVein', 'interlobarArtery'],
};

/** Nombre del sistema para el alumno, con su artículo. */
export const VESSEL_SYSTEM_TEXT: Record<VesselSystem, string> = {
  systemicArtery: 'arteria sistémica',
  systemicVein: 'vena sistémica',
  ivc: 'la VCI',
  hepaticVein: 'una suprahepática',
  portal: 'la porta',
  hepaticArtery: 'la arteria hepática',
  aorta: 'la aorta',
  visceralArtery: 'una rama visceral de la aorta',
  renalArtery: 'la arteria renal',
  renalVein: 'la vena renal',
  interlobarArtery: 'una arteria interlobar',
  interlobarVein: 'una vena interlobar',
};

/** Una muestra de la composición del volumen de muestra: peso de sangre de cada vaso (fracción del peso del haz). */
export interface GateVesselSample extends Pick<GateComposition, 'vessels' | 'renalProjection'> {
  t: number;
}

/**
 * Peso de sangre acumulado por debajo del cual la puerta no ve ningún vaso (media < 1 % del peso del haz): eso lo
 * juzga la calidad («no hay flujo»), no la identidad.
 */
const MIN_MEAN_BLOOD = 0.01;
/** Parte de la puerta que debe ocupar la sangre portal para medir su PF. [EXTRAPOLACIÓN PROPIA] (decisión 553) */
const PORTAL_MIN_GATE_FILL = 0.25;

/** Peso de sangre de un sistema vascular en una muestra de la puerta. */
function systemBlood(s: GateVesselSample, system: VesselSystem): number {
  let blood = 0;
  for (const [id, weight] of Object.entries(s.vessels) as [VesselId, number][]) if (VESSEL_META[id].system === system) blood += weight;
  return blood;
}

/** Orienta la lectura si dos vasos interlobares aportan sangre en semiplanos opuestos y reproducibles. */
export function renalGateDirection(track: readonly GateVesselSample[], t0: number, t1: number): 1 | -1 | undefined {
  let vein = 0;
  let artery = 0;
  let veinAbs = 0;
  let arteryAbs = 0;
  let n = 0;
  for (const s of track) {
    if (s.t < t0 || s.t >= t1) continue;
    n++;
    if (!s.renalProjection) continue;
    const [v, a] = s.renalProjection;
    vein += v;
    artery += a;
    veinAbs += Math.abs(v);
    arteryAbs += Math.abs(a);
  }
  // Sin separación axial o con signo variable, la geometría no permite elegir un semiplano.
  const min = 0.002 * n;
  if (vein * artery >= 0 || Math.abs(vein) < Math.max(min, 0.85 * veinAbs) || Math.abs(artery) < Math.max(min, 0.85 * arteryAbs))
    return undefined;
  return vein > 0 ? 1 : -1;
}

/** ¿Pasa la sangre del sistema por debajo de `floor` durante un tramo observado de al menos `windowSeconds`? */
function gateDropout(
  track: readonly GateVesselSample[],
  system: VesselSystem,
  t0: number,
  t1: number,
  windowSeconds: number,
  floor: number,
): boolean {
  let start: number | null = null;
  for (const s of track) {
    if (s.t < t0 || s.t > t1) continue;
    if (systemBlood(s, system) >= floor) start = null;
    else {
      start ??= s.t;
      if (s.t - start >= windowSeconds) return true;
    }
  }
  return false;
}

/**
 * Pérdida sostenida de sangre suprahepática en la puerta, no ausencia de caudal.
 * Los extremos observados de un tramo deben abarcar una ventana FFT completa.
 * La composición geométrica conserva sangre cuando el flujo real se detiene;
 * esto no clasifica como mala una pausa venosa fisiológica por sí misma.
 */
export function hepaticGateDropout(track: readonly GateVesselSample[], t0: number, t1: number, windowSeconds: number): boolean {
  return gateDropout(track, 'hepaticVein', t0, t1, windowSeconds, MIN_MEAN_BLOOD);
}

/**
 * La puerta pierde más de la mitad de la sangre portal que llegó a tener en la captura (decisión 294): con la respiración, el
 * vaso se le va de la puerta. La PF de esos latidos no compara el mismo flujo; como supervisor, el simulador pide apnea. Las
 * capturas se separan solas: o no bajan de 0,5 de su máximo o caen por debajo de 0,25. Tampoco vale la puerta que solo roza el
 * vaso (PORTAL_MIN_GATE_FILL): su envolvente la mueve la pared, no el flujo (decisión 553).
 */
export function portalGateDropout(
  track: readonly GateVesselSample[],
  t0: number,
  t1: number,
  windowSeconds: number,
  pf: readonly number[] = [],
): boolean {
  let peak = 0;
  for (const s of track) if (s.t >= t0 && s.t <= t1) peak = Math.max(peak, systemBlood(s, 'portal'));
  // [EXTRAPOLACIÓN PROPIA] Si los latidos cruzan un umbral de PF, tolerar hasta ¼ del haz fuera del vaso (633).
  const minimum = new Set(pf.map(classifyPortal)).size > 1 ? 0.75 : PORTAL_MIN_GATE_FILL;
  return gateDropout(track, 'portal', t0, t1, windowSeconds, Math.max(peak && minimum, 0.5 * peak));
}

/** Pérdida de una vena previamente observada sin huecos en el registro de la puerta. */
export function renalGateExit(track: readonly GateVesselSample[], t0: number, t1: number, windowS: number): boolean {
  let previous = -Infinity;
  let insideSince = Infinity;
  let outsideSince = Infinity;
  let seen = false;
  for (const s of track) {
    if (s.t < t0 || s.t > t1) continue;
    if (s.t - previous > windowS) {
      seen = false;
      insideSince = outsideSince = Infinity;
    }
    previous = s.t;
    const blood = systemBlood(s, 'interlobarVein');
    // Histéresis sobre la composición del haz. Cada estado debe durar una FFT completa.
    insideSince = blood >= 4 * MIN_MEAN_BLOOD ? Math.min(insideSince, s.t) : Infinity;
    outsideSince = blood < MIN_MEAN_BLOOD ? Math.min(outsideSince, s.t) : Infinity;
    if (s.t - insideSince >= windowS) seen = true;
    if (seen && s.t - outsideSince >= windowS) return true;
  }
  return false;
}

/** La pausa sólo es interpretable si la vena siguió en el volumen de muestra durante el latido. */
export function renalGatePresent(track: readonly GateVesselSample[], t0: number, t1: number, windowSeconds: number): boolean {
  let first = Infinity;
  let last = -Infinity;
  let peak = 0;
  for (const s of track) {
    if (s.t < t0 || s.t > t1) continue;
    if (last !== -Infinity && s.t - last > windowSeconds) return false;
    first = Math.min(first, s.t);
    last = Math.max(last, s.t);
    peak = Math.max(peak, systemBlood(s, 'interlobarVein'));
  }
  return (
    first - t0 <= windowSeconds &&
    t1 - last <= windowSeconds &&
    peak >= MIN_MEAN_BLOOD &&
    !gateDropout(track, 'interlobarVein', t0, t1, windowSeconds, Math.max(MIN_MEAN_BLOOD, 0.5 * peak))
  );
}

/**
 * El reparto de la sangre portal entre el tronco y sus ramas cambia durante la captura (decisión 294): la puerta sobre la bifurcación que
 * se mueve con la respiración pasa de un vaso a otro, y la envolvente salta entre sus velocidades sin que cambie el flujo. Rango entre
 * los cuantiles 0,05 y 0,95 de la fracción del tronco, frente a la tolerancia de reproducibilidad geométrica del QC renal (0,15). Medido:
 * ≤ 0,14 en apnea, 0,2–0,5 respirando sobre la bifurcación y 0 en el tronco a ≥ 20 mm. [EXTRAPOLACIÓN PROPIA]
 */
export function portalBranchShift(track: readonly GateVesselSample[], t0: number, t1: number): boolean {
  const shares: number[] = [];
  for (const s of track) {
    if (s.t < t0 || s.t > t1) continue;
    const portal = systemBlood(s, 'portal');
    if (portal >= MIN_MEAN_BLOOD) shares.push((s.vessels.pvTrunk ?? 0) / portal);
  }
  if (!shares.length) return false;
  shares.sort((a, b) => a - b);
  const at = (q: number) => shares[Math.round(q * (shares.length - 1))];
  return at(0.95) - at(0.05) > 0.15;
}

/**
 * Sistema vascular que domina la sangre de la puerta en [t0, t1] (suma de los pesos de sangre de cada muestra), o
 * null si la puerta apenas ve sangre.
 */
export function dominantGateSystem(track: readonly GateVesselSample[], t0: number, t1: number): VesselSystem | null {
  const bySystem = new Map<VesselSystem, number>();
  let n = 0;
  let total = 0;
  for (const s of track) {
    if (s.t < t0 || s.t > t1) continue;
    n++;
    for (const [id, w] of Object.entries(s.vessels) as [VesselId, number][]) {
      const sys = VESSEL_META[id].system;
      bySystem.set(sys, (bySystem.get(sys) ?? 0) + w);
      total += w;
    }
  }
  if (n === 0 || total / n < MIN_MEAN_BLOOD) return null;
  let best: VesselSystem | null = null;
  for (const [sys, w] of bySystem) if (best === null || w > bySystem.get(best)!) best = sys;
  return best;
}

/**
 * Vaso equivocado: el sistema que domina la puerta durante la captura si no es el de la fila; null si es el correcto
 * o si la puerta no ve sangre (la calidad dirá por qué).
 */
export function wrongGateVessel(kind: ProtocolVessel, track: readonly GateVesselSample[], t0: number, t1: number): VesselSystem | null {
  const found = dominantGateSystem(track, t0, t1);
  return found !== null && !EXPECTED[kind].includes(found) ? found : null;
}

/** Texto para el alumno: dónde está la puerta y qué mide la fila. */
export function wrongVesselText(kind: ProtocolVessel, found: VesselSystem): string {
  // El primer sistema es el vaso venoso del protocolo; los siguientes son
  // acompañantes admitidos en la puerta. Compartir esta definición evita que
  // el mensaje y la validación discrepen al modificar el protocolo.
  return `no medible: vaso equivocado, la puerta está en ${VESSEL_SYSTEM_TEXT[found]} (esta fila mide ${VESSEL_SYSTEM_TEXT[EXPECTED[kind][0]]}: en apnea, recoloca la puerta)`;
}
