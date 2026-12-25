import { beforeAll, expect, it } from 'vitest';
import { nodeSin, warpAt, warpBound } from '../anatomy/compression';
import { HALF } from '../anatomy/halfFloat';
import { torsoDepth, torsoDepthGradient, torsoSkinPoint } from '../anatomy/primitives';
import { respiratoryWeightGradient } from '../anatomy/respiratoryNormals';
import { indexedSurfaces } from '../anatomy/s0028Surface';
import { startPointsFor } from '../app/startPoints';
import { CASE_IDS, findCase } from '../cases';
import { smoothstep, type Vec3 } from '../core/vec3';
import { CONTACT, probeContact, type ProbeContact } from '../probe/contact';
import { CONVEX_C35, type ProbePose } from '../probe/probe';
import { S0028_BUNDLE as B } from './support/legacyPerson/anatomyBundle';
import { loadS0028Fixture, s0028Raw } from './support/legacyPerson/loadS0028Fixture';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import {
  s0028ContactFace,
  s0028ContactInside,
  s0028InsideWall,
  s0028SkinPoint,
  s0028WallAt,
  s0028WallUploads,
  setS0028Wall,
} from './support/legacyPerson/s0028Wall';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

// Ronda r2b-U (decisiones del propietario 04-11-2026): la sonda acopla por la piel en todo el dominio; un nodo U comprime
// contra la cara interna E del nodo conocido más cercano a ≤12 mm (rotulada) o, sin él, sólo por la piel; la respiración de
// una celda U es una rampa por profundidad con p10/p90 de la cara interna conocida de su fila.
const TILE_WORDS = 65 * 91 * 2 * 2;
const E_OFFSET = 4096 + B.wall.payloadBytes;
let scene: AnatomyScene, capacity: ArrayBuffer, skin: ArrayBuffer;
beforeAll(() => {
  ({ scene, capacity, skin } = loadS0028Fixture());
}, 60_000);

const nodeWord = (tiles: Uint16Array, row: number, col: number, k: number) => {
  const band = row < 90 ? 0 : 1;
  return tiles[(band * 8 + (col >> 6)) * TILE_WORDS + ((91 + row - 90 * band) * 65 + (col & 63)) * 2 + k];
};
const knownCode = (code: number) => [8, 32, 128].every((f) => Math.floor(code / f) % 4 !== 0);
const chartPhi = (col: number) => (col * 2 * Math.PI) / 512;
const chartZ = (row: number) => row * 1.5 - 210;
const poseOf = (p: ProbePose | (Omit<ProbePose, 'rock' | 'tilt' | 'lift'> & Partial<ProbePose>)): ProbePose => ({
  ...p,
  rock: p.rock ?? 0,
  tilt: p.tilt ?? 0,
  lift: p.lift ?? 0,
});
/** El punto a r mm de la cara a lo largo de la línea del nodo k (marco efectivo del contacto). */
const lineAt = (k: ProbeContact, n: number) => {
  const s = nodeSin(n, CONVEX_C35.halfSector),
    c = Math.sqrt(1 - s * s),
    f = k.frame;
  const dir: Vec3 = [f.axial[0] * c + f.lateral[0] * s, f.axial[1] * c + f.lateral[1] * s, f.axial[2] * c + f.lateral[2] * s];
  return (r: number): Vec3 => [
    f.curvatureCenter[0] + dir[0] * (CONVEX_C35.curvatureRadius + r),
    f.curvatureCenter[1] + dir[1] * (CONVEX_C35.curvatureRadius + r),
    f.curvatureCenter[2] + dir[2] * (CONVEX_C35.curvatureRadius + r),
  ];
};
/** Distancia (mm) a la que cada línea entra en una costilla del atlas antes de 10 mm bajo la cara interna de la pared, sin comprimir. */
const ribEntries = (k: ProbeContact) =>
  k.summary.skinAlongMm.map((rs, n) => {
    const at = lineAt(k, n);
    for (let r = rs; r < Math.min(k.summary.wallAlongMm[n] + 10, rs + 80); r += 0.75) {
      const { d, label } = s0028SourceValue(at(r), 'thoracicBone');
      if (d < 0 && label < 25) return r;
    }
    return null;
  });
/** Líneas que cruzan una costilla. */
const ribLines = (k: ProbeContact) => ribEntries(k).filter((r) => r !== null).length;
/**
 * Decisión 561: una costilla cruzada de través (más de 3 nodos; menos es la punta de una flotante) sostiene la pared, y su cara interna
 * va con la hoja rígida de la parrilla en vez de a D* de la sonda en cada línea. Sin ella, la regla de cada nodo es la de siempre.
 */
const seatedOnRibs = (k: ProbeContact) => ribLines(k) > 3;
/**
 * Cara interna de la pared bajo cada nodo (D*), por su cuenta: el apoyo cambia ≤ 2 mm por nodo; la pared va paralela a la cara de la sonda o
 * se aleja de ella con una curva de ± 12 mm, sin estirarse, y seis pasadas de [1 2 1]/4 la alisan entre nodos (decisión 559). Con `gives`,
 * la grasa cede (decisión 360).
 */
const wallSheet = (k: ProbeContact, gives: boolean) => {
  const { skinAlongMm: rs, wallAlongMm: rW } = k.summary;
  const face = rs.map((r, n) => (rW[n] < Infinity ? s0028ContactFace(lineAt(k, n)(r)) : null)),
    along = rW.map((_, n) => Math.min(...rW.map((r, j) => r + 2 * Math.abs(j - n)))),
    s0 = rs.map((r) => Math.min(0, r));
  const cap = rs.map((r, n) => {
    if (!face[n]) return 0;
    const q = s0028WallAt(lineAt(k, n)(r));
    // Sin grasa separada en la carta (celda U), cede sobre la parte de la pared que se toma por grasa.
    const fat = q?.kind === 'known' ? Math.max(0, q.outerMm - 1.5) : CONTACT.fatShareUnknown * face[n].interfaceMm;
    return Math.min(CONTACT.fatYieldShare * -s0[n], CONTACT.fatYieldMax * fat);
  });
  let D = rs.map((r, n) => {
    if (!face[n]) return NaN;
    const target = face[n].interfaceMm + CONTACT.wallTolMm,
      held = Math.min(target, along[n] - r) - (gives ? cap[n] : 0),
      gap = Math.abs(along[n] - held),
      bent = Math.max(along[n], held) + (gap < 12 ? (12 - gap) ** 2 / 48 : 0);
    return Math.min(bent, along[n] - s0[n], target + 20);
  });
  for (let pass = 0; pass < 6; pass++)
    D = D.map((own, n) => {
      const [a, b] = [D[n - 1] ?? own, D[n + 1] ?? own].map((v) => (Number.isNaN(v) ? own : v));
      return Math.min((2 * own + a + b) / 4, along[n] - s0[n]);
    });
  return { D, along, cap };
};
/** Rampa independiente de la del runtime: fila de la proyección EDT p − τ∇τ/max(|∇τ|², 1e-6), recortada a [0, 180]. */
const rampFor = (p: Vec3) => {
  const ramps = new Uint16Array(capacity, B.wallDerived.ramps.offsetBytes + 4096, 362);
  const tau = torsoDepth(p, scene.torso),
    g = torsoDepthGradient(p, scene.torso),
    gg = Math.max(g[0] * g[0] + g[1] * g[1] + g[2] * g[2], 0.000001);
  const row = Math.min(180, Math.max(0, (p[2] - (tau * g[2]) / gg + 210) / 1.5)),
    lo = Math.floor(row),
    hi = Math.min(180, lo + 1),
    t = row - lo;
  return {
    tau,
    d0: HALF[ramps[2 * lo]] * (1 - t) + HALF[ramps[2 * hi]] * t,
    d1: HALF[ramps[2 * lo + 1]] * (1 - t) + HALF[ramps[2 * hi + 1]] * t,
  };
};
/**
 * Poses sobre el borde de la zona conocida de la carta (flanco derecho, tórax y pelvis): desde que los huecos cerrados se
 * rellenan (decisión 376) las ventanas de inicio casi no pisan celdas U con cara E, y ese caso se ejercita aquí.
 */
const BORDER_POSES = [
  { id: 'borde-flanco', phi: 3.6, z: -70, yaw: 0 },
  { id: 'borde-flanco-alto', phi: 3.6, z: -50, yaw: 0 },
  { id: 'borde-torax', phi: 2.25, z: 10, yaw: 1.57 },
  { id: 'borde-pelvis', phi: 0.15, z: -170, yaw: 0 },
  // La pared idealizada (decisión 559) llega hasta la espalda: el borde está ahora en φ = 3,90 y 5,60, aquí por debajo de las costillas.
  { id: 'borde-espalda-derecha', phi: 3.94, z: -160, yaw: 1.57 },
  { id: 'borde-espalda-izquierda', phi: 5.55, z: -160, yaw: 1.57 },
  { id: 'borde-espalda-largo', phi: 3.9, z: -160, yaw: 0 },
  { id: 'borde-espalda-alto', phi: 3.94, z: 10, yaw: 0 },
];
const contactPoses = () => [...startPointsFor(scene.torso, B), ...BORDER_POSES];
const spineWeight = (m: Vec3) =>
  smoothstep(scene.spine.r + 5, scene.spine.r + 35, Math.hypot(m[0] - scene.spine.x0, m[1] - scene.spine.y0));

it('el bloque derivado sale del payload fijado: cada nodo conocido lleva su cara y cada U con E la de un conocido a ≤12 mm', () => {
  const tiles = new Uint16Array(capacity, 4096, B.wall.payloadBytes / 2),
    e = new Uint16Array(capacity, E_OFFSET, 512 * 181 * 2);
  let withE = 0,
    without = 0,
    filled = 0,
    added = 0,
    farthest = 0;
  for (let row = 0; row < 181; row++)
    for (let col = 0; col < 512; col++) {
      const value = e[(row * 512 + col) * 2],
        code = HALF[e[(row * 512 + col) * 2 + 1]];
      if (knownCode(HALF[nodeWord(tiles, row, col, 1)])) {
        if (HALF[nodeWord(tiles, row, col, 1)] === 504) filled++;
        if (HALF[nodeWord(tiles, row, col, 1)] === 2040) added++;
        expect(value).toBe(nodeWord(tiles, row, col, 0));
        expect(code).toBe(272);
        continue;
      }
      if (Number.isNaN(code)) {
        expect(Number.isNaN(HALF[value])).toBe(true);
        without++;
        continue;
      }
      const r = row + Math.floor(code / 32) - 8,
        c = (col + (code % 32) - 16 + 512) % 512;
      expect(knownCode(HALF[nodeWord(tiles, r, c, 1)])).toBe(true);
      expect(value).toBe(nodeWord(tiles, r, c, 0));
      // La métrica offline usa las semillas de piel; el punto de piel corregido sólo difiere en el radio.
      const a = s0028SkinPoint(chartPhi(col), chartZ(row))!,
        b = s0028SkinPoint(chartPhi(c), chartZ(r))!;
      farthest = Math.max(farthest, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      withE++;
    }
  expect(withE).toBe(B.wallDerived.eMap.nodesWithE);
  // La carta ya trae los 2.147 huecos de la decisión 376, además de los 562 nodos E originales.
  expect(filled).toBe(2709);
  // La 559 añade pared estimada hasta la espalda, con su propio código.
  expect(added).toBe(30720);
  expect(withE + without).toBe(57664 - 2147 - 30720);
  expect(farthest).toBeLessThan(12.5);
  expect(farthest).toBeGreaterThan(11);
});

it('la carga rechaza un mapa E con cara sin fuente, con fuente U o con otra cara, y una rampa cruzada', () => {
  const tiles = new Uint16Array(capacity, 4096, B.wall.payloadBytes / 2),
    e = new Uint16Array(capacity, E_OFFSET, 512 * 181 * 2);
  // Un nodo U sin E, otro U con E y su fuente; posterior U/P3 en la fila 100 no tiene conocido a 12 mm.
  const uNoE = (100 * 512 + 384) * 2;
  expect(Number.isNaN(HALF[e[uNoE + 1]])).toBe(true);
  let withE = -1;
  for (let i = 0; i < 512 * 181 && withE < 0; i++) if (!Number.isNaN(HALF[e[2 * i + 1]]) && HALF[e[2 * i + 1]] !== 272) withE = 2 * i;
  const ramp = B.wallDerived.ramps.offsetBytes + 4096;
  const cases: [(words: Uint16Array, all: ArrayBuffer) => void, RegExp][] = [
    [(w) => (w[uNoE] = 0x4f80), /cara sin fuente/],
    // Un nodo U con el código del propio nodo (272) se haría pasar por conocido.
    [(w) => (w[withE + 1] = 0x5c40), /nodo U/],
    [(w) => (w[withE] ^= 1), /otra cara/],
    [(w) => (w[(50 * 512 + 128) * 2] ^= 1), /su nodo conocido/],
    [(_, all) => (new Uint16Array(all, ramp, 362)[2 * 60 + 1] = new Uint16Array(all, ramp, 362)[2 * 60]), /Rampa/],
  ];
  expect(knownCode(HALF[nodeWord(tiles, 50, 128, 1)])).toBe(true);
  try {
    for (const [mutate, message] of cases) {
      const bad = capacity.slice(0);
      mutate(new Uint16Array(bad, E_OFFSET, 512 * 181 * 2), bad);
      expect(() => setS0028Wall(bad, skin), String(message)).toThrow(message);
    }
  } finally {
    setS0028Wall(capacity, skin);
  }
});

it('E no se trata como D: una celda U con E sigue U para la clasificación, la cara y la respiración regional', () => {
  const e = new Uint16Array(capacity, E_OFFSET, 512 * 181 * 2);
  const hasE = (row: number, col: number) => !Number.isNaN(HALF[e[(row * 512 + (col % 512)) * 2]]);
  const tiles = new Uint16Array(capacity, 4096, B.wall.payloadBytes / 2);
  let checked = 0;
  for (let row = 21; row < 140 && checked < 40; row += 3)
    for (let col = 0; col < 512 && checked < 40; col += 2) {
      const corners = [
        [row, col],
        [row, col + 1],
        [row + 1, col],
        [row + 1, col + 1],
      ];
      if (!corners.every(([r, c]) => hasE(r, c))) continue;
      if (corners.every(([r, c]) => knownCode(HALF[nodeWord(tiles, r, c % 512, 1)]))) continue;
      const surface = s0028SkinPoint(chartPhi(col + 0.5), chartZ(row + 0.5))!,
        g = torsoDepthGradient(surface, scene.torso),
        n = Math.hypot(...g);
      for (const d of [4, 15]) {
        const p: Vec3 = [surface[0] - (d * g[0]) / n, surface[1] - (d * g[1]) / n, surface[2] - (d * g[2]) / n];
        const q = s0028WallAt(p);
        if (q?.kind !== 'unknown' || q.reason !== 'coverage') continue;
        const face = s0028ContactFace(p);
        if (face === null) continue;
        expect(face.source).toBe('E');
        expect(s0028InsideWall(p)).toBeNull();
        expect(s0028ContactInside(p)).toBe(face.insideMm);
        expect(String(scene.classify(p, BASELINE_CALIBER).wall)).not.toMatch(/D\/E/);
        checked++;
      }
    }
  expect(checked).toBeGreaterThanOrEqual(20);
  // En una celda D/E la cara del contacto es la de la carta, bit a bit.
  for (const p of [[-115, 44, -108] as Vec3]) {
    expect(s0028ContactFace(p)?.source).toBe('D/E');
    expect(Object.is(s0028ContactInside(p), s0028InsideWall(p))).toBe(true);
  }
});

it('la sonda acopla por la piel sobre celdas U: cada nodo con piel tiene cara D/E, E o sólo piel', () => {
  let uEntry = 0,
    eNodes = 0;
  for (const sp of contactPoses()) {
    const k = probeContact(poseOf(sp), CONVEX_C35, scene.torso);
    const sources = k.summary.wallSourceByNode;
    expect(sources, sp.id).toHaveLength(k.nodes.length);
    k.summary.skinAlongMm.forEach((rs, n) => {
      const source = sources![n];
      if (Number.isNaN(rs)) return void expect(source).toBe('none');
      expect(['D/E', 'E', 'skin']).toContain(source);
      const entry = s0028WallAt(lineAt(k, n)(rs));
      if (entry?.kind === 'known') return void expect(source, `${sp.id} ${n}`).not.toBe('E');
      uEntry++;
      expect(source, `${sp.id} ${n}`).not.toBe('D/E');
      if (source === 'E') eNodes++;
    });
  }
  expect(uEntry).toBeGreaterThan(30);
  expect(eNodes).toBeGreaterThan(30);
});

it('acopla todo elemento que toca la piel (decisión 374): la pared vista de canto no apaga líneas del interior del sector', () => {
  const sp = startPointsFor(scene.torso, B).find((p) => p.id === 'portalSubcostal')!;
  const k = probeContact(poseOf(sp), CONVEX_C35, scene.torso);
  // En esta pose seis nodos del interior ven la pared lateral de canto bajo una cara hundida 6–13 mm; quedaban a 0 y la imagen
  // llevaba una banda negra recta desde la piel entre dos zonas con imagen.
  let sunk = 0;
  k.nodes.forEach((n, i) => {
    if (n[0] > -5) return;
    sunk++;
    expect(k.contact[i], `nodo ${i}`).toBeGreaterThan(0.95);
  });
  expect(sunk).toBeGreaterThan(50);
  // Separada de la piel no acopla ninguno: el acoplamiento sigue siendo el contacto conseguido, no un valor fijo.
  const lifted = probeContact({ ...poseOf(sp), lift: 30 }, CONVEX_C35, scene.torso);
  expect(Math.max(...lifted.contact)).toBe(0);
});

it('un nodo U con vecino conocido a ≤12 mm comprime contra su cara E: D* = E + tolerancia, menos lo que cede su grasa', () => {
  let checked = 0;
  for (const sp of contactPoses()) {
    const k = probeContact(poseOf(sp), CONVEX_C35, scene.torso),
      { D, along } = wallSheet(k, true);
    if (seatedOnRibs(k)) continue;
    k.summary.wallSourceByNode!.forEach((source, n) => {
      if (source !== 'E') return;
      const rs = k.summary.skinAlongMm[n],
        rW = k.summary.wallAlongMm[n];
      const face = s0028ContactFace(lineAt(k, n)(rs))!;
      expect(face.source).toBe('E');
      expect(k.nodes[n][0]).toBe(Math.min(0, rs));
      expect(k.nodes[n][2]).toBeCloseTo(D[n], 9);
      expect(k.nodes[n][1]).toBeCloseTo(Math.min(0, along[n] - D[n]), 9);
      // El cruce informado es la cara E del contacto: profundidad bajo ella cero.
      expect(Math.abs(s0028ContactInside(lineAt(k, n)(rW))!)).toBeLessThan(0.001);
      checked++;
    });
  }
  expect(checked).toBeGreaterThan(30);
});

it('la grasa de la pared cede bajo la cara (decisión 360): más en el centro que en los bordes, nunca más de un tercio, y sólo empuja', () => {
  let yielding = 0;
  for (const sp of startPointsFor(scene.torso, B)) {
    const k = probeContact(poseOf(sp), CONVEX_C35, scene.torso);
    const seated = seatedOnRibs(k);
    const { D: firm, cap } = wallSheet(k, false),
      thinned = wallSheet(k, true).D;
    const yielded: number[] = [];
    k.summary.wallSourceByNode!.forEach((source, n) => {
      const [s0, sD, D] = k.nodes[n];
      // Sólo empuja: la cara interna nunca baja más que la piel ni sube hacia la sonda.
      expect(sD, `${sp.id} ${n}`).toBeLessThanOrEqual(0);
      expect(sD, `${sp.id} ${n}`).toBeGreaterThanOrEqual(s0 - 1e-9);
      if (source !== 'D/E' || seated) return;
      expect(D, `${sp.id} ${n}`).toBeCloseTo(thinned[n], 9);
      // La pared queda más fina que sin ceder, a lo sumo en lo que cede su grasa o la de los seis nodos vecinos, que la lámina reparte; donde
      // ninguno hunde la piel nada la aprieta.
      const most = Math.max(...cap.slice(Math.max(0, n - 6), n + 7));
      expect(firm[n] - D, `${sp.id} ${n}`).toBeGreaterThanOrEqual(-1e-9);
      expect(firm[n] - D, `${sp.id} ${n}`).toBeLessThanOrEqual(most + 1e-9);
      yielded[n] = firm[n] - D;
    });
    const most = Math.max(0, ...yielded.filter((y) => y !== undefined));
    if (most > 3) yielding++;
  }
  // En la mayoría de las ventanas el centro de la huella cede más de 3 mm.
  expect(yielding).toBeGreaterThanOrEqual(6);
});

/**
 * Lo que conserva de su espesor el tejido en el peor nodo. El 55 % de la decisión 561 vale hasta la costilla; hasta la cara interna, entre
 * costillas, queda menos. Medido en las poses de inicio, 0,549 con la sonda apoyada (tronco portal) y 0,523 apretando 4 mm (intercostal).
 */
const LEAST_KEPT = [
  { press: 0, least: 0.53 },
  { press: 4, least: 0.51 },
];
it.each(LEAST_KEPT)('junto a una costilla (561), apretando $press mm, solo cambia la cara interna y el tejido conserva $least', (row) => {
  const seated: string[] = [];
  for (const sp of startPointsFor(scene.torso, B)) {
    const k = probeContact(poseOf({ ...sp, lift: -row.press }), CONVEX_C35, scene.torso);
    if (!seatedOnRibs(k)) continue;
    seated.push(sp.id);
    k.nodes.forEach(([s0, sD, D], n) => {
      const tag = `${sp.id} ${n}`,
        rs = k.summary.skinAlongMm[n];
      if (Number.isNaN(rs)) return;
      expect(s0, tag).toBe(Math.min(0, rs));
      expect(sD, tag).toBeLessThanOrEqual(0);
      expect(sD, tag).toBeGreaterThanOrEqual(s0 - 1e-9);
      // El tejido entre la piel y el nivel D ocupaba D + sD − s0 antes de comprimir.
      expect(D / (D + sD - s0), tag).toBeGreaterThan(row.least);
    });
  }
  expect(seated.sort()).toEqual(['flank', 'intercostal', 'portal', 'portalTrunk', 'splenorenal']);
});

it('sin nodo conocido a ≤12 mm: sólo piel, sin resistencia de pared, y la cara acopla', () => {
  // Espalda (posterior U/P3): ningún nodo conocido a 12 mm de la huella.
  const k = probeContact(poseOf({ phi: 4.7, z: -110, yaw: 0 }), CONVEX_C35, scene.torso);
  const sources = k.summary.wallSourceByNode!;
  const skinNodes = sources.filter((s) => s === 'skin').length;
  expect(skinNodes).toBeGreaterThan(40);
  expect(sources.every((s) => s === 'skin' || s === 'none')).toBe(true);
  sources.forEach((s, n) => {
    if (s !== 'skin') return;
    const skin = Math.min(0, k.summary.skinAlongMm[n]);
    expect(k.nodes[n]).toEqual([skin, skin, 1.5]);
  });
  // El operador aprieta igual que en cualquier otra zona, hasta su tope, para que apoye la cara (decisión 554).
  expect(k.summary.indentMm).toBeGreaterThan(0);
  expect(k.summary.penetrationMm).toBeLessThanOrEqual(k.summary.capacityMm + 0.05);
  const coupled = k.contact.filter((c) => c >= 0.5).length;
  expect(coupled).toBeGreaterThan(40);
});

it('al deslizar la sonda hacia el costado el apoyo no salta donde se acaba la pared medida (decisión 554)', () => {
  const sp = startPointsFor(scene.torso, scene.identity).find((s) => s.id === 'intercostal')!;
  const step = (i: number) => {
    const k = probeContact(poseOf({ ...sp, phi: sp.phi + 0.51 + 0.002 * i, lift: 0 }), CONVEX_C35, scene.torso);
    return {
      support: k.contact.reduce((a, b) => a + b, 0) / k.contact.length,
      walled: k.summary.wallSourceByNode!.some((s) => s !== 'skin' && s !== 'none'),
    };
  };
  const steps = Array.from({ length: 21 }, (_, i) => step(i));
  // El tramo cruza el borde: empieza con pared bajo la cara y acaba solo con piel. Con la 559 el borde está 0,35 rad más atrás.
  expect([steps[0].walled, steps.at(-1)!.walled]).toEqual([true, false]);
  for (const [i, s] of steps.entries()) expect(s.support, `paso ${i}`).toBeGreaterThan(0.9);
});

it('la compresión del flanco no quiebra la fascia al cruzar la zona sin pared medida', () => {
  // Plano del defecto visible al abanicar la renal hacia la 11.ª costilla.
  const pose = poseOf({ phi: 3.27173, z: -129.9244, yaw: -0.39732, rock: 0.19686, tilt: -0.21904646 });
  const k = probeContact(pose, CONVEX_C35, scene.torso);
  const sources = k.summary.wallSourceByNode!;
  // Hasta la decisión 559 esos 18 nodos no encontraban la cara interna y acoplaban sólo por la piel; ahora la encuentran, estimada.
  expect(sources.slice(34, 52)).toEqual(Array(18).fill('D/E'));
  const crossed = k.summary.wallAlongMm.slice(34, 52).map((r, i) => s0028WallAt(lineAt(k, 34 + i)(r)));
  expect(crossed.filter((q) => q?.kind === 'known' && q.estimated).length).toBeGreaterThan(12);
  // A la altura de la fascia, antes había 5,2 mm de salto entre líneas separadas por 1,1 mm en la huella.
  const depth = 28;
  const shifts = Array.from({ length: 33 }, (_, i) => warpAt(lineAt(k, 25 + i)(depth), k).shift);
  const jumps = shifts.slice(1).map((shift, i) => Math.abs(shift - shifts[i]));
  expect(Math.max(...jumps)).toBeLessThan(2.1);
});

it('sólo piel bajo presión: la piel y el tejido de debajo se trasladan juntos, sin salto en la cara ni cota desbocada', () => {
  // Revisión de la PR #330: con D = 0 la piel bajaba −8 mm y el tejido a 0,01 mm por debajo no se movía (cota 32).
  const start = (id: string): ProbePose => poseOf(startPointsFor(scene.torso, B).find((sp) => sp.id === id)!);
  const poses: ProbePose[] = [
    poseOf({ phi: 4.7, z: -110, yaw: 0, lift: -3 }),
    poseOf({ phi: 4.7, z: -110, yaw: 0, lift: -8 }),
    { ...start('renal'), lift: 0 },
    { ...start('portal'), lift: -6 },
  ];
  for (const pose of poses) {
    const k = probeContact(pose, CONVEX_C35, scene.torso);
    let pressed = 0;
    for (let i = 0; i < 64; i++) {
      const sigma = -k.halfAngle + (2 * k.halfAngle * i) / 63;
      const ca = Math.cos(sigma),
        sa = Math.sin(sigma);
      const dir: Vec3 = [k.axial[0] * ca + k.lateral[0] * sa, k.axial[1] * ca + k.lateral[1] * sa, k.axial[2] * ca + k.lateral[2] * sa];
      const at = (d: number): Vec3 => [
        k.center[0] + dir[0] * (k.radiusMm + d),
        k.center[1] + dir[1] * (k.radiusMm + d),
        k.center[2] + dir[2] * (k.radiusMm + d),
      ];
      const above = warpAt(at(-0.01), k).shift,
        below = warpAt(at(0.01), k).shift;
      expect(Math.abs(above - below), `pose ${JSON.stringify(pose)} línea ${i}`).toBeLessThan(0.05);
      if (above < -0.5) pressed++;
      for (let d = 0; d <= 40; d += 0.5) {
        const w = warpAt(at(d), k);
        expect(warpBound(w), `pose ${JSON.stringify(pose)} línea ${i} d ${d}`).toBeLessThanOrEqual(4.5);
        expect(w.shift).toBeLessThanOrEqual(1e-9);
      }
    }
    if (pose.lift < 0) expect(pressed, JSON.stringify(pose)).toBeGreaterThan(8);
  }
});

it('la respiración compone la rampa U de su fila con el apoyo interno y conserva la rampa D/E', () => {
  const wall = scene.person.cpu.regional!;
  const support = scene.person.cpu.respiratorySupport!;
  let ramps = 0,
    added = 0,
    withRenalSupport = 0;
  for (const [phi, z] of [
    [0, -200],
    [3.926991, -200],
    [4.7, -110],
    [4.2, -60],
  ])
    for (const d of [10, 25, 35, 45, 60, 90]) {
      const s = torsoSkinPoint(phi, z, scene.torso),
        g = torsoDepthGradient(s, scene.torso),
        n = Math.hypot(...g);
      const p: Vec3 = [s[0] - (d * g[0]) / n, s[1] - (d * g[1]) / n, s[2] - (d * g[2]) / n];
      // La pared añadida en 559 (φ = 0) se dibuja, pero el órgano sigue respirando como cuando su celda era U.
      const cell = s0028WallAt(p);
      if (cell?.kind === 'known') {
        expect(cell.provenance[3]).toBe('E');
        added++;
      }
      const r = rampFor(p);
      expect(r.d1 - r.d0).toBeGreaterThan(1);
      const wallWeight = smoothstep(r.d0, r.d1, -r.tau);
      const [dx, dy, dz] = scene.respiratorySpineOffset(p);
      const rr = Math.hypot(dx, dy, dz);
      const spine = smoothstep(scene.spine.r + 5, scene.spine.r + 35, rr);
      const renal = support.weight(p);
      const change = support.follow - spine;
      const internalWeight = spine + renal * change;
      expect(wall.s0028RespiratoryWall(p)).toBe(wallWeight);
      expect(scene.respiratoryWeight(p)).toBe(wallWeight * internalWeight);
      if (renal > 0) withRenalSupport++;
      // Gradiente de la rampa con ∇(−τ), de la columna y de la transición renal (decisión 467).
      const u = (-r.tau - r.d0) / (r.d1 - r.d0),
        slope = u > 0 && u < 1 ? (6 * u * (1 - u)) / (r.d1 - r.d0) : 0;
      const gt = torsoDepthGradient(p, scene.torso),
        sl = (a: number, b: number, x: number) => {
          const v = (x - a) / (b - a);
          return v > 0 && v < 1 ? (6 * v * (1 - v)) / (b - a) : 0;
        };
      const ka = -internalWeight * slope,
        kb = (wallWeight * (1 - renal) * sl(scene.spine.r + 5, scene.spine.r + 35, rr)) / rr;
      const [rx, ry, rz] = support.gradient(p);
      const kr = wallWeight * change;
      const w = respiratoryWeightGradient(scene, p);
      expect(w[0]).toBeCloseTo(ka * gt[0] + kb * dx + kr * rx, 12);
      expect(w[1]).toBeCloseTo(ka * gt[1] + kb * dy + kr * ry, 12);
      expect(w[2]).toBeCloseTo(ka * gt[2] + kb * dz + kr * rz, 12);
      ramps++;
    }
  expect(ramps).toBeGreaterThan(15);
  expect(added).toBeGreaterThan(3);
  expect(withRenalSupport).toBeGreaterThan(0);
  // Una celda D/E conserva smoothstep(0, 25, profundidad bajo su cara interna), bit a bit.
  for (const p of [[-115, 44, -108] as Vec3, [-115, 44, -140] as Vec3]) {
    const inside = s0028InsideWall(p)!;
    expect(support.weight(p)).toBe(0);
    expect(scene.respiratoryWeight(p)).toBe(smoothstep(0, 25, inside) * spineWeight(p));
  }
});

it('los órganos respiran: ≥95 % de vértices móviles en hígado, bazo, riñones y VCI; ninguno quieto a >40 mm por U', () => {
  const fields = indexedSurfaces(s0028Raw('surfaces'));
  const target = ['liver', 'spleen', 'kidneyRight', 'kidneyLeft', 'inferior_vena_cava'];
  const organs = [
    'liver',
    'spleen',
    'pancreas',
    'kidneyRight',
    'kidneyLeft',
    'gallbladder',
    'inferior_vena_cava',
    'portal_vein_and_splenic_vein',
  ];
  let banded = 0;
  for (const f of fields) {
    if (!organs.includes(f.name)) continue;
    let sampled = 0,
      moving = 0;
    for (let i = 0; i < f.positions.length; i += 3) {
      const p: Vec3 = [f.positions[i], f.positions[i + 1], f.positions[i + 2]];
      const w = scene.respiratoryWeight(p);
      sampled++;
      if (w > 0) {
        moving++;
        continue;
      }
      if (torsoDepth(p, scene.torso) >= -40 || spineWeight(p) === 0) continue;
      // La única excepción es la regla D/E de siempre: el vértice queda dentro de la banda anotada (bajo cero de su cara
      // interna, a ≤4 mm). Nunca una celda U ni una profundidad sin cara.
      const inside = s0028InsideWall(p);
      expect(inside, `${f.name} quieto a >40 mm en U: ${JSON.stringify(p)}`).not.toBeNull();
      expect(inside!).toBeLessThanOrEqual(0);
      expect(inside!).toBeGreaterThan(-4);
      banded++;
    }
    if (target.includes(f.name)) expect(moving / sampled, f.name).toBeGreaterThanOrEqual(0.95);
  }
  // Medido en r2b-U: 7 vértices de hígado y 1 de bazo, dentro de la banda D/E 0,4–3,7 mm (cara interna a 48–52 mm).
  expect(banded).toBeLessThanOrEqual(8);
});

it('sube la rampa por fila a su hueco con halo finito, como vista de la reserva', () => {
  const ups = s0028WallUploads();
  const r = ups.at(-1)!;
  expect(r.offset).toEqual([0, 0, 653]);
  expect(r.size).toEqual([181, 1, 1]);
  expect(r.data.buffer).toBe(capacity);
  expect(r.data.byteOffset).toBe(B.wallDerived.ramps.offsetBytes + 4096);
  expect(r.data.length).toBe(362);
  // Halo [0,0,652] + [182,2,3]: relleno finito del atlas, sin campos ni teselas (NaN·0 del filtro lineal).
  const atlas = new Uint16Array(s0028Raw('abdominal-direct'));
  const [X, Y] = B.abdominal.textureDimensions;
  for (let z = 652; z <= 654; z++)
    for (let y = 0; y < 2; y++) for (let x = 0; x < 182; x++) expect(Number.isFinite(HALF[atlas[((z * Y + y) * X + x) * 2]])).toBe(true);
  // El mapa E del contacto vive sólo en la CPU: ninguna subida de 512×181 nodos.
  expect(ups.some((u) => u.size[0] * u.size[1] * u.size[2] === 512 * 181)).toBe(false);
  for (const u of ups.slice(0, -1)) {
    const [ox, oy, oz] = u.offset,
      [sx, sy, sz] = u.size;
    const overlap = ox < 182 && 0 < ox + sx && oy < 2 && 0 < oy + sy && oz < 655 && 652 < oz + sz;
    expect(overlap, JSON.stringify(u.offset)).toBe(false);
  }
});

it('el cuerpo lumbar que proyecta sombra bajo el riñón permanece en su sitio al inspirar', () => {
  const region = scene.person.cpu.regional!;
  for (const p of [
    [0, -28, -128],
    [0, -24, -143],
    [0, -18, -161],
    [0, -13, -192],
  ] as Vec3[]) {
    const bone = region.s0028SourceValue(p, 'lumbarSacralBone');
    expect(bone.d).toBeLessThan(0);
    expect(bone.label).toBeLessThanOrEqual(5);
    expect(scene.respiratoryWeight(p), JSON.stringify(p)).toBe(0);
  }
});

it('la normal respiratoria sigue la pendiente del apoyo lumbar en su flanco y en su extremo caudal', () => {
  for (const p of [
    [-12, 1, -166],
    [24, 0, -202],
  ] as Vec3[]) {
    const weight = scene.respiratoryWeight(p);
    expect(weight).toBeGreaterThan(0);
    expect(weight).toBeLessThan(1);
    const gradient = respiratoryWeightGradient(scene, p);
    for (const axis of [0, 1, 2]) {
      const left: Vec3 = [...p],
        right: Vec3 = [...p];
      left[axis] -= 0.01;
      right[axis] += 0.01;
      expect(gradient[axis]).toBeCloseTo((scene.respiratoryWeight(right) - scene.respiratoryWeight(left)) / 0.02, 6);
    }
  }
});

it('el peso respiratorio es de la persona: ningún caso lo cambia y el 3D lo guarda por malla', () => {
  const points = [-90, -45, 0, 45, 90].flatMap((x) => [-60, 0, 60].flatMap((y) => [-60, 0, 60].map((z): Vec3 => [x, y, z])));
  const weights = (s: AnatomyScene) => points.map((p) => s.respiratoryWeight(p));
  const healthy = weights(scene);
  expect(new Set(healthy).size).toBeGreaterThan(5);
  for (const id of CASE_IDS) expect(weights(new AnatomyScene(findCase(id))), id).toEqual(healthy);
});

it('porta: la fascia externa pasa por delante de la costilla y la cara interna llega casi igual de honda a sus dos lados', () => {
  const portal = poseOf(startPointsFor(scene.torso, B).find((p) => p.id === 'portal')!);
  for (const [tilt, rock, lift] of [
    [0, 0, 0],
    [0.1, 0, 0],
    [-0.1, 0, 0],
    [0, -0.1, 0],
    [0, 0.1, 0],
    [0, 0, -3],
  ]) {
    const k = probeContact({ ...portal, tilt: portal.tilt + tilt, rock: portal.rock + rock, lift }, CONVEX_C35, scene.torso),
      ribs = ribEntries(k),
      // La costilla que no toca el borde del sector: su primera y su última línea.
      first = ribs.findIndex((r, n) => n > 20 && r !== null),
      last = ribs.findIndex((r, n) => n > first && r === null) - 1;
    expect(last - first).toBeGreaterThan(6);
    for (let n = first; n <= last; n++) {
      const wall = s0028WallAt(lineAt(k, n)(ribs[n]!));
      expect(wall?.kind === 'known' ? wall.depthMm - wall.outerMm : NaN, `línea ${n}`).toBeGreaterThan(0);
    }
    // Altura en pantalla de la cara interna dos líneas fuera de cada borde: 0,3–1,0 mm de diferencia, y 1,6 con el balanceo de +0,1; antes
    // de repartir la grasa del reborde costal (559) y comprimir el músculo bajo la hoja (561), 4,6–5,5.
    const height = (n: number) => {
      const cos = Math.sqrt(1 - nodeSin(n, CONVEX_C35.halfSector) ** 2);
      return (CONVEX_C35.curvatureRadius + k.summary.wallAlongMm[n] - k.nodes[n][1]) * cos;
    };
    expect(Math.abs(height(last + 2) - height(first - 2)), `abanico ${tilt} balanceo ${rock}`).toBeLessThan(1.7);
    // Tampoco salta de una línea a la siguiente, ni donde el borde del sector ya no llega a la cara interna: 1,6 mm como mucho.
    for (let n = 1; n < 64; n++) expect(Math.abs(k.nodes[n][1] - k.nodes[n - 1][1]), `nodo ${n}`).toBeLessThan(2);
  }
});

it('la fascia externa pasa por delante de cada costilla: a ras del hueso, su línea sustituía al arco brillante (decisión 559)', () => {
  const starts = startPointsFor(scene.torso, B);
  let least = Infinity,
    lines = 0;
  for (const [id, z] of [
    ['splenorenal', 0],
    ['splenorenal', 10],
    ['splenorenal', 20],
    ['splenorenal', 25],
    ['portal', 0],
    ['portal', 20],
    ['intercostal', 0],
  ] as const) {
    const pose = poseOf(starts.find((p) => p.id === id)!),
      k = probeContact({ ...pose, z: pose.z + z }, CONVEX_C35, scene.torso);
    for (const [n, r] of ribEntries(k).entries()) {
      const wall = r === null ? undefined : s0028WallAt(lineAt(k, n)(r));
      if (wall?.kind !== 'known') continue;
      lines++;
      least = Math.min(least, wall.depthMm - wall.outerMm);
    }
  }
  expect(lines).toBeGreaterThan(60);
  // En la esplenorrenal quedaba a 0,0 mm.
  expect(least).toBeGreaterThan(1.5);
});

it('porta: la pared baja con las costillas del reborde costal y ninguna queda suelta por dentro de la cara interna', () => {
  const portal = poseOf(startPointsFor(scene.torso, B).find((p) => p.id === 'portal')!);
  for (const [z, rock] of [
    [10, 0],
    [20, 0],
    [0, 0.17],
  ]) {
    const k = probeContact({ ...portal, z: portal.z + z, rock: portal.rock + rock }, CONVEX_C35, scene.torso),
      loose = ribEntries(k).map((r, n) => (r === null ? null : r - k.summary.wallAlongMm[n]));
    // Al borde del sector asoma la costilla más honda, la de 30 mm bajo la piel; la cara interna rebajada sin mirarla (559) la dejaba 6–8 mm
    // por dentro, entre grasa y pulmón.
    expect(loose.slice(48).filter((v) => v !== null).length, `z ${z} balanceo ${rock}`).toBeGreaterThan(2);
    for (const [n, v] of loose.entries()) if (v !== null) expect(v, `z ${z} balanceo ${rock} línea ${n}`).toBeLessThan(1.5);
  }
});
