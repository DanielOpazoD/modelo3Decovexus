// @tier slow
import { beforeAll, expect, it } from 'vitest';
import { compressionSample, tableAt, uncompress } from '../anatomy/compression';
import { rigidSpan } from '../anatomy/people/s0028/rigid';
import { AnatomyQuery } from '../anatomy/query';
import { startPointsFor } from '../app/startPoints';
import { NORMAL_ADULT } from '../cases';
import type { Vec3 } from '../core/vec3';
import { PhysiologyEngine, type PhysiologySample } from '../physiology/engine';
import { probeContact } from '../probe/contact';
import { CONVEX_C35 } from '../probe/probe';
import { S0028_BUNDLE as B } from './support/legacyPerson/anatomyBundle';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import type { AnatomyScene } from './support/legacyPerson/scene';

/**
 * Compresión rígida s0028 (r3) en líneas radiales de todo el sector, no en una rejilla cartesiana de ±100 mm, que no llega
 * al borde del sector en profundidad. En las once ventanas y con D = 0/10/20 mm, ninguna vértebra ni el sacro se desplazan
 * bajo la cara interna de la pared. Con la reserva antigua (primera entrada y última salida renales de la línea), la L2
 * del flanco, entre los dos riñones, se trasladaba entera 9–11 mm. Las costillas y cartílagos bajo la cara siguen el
 * contacto P2 (P8) y sólo se mueven en las ventanas que apoyan entre costillas, sobre el reborde costal o sobre el xifoides. Con
 * las poses propias de s0028 (decisiones 346 y 349) son seis: subcostal 21,4 mm, intercostal 11,0, tronco portal 8,6, subxifoidea
 * 2,5, renal 2,4 y porta subcostal 1,1. Es la limitación P8 de siempre (en main llegaba a 19,4 mm): el hueso bajo la cara sigue a
 * la pared en vez de frenarla. Desde la decisión 377 se cuenta también el flanco (11,4 mm): su costilla bajo el borde de la cara ya
 * acompañaba a la pared (12,9 mm con la carta anterior), pero quedaba entera por encima de la profundidad comprimida D y esta
 * prueba, que mira desde D, no la veía; con la pared 1 mm más fina asoman 0,4 mm por debajo. Desde la decisión 383 también la
 * hepatorrenal (11,1 mm): su pose nueva apoya entre costillas y, con el diafragma 10 mm más bajo, una queda bajo el borde de la cara.
 * Desde la decisión 408, la esplenorrenal (5,1 mm): apoya entre costillas en la línea axilar posterior izquierda. Desde la 545, la
 * del corazón (9,2 mm): se apoya bajo el xifoides e, inclinada hacia la cabeza, tiene los cartílagos del reborde bajo el borde de la cara.
 * Desde la 561, la porta intrahepática (8,0 mm): como en el flanco, su costilla ya acompañaba a la pared (9,2 mm) por encima de D; con la
 * hoja rígida, D queda por encima de ella y la prueba la ve.
 */
const RIBS_UNDER_FACE = new Set([
  'subcostal',
  'intercostal',
  'portal',
  'portalTrunk',
  'subxiphoid',
  'renal',
  'portalSubcostal',
  'flank',
  'hepatorenal',
  'splenorenal',
  'heart4c',
]);
let scene: AnatomyScene, sample: PhysiologySample;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
  sample = new PhysiologyEngine(NORMAL_ADULT, scene.vesselAreas()).sample;
}, 60_000);

it('compresión rígida s0028: vértebras y sacro quietos en todo el sector de las once ventanas, con D = 0/10/20 mm', () => {
  const tr = CONVEX_C35,
    query = new AnatomyQuery(scene);
  const counts: Record<string, number> = {};
  for (const pose of startPointsFor(scene.torso, B)) {
    const k = probeContact({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, tr, scene.torso),
      f = k.frame;
    query.setProbeCompression(k);
    for (const D of [0, 10, 20]) {
      const resp = { ...sample.resp, diaphragmCaudalMm: D };
      let axial = 0;
      for (let a = -1; a <= 1.0001; a += 1 / 32) {
        const th = a * tr.halfSector,
          dir = f.axial.map((v, j) => v * Math.cos(th) + f.lateral[j] * Math.sin(th)),
          wall = tableAt(Math.sin(th), k).v[2];
        // Igual dominio antes/después: 320 mm supera el antiguo alcance de 303 mm del flanco.
        for (let t = wall; t < 320; t += 1) {
          const p = f.curvatureCenter.map((c, j) => c + dir[j] * (tr.curvatureRadius + t)) as Vec3;
          const m = D ? query.deformation.toMaterial(p, resp) : uncompress(p, k);
          const lb = s0028SourceValue(m, 'lumbarSacralBone'),
            tb = s0028SourceValue(m, 'thoracicBone');
          const vertebra = (lb.d < -0.5 && lb.label <= 5) || (tb.d < -0.5 && tb.label >= 25 && tb.label <= 36);
          const sacrum = s0028SourceValue(m, 'sacrum').d < -0.5;
          const bone = vertebra || sacrum || lb.d < -0.5 || tb.d < -0.5 || s0028SourceValue(m, 'cartilage').d < -0.5;
          if (!bone) continue;
          const shift = -compressionSample(p, k).shift,
            tag = `${pose.id} D${D} a=${a.toFixed(3)} t=${t.toFixed(1)}`;
          if (vertebra || sacrum) {
            axial++;
            expect(shift, `${tag} vértebra o sacro`).toBeLessThanOrEqual(0.05);
          } else {
            // P8 preexistente: costillas y cartílagos bajo la cara acompañan la pared (≤ 21,4 mm medido; cota 25).
            expect(shift, `${tag} costilla o cartílago`).toBeLessThanOrEqual(RIBS_UNDER_FACE.has(pose.id) ? 25 : 0.05);
          }
        }
      }
      counts[`${pose.id} D${D}`] = axial;
    }
  }
  // Con dientes: la columna está en el sector de diez ventanas (la aorta sagital la tiene debajo, decisión 411); en el flanco,
  // en su borde profundo, entre los dos riñones. El tronco portal, intercostal lateral, no la alcanza; tampoco la intercostal
  // desde la decisión 383, que mira a la unión de la suprahepática con la cava y deja la columna fuera del sector (0 muestras), ni
  // la porta intrahepática desde la 542, que apoya entre costillas como ellas.
  for (const id of [
    'subxiphoid',
    'epigastric',
    'subcostal',
    'flank',
    'renal',
    'hepatorenal',
    'portalSubcostal',
    'splenorenal',
    'aortaSagittal',
    'heart4c',
  ])
    for (const D of [0, 10, 20]) expect(counts[`${id} D${D}`], `${id} D${D}`).toBeGreaterThan(id === 'flank' ? 50 : 10);
});

it('reserva rígida: limita L a la salida del tramo renal que cruza Z, sin incluir otro riñón posterior', () => {
  // D + S = 90 mm. Sólo [70, 100] cruza Z; [150, 170] no prolonga la reserva.
  const alone = rigidSpan([-20, -10, 30], [], [70, 100]);
  expect(alone).toMatchObject({ kappa: 1, L: 30 });
  expect(rigidSpan([-20, -10, 30], [], [70, 100, 150, 170])).toEqual(alone);
  // Un hueso entre ambos tramos no está dentro del riñón: conserva el anclaje en 90 mm.
  const anchored = rigidSpan([-20, -10, 30], [90], [50, 65]);
  expect(anchored.kappa).toBeGreaterThan(1);
  expect(rigidSpan([-20, -10, 30], [90], [50, 65, 150, 170])).toEqual(anchored);
});

it('la compresión no salta entre líneas vecinas: la cápsula del riñón sale lisa (decisión 562)', () => {
  // Desplazamiento a 90 mm de la cara cada 0,36°. Con cada línea por su cuenta había saltos de 2,4 mm en la renal, 2,2 en la
  // esplenorrenal y 1,0 en el flanco.
  for (const id of ['renal', 'splenorenal', 'flank', 'hepatorenal']) {
    const pose = startPointsFor(scene.torso, B).find((p) => p.id === id)!,
      k = probeContact({ ...pose, rock: pose.rock ?? 0, tilt: pose.tilt ?? 0, lift: 0 }, CONVEX_C35, scene.torso),
      f = k.frame;
    let last = NaN,
      jump = 0;
    for (let i = 0; i <= 192; i++) {
      const th = (i / 96 - 1) * CONVEX_C35.halfSector,
        p = f.curvatureCenter.map(
          (c, j) => c + (f.axial[j] * Math.cos(th) + f.lateral[j] * Math.sin(th)) * (CONVEX_C35.curvatureRadius + 90),
        ) as Vec3,
        shift = compressionSample(p, k).shift;
      if (i) jump = Math.max(jump, Math.abs(shift - last));
      last = shift;
    }
    expect(jump, id).toBeLessThan(1.1);
  }
});
