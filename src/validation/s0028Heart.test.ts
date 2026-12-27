import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import type { Classification, VesselCaliber } from '../anatomy/scene';
import {
  AORTIC,
  HEART_BOX,
  HEART_FIELDS,
  LV_AXIS,
  LV_BASE,
  LV_SEPTAL,
  MITRAL,
  PULMONARY,
  TRICUSPID,
} from '../anatomy/people/s0028/heartModel';
import { Interface } from '../anatomy/interfaces';
import { HEART_CHAMBER_IDS } from '../anatomy/organs/heartChamber';
import { Tissue } from '../anatomy/tissues';
import { cutMapDirections, cutMapPoint } from '../ui/cutMapGeometry';
import { S0028_POINTS } from '../app/startPoints';
import { cross, type Vec3 } from '../core/vec3';
import { valvesAt, type VentricularEmptying } from '../physiology/ventricles';
import { contactCoupling, probeContact } from '../probe/contact';
import { CONVEX_C35, pointOnLine } from '../probe/probe';
import { NORMAL_ADULT } from '../cases';
import type { CutMapResponse } from '../ui/cutMapProtocol';
import { BASELINE_CALIBER } from './support/legacyPerson/scene';

let person: ReturnType<typeof loadS0028>;
beforeAll(() => {
  person = loadS0028();
}, 60000);
afterAll(() => vi.unstubAllGlobals());

const DIASTOLE: VentricularEmptying = { lv: 0, rv: 0, valves: 0 };
const EJECTION: VentricularEmptying = { lv: 0.5, rv: 0.5, valves: -1 };
const SYSTOLE: VentricularEmptying = { lv: 1, rv: 1, valves: 0 };
const FILLING: VentricularEmptying = { lv: 0.5, rv: 0.5, valves: 1 };
const PHASES = { DIASTOLE, EJECTION, SYSTOLE, FILLING };
const caliber = (ventricles: VentricularEmptying): VesselCaliber => ({ ...BASELINE_CALIBER, ventricles });
const regional = () => person.scene.person.cpu.regional!;
const along = (c: Vec3, ...terms: [Vec3, number][]): Vec3 => c.map((x, i) => x + terms.reduce((sum, [v, k]) => sum + v[i] * k, 0)) as Vec3;

/** Más allá del plano de su válvula de salida ya es aorta o tronco pulmonar, no ventrículo. */
const beyond = (valve: { center: Vec3; axis: Vec3 }, p: Vec3) =>
  p.reduce((sum, x, i) => sum + (x - valve.center[i]) * valve.axis[i], 0) > 0;

/** Volúmenes (ml) de las cámaras y de la pared, contados cada 2,5 mm. */
function volumes(at: VentricularEmptying) {
  const ml = 2.5 ** 3 / 1000,
    v = { lv: 0, rv: 0, la: 0, ra: 0, wall: 0 };
  for (let x = -56; x < 88; x += 2.5)
    for (let y = -40; y < 76; y += 2.5)
      for (let z = -28; z < 96; z += 2.5) {
        const { blood, outer } = regional().heartField([x, y, z], at);
        if (blood < 0) {
          const chamber = regional().heartChamberOf([x, y, z], at),
            rest = regional().heartMaterial([x, y, z], at);
          if (chamber === 'lv' ? beyond(AORTIC, rest) : chamber === 'rv' && beyond(PULMONARY, rest)) continue;
          if (chamber) v[chamber] += ml;
        } else if (outer < 0) v.wall += ml;
      }
  return v;
}

it('s0028: las cuatro cámaras tienen el volumen y la expulsión de un adulto sano (decisión 545)', () => {
  const full = volumes(DIASTOLE),
    empty = volumes(SYSTOLE);
  // Límites de un adulto sano en ecografía 2D (Lang y otros 2015, los dos sexos): VI 46–150 ml, fracción de eyección 52–74 %.
  expect(full.lv).toBeGreaterThan(46);
  expect(full.lv).toBeLessThan(150);
  const ejection = 1 - empty.lv / full.lv;
  expect(ejection).toBeGreaterThan(0.52);
  expect(ejection).toBeLessThan(0.74);
  // El VD es algo mayor que el VI y se vacía menos; las aurículas se llenan mientras el plano valvular baja.
  expect(full.rv).toBeGreaterThan(full.lv);
  expect(1 - empty.rv / full.rv).toBeGreaterThan(0.45);
  expect(1 - empty.rv / full.rv).toBeLessThan(ejection);
  // Sin cortocircuito ni insuficiencia, los dos expulsan lo mismo.
  expect(Math.abs((full.rv - empty.rv) / (full.lv - empty.lv) - 1)).toBeLessThan(0.1);
  // El miocardio apenas se comprime: su volumen no cambia más de una décima parte.
  expect(Math.abs(empty.wall / full.wall - 1)).toBeLessThan(0.1);
  expect(empty.la).toBeGreaterThan(1.3 * full.la);
  expect(empty.ra).toBeGreaterThan(1.3 * full.ra);
});

it('s0028: dentro del saco cardíaco solo hay sangre, pared y su grasa, sin pulmón ni mediastino sin nombre', () => {
  const { scene } = person;
  const count = { blood: 0, muscle: 0, fat: 0, other: 0 };
  for (let z = -16; z <= 104; z += 4)
    for (let y = -32; y <= 73; y += 4)
      for (let x = -47; x <= 84; x += 4) {
        const p: Vec3 = [x + 0.3, y + 0.2, z + 0.1];
        if (regional().s0028SourceValue(p, 'heart').d > -3 || regional().s0028SourceValue(p, 'lung').d < 0) continue;
        const c = scene.classify(p, BASELINE_CALIBER);
        if (c.vessel) continue;
        if (c.tissue === Tissue.Blood) count.blood++;
        else if (c.tissue === Tissue.Myocardium) count.muscle++;
        else if (c.tissue === Tissue.Fat) count.fat++;
        else count.other++;
      }
  expect(count.other).toBe(0);
  const total = count.blood + count.muscle + count.fat;
  // En su TAC la sangre realzada ocupa el 68 % de la máscara.
  expect(count.blood / total).toBeGreaterThan(0.45);
  expect(count.blood / total).toBeLessThan(0.8);
  // La grasa del saco es una capa, no un hueco que rellene un corazón pequeño.
  expect(count.fat / total).toBeLessThan(0.2);
});

it('s0028: la cava llega a la aurícula derecha sin tapón en todo el latido', () => {
  const { scene } = person;
  const end = scene.vesselById.get('ivcSupra')!.tube.nodes.at(-1)!.p;
  for (const [name, at] of Object.entries(PHASES)) {
    for (const id of ['ivcInfra', 'ivcSupra'] as const) {
      const nodes = scene.vesselById.get(id)!.tube.nodes;
      for (let i = 0; i + 1 < nodes.length; i++)
        for (let k = 0; k <= 4; k++) {
          const p = nodes[i].p.map((v, j) => v + ((nodes[i + 1].p[j] - v) * k) / 4) as Vec3;
          if (p[2] < -40) continue;
          expect(scene.classify(p, caliber(at)).tissue, `${name} ${id} ${p.map((v) => v.toFixed(0)).join(',')}`).toBe(Tissue.Blood);
        }
    }
    // Y a 3/4 de su radio en todo el contorno, por debajo del tabique: ahí no lo recorta la prolongación de su plano.
    const { nodes } = scene.vesselById.get('ivcSupra')!.tube;
    for (const { p, r } of nodes.filter((n) => n.p[2] > 0 && n.p[2] < 18))
      for (let k = 0; k < 24; k++) {
        const a = (k * Math.PI) / 12,
          q: Vec3 = [p[0] + 0.75 * r * Math.cos(a), p[1] + 0.75 * r * Math.sin(a), p[2]];
        expect(scene.classify(q, caliber(at)).tissue, `${name} contorno ${q.map((v) => v.toFixed(0)).join(',')}`).toBe(Tissue.Blood);
      }
    // El extremo del tubo está dentro de la aurícula, y 12 mm más arriba sigue habiendo sangre suya.
    expect(regional().heartChamberOf(end, at), name).toBe('ra');
    expect(scene.classify([end[0] - 4, end[1] + 5.3, end[2] + 12], caliber(at)), name).toMatchObject({
      tissue: Tissue.Blood,
      vessel: null,
    });
  }
});

/** [ESTIMADO] Se conservan los dos calibres del control del tabique de la decisión 545. */
function cavalCaliber(at: VentricularEmptying, dilated: boolean): VesselCaliber {
  const ref = person.scene.vesselById.get('ivcSupra')!.refRadius;
  return dilated
    ? { ...caliber(at), radiusScale: (id) => (id === 'ivcInfra' ? 15.58 / ref : id === 'ivcSupra' ? 13.55 / ref : 1) }
    : caliber(at);
}

it('s0028: el borde posterior de la cava entra sin escalón ni segunda punta en la aurícula', () => {
  const { scene } = person;
  for (const id of ['subxiphoid', 'subcostal']) {
    const pose = S0028_POINTS.find((p) => p.id === id)!;
    const { frame } = probeContact({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso);
    // En apnea espiratoria la compresión radial conserva el plano de la sonda. En telediástole z material es z del reposo.
    const { curvatureCenter: origin, elevation: n } = frame;
    for (const dilated of [false, true]) {
      const c = cavalCaliber(DIASTOLE, dilated);
      let previous: number | undefined;
      // [ESTIMADO] Cortes cada 1/8 mm a ambos lados del antiguo escalón en z 22. De atrás hacia el eje, una sola entrada
      // en sangre, sin saltar un vóxel cardíaco entre cortes. Si solo se recorta dentro del saco, queda una punta fuera.
      for (let z = 17.5; z <= 22.5; z += 0.125) {
        const tag = `${id} dilatada=${dilated} z=${z}`;
        let edge: number | undefined;
        let wall: Classification | undefined;
        for (let y = -10; y <= 10; y += 0.25) {
          const x = origin[0] - ((y - origin[1]) * n[1] + (z - origin[2]) * n[2]) / n[0];
          const q = scene.classify([x, y, z], c);
          if (q.tissue === Tissue.Blood) edge ??= y;
          else if (edge === undefined) wall = q;
          else throw new Error(`${tag} segunda pared en y=${y}`);
        }
        if (!wall || edge === undefined) throw new Error(`${tag} falta el borde posterior`);
        // [ESTIMADO] La luz ya cruza y = 0 (margen de un vóxel). En el último medio milímetro se recupera el endocardio.
        if (previous === undefined) expect(edge, tag).toBeLessThan(HEART_FIELDS.pitchMm);
        else expect(Math.abs(edge - previous), tag).toBeLessThan(HEART_FIELDS.pitchMm);
        if (z >= 21.5) {
          expect(wall.interface, tag).toBe(Interface.VeinLumen);
          expect(Math.hypot(...wall.boundaryNormal), tag).toBeGreaterThan(0);
        }
        previous = edge;
      }
    }
  }
  // Testigo en el modelo de la decisión 545, 8 mm por encima del labio y 1,96 mm del lado derecho del límite septal.
  // Extender el redondeo por todo el plano oblicuo cortaba también aquí la luz dilatada.
  expect(scene.classify([-19, 5, 30], cavalCaliber(DIASTOLE, true))).toMatchObject({ tissue: Tissue.Blood, vessel: 'ivcSupra' });
});

it('s0028: el tabique interauricular separa la cava y la aurícula derecha de la izquierda, también con la cava dilatada', () => {
  const { scene } = person;
  for (const at of [DIASTOLE, FILLING, SYSTOLE])
    for (const dilated of [false, true]) {
      const c = cavalCaliber(at, dilated);
      for (let z = 26; z <= 44; z += 6) {
        const right: number[][] = [],
          left: number[][] = [];
        for (let x = -40; x <= 30; x++)
          for (let y = -20; y <= 40; y++) {
            const q = scene.classify([x, y, z], c);
            if (q.tissue !== Tissue.Blood) continue;
            const chamber = regional().heartChamberOf([x, y, z], at);
            if (q.vessel?.startsWith('ivc') || (!q.vessel && chamber === 'ra')) right.push([x, y]);
            else if (!q.vessel && chamber === 'la') left.push([x, y]);
          }
        const tag = `VI ${at.lv}, z ${z}, cava ${dilated ? 'dilatada' : 'normal'}`;
        expect(Math.min(right.length, left.length), tag).toBeGreaterThan(100);
        const septum = Math.min(...right.map(([x, y]) => Math.min(...left.map(([u, v]) => Math.hypot(x - u, y - v)))));
        // La fosa oval de un adulto mide unos 2 mm y su reborde, 5 o 6.
        expect(septum, tag).toBeGreaterThanOrEqual(2);
        expect(septum, tag).toBeLessThan(9);
      }
    }
});

it('s0028: fuera del saco del TAC, el latido solo cambia miocardio, sangre, grasa y diafragma', () => {
  const { scene } = person;
  const own = new Set([Tissue.Myocardium, Tissue.Blood, Tissue.Fat, Tissue.MesentericFat, Tissue.Diaphragm]);
  let outside = 0,
    changed = 0;
  for (let x = HEART_BOX[0][0]; x < HEART_BOX[0][1]; x += 3)
    for (let y = HEART_BOX[1][0]; y < HEART_BOX[1][1]; y += 3)
      for (let z = HEART_BOX[2][0]; z < HEART_BOX[2][1]; z += 3) {
        const p: Vec3 = [x + 0.3, y + 0.2, z + 0.1];
        if (regional().s0028SourceValue(p, 'heart').d < 0) continue;
        const rest = scene.classify(p, caliber(DIASTOLE)).tissue,
          end = scene.classify(p, caliber(SYSTOLE)).tissue;
        if (rest === Tissue.Myocardium || rest === Tissue.Blood) outside += 0.027;
        if (rest === end) continue;
        changed++;
        expect([own.has(rest), own.has(end)], `${p.join(',')}: ${Tissue[rest]} → ${Tissue[end]}`).toEqual([true, true]);
      }
  expect(changed).toBeGreaterThan(50);
  // ml de corazón y vasos fuera de la máscara (el corazón sano no cabe entero en ella)
  expect(outside).toBeLessThan(90);
});

it('s0028: las valvas nacen de la pared en toda la vuelta, y la septal tricúspide, más cerca de la punta que la mitral', () => {
  const hinge = (valve: typeof MITRAL, angle: number): Vec3 =>
    along(valve.center, [valve.major, valve.size[0] * Math.cos(angle)], [cross(valve.axis, valve.major), valve.size[1] * Math.sin(angle)]);
  for (const valve of [MITRAL, TRICUSPID])
    for (let k = 0; k < 24; k++) {
      const { blood } = regional().heartRest(hinge(valve, (k * Math.PI) / 12));
      expect(blood, `${valve === MITRAL ? 'mitral' : 'tricúspide'} ${15 * k}°`).toBeGreaterThan(-1);
      expect(blood).toBeLessThan(3);
    }
  const height = (p: Vec3) => p.reduce((sum, x, i) => sum + (x - LV_BASE[i]) * LV_AXIS[i], 0);
  // La septal nace a 180° de la mayor (la anterior); en un adulto sano queda hasta 8 mm por m² más apical que la mitral.
  const step = height(hinge(TRICUSPID, Math.PI)) - height(hinge(MITRAL, 0));
  expect(step).toBeGreaterThan(3);
  expect(step).toBeLessThan(9);
});

it('s0028: cada válvula cierra su orificio en su fase y lo deja libre en la otra', () => {
  /** Fracción de las líneas paralelas al flujo, a menos de `reach` mm del centro, que no pasan de `from` a `to` solo por sangre. */
  const blocked = (valve: { center: Vec3; axis: Vec3 }, side: Vec3, reach: number, state: number, from: number, to: number) => {
    const other = cross(valve.axis, side);
    let closed = 0,
      lines = 0;
    for (let u = -reach; u <= reach; u += reach / 4)
      for (let v = -reach; v <= reach; v += reach / 4) {
        if (Math.hypot(u, v) > reach) continue;
        lines++;
        for (let h = from; h <= to; h += 0.25) {
          const p = along(valve.center, [valve.axis, h], [side, u], [other, v]);
          if (regional().heartAt(p, { lv: 0, rv: 0, valves: state }, -1)!.tissue === Tissue.Blood) continue;
          closed++;
          break;
        }
      }
    return closed / lines;
  };
  const unit = (axis: Vec3): Vec3 => {
    const s = cross(axis, LV_AXIS),
      n = Math.hypot(...s);
    return [s[0] / n, s[1] / n, s[2] / n];
  };
  for (const valve of [MITRAL, TRICUSPID]) {
    // Cerrada en la telediástole y durante la eyección: ninguna línea de 9 mm alrededor del centro pasa sin tocar una valva.
    expect(blocked(valve, valve.major, 9, 0, -2, 12)).toBe(1);
    expect(blocked(valve, valve.major, 9, -1, -2, 12)).toBe(1);
    expect(blocked(valve, valve.major, 3, 1, -2, 12)).toBe(0);
  }
  for (const valve of [AORTIC, PULMONARY]) {
    expect(blocked(valve, unit(valve.axis), 7, 0, -1, 9)).toBe(1);
    expect(blocked(valve, unit(valve.axis), 7, 1, -1, 9)).toBe(1);
    expect(blocked(valve, unit(valve.axis), 4, -1, -1, 9)).toBe(0);
  }
});

it('las válvulas siguen el latido: auriculoventriculares abiertas solo en diástole y semilunares solo en la eyección', () => {
  for (const rr of [0.5, 0.857, 1.2])
    for (const atrial of [0, 1]) {
      let previous = valvesAt(0, rr, atrial),
        opened = 0,
        ejected = 0;
      for (let tau = 0; tau < rr; tau += 0.002) {
        const v = valvesAt(tau, rr, atrial);
        expect(Math.abs(v)).toBeLessThanOrEqual(1);
        // continua: ninguna valva salta más de una décima de su recorrido en 2 ms
        expect(Math.abs(v - previous), `rr ${rr} τ ${tau.toFixed(3)}`).toBeLessThan(0.11);
        previous = v;
        opened = Math.max(opened, v);
        ejected = Math.min(ejected, v);
        if (tau > 0.03 && tau < 0.05) expect(v, 'contracción isovolumétrica').toBeCloseTo(0, 5);
      }
      expect(opened).toBeGreaterThan(0.7);
      expect(ejected).toBeLessThan(-0.95);
      // el final de un latido y el principio del siguiente coinciden
      expect(Math.abs(valvesAt(rr - 1e-6, rr, atrial) - valvesAt(0, rr, atrial)), `rr ${rr}, aurícula ${atrial}`).toBeLessThan(0.01);
    }
});

it('s0028 en sístole: la base baja hacia la punta, la pared se engruesa y la punta apenas se mueve', () => {
  const lateral = cross(LV_AXIS, [0, 0, 1]),
    n = Math.hypot(...lateral),
    side = lateral.map((x) => x / n) as Vec3;
  // Grosor de la pared del VI a media altura, a lo largo de cuatro radios.
  const thickness = (at: VentricularEmptying) => {
    let sum = 0;
    const up = cross(side, LV_AXIS);
    for (const [u, v] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      // El último tramo de pared antes de salir del corazón: un papilar en el camino no cuenta.
      let wall = 0;
      for (let r = 0; r < 50; r += 0.25) {
        const { blood, outer } = regional().heartField(along(LV_BASE, [LV_AXIS, 40], [side, u * r], [up, v * r]), at);
        if (blood < 0) {
          // al otro lado del tabique está el VD
          if (wall > 0 && regional().heartChamberOf(along(LV_BASE, [LV_AXIS, 40], [side, u * r], [up, v * r]), at) === 'rv') break;
          wall = 0;
        } else if (outer < 0) wall += 0.25;
        else break;
      }
      sum += wall / 4;
    }
    return sum;
  };
  const rest = thickness(DIASTOLE);
  expect(rest).toBeGreaterThan(5);
  // Límite sano de la pared en ecografía 2D: 10 mm en el varón (Lang y otros 2015).
  expect(rest).toBeLessThan(10);
  expect(thickness(SYSTOLE) / rest).toBeGreaterThan(1.2);
  // Grosor relativo (dos paredes libres entre el diámetro) a la altura de los bordes mitrales, donde se mide: sin remodelado, hasta 0,42.
  const edge = (sign: number, name: 'blood' | 'outer') => {
    let r = 0;
    for (let k = 0; k < 160; k++) {
      const field = regional().heartField(along(LV_BASE, [LV_AXIS, 20], [LV_SEPTAL, (sign * k) / 4]), DIASTOLE);
      if (field[name] < 0 && (name === 'outer' || sign < 0 || field.outer < -9)) r = k / 4;
    }
    return r;
  };
  const free = edge(-1, 'outer') - edge(-1, 'blood'),
    cavity = edge(-1, 'blood') + edge(1, 'blood');
  expect((2 * free) / cavity, `pared ${free}, cavidad ${cavity}`).toBeLessThan(0.43);
  // El punto del reposo que ocupa el anillo en telesístole estaba 8–18 mm más hacia la base (MAPSE de un adulto sano, 10–15 mm).
  const shift = (h: number) => {
    const p = along(LV_BASE, [LV_AXIS, h]),
      q = regional().heartMaterial(p, SYSTOLE);
    return -(q[0] - p[0]) * LV_AXIS[0] - (q[1] - p[1]) * LV_AXIS[1] - (q[2] - p[2]) * LV_AXIS[2];
  };
  expect(shift(10)).toBeGreaterThan(8);
  expect(shift(10)).toBeLessThan(18);
  expect(Math.abs(shift(75))).toBeLessThan(5);
});

it('la ventana del corazón de s0028 muestra las cuatro cámaras con las dos válvulas entre ellas, bien apoyada', () => {
  const { scene, anatomy, sample } = person;
  const pose = S0028_POINTS.find((p) => p.id === 'heart4c')!;
  const contact = probeContact({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso);
  anatomy.setProbeCompression(contact);
  for (let i = -4; i <= 4; i++) expect(contactCoupling(contact, (CONVEX_C35.halfSector * i) / 4.2)).toBeGreaterThan(0.9);
  const cm2 = { lv: 0, rv: 0, la: 0, ra: 0 };
  let valve = 0;
  for (let i = 0; i < 161; i++) {
    const theta = CONVEX_C35.halfSector * (-1 + i / 80);
    for (let r = 20; r < 165; r += 1) {
      const world = pointOnLine(contact.frame, CONVEX_C35, theta, r);
      const m = anatomy.deformation.toMaterial(world, sample.resp);
      const area = ((CONVEX_C35.curvatureRadius + r) * CONVEX_C35.halfSector) / 80 / 100;
      const chamber = regional().heartChamberOf(m, DIASTOLE);
      if (chamber) cm2[chamber] += area;
      if (chamber && regional().heartAt(m, DIASTOLE, -1)?.tissue === Tissue.Myocardium) valve += area;
    }
  }
  const tag = JSON.stringify({ ...cm2, valve });
  for (const [id, least] of [
    ['lv', 15],
    ['rv', 8],
    ['la', 7],
    ['ra', 7],
  ] as const)
    expect(cm2[id], `${id} ${tag}`).toBeGreaterThan(least);
  expect(valve, tag).toBeGreaterThan(0.3);
  anatomy.setProbeCompression(null);
});

it('s0028: el mapa del corte nombra cada cámara en su instante del latido, no en telediástole', async () => {
  vi.stubGlobal('self', {});
  const { createCutMapWorker } = await import('../ui/cutMapWorker');
  const { scene, anatomy, sample } = person;
  const pose = S0028_POINTS.find((p) => p.id === 'heart4c')!;
  const contact = probeContact({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso);
  const maps: CutMapResponse[] = [];
  const receive = createCutMapWorker(
    (message) => {
      if (message.type === 'error') throw new Error(message.message);
      if (message.type === 'map') maps.push(message);
    },
    () => Promise.resolve(scene.person),
  );
  const { assetKey, identity } = scene.person;
  await receive({ type: 'init', epoch: 1, assetKey, identity, id: 1, patient: NORMAL_ADULT });
  const width = 48,
    height = 48,
    depthMm = 150;
  for (const ventricles of [DIASTOLE, SYSTOLE])
    await receive({
      type: 'map',
      epoch: 1,
      assetKey,
      id: 2,
      frame: contact.frame,
      transducer: CONVEX_C35,
      compression: contact,
      depthMm,
      sample: { ...sample, ventricles },
      width,
      height,
    });
  anatomy.setProbeCompression(contact);
  const directions = cutMapDirections(contact.frame, CONVEX_C35, width);
  for (const [k, at] of [DIASTOLE, SYSTOLE].entries()) {
    let named = 0;
    for (let i = 0; i < width * height; i++) {
      if (maps[k].tissue[i] !== Number(Tissue.Blood) || maps[k].vessel[i] >= 0) continue;
      const r = CONVEX_C35.curvatureRadius + (depthMm * (Math.floor(i / width) + 0.5)) / height,
        m = anatomy.deformation.toMaterial(cutMapPoint(contact.frame.curvatureCenter, directions[i % width], r), sample.resp),
        chamber = regional().heartChamberOf(m, at);
      expect(maps[k].vessel[i], m.join()).toBe(chamber ? -2 - HEART_CHAMBER_IDS.indexOf(chamber) : -1);
      if (chamber) named++;
    }
    expect(named).toBeGreaterThan(200);
  }
  anatomy.setProbeCompression(null);
});

it('s0028: las caras del corazón dan en la CPU la normal que dibuja la GPU', () => {
  const { scene } = person;
  let faces = 0;
  for (let x = -20; x < 70; x += 4)
    for (let y = -10; y < 60; y += 4)
      for (let z = -10; z < 70; z += 4) {
        const m: Vec3 = [x, y, z],
          c = scene.classify(m, caliber(DIASTOLE));
        if (c.vesselHit || ![Interface.Pericardium, Interface.VeinLumen, Interface.ArteryLumen].includes(c.interface)) continue;
        const face = scene.faceGradient(m, caliber(DIASTOLE))!,
          { normal } = regional().heartAt(m, DIASTOLE, -1)!;
        const cosine = face.normal.reduce((sum, v, i) => sum + v * normal[i], 0) / Math.hypot(...normal);
        expect(cosine, m.join()).toBeCloseTo(1, 6);
        faces++;
      }
  expect(faces).toBeGreaterThan(100);
});
