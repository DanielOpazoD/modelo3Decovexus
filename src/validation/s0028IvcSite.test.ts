import { beforeAll, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { S0028_TUBE_SEGMENTS } from '../anatomy/people/s0028/vessels';
import { HEART_FIELDS } from '../anatomy/people/s0028/heartModel';
import { tubeQuery } from '../anatomy/primitives';
import { AnatomyQuery } from '../anatomy/query';
import { vesselApScale } from '../anatomy/scene';
import { DIAPHRAGM_THICKNESS_MM, Tissue } from '../anatomy/tissues';
import { S0028_POINTS } from '../app/startPoints';
import { CASES, MECHANICAL_VENTILATION, TRICUSPID_REGURGITATION } from '../cases';
import type { Vec3 } from '../core/vec3';
import { PhysiologyEngine, type PhysiologySample } from '../physiology/engine';
import type { PatientState } from '../physiology/patientState';
import { probeContact } from '../probe/contact';
import { CONVEX_C35, pointOnLine } from '../probe/probe';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import { AnatomyScene } from './support/legacyPerson/scene';

/**
 * La VCI de s0028 en la imagen mide lo que la fisiología donde la mide el alumno (decisión 396). El diámetro de la verdad es el
 * del radio de referencia (`ivcSupra.refRadius`, 10 mm); la VCI del TAC iba de 8,7 mm de radio tras el hígado a 12,5 a 2 cm de la
 * aurícula, y la imagen daba la verdad × radio local / 10: el sano (18,7 mm) medía 23,5 a 2 cm de la aurícula, por encima del corte
 * de 2 cm del VExUS. Se mide como el calibre del alumno: perpendicular al eje, en el plano sagital, solo la luz de la VCI (sin la
 * de las suprahepáticas que desembocan), en el máximo y el mínimo del ciclo con respiración tranquila.
 *
 * El eje corto corta la cava en z −70: con el radio del TAC (11,5 mm) el sano medía ahí 21,6 mm (decisión 529).
 * Sitios: 1–2 cm bajo la desembocadura de la suprahepática derecha (z −47 y −37; la guía) y de 2 a 1,25 cm de la aurícula (z −5,
 * 0 y 2,5). Entre las confluencias la luz se reparte con las suprahepáticas: ahí no se mide; en z 5 entra la luz de `ivcSupra`.
 * Medido el 15-11-2026: ≤ 3 % en la guía; a 2 cm de la aurícula, el sano 18,5 frente a 18,7, y en la congestión −9 a −10,5 % (la
 * boca del tronco común, dilatada, comparte la luz). Con la regularización antes del alisado del eje, el sano medía 20,5 en z 2,5.
 */
interface Extremes {
  id: string;
  scene: AnatomyScene;
  query: AnatomyQuery;
  /** Muestras con la VCI más ancha y más estrecha del ciclo. */
  hi: PhysiologySample;
  lo: PhysiologySample;
}
let extremes: Extremes[];
beforeAll(() => {
  loadS0028();
  extremes = CASES.map((base) => {
    const p = { ...base, respiratoryPattern: 'quiet' as const };
    const scene = new AnatomyScene(p);
    expect(scene.identity.person).toBe('s0028');
    const engine = new PhysiologyEngine(p, scene.vesselAreas(), { historySeconds: 2 });
    let hi = engine.step();
    let lo = hi;
    for (let i = 0; i < 2500; i++) {
      const s = engine.step();
      if (s.ivc.dApMm > hi.ivc.dApMm) hi = structuredClone(s);
      if (s.ivc.dApMm < lo.ivc.dApMm) lo = structuredClone(s);
    }
    return { id: base.id, scene, query: new AnatomyQuery(scene), hi, lo };
  });
}, 60_000);

function diameter(scene: AnatomyScene, query: AnatomyQuery, s: PhysiologySample, z: number): number {
  const nodes = scene.vesselById.get('ivcInfra')!.tube.nodes;
  const k = nodes.findIndex((n, i) => i < nodes.length - 1 && (n.p[2] - z) * (nodes[i + 1].p[2] - z) <= 0);
  const [a, b] = [nodes[k].p, nodes[k + 1].p];
  const t = (z - a[2]) / (b[2] - a[2]);
  const c = a.map((x, i) => x + t * (b[i] - x)) as Vec3;
  const l = Math.hypot(b[1] - a[1], b[2] - a[2]);
  const perp = [0, (b[2] - a[2]) / l, -(b[1] - a[1]) / l];
  const cal = query.caliberFor(s);
  const ivc = (d: number) => {
    const q = scene.classify([c[0], c[1] + d * perp[1], c[2] + d * perp[2]], cal);
    return q.tissue === Tissue.Blood && String(q.vessel ?? '').startsWith('ivc');
  };
  let up = 0,
    down = 0;
  while (ivc(up + 0.25) && up < 40) up += 0.25;
  while (ivc(-down - 0.25) && down < 40) down += 0.25;
  return up + down;
}

it('s0028: en el sitio de medida, la VCI de la imagen es la de la fisiología y no cruza el corte de 2 cm al revés (decisión 396)', () => {
  for (const { id, scene, query, hi, lo } of extremes) {
    for (const smp of [hi, lo])
      for (const [z, tolerance] of [
        [-90, 0.05],
        [-70, 0.05],
        [-47, 0.05],
        [-37, 0.05],
        // de 2 a 1,25 cm de la aurícula, en la congestión, la boca del tronco común suprahepático comparte la luz (medido: hasta −10,5 %)
        [-5, 0.12],
        [0, 0.12],
        [2.5, 0.12],
      ] as const) {
        const d = diameter(scene, query, smp, z);
        const tag = `${id} z ${z}: imagen ${d.toFixed(1)}, fisiología ${smp.ivc.dApMm.toFixed(1)}`;
        expect(Math.abs(d / smp.ivc.dApMm - 1), tag).toBeLessThan(tolerance);
        // lo que decide el grado: el corte de 2 cm, del mismo lado que la verdad
        expect(d > 20, tag).toBe(smp.ivc.dApMm > 20);
      }
  }
});

/** Menor diámetro (mm) de la VCI en la imagen subxifoidea con la sonda apoyada, en la pausa espiratoria y con la cava más estrecha del latido. */
function imageDiameters(base: PatientState): number[] {
  const p = { ...base, respiratoryPattern: 'apnea-expiratory' as const };
  const scene = new AnatomyScene(p);
  const query = new AnatomyQuery(scene);
  const engine = new PhysiologyEngine(p, scene.vesselAreas(), { historySeconds: 2 });
  while (engine.clock.t < 14) engine.step();
  let lo = structuredClone(engine.step());
  for (let i = 0; i < 500; i++) {
    const s = engine.step();
    if (s.ivc.dApMm < lo.ivc.dApMm) lo = structuredClone(s);
  }
  const start = S0028_POINTS.find((x) => x.id === 'subxiphoid')!;
  const { phi, z, yaw, rock = 0, tilt = 0 } = start;
  const contact = probeContact({ phi, z, lift: 0, yaw, rock, tilt }, CONVEX_C35, scene.torso);
  query.setProbeCompression(contact);
  const inCava = (x: Vec3) => {
    const c = query.classifyWorld(x, lo);
    return c.tissue === Tissue.Blood && String(c.vessel ?? '').startsWith('ivc');
  };
  const { lateral, axial } = contact.frame;
  return [-0.35, -0.3, -0.25].map((line) => {
    const depths = Array.from({ length: 560 }, (_, i) => 30 + i / 4).filter((r) => inCava(pointOnLine(contact.frame, CONVEX_C35, line, r)));
    const centre = pointOnLine(contact.frame, CONVEX_C35, line, (depths[0] + depths.at(-1)!) / 2);
    const reach = (angle: number) => {
      let r = 0;
      while (r < 45 && inCava(centre.map((c, i) => c + (r + 0.2) * (Math.sin(angle) * lateral[i] + Math.cos(angle) * axial[i])) as Vec3))
        r += 0.2;
      return r;
    };
    return Math.min(...Array.from({ length: 60 }, (_, i) => reach((i * Math.PI) / 60) + reach((i * Math.PI) / 60 + Math.PI)));
  });
}

it('s0028: las dos trampas de cava llena pasan de 2 cm en la imagen, apretada por la sonda (decisión 558)', () => {
  // Medido el 25-12-2026: ventilación 20,4–20,8 mm e IT 20,6–20,8. Con la PAD y la PEEP de antes, 18,4–18,8 y 19,6–19,8: la trampa
  // no se veía, porque la imagen daba una cava que no llega al corte.
  for (const base of [MECHANICAL_VENTILATION, TRICUSPID_REGURGITATION])
    for (const d of imageDiameters(base)) expect(d, `${base.id}: ${d.toFixed(1)} mm`).toBeGreaterThan(20);
  const before = [
    { ...MECHANICAL_VENTILATION, rapMeanMmHg: 7, peepCmH2O: 10 },
    { ...TRICUSPID_REGURGITATION, rapMeanMmHg: 8 },
  ];
  for (const base of before) for (const d of imageDiameters(base)) expect(d, `antes, ${base.id}: ${d.toFixed(1)} mm`).toBeLessThan(20);
}, 60_000);

it('s0028: la VCI conserva dos tramos de medida y recupera el perfil entre ellos', () => {
  const scene = new AnatomyScene(CASES[0]);
  const reference = scene.vesselById.get('ivcSupra')!.refRadius;
  const nodes = scene.vesselById.get('ivcInfra')!.tube.nodes;
  expect(nodes.length - 1).toBeLessThanOrEqual(S0028_TUBE_SEGMENTS);
  const between = nodes.filter((n) => n.p[2] > -36 && n.p[2] < -6);
  // El perfil medido se estrecha caudal al confluente y vuelve a abrirse hacia él.
  expect(Math.min(...between.map((n) => n.r))).toBeLessThan(reference - 0.25);
  expect(Math.max(...between.map((n) => n.r))).toBeGreaterThan(reference + 1);
  for (const [lo, hi] of [
    [-95, -36],
    [-6, 5],
  ]) {
    for (const z of [lo, hi]) expect(nodes.find((n) => Math.abs(n.p[2] - z) < 1e-6)?.r, `ancla z ${z}`).toBe(reference);
    for (const n of nodes.filter((n) => n.p[2] >= lo && n.p[2] <= hi)) expect(n.r, `z ${n.p[2].toFixed(1)}`).toBe(reference);
  }
});

it('s0028: la pared posterior no forma una bolsa al pasar de la cava abdominal a la torácica', () => {
  // Corte sagital material por la cava, a ambos lados de la unión en z 14,9. El control del tabique empieza en z 17,5.
  // [ESTIMADO] Hasta el labio puede expresarse la mitad del aumento regional de radio y el resto al entrar
  // en la aurícula. Sin esa holgura se penalizaría la expansión real del modelo con hipertensión abdominal.
  // Para cambios pequeños el límite es la resolución del modelo cardíaco.
  for (const { id, scene, query, hi, lo } of extremes)
    for (const s of [hi, lo]) {
      const cal = query.caliberFor(s);
      const radialGain = (s.ivcSupra!.dApMm - s.ivc.dApMm) / 2;
      let anterior = -Infinity;
      let retreat = 0;
      for (let z = 5; z <= 18; z += 0.5) {
        let y = -18;
        while (y < 10 && scene.classify([-10, y, z], cal).tissue !== Tissue.Blood) y += 0.25;
        const tag = `${id} t=${s.t} z=${z}`;
        expect(y, tag).toBeLessThan(10);
        anterior = Math.max(anterior, y);
        retreat = Math.max(retreat, anterior - y);
      }
      expect.soft(retreat, `${id} t=${s.t}`).toBeLessThanOrEqual(Math.max(HEART_FIELDS.pitchMm, radialGain / 2));
    }
});

it('s0028: el pulmón no toca la cava ni en su calibre máximo de cada caso (decisión 558)', () => {
  // La separación de la 375 era la del reposo (20 mm): con la cava a 29–31 mm la pleura entraba en la luz y la recortaba por detrás.
  for (const { id, scene, query, hi } of extremes) {
    const cal = query.caliberFor(hi);
    const cava = ['ivcInfra', 'ivcSupra'].map((v) => scene.vesselById.get(v as 'ivcInfra')!);
    let closest = Infinity;
    for (let x = -50; x <= 20; x += 1.5)
      for (let y = -40; y <= 60; y += 1.5)
        for (let z = -60; z <= 20; z += 1.5) {
          const p: Vec3 = [x, y, z];
          if (s0028SourceValue(p, 'lung').d > 0) continue;
          for (const v of cava)
            closest = Math.min(
              closest,
              tubeQuery(p, { ...v.tube, apScale: vesselApScale(v.id, v.tube.apScale, cal) }, cal.radiusScale(v.id)).d - v.wallMm,
            );
        }
    expect(closest, `${id}: ${closest.toFixed(1)} mm entre la pared y el pulmón`).toBeGreaterThan(DIAPHRAGM_THICKNESS_MM / 2 - 0.5);
  }
});

it('s0028: la cava dilatada no se funde con la porta, las arterias ni la vía biliar del hilio (decisión 529)', () => {
  // `vesselOverlap.test.ts` mira el calibre de reposo; con el de cada caso, la luz de la cava invadía hasta 7,5 mm la del tronco
  // portal en seis de los ocho y la ventana intrahepática enseñaba una sola luz.
  const near = /^(pv|portal|celiac|splenicArtery|commonHepatic|hepaticArtery|leftGastric)/;
  for (const { id, scene, query, hi } of extremes) {
    const cal = query.caliberFor(hi);
    const ivc = scene.vesselById.get('ivcInfra')!;
    const cava = { ...ivc.tube, apScale: vesselApScale('ivcInfra', ivc.tube.apScale, cal) };
    const tubes = [
      ...scene.vessels.filter((v) => near.test(v.id)).map((v) => ({ id: v.id, nodes: v.tube.nodes, scale: cal.radiusScale(v.id) })),
      ...scene.ducts.map((d) => ({ id: d.id, nodes: d.tube.nodes, scale: 1 })),
    ];
    for (const t of tubes)
      for (const [k, b] of t.nodes.entries())
        for (const u of k ? [0.25, 0.5, 0.75, 1] : [1]) {
          const a = t.nodes[Math.max(0, k - 1)];
          const p = b.p.map((x, i) => a.p[i] + u * (x - a.p[i])) as Vec3;
          const gap = tubeQuery(p, cava, cal.radiusScale('ivcInfra')).d - (a.r + u * (b.r - a.r)) * t.scale;
          expect(gap, `${id}: ${t.id} en ${p.map((x) => x.toFixed(0)).join(',')}`).toBeGreaterThan(1);
        }
  }
});
