import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { loadPinnedGzip } from '../anatomy/loadPinnedAsset';
import { S0028_ASSETS } from '../anatomy/people/s0028/assets';
import { AnatomyQuery } from '../anatomy/query';
import { VenousSpectralAcquisition } from '../app/venousSpectral';
import { NORMAL_ADULT } from '../cases';
import { PhysiologyEngine } from '../physiology/engine';
import { DEFAULT_BMODE } from '../ultrasound/renderer';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { setAbdominalBody } from './support/legacyPerson/referenceBody';
import type { AnatomyScene } from './support/legacyPerson/scene';

let scene: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
}, 60_000);
afterEach(() => {
  vi.unstubAllGlobals();
});

it('keeps the installed body across contexts and rejects an altered observed profile', () => {
  const anatomy = new AnatomyQuery(scene);
  const engine = new PhysiologyEngine(NORMAL_ADULT, scene.vesselAreas());
  const changed = new Float32Array(new Uint8Array(readFileSync('src/anatomy/abdominal-body.bin')).buffer);
  changed[1] += 0.5;
  setAbdominalBody(changed);
  expect(
    () => new VenousSpectralAcquisition(anatomy, engine.sample, 47, NORMAL_ADULT, DEFAULT_BMODE, 'venous', 'standard', 0),
  ).not.toThrow();
  // Un contexto nuevo no cambia esta adquisición; alterar el perfil observado sí se rechaza.
  scene.torso.profile = new Float32Array(scene.torso.profile!);
  scene.torso.profile[1] += 0.5;
  expect(() => new VenousSpectralAcquisition(anatomy, engine.sample, 47, NORMAL_ADULT, DEFAULT_BMODE)).toThrow('reference body changed');
});
it('rejects damaged compressed data and oversized decompression before using it', async () => {
  // Los límites de `loadPerson` (s0028/runtime.ts) admiten justo el activo fijado
  const field = S0028_ASSETS.abdominal;
  const limits = { rawLimit: 139921010, gzipLimit: 19510002 };
  const fetched = vi.fn(() => Promise.resolve(new Response(new Uint8Array([1, 2, 3]))));
  vi.stubGlobal('fetch', fetched);
  await expect(loadPinnedGzip(new URL('http://localhost/field'), field, limits)).rejects.toThrow('alterado');
  expect(fetched).toHaveBeenCalledTimes(1);
  for (const meta of [
    { ...field, rawBytes: limits.rawLimit + 1 },
    { ...field, gzipBytes: limits.gzipLimit + 1 },
  ])
    await expect(loadPinnedGzip(new URL('http://localhost/field'), meta, limits)).rejects.toThrow('límite');
  expect(fetched).toHaveBeenCalledTimes(1);
});
