import type { Simulator } from '../../app/simulator';
import { compoundActive } from '../../ultrasound/compound';
import type { PwCursor } from '../../ultrasound/renderer';

/**
 * Textos de las esquinas del sector. Las escalas se rotulan en sus propias leyendas.
 */
export interface HudInput {
  patientLabel: string;
  frozen: boolean;
  heartRateBpm: number;
  atrialFibrillation: boolean;
  transducerMHz: number;
  depthMm: number;
  gainDb: number;
  dynamicRangeDb: number;
  /** Composición espacial formándose (decisión 58: `compoundActive`, apagada con el color): «CX». */
  compound: boolean;
  /** Reducción de moteado que actúa en esta imagen (decisión 313): «RM n»; 0 con Color, porque se suspende. */
  speckleReduction: number;
  /** Armónica tisular (decisión 77): «THI» delante de la frecuencia de la imagen. */
  harmonic: boolean;
  /** Filtro y cadencia del Color del cuadro en pantalla. */
  color: { enabled: boolean; wallFilterHz: number; frameHz: number };
  gate?: Pick<PwCursor, 'depthMm' | 'gateMm'>;
  mSweepMmS?: number;
  respVolume: number;
}

export interface HudText {
  topLeft: string[];
  topRight: string[];
  bottomRight: string[];
}

const mhz = (v: number) => v.toFixed(1).replace('.', ',');

/**
 * Lo que el HUD dice de la imagen sale del cuadro mostrado (`Simulator.displayed`), como la regla y la barra de color:
 * congelada, en cine o entre adquisiciones, un mando recién movido no reescribe la imagen que ya está en pantalla. La
 * cadencia del color también es la del cuadro; antes del primero, la del equipo (decisión 430).
 */
export function hudImage(
  sim: Pick<Simulator, 'displayed' | 'colorTiming'>,
): Pick<HudInput, 'depthMm' | 'gainDb' | 'dynamicRangeDb' | 'compound' | 'speckleReduction' | 'harmonic' | 'color'> {
  const { bmode, color, frameHz = sim.colorTiming.frameHz } = sim.displayed;
  return {
    depthMm: bmode.depthMm,
    gainDb: bmode.gainDb,
    dynamicRangeDb: bmode.dynamicRangeDb,
    compound: compoundActive(bmode, color),
    speckleReduction: color.enabled ? 0 : bmode.speckleReduction,
    harmonic: bmode.harmonic,
    color: { enabled: color.enabled, wallFilterHz: color.wallFilterHz, frameHz },
  };
}

export function hudText(v: HudInput): HudText {
  const bottomRight: string[] = [];
  if (v.color.enabled) bottomRight.push(`Color · WF ${v.color.wallFilterHz.toFixed(0)} Hz · ${v.color.frameHz.toFixed(0)} Hz`);
  if (v.gate) bottomRight.push(`Puerta PW ${(v.gate.depthMm / 10).toFixed(1)} cm · ${v.gate.gateMm.toFixed(1)} mm`);
  if (!bottomRight.length) {
    const sweep = v.mSweepMmS === undefined ? '' : `M ${v.mSweepMmS} mm/s · `;
    bottomRight.push(`${sweep}resp ${v.respVolume.toFixed(2)}`);
  }
  return {
    topLeft: [v.patientLabel + (v.frozen ? ' · congelada' : '')],
    topRight: [
      `FC ${Math.round(v.heartRateBpm)} lpm · ${v.atrialFibrillation ? 'FA' : 'Sinusal'}`,
      `${v.depthMm / 10} cm · ${v.harmonic ? 'THI ' : ''}${mhz(v.transducerMHz)} MHz · G ${v.gainDb} dB · RD ${v.dynamicRangeDb}` +
        (v.compound ? ' · CX' : '') +
        (v.speckleReduction ? ` · RM ${v.speckleReduction}` : ''),
    ],
    bottomRight,
  };
}

/** FC mostrada como un monitor: media móvil (en FA el RR latido a latido salta). */
/**
 * FC del monitor: media móvil de los RR ya vividos (entre dos R), como un equipo real; el RR del latido en curso aún no ha
 * ocurrido (decisión 442). La primera lectura sale del RR programado. Al cargar un caso se conserva la última lectura
 * hasta observar un RR completo del nuevo reloj.
 */
export class HeartRateDisplay {
  private value = 0;
  private lastR = NaN;
  private lived = NaN;
  resetRrHistory(): void {
    this.lastR = NaN;
    this.lived = NaN;
  }

  update(lastR: number, rrSeconds: number, dtSeconds: number): number {
    if (lastR !== this.lastR) {
      this.lived = lastR > this.lastR ? lastR - this.lastR : NaN;
      this.lastR = lastR;
    }
    if (!this.value) this.value = 60 / (this.lived || rrSeconds);
    else if (this.lived) this.value += (60 / this.lived - this.value) * Math.min(1, dtSeconds * 1.5);
    return this.value;
  }
}

/**
 * Una línea `<span>` por texto. Se llama en cada cuadro: reutiliza los `<span>` y solo escribe la línea que cambió, así un
 * HUD quieto (imagen congelada, PW) no fuerza estilo ni layout.
 */
export function renderLines(host: HTMLElement, lines: readonly string[]): void {
  if (host.children.length !== lines.length) host.replaceChildren(...lines.map(() => document.createElement('span')));
  lines.forEach((l, i) => {
    const s = host.children[i];
    if (s.textContent !== l) s.textContent = l;
  });
}
