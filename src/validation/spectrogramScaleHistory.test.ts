import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultEquipment, type Simulator } from '../app/simulator';
import type { SpectralColumn } from '../doppler/spectral';
import type { CaptureOverlay } from '../ui/captureOverlay';
import { SpectrogramView } from '../ui/displays';

function canvas() {
  const context = {
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    measureText: (text: string) => ({ width: 6 * text.length }),
    save: vi.fn(),
    restore: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
  };
  return { element: { width: 400, height: 100, getContext: () => context } as unknown as HTMLCanvasElement, context };
}

function setup() {
  const visible = canvas(),
    offscreen = canvas();
  vi.stubGlobal('document', { createElement: () => offscreen.element });
  const pw = { ...defaultEquipment().pw, enabled: true, prfHz: 2000 };
  const sim = {
    pw,
    pwChain: { revision: 0 },
    spectral: { fftSize: 128, hop: 16 },
    pwNyquistCms: () => pw.prfHz * 0.0154,
  } as unknown as Simulator;
  const view = new SpectrogramView(visible.element);
  const columns: SpectralColumn[] = [0.8, 0.9].map((t) => ({ t, prfHz: 2000, powerDb: new Float32Array(128).fill(-30) }));
  const capture: CaptureOverlay = {
    revision: 0,
    accepted: true,
    prfHz: 2000,
    trace: [
      { t: 0.8, fHz: 200 },
      { t: 0.9, fHz: 250 },
    ],
    marks: [],
    beats: [],
  };
  return { visible, offscreen, pw, sim, view, columns, capture };
}

afterEach(() => vi.unstubAllGlobals());

describe('una escala PW solo rotula su propia adquisición', () => {
  it('una nueva revisión borra bitmap y overlay aunque el reloj esté congelado y no haya columnas', () => {
    const s = setup();
    s.view.draw(s.sim, s.columns, 1, 3, null, s.capture);
    s.offscreen.context.fillRect.mockClear();
    s.offscreen.context.putImageData.mockClear();
    s.visible.context.save.mockClear();
    Object.defineProperty(s.sim.pwChain, 'revision', { value: 1 });
    s.view.draw(s.sim, [], 1, 3, null, s.capture);
    expect(s.offscreen.context.fillRect).toHaveBeenCalledWith(0, 0, 400, 100);
    expect(s.offscreen.context.putImageData).not.toHaveBeenCalled();
    expect(s.visible.context.save).not.toHaveBeenCalled();
    expect(s.visible.context.fillText).toHaveBeenCalledWith('Sin adquisición nueva', 8, 16);
  });

  it('borra bitmap y trazado de otra PRF incluso con tiempo congelado, y los recupera al volver', () => {
    const s = setup();
    const before = structuredClone(s.columns);
    s.view.draw(s.sim, s.columns, 1, 3, null, s.capture);
    expect(s.offscreen.context.putImageData).toHaveBeenCalledTimes(2);
    expect(s.visible.context.save).toHaveBeenCalledTimes(1);
    s.offscreen.context.fillRect.mockClear();
    s.offscreen.context.putImageData.mockClear();
    s.visible.context.save.mockClear();
    s.pw.prfHz = 4000;
    s.view.draw(s.sim, s.columns, 1, 3, null, s.capture);
    expect(s.offscreen.context.fillRect).toHaveBeenCalledWith(0, 0, 400, 100);
    expect(s.offscreen.context.putImageData).not.toHaveBeenCalled();
    expect(s.visible.context.save).not.toHaveBeenCalled();
    s.pw.prfHz = 2000;
    s.view.draw(s.sim, s.columns, 1, 3, null, s.capture);
    expect(s.offscreen.context.putImageData).toHaveBeenCalledTimes(2);
    expect(s.visible.context.save).toHaveBeenCalledTimes(1);
    expect(s.columns).toEqual(before);
  });

  it('dibuja solo columnas compatibles al recibir un historial mixto', () => {
    const s = setup();
    s.pw.prfHz = 4000;
    s.view.draw(s.sim, [...s.columns, { ...s.columns[0], t: 0.95, prfHz: 4000 }], 1, 3);
    expect(s.offscreen.context.putImageData).toHaveBeenCalledTimes(1);
  });

  it('un ajuste de presentación no borra ni reacquiere la señal compatible', () => {
    const s = setup();
    s.view.draw(s.sim, s.columns, 1, 3);
    s.offscreen.context.putImageData.mockClear();
    s.pw.invert = true;
    s.pw.baselineShift = 0.2;
    s.view.draw(s.sim, s.columns, 1, 3);
    expect(s.offscreen.context.putImageData).toHaveBeenCalledTimes(2);
  });

  it('cada columna se pinta promediada con la anterior (decisión 557)', () => {
    const s = setup();
    // 8 ms: el paso real entre columnas; las de `setup` están demasiado lejos para promediarse
    s.columns[0].t = 0.892;
    s.columns[1].powerDb.fill(-200);
    s.view.draw(s.sim, s.columns, 1, 3);
    expect(s.offscreen.context.putImageData).toHaveBeenCalledTimes(2);
    const [strip] = s.offscreen.context.putImageData.mock.calls.at(-1) as [{ data: Uint8ClampedArray }];
    expect(strip.data[0]).toBeGreaterThan(0);
  });

  it('el brillo de la banda débil no depende del lado ni de la potencia contralateral (614)', () => {
    const paint = (invert: boolean, opposite: number) => {
      const s = setup();
      s.pw.invert = invert;
      const col = s.columns[0];
      col.powerDb.fill(-48);
      col.powerDb.fill(-37, 92, 101);
      col.powerDb.fill(opposite, 28, 37);
      s.view.draw(s.sim, [col], 1, 3);
      const [strip] = s.offscreen.context.putImageData.mock.calls[0] as [{ data: Uint8ClampedArray }];
      const at = (y: number) => strip.data[(y * strip.data.length) / 100];
      return [at(25), at(74), at(5)];
    };
    const [weak, strong, background] = paint(false, -26);
    expect(weak).toBeGreaterThan(90);
    expect(strong).toBeGreaterThan(weak);
    expect(strong).toBeLessThan(255);
    expect(background).toBeLessThan(5);
    expect(paint(true, -26)).toEqual([strong, weak, background]);
    expect(paint(false, -48)).toEqual([weak, background, background]);
  });

  it('ampliar reparte el gradiente entre filas visibles sin crear señal en los huecos', () => {
    for (const invert of [false, true]) {
      const s = setup();
      // Tres filas por bin. La base desplazada alinea los centros con las filas 1, 4, ... incluso en Nyquist.
      s.visible.element.height = 384;
      Object.assign(s.pw, { invert, baselineShift: 0.5 / 128 });
      const col = s.columns[0];
      col.powerDb.fill(-42);
      col.powerDb[0] = -15;
      col.powerDb.fill(-200, 30, 50);
      const original = col.powerDb.slice();
      s.view.draw(s.sim, [col], 1, 3);
      const [strip] = s.offscreen.context.putImageData.mock.calls[0] as [{ data: Uint8ClampedArray }];
      const at = (row: number) => strip.data[(row % 384) * (strip.data.length / 384)];
      let nyquist = 0,
        gap = 0;
      for (let y = 1; y < 384; y += 3) {
        const a = at(y),
          b = at(y + 3);
        if (a && b) {
          expect(at(y + 1)).toBe(Math.round((2 * a + b) / 3));
          expect(at(y + 2)).toBe(Math.round((a + 2 * b) / 3));
          if (a !== b) {
            if (y < 12 || y > 372) nyquist++;
            else gap++;
          }
        } else {
          expect(at(y + 1)).toBe(a);
          expect(at(y + 2)).toBe(b);
        }
      }
      // El promedio de la consola deja dos gradientes a cada lado del pico y otros dos en cada borde del hueco.
      expect(nyquist).toBe(4);
      expect(gap).toBe(4);
      // De las 20 frecuencias apagadas solo las dos extremas reciben potencia de la vecina (557).
      expect(Array.from({ length: 384 }, (_, y) => at(y)).filter((v) => v === 0)).toHaveLength(18 * 3);
      expect(col.powerDb).toEqual(original);
    }
  });

  it('el borde de Nyquist es periódico y cada píxel muestrea su centro al mover la base o invertir', () => {
    for (const invert of [false, true])
      for (const baselineShift of [-0.2, 0, 0.25]) {
        const s = setup();
        s.visible.element.height = 512;
        Object.assign(s.pw, { invert, baselineShift });
        // Un único bin adquirido en -PRF/2: su vecindad circular debe
        // continuar en +PRF/2. El promedio con los bins vecinos (decisión 557) enciende el 1 y, al otro lado del borde, el 127.
        for (const c of s.columns) {
          c.powerDb.fill(-200);
          c.powerDb[0] = 0;
        }
        const original = structuredClone(s.columns);
        s.view.draw(s.sim, s.columns, 1, 3);
        const [strip] = s.offscreen.context.putImageData.mock.calls[0] as [{ data: Uint8ClampedArray }];
        const width = strip.data.length / (512 * 4);
        for (let y = 0; y < 512; y++) {
          const row = (y + 0.5) / 512;
          const frequency = ((invert ? row : 1 - row) - 0.5 + baselineShift) * s.pw.prfHz;
          const bin = ((Math.round((frequency * 128) / s.pw.prfHz + 64) % 128) + 128) % 128;
          expect(strip.data[y * width * 4], `fila ${y}, base ${baselineShift}, invert ${invert}`).toBe([127, 0, 1].includes(bin) ? 255 : 0);
        }
        expect(s.columns).toEqual(original);
      }
  });
});
