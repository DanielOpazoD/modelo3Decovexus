import { createHash } from 'node:crypto';
import { beforeAll, expect, it, vi } from 'vitest';
import { compressionReachMm, compressionSample, uncompress } from '../anatomy/compression';
import { Interface } from '../anatomy/interfaces';
import { AnatomyQuery } from '../anatomy/query';
import { RESPIRATORY_DIRECTION as DIR } from '../anatomy/respiratoryDirection';
import { respiratoryWeightGradient } from '../anatomy/respiratoryNormals';
import { structureIdentity } from '../anatomy/structureIdentity';
import { Tissue } from '../anatomy/tissues';
import { startPointsFor } from '../app/startPoints';
import { NORMAL_ADULT } from '../cases';
import { add, dot, length, scale, sub, type Vec3 } from '../core/vec3';
import { PhysiologyEngine, type PhysiologySample } from '../physiology/engine';
import { probeContact } from '../probe/contact';
import { CONVEX_C35 } from '../probe/probe';
import { cutMapDirections, cutMapPoint } from '../ui/cutMapGeometry';
import type { CutMapInit, CutMapRequest, CutMapResponse } from '../ui/cutMapWorker';
import flankAnchors from './fixtures/s0028-hepatic-flank.json' with { type: 'json' };
import { ABDOMINAL_POSES } from './support/abdominalPoses';
import { abdominalAtlas } from './support/legacyPerson/abdominalAtlas';
import { S0028_BUNDLE as B } from './support/legacyPerson/anatomyBundle';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { abdominalBody } from './support/legacyPerson/referenceBody';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import type { AnatomyScene } from './support/legacyPerson/scene';
import { thoracicAtlas } from './support/legacyPerson/thoracicAtlas';

let scene: AnatomyScene, capacity: ArrayBuffer, skin: ArrayBuffer, sample: PhysiologySample;
beforeAll(() => {
  ({ scene, capacity, skin } = loadS0028Fixture());
  sample = new PhysiologyEngine(NORMAL_ADULT, scene.vesselAreas()).sample;
}, 60_000);
// Planos de referencia fijos de P2 y P3 (las poses que s0028 heredaba), no las ventanas de inicio del producto: las huellas y
// los recuentos de esta prueba se midieron sobre ellos, y una ventana puede moverse sin que cambie la mecánica del contacto.
// La esplenorrenal (decisión 408), la aorta sagital (411) y el corazón (545) no son de ellos: no tienen plano heredado.
const poses = () =>
  startPointsFor(scene.torso, B)
    .filter((p) => p.id !== 'splenorenal' && p.id !== 'aortaSagittal' && p.id !== 'heart4c')
    .map((p) => ({ ...p, ...ABDOMINAL_POSES[p.id as keyof typeof ABDOMINAL_POSES] }));

it('contacto: P3 conserva la carta P2 y su U; los 30 contactos s0028 quedan fijados, con la grasa que cede (decisión 360)', () => {
  const values = [];
  for (const pose of poses())
    for (const lift of [-3, 0, 10]) {
      const { rigid, ...contact } = probeContact({ ...pose, lift }, CONVEX_C35, scene.torso);
      // r3 sólo añade las zonas rígidas por nodo; el alcance crece en el tramo renal más largo (σ' = 0 dentro).
      expect(rigid).toHaveLength(64);
      expect(contact.reachMm).toBe(compressionReachMm(contact.nodes) + Math.max(0, ...rigid!.map((r) => r[2])));
      values.push({ id: pose.id, lift, contact: { ...contact, reachMm: compressionReachMm(contact.nodes) } });
    }
  // Hasta la decisión 360 era el SHA de main 3c50b18 (5620…2d1c): la pared se trasladaba entera. Desde ella la grasa cede bajo la
  // cara (D y s_D cambian en los nodos que hunden la piel); `s0028UContact.test.ts` comprueba esa regla nodo a nodo. Hasta la
  // decisión 373 era 5880…8703: la carta de pared se alisa al cargar (sus caras cambian 0,56 mm de media);
  // `s0028WallChart.test.ts` acota ese cambio. Hasta la 374 era 6f5c…9c7e: cambia sólo `contact` (acopla todo elemento que toca
  // la piel); `s0028UContact.test.ts` comprueba la regla. Hasta la 376 era a8bc…7533: los huecos cerrados de la carta se rellenan y
  // los nodos que apoyan sobre ellos tienen ahora pared; `s0028WallChart.test.ts` comprueba que lo medido no se mueve.
  // Hasta la 377 era 3d12…74da: el alisado de la carta pasa a 5 celdas respetando escalones de más de 7 mm y sus caras cambian
  // 0,87 mm de media. La decisión 474 cambia los contactos que pasan por el flanco hepático reconstruido.
  // La decisión 489 adelgaza el panículo, registra la cara interna en la nueva carta y comprueba la continuidad en s0028UContact.
  // La 517 reajusta D y s_D en cuatro huellas del flanco y tronco portal (|ΔD| < 0,35 mm). Marcos, acoplamiento y procedencia U idénticos.
  // Hasta la 559 era 72f1…09da: la pared idealizada y la parrilla rígida (561) cambian D y s_D en todos (1,1 mm de media en s_D), con los
  // mismos ejes y el acoplamiento a ≤ 0,06. La sonda se hunde lo mismo (≤ 0,12 mm) salvo en la epigástrica heredada, que no es una ventana
  // (+1,85 mm). El talud del reborde costal con sus costillas dentro (559) y el músculo comprimido bajo la hoja (561) cambian s_D en los
  // contactos que apoyan entre costillas: 3,5 mm como mucho en la porta, 8,9 en la intercostal heredada y 0,3 de media en todos. En las
  // ventanas de la cava, ≤ 0,1; la epigástrica heredada se hunde 0,7 mm menos. La fascia, 2,5 mm por delante de cada costilla medida
  // (559), los cambia 0,05 mm de media y 2,6 como mucho, en la porta; la sonda se hunde lo mismo. El interior de las costillas, con su
  // profundidad verdadera (561), 0,02 mm de media y 2 en un nodo que roza el borde de una.
  expect(createHash('sha256').update(JSON.stringify(values)).digest('hex')).toBe(
    '765c26a8a29be601f0909c76b21378a03bb14022ef95f9910a90875061aaf907',
  );
});

it('respirando, los pliegues del campo cruzan el haz en la esplenorrenal y el corazón, y no crecen', () => {
  // Defecto conocido (`s0028-wall-direct`): junto a la pared el campo respiratorio se pliega y el material salta a lo largo del haz.
  const query = new AnatomyQuery(scene),
    resp = { ...sample.resp, diaphragmCaudalMm: 10 },
    folds: Record<string, number> = {};
  for (const id of ['splenorenal', 'heart4c'] as const) {
    const pose = startPointsFor(scene.torso, B).find((p) => p.id === id)!,
      { frame } = probeContact({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso);
    folds[id] = 0;
    for (let line = 0; line < 129; line++) {
      const a = CONVEX_C35.halfSector * (line / 64 - 1),
        ray = add(scale(frame.axial, Math.cos(a)), scale(frame.lateral, Math.sin(a))),
        at = (r: number) => query.deformation.toMaterial(add(frame.curvatureCenter, scale(ray, CONVEX_C35.curvatureRadius + r)), resp);
      for (let r = 1; r <= 160; r++) {
        let lo = r - 1,
          hi = r;
        // 1 mm de haz no estira el material más de 2: por encima se busca si hay un salto de verdad
        if (length(sub(at(hi), at(lo))) < 2) continue;
        while (hi - lo > 1e-4) {
          const mid = (lo + hi) / 2;
          if (length(sub(at(mid), at(lo))) > length(sub(at(hi), at(mid)))) hi = mid;
          else lo = mid;
        }
        if (length(sub(at(hi), at(lo))) > 1) folds[id]++;
      }
    }
  }
  // Medido con 10 mm de descenso, el de la respiración tranquila: 212 y 92 saltos de más de 1 mm en 129 líneas de 16 cm.
  expect(folds.splenorenal, JSON.stringify(folds)).toBeLessThan(240);
  expect(folds.heart4c, JSON.stringify(folds)).toBeLessThan(120);
});

it('reposo y compresión: dueños evaluados en el material, invariantes de límites y U nunca conocido', () => {
  const query = new AnatomyQuery(scene);
  for (const id of ['renal', 'hepatorenal', 'intercostal', 'subcostal']) {
    const pose = poses().find((p) => p.id === id)!;
    for (const compression of [null, probeContact({ ...pose, lift: 0 }, CONVEX_C35, scene.torso)]) {
      query.setProbeCompression(compression);
      const k = compression ?? probeContact({ ...pose, lift: 0 }, CONVEX_C35, scene.torso),
        f = k.frame;
      let kidney = 0,
        labelled = 0,
        bone = 0;
      for (let j = 0; j < 160; j += 3)
        for (let i = 0; i < 267; i += 3) {
          const p = f.skinPoint.map((x, c) => x + (-100 + 0.75 * i) * f.lateral[c] + 0.75 * j * f.axial[c]) as Vec3;
          const w = query.classifyWorld(p, sample),
            c = scene.classify(query.deformation.toMaterial(p, sample.resp), query.caliberFor(sample));
          // El mundo sólo cambia dónde se consulta: mismo material, mismos dueños.
          expect(w.solids, `${id} ${i},${j}`).toEqual(c.solids);
          if (!c.solids) continue;
          const { state, owners } = c.solids;
          expect(Number.isFinite(c.boundaryDistance) && c.boundaryDistance >= 0, `${id} ${i},${j}`).toBe(true);
          expect(state).toBe(owners.length > 1 ? 'conflict' : owners.length ? 'known' : 'U');
          for (const o of owners) expect(o.id === 'compatible_fat' ? o.d === 0 : o.d < 0, `${id} ${o.id}`).toBe(true);
          const tube = c.vesselHit || c.interface === Interface.DuctLumen;
          if (state === 'conflict') expect(c.tissue).toBe(Tissue.UnsegmentedSoftTissue);
          // Sin dueño, U, seno o pelvis en el hueco del hilio (341), diafragma o grasa estimada.
          // Tampoco la raíz de los grandes vasos y la pared que asoman del saco del corazón (decisión 545).
          else if (
            state === 'U' &&
            !tube &&
            c.tissue !== Tissue.Diaphragm &&
            c.approximation !== 'grasa-estimada' &&
            !(s0028SourceValue(query.deformation.toMaterial(p, sample.resp), 'heart').d < 16 && c.tissue === Tissue.Myocardium)
          )
            expect([Tissue.UnsegmentedSoftTissue, Tissue.RenalSinus, Tissue.RenalPelvis]).toContain(c.tissue);
          else if (owners[0]?.id.startsWith('kidney_r')) {
            kidney++;
            // El material del riñón es el de su rótulo (corteza, médula o U) con y sin presión, salvo en la luz y la pared de
            // sus propios vasos renales (decisión 350); la compresión heredada sí lo desplaza (r3).
            if (c.vesselHit) {
              if (c.vessel) expect(c.vessel).toMatch(/^(interlobar|renal)(Vein|Artery)/);
              else expect([Tissue.VesselWallThin, Tissue.ArteryWall]).toContain(c.tissue);
            } else expect([Tissue.RenalCortex, Tissue.RenalMedulla, Tissue.UnsegmentedSoftTissue]).toContain(c.tissue);
            if (c.tissue !== Tissue.UnsegmentedSoftTissue) labelled++;
          } else if (owners[0]?.id === 'bone') {
            bone++;
            expect([Tissue.Bone, Tissue.Vertebra]).toContain(c.tissue);
          }
        }
      if (id === 'renal') expect(kidney, `${id} ${compression ? 'compresión' : 'reposo'}`).toBeGreaterThan(50);
      if (id === 'renal') expect(labelled, `${id} con rótulo`).toBeGreaterThan(40);
      if (id === 'intercostal') expect(bone).toBeGreaterThan(20);
    }
  }
});

it('respiración: sólo los estímulos E de 10/20 mm del diseño, mismo material en CPU y Worker bit a bit', async () => {
  const posted: unknown[] = [];
  vi.stubGlobal('self', { postMessage: (m: unknown) => posted.push(m) });
  await import('../ui/cutMapWorker');
  const handler = (globalThis as unknown as { self: { onmessage: (e: { data: unknown }) => Promise<void> } }).self.onmessage;
  const init: CutMapInit = {
    type: 'init',
    identity: scene.person.identity,
    assetKey: scene.person.assetKey,
    epoch: 1,
    id: 1,
    patient: NORMAL_ADULT,
    referenceProfile: abdominalBody,
    buffers: { abdominal: abdominalAtlas, thoracic: thoracicAtlas, body: abdominalBody, capacity, skin },
  };
  await handler({ data: init });
  const query = new AnatomyQuery(scene);
  const pose = poses().find((p) => p.id === 'renal')!;
  const k = probeContact({ ...pose, lift: 0 }, CONVEX_C35, scene.torso);
  query.setProbeCompression(k);
  let id = 1;
  for (const D of [10, 20]) {
    // El TAC es estático. El centro renal sigue el 80 % de D a lo largo de la dirección respiratoria (decisión 467).
    const s = { ...sample, resp: { ...sample.resp, diaphragmCaudalMm: D } };
    const center: Vec3 = [-50.52, -27.72, -128.08]; // centroide de la máscara renal derecha (resp-weights-head.json)
    expect(query.deformation.displacement(center, s.resp).map((v) => +v.toFixed(3))).toEqual(
      D === 10 ? [0, 1.187, -7.911] : [0, 2.373, -15.823],
    );
    const req: CutMapRequest = {
      type: 'map',
      epoch: 1,
      assetKey: scene.person.assetKey,
      id: ++id,
      frame: k.frame,
      transducer: CONVEX_C35,
      compression: k,
      depthMm: 160,
      sample: s,
      width: 48,
      height: 64,
    };
    await handler({ data: req });
    const map = posted.find((m): m is CutMapResponse => (m as CutMapResponse).type === 'map' && (m as CutMapResponse).id === id)!;
    const dirs = cutMapDirections(k.frame, CONVEX_C35, 48);
    let owned = 0;
    for (let v = 0; v < 64; v++)
      for (let u = 0; u < 48; u++) {
        const m = query.deformation.toMaterial(
          cutMapPoint(k.frame.curvatureCenter, dirs[u], CONVEX_C35.curvatureRadius + (160 * (v + 0.5)) / 64),
          s.resp,
        );
        const c = scene.classify(m, query.caliberFor(s)),
          i = v * 48 + u;
        expect([map.tissue[i], map.structure[i]], `D${D} ${u},${v}`).toEqual([
          c.tissue,
          structureIdentity(m, c.tissue, c.interface, scene, c.solids),
        ]);
        if (c.solids?.state === 'known') owned++;
      }
    expect(owned).toBeGreaterThan(1000);
  }
  vi.unstubAllGlobals();
});

it('la inspiración profunda mantiene el orden de las fibras entre el flanco y la cápsula hepática', () => {
  const query = new AnatomyQuery(scene);
  const resp = { ...sample.resp, diaphragmCaudalMm: 30 };
  // Las fibras atraviesan discontinuidades observadas en el cuadro hepatorrenal a inspiración máxima.
  for (const [x, y, z] of flankAnchors) {
    const anchor: Vec3 = [x, y, z];
    let previous = -Infinity;
    for (let mm = -24; mm <= 20; mm += 0.25) {
      const material = add(anchor, scale(DIR, mm));
      const world = query.deformation.toWorld(material, resp);
      const projected = dot(sub(world, anchor), DIR);
      expect(projected - previous, `${anchor.join(',')} ${mm}`).toBeGreaterThan(0.1);
      previous = projected;
      const recovered = query.deformation.toMaterial(world, resp);
      expect(length(sub(recovered, material)), `${anchor.join(',')} ${mm}`).toBeLessThan(0.005);
    }
  }
});

it('el polo craneal derecho acompaña al riñón en apnea inspiratoria (decisión 467)', () => {
  const query = new AnatomyQuery(scene);
  const resp = { ...sample.resp, diaphragmCaudalMm: 30 };
  const source = scene.person.cpu.regional!;
  // El primero entra 1,4 mm: el contorno liso del polo (564) pasa por donde estaba.
  const points: Vec3[] = [[-21.5, -48, -92], [-22, -47.5, -93.5], scene.kidneyRight.center];
  for (const p of points) {
    // El centro del riñón cae en su seno (564): también es riñón.
    expect(source.s0028SourceValue(p, 'kidneyRight').d < 0 || source.s0028RenalInterior(p) > 0, String(p)).toBe(true);
    const moved = query.deformation.toWorld(p, resp);
    // El testigo medial del polo superior descendía menos de 1 mm en el campo anterior.
    expect(dot(sub(moved, p), DIR), String(p)).toBeGreaterThan(18);
    expect(length(sub(query.deformation.toMaterial(moved, resp), p)), String(p)).toBeLessThan(0.005);
  }
  // En la salida medial, los ecos de superficie usan el gradiente del mismo campo continuo.
  const p: Vec3 = [-14.75, -46, -94];
  const h = 0.001;
  const measured = ([0, 1, 2] as const).map((axis) => {
    const d: Vec3 = [0, 0, 0];
    d[axis] = h;
    return (scene.respiratoryWeight(add(p, d)) - scene.respiratoryWeight(sub(p, d))) / (2 * h);
  }) as Vec3;
  const gradient = respiratoryWeightGradient(scene, p);
  expect(length(gradient)).toBeGreaterThan(0.01);
  expect(length(sub(gradient, measured))).toBeLessThan(0.001);
  expect(1 + 30 * dot(gradient, DIR)).toBeGreaterThan(0.25);
});

it('el arco cortical visible en el abanico hepatorrenal acompaña al riñón al inspirar', () => {
  const query = new AnatomyQuery(scene);
  const resp = { ...sample.resp, diaphragmCaudalMm: 30 };
  const source = scene.person.cpu.regional!;
  // Puntos materiales de la corteza craneal, central y caudal en el mismo cuadro (+2,5°) de la hepatorrenal.
  const arc: Vec3[] = [
    [-40.05, -28.52, -96.2],
    [-69.32, -13.9, -118.53],
    [-61.51, 0.06, -149.71],
  ];
  const excursions = arc.map((point) => {
    expect(source.s0028SourceValue(point, 'kidneyRight').d, String(point)).toBeLessThan(-1);
    const moved = query.deformation.toWorld(point, resp);
    expect(length(sub(query.deformation.toMaterial(moved, resp), point)), String(point)).toBeLessThan(0.005);
    return dot(sub(moved, point), DIR);
  });
  // En el campo anterior los tramos del arco se separaban hasta 6 mm: el cambio superaba el paso del atlas varias veces.
  expect(Math.max(...excursions) - Math.min(...excursions)).toBeLessThan(B.fields.find((f) => f.name === 'kidneyRight')!.pitchMm);
  // La apófisis transversa, donde sigue midiendo más que el alisado (564).
  const vertebra: Vec3 = [-13.5, -51.7, -136.5];
  expect(source.s0028SourceValue(vertebra, 'lumbarSacralBone').d).toBeLessThan(0);
  expect(length(query.deformation.displacement(vertebra, resp))).toBeLessThan(0.01);
});

it('compresión rígida por dueño (r3): el riñón se traslada entero y la columna no se mueve; el mapa sigue monótono', () => {
  const sd = (m: Vec3, name: string) => s0028SourceValue(m, name);
  for (const id of ['renal', 'hepatorenal', 'subcostal', 'flank', 'epigastric']) {
    const k = probeContact({ ...poses().find((p) => p.id === id)!, lift: 0 }, CONVEX_C35, scene.torso),
      f = k.frame;
    const strain: number[] = [],
      vertebra: number[] = [];
    let slope = Infinity;
    for (let j = 0; j < 214; j += 2)
      for (let i = 0; i < 267; i += 2) {
        const p = f.skinPoint.map((x, c) => x + (-100 + 0.75 * i) * f.lateral[c] + 0.75 * j * f.axial[c]) as Vec3;
        const s = compressionSample(p, k),
          h = 0.05;
        if (s.rho < 1e-6) continue;
        const at = (t: number) => compressionSample(p.map((x, c) => x + t * s.rhat[c]) as Vec3, k).shift,
          ds = (at(h) - at(-h)) / (2 * h);
        // dr/dd = 1 + ∂s/∂d ≥ 1: nunca se pliega ni se estira a lo largo de la línea.
        slope = Math.min(slope, ds);
        const m = uncompress(p, k),
          tb = sd(m, 'thoracicBone'),
          lb = sd(m, 'lumbarSacralBone');
        if (Math.min(sd(m, 'kidneyRight').d, sd(m, 'kidneyLeft').d) < -1.5) strain.push(Math.abs(ds));
        if ((lb.d < -1.5 && lb.label <= 5) || (tb.d < -1.5 && tb.label >= 25 && tb.label <= 36)) vertebra.push(-s.shift);
      }
    const q = (v: number[], f: number) => [...v].sort((a, b) => a - b)[Math.floor(f * (v.length - 1))];
    expect(slope, id).toBeGreaterThanOrEqual(-1e-6);
    // main: ∂s/∂r ≈ 0,25 en todo el riñón y vértebras desplazadas hasta 1,4 mm (compression-owners-main.json); r3: 0.
    if (id !== 'epigastric') {
      expect(strain.length, id).toBeGreaterThan(100);
      expect(q(strain, 0.9), `${id} riñón`).toBeLessThanOrEqual(0.02);
    }
    if (id === 'hepatorenal' || id === 'epigastric') expect(vertebra.length, id).toBeGreaterThan(40);
    if (vertebra.length) expect(Math.max(...vertebra), `${id} vértebra`).toBeLessThanOrEqual(0.01);
  }
});
