import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { loadPerson as loadS0028, verifyS0028Manifest } from '../anatomy/people/s0028/runtime';
import { S0028_BUNDLE, selectAnatomy } from './support/legacyPerson/anatomyBundle';

describe('selección anterior a escena y carga de una persona', () => {
  it('s0028 por defecto (corte, decisión 340), la otra persona con ?abdomen=atlas y rechaza combinaciones incompatibles', () => {
    expect(selectAnatomy(new URLSearchParams())).toBe(S0028_BUNDLE);
    expect(selectAnatomy(new URLSearchParams('abdomen=atlas')).person).toBe('current');
    expect(selectAnatomy(new URLSearchParams('abdomen=legacy')).person).toBe('legacy');
    expect(selectAnatomy(new URLSearchParams('abdomen=s0028'))).toBe(S0028_BUNDLE);
    expect(() => selectAnatomy(new URLSearchParams('abdomen=s0028&reference=1'))).toThrow(/incompatible/);
    expect(Object.isFrozen(S0028_BUNDLE.fields[0].offset)).toBe(true);
  });
  it('rechaza bytes de manifiesto cambiados aunque tengan JSON válido', async () => {
    const bytes = new Uint8Array(readFileSync('src/anatomy/s0028/candidate-manifest.bin'));
    await expect(verifyS0028Manifest(bytes)).resolves.toBeUndefined();
    const manifest = JSON.parse(new TextDecoder().decode(bytes)) as { p3Solids: { p2DerivedSha256: string } };
    expect(manifest.p3Solids.p2DerivedSha256).toBe(S0028_BUNDLE.wallDerived.sha256);
    const corrupt = bytes.slice();
    const at = corrupt.findIndex((v) => v === 49);
    corrupt[at] = 50;
    await expect(verifyS0028Manifest(corrupt)).rejects.toThrow(/procedencia/);
  });
  it('abortar antes del fetch no instala un paquete', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(loadS0028(controller.signal)).rejects.toThrow();
  });
  it('el cargador real instala pared y piel desde los buffers P1 verificados, sin otra descarga', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (input: URL) => {
      const url = new URL(input);
      url.search = '';
      fetched.push(url.pathname);
      return Promise.resolve(new Response(new Uint8Array(readFileSync(url)).buffer));
    });
    try {
      const person = await loadS0028(new AbortController().signal);
      const { s0028Depth, s0028SkinPoint, s0028WallSurface } = person.cpu.regional!;
      expect(fetched).toHaveLength(6);
      expect(fetched.filter((p) => p.endsWith('annotation-capacity.gzip.bin'))).toHaveLength(1);
      expect(person.assets.buffers.capacity?.byteLength).toBe(5_671_296);
      // El mismo nodo (fila 80, columna 128) medía 34,0625 y 39,9375 mm antes del retiro cutáneo, y 26,015625 y 32,09375 antes de la
      // pared idealizada (559).
      expect(s0028WallSurface(Math.PI / 2, -90)).toMatchObject({ kind: 'known', outerMm: 26.234375, innerMm: 32.75 });
      expect(Math.abs(s0028Depth(s0028SkinPoint(Math.PI / 2, -90)!)!)).toBeLessThan(0.00001);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
