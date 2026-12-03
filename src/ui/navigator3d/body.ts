import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STERNUM, sternumSd } from '../../anatomy/organs/sternum';
import { cross, normalize, smoothstep, sub } from '../../core/vec3';
import type { PersonSurfaces } from '../../anatomy/person';
import { ribAnteriorEndX, ribCentre, ribShape, sdRib, SPINE_SHAPE, torsoNormal, torsoSkinPoint, type Rib } from '../../anatomy/primitives';
import { bodyStride } from '../../anatomy/referenceBody';
import { referenceCartilage } from '../../anatomy/referenceCartilage';
import type { AnatomyScene } from '../../anatomy/scene';
import { THORACIC_ATLAS } from '../../anatomy/thoracicAtlasData';
import { THORACIC_SURFACE } from '../../anatomy/thoracicSurfaceData';
import { CM, surfaceAt } from './common';
import { meshFromSdf } from './organs';
import { REGISTERED_TRUNK_TOP, SHOULDER_TOP, shoulderPoint } from './shoulders';

/** Piel del campo corporal compartido (`torsoDepth`) y esqueleto procedural. */
export function buildSkin(a: AnatomyScene): THREE.Mesh {
  const t = a.torso;
  const registered = a.identity.person === 's0028';
  const bottom = registered ? -395 : t.zMin;
  const top = registered ? SHOULDER_TOP : t.zMax;
  const profile = t.profile;
  const angles: number[] = [],
    heights: number[] = [];
  if (profile) {
    const stride = bodyStride(profile),
      sectors = stride - 1;
    const rows = profile.length / stride,
      minZ = rows === 8 ? -160 : -400;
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
  } else {
    for (let i = 0; i <= 72; i++) angles.push((i * Math.PI) / 36);
    for (let j = 0; j <= 40; j++) heights.push(bottom + ((top - bottom) * j) / 40);
  }
  const nT = angles.length - 1,
    nZ = heights.length - 1;
  const pos: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const idx: number[] = [];
  const point = registered ? shoulderPoint : torsoSkinPoint;
  for (let j = 0; j <= nZ; j++) {
    const z = heights[j];
    // Las secciones abiertas en cuello y caderas pierden opacidad al acercarse al extremo.
    const alpha = smoothstep(bottom, bottom + 65, z) * (1 - smoothstep(top - 32, top, z));
    for (let i = 0; i <= nT; i++) {
      const th = angles[i];
      const p = point(th, z, t);
      pos.push(...p.map((v) => v * CM));
      const normal =
        registered && z > REGISTERED_TRUNK_TOP
          ? normalize(cross(sub(point(th + 0.002, z, t), point(th - 0.002, z, t)), sub(point(th, z + 0.5, t), point(th, z - 0.5, t))))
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

/** Superficie elíptica del mismo campo costal que consulta el haz. No extiende arcos decorativos. */
export function costalGeometry(a: AnatomyScene, rib: Rib, side: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const materials: number[] = [];
  const rings = 64,
    segments = 12;
  const [aX, , y0] = ribShape(rib, a.torso);
  const front = rib.frontPhi ?? Math.acos(Math.max(-1, Math.min(1, (ribAnteriorEndX(rib) - rib.halfThickness - 0.01) / aX)));
  for (let i = 0; i <= rings; i++) {
    const phi = front + ((Math.PI * 1.5 - front) * i) / rings;
    const [x, y, z] = ribCentre(phi, rib, a.torso);
    if (y < a.spine.y0 && Math.abs(x - a.spine.x0) < a.spine.archHalfWidth + 6 + rib.halfThickness) break;
    const radius = Math.hypot(x, y - y0);
    for (let j = 0; j <= segments; j++) {
      const angle = (2 * Math.PI * j) / segments;
      const radial = 1 + (rib.halfThickness * Math.cos(angle)) / radius;
      positions.push(-side * x * radial * CM, (y0 + (y - y0) * radial) * CM, (z + rib.halfWidth * Math.sin(angle)) * CM);
    }
    materials.push(sdRib([x, y, z], rib, a.torso, a.spine).cartilage ? 1 : 0);
    if (i === 0) continue;
    for (let j = 0; j < segments; j++) {
      const k = i * (segments + 1) + j,
        prev = k - segments - 1;
      if (side < 0) indices.push(prev, k, prev + 1, prev + 1, k, k + 1);
      else indices.push(prev, prev + 1, k, prev + 1, k + 1, k);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  for (let i = 1; i < materials.length; i++) geometry.addGroup((i - 1) * segments * 6, segments * 6, materials[i]);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildSkeleton(a: AnatomyScene, surfaces: PersonSurfaces = {}): THREE.Group {
  const thoracicSurface = surfaces.thoracic;
  const g = new THREE.Group();
  const bone = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.55 });
  const cartilage = new THREE.MeshStandardMaterial({ color: 0xcfd9e6, roughness: 0.5, transparent: true, opacity: 0.85 });
  if (a.identity.person === 's0028') {
    bone.flatShading = true;
    cartilage.flatShading = true;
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
  if (a.hasAbdominalAtlas) {
    if (!thoracicSurface) throw new Error('Esqueleto torácico sin cargar');
    for (const [i, [offset, count]] of THORACIC_SURFACE.fields.entries()) {
      // T11/T12 are already rendered from the same registered lumbar field.
      if (i === 2 || i === 3) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(thoracicSurface.subarray(offset, offset + count * 3), 3));
      const indexed = mergeVertices(geometry, 1e-4);
      geometry.dispose();
      indexed.computeVertexNormals();
      const mesh = new THREE.Mesh(indexed, THORACIC_ATLAS.materials[i + 1] === 1 ? cartilage : bone);
      mesh.scale.setScalar(CM);
      mesh.name = THORACIC_SURFACE.names.split('|')[i];
      g.add(mesh);
    }
    return g;
  }
  // Solo costillas que existen en la anatomía acústica; unidades mm → cm, sin escala estética del torso.
  for (const rib of a.ribs)
    for (const side of rib.rightOnly ? [-1] : [-1, 1]) {
      const geometry = costalGeometry(a, rib, side);
      g.add(new THREE.Mesh(geometry, [bone, cartilage]));
    }
  if (a.ribs.some((r) => r.sourceCartilage))
    g.add(meshFromSdf((p) => referenceCartilage(p).d, [-115, 45, -70], [115, 105, 30], 96, cartilage));
  // Esternón y xifoides del mismo campo acústico, sin la caja decorativa anterior.
  const y0 = a.torso.y0 ?? 0;
  g.add(
    // Extensión unilateral antes de cortar cada material: evita interpolar el salto de anchura de la unión.
    meshFromSdf(
      (p) => Math.max(sternumSd([p[0], p[1], Math.max(STERNUM.zJunctionMm, p[2])], a.torso), STERNUM.zJunctionMm - p[2]),
      [-30, y0 + 40, STERNUM.zJunctionMm - 1],
      [30, y0 + a.torso.b, STERNUM.zTopMm + 1],
      224,
      bone,
    ),
    meshFromSdf(
      (p) => Math.max(sternumSd([p[0], p[1], Math.min(STERNUM.zJunctionMm - 1e-8, p[2])], a.torso), p[2] - STERNUM.zJunctionMm),
      [-10, y0 + 40, STERNUM.zTipMm - 1],
      [10, y0 + a.torso.b, STERNUM.zJunctionMm + 1],
      128,
      cartilage,
    ),
  );
  // los cuerpos vertebrales de la imagen (PR119; recuperación provisional de la decisión 103): sección elíptica, uno cada `levelMm` con el disco entre ellos
  const { aspect, levelMm, bodyMm, z0Mm } = SPINE_SHAPE;
  for (let z = z0Mm - levelMm * Math.floor((z0Mm + 240) / levelMm); z <= 280; z += levelMm) {
    if (a.hasAbdominalAtlas && z < -60) continue;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(a.spine.r * CM, a.spine.r * CM, bodyMm * CM, 20), bone);
    body.scale.set(aspect, 1, 1 / aspect);
    body.rotation.x = Math.PI / 2;
    body.position.set(a.spine.x0 * CM, a.spine.y0 * CM, z * CM);
    // arco posterior con apófisis transversas (misma caja que el SDF)
    const archW = a.spine.archHalfWidth * 2 * CM;
    const archD = (a.spine.archY1 - a.spine.archY0) * CM;
    const arch = new THREE.Mesh(new RoundedBoxGeometry(archW, archD, 1.4, 2, 0.3), bone);
    arch.position.set(a.spine.x0 * CM, 0.5 * (a.spine.archY0 + a.spine.archY1) * CM, z * CM);
    const spinous = new THREE.Mesh(new RoundedBoxGeometry(1.2, 2.4, 1.6, 2, 0.3), bone);
    spinous.position.set(a.spine.x0 * CM, (a.spine.archY0 - 8) * CM, z * CM);
    g.add(body, arch, spinous);
  }
  for (const side of [-1, 1]) {
    const ph = (x: number) => (side < 0 ? Math.PI * x : Math.PI * (1 - x));
    const pts = [surfaceAt(a, ph(0.95), -205, 0.9), surfaceAt(a, ph(1.12), -222, 0.88), surfaceAt(a, ph(1.28), -235, 0.86)];
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.7, 8, false), bone));
  }
  return g;
}

/** Malla del hígado extraída del mismo campo implícito que corta el haz (marching cubes). */
