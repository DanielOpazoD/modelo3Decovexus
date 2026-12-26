import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { loadPerson } from '../anatomy/loadPerson';
import { S0028_BUNDLE } from '../anatomy/people/s0028/descriptor';
import { verifyS0028Manifest } from '../anatomy/people/s0028/runtime';

describe('carga anterior a la escena de la única persona', () => {
  it('congela la disposición de sus campos', () => {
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
    await expect(loadPerson(controller.signal)).rejects.toThrow();
  });
  it('el cargador real instala pared y piel desde los buffers P1 verificados, sin otra descarga ni leer los parámetros retirados', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('location', { search: '?abdomen=legacy&reference=1' });
    vi.stubGlobal('fetch', (input: URL) => {
      const url = new URL(input);
      url.search = '';
      fetched.push(url.pathname);
      return Promise.resolve(new Response(new Uint8Array(readFileSync(url)).buffer));
    });
    try {
      const person = await loadPerson(new AbortController().signal);
      expect(person.identity.person).toBe('s0028');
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
