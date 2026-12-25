import { smoothChart } from '../../tools/anatomy/s0028-wall-smooth';
import { beforeAll, expect, it } from 'vitest';
import { nodeSin } from '../anatomy/compression';
import { HALF } from '../anatomy/halfFloat';
import { Interface } from '../anatomy/interfaces';
import { wallFaceGradient, wallFaceSd } from '../anatomy/organs/wall';
import { torsoDepth, torsoDepthGradient, torsoSkinPoint, tubeQuery } from '../anatomy/primitives';
import { respiratoryWeightGradient } from '../anatomy/respiratoryNormals';
import { sourceDistance } from '../anatomy/sourceVolume';
import { DIAPHRAGM_THICKNESS_MM, Tissue } from '../anatomy/tissues';
import { startPointsFor } from '../app/startPoints';
import { NORMAL_ADULT } from '../cases';
import { cross, dot, normalize, smoothstep, sub, type Vec3 } from '../core/vec3';
import { firstRegionalWallCrossing, probeContact } from '../probe/contact';
import { CONVEX_C35, probeFrame } from '../probe/probe';
import chartFixtures from './fixtures/s0028-wall-chart.json';
import { abdominalAtlas } from './support/legacyPerson/abdominalAtlas';
import { S0028_BUNDLE as B } from './support/legacyPerson/anatomyBundle';
import { loadS0028Fixture, s0028Raw } from './support/legacyPerson/loadS0028Fixture';
import { abdominalBody } from './support/legacyPerson/referenceBody';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import {
  s0028InsideWall,
  s0028WallAt,
  s0028WallFaceGradient,
  s0028WallSurface,
  s0028WallUploads,
  setS0028Wall,
} from './support/legacyPerson/s0028Wall';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

let scene: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
}, 60_000);

it('el apoyo de las diez poses sin editar usa el cero EDT común', () => {
  for (const pose of startPointsFor(scene.torso, B)) {
    const p = torsoSkinPoint(pose.phi, pose.z, scene.torso);
    expect(Math.abs(torsoDepth(p, scene.torso)), pose.id).toBeLessThan(0.00001);
    const frame = probeFrame({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, scene.torso, CONVEX_C35);
    expect(frame.skinPoint).toEqual(p);
  }
});

it('s0028 desactiva hepaticCostalBody y la piel E mide 1,5 mm', () => {
  expect(scene.torso.profile).toBe(abdominalBody);
  expect(scene.torso.skinMm).toBe(1.5);
});

it('la cara profunda del flanco hepático sigue un perfil gradual a través del empalme', () => {
  for (const phi of [3.25, 3.34, 3.42]) {
    const profile = Array.from({ length: 32 }, (_, i) => {
      const wall = s0028WallSurface(phi, -126 + i);
      if (wall.kind !== 'known') throw new Error('Falta carta en el contacto hepático');
      return wall.interfaceMm;
    });
    for (let i = 1; i + 1 < profile.length; i++) {
      expect(Math.abs(profile[i + 1] - profile[i]), String(phi)).toBeLessThan(1);
      expect(Math.abs(profile[i - 1] - 2 * profile[i] + profile[i + 1]), String(phi)).toBeLessThan(0.35);
    }
  }
});

it('la fascia grasa–músculo conserva una curva gradual en el plano renal oblicuo', () => {
  // Diagonal de la carta que cruza el quiebre visible al inclinar la sonda hacia la 11.ª costilla.
  const fascia = Array.from({ length: 35 }, (_, i) => {
    const wall = s0028WallSurface(3.542 - (0.358 * i) / 34, -102 - (53 * i) / 34);
    return wall.kind === 'known' ? wall.outerMm : NaN;
  });
  // La comprobación se limita a ternas conocidas. Antes, la mayor segunda diferencia era de 0,77 mm.
  const bends = fascia
    .slice(1, -1)
    .map((b, i) => Math.abs(fascia[i] - 2 * b + fascia[i + 2]))
    .filter(Number.isFinite);
  expect(bends.length).toBeGreaterThanOrEqual(24);
  expect(Math.max(...bends)).toBeLessThan(0.22);
});

/** Lectura bilineal independiente de la carta idealizada del recurso (decisión 489): fila y columna fraccionarias. */
function chartBounds(row: number, col: number): [number, number] {
  const band = row < 90 ? 0 : 1,
    y = row - 90 * band,
    x = col % 64,
    data = s0028WallUploads()[band * 8 + Math.floor(col / 64)].data;
  const y0 = Math.floor(y),
    x0 = Math.floor(x),
    fy = y - y0,
    fx = x - x0;
  const at = (k: number, dy: number, dx: number) => HALF[data[((y0 + dy) * 65 + x0 + dx) * 2 + k]];
  const read = (k: number) => (1 - fy) * ((1 - fx) * at(k, 0, 0) + fx * at(k, 0, 1)) + fy * ((1 - fx) * at(k, 1, 0) + fx * at(k, 1, 1));
  return [read(0), read(1)];
}

it('proyecta por EDT y lee la carta bilineal v2 con fixtures directos', () => {
  // Los fixtures calculan la proyección directa con el bloque de profundidad y la carta publicados. El oráculo de
  // interpolación vuelve a leer la tesela activa.
  for (const f of chartFixtures) {
    const p: Vec3 = [f.point[0], f.point[1], f.point[2]],
      q = s0028WallAt(p);
    expect(q?.kind).toBe('known');
    if (q?.kind !== 'known') throw new Error('Carta sin soporte directo');
    expect(Math.abs(q.z - (f.direct.row * 1.5 - 210))).toBeLessThan(0.005);
    expect(Math.abs(q.phi - (f.direct.col * 2 * Math.PI) / 512)).toBeLessThan(0.0001);
    expect(Math.abs(q.depthMm - f.direct.depth)).toBeLessThan(0.005);
    const bounds = chartBounds(f.direct.row, f.direct.col);
    expect(Math.abs(q.outerMm - bounds[0])).toBeLessThan(0.005);
    expect(Math.abs(q.innerMm - bounds[1])).toBeLessThan(0.005);
    expect(Math.abs(bounds[0] - f.direct.bounds[0])).toBeLessThan(1.5);
    expect(Math.abs(bounds[1] - f.direct.bounds[1])).toBeLessThan(1.5);
  }
});

it('la banda propia y sus caras sustituyen W global: se dibuja como músculo de pared y conserva su procedencia D/E', () => {
  // Perfil propio v2 desde las tres caras del mismo atlas que dibuja el modo B.
  const f = chartFixtures[0];
  const fat: Vec3 = [f.skin[0] - 20 * f.normal[0], f.skin[1] - 20 * f.normal[1], f.skin[2] - 20 * f.normal[2]];
  const band: Vec3 = [f.point[0], f.point[1], f.point[2]];
  const q = s0028WallAt(band);
  expect(q?.kind).toBe('known');
  if (q?.kind !== 'known') throw new Error('Falta el perfil propio');
  const bounds = chartBounds(f.direct.row, f.direct.col);
  expect(Math.abs(q.outerMm - bounds[0])).toBeLessThan(0.005);
  expect(Math.abs(q.innerMm - bounds[1])).toBeLessThan(0.005);
  expect(q.provenance[3]).toBe('U');
  expect(scene.classify(fat, BASELINE_CALIBER)).toMatchObject({ tissue: Tissue.Fat, wall: 'fat-D/E' });
  // Decisión 352: la banda blanda entre el panículo y la cavidad se ve como lo que es en una ecografía, músculo entre dos vainas.
  expect(scene.classify(band, BASELINE_CALIBER)).toMatchObject({ tissue: Tissue.Muscle, wall: 'band-D/E' });
  // La vaina anterior se dibuja desde sus dos lados y la grasa lleva su fascia superficial, estimada dentro del panículo.
  const along = (mm: number): Vec3 => [f.skin[0] - mm * f.normal[0], f.skin[1] - mm * f.normal[1], f.skin[2] - mm * f.normal[2]];
  const faces = new Set<Interface>();
  for (let mm = 2; mm < q.innerMm + 5; mm += 0.25) {
    const c = scene.classify(along(mm), BASELINE_CALIBER);
    if (c.wall === 'fat-D/E' || c.wall === 'band-D/E') faces.add(c.interface);
    if (c.wall === 'band-D/E') expect([Interface.DeepFascia, Interface.Peritoneum]).toContain(c.interface);
  }
  expect([...faces].sort()).toEqual([Interface.SkinFat, Interface.Scarpa, Interface.DeepFascia, Interface.Peritoneum].sort());
  expect(q.superficialFasciaMm).toBeGreaterThan(1.5);
  expect(q.superficialFasciaMm).toBeLessThan(q.outerMm);
  expect(Math.abs(scene.insideWallMm(band) - (f.direct.depth - bounds[1]))).toBeLessThan(0.005);
  const before = [
    scene.classify(band, BASELINE_CALIBER),
    scene.respiratoryWeight(band),
    scene.insideWallMm(band),
    wallFaceSd(band, Interface.Peritoneum, scene.torso),
  ];
  const { fatMm, muscleMm } = scene.torso;
  try {
    scene.torso.fatMm += 55;
    scene.torso.muscleMm += 30;
    expect([
      scene.classify(band, BASELINE_CALIBER),
      scene.respiratoryWeight(band),
      scene.insideWallMm(band),
      wallFaceSd(band, Interface.Peritoneum, scene.torso),
    ]).toEqual(before);
  } finally {
    Object.assign(scene.torso, { fatMm, muscleMm });
  }
});

it('una celda D/E vale a cualquier profundidad y una celda U no vale a ninguna', () => {
  // Más allá de la cara interna, inside > 0 es interior del cuerpo: contacto, respiración y cruce lo necesitan.
  for (const f of chartFixtures)
    for (const d of [0, 20, 60]) {
      const p: Vec3 = [f.skin[0] - d * f.normal[0], f.skin[1] - d * f.normal[1], f.skin[2] - d * f.normal[2]];
      const q = s0028WallAt(p);
      expect(q?.kind, `fila ${f.row}, columna ${f.col}, ${d} mm`).toBe('known');
      if (q?.kind !== 'known') continue;
      expect(q.depthMm).toBe(-torsoDepth(p, scene.torso));
      expect(Math.sign(s0028InsideWall(p)!)).toBe(d === 60 ? 1 : -1);
      expect(Number.isFinite(wallFaceSd(p, Interface.Peritoneum, scene.torso))).toBe(true);
    }
  // Posterior U/P3 a lo largo de su normal EDT: la celda U decide aunque cambie la profundidad. Sin cara interna; su peso
  // respiratorio es la rampa por profundidad de su fila (r2b-U, s0028UContact.test.ts), nulo cerca de la piel.
  // (φ = 0 tiene pared estimada desde la decisión 559; su testigo pasa a φ = 5,4.)
  for (const phi of [5.4, 3.926991])
    for (const d of [0, 20, 60]) {
      const skin = torsoSkinPoint(phi, -194, scene.torso),
        g = torsoDepthGradient(skin, scene.torso),
        n = Math.hypot(...g);
      const p: Vec3 = [skin[0] - (d * g[0]) / n, skin[1] - (d * g[1]) / n, skin[2] - (d * g[2]) / n];
      expect(s0028WallAt(p), `φ ${phi}, ${d} mm`).toMatchObject({ kind: 'unknown', reason: 'coverage' });
      expect(s0028InsideWall(p)).toBeNull();
      if (d < 20) expect(scene.respiratoryWeight(p)).toBe(0);
      expect(Number.isNaN(wallFaceSd(p, Interface.Peritoneum, scene.torso))).toBe(true);
      expect(wallFaceGradient(p, Interface.Peritoneum, scene.torso).every(Number.isNaN)).toBe(true);
    }
});

it('cada cara y el peso respiratorio usan el gradiente analítico regional: una consulta y la pendiente de su celda', () => {
  // Fórmula independiente: −∇τ − P(∂B/∂c·∇c + ∂B/∂f·∇f), P = I − ∇τ∇τᵀ/|∇τ|², centro de fila constante en z.
  const centers = s0028WallUploads().find((u) => u.offset === B.wall.centerOffset)!.data;
  const points: Vec3[] = [[-115, 44, -108], ...chartFixtures.map((f) => [f.point[0], f.point[1], f.point[2]] as Vec3)];
  for (const m of points) {
    const q = s0028WallAt(m);
    if (q?.kind !== 'known') throw new Error('Punto de banda sin carta');
    const g = torsoDepthGradient(m, scene.torso),
      gg = dot(g, g),
      tau = torsoDepth(m, scene.torso);
    const s: Vec3 = [m[0] - (tau * g[0]) / gg, m[1] - (tau * g[1]) / gg, m[2] - (tau * g[2]) / gg];
    const row = (s[2] + 210) / 1.5,
      lo = Math.floor(row);
    const cy = HALF[centers[2 * lo + 1]] * (1 - (row - lo)) + HALF[centers[2 * Math.min(180, lo + 1) + 1]] * (row - lo);
    const X = s[0],
      Y = s[1] - cy;
    expect(Math.atan2(Y, X)).toBeCloseTo(q.phi, 12);
    const col = ((((q.phi / (2 * Math.PI)) % 1) + 1) % 1) * 512;
    const e = 1e-4,
      sc = col - Math.floor(col) < 0.5 ? e : -e,
      sr = row - Math.min(179, lo) < 0.5 ? e : -e;
    const at = (dc: number, dr: number) => s0028WallSurface(((col + dc) * 2 * Math.PI) / 512, (row + dr) * 1.5 - 210);
    for (const [face, key, boundary] of [
      [Interface.DeepFascia, 'outerMm', 0],
      [Interface.Peritoneum, 'interfaceMm', 2],
    ] as const) {
      const c1 = at(sc, 0),
        r1 = at(0, sr);
      if (c1.kind !== 'known' || r1.kind !== 'known') throw new Error('Pendiente fuera de la celda');
      const a = ((512 / (2 * Math.PI)) * ((c1[key] - q[key]) / sc)) / (X * X + Y * Y);
      const v: Vec3 = [-Y * a, X * a, (r1[key] - q[key]) / sr / 1.5];
      const t = dot(g, v) / gg;
      const expected: Vec3 = [-g[0] - v[0] + g[0] * t, -g[1] - v[1] + g[1] * t, -g[2] - v[2] + g[2] * t];
      const got = wallFaceGradient(m, face, scene.torso);
      for (const axis of [0, 1, 2]) expect(got[axis]).toBeCloseTo(expected[axis], 6);
      expect(s0028WallFaceGradient(m, boundary)!.sd).toBe(q.depthMm - q[key]);
      // La pendiente regional cambia la normal respecto de la cutánea donde la carta no es plana.
      if (Math.hypot(...v) > 0.01) expect(Math.hypot(got[0] + g[0], got[1] + g[1], got[2] + g[2])).toBeGreaterThan(0.005);
    }
    const ip = wallFaceGradient(m, Interface.Peritoneum, scene.torso),
      inside = scene.insideWallMm(m);
    const dx = m[0] - scene.spine.x0,
      dy = m[1] - scene.spine.y0,
      rs = Math.hypot(dx, dy);
    const slope = (lo: number, hi: number, x: number) => {
      const u = (x - lo) / (hi - lo);
      return u > 0 && u < 1 ? (6 * u * (1 - u)) / (hi - lo) : 0;
    };
    const ka = smoothstep(scene.spine.r + 5, scene.spine.r + 35, rs) * slope(0, 25, inside),
      kb = (smoothstep(0, 25, inside) * slope(scene.spine.r + 5, scene.spine.r + 35, rs)) / rs;
    const w = respiratoryWeightGradient(scene, m);
    expect(w[0]).toBeCloseTo(ka * ip[0] + kb * dx, 12);
    expect(w[1]).toBeCloseTo(ka * ip[1] + kb * dy, 12);
    expect(w[2]).toBeCloseTo(ka * ip[2], 12);
  }
  // La piel E sólo tiene el gradiente EDT.
  const m: Vec3 = [-115, 44, -108],
    g = torsoDepthGradient(m, scene.torso);
  expect(wallFaceGradient(m, Interface.SkinFat, scene.torso)).toEqual([-g[0], -g[1], -g[2]]);
});

it('la vía directa de inside y la EDT sin reservas son bit a bit las de la consulta general', () => {
  // Referencia: la EDT con su gradiente central tal como estaban antes de quitar las reservas de memoria.
  const reference = (p: Vec3): number => {
    const f = B.depth;
    const at: Vec3 = [0, 0, 0];
    let outside = 0;
    for (let i = 0; i < 3; i++) {
      const q = (p[i] - f.originMm[i]) / 3;
      const a = Math.max(0, Math.min(f.dimensions[i] - 1, q));
      at[i] = f.originMm[i] + a * 3;
      outside += (q - a) ** 2;
    }
    return sourceDistance(abdominalAtlas!, at, f, B.abdominal.textureDimensions) + Math.sqrt(outside) * 3;
  };
  let known = 0,
    unknown = 0;
  for (let z = -230; z <= 75; z += 9.7)
    for (let y = -140; y <= 150; y += 13.3)
      for (let x = -170; x <= 170; x += 12.1) {
        const p: Vec3 = [x, y, z];
        expect(Object.is(torsoDepth(p, scene.torso), reference(p))).toBe(true);
        const g = torsoDepthGradient(p, scene.torso);
        for (let axis = 0; axis < 3; axis++) {
          const a: Vec3 = [...p],
            b: Vec3 = [...p];
          a[axis] += 1.5;
          b[axis] -= 1.5;
          expect(Object.is(g[axis], (reference(a) - reference(b)) / 3)).toBe(true);
        }
        const q = s0028WallAt(p);
        const expected = q?.kind === 'known' ? q.depthMm - q.interfaceMm : null;
        expect(Object.is(s0028InsideWall(p), expected), JSON.stringify(p)).toBe(true);
        if (expected === null) unknown++;
        else known++;
      }
  expect(known).toBeGreaterThan(1000);
  expect(unknown).toBeGreaterThan(1000);
});

it('el marco usa cinco puntos del mismo cero y huella rígida de 13 mm, con normal exterior', () => {
  for (const p of startPointsFor(scene.torso, B)) {
    const pose = { ...p, rock: p.rock ?? 0, tilt: p.tilt ?? 0, lift: 0 };
    const f = probeFrame(pose, scene.torso, CONVEX_C35);
    const h = 6.5,
      dp = h / Math.max(40, Math.hypot(f.skinPoint[0], f.skinPoint[1] - (scene.torso.y0 ?? 0)));
    const n = normalize(
      cross(
        sub(torsoSkinPoint(p.phi + dp, p.z, scene.torso), torsoSkinPoint(p.phi - dp, p.z, scene.torso)),
        sub(torsoSkinPoint(p.phi, p.z + h, scene.torso), torsoSkinPoint(p.phi, p.z - h, scene.torso)),
      ),
    );
    expect(f.skinNormal).toEqual(n);
    expect(dot(n, [Math.cos(p.phi), Math.sin(p.phi), 0])).toBeGreaterThan(0);
  }
});

it('posterior U no es aire, órgano ni anillo muscular; sus interfaces finas están ausentes', () => {
  expect(s0028WallSurface(1.5 * Math.PI, -130)).toMatchObject({ kind: 'unknown' });
  const m: Vec3 = [-80, -85, -160];
  expect(s0028WallAt(m)).toMatchObject({ kind: 'unknown' });
  const c = scene.classify(m, BASELINE_CALIBER);
  // Sin carta, la pared posterior sigue rotulada U; se dibuja como grasa estimada, no como un gris aparte (decisión 371).
  expect(c).toMatchObject({ tissue: Tissue.Fat, wall: 'U', approximation: 'grasa-estimada' });
  expect(Number.isNaN(wallFaceSd(m, Interface.Peritoneum, scene.torso))).toBe(true);
  expect(s0028InsideWall(m)).toBeNull();
});

it('un paquete enteramente U mantiene el fondo rotulado y nunca produce una banda NaN', () => {
  const capacity = s0028Raw('annotation-capacity'),
    skin = s0028Raw('skin-polar');
  const unknown = capacity.slice(0),
    words = new Uint16Array(unknown, 4096);
  const page = 65 * 91 * 2;
  for (let tile = 0; tile < 16; tile++)
    for (let cell = 0; cell < 65 * 91; cell++) {
      const k = tile * page * 2 + cell * 2;
      words[k] = words[k + 1] = words[k + page] = 0x7e00;
      words[k + page + 1] = 0;
    }
  // Su bloque derivado coherente: sin nodo conocido no hay E en ningún nodo (la rampa por fila se conserva).
  new Uint16Array(unknown, 4096 + B.wall.payloadBytes, 512 * 181 * 2).fill(0x7e00);
  try {
    setS0028Wall(unknown, skin);
    const scene = new AnatomyScene(NORMAL_ADULT);
    const p: Vec3 = [0, 109.03521552681923, -90];
    expect(s0028WallAt(p)).toMatchObject({ kind: 'unknown', reason: 'coverage' });
    // Contrato sustituido (decisión 343): sin carta de pared, este punto del panículo ya no es fondo U, porque el TAC dice
    // grasa (grasa D del abdomen a 3 mm). El fondo sigue rotulado U donde el TAC no dice grasa ni hay máscara.
    expect(scene.classify(p, BASELINE_CALIBER)).toMatchObject({ tissue: Tissue.Fat, boundaryDistance: 0 });
    let background: Vec3 | null = null;
    for (let y = p[1]; y > 40 && !background; y -= 1.5) {
      const q: Vec3 = [0, y, -90];
      if (scene.classify(q, BASELINE_CALIBER).solids?.state === 'U') background = q;
    }
    expect(background).not.toBeNull();
    // El fondo sin dueño sigue rotulado: U en la pared, con su material estimado (grasa de pared o, más adentro, visceral).
    const fondo = scene.classify(background!, BASELINE_CALIBER);
    expect(fondo).toMatchObject({ approximation: 'grasa-estimada', boundaryDistance: 0 });
    expect([Tissue.Fat, Tissue.MesentericFat]).toContain(fondo.tissue);
    expect(s0028InsideWall(p)).toBeNull();
    expect(scene.respiratoryWeight(p)).toBe(0);
  } finally {
    setS0028Wall(capacity, skin);
  }
});

it('el contacto no usa W del hábito y un haz exterior nunca acopla', () => {
  const pose = { phi: Math.PI / 2, z: -90, yaw: 0, rock: 0, tilt: 0, lift: 25 };
  const a = probeContact(pose, CONVEX_C35, scene.torso);
  const { fatMm, muscleMm } = scene.torso;
  try {
    scene.torso.fatMm += 55;
    scene.torso.muscleMm += 30;
    expect(probeContact(pose, CONVEX_C35, scene.torso)).toEqual(a);
  } finally {
    Object.assign(scene.torso, { fatMm, muscleMm });
  }
  expect(Math.max(...probeContact({ ...pose, lift: 0, rock: Math.PI }, CONVEX_C35, scene.torso).contact)).toBe(0);
});

it('el cruce aborta en U y no encuentra detrás una cara inventada', () => {
  expect(firstRegionalWallCrossing((r) => (r > 2 && r < 4 ? null : r - 6), 0, 10)).toBeNull();
  expect(firstRegionalWallCrossing((r) => r - 6.25, 0, 6.25)).toBeCloseTo(6.25, 5);
});

it('el cruce informado coincide con la cara interna regional física de cada nodo válido', () => {
  const contact = probeContact({ phi: Math.PI / 2, z: -90, yaw: 0, rock: 0, tilt: 0, lift: 25 }, CONVEX_C35, scene.torso);
  let checked = 0;
  const center = Math.floor(contact.nodes.length / 2);
  for (let k = center - 1; k <= center + 1; k++) {
    const r = contact.summary.wallAlongMm[k],
      rs = contact.summary.skinAlongMm[k];
    if (!Number.isFinite(r) || !Number.isFinite(rs)) continue;
    const s = nodeSin(k, CONVEX_C35.halfSector),
      c = Math.sqrt(1 - s * s),
      f = contact.frame;
    const direction: Vec3 = [f.axial[0] * c + f.lateral[0] * s, f.axial[1] * c + f.lateral[1] * s, f.axial[2] * c + f.lateral[2] * s];
    const at = (depth: number): Vec3 => [
      f.curvatureCenter[0] + direction[0] * (60 + depth),
      f.curvatureCenter[1] + direction[1] * (60 + depth),
      f.curvatureCenter[2] + direction[2] * (60 + depth),
    ];
    expect(Math.abs(s0028InsideWall(at(r))!)).toBeLessThan(0.001);
    // Barrido fino independiente: antes del cruce no puede aparecer otra entrada conocida.
    for (let d = rs; d < r - 0.05; d += 0.05) {
      const inside = s0028InsideWall(at(d));
      expect(inside).not.toBeNull();
      expect(inside!).toBeLessThan(0);
    }
    checked++;
  }
  expect(checked).toBeGreaterThan(0);
});

it('encuentra el primer cruce real de la pared al deslizar, apretar y retirar la sonda', () => {
  const tr = CONVEX_C35;
  for (const id of ['epigastric', 'renal'] as const) {
    const sp = startPointsFor(scene.torso, B).find((p) => p.id === id)!,
      pose = { ...sp, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 };
    for (const lift of [-4, 0, 1.5, 3, 8])
      for (const dz of [-1, 0, 1]) {
        const contact = probeContact({ ...pose, z: sp.z + dz, lift }, tr, scene.torso),
          f = contact.frame;
        for (let k = 24; k <= 30; k++) {
          const s = nodeSin(k, tr.halfSector),
            c = Math.sqrt(1 - s * s),
            tag = `${id} lift${lift} dz${dz} nodo${k}`;
          const at = (r: number) =>
            f.curvatureCenter.map((v, i) => v + (tr.curvatureRadius + r) * (f.axial[i] * c + f.lateral[i] * s)) as Vec3;
          const skin = contact.summary.skinAlongMm[k],
            wall = contact.summary.wallAlongMm[k];
          // La piel y la cara se miden en el marco final, con la presión o la retirada ya aplicadas.
          expect(Math.abs(torsoDepth(at(skin), scene.torso)), tag).toBeLessThan(0.001);
          expect(Math.abs(s0028InsideWall(at(wall))!), tag).toBeLessThan(0.001);
          let first = skin;
          while (s0028InsideWall(at(first))! < 0 && first < skin + 120) first += 0.05;
          expect(Math.abs(wall - first), tag).toBeLessThan(0.051);
        }
      }
    const lifted = probeContact({ ...pose, lift: 30 }, tr, scene.torso);
    expect(Math.min(...lifted.summary.skinAlongMm), id).toBeGreaterThan(4.5);
    expect(Math.max(...lifted.contact), id).toBe(0);
  }
});

it('prepara el hueco cerrado como E y el runtime conserva U y rechaza datos corruptos', () => {
  const capacity = s0028Raw('annotation-capacity'),
    skin = s0028Raw('skin-polar');
  const words = new Uint16Array(capacity, 4096);
  const stride = 65 * 91 * 2 * 2;
  const page = stride / 2;
  const k = 2 * stride + (80 * 65 + 1) * 2;
  // Nodo interior sin cambiar ningún halo. Se prepara una copia para el generador.
  const unknown = capacity.slice(0),
    u = new Uint16Array(unknown, 4096);
  u[k] = u[k + 1] = u[k + page] = 0x7e00;
  u[k + page + 1] = 0;
  new Uint16Array(unknown, 4096 + B.wall.payloadBytes, 512 * 181 * 2).fill(0x7e00, (80 * 512 + 129) * 2, (80 * 512 + 129) * 2 + 2);
  const prepared = smoothChart(u.subarray(0, B.wall.payloadBytes / 2));
  expect(HALF[prepared[k + page + 1]]).toBe(504);
  for (const channel of [0, 1, page]) {
    const left = HALF[prepared[k + channel - 2]],
      right = HALF[prepared[k + channel + 2]];
    expect(HALF[prepared[k + channel]]).toBeGreaterThan(Math.min(left, right) - 1);
    expect(HALF[prepared[k + channel]]).toBeLessThan(Math.max(left, right) + 1);
  }
  try {
    setS0028Wall(unknown, skin);
    expect(s0028WallSurface((129 * 2 * Math.PI) / 512, -90)).toMatchObject({ kind: 'unknown', reason: 'coverage' });
    expect(s0028WallSurface((384 * 2 * Math.PI) / 512, -90)).toMatchObject({ kind: 'unknown', reason: 'coverage' });
    u[k] = 0;
    expect(() => setS0028Wall(unknown, skin)).toThrow(/U.*cero/);
    const corrupt = capacity.slice(0);
    new Uint16Array(corrupt, 4096)[2 * 64] ^= 1;
    expect(() => setS0028Wall(corrupt, skin)).toThrow(/Halo/);
  } finally {
    setS0028Wall(capacity, skin);
  }
  expect(words[k]).not.toBe(0);
});

it('el signo renal histórico es interior: −25,5 mm no significa una cara exterior', () => {
  // Misma cara vieja de main, guardada por la auditoría de la persona; EDT negativa = dentro.
  const oldFace: Vec3 = [-121.00717820618311, 52.83236439756767, -142.6];
  expect(torsoDepth(oldFace, scene.torso)).toBeLessThan(0);
  // La cara fija queda unos 6,5 mm más cerca del cero de la piel idealizada; el alisado de la profundidad (559) la mueve 0,05 mm.
  expect(torsoDepth(oldFace, scene.torso)).toBeCloseTo(-10.6950234904362, 6);
});

it('el hígado fuente no se recorta con la W ni la cúpula procedurales de otra anatomía', () => {
  for (const p of [
    [-80, 40, -50],
    [0, 126, -60],
  ] satisfies Vec3[]) {
    expect(scene.liverInteriorMargin(p)).toBe(-scene.liverSdf(p));
    expect(scene.faceSdf(p, BASELINE_CALIBER, 'liverSurface')).toBe(scene.liverSdf(p));
    expect(Number.isFinite(scene.faceSdf(p, BASELINE_CALIBER, 'dome'))).toBe(true);
  }
});

it('el diafragma de s0028 es la lámina bajo la base de su pulmón, no la cúpula de la otra persona (decisión 348)', () => {
  // Oráculo independiente: la distancia al pulmón de su máscara, leída aquí. Bajo la base (el pulmón queda encima), a menos del
  // espesor del diafragma y sin dueño, el punto es diafragma; lejos del pulmón, nunca, tampoco junto al corazón: la lámina que lo
  // rodeaba lo dibujaba como una diana (decisión 532).
  const lung = (p: Vec3) => s0028SourceValue(p, 'lung').d;
  const far = (d: number) => d > DIAPHRAGM_THICKNESS_MM + 0.5 || d < -0.5;
  let sheet = 0,
    faced = 0,
    away = 0,
    besideHeart = 0;
  for (let x = -110; x <= 100; x += 7)
    for (let y = -70; y <= 70; y += 7)
      for (let z = -80; z <= 40; z += 1.5) {
        const p: Vec3 = [x, y, z],
          c = scene.classify(p, BASELINE_CALIBER);
        if (far(lung(p))) {
          if (lung(p) > 0) away++;
          if (!far(s0028SourceValue(p, 'heart').d)) besideHeart++;
          expect(c.tissue, p.join(',')).not.toBe(Tissue.Diaphragm);
          continue;
        }
        const d = lung(p),
          below = lung([x, y, z + 3]) < d - 1;
        if (!(d >= 0.2 && d < DIAPHRAGM_THICKNESS_MM - 0.2) || !below || c.solids?.state !== 'U' || c.vesselHit) continue;
        // El corazón sano (decisión 545) sale hasta 2,7 mm del saco del TAC junto a la base: ahí gana su pared.
        if (c.tissue === Tissue.Myocardium && s0028SourceValue(p, 'heart').d < 2.7) continue;
        sheet++;
        expect(c, p.join(',')).toMatchObject({ tissue: Tissue.Diaphragm, approximation: 'diaphragm-lung-base' });
        // La mitad abdominal dibuja la cara hepática, a su distancia de la superficie de nivel, salvo que otra cara quede más cerca.
        if (d > 0.5 * DIAPHRAGM_THICKNESS_MM + 0.2) {
          expect(c.interfaceDistance, p.join(',')).toBeLessThanOrEqual(DIAPHRAGM_THICKNESS_MM - d + 1e-9);
          if (c.interface !== Interface.DiaphragmLiver) continue;
          faced++;
          expect(c.interfaceDistance, p.join(',')).toBeCloseTo(DIAPHRAGM_THICKNESS_MM - d, 9);
        }
      }
  expect(besideHeart).toBeGreaterThan(150);
  expect(sheet).toBeGreaterThan(150);
  expect(faced).toBeGreaterThan(50);
  expect(away).toBeGreaterThan(10000);
  // La cara es una superficie de nivel del pulmón de la persona: no depende del espesor de pared del torso analítico.
  const p: Vec3 = [-60, 0, -20];
  const before = scene.faceSdf(p, BASELINE_CALIBER, 'dome'),
    { fatMm, muscleMm } = scene.torso;
  try {
    scene.torso.fatMm += 55;
    scene.torso.muscleMm += 30;
    expect(scene.faceSdf(p, BASELINE_CALIBER, 'dome')).toBe(before);
  } finally {
    Object.assign(scene.torso, { fatMm, muscleMm });
  }
});

it('el pulmón no toca la cava (decisión 375): entre su luz y la pleura quedan la pared del vaso y la lámina del diafragma', () => {
  const lung = (p: Vec3) => s0028SourceValue(p, 'lung').d;
  const cava = scene.vessels.filter((v) => v.flowFactor === undefined && String(v.id).startsWith('ivc'));
  expect(cava).toHaveLength(2);
  const gap = cava[0].wallMm + DIAPHRAGM_THICKNESS_MM + 0.2;
  let beside = 0,
    touching = 0,
    sheet = 0,
    chest = 0;
  for (let x = -60; x <= 20; x += 1.25)
    for (let y = -40; y <= 110; y += 1.25)
      for (let z = -60; z <= 45; z += 1.25) {
        const p: Vec3 = [x, y, z],
          d = lung(p);
        // Oráculo independiente: la distancia a la luz del tubo. A menos de la separación (con 1 mm de rejilla) no hay pulmón. Con la
        // cava llena de cada caso lo exige `s0028IvcSite.test.ts` (decisión 558).
        if (d < 14 && Math.min(...cava.map((v) => tubeQuery(p, v.tube).d)) < gap - 1) {
          beside++;
          if (d <= 0) touching++;
        }
        if (d > DIAPHRAGM_THICKNESS_MM + 1 || d < -8) continue;
        const below = lung([x, y, z + 3]) < d - 1,
          front = lung([x, y - 3, z]) < d - 1,
          deep = -torsoDepth(p, scene.torso);
        if (!(d >= 0.2 && d < DIAPHRAGM_THICKNESS_MM - 0.2) || below || !front) continue;
        const cls = scene.classify(p, BASELINE_CALIBER);
        if (cls.solids?.state !== 'U' || cls.vesselHit) continue;
        // La pared del corazón sano sigue hasta 3 mm fuera de su máscara (decisión 545): ahí no hay lámina que dibujar.
        if (cls.tissue === Tissue.Myocardium && s0028SourceValue(p, 'heart').d < 3) continue;
        // Por delante del pulmón hay lámina sólo lejos de la piel: junto a la pared torácica anterior, nunca.
        if (deep > 61) {
          sheet++;
          expect(cls, p.join(',')).toMatchObject({ tissue: Tissue.Diaphragm, approximation: 'diaphragm-lung-base' });
        } else if (deep < 59) {
          chest++;
          expect(cls.tissue, p.join(',')).not.toBe(Tissue.Diaphragm);
        }
      }
  // Medido el 26-11-2026, rejilla de 1,25 mm: 1.706, 2.827 y 1.709. Con la de 1,5 mm, 993 junto a la cava: con su calibre
  // regular hasta z 5 (decisión 396) queda más lejos del pulmón.
  expect(touching).toBe(0);
  expect(beside).toBeGreaterThan(1000);
  expect(sheet).toBeGreaterThan(1000);
  expect(chest).toBeGreaterThan(700);
});

it('conserva los campos fuente sin convertir autóctonos en QL ni rellenar músculo alrededor del riñón', () => {
  // El test barre nodos físicos y exige músculo sólo donde la máscara propia lo contiene.
  let psoas = 0,
    autochthon = 0,
    lung = 0,
    cartilage = 0;
  for (let z = -180; z <= 30; z += 15)
    for (let y = -100; y <= 100; y += 15)
      for (let x = -120; x <= 120; x += 15) {
        const p: Vec3 = [x, y, z],
          c = scene.classify(p, BASELINE_CALIBER);
        if (c.tissue === Tissue.Psoas) {
          expect(s0028SourceValue(p, 'posteriorMuscle').d).toBeLessThan(0);
          psoas++;
        }
        // Músculo sin estrías de pared, solo dentro de ella; el de la espalda requiere su campo fuente (decisión 554).
        if (c.tissue === Tissue.Muscle) expect(c.wall).toBe('band-D/E');
        if (c.tissue === Tissue.QuadratusLumborum) {
          expect(s0028SourceValue(p, 'posteriorMuscle').d).toBeLessThan(0);
          autochthon++;
        }
        if (c.tissue === Tissue.Lung) lung++;
        if (c.tissue === Tissue.Cartilage) cartilage++;
      }
  expect(psoas).toBeGreaterThan(0);
  expect(autochthon).toBeGreaterThan(0);
  expect(lung).toBeGreaterThan(0);
  expect(cartilage).toBeGreaterThan(0);
});
