import * as THREE from 'three';
import { cross, normalize, smoothstep, sub } from '../../core/vec3';
import type { PersonSurfaces } from '../../anatomy/person';
import { torsoNormal } from '../../anatomy/primitives';
import { bodyStride } from '../../anatomy/referenceBody';
import type { AnatomyScene } from '../../anatomy/scene';
import { CM } from './common';
import { REGISTERED_TRUNK_TOP, SHOULDER_TOP, shoulderPoint } from './shoulders';

/** Piel del campo corporal compartido (`torsoDepth`), prolongada hasta la base del cuello. */
export function buildSkin(a: AnatomyScene): THREE.Mesh {
  const t = a.torso;
  const profile = t.profile;
  if (!profile) throw new Error('Perfil corporal sin cargar');
  const bottom = -395;
  const top = SHOULDER_TOP;
  const angles: number[] = [],
    heights: number[] = [];
  const stride = bodyStride(profile),
    sectors = stride - 1;
  const rows = profile.length / stride,
    minZ = -400;
  const step = (120 - minZ) / (rows - 1);
  // Refina donde las muestras cambian más: error de cuerda submilimétrico
  // frente al mismo campo acústico, sin inflar toda la malla (216).
  for (let k = 0; k < sectors; k++) {
    let delta = 0;
    for (let r = 0; r < rows; r++)
      delta = Math.max(delta, Math.abs(profile[r * stride + 1 + k] - profile[r * stride + 1 + ((k + 1) % sectors)]));
    const minimum = 256 / sectors;
    const n = minimum * Math.max(1, Math.ceil(Math.sqrt(delta / 0.15) / minimum));
    for (let j = 0; j < n; j++) angles.push(((k + j / n) * 2 * Math.PI) / sectors);
  }
  angles.push(2 * Math.PI);
  heights.push(bottom);
  for (let r = 0; r < rows - 1; r++) {
    let delta = 0;
    for (let k = 0; k < stride; k++) delta = Math.max(delta, Math.abs(profile[r * stride + k] - profile[(r + 1) * stride + k]));
    const n = 4 * Math.max(1, Math.ceil(Math.max(step / 3, Math.sqrt(delta / 0.15)) / 4));
    for (let j = 0; j < n; j++) {
      const z = minZ + (r + j / n) * step;
      if (z > bottom) heights.push(z);
    }
  }
  for (let z = REGISTERED_TRUNK_TOP; z < top; z += 4) heights.push(z);
  heights.push(top);
  const nT = angles.length - 1,
    nZ = heights.length - 1;
  const pos: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nZ; j++) {
    const z = heights[j];
    // Las secciones abiertas en cuello y caderas pierden opacidad al acercarse al extremo.
    const alpha = smoothstep(bottom, bottom + 65, z) * (1 - smoothstep(top - 32, top, z));
    for (let i = 0; i <= nT; i++) {
      const th = angles[i];
      const p = shoulderPoint(th, z, t);
      pos.push(...p.map((v) => v * CM));
      const normal =
        z > REGISTERED_TRUNK_TOP
          ? normalize(
              cross(
                sub(shoulderPoint(th + 0.002, z, t), shoulderPoint(th - 0.002, z, t)),
                sub(shoulderPoint(th, z + 0.5, t), shoulderPoint(th, z - 0.5, t)),
              ),
            )
          : torsoNormal(p, t);
      normals.push(...normal);
      colors.push(1, 1, 1, alpha);
    }
  }
  for (let j = 0; j < nZ; j++)
    for (let i = 0; i < nT; i++) {
      const p = j * (nT + 1) + i;
      idx.push(p, p + 1, p + nT + 1, p + 1, p + nT + 2, p + nT + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.setIndex(idx);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xd9b59a,
    roughness: 0.75,
    metalness: 0.02,
    transparent: true,
    opacity: 0.42,
    vertexColors: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 3;
  return mesh;
}

export function buildSkeleton(surfaces: PersonSurfaces = {}): THREE.Group {
  const g = new THREE.Group();
  const bone = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.55, flatShading: true });
  const cartilage = new THREE.MeshStandardMaterial({
    color: 0xcfd9e6,
    roughness: 0.5,
    transparent: true,
    opacity: 0.85,
    flatShading: true,
  });
  for (const f of (surfaces.indexed ?? []).filter((f) => ['thoracicBone', 'cartilage', 'lumbarSacralBone', 'sacrum'].includes(f.name))) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(f.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(f.indices, 1));
    const mesh = new THREE.Mesh(geometry, f.name === 'cartilage' ? cartilage : bone);
    mesh.scale.setScalar(CM);
    mesh.name = f.name;
    g.add(mesh);
  }
  return g;
}
