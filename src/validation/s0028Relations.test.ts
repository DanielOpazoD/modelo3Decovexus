import { beforeAll, expect, it } from 'vitest';
import { uncompress } from '../anatomy/compression';
import { AnatomyQuery } from '../anatomy/query';
import { Tissue, TISSUES } from '../anatomy/tissues';
import { startPointsFor, type StartPoint } from '../app/startPoints';
import { NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import { dot, sub, type Vec3 } from '../core/vec3';
import { PhysiologyEngine } from '../physiology/engine';
import type { VesselId } from '../physiology/vessels';
import { contactCoupling, probeContact } from '../probe/contact';
import { CONVEX_C35, pointOnLine } from '../probe/probe';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

/**
 * Relaciones básicas entre los órganos de s0028 (`docs/anatomia/relaciones-tac.md`), con sus máscaras, sus tubos y el
 * clasificador real. Las cifras son de una persona: orden de magnitud, no metas. No es validación clínica.
 */
let scene: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
}, 60_000);

type Field = Parameters<typeof s0028SourceValue>[1];
/** Puntos de la máscara `name` en una rejilla de `step` mm. */
function points(name: Field, lo: Vec3, hi: Vec3, step: number): Vec3[] {
  const out: Vec3[] = [];
  for (let x = lo[0]; x <= hi[0]; x += step)
    for (let y = lo[1]; y <= hi[1]; y += step)
      for (let z = lo[2]; z <= hi[2]; z += step) if (s0028SourceValue([x, y, z], name).d < 0) out.push([x, y, z]);
  return out;
}
const centroid = (pts: readonly Vec3[]): Vec3 => [0, 1, 2].map((i) => pts.reduce((s, p) => s + p[i], 0) / pts.length) as Vec3;
const rightKidney = () => points('kidneyRight', [-100, -75, -190], [-10, 40, -50], 2.5);
const leftKidney = () => points('kidneyLeft', [15, -75, -190], [115, 40, -40], 2.5);
const contactOf = (id: StartPoint['id']) => {
  const sp = startPointsFor(scene.torso, { person: 's0028' }).find((p) => p.id === id)!;
  return probeContact({ ...sp, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso);
};

it('el riñón derecho se inclina con el polo superior medial y posterior, a su distancia de la columna y por delante de ella', () => {
  const pts = rightKidney(),
    c = centroid(pts);
  const C = [0, 1, 2].map((i) => [0, 1, 2].map((j) => pts.reduce((s, p) => s + (p[i] - c[i]) * (p[j] - c[j]), 0) / pts.length));
  let v = [0, 0, 1];
  for (let it = 0; it < 200; it++) {
    const w = C.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]),
      l = Math.hypot(...w);
    v = w.map((x) => x / l);
  }
  // Primer eje de la nube, hacia arriba: 32,7° de inclinación y 18,6° en el plano coronal (TAC: 32,5° y 18,0°).
  const inclination = (Math.acos(v[2]) * 180) / Math.PI;
  expect(inclination).toBeGreaterThan(25);
  expect(inclination).toBeLessThan(36);
  expect((Math.atan2(v[0], v[2]) * 180) / Math.PI).toBeGreaterThan(14);
  expect(v[1]).toBeLessThan(-0.3);
  const vertebra = centroid(points('lumbarSacralBone', [-60, -140, c[2] - 15], [80, 20, c[2] + 15], 2.5));
  expect(vertebra[0] - c[0]).toBeGreaterThan(55);
  expect(vertebra[0] - c[0]).toBeLessThan(70);
  // Centro renal frente al de la vértebra a su altura: +10,6 mm (TAC: +10,3).
  expect(c[1] - vertebra[1]).toBeGreaterThan(5);
});

it('los riñones quedan bajo el hígado y el bazo, el izquierdo más alto que el derecho y con la cola del páncreas delante', () => {
  const left = leftKidney(),
    liver = centroid(points('liver', [-150, -110, -190], [110, 140, 60], 4)),
    r = centroid(rightKidney()),
    l = centroid(left);
  // De centro a centro, en altura: 81 mm el derecho y 66 mm el izquierdo.
  expect(liver[2] - r[2]).toBeGreaterThan(70);
  expect(liver[2] - r[2]).toBeLessThan(90);
  expect(liver[2] - l[2]).toBeGreaterThan(50);
  expect(liver[2] - l[2]).toBeLessThan(75);
  expect(l[2] - r[2]).toBeGreaterThan(10);
  expect(l[2] - r[2]).toBeLessThan(25);
  const top = (pts: readonly Vec3[]) => Math.max(...pts.map((p) => p[2]));
  const spleen = points('spleen', [20, -110, -160], [150, 60, 20], 2.5),
    s = centroid(spleen);
  expect(s[0] - l[0]).toBeGreaterThan(20);
  expect(s[2] - l[2]).toBeGreaterThan(35);
  expect(top(spleen)).toBeGreaterThan(top(left) + 20);
  const tail = centroid(points('pancreas', [40, -60, -180], [120, 60, -20], 2.5));
  expect(tail[1] - l[1]).toBeGreaterThan(15);
  expect(tail[2]).toBeGreaterThan(l[2]);
});

it('los vasos renales conservan sus relaciones con la cava, la aorta y la mesentérica superior', () => {
  const nodes = (id: VesselId) => scene.vesselById.get(id)!.tube.nodes;
  const along = (id: VesselId) =>
    nodes(id)
      .slice(1)
      .flatMap((b, i) => {
        const a = nodes(id)[i];
        return Array.from({ length: 100 }, (_, k) => {
          const t = k / 100;
          return { p: a.p.map((v, j) => v + t * (b.p[j] - v)) as Vec3, r: a.r + t * (b.r - a.r) };
        });
      });
  const atZ = (id: VesselId, z: number) => along(id).reduce((a, b) => (Math.abs(b.p[2] - z) < Math.abs(a.p[2] - z) ? b : a));
  // La arteria renal derecha pasa por detrás de la cava (V15).
  const artery = along('renalArteryRight').find((q) => q.p[0] <= atZ('ivcInfra', q.p[2]).p[0])!;
  expect(atZ('ivcInfra', artery.p[2]).p[1] - artery.p[1]).toBeGreaterThan(7);
  // La vena renal izquierda cruza por delante de la aorta y por debajo del origen de la mesentérica superior (V17 y V18).
  const vein = along('renalVeinLeft').find((q) => q.p[0] <= atZ('aorta', q.p[2]).p[0])!,
    aorta = atZ('aorta', vein.p[2]);
  expect(vein.p[1] - aorta.p[1]).toBeGreaterThan(aorta.r + vein.r);
  expect(nodes('sma')[0].p[2] - vein.p[2]).toBeGreaterThan(10);
  // El tronco celíaco nace por encima de la mesentérica superior (V19).
  expect(nodes('celiacTrunk')[0].p[2] - nodes('sma')[0].p[2]).toBeGreaterThan(10);
  // En cada hilio, la vena por delante de la arteria (V16).
  for (const [v, a] of [
    ['renalVeinRight', 'renalArteryRight'],
    ['renalVeinLeft', 'renalArteryLeft'],
  ] as const) {
    expect(nodes(v)[0].p[1] - nodes(a).at(-2)!.p[1], v).toBeGreaterThan(4);
    for (const id of [v, a])
      for (const { p, r } of along(id))
        for (const organ of ['liver', 'spleen'] as const) expect(s0028SourceValue(p, organ).d - r, `${id} ${organ}`).toBeGreaterThan(5);
  }
  // Defecto conocido (`s0028-renal-vessels-cross-organs`): el eje de las venas entra 3,7 mm (derecha) y 2,9 mm (izquierda) en el tubo
  // digestivo de la fuente. El tope impide que empeore; las arterias pasan por fuera.
  for (const [id, limit] of [
    ['renalVeinRight', -4],
    ['renalVeinLeft', -4],
    ['renalArteryRight', 0],
    ['renalArteryLeft', 0],
  ] as const)
    for (const { p } of along(id)) expect(s0028SourceValue(p, 'digestiveTract').d, `${id} digestivo`).toBeGreaterThan(limit);
});

for (const base of [NORMAL_ADULT, SEVERE_CONGESTION])
  it(`${base.id}: acquires posterior aorta and cava through liver, retaining vertebral shadow`, () => {
    const patient = { ...base, respiratoryPattern: 'apnea-expiratory' as const },
      scene = new AnatomyScene(patient),
      query = new AnatomyQuery(scene),
      { sample } = new PhysiologyEngine(patient, scene.vesselAreas());
    const contact = contactOf('epigastric'),
      { frame } = contact;
    query.setProbeCompression(contact);
    const tissues = (theta: number, from: number, count: number) =>
      Array.from({ length: count }, (_, i) => query.classifyWorld(pointOnLine(frame, CONVEX_C35, theta, from + i), sample).tissue);
    const targets = (['aorta', 'ivcInfra'] as const).map((id) => {
      const nodes = scene.vesselById.get(id)!.tube.nodes.map((n) => query.deformation.toWorld(n.p, sample.resp));
      const crossings: { p: Vec3; r: number; theta: number }[] = [];
      for (let i = 1; i < nodes.length; i++) {
        const a = nodes[i - 1],
          b = nodes[i],
          da = dot(sub(a, frame.face), frame.elevation),
          db = dot(sub(b, frame.face), frame.elevation);
        if (da * db > 0 || Math.abs(da - db) < 1e-8) continue;
        const p = a.map((v, j) => v + (da / (da - db)) * (b[j] - v)) as Vec3,
          v = sub(p, frame.curvatureCenter);
        const r = Math.hypot(...v) - CONVEX_C35.curvatureRadius,
          theta = Math.atan2(dot(v, frame.lateral), dot(v, frame.axial));
        if (r > 20 && r < 175 && Math.abs(theta) < CONVEX_C35.halfSector) crossings.push({ p, r, theta });
      }
      expect(crossings, id).toHaveLength(1);
      const target = crossings[0];
      expect(query.classifyWorld(pointOnLine(frame, CONVEX_C35, target.theta, target.r), sample).vessel, id).toBe(id);
      const ray = tissues(target.theta, 0.5, Math.floor(target.r));
      for (const barrier of [Tissue.BowelGas, Tissue.Bone, Tissue.Vertebra, Tissue.Cartilage, Tissue.Lung])
        expect(ray, `${id}: ${Tissue[barrier]}`).not.toContain(barrier);
      expect(ray.filter((t) => t === Tissue.Liver).length, id).toBeGreaterThan(20);
      expect(contactCoupling(contact, target.theta), id).toBeGreaterThan(0.95);
      return target;
    });
    expect(frame.lateral[0]).toBeLessThan(-0.95); // marcador a la derecha del paciente
    expect(targets[0].p[1]).toBeLessThan(targets[1].p[1]); // aorta por detrás de la cava
    // La aorta apoya en la vértebra, sin pulmón entre ellas.
    const behind = tissues(targets[0].theta, targets[0].r + 10, 55),
      bone = behind.findIndex((t) => t === Tissue.Bone || t === Tissue.Vertebra);
    expect(bone).toBeGreaterThanOrEqual(0);
    expect(behind.slice(0, bone)).not.toContain(Tissue.Lung);
  });

it('sin pulmón pegado a la pared posterior de la aorta, del hiato a la base del tórax', () => {
  const { nodes } = scene.vesselById.get('aorta')!.tube;
  const lung: string[] = [];
  let samples = 0;
  for (let z = -40; z <= 20; z += 2.5) {
    const k = nodes.findIndex((n, i) => i > 0 && (nodes[i - 1].p[2] - z) * (n.p[2] - z) <= 0);
    const a = nodes[k - 1],
      b = nodes[k];
    const t = (z - a.p[2]) / (b.p[2] - a.p[2]);
    const [x, y] = a.p.map((v, i) => v + t * (b.p[i] - v)),
      radius = a.r + t * (b.r - a.r);
    // 12 mm detrás de la pared, en el eje y a 5 mm a cada lado, hasta el hueso.
    for (const dx of [-5, 0, 5])
      for (let s = 0.5; s <= 12; s += 0.5) {
        const p: Vec3 = [x + dx, y - radius - s, z],
          { tissue } = scene.classify(p, BASELINE_CALIBER);
        samples++;
        if (tissue === Tissue.Vertebra || tissue === Tissue.Bone) break;
        if (tissue === Tissue.Lung) lung.push(p.map((v) => v.toFixed(1)).join(','));
      }
  }
  expect(samples).toBeGreaterThan(500);
  expect(lung.slice(0, 8), `${lung.length} muestras`).toEqual([]);
});

it('hepatorrenal: el riñón se ve sin bloqueo y con el hígado delante', () => {
  const k = contactOf('hepatorenal'),
    lines = 65,
    dr = 1.5,
    hs = CONVEX_C35.halfSector;
  const renal = new Set<Tissue>([Tissue.RenalCortex, Tissue.RenalMedulla, Tissue.RenalSinus, Tissue.RenalPelvis]);
  // Áreas en cm²; `through` son las líneas que atraviesan 12 mm de hígado antes de llegar al riñón.
  const area = { kidney: 0, blockedKidney: 0, sinus: 0, liver: 0, blockedLiver: 0 };
  let through = 0;
  for (let l = 0; l < lines; l++) {
    const theta = -hs + (2 * hs * l) / (lines - 1);
    let blocked = contactCoupling(k, theta) < 0.9,
      before = 0,
      reached = false;
    for (let r = 1; r < 160; r += dr) {
      const { tissue } = scene.classify(uncompress(pointOnLine(k.frame, CONVEX_C35, theta, r), k), BASELINE_CALIBER);
      const cm2 = (dr * (CONVEX_C35.curvatureRadius + r) * ((2 * hs) / (lines - 1))) / 100;
      if (tissue !== Tissue.Air && (TISSUES[tissue].bone || TISSUES[tissue].gas)) blocked = true;
      if (renal.has(tissue)) {
        area[blocked ? 'blockedKidney' : 'kidney'] += cm2;
        if (!blocked) reached = true;
        if (!blocked && (tissue === Tissue.RenalSinus || tissue === Tissue.RenalPelvis)) area.sinus += cm2;
      } else if (tissue === Tissue.Liver) {
        area[blocked ? 'blockedLiver' : 'liver'] += cm2;
        if (!blocked && !reached) before += dr;
      }
    }
    if (reached && before >= 12) through++;
  }
  const tag = JSON.stringify({ ...area, through });
  expect(area.kidney, tag).toBeGreaterThan(33);
  expect(area.blockedKidney / (area.kidney + area.blockedKidney), tag).toBeLessThan(0.05);
  expect(area.sinus, tag).toBeGreaterThan(5);
  expect(area.liver, tag).toBeGreaterThan(20);
  expect(area.liver / (area.liver + area.blockedLiver), tag).toBeGreaterThan(0.85);
  expect(through, tag).toBeGreaterThanOrEqual(20);
});

it('dentro del hígado no aparecen pulmón, diafragma ni grasa', () => {
  const foreign: Partial<Record<Tissue, number>> = {};
  let liver = 0;
  const inside = points('liver', [-150, -110, -190], [110, 140, 60], 5).filter((p) => s0028SourceValue(p, 'liver').d < -2);
  for (const p of inside) {
    const { tissue } = scene.classify(p, BASELINE_CALIBER);
    if (tissue === Tissue.Liver) liver++;
    if ([Tissue.Lung, Tissue.Diaphragm, Tissue.Fat, Tissue.MesentericFat, Tissue.PerirenalFat].includes(tissue))
      foreign[tissue] = (foreign[tissue] ?? 0) + 1;
  }
  expect(foreign).toEqual({});
  expect(inside.length).toBeGreaterThan(8000);
  // El resto son sus vasos y conductos.
  expect(liver / inside.length).toBeGreaterThan(0.9);
});
