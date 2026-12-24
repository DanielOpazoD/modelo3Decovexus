import { readFileSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { startPointsFor } from '../app/startPoints';
import { NORMAL_ADULT } from '../cases';
import { clampPose, CONVEX_C35, pointOnLine, probeFrame } from '../probe/probe';
import { slideProbe, translateProbe } from '../probe/translation';
import { setReferenceBody } from './support/legacyPerson/referenceBody';
import { AnatomyScene } from './support/legacyPerson/scene';

afterEach(() => setReferenceBody());

it('translates rays rigidly over sampled skin without aiming or changing their directions', () => {
  const raw = readFileSync('src/anatomy/reference-body.bin');
  const profile = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  setReferenceBody(profile);
  const torso = new AnatomyScene(NORMAL_ADULT).torso;
  expect(torso.profile).toBe(profile);
  for (const sp of startPointsFor(torso, { person: 'current' })) {
    const original = { ...sp, lift: 0, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 };
    const old = probeFrame(original, torso, CONVEX_C35);
    const moved = translateProbe(original, original.phi + 0.02, original.z + 3, torso, CONVEX_C35);
    expect(moved.phi).toBeCloseTo(original.phi + 0.02, 12);
    expect(moved.z).toBe(original.z + 3);
    const now = probeFrame(moved, torso, CONVEX_C35);
    for (const axis of ['axial', 'lateral', 'elevation'] as const)
      for (let i = 0; i < 3; i++) expect(now[axis][i], sp.id).toBeCloseTo(old[axis][i], 12);
    for (const theta of [-0.5, 0, 0.5])
      for (const depth of [0, 50, 150]) {
        const a = pointOnLine(old, CONVEX_C35, theta, depth),
          b = pointOnLine(now, CONVEX_C35, theta, depth);
        for (let i = 0; i < 3; i++) expect(b[i] - a[i]).toBeCloseTo(now.face[i] - old.face[i], 10);
      }
  }
});

it('reaches the full large slide beyond the former angle stop without rotating the rays', () => {
  const torso = new AnatomyScene(NORMAL_ADULT).torso;
  const p = { phi: Math.PI, z: -100, lift: 0, yaw: 0, rock: 0, tilt: 0 };
  const old = probeFrame(p, torso, CONVEX_C35);
  const moved = translateProbe(p, p.phi + 1.4, p.z, torso, CONVEX_C35);
  expect(moved.phi).toBeGreaterThan(p.phi);
  expect(moved.phi).toBe(p.phi + 1.4);
  expect(moved.z).toBe(p.z);
  expect(Math.max(Math.abs(moved.rock), Math.abs(moved.tilt))).toBeGreaterThan(0.7);
  const now = probeFrame(clampPose(moved), torso, CONVEX_C35);
  for (const axis of ['axial', 'lateral', 'elevation'] as const)
    for (let i = 0; i < 3; i++) expect(now[axis][i]).toBeCloseTo(old[axis][i], 10);
});

it('al arrastrar la imagen el tejido va con el cursor, en el plano y a través de él, desde cualquier ventana', () => {
  const { torso } = loadS0028().scene;
  for (const sp of startPointsFor(torso, { person: 's0028' })) {
    const start = { phi: sp.phi, z: sp.z, lift: 0, yaw: sp.yaw, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 };
    const from = probeFrame(start, torso, CONVEX_C35);
    for (const [along, across] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      let pose = start;
      for (let i = 0; i < 10; i++) pose = slideProbe(pose, along, across, torso, CONVEX_C35);
      const to = probeFrame(pose, torso, CONVEX_C35);
      const moved = (axis: 'lateral' | 'elevation') => to.face.reduce((sum, v, i) => sum + (v - from.face[i]) * from[axis][i], 0);
      // Lo que falta hasta 10 mm es la inclinación de la sonda respecto a la piel; lo que se sale del eje, la curva del tronco.
      const [wanted, other] = along ? [moved('lateral') * along, moved('elevation')] : [moved('elevation') * across, moved('lateral')];
      // La subcostal del corazón va casi tendida (54°, decisión 545): a través del plano avanza el coseno de lo que recorre en la piel.
      expect(wanted, `${sp.id} ${along} ${across}`).toBeGreaterThan(across ? Math.min(8, 10 * Math.cos(start.tilt)) : 8);
      expect(wanted, `${sp.id} ${along} ${across}`).toBeLessThan(11.5);
      expect(Math.abs(other), `${sp.id} ${along} ${across}`).toBeLessThan(2.5);
      for (let i = 0; i < 3; i++) expect(to.axial[i]).toBeCloseTo(from.axial[i], 10);
    }
  }
}, 60_000);
