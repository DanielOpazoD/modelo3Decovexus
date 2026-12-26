import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';
import { gallbladderSdf } from '../../anatomy/organs/gallbladder';
import type { PersonSurfaces } from '../../anatomy/person';
import type { AnatomyScene } from '../../anatomy/scene';
import type { Vec3 } from '../../core/vec3';
import { CM } from './common';

/**
 * Malla por marching cubes de un campo implícito (mm, marco anatómico) dentro de una
 * caja: la MISMA función que corta el haz, así el 3D no puede divergir del corte.
 */
export function meshFromSdf(sdf: (p: Vec3) => number, lo: Vec3, hi: Vec3, res: number, material: THREE.Material): THREE.Mesh {
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const mc = new MarchingCubes(res, material, false, false, 300000);
  for (let k = 0; k < res; k++)
    for (let j = 0; j < res; j++)
      for (let i = 0; i < res; i++) {
        const p: Vec3 = [lo[0] + (size * (i + 0.5)) / res, lo[1] + (size * (j + 0.5)) / res, lo[2] + (size * (k + 0.5)) / res];
        mc.field[i + j * res + k * res * res] = -sdf(p) / 10; // positivo dentro; suavizado por escala
      }
  mc.isolation = 0;
  mc.update();
  // MarchingCubes genera en [−1, 1]³ sobre un búfer de tamaño fijo: se compacta
  // a los triángulos realmente emitidos (drawRange) y se reescala a la caja.
  const count = mc.geometry.drawRange.count;
  const src = mc.geometry.getAttribute('position') as THREE.BufferAttribute;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute((src.array as Float32Array).slice(0, count * 3), 3));
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, material);
  mesh.scale.setScalar((size / 2) * CM);
  // El campo se muestrea en i + 0,5; Three emite cada nodo en i. Compensar ese medio voxel
  // en la transformación, sin cambiar las muestras ni la topología extraída.
  const centre = size / 2 + size / (2 * res);
  mesh.position.set((lo[0] + centre) * CM, (lo[1] + centre) * CM, (lo[2] + centre) * CM);
  return mesh;
}

/** Vesícula en pera curvada: marching cubes sobre la MISMA distancia que la imagen (fondo, cuerpo, cuello en «S»). */
function buildGallbladderMesh(a: AnatomyScene): THREE.Mesh {
  const gbN = a.gallbladder.nodes;
  const gbLo = [0, 1, 2].map((k) => Math.min(...gbN.map((n) => n.p[k] - n.r)) - 4) as [number, number, number];
  const gbHi = [0, 1, 2].map((k) => Math.max(...gbN.map((n) => n.p[k] + n.r)) + 4) as [number, number, number];
  return meshFromSdf(
    (p) => gallbladderSdf(p, a.gallbladder),
    gbLo,
    gbHi,
    40,
    new THREE.MeshStandardMaterial({ color: 0x3fb08f, roughness: 0.5, transparent: true, opacity: 0.85 }),
  );
}

/** Lo que se busca en el examen, con su color: hígado, riñones, bazo, corazón, cava, porta y aorta. */
const S0028_ORGAN_COLORS: Partial<Record<string, number>> = {
  liver: 0x995d49,
  spleen: 0x8a5a86,
  kidneyRight: 0xb0574c,
  kidneyLeft: 0xb0574c,
  heart: 0xb04848,
  inferior_vena_cava: 0x3f7fd0,
  portal_vein_and_splenic_vein: 0x7a63c8,
  aorta: 0xd0483f,
};

export function buildOrgans(a: AnatomyScene, surfaces: PersonSurfaces = {}): THREE.Group {
  const g = new THREE.Group();
  // La vesícula que se ve en la imagen es la pera en ayunas de la persona (decisión 413), no la superficie contraída de su TAC:
  // el torso dibuja la misma, por marching cubes sobre la misma distancia.
  const skipped = ['thoracicBone', 'cartilage', 'lumbarSacralBone', 'sacrum', ...(a.gallbladder.pear ? ['gallbladder'] : [])];
  if (a.gallbladder.pear) {
    const pear = buildGallbladderMesh(a);
    pear.name = 'gallbladder';
    g.add(pear);
  }
  for (const f of (surfaces.indexed ?? []).filter((f) => !skipped.includes(f.name))) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(f.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(f.indices, 1));
    // La indexación conserva cada triángulo: Three deriva la misma normal plana en GPU.
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: S0028_ORGAN_COLORS[f.name] ?? 0xcda08b,
        flatShading: true,
        roughness: 0.8,
        transparent: true,
        opacity: 0.6,
      }),
    );
    mesh.scale.setScalar(CM);
    mesh.name = f.name;
    g.add(mesh);
  }
  return g;
}
