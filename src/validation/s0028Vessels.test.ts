import { beforeAll, expect, it } from 'vitest';
import { MAX_NODES, MAX_TUBE_SEGMENTS } from '../anatomy/gpu/anatomy.glsl';
import { gallbladderPearSdf } from '../anatomy/organs/gallbladder';
import { S0028_KIDNEY_FRAMES } from '../anatomy/people/s0028/cpu';
import { S0028_GALLBLADDER } from '../anatomy/people/s0028/gallbladder';
import { layVein, liftPedicle, S0028_TUBE_SEGMENTS } from '../anatomy/people/s0028/vessels';
import { S0028_HEPATIC_BRANCHES, S0028_PORTAL_BRANCHES, S0028_TRUNKS } from '../anatomy/s0028TrunksData';
import { SCENE_TUBE_CAPACITY } from '../anatomy/tubeCapacity';
import { tubeQuery } from '../anatomy/primitives';
import { buildVesselTree, wallThicknessMm } from '../anatomy/vesselTree';
import { S0028_POINTS } from '../app/startPoints';
import { NORMAL_ADULT } from '../cases';
import type { Vec3 } from '../core/vec3';
import { portalFlowShares } from '../physiology/vessels';
import { probeContact } from '../probe/contact';
import { CONVEX_C35, probeFrame } from '../probe/probe';
import witnesses from './fixtures/s0028-trunk-witnesses.json';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import { AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';
import { fixturePerson } from './support/legacyPerson/state';

let scene: AnatomyScene, foreign: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
  // Control: la misma persona con los troncos de la otra (sin los ganchos de las decisiones 345 y 354).
  const person = fixturePerson();
  foreign = new AnatomyScene(NORMAL_ADULT, undefined, {
    ...person,
    cpu: { ...person.cpu, curveVessels: undefined, smoothVessels: undefined },
  });
}, 60_000);
const mothers = (s: AnatomyScene) => s.vessels.filter((v) => v.flowFactor === undefined);
const axis = (s: AnatomyScene, id: string) => s.vesselById.get(id as never)!.tube.nodes;
const PORTAL = ['pvTrunk', 'pvRight', 'pvLeft', 'portalSplenic', 'portalSmv'];
const HEPATIC = [
  'hvRight',
  'hvRightAnterior',
  'hvRightPosterior',
  'hvMiddle',
  'hvMiddleTributary',
  'hvLeft',
  'hvLeftTributary',
  'hvCommonTrunk',
];
const inside = (s: AnatomyScene, points: number[][], ids: readonly string[]) =>
  points.filter((p) => ids.includes(s.classify(p as Vec3, BASELINE_CALIBER).vessel ?? '')).length / points.length;
/**
 * Posición de un punto del TAC en la escena: el pedículo portal avanza sobre la cava (decisión 529) y las suprahepáticas se tienden
 * en el plano de su ventana (decisiones 530 y 547); lo demás no se mueve.
 */
const placed = (id: string, p: readonly number[]): Vec3 => {
  const n = { p: [p[0], p[1], p[2]] as Vec3, r: 0 };
  return (/^hv/.test(id) ? layVein(id, n) : /^(ivc|renal)/.test(id) ? n : liftPedicle(n)).p;
};
/** Distancia de un punto a una poligonal, sin usar el lector de la aplicación. */
function maxTurnDeg(nodes: readonly { p: Vec3 }[]): number {
  let max = 0;
  for (let i = 1; i + 1 < nodes.length; i++) {
    const a = nodes[i].p.map((x, k) => x - nodes[i - 1].p[k]),
      b = nodes[i + 1].p.map((x, k) => x - nodes[i].p[k]);
    const cosine = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b));
    max = Math.max(max, (Math.acos(Math.min(1, Math.max(-1, cosine))) * 180) / Math.PI);
  }
  return max;
}
function toAxis(nodes: readonly { p: Vec3 }[], q: Vec3): number {
  let best = Infinity;
  for (let i = 0; i + 1 < nodes.length; i++) {
    const a = nodes[i].p,
      ab = nodes[i + 1].p.map((x, k) => x - a[k]),
      t = Math.min(1, Math.max(0, ab.reduce((sum, x, k) => sum + x * (q[k] - a[k]), 0) / ab.reduce((sum, x) => sum + x * x, 0)));
    best = Math.min(best, Math.hypot(...ab.map((x, k) => a[k] + t * x - q[k])));
  }
  return best;
}

/** Madres portales que su rama continúa (decisión 385): terminan donde esta nace. */
const CONTINUED: Partial<Record<string, keyof typeof S0028_TRUNKS>> = { pvRight: 'pvRightAnterior' };
/**
 * Nodos medidos junto a una unión que ceden a la curva idealizada (decisión 568): el tronco sale en curva de la confluencia, las ramas
 * de la derecha se abren en curva y la media llega recta al tronco común. Cada uno, con lo que puede apartarse del eje (mm); los demás,
 * menos de 0,5.
 */
const ROUNDED: Partial<Record<string, Readonly<Record<number, number>>>> = {
  pvTrunk: { 1: 1 },
  pvRightAnterior: { 1: 2 },
  pvRightPosterior: { 1: 3.5, 2: 3 },
  hvMiddle: { 6: 4, 7: 4 },
};
/** Las ramas propias de los dos ejes que esa curva mueve nacen sobre su madre, a menos de 5 mm de su origen medido. */
const expectRoot = (mother: string, root: Vec3, measured: readonly number[]) => {
  const at = placed(mother, measured);
  if (!['pvRightPosterior', 'hvMiddle'].includes(mother)) return expect(root).toEqual(at);
  expect(Math.hypot(...root.map((x, k) => x - at[k])), mother).toBeLessThan(5);
  expect(toAxis(axis(scene, mother), root), mother).toBeLessThan(1);
};

it('los troncos de s0028 son los de sus máscaras, en el sentido del flujo y dentro de los techos del tubo', () => {
  const reference = buildVesselTree(scene.kidneyRight, scene.kidneyLeft, true).vessels;
  for (const [id, [refRadius, nodes]] of Object.entries(S0028_TRUNKS)) {
    const v = scene.vesselById.get(id as never)!,
      drawn = v.tube.nodes,
      radii = nodes.map((n) => n[3]);
    // El eje dibujado es la curva que pasa por los nodos medidos (decisión 354): mismos extremos, cada nodo medido sobre él, sin
    // esquinas a la vista y dentro del techo de tramos de esta persona.
    // Una madre que su rama continúa termina donde esta nace (decisión 385): la porta derecha pierde los 2,5 mm que sobrepasaban
    // el origen de su rama anterior.
    const continued = CONTINUED[id],
      end = continued ? S0028_TRUNKS[continued][1][0] : nodes.at(-1)!,
      // La suprahepática izquierda acaba sobre el eje del tronco común, no en su origen (decisión 548): se comprueba más abajo.
      joinsTrunk = id === 'hvLeft',
      measured = continued || joinsTrunk ? nodes.slice(0, -1) : nodes;
    expect(drawn[0].p, id).toEqual(placed(id, nodes[0]));
    if (!joinsTrunk) expect(drawn.at(-1)!.p, id).toEqual(placed(id, end));
    measured.forEach((n, i) => expect(toAxis(drawn, placed(id, n)), `${id} ${i}`).toBeLessThan(ROUNDED[id]?.[i] ?? 0.5));
    expect(drawn.length - 1, id).toBeLessThanOrEqual(S0028_TUBE_SEGMENTS);
    expect(maxTurnDeg(drawn), id).toBeLessThan(12);
    // Nunca más quebrado que los nodos medidos, salvo donde ya eran casi rectos (el reparto deja uniones de hasta 8°–9°).
    expect(maxTurnDeg(drawn), id).toBeLessThanOrEqual(Math.max(9, maxTurnDeg(nodes.map((n) => ({ p: placed(id, n) })))) + 1e-9);
    // El radio es el medido (lineal entre sus nodos), salvo en las madres hepáticas y portales que la escena afila en su punta
    // (decisión 87).
    // Las suprahepáticas, además, se abren hacia su desembocadura (decisión 365): hasta 4 mm de radio las tres principales y el
    // tronco común, y ninguna se estrecha en el sentido del flujo.
    for (const n of drawn) expect(n.r, id).toBeLessThanOrEqual(Math.max(...radii, id.startsWith('hv') ? 4 : 0) + 1e-9);
    if (id.startsWith('hv')) {
      // Con 0,2 mm de holgura sobre el máximo anterior: el final de una tributaria no pasa del calibre de la vena que la recibe
      // (uniones sin nudo, decisión 358). Antes de la 365 la derecha perdía 0,8 mm de radio antes de la cava.
      for (let k = 1, widest = drawn[0].r; k < drawn.length; widest = Math.max(widest, drawn[k++].r))
        expect(drawn[k].r, `${id} ${k}`).toBeGreaterThanOrEqual(widest - 0.2);
      if (['hvRight', 'hvMiddle', 'hvLeft', 'hvCommonTrunk'].includes(id)) expect(drawn.at(-1)!.r, id).toBeGreaterThanOrEqual(4 - 1e-9);
    }
    if (!HEPATIC.includes(id) && !id.startsWith('pv')) {
      for (const n of drawn) {
        const minRadius = id === 'ivcInfra' && n.p[2] > 5 ? 8.5 : Math.min(...radii);
        expect(n.r, id).toBeGreaterThanOrEqual(minRadius - 1e-9);
      }
      expect(drawn[0].r, id).toBe(radii[0]);
      if (id === 'ivcInfra') {
        // La entrada torácica se solapa con el extremo del eje abdominal del TAC (603).
        const mouth = drawn.at(-1)!;
        const inlet = axis(scene, 'ivcSupra')[0];
        expect(mouth.p[2]).toBeGreaterThan(5);
        expect(mouth.r).toBe(8.5);
        expect(inlet.r).toBe(7);
        expect(inlet.p[2]).toBeGreaterThan(mouth.p[2]);
        expect(tubeQuery(mouth.p, scene.vesselById.get('ivcSupra')!.tube).d).toBeLessThan(0);
        expect(tubeQuery(inlet.p, v.tube).d).toBeLessThan(0);
      } else expect(drawn.at(-1)!.r, id).toBe(radii.at(-1));
    }
    // El área de flujo es la medida, salvo en las suprahepáticas y la porta derecha: la de referencia del adulto (decisiones 392 y 551).
    expect(v.refRadius, id).toBe(
      id.startsWith('hv') || id === 'pvRight' ? reference.find((r) => r.id === id && r.flowFactor === undefined)!.refRadius : refRadius,
    );
  }
  // Una sola máscara portal: la esplénica muere donde nace el tronco, y de su final nacen las dos ramas.
  expect(axis(scene, 'portalSplenic').at(-1)!.p).toEqual(axis(scene, 'pvTrunk')[0].p);
  expect(axis(scene, 'pvRight')[0].p).toEqual(axis(scene, 'pvTrunk').at(-1)!.p);
  expect(axis(scene, 'pvLeft')[0].p).toEqual(axis(scene, 'pvTrunk').at(-1)!.p);
  // Las suprahepáticas drenan hacia la cava: la media muere donde nace el tronco común; la izquierda, 7 mm más allá y sobre su
  // eje (decisión 548); el tronco y la derecha, en la luz de la cava; las ramas de la derecha y la tributaria de la media, sobre el eje de su tronco.
  expect(axis(scene, 'hvMiddle').at(-1)!.p).toEqual(axis(scene, 'hvCommonTrunk')[0].p);
  const leftEnd = axis(scene, 'hvLeft').at(-1)!.p,
    trunk = axis(scene, 'hvCommonTrunk');
  expect(toAxis(trunk, leftEnd)).toBeLessThan(0.5);
  expect(Math.hypot(...leftEnd.map((x, i) => x - trunk[0].p[i]))).toBeCloseTo(7, 0);
  for (const id of ['hvRight', 'hvCommonTrunk']) expect(toAxis(axis(scene, 'ivcInfra'), axis(scene, id).at(-1)!.p), id).toBeLessThan(3);
  for (const [child, parent] of [
    ['hvRightAnterior', 'hvRight'],
    ['hvRightPosterior', 'hvRight'],
    ['hvMiddleTributary', 'hvMiddle'],
  ])
    expect(toAxis(axis(scene, parent), axis(scene, child).at(-1)!.p), child).toBeLessThan(1);
  // La aorta baja; la porta entra en el hígado hacia la derecha del paciente (x menor).
  expect(axis(scene, 'aorta')[0].p[2]).toBeGreaterThan(axis(scene, 'aorta').at(-1)!.p[2]);
  expect(axis(scene, 'pvTrunk')[0].p[0]).toBeGreaterThan(axis(scene, 'pvTrunk').at(-1)!.p[0]);
  expect(Math.max(...scene.vessels.map((v) => v.tube.nodes.length))).toBeLessThanOrEqual(S0028_TUBE_SEGMENTS + 1);
  // La otra persona conserva sus tramos rectos y su techo.
  expect(Math.max(...foreign.vessels.map((v) => v.tube.nodes.length))).toBeLessThanOrEqual(MAX_TUBE_SEGMENTS + 1);
  expect(scene.vessels.length + scene.ducts.length).toBeLessThanOrEqual(SCENE_TUBE_CAPACITY);
  expect([...scene.vessels, ...scene.ducts].reduce((n, v) => n + v.tube.nodes.length, 0)).toBeLessThanOrEqual(MAX_NODES);
});

it('las catorce ramas nacen dentro de la luz de origen, también cuando nacen de otra rama (606)', () => {
  const own = scene.vessels.filter((v) => v.flowFactor !== undefined && v.tube.nodes.length > 2 && v.id.startsWith('pv'));
  // Topología del esqueleto del TAC. Los números son índices de otras ramas de la misma tabla.
  const source = [
    'pvLeftLateral',
    'pvLeft',
    1,
    'pvLeft',
    'pvLeftMedial',
    'pvRightPosterior',
    'pvRightPosterior',
    'pvRightAnterior',
    7,
    7,
    'pvRightAnterior',
    'pvRightAnterior',
    'pvRightAnterior',
    'pvRightPosterior',
  ] as const;
  expect(own).toHaveLength(source.length);
  source.forEach((parent, i) => {
    const tube = (typeof parent === 'number' ? own[parent] : scene.vesselById.get(parent)!).tube;
    const nodes = own[i].tube.nodes,
      root = nodes[0];
    const [id, measured] = S0028_PORTAL_BRANCHES[i];
    const at = placed(id, measured[0]);
    const offset = toAxis(tube.nodes, at);
    if (id === 'pvRightPosterior' || offset <= 1) expectRoot(id, root.p, measured[0]);
    else {
      // Proyección mínima sobre la madre correcta. La décima sigue a la octava, también corregida.
      expect(offset).toBeLessThan(i === 9 ? 5.4 : 4.3);
      expect(Math.hypot(...root.p.map((x, k) => x - at[k]))).toBeCloseTo(offset, 6);
      expect(root.r).toBeLessThanOrEqual(tubeQuery(root.p, { ...tube, shape: undefined }).r + 1e-6);
    }
    expect(toAxis(tube.nodes, root.p), String(i)).toBeLessThan(1);
    expect(tubeQuery(root.p, tube).d).toBeLessThan(0);
    for (const [j, n] of nodes.entries()) {
      if (j) expect(n.p).toEqual(placed(id, measured[j]));
      expect(n.r).toBeGreaterThan(0);
      expect(n.r).toBeLessThanOrEqual(root.r);
    }
  });
});

it('las ramas portales son las de su TAC: cuatro de segundo orden que nacen de su tronco y catorce más que cuelgan de ellas', () => {
  // Decisión 357: antes eran las de la otra persona, arrastradas a los troncos de s0028.
  for (const [child, parent] of [
    ['pvRightAnterior', 'pvRight'],
    ['pvRightPosterior', 'pvRight'],
    ['pvLeftLateral', 'pvLeft'],
    ['pvLeftMedial', 'pvLeft'],
  ]) {
    const nodes = axis(scene, child);
    expect(toAxis(axis(scene, parent), nodes[0].p), child).toBeLessThan(1);
    // Largas, y cada vez más finas hacia la periferia.
    expect(nodes.at(-1)!.r, child).toBeLessThan(nodes[0].r);
    // (el ajuste de radios por mínimos cuadrados deja como mucho una décima de subida entre nodos; el primero es la unión, que
    // no pasa del radio de su tronco allí: decisión 358)
    for (let i = 2; i < nodes.length; i++) expect(nodes[i].r, child).toBeLessThanOrEqual(nodes[i - 1].r + 0.15);
    expect(Math.hypot(...nodes[0].p.map((v, k) => v - nodes.at(-1)!.p[k])), child).toBeGreaterThan(45);
  }
  const own = scene.vessels.filter((v) => v.flowFactor !== undefined && v.tube.nodes.length > 2 && v.id.startsWith('pv'));
  expect(own).toHaveLength(S0028_PORTAL_BRANCHES.length);
  expect(S0028_PORTAL_BRANCHES.length).toBeGreaterThanOrEqual(12);
  own.forEach((v, i) => {
    const [mother, nodes] = S0028_PORTAL_BRANCHES[i];
    expect(v.id).toBe(mother);
    // Comparten la pared periportal de su madre, más fina, y su punta se apaga sin bola.
    expect(v.wallTissue).toBe(scene.vesselById.get(mother)!.wallTissue);
    expect(v.tube.nodes.at(-1)!.r).toBeLessThan(1);
    // Su punta está dentro del hígado de esta persona (el origen puede estar en el hilio, fuera del parénquima).
    expect(scene.person.cpu.regional!.s0028SourceValue(nodes.at(-1)!.slice(0, 3) as unknown as Vec3, 'liver').d).toBeLessThan(2);
  });
  // Y siguen cabiendo ramas procedurales de tercer orden en los tubos que quedan.
  expect(
    scene.vessels.filter((v) => v.flowFactor !== undefined && v.tube.nodes.length === 2 && v.id.startsWith('pv')).length,
  ).toBeGreaterThan(10);
});

it('las tributarias suprahepáticas de su TAC drenan en su vena, sin nudo en la unión, y todas las madres conservan ramas', () => {
  // Decisión 358: cinco tributarias medidas, de la punta a la unión.
  const own = scene.vessels.filter((v) => v.flowFactor !== undefined && v.tube.nodes.length > 2 && v.id.startsWith('hv'));
  expect(own).toHaveLength(S0028_HEPATIC_BRANCHES.length);
  expect(S0028_HEPATIC_BRANCHES.length).toBeGreaterThanOrEqual(5);
  own.forEach((v, i) => {
    const [mother, nodes] = S0028_HEPATIC_BRANCHES[i],
      drawn = v.tube.nodes;
    expect(v.id).toBe(mother);
    // La punta se apaga y la unión cae sobre el eje de su vena, con un radio que no pasa del de esa vena allí.
    expect(drawn[0].r).toBeLessThan(1);
    expect(toAxis(axis(scene, mother), drawn.at(-1)!.p), mother).toBeLessThan(2.5);
    expect(drawn.at(-1)!.r, mother).toBeLessThanOrEqual(Math.max(...axis(scene, mother).map((n) => n.r)) + 1e-9);
    expectRoot(mother, drawn.at(-1)!.p, nodes.at(-1)!);
  });
  // Ninguna vena con nombre desemboca más gruesa que la luz que la recibe (antes: 3,9 mm sobre un tramo de 2,8).
  for (const [child, parent] of [
    ['hvRightAnterior', 'hvRight'],
    ['hvRightPosterior', 'hvRight'],
    ['hvMiddleTributary', 'hvMiddle'],
  ]) {
    const end = axis(scene, child).at(-1)!,
      near = axis(scene, parent).reduce((a, b) =>
        Math.hypot(...b.p.map((x, k) => x - end.p[k])) < Math.hypot(...a.p.map((x, k) => x - end.p[k])) ? b : a,
      );
    expect(end.r, child).toBeLessThanOrEqual(near.r + 0.5);
  }
  // Con las ramas propias ocupando tubos, el tope por madre deja ramas procedurales a las once, también a la izquierda.
  for (const id of [
    'pvRightAnterior',
    'pvRightPosterior',
    'pvLeftLateral',
    'pvLeftMedial',
    'hvRightAnterior',
    'hvRightPosterior',
    'hvMiddleTributary',
    'hvLeftTributary',
    'hvRight',
    'hvMiddle',
    'hvLeft',
  ])
    expect(scene.vessels.filter((v) => v.id === id && v.flowFactor !== undefined).length, id).toBeGreaterThanOrEqual(2);
  expect(
    scene.vessels.filter((v) => v.id === 'hvLeft' && v.flowFactor !== undefined && v.tube.nodes.length === 2).length,
  ).toBeGreaterThanOrEqual(3);
});

it('los testigos del TAC caen en la luz del vaso; con los troncos de la otra persona, no', () => {
  // Testigos: vóxeles de la máscara a más de 2,2 mm (porta) o 3 mm (aorta) de su borde. El tubo es circular, con el radio inscrito:
  // el 15 % portal que queda fuera (13 % antes de la decisión 568, que iguala el calibre del tronco) está donde la máscara es más ancha
  // que el tubo: la confluencia, el tercio medio del tronco, el origen de la rama posterior y la porción umbilical.
  expect(
    inside(
      scene,
      witnesses.portal.map((p) => placed('pvTrunk', p)),
      PORTAL,
    ),
  ).toBeGreaterThan(0.85);
  expect(inside(scene, witnesses.aorta, ['aorta'])).toBeGreaterThan(0.95);
  expect(inside(foreign, witnesses.portal, PORTAL)).toBeLessThan(0.25);
  expect(inside(foreign, witnesses.aorta, ['aorta'])).toBeLessThan(0.6);
  // Suprahepáticas (decisión 349): vóxeles realzados del hígado, fuera de la porta, junto al esqueleto que el candidato P5 conecta
  // a la cava. El 16 % que queda fuera está a 2,5–5 mm del eje: borde de la luz y ramas que el tubo no modela. Las venas de la
  // otra persona no pasaban por casi ninguno.
  // Cada testigo se busca donde está o donde lo lleva la vena que se tendió en su plano (decisión 530).
  const laid = (p: number[]) => [p, placed('hvMiddle', p), placed('hvRight', p)].some((q) => inside(scene, [q], HEPATIC));
  expect(witnesses.hepatic.filter(laid).length / witnesses.hepatic.length).toBeGreaterThan(0.75);
  expect(inside(foreign, witnesses.hepatic, HEPATIC)).toBeLessThan(0.1);
});

it('solo se mueven los troncos y los vasos que nacían de ellos; cada uno sigue tocando a su tronco', () => {
  const moved = mothers(scene)
    .filter((v) => JSON.stringify(v.tube.nodes) !== JSON.stringify(foreign.vesselById.get(v.id)!.tube.nodes))
    .map((v) => v.id);
  const followers = {
    ivcSupra: 'ivcInfra',
    renalVeinRight: 'ivcInfra',
    renalVeinLeft: 'ivcInfra',
    iliacVeinRight: 'ivcInfra',
    iliacVeinLeft: 'ivcInfra',
    hvLeftTributary: 'hvLeft',
    portalSmv: 'pvTrunk',
    celiacTrunk: 'aorta',
    sma: 'aorta',
    ima: 'aorta',
    renalArteryRight: 'aorta',
    renalArteryLeft: 'aorta',
    iliacArteryRight: 'aorta',
    iliacArteryLeft: 'aorta',
  };
  // Además de los troncos y sus seguidores: la esplénica (acompaña a su vena) y las dos hepáticas, retrazadas (decisión 354).
  // La gástrica izquierda avanza con el tronco celíaco del que nace (decisión 529).
  const rerouted = ['splenicArtery', 'commonHepaticArtery', 'hepaticArtery', 'leftGastricArtery'];
  // La interlobar conserva la trayectoria cortical. Su último nodo sigue al hilio venoso.
  expect([...moved].sort()).toEqual([...Object.keys(S0028_TRUNKS), ...Object.keys(followers), ...rerouted, 'interlobarVeinLeft'].sort());
  const vein = axis(scene, 'interlobarVeinLeft');
  expect(vein.slice(0, -1)).toEqual(axis(foreign, 'interlobarVeinLeft').slice(0, -1));
  expect(vein.at(-1)!.p).toEqual(axis(scene, 'renalVeinLeft')[0].p);
  // La arteria esplénica, sin máscara, acompaña a la vena esplénica de la persona desde su origen celíaco (decisión 350).
  const artery = axis(scene, 'splenicArtery');
  expect(artery[0].p).toEqual(placed('splenicArtery', axis(foreign, 'splenicArtery')[0].p));
  // Su eje es una curva (decisión 354): sale del tronco celíaco, alcanza la vena y desde ahí no se separa de ella.
  const reach = artery.findIndex((n) => toAxis(axis(scene, 'portalSplenic'), n.p) < 6);
  expect(reach).toBeGreaterThan(0);
  expect(reach).toBeLessThan(artery.length / 2);
  for (const n of artery.slice(reach)) expect(toAxis(axis(scene, 'portalSplenic'), n.p)).toBeLessThan(6);
  const foreignRadii = axis(foreign, 'splenicArtery').map((n) => n.r);
  for (const n of artery) expect(n.r).toBeLessThanOrEqual(Math.max(...foreignRadii));
  for (const n of artery) expect(n.r).toBeGreaterThanOrEqual(Math.min(...foreignRadii));
  for (const [id, parent] of Object.entries(followers)) {
    const nodes = axis(scene, id),
      // La vena renal nace en el nodo del hilio, sin el del seno (decisión 389).
      old = id.startsWith('renalVein') ? axis(foreign, id).slice(1) : axis(foreign, id),
      // Las venas mueren en su tronco y las arterias y ramas portales nacen de él: el extremo unido es el más cercano.
      end = toAxis(axis(scene, parent), nodes[0].p) < toAxis(axis(scene, parent), nodes.at(-1)!.p) ? 0 : nodes.length - 1,
      far = nodes.length - 1 - end;
    // El extremo que tocaba al tronco lo sigue tocando; el otro no se ha movido
    expect(toAxis(axis(scene, parent), nodes[end].p), id).toBeLessThan(3);
    // (la mesentérica superior es la del propio TAC, entera: decisión 354).
    // La vena renal empieza en su nodo del hilio, que el desplazamiento de su cava ya movía un poco (0,7 mm la derecha).
    if (id.startsWith('renalVein'))
      expect(Math.hypot(...nodes[far].p.map((x, k) => x - old[far ? old.length - 1 : 0].p[k])), id).toBeLessThan(1.5);
    else if (id !== 'portalSmv') expect(nodes[far].p, id).toEqual(placed(id, old[far ? old.length - 1 : 0].p));
    // Los radios son los suyos: iguales nodo a nodo, o lineales entre ellos si su eje se dibuja como curva. Los tres vasos
    // retrazados (decisión 354) llevan los de su tabla, dentro del calibre de su clase.
    if (['portalSmv', 'sma', 'renalArteryRight'].includes(id)) for (const n of nodes) expect(n.r > 1.9 && n.r <= 5, id).toBe(true);
    else if (id === 'ivcSupra') {
      // Solo se afila la entrada. El hiato y la porción auricular conservan todos sus radios.
      expect(nodes.map((n) => n.r)).toEqual([7, ...old.slice(1).map((n) => n.r)]);
    } else if (nodes.length === old.length)
      expect(
        nodes.map((n) => n.r),
        id,
      ).toEqual(old.map((n) => n.r));
    else {
      expect([nodes[0].r, nodes.at(-1)!.r], id).toEqual([old[0].r, old.at(-1)!.r]);
      for (const n of nodes)
        expect(Math.min(...old.map((o) => o.r)) <= n.r + 1e-9 && n.r <= Math.max(...old.map((o) => o.r)) + 1e-9, id).toBe(true);
    }
  }
  // Lo demás no se mueve: la lista exacta de arriba ya lo exige.
  expect(axis(scene, 'leftGastricArtery')[0].p).toEqual(axis(scene, 'celiacTrunk').at(-1)!.p);
  // La hepática común sigue naciendo del tronco celíaco y la propia continúa donde aquella acaba; termina junto a la rama
  // anterior de la porta derecha, con la que entra en el hígado (decisión 409), no en el destino de la otra persona.
  expect(axis(scene, 'commonHepaticArtery')[0].p).toEqual(axis(scene, 'celiacTrunk').at(-1)!.p);
  expect(axis(scene, 'hepaticArtery')[0].p).toEqual(axis(scene, 'commonHepaticArtery').at(-1)!.p);
  expect(toAxis(axis(scene, 'pvRightAnterior'), axis(scene, 'hepaticArtery').at(-1)!.p)).toBeLessThan(8);
});

it('las ramas hepáticas, fijadas con su poda, caben enteras en el hígado ideal (decisión 560)', () => {
  const branches = scene.vessels.filter((v) => v.flowFactor !== undefined && /^[ph]v/.test(v.id));
  expect(branches).toHaveLength(72);
  for (const { id, tube } of branches) {
    const [a, b] = tube.nodes;
    for (let t = 0; t <= 1; t += 1 / 64) {
      const p = a.p.map((v, i) => v + (b.p[i] - v) * t) as Vec3;
      expect(s0028SourceValue(p, 'liver').d + a.r + (b.r - a.r) * t, `${id} ${p.join()}`).toBeLessThan(0);
    }
  }
});

it('la vía biliar de s0028 no atraviesa la luz del duodeno y su cístico nace en su vesícula (decisión 384)', () => {
  // Oráculo propio: las máscaras del tubo digestivo y de la vesícula de la fuente, leídas aquí sobre el eje de cada conducto.
  const duct = (s: AnatomyScene, id: string) => s.ducts.find((d) => d.id === id)!.tube.nodes;
  const insideGutMm = (nodes: readonly { p: Vec3 }[]) => {
    let mm = 0;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const length = Math.hypot(...nodes[i + 1].p.map((v, a) => v - nodes[i].p[a]));
      for (let s = 0; s < length; s += 0.5) {
        const p = nodes[i].p.map((v, a) => v + ((nodes[i + 1].p[a] - v) * s) / length) as Vec3;
        if (s0028SourceValue(p, 'digestiveTract').d < -1) mm += 0.5;
      }
    }
    return mm;
  };
  // Control: la misma persona con la vía biliar de referencia, sin el gancho de la decisión.
  const person = fixturePerson();
  const before = new AnatomyScene(NORMAL_ADULT, undefined, { ...person, cpu: { ...person.cpu, placeDucts: undefined } });
  // Medido el 14-11-2026: el colédoco recorría 26,5 mm por dentro del duodeno y ahora 2,5 (roza el bulbo); el cístico, 0.
  expect(insideGutMm(duct(before, 'cbd'))).toBeGreaterThan(20);
  expect(insideGutMm(duct(scene, 'cbd'))).toBeLessThan(4);
  expect(insideGutMm(duct(scene, 'cysticDuct'))).toBe(0);
  // El cístico nace dentro de la vesícula de esta persona (antes, a más de 10 mm de la del TAC) y termina sobre el eje del
  // colédoco. Su vesícula es la pera en ayunas desde la decisión 413.
  expect(gallbladderPearSdf(duct(scene, 'cysticDuct')[0].p, S0028_GALLBLADDER)).toBeLessThanOrEqual(0);
  expect(s0028SourceValue(duct(before, 'cysticDuct')[0].p, 'gallbladder').d).toBeGreaterThan(10);
  const end = duct(scene, 'cysticDuct').at(-1)!.p,
    cbd = duct(scene, 'cbd');
  let gap = Infinity;
  for (let i = 0; i + 1 < cbd.length; i++)
    for (let t = 0; t <= 1; t += 0.01)
      gap = Math.min(gap, Math.hypot(...end.map((v, a) => v - (cbd[i].p[a] + (cbd[i + 1].p[a] - cbd[i].p[a]) * t))));
  expect(gap).toBeLessThan(0.5);
  // Los hepáticos derecho e izquierdo nacen donde acaba el colédoco: la confluencia biliar (decisión 409).
  for (const id of ['rightHepaticDuct', 'leftHepaticDuct']) expect(duct(scene, id)[0].p).toEqual(cbd.at(-1)!.p);
});

it('tríada portal de s0028: eje largo del colédoco y trayecto arterial más breve entre él y la porta', () => {
  // Oráculo propio: distancias de pared calculadas aquí sobre los ejes (muestras cada 0,5 mm), sin el lector de la aplicación.
  const tubes = [...mothers(scene), ...scene.ducts];
  const tube = (id: string) => tubes.find((t) => t.id === id)!;
  const wall = (t: (typeof tubes)[number], r: number) => ('wallTissue' in t ? wallThicknessMm(t, r) : t.wallMm);
  const samples = (id: string) =>
    tube(id).tube.nodes.flatMap((a, i, ns) => {
      if (!i) return [];
      const b = ns[i - 1],
        n = Math.max(1, Math.ceil(Math.hypot(...a.p.map((v, k) => v - b.p[k])) / 0.5));
      return Array.from({ length: n }, (_, s) => ({
        p: b.p.map((v, k) => v + ((a.p[k] - v) * s) / n) as Vec3,
        r: b.r + ((a.r - b.r) * s) / n,
      }));
    });
  /** Hueco entre paredes del tubo `id` y el `other` en cada muestra de `id` (mm). */
  const gaps = (id: string, other: string) =>
    samples(id).map((q) => {
      const hit = tubeQuery(q.p, tube(other).tube);
      return { p: q.p, gap: hit.d - q.r - wall(tube(id), q.r) - wall(tube(other), hit.r) };
    });
  // Ni el colédoco ni la hepática propia tocan la porta ni entre sí; antes de la decisión 409 el colédoco quedaba a 3,5–11 mm y
  // la arteria a 7–22.
  for (const [a, b] of [
    ['cbd', 'pvTrunk'],
    ['cbd', 'pvLeft'],
    ['cbd', 'hepaticArtery'],
    ['hepaticArtery', 'pvTrunk'],
    ['hepaticArtery', 'pvRight'],
    ['hepaticArtery', 'pvRightAnterior'],
    ['hepaticArtery', 'pvLeft'],
    ['rightHepaticDuct', 'hepaticArtery'],
    ['rightHepaticDuct', 'pvLeft'],
    ['rightHepaticDuct', 'hvMiddle'],
    ['leftHepaticDuct', 'pvLeft'],
    ['leftHepaticDuct', 'hvLeft'],
  ])
    expect(Math.min(...gaps(a, b).map((g) => g.gap)), `${a}/${b}`).toBeGreaterThan(0.3);
  // Apilados (decisión 412): ≥ 40 mm de arteria a ≤ 2,5 mm de la pared portal y ≥ 40 mm de colédoco a ≤ 2,5 mm de la arterial.
  const close = (id: string, others: string[]) => {
    const near = others.map((o) => gaps(id, o));
    return near[0].filter((_, i) => near.some((g) => g[i].gap <= 2.5)).length * 0.5;
  };
  expect(close('hepaticArtery', ['pvTrunk', 'pvRight'])).toBeGreaterThanOrEqual(40);
  expect(close('cbd', ['hepaticArtery'])).toBeGreaterThanOrEqual(40);
  // En la subcostal portal, el tramo longitudinal común conserva el colédoco delante, la arteria en medio y la porta detrás.
  const sp = S0028_POINTS.find((p) => p.id === 'portalSubcostal')!;
  const f = probeContact({ ...sp, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso).frame;
  const axes = [f.lateral, f.axial, f.elevation];
  const inPlane = (ids: string[]) =>
    ids
      .flatMap((id) => samples(id))
      .map(({ p, r }) => [...axes.map((u) => p.reduce((s, v, k) => s + (v - f.face[k]) * u[k], 0)), r])
      .sort((a, b) => a[0] - b[0]);
  const at = (line: number[][], lat: number) => {
    const i = line.findIndex((q) => q[0] >= lat);
    if (i <= 0) return null;
    const [a, b] = [line[i - 1], line[i]],
      t = (lat - a[0]) / Math.max(1e-9, b[0] - a[0]);
    return a.map((v, k) => v + (b[k] - v) * t);
  };
  const [pv, artery, duct] = [inPlane(['pvTrunk', 'pvRight']), inPlane(['hepaticArtery']), inPlane(['cbd', 'rightHepaticDuct'])];
  const stacked: { lat: number; upper: number; lower: number; arteryRadius: number }[] = [];
  for (let lat = -40; lat <= 80; lat += 1) {
    const [p, a, d] = [at(pv, lat), at(artery, lat), at(duct, lat)];
    // Ejes del colédoco y de la arteria a ≤ 1 mm del plano, en orden de profundidad sobre la porta.
    if (!p || !a || !d || Math.abs(a[2]) > 1 || Math.abs(d[2]) > 1 || !(d[1] < a[1] && a[1] < p[1])) continue;
    stacked.push({ lat, upper: a[1] - d[1], lower: p[1] - a[1], arteryRadius: a[3] });
  }
  // La tríada conserva un tramo continuo en eje largo. La arteria se separa del plano en ambos extremos del recorrido visible.
  expect(stacked.length).toBeGreaterThanOrEqual(20);
  expect(stacked.length).toBeLessThanOrEqual(30);
  expect(stacked.at(-1)!.lat - stacked[0].lat).toBe(stacked.length - 1);
  expect(Math.max(...stacked.map((s) => s.arteryRadius))).toBeLessThanOrEqual(2);
  for (const lat of [13, 56]) expect(Math.abs(at(artery, lat)![2]), `lateral ${lat} mm`).toBeGreaterThan(2);
  // En el tramo común los ejes siguen siendo casi paralelos, con más margen en la porta por su conicidad.
  const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
  expect(spread(stacked.map((s) => s.upper))).toBeLessThan(1.5);
  expect(spread(stacked.map((s) => s.lower))).toBeLessThan(4);
});

it('la rama anterior de la porta derecha continúa a su madre sin gancho (decisión 385)', () => {
  // En el TAC la porta derecha sobrepasaba 2,5 mm el origen de su rama anterior y giraba 33° hacia ella. Oráculo: los nodos de
  // la tabla del TAC frente a los de la escena.
  const nodes = (id: string) => mothers(scene).find((v) => v.id === id)!.tube.nodes;
  const [right, anterior] = [nodes('pvRight'), nodes('pvRightAnterior')];
  const unit = (a: Vec3, b: Vec3) => {
    const d = b.map((x, k) => x - a[k]),
      n = Math.hypot(...d);
    return d.map((x) => x / n);
  };
  const angle = (u: number[], w: number[]) => (Math.acos(Math.min(1, u[0] * w[0] + u[1] * w[1] + u[2] * w[2])) * 180) / Math.PI;
  // La madre termina exactamente donde nace la rama, y la rama sale en su dirección.
  expect(Math.hypot(...right.at(-1)!.p.map((x, k) => x - anterior[0].p[k]))).toBeLessThan(1e-9);
  // Medido el 14-11-2026: 12° en la unión y 9,4° como mucho entre tramos de la rama; la tabla daba 32° en la unión.
  expect(angle(unit(right.at(-2)!.p, right.at(-1)!.p), unit(anterior[0].p, anterior[1].p))).toBeLessThan(15);
  expect(maxTurnDeg(anterior)).toBeLessThan(12);
  // Control: la tabla del TAC.
  const table = (id: keyof typeof S0028_TRUNKS) => S0028_TRUNKS[id][1].map(([x, y, z]) => [x, y, z] as Vec3);
  const [tr, ta] = [table('pvRight'), table('pvRightAnterior')];
  const u = unit(tr.at(-2)!, tr.at(-1)!),
    beyond = tr.at(-1)!.map((x, k) => x - ta[0][k]);
  expect(beyond[0] * u[0] + beyond[1] * u[1] + beyond[2] * u[2]).toBeGreaterThan(2);
  expect(angle(u, unit(ta[0], ta[1]))).toBeGreaterThan(25);
});

it('las uniones de la porta son curvas, su calibre decrece y la suprahepática media llega recta (decisión 568)', () => {
  const way = (nodes: readonly { p: Vec3 }[], i: number) => {
    const d = nodes[i].p.map((x, k) => x - nodes[i - 1].p[k]);
    return d.map((x) => x / Math.hypot(...d));
  };
  const angle = (u: number[], w: number[]) => (Math.acos(Math.min(1, u[0] * w[0] + u[1] * w[1] + u[2] * w[2])) * 180) / Math.PI;
  const [trunk, right, anterior, middle] = ['pvTrunk', 'pvRight', 'pvRightAnterior', 'hvMiddle'].map((id) => axis(scene, id));
  // La mesentérica muere en el eje del tronco y casi en su dirección; llegaba a 74° de él, un codo en la intercostal portal.
  const smv = axis(scene, 'portalSmv');
  expect(toAxis(trunk, smv.at(-1)!.p)).toBeLessThan(0.5);
  expect(angle(way(smv, smv.length - 1), way(trunk, 1))).toBeLessThan(25);
  expect(maxTurnDeg(smv)).toBeLessThan(15);
  // De la confluencia a la periferia el calibre no vuelve a crecer (más de una décima), tampoco al pasar de un vaso a otro.
  for (const path of [
    [...trunk, ...right, ...anterior],
    [...trunk, ...axis(scene, 'pvLeft').slice(0, 2)],
  ])
    path.forEach((n, i) => i && expect(n.r, `${i}`).toBeLessThanOrEqual(path[i - 1].r + 0.1 + 1e-9));
  // En la derecha decrece de forma lineal, a menos de 0,2 mm (medido, 0,14); con los radios del TAC se aparta 0,4.
  const s = [0];
  for (let i = 1; i < right.length; i++) s.push(s[i - 1] + Math.hypot(...right[i].p.map((x, k) => x - right[i - 1].p[k])));
  right.forEach((n, i) =>
    expect(Math.abs(n.r - right[0].r - ((right.at(-1)!.r - right[0].r) * s[i]) / s.at(-1)!), `${i}`).toBeLessThan(0.2),
  );
  // La posterior se abre dentro del plano de la epigástrica: 1,6 mm como mucho en sus primeros 35; con los nodos del TAC, 3,5.
  const pose = S0028_POINTS.find((p) => p.id === 'epigastric')!,
    plane = probeFrame({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, scene.torso, CONVEX_C35),
    posterior = axis(scene, 'pvRightPosterior');
  let along = 0;
  posterior.forEach((n, i) => {
    if (i) along += Math.hypot(...n.p.map((x, k) => x - posterior[i - 1].p[k]));
    const away = n.p.reduce((sum, x, k) => sum + (x - plane.face[k]) * plane.elevation[k], 0);
    if (along < 35) expect(Math.abs(away), `${along.toFixed(0)} mm`).toBeLessThan(2);
  });
  // Los últimos 25 mm de la media son rectos; con los dos nodos del TAC giraba 7° en ese tramo y su luz rozaba la cava.
  const end = middle.at(-1)!.p,
    last = middle.filter((n) => Math.hypot(...n.p.map((x, k) => x - end[k])) < 25);
  expect(last.length === 1 || maxTurnDeg(last) < 3).toBe(true);
});

it('la vena renal de s0028 nace en el hilio, sin una cuña en mitad del seno (decisión 389)', () => {
  // Revisión del 14-11-2026: la vena renal derecha entraba 10 mm afilada en el seno y la ventana renal mostraba una cuña negra de
  // 10 × 16 mm que se lee como una pelvis dilatada. Medida: lo más hondo que llega su luz a lo largo del eje del hilio, desde el
  // centro del riñón (el seno de su TAC llega a 26–28 mm).
  const deepest = (s: AnatomyScene, id: 'renalVeinRight' | 'renalVeinLeft', k: number) => {
    const f = S0028_KIDNEY_FRAMES[k];
    return Math.min(...s.vesselById.get(id)!.tube.nodes.map((n) => n.p.reduce((a, x, i) => a + (x - f.center[i]) * f.hilum[i], 0) - n.r));
  };
  // Medido el 14-11-2026: 21,1 mm la derecha y 20,0 la izquierda; con el nodo del árbol común, 13 las dos.
  for (const [id, k] of [
    ['renalVeinRight', 0],
    ['renalVeinLeft', 1],
  ] as const) {
    expect(deepest(scene, id, k), id).toBeGreaterThan(19);
    // Control: sin la colocación de s0028 la vena nace 15 mm dentro del seno con 2 mm de radio.
    expect(deepest(foreign, id, k), id).toBeLessThan(15);
  }
});

it('la porta no acelera del tronco a sus ramas, como en los sanos medidos (decisiones 296 y 551)', () => {
  // Máximos de 30 controles (Verma 2023): tronco 25,4 cm/s, derecha 20,7 e izquierda 18,2.
  const areas = scene.vesselAreas();
  const shares = portalFlowShares(areas);
  const relative = (id: 'pvRight' | 'pvLeft' | 'pvRightAnterior') => (shares[id] / areas[id]) * areas.pvTrunk;
  for (const id of ['pvRight', 'pvLeft'] as const) {
    expect(relative(id), id).toBeGreaterThan(0.7);
    expect(relative(id), id).toBeLessThan(1);
  }
  expect(relative('pvRightAnterior')).toBeLessThan(relative('pvRight'));
  // Las dos ramas siguen repartiéndose todo el caudal.
  expect(shares.pvRight + shares.pvLeft).toBeCloseTo(1, 9);
});

it.each(['hvLeft', 'hvMiddle', 'hvRight'])('%s se abre hacia la confluencia también tras el alisado', (id) => {
  const nodes = axis(scene, id);
  const end = nodes.at(-1)!;
  expect(end.r).toBeCloseTo(4, 9);
  // Desde cualquier nodo, el calibre conserva al menos la apertura lineal hasta la boca.
  // Antes, en la izquierda se mantenían 2,8 mm durante más de 30 mm y todo el ascenso quedaba al final.
  let remaining = 0;
  for (let i = nodes.length - 2; i >= 0; i--) {
    const a = nodes[i],
      b = nodes[i + 1];
    const d = Math.hypot(...a.p.map((x, k) => x - b.p[k]));
    remaining += d;
    expect((b.r - a.r) * remaining, id + ' tramo ' + i).toBeGreaterThanOrEqual((end.r - a.r) * d - 1e-8);
  }
});
