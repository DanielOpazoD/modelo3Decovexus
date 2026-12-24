import { captureNoiseFloorsDb, type SpectralColumn } from './spectral';

/** Extremos de las dos bandas adquiridas, en fracciones de la PRF. */
function bandEdges(columns: readonly SpectralColumn[], prfHz: number, wallHz: number) {
  const floors = captureNoiseFloorsDb(columns);
  const positive: number[] = [];
  const negative: number[] = [];
  let both = 0;
  for (const [i, { powerDb }] of columns.entries()) {
    const n = powerDb.length;
    const low = Math.max(2 / n, (1.6 * wallHz) / prfHz);
    const floor = floors[i];
    let below = 0;
    let above = 0;
    for (let k = 1; k < n; k++) {
      const f = (k - 0.5) / n - 0.5;
      if (Math.abs(f) < low) continue;
      const a = powerDb[k - 1] - floor;
      const b = powerDb[k] - floor;
      if (Math.min(a, b) < 8 || Math.max(a, b) < 12) continue;
      if (f > 0) above = f;
      else below = Math.max(below, -f);
    }
    if (above > 0 && below > 0) both++;
    positive.push(above);
    negative.push(below);
  }
  // La segunda columna más extrema evita perseguir un destello o un bin aislado.
  const estimate = (side: number[]) => side.sort((a, b) => b - a)[1] ?? 0;
  return { hi: estimate(positive), lo: estimate(negative), both };
}

/**
 * Cuánto cambiar la escala PW: se amplía si el trazado llega al borde, en cualquiera de los sentidos. En el riñón se encuadran también los
 * picos de la arteria acompañante y se reduce para la vena lenta; las demás venas solo vuelven a la PRF de su ventana (decisión 551).
 */
export function autoScaleFactor(columns: readonly SpectralColumn[], prfHz: number, wallHz: number, windowPrfHz?: number): number {
  const stride = Math.max(1, Math.ceil(columns.length / 64));
  const sample = columns.filter((_, i) => i % stride === 0);
  if (sample.length < 2) return 1;
  const { hi, lo, both } = bandEdges(sample, prfHz, wallHz);
  const peak = Math.max(hi, lo);
  if (peak >= 0.44) return 1.6;
  // En el riñón, una sola banda al salir del plano no establece el rango necesario para recuperar la otra.
  if (peak >= 0.18 || (!windowPrfHz && both < sample.length / 4)) return 1;
  return Math.min(1, Math.max(windowPrfHz ? windowPrfHz / prfHz : 0.5, peak / 0.34));
}

function suggestedBaseline(columns: readonly SpectralColumn[], prfHz: number, wallHz: number): number {
  const { hi, lo } = bandEdges(columns, prfHz, wallHz);
  // Al llegar a Nyquist se conserva la base central para que se vea un posible plegado.
  if (hi > 0.44 || lo > 0.44) return 0;
  const middle = (hi - lo) / 2;
  const step = Math.round(20 * middle) / 20 || 0;
  return Math.max(hi - 0.45, Math.min(0.45 - lo, step));
}

/** Estabiliza el encuadre con dos estimaciones y lo conserva si la adquisición está detenida. */
export class AutoPwBaseline {
  #source: unknown;
  #prfHz = 0;
  #wallHz = 0;
  #time = -Infinity;
  #pending = 0;
  #shift = 0;

  update(columns: readonly SpectralColumn[], prfHz: number, wallHz: number, source: unknown): number {
    const last = columns.at(-1);
    if (source !== this.#source || this.#prfHz !== prfHz || this.#wallHz !== wallHz || (last && last.t < this.#time)) {
      this.#source = source;
      this.#prfHz = prfHz;
      this.#wallHz = wallHz;
      this.#time = -Infinity;
      this.#pending = this.#shift = 0;
    }
    if (!last || last.prfHz !== prfHz || last.t - this.#time < 0.45) return this.#shift;
    const end = columns.length - 1;
    let start = end;
    while (start > 0 && columns[start - 1].prfHz === prfHz && last.t - columns[start - 1].t <= 1.6) start--;
    if (last.t - columns[start].t < 0.45) return this.#shift;
    const sample: SpectralColumn[] = [];
    const stride = Math.ceil((end - start + 1) / 20);
    for (let i = end; i >= start; i -= stride) sample.push(columns[i]);
    const target = suggestedBaseline(sample, prfHz, wallHz);
    // Volver al centro cuando la señal deja de sostener el desplazamiento.
    if (target === 0 || target === this.#pending) this.#shift = target;
    this.#pending = target;
    this.#time = last.t;
    return this.#shift;
  }
}
