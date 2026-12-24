import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';
import { ABDOMINAL_SURFACE } from '../../anatomy/abdominalSurfaceData';
import { COUINAUD_LABEL, couinaudPlanes, couinaudSegment, type CouinaudSegment } from '../../anatomy/couinaud';
import { diaphragmRim } from '../../anatomy/diaphragmRim';
import { BOWEL_NODES, BOWEL_REST_RADII } from '../../anatomy/organs/bowel';
import { gallbladderSdf } from '../../anatomy/organs/gallbladder';
import { domeFloor, heartOuterSdf, heartShift } from '../../anatomy/organs/heart';
import { kidneyLocal, kidneyOuterSdf, perirenalOuterSdf, type Kidney } from '../../anatomy/organs/kidney';
import { ATLAS_QUADRATUS, psoasSdf, quadratusSdf } from '../../anatomy/organs/retroperitoneum';
import type { PersonSurfaces } from '../../anatomy/person';
import { diaphragmSurfaceZ, torsoDepth } from '../../anatomy/primitives';
import type { AnatomyScene } from '../../anatomy/scene';
import type { Vec3 } from '../../core/vec3';
import { valueNoise } from '../../ultrasound/speckleField';
import { CM } from './common';
import { labelSprite } from './labels';
import { variableTube } from './tubes';

/** Share coincident vertices so smooth lighting survives respiratory deformation.
 * Only positions are present on these atlas meshes; never weld textured seams.
 * Optional albedo: false = renal mottling, true = longitudinal muscle variation.
 * Omitting it preserves the existing material (including fat and fascia).
 */
export function prepareOrganSurface(g: THREE.BufferGeometry, muscle?: boolean): void {
  const p = g.getAttribute('position'),
    groups = new Map<string, number>(),
    indices: number[] = [],
    colors = muscle !== undefined && new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    // One micrometre in millimetre atlas coordinates, well below source resolution.
    const q: Vec3 = [p.getX(i), p.getY(i), p.getZ(i)],
      key = q.map((x) => x.toFixed(3)).join();
    // Illustrative albedo fixed to rest-space mm; never alters acoustic tissue or position.
    if (colors) colors.fill(0.8 + 0.3 * valueNoise(q.map((x, j) => x / (muscle && j === 2 ? 18 : 3)) as Vec3, 71), i * 3, i * 3 + 3);
    indices.push(groups.get(key) ?? i);
    groups.set(key, indices[i]);
  }
  if (colors) g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
}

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

/** Colores de los segmentos de Couinaud en el 3D (I–VIII). */
export const COUINAUD_COLORS: Record<CouinaudSegment, number> = {
  1: 0x8a6d5a,
  2: 0xc97d5d,
  3: 0xd9a066,
  4: 0xb85c4a,
  5: 0x9b4f3f,
  6: 0x7f4a3a,
  7: 0x6b3f36,
  8: 0xa8604e,
};

/**
 * Hígado por marching cubes sobre el MISMO SDF que corta el haz (con fisura umbilical y
 * fosa vesicular), coloreado por segmento de Couinaud (vértice a vértice, misma
 * partición que `couinaudSegment`) y translúcido para ver los vasos dentro.
 */
export function buildLiverMesh(a: AnatomyScene): THREE.Mesh {
  const lobes = [a.liver, a.liverLeft];
  const lo = [0, 1, 2].map((i) => Math.min(...lobes.map((l) => l.center[i] - l.radii[i])) - 8) as Vec3;
  const hi = [0, 1, 2].map((i) => Math.max(...lobes.map((l) => l.center[i] + l.radii[i])) + 8) as Vec3;
  // Mismo margen que delimita el parénquima y contiene sus vasos: incluye la pendiente
  // diafragmática, no solo la diferencia vertical de altura.
  const sdf = (p: Vec3) => -a.liverInteriorMargin(p);
  const mesh = meshFromSdf(
    sdf,
    lo,
    hi,
    64,
    new THREE.MeshStandardMaterial({ roughness: 0.55, transparent: true, opacity: 0.62, vertexColors: true, depthWrite: false }),
  );
  const pos = mesh.geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const planes = couinaudPlanes(a);
  const sc = mesh.scale.x;
  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const p: Vec3 = [
      (pos.getX(i) * sc + mesh.position.x) / CM,
      (pos.getY(i) * sc + mesh.position.y) / CM,
      (pos.getZ(i) * sc + mesh.position.z) / CM,
    ];
    col.setHex(COUINAUD_COLORS[couinaudSegment(p, planes)]);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mesh.renderOrder = 2;
  return mesh;
}

/** Rótulos I–VIII en el centroide de la superficie de cada segmento. */
export function buildCouinaudLabels(a: AnatomyScene, liver: THREE.Mesh): THREE.Group {
  const g = new THREE.Group();
  const pos = liver.geometry.getAttribute('position');
  const planes = couinaudPlanes(a);
  const sc = liver.scale.x;
  const acc = new Map<CouinaudSegment, { x: number; y: number; z: number; n: number }>();
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) * sc + liver.position.x;
    const wy = pos.getY(i) * sc + liver.position.y;
    const wz = pos.getZ(i) * sc + liver.position.z;
    const seg = couinaudSegment([wx / CM, wy / CM, wz / CM], planes);
    const e = acc.get(seg) ?? { x: 0, y: 0, z: 0, n: 0 };
    e.x += wx;
    e.y += wy;
    e.z += wz;
    e.n++;
    acc.set(seg, e);
  }
  for (const [seg, e] of acc) {
    const sp = labelSprite(COUINAUD_LABEL[seg], '#ffe9c8');
    sp.scale.set(3.6, 0.9, 1);
    sp.position.set(e.x / e.n, e.y / e.n, e.z / e.n);
    g.add(sp);
  }
  return g;
}

/** Riñón en judía con escotadura hiliar: marching cubes sobre `kidneyOuterSdf` (decisión 37). */
export function buildKidneyMesh(k: Kidney): THREE.Mesh {
  const rMax = Math.max(...k.radii) + 6;
  const lo: Vec3 = [k.center[0] - rMax, k.center[1] - rMax, k.center[2] - rMax];
  const hi: Vec3 = [k.center[0] + rMax, k.center[1] + rMax, k.center[2] + rMax];
  const sdf = (p: Vec3) => kidneyOuterSdf(kidneyLocal(p, k), k);
  return meshFromSdf(
    sdf,
    lo,
    hi,
    40,
    new THREE.MeshStandardMaterial({ color: 0x9a5a52, roughness: 0.55, transparent: true, opacity: 0.8 }),
  );
}

/** Epicardio del mismo campo anatómico que la imagen. */
export function buildHeartMesh(a: AnatomyScene): THREE.Mesh {
  // Registrar el dominio, no trasladar otra vez la malla: el SDF ya está registrado.
  // Margen para las capas que MarchingCubes no emite; 140/48 < 130/44 mm por voxel.
  const shift = heartShift(a.person?.cpu);
  const lo: Vec3 = [-55 + shift[0], -25 + shift[1], shift[2]];
  const hi: Vec3 = [85 + shift[0], 85 + shift[1], 125 + shift[2]];
  return meshFromSdf(
    (p) => heartOuterSdf(p, domeFloor(p, a.diaphragm, a.torso), a.person?.cpu),
    lo,
    hi,
    48,
    new THREE.MeshStandardMaterial({ color: 0xb04848, roughness: 0.6, transparent: true, opacity: 0.45, depthWrite: false }),
  );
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
  const abdominalSurface = surfaces.abdominal;
  const g = new THREE.Group();
  if (a.identity.person === 's0028') {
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
  if (!a.hasAbdominalAtlas) {
    const liver = buildLiverMesh(a);
    g.add(liver, buildCouinaudLabels(a, liver));
  }
  g.add(buildPosteriorMuscles(a));
  const bowel = variableTube(
    { kind: 'tube', nodes: BOWEL_NODES.map((p, i) => ({ p, r: BOWEL_REST_RADII[i] })).filter(({ p }) => p[2] > -240), apScale: 1 },
    0xcda08b,
    0.85,
  );
  bowel.name = 'Asas yeyunoileales';
  if (!a.hasAbdominalAtlas) g.add(bowel);
  if (a.hasAbdominalAtlas) {
    if (!abdominalSurface) throw new Error('Mallas abdominales sin cargar');
    const colors = [0xd3ab72, 0xcda08b, 0xd8bc76, 0x986991, 0x995d49, 0x914849, 0x914849, 0x78a45f, 0xd8d3bd, 0xa4665b, 0xbbb6c6];
    for (const [i, f] of [...ABDOMINAL_SURFACE.fields, ...ABDOMINAL_SURFACE.envelopes].entries()) {
      const envelope = 'fascia' in f;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(abdominalSurface.subarray(f.offset, f.offset + f.count * 3), 3));
      const textured = [5, 6, 9].includes(i);
      if (envelope || textured) prepareOrganSurface(geometry, textured ? i === 9 : undefined);
      else geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: envelope ? (f.fascia ? 0xe9dfc5 : 0xd8bc76) : colors[i],
          roughness: i === 9 ? 0.94 : 0.8,
          vertexColors: textured,
          transparent: !(textured || i === 8 || i === 10),
          depthWrite: !envelope,
          opacity: envelope ? (f.fascia ? 0.12 : 0.24) : textured ? 1 : i === 4 ? 0.62 : i === 2 ? 0.65 : i === 7 ? 0.7 : 0.85,
        }),
      );
      mesh.scale.setScalar(CM);
      mesh.name = f.name;
      g.add(mesh);
    }
  }
  // Diafragma: superficie paramétrica sobre toda la sección del tronco (misma
  // diaphragmHeight que el clasificador: dos hemicúpulas sobre la inserción costal)
  const nR = a.hasAbdominalAtlas ? 96 : 20;
  const nA = a.hasAbdominalAtlas ? 192 : 48;
  const pos: number[] = [];
  const idx: number[] = [];
  const wall = a.wallThickness();
  const cy = a.torso.y0 ?? 0;
  const rim = Array.from({ length: nA + 1 }, (_, i) => diaphragmRim((i / nA) * Math.PI * 2, a.diaphragm, a.torso, wall));
  for (let j = 0; j <= nR; j++) {
    const rho = j / nR;
    for (let i = 0; i <= nA; i++) {
      const x = rim[i][0] * rho;
      const y = cy + (rim[i][1] - cy) * rho;
      pos.push(x * CM, y * CM, diaphragmSurfaceZ(x, y, a.diaphragm, a.torso) * CM);
    }
  }
  for (let j = 0; j < nR; j++)
    for (let i = 0; i < nA; i++) {
      const p = j * (nA + 1) + i;
      idx.push(p, p + 1, p + nA + 1, p + 1, p + nA + 2, p + nA + 1);
    }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  dg.setIndex(idx);
  dg.computeVertexNormals();
  g.add(
    new THREE.Mesh(
      dg,
      new THREE.MeshStandardMaterial({
        color: 0xc9cfd8,
        roughness: 0.6,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  const gb = buildGallbladderMesh(a);
  const heart = buildHeartMesh(a);
  if (!a.hasAbdominalAtlas) g.add(gb);
  g.add(heart);
  // Riñones: judía con hilio por marching cubes sobre el MISMO SDF; seno como elipsoide interior
  for (const k of [a.kidneyRight, a.kidneyLeft]) {
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...k.u), new THREE.Vector3(...k.v), new THREE.Vector3(...k.w));
    if (!a.hasAbdominalAtlas) g.add(buildKidneyMesh(k));
    const sinus = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshStandardMaterial({ color: 0xe0c27a, roughness: 0.6 }));
    sinus.scale.set(k.sinusRadii[0] * CM, k.sinusRadii[1] * CM, k.sinusRadii[2] * CM);
    sinus.position.set(0, k.sinusOffset * CM, 0);
    const kg = new THREE.Group();
    kg.add(sinus);
    kg.setRotationFromMatrix(basis);
    kg.position.set(k.center[0] * CM, k.center[1] * CM, k.center[2] * CM);
    g.add(kg);
  }
  // Vía biliar (verde), fina
  for (const d of a.ducts) g.add(variableTube(d.tube, 0x5fc86a, 0.95));
  return g;
}

/** Posterior supports use the acoustic fields and the same vertebral registration. */
export function buildPosteriorMuscles(a: AnatomyScene): THREE.Group {
  const group = new THREE.Group(),
    offset = a.spine.y0 + 46;
  for (const side of [-1, 1]) {
    const q = ATLAS_QUADRATUS;
    // Resolver el contorno compartido con el mismo trabajo 40³: el campo Atlas
    // ocupa ~100 mm frente al cubo legacy de 230 mm. MarchingCubes omite celdas
    // de borde: reservar dos celdas exteriores completas. Este collar es soporte
    // de extracción; no representa una separación adiposa anatómica.
    const padding = (2 * (q.zTop - q.zBottom)) / (40 - 4);
    const lo: Vec3 = a.hasAbdominalAtlas
      ? [side < 0 ? -q.xBottom - padding : q.xMedial - padding, q.yBottom - q.halfThickness - padding, q.zBottom - padding]
      : [side < 0 ? -110 : 15, -160, -260];
    const hi: Vec3 = a.hasAbdominalAtlas
      ? [side < 0 ? -q.xMedial + padding : q.xBottom + padding, q.yTop + q.halfThickness + padding, q.zTop + padding]
      : [side < 0 ? -15 : 110, -10, -30];
    for (const kind of ['psoas', 'quadratus'] as const) {
      if (a.hasAbdominalAtlas && kind === 'psoas') continue;
      const field = (p: Vec3) => {
        const local: Vec3 = [p[0], p[1] - offset, p[2]];
        const sideDistance = side < 0 ? p[0] : -p[0];
        if (kind === 'psoas') return Math.max(psoasSdf(local, a.person.cpu), sideDistance);
        const peri = Math.min(...[a.kidneyRight, a.kidneyLeft].map((k) => perirenalOuterSdf(kidneyLocal(p, k), k)));
        return Math.max(
          quadratusSdf(a.hasAbdominalAtlas ? p : local, -torsoDepth(p, a.torso) - a.wallThickness(), peri, a.person.cpu),
          sideDistance,
        );
      };
      const mesh = meshFromSdf(field, lo, hi, 40, new THREE.MeshStandardMaterial({ color: 0x8f5956, roughness: 0.85 }));
      if (a.hasAbdominalAtlas) prepareOrganSurface(mesh.geometry);
      mesh.name = `${kind === 'psoas' ? 'Psoas mayor' : 'Cuadrado lumbar'} ${side < 0 ? 'derecho' : 'izquierdo'}`;
      group.add(mesh);
    }
  }
  return group;
}

/** Tubo con radio variable a lo largo de una polilínea (anillos por segmento, Catmull-Rom). */
