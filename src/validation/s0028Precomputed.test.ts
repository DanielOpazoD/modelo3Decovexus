import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { indexedSurfaces, verifySurfaceProvenance } from '../anatomy/s0028Surface';
import { S0028_SURFACE as M, S0028_SURFACE_SHA256 as SHA } from '../anatomy/s0028SurfaceData';
import { S0028_BUNDLE as B } from './support/legacyPerson/anatomyBundle';
it('libera al menos 4 MB de descarga sin cambiar el formato residente Float32/Uint32', () => {
  expect(M.gzipBytes).toBeLessThanOrEqual(9_672_026 - 4_000_000);
  expect(M.format).toBe('indexed-delta32-v1');
  const raw = new Uint8Array(gunzipSync(readFileSync('src/anatomy/s0028/surfaces.gzip.bin'))).buffer;
  const surfaces = indexedSurfaces(raw);
  // Sin los cuatro campos que el torso no dibuja (539) y con los contornos lisos (564) la malla pasa de 31,8 a 15,3 MB. La
  // descodificación reutiliza el mismo buffer. Tamaño medido tras redondear el borde hepático frente al antro.
  expect(M.rawBytes).toBe(15_308_988);
  for (const f of surfaces) {
    expect(f.positions).toBeInstanceOf(Float32Array);
    expect(f.indices).toBeInstanceOf(Uint32Array);
    expect(f.positions.buffer).toBe(raw);
    expect(f.indices.buffer).toBe(raw);
  }
  // La descodificación es in situ: una segunda pasada corrompería las vistas ya entregadas.
  expect(createHash('sha256').update(new Uint8Array(raw)).digest('hex')).toBe(SHA.decodedRaw);
  expect(() => indexedSurfaces(raw)).toThrow(/ya descodificadas/);
  expect(createHash('sha256').update(new Uint8Array(raw)).digest('hex')).toBe(SHA.decodedRaw);
});
it('el primer cuadro s0028 carga superficies offline sin extracción Worker', () => {
  const loader = readFileSync('src/anatomy/people/s0028/surfaces.ts', 'utf8');
  const worker = readFileSync('src/ui/cutMapWorker.ts', 'utf8');
  expect(loader).not.toMatch(/new Worker|type: 'surfaces'/);
  expect(worker).not.toMatch(/sourceSurface|type: 'surfaces'/);
  expect(loader).toContain('loadPinnedGzip');
});

it('fija hashes, procedencia, marco, inventario y cada triángulo expandido', async () => {
  await expect(verifySurfaceProvenance()).resolves.toBeUndefined();
  for (const meta of [
    { ...M, frameId: 'foreign' },
    { ...M, format: 'indexed-f32-u32-v1' },
    { ...M, units: 'cm' },
    { ...M, sourceBundleSha256: '0'.repeat(64) },
    { ...M, fields: M.fields.slice(1) },
  ])
    await expect(verifySurfaceProvenance(meta)).rejects.toThrow(/procedencia/);
  const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const gzip = readFileSync('src/anatomy/s0028/surfaces.gzip.bin');
  expect(gzip.length).toBe(M.gzipBytes);
  expect(hash(gzip)).toBe(M.sha256Gzip);
  const bytes = gunzipSync(gzip);
  expect(hash(bytes)).toBe(M.sha256Raw);
  const raw = new Uint8Array(bytes).buffer;
  const surfaces = indexedSurfaces(raw);
  expect(hash(new Uint8Array(raw))).toBe(SHA.decodedRaw);
  // Huella de la malla descodificada con el contorno ideal del hígado (560), el corazón alisado (537), sin los campos omitidos (539), con
  // las costillas de sección elíptica (561) y los contornos lisos de riñones, bazo, páncreas y vértebras (564), apoyados en la pared (559),
  // con el reborde costal sin escalón y sus costillas dentro: el hígado se mueve con ella hasta 8 mm en el flanco.
  // Huella medida tras redondear el borde frente al antro. Solo cambia la malla hepática.
  expect(SHA.decodedRaw).toBe('02801752521b2f7f1693059ae1da83c6de4bb7df62e6c9e997f5394893f61e71');
  // Lo que el torso no dibuja no viaja (539): el resto del inventario, completo y en su orden.
  expect(M.omitted).toEqual(['bladder', 'digestiveTract', 'posteriorMuscle', 'lung']);
  expect(surfaces.map((f) => f.name)).toEqual(B.fields.map((f) => f.name).filter((n) => !(M.omitted as readonly string[]).includes(n)));
  for (const f of surfaces) {
    const bits = new Uint32Array(f.positions.buffer, f.positions.byteOffset, f.positions.length);
    const expanded = new Uint32Array(f.indices.length * 3);
    for (let v = 0; v < f.indices.length; v++) {
      if (f.indices[v] >= f.positions.length / 3) throw new Error('Índice fuera de malla');
      for (let a = 0; a < 3; a++) expanded[3 * v + a] = bits[3 * f.indices[v] + a];
    }
    expect(hash(new Uint8Array(expanded.buffer))).toBe(SHA.expanded[f.name as keyof typeof SHA.expanded]);
    expect(f.indices.length % 3).toBe(0);
  }
  const corrupt = gzip.slice();
  corrupt[20] ^= 1;
  expect(hash(corrupt)).not.toBe(M.sha256Gzip);
  expect(() => indexedSurfaces(raw.slice(4))).toThrow(/incompletas/);
  const invalidIndex = new Uint8Array(bytes).buffer;
  // Primer delta zigzag 1 => índice -1; jamás se instala una malla inválida.
  new Uint32Array(invalidIndex, M.fields[0].indexOffset, 1)[0] = 1;
  expect(() => indexedSurfaces(invalidIndex)).toThrow(/índice fuera/);
  const total =
    B.abdominal.gzipBytes + B.thoracic.gzipBytes + B.skin.gzipBytes + B.capacity.gzipBytes + B.manifest.bytes + 3640 + M.gzipBytes;
  expect(total).toBeLessThanOrEqual(25_000_000);
});
