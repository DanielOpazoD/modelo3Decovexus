import type { SpectralInterval } from '../doppler/renalStasis';
import { spectrumRowOf } from './captureOverlay';
import { labelFont } from './canvasText';

export interface SpectrumAxes {
  start: number;
  end: number;
  prfHz: number;
  nyquistCms: number;
  baselineShift: number;
  invert: boolean;
}

export interface SpectralPoint {
  t: number;
  fHz: number;
}

export interface CaliperLayer {
  beat: SpectralInterval;
  marks: readonly (SpectralPoint | null)[];
  labels: readonly string[];
  selected: number;
  pauses: readonly SpectralInterval[];
}

export function spectrumPoint(axes: SpectrumAxes, x: number, y: number): SpectralPoint {
  return {
    t: axes.start + x * (axes.end - axes.start),
    fHz: axes.prfHz * ((axes.invert ? y : 1 - y) - 0.5 + axes.baselineShift),
  };
}

/** Valor rotulado en la regla PW para la frecuencia marcada y la corrección en pantalla. */
export function caliperVelocity(axes: SpectrumAxes, fHz: number): number {
  const row = spectrumRowOf(fHz, axes.prfHz, axes, 1);
  return axes.nyquistCms * (1 - 2 * row + 2 * axes.baselineShift * (axes.invert ? -1 : 1));
}

export function drawCalipers(ctx: CanvasRenderingContext2D, axes: SpectrumAxes, layer: CaliperLayer, scale: number): void {
  const { width, height } = ctx.canvas;
  const x = (t: number) => ((t - axes.start) / (axes.end - axes.start)) * width;
  ctx.save();
  ctx.fillStyle = '#44d9cd20';
  ctx.fillRect(x(layer.beat[0]), 0, x(layer.beat[1]) - x(layer.beat[0]), height);
  ctx.fillStyle = '#44d9cd38';
  for (const [a, b] of layer.pauses) ctx.fillRect(x(a), 0, x(b) - x(a), height);
  ctx.font = labelFont(scale);
  ctx.strokeStyle = '#78e7dc';
  ctx.fillStyle = '#a8fff4';
  for (const [i, p] of layer.marks.entries()) {
    if (!p) continue;
    const px = x(p.t);
    const y = spectrumRowOf(p.fHz, axes.prfHz, axes, height);
    ctx.lineWidth = (i === layer.selected ? 2 : 1) * scale;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, height);
    ctx.moveTo(px - 7 * scale, y);
    ctx.lineTo(px + 7 * scale, y);
    ctx.stroke();
    const label = layer.labels[i];
    const offset = ctx.measureText(label).width + 5 * scale;
    ctx.fillText(label, px + offset > width ? px - offset : px + 5 * scale, Math.max(13 * scale, y - 5 * scale));
  }
  ctx.restore();
}
