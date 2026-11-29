import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ABDOMINAL_ATLAS, ABDOMINAL_FIELDS } from '../anatomy/abdominalAtlasData';
import { ABDOMINAL_SURFACE } from '../anatomy/abdominalSurfaceData';
import { loadPinnedGzip } from '../anatomy/loadPinnedAsset';
import { atlasKidneyOuter } from '../anatomy/organs/kidney';
import { tubeQuery } from '../anatomy/primitives';
import { AnatomyQuery } from '../anatomy/query';
import { Tissue } from '../anatomy/tissues';
import { wallThicknessMm } from '../anatomy/vesselTree';
import { VenousSpectralAcquisition } from '../app/venousSpectral';
import { NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import type { Vec3 } from '../core/vec3';
import { PhysiologyEngine } from '../physiology/engine';
import { VESSEL_IDS } from '../physiology/vessels';
import { DEFAULT_BMODE } from '../ultrasound/renderer';
import { abdominalAtlasSdf, abdominalAtlasValue, setAbdominalAtlas } from './support/legacyPerson/abdominalAtlas';
import { setAbdominalBody } from './support/legacyPerson/referenceBody';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

const compressed = readFileSync('src/anatomy/abdominal-atlas.gzip.bin');
const raw = gunzipSync(compressed);
const profile = readFileSync('src/anatomy/abdominal-body.bin');
const digest = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
beforeEach(() => {
  setAbdominalAtlas(new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)));
  setAbdominalBody(new Float32Array(profile.buffer.slice(profile.byteOffset, profile.byteOffset + profile.byteLength)));
});
afterEach(() => {
  setAbdominalAtlas();
  setAbdominalBody();
  vi.unstubAllGlobals();
});

describe('registered abdomen: actual shipped acoustic data', () => {
  it('does not create mesenteric tissue from a constant clipped field and preserves earlier anatomical owners', () => {
    const scene = new AnatomyScene(SEVERE_CONGESTION);
    // Material witnesses from the acquired cut diagnostic (263). The eight gut
    // nodes equal16, while the liver query lies outside its brick. A clipped
    // distance retains its categorical label; it does not imply known fat.
    const witnesses: Array<[Vec3, Tissue]> = [
      [[96.65056272238104, 48.2023181972377, -227.87938338959754], Tissue.UnsegmentedSoftTissue],
      [[18.982849694260686, 6.445272593570451, -223.8585405506492], Tissue.UnsegmentedSoftTissue],
      [[39.171779834364486, 8.838763350313144, -225.28148021926816], Tissue.UnsegmentedSoftTissue],
      [[30.28238809797179, -13.059727968885483, -160.0813808471727], Tissue.RetroperitonealFat],
      [[17.13867834301108, -15.33673454741816, -218.53001383708653], Tissue.RetroperitonealFat],
      [[30.533443274348986, -11.885858682053396, -170.8357136641459], Tissue.RetroperitonealFat],
    ];
    for (const [point, expected] of witnesses)
      for (const material of [point, point.map(Math.fround) as Vec3]) {
        expect(abdominalAtlasValue(material, 1)).toEqual({ d: 16, label: 3 });
        expect(abdominalAtlasSdf(material, 4)).toBe(16);
        const c = scene.classify(material, BASELINE_CALIBER);
        expect(c.tissue, material.join(',')).toBe(expected);
        expect(c.vessel).toBeNull();
      }
  });
  it('keeps splenic venous lumen and wall outside left renal parenchyma without classifier priority masking', () => {
    const scene = new AnatomyScene(NORMAL_ADULT);
    const vein = scene.vesselById.get('portalSplenic')!;
    // Held-out material point from the user's registered left renal cut.
    // Old splenic connector crossed cortex here, up to 4.58 mm below its surface.
    // Decisión 330: el mismo punto material, llevado con el movimiento rígido del riñón izquierdo (antes
    // [70.5690118992419, -41.16895683125758, -92.5184253368824]).
    const witness: [number, number, number] = [60.36823221899041, -44.028341325119634, -72.558356365869];
    expect(abdominalAtlasSdf(witness, 6)).toBeLessThan(-4);
    expect(scene.classify(witness, BASELINE_CALIBER).tissue).toBe(Tissue.RenalCortex);
    const field = ABDOMINAL_FIELDS[6];
    let occupied = 0;
    for (let z = 0; z < field.dimensions[2]; z++)
      for (let y = 0; y < field.dimensions[1]; y++)
        for (let x = 0; x < field.dimensions[0]; x++) {
          const p = field.originMm.map((v, i) => v + [x, y, z][i] * field.pitchMm) as [number, number, number];
          if (abdominalAtlasSdf(p, 6) >= 0) continue;
          occupied++;
          // 1.5 is an engineering stress scale, not a claimed normal venous caliber.
          // Query the actual shaped tube directly: a renal label must not hide overlap.
          for (const scale of [1, 1.5]) {
            const hit = tubeQuery(p, vein.tube, scale);
            expect(hit.d - wallThicknessMm(vein, hit.r)).toBeGreaterThanOrEqual(0);
          }
        }
    expect(occupied).toBeGreaterThan(30_000);
  });
  it('keeps the source psoas outside both source kidneys without classifier priority masking', () => {
    for (const field of [5, 6]) {
      const f = ABDOMINAL_FIELDS[field];
      let occupied = 0;
      for (let z = 0; z < f.dimensions[2]; z++)
        for (let y = 0; y < f.dimensions[1]; y++)
          for (let x = 0; x < f.dimensions[0]; x++) {
            const p = f.originMm.map((v, i) => v + [x, y, z][i] * f.pitchMm) as [number, number, number];
            if (abdominalAtlasSdf(p, field) >= 0) continue;
            occupied++;
            expect(abdominalAtlasSdf(p, 9), `${f.name}: ${p.join(',')}`).toBeGreaterThanOrEqual(0);
          }
      // Decisiones 329 y 330: los dos se mueven y se aplanan contra sus vecinos; el psoas les cede (330), así que solo pierden
      // impresiones de hígado, bazo, páncreas y colon (derecho 31.651 → 31.380 nodos; izquierdo 30.748 → 30.301)
      expect(occupied).toBeGreaterThan(29_500);
    }
    // Source-grid exclusion does not establish a resolved fascial layer or clinical clearance.
  });
  it('reconciles false internal hepatic capsule without inventing another organ or flow', () => {
    // Held-out crack in the assembled segment surfaces: old field +0.75 mm (exterior),
    // despite being deep inside the hepatic envelope. It must be parenchyma in the scene.
    const p: [number, number, number] = [-67.5, -7.5, -34.5];
    expect(abdominalAtlasSdf(p, 4)).toBeLessThan(-30);
    const scene = new AnatomyScene(NORMAL_ADULT);
    const c = scene.classify(p, BASELINE_CALIBER);
    expect(c.tissue).toBe(Tissue.Liver);
    expect(c.vessel).toBeNull();
    expect(c.interfaceDistance).toBeGreaterThan(5);
  });
  it('pins both representations, stays within the portable memory bound and contains every field', () => {
    expect(digest(compressed)).toBe(ABDOMINAL_ATLAS.sha256Gzip);
    expect(digest(raw)).toBe(ABDOMINAL_ATLAS.sha256Raw);
    expect(raw.byteLength).toBeLessThanOrEqual(96 * 1024 * 1024);
    expect(ABDOMINAL_FIELDS.map((f) => f.name)).toEqual([
      'pancreas',
      'digestiveTract',
      'bladder',
      'spleen',
      'liver',
      'kidneyRight',
      'kidneyLeft',
      'gallbladder',
      'lumbarSacralBone',
      'psoas',
      'lumbarDiscs',
    ]);
    for (let k = 0; k < ABDOMINAL_FIELDS.length; k++) {
      const f = ABDOMINAL_FIELDS[k];
      let interior = 0;
      for (let x = 0; x < f.dimensions[0]; x += 5)
        for (let y = 0; y < f.dimensions[1]; y += 5)
          for (let z = 0; z < f.dimensions[2]; z += 5) {
            const p = f.originMm.map((v, i) => v + [x, y, z][i] * f.pitchMm) as [number, number, number];
            if (abdominalAtlasSdf(p, k) < -1.5) interior++;
          }
      expect(interior, f.name).toBeGreaterThan(20);
    }
  });
  it('pins every navigator surface to the same acoustic zero boundary', () => {
    const compressedSurface = readFileSync('src/anatomy/abdominal-surface.gzip.bin');
    const bytes = gunzipSync(compressedSurface);
    expect(ABDOMINAL_SURFACE.sourceFieldSha256).toBe(ABDOMINAL_ATLAS.sha256Raw);
    expect(digest(compressedSurface)).toBe(ABDOMINAL_SURFACE.sha256Gzip);
    expect(digest(bytes)).toBe(ABDOMINAL_SURFACE.sha256Raw);
    expect(bytes.byteLength).toBe(ABDOMINAL_SURFACE.rawBytes);
    const vertices = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    // Los riñones se extraen del contorno que usa la física, no del campo sin estirar (decisión 309)
    const { kidneyRight, kidneyLeft } = new AnatomyScene(NORMAL_ADULT);
    const contour = (p: [number, number, number], k: number) =>
      k === 5 ? atlasKidneyOuter(p, kidneyRight) : k === 6 ? atlasKidneyOuter(p, kidneyLeft) : abdominalAtlasSdf(p, k);
    for (const [k, surface] of ABDOMINAL_SURFACE.fields.entries()) {
      expect(surface.name).toBe(ABDOMINAL_FIELDS[k].name);
      expect(surface.count).toBeGreaterThan(1000);
      for (let i = 0; i < surface.count; i += 97) {
        const offset = surface.offset + 3 * i;
        const p: [number, number, number] = [vertices[offset], vertices[offset + 1], vertices[offset + 2]];
        expect(p.every(Number.isFinite)).toBe(true);
        expect(Math.abs(contour(p, k)), surface.name).toBeLessThan(0.001);
      }
    }
  });
  it('places both kidneys posteriorly, left above right, and keeps posterior supports outside their parenchyma', () => {
    const scene = new AnatomyScene(NORMAL_ADULT);
    expect(scene.kidneyRight.center[1]).toBeLessThan(-25);
    expect(scene.kidneyLeft.center[1]).toBeLessThan(-25);
    expect(scene.kidneyLeft.center[2] - scene.kidneyRight.center[2]).toBeGreaterThan(10);
    for (const [field, kidney] of [
      [5, scene.kidneyRight],
      [6, scene.kidneyLeft],
    ] as const) {
      const f = ABDOMINAL_FIELDS[field];
      let count = 0;
      for (let x = 0; x < f.dimensions[0]; x += 3)
        for (let y = 0; y < f.dimensions[1]; y += 3)
          for (let z = 0; z < f.dimensions[2]; z += 3) {
            const p = f.originMm.map((v, i) => v + [x, y, z][i] * 1.5) as [number, number, number];
            if (abdominalAtlasSdf(p, field) > -1.5) continue;
            count++;
            expect(abdominalAtlasSdf(p, 8)).toBeGreaterThanOrEqual(-1.5);
            expect(abdominalAtlasSdf(p, 9)).toBeGreaterThanOrEqual(-1.5);
          }
      expect(count).toBeGreaterThan(500);
      // Eje largo: el izquierdo, casi vertical (< 26°); el derecho, inclinado como en s0028 / s0440 (32,5° / 33,1°), con el
      // polo superior medial y posterior (decisión 329; antes 8,5°, que pasaba esta misma cota)
      if (field === 6) expect(kidney.u[2]).toBeGreaterThan(0.9);
      else {
        expect((Math.acos(kidney.u[2]) * 180) / Math.PI).toBeGreaterThan(25);
        expect((Math.acos(kidney.u[2]) * 180) / Math.PI).toBeLessThan(36);
        expect(kidney.u[0]).toBeGreaterThan(0.1);
        expect(kidney.u[1]).toBeLessThan(-0.3);
      }
    }
  });
  it('renders bladder lumen as fluid and gives all named vessels real geometry', () => {
    const scene = new AnatomyScene(NORMAL_ADULT),
      f = ABDOMINAL_FIELDS[2];
    let fluid = 0,
      wall = 0,
      bone = 0;
    for (let x = 0; x < f.dimensions[0]; x += 3)
      for (let y = 0; y < f.dimensions[1]; y += 3)
        for (let z = 0; z < f.dimensions[2]; z += 3) {
          const p = f.originMm.map((v, i) => v + [x, y, z][i] * 1.5) as [number, number, number];
          if (abdominalAtlasSdf(p, 2) > -1.5) continue;
          const t = scene.classify(p, BASELINE_CALIBER).tissue;
          fluid += Number(t === Tissue.Fluid);
          wall += Number(t === Tissue.BladderWall);
          bone += Number(t === Tissue.Vertebra || t === Tissue.Bone);
        }
    expect(fluid).toBeGreaterThan(500);
    expect(wall).toBeGreaterThan(20);
    expect(bone).toBe(0);
    const ids = new Set(scene.vessels.map((v) => v.id));
    // Las dos interlobares izquierdas pertenecen a s0028. El atlas histórico conserva su inventario completo.
    expect([...ids].sort()).toEqual(VESSEL_IDS.filter((id) => id !== 'interlobarArteryLeft' && id !== 'interlobarVeinLeft').sort());
    expect(scene.vessels.length + scene.ducts.length).toBeLessThanOrEqual(128);
  });
  it('keeps all digestive regions, the pancreas behind the stomach and the bladder in the midline pelvis', () => {
    const centres = new Map<number, { sum: number[]; count: number }>();
    const f = ABDOMINAL_FIELDS[1];
    for (let x = 0; x < f.dimensions[0]; x += 3)
      for (let y = 0; y < f.dimensions[1]; y += 3)
        for (let z = 0; z < f.dimensions[2]; z += 3) {
          const p = f.originMm.map((v, i) => v + [x, y, z][i] * 1.5) as [number, number, number];
          const q = abdominalAtlasValue(p, 1);
          if (q.d >= -1.5) continue;
          const c = centres.get(q.label) ?? { sum: [0, 0, 0], count: 0 };
          c.count++;
          p.forEach((v, i) => (c.sum[i] += v));
          centres.set(q.label, c);
        }
    for (let label = 1; label <= 9; label++) expect(centres.get(label)?.count ?? 0, `digestive region ${label}`).toBeGreaterThan(20);
    const stomach = centres.get(1)!;
    // Independent anatomical relations, not an assertion that this surface atlas is a complete clinical segmentation.
    expect(stomach.sum[0] / stomach.count).toBeGreaterThan(0);
    expect(stomach.sum[1] / stomach.count).toBeGreaterThan(6.4);
    expect(abdominalAtlasSdf([-33, 1.5, -118.5], 0)).toBeLessThan(-5);
    expect(abdominalAtlasSdf([-10.5, -40.5, -354], 2)).toBeLessThan(-10);
    expect(abdominalAtlasSdf([109, -39, -82.5], 3)).toBeLessThan(-10);
  });
  it('keeps arterial and venous centre lines out of the digestive lumen', () => {
    const scene = new AnatomyScene(NORMAL_ADULT);
    for (const v of scene.vessels)
      for (let i = 0; i + 1 < v.tube.nodes.length; i++) {
        const a = v.tube.nodes[i].p,
          b = v.tube.nodes[i + 1].p;
        const steps = Math.ceil(Math.hypot(...b.map((x, k) => x - a[k])) / 2);
        for (let j = 0; j < steps; j++) {
          const p = a.map((x, k) => x + ((b[k] - x) * j) / steps) as [number, number, number];
          expect(abdominalAtlasSdf(p, 1), v.id).toBeGreaterThanOrEqual(-4);
        }
      }
  });
  it('keeps the installed body across contexts and rejects an altered observed profile', () => {
    const scene = new AnatomyScene(NORMAL_ADULT),
      anatomy = new AnatomyQuery(scene);
    const engine = new PhysiologyEngine(NORMAL_ADULT, scene.vesselAreas());
    const changed = new Float32Array(profile.buffer.slice(profile.byteOffset, profile.byteOffset + profile.byteLength));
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
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(new Uint8Array([1, 2, 3]))));
    await expect(loadPinnedGzip(new URL('http://localhost/field'), ABDOMINAL_ATLAS)).rejects.toThrow('alterado');
    await expect(loadPinnedGzip(new URL('http://localhost/field'), { ...ABDOMINAL_ATLAS, rawBytes: 97 * 1024 * 1024 })).rejects.toThrow(
      'límite',
    );
  });
});
