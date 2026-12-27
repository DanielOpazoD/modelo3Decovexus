import { beforeAll, expect, it } from 'vitest';
import { personShader } from '../anatomy/gpu/personShader';
import { Interface, interfaceReflectivity } from '../anatomy/interfaces';
import { S0028_LIVER_SEAM_GAIN, S0028_LIVER_SEAM_MM, S0028_PREPERITONEAL_MM } from '../anatomy/people/s0028/solidsData';
import { Tissue } from '../anatomy/tissues';
import type { Vec3 } from '../core/vec3';
import { levelOfGrey } from '../ultrasound/greyMap';
import {
  CAPSULE_OUTSIDE_MM,
  CAPSULE_PROJECTION_MAX_MM,
  capsuleExteriorGain,
  faceSiteGain,
  liverCapsuleSiteGain,
} from '../ultrasound/interfaceEcho';
import * as PASSES from '../ultrasound/shaders/passes.glsl';
import { S0028_BUNDLE as B } from './support/legacyPerson/anatomyBundle';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import { s0028InsideWall } from './support/legacyPerson/s0028Wall';
import { type AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

// Contraste de la cápsula según el tejido que toca su cara exterior.
let scene: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
}, 60_000);

it('el contacto superficial de la hepatorrenal mantiene la grasa entre la pared medida y la cápsula', () => {
  // Puntos materiales del quiebre en la hepatorrenal de s0028 durante la inspiración profunda.
  const strip: Vec3[] = [
    [-106.735, -17.27, -122.842],
    [-107.606, -16.662, -123.775],
    [-107.413, -15.675, -124.481],
  ];
  for (const point of strip) {
    const liver = s0028SourceValue(point, 'liver').d;
    const inside = s0028InsideWall(point);
    expect(inside).not.toBeNull();
    expect(inside!).toBeGreaterThan(0);
    expect(inside!).toBeLessThan(S0028_PREPERITONEAL_MM);
    expect(liver).toBeGreaterThan(0);
    const visible = scene.classify(point, BASELINE_CALIBER);
    expect(visible.solids?.state).toBe('U');
    expect(visible.tissue, point.join(',')).toBe(Tissue.Fat);
    expect(visible.approximation).toBe('grasa-estimada');
    if (liver < S0028_LIVER_SEAM_MM) {
      expect(visible.interface).toBe(Interface.Peritoneum);
      expect(visible.interfaceDistance).toBeCloseTo(liver, 9);
    } else expect(visible.interface).toBe(Interface.None);
  }
  expect(scene.classify([-113.45, -19.513, -115.911], BASELINE_CALIBER)).toMatchObject({
    tissue: Tissue.Muscle,
    wall: 'band-D/E',
  });
  expect(scene.classify([-109.655, -19.373, -117.283], BASELINE_CALIBER).tissue).toBe(Tissue.Fat);
});

it('la cápsula cierra la escotadura en cuña sin ocupar la fascia de la pared', () => {
  // Los testigos estaban en el hueco de la cápsula anterior; el primero y el de la cara van 2 mm más adentro: ahí el borde es una cuña (560).
  for (const p of [
    [-105.4, -19.649, -115.654],
    [-105.78, -19.907, -114.098],
  ] satisfies Vec3[]) {
    expect(scene.classify(p, BASELINE_CALIBER).tissue).toBe(Tissue.Liver);
    expect(s0028InsideWall(p)!).toBeGreaterThan(1);
  }
  const face: Vec3 = [-107.1, -19.649, -115.654];
  expect(scene.classify(face, BASELINE_CALIBER).tissue).toBe(Tissue.LiverCapsule);
  expect(s0028InsideWall(face)!).toBeGreaterThan(1);
});

it('el reflejo del barrido hepatorrenal conserva la amplitud propia de la cápsula', () => {
  const p: Vec3 = [-88.136, -9.971, -124.2];
  const c = scene.classify(p, BASELINE_CALIBER);
  expect(c.interface).toBe(Interface.LiverCapsule);
  const g = scene.faceGradient(p, BASELINE_CALIBER, 'liverSurface')!;
  const q = p.map((v, i) => v + g.normal[i] * (c.interfaceDistance / g.norm + CAPSULE_OUTSIDE_MM)) as Vec3;
  expect(scene.classify(q, BASELINE_CALIBER).tissue).toBe(Tissue.PerirenalFat);
  expect(liverCapsuleSiteGain(p, scene, BASELINE_CALIBER)).toBe(1);
});

it('solo las grasas mesentérica y retroperitoneal reciben el refuerzo de reflectividad', () => {
  const fat = capsuleExteriorGain(Tissue.MesentericFat);
  expect(fat).toBeGreaterThan(3);
  expect(interfaceReflectivity(Interface.LiverCapsule) * fat).toBeLessThan(1);
  expect(capsuleExteriorGain(Tissue.RetroperitonealFat)).toBe(fat);
  for (const t of [
    Tissue.PerirenalFat,
    Tissue.Fat,
    Tissue.Muscle,
    Tissue.Blood,
    Tissue.Liver,
    Tissue.Diaphragm,
    Tissue.UnsegmentedSoftTissue,
  ])
    expect(capsuleExteriorGain(t)).toBe(1);
});

it('el contacto anterior sigue distinguible sin una franja blanca sobre el parénquima', () => {
  // Perfiles oblicuos de s0028 sano, 700 × 623, a 23° y 37° de la normal. Gris pico a ±1,5 mm y mediana del
  // parénquima a 3–10 mm en el mismo rayo. Las muestras materiales quedan a ambos lados de la cara.
  for (const [inside, outside, peak, liver, range] of [
    [[-17.316, 83.106, -86.9], [-17.11, 84.054, -87.14], 190, 84, 65], // portal subcostal, x≈317 (borde de la 585)
    [[-6.682, 89.014, -50.004], [-6.681, 89.669, -50.287], 200, 104, 70], // subcostal, x≈315
  ] satisfies [Vec3, Vec3, number, number, number][]) {
    const wall = scene.classify(outside, BASELINE_CALIBER);
    expect(wall.interface).toBe(Interface.Peritoneum);
    expect(wall.tissue).toBe(Tissue.Fat);
    expect(scene.classify(inside, BASELINE_CALIBER).interface).toBe(Interface.LiverCapsule);
    const gain = liverCapsuleSiteGain(inside, scene, BASELINE_CALIBER);
    expect(faceSiteGain(wall.interface, outside, scene, wall.tissue)).toBe(gain);
    // [ESTIMADO] Potencia media con moteado de fondo independiente. Ambas caras del contacto escalan juntas.
    const before = range * (levelOfGrey(peak / 255) - levelOfGrey(liver / 255)),
      after = 10 * Math.log10(1 + (10 ** (before / 10) - 1) * gain ** 2);
    // Calibrado en GPU real (criterio del responsable): con 3–4 dB la línea se perdía en el moteado; con 20, franja blanca.
    expect(before).toBeGreaterThan(20);
    expect(after).toBeGreaterThan(8);
    expect(after).toBeLessThan(14);
    expect(faceSiteGain(Interface.DeepFascia, outside, scene, wall.tissue)).toBe(1);
    expect(faceSiteGain(wall.interface, outside, scene, Tissue.Muscle)).toBe(1);
  }
});

it('la ganancia sigue el medio exterior a lo largo de la superficie hepática', () => {
  const fat = capsuleExteriorGain(Tissue.MesentericFat);
  const lit: Record<number, number> = {},
    dark: Record<number, number> = {};
  const liver = B.fields.find((f) => f.name === 'liver')!;
  for (let k = 0; k < liver.dimensions[2]; k += 2)
    for (let j = 0; j < liver.dimensions[1]; j += 2)
      for (let i = 0; i < liver.dimensions[0]; i += 2) {
        const p: Vec3 = [liver.originMm[0] + 1.5 * i, liver.originMm[1] + 1.5 * j, liver.originMm[2] + 1.5 * k];
        const c = scene.classify(p, BASELINE_CALIBER);
        if (c.interface !== Interface.LiverCapsule) continue;
        // Oráculo independiente del medio exterior: el mismo paso por la normal de la superficie hepática.
        const g = scene.faceGradient(p, BASELINE_CALIBER, 'liverSurface');
        if (!g || g.norm < 1e-6 || c.interfaceDistance / g.norm > CAPSULE_PROJECTION_MAX_MM) continue;
        const q = p.map((v, a) => v + g.normal[a] * (c.interfaceDistance / g.norm + CAPSULE_OUTSIDE_MM)) as Vec3;
        const neighbor = scene.classify(q, BASELINE_CALIBER);
        const exterior = neighbor.tissue;
        const gain = liverCapsuleSiteGain(p, scene, BASELINE_CALIBER);
        const isFat = exterior === Tissue.MesentericFat || exterior === Tissue.RetroperitonealFat;
        const contact = exterior === Tissue.Fat && neighbor.interface === Interface.Peritoneum;
        expect(gain, `${p.join(',')} ${Tissue[exterior]}`).toBe(contact ? S0028_LIVER_SEAM_GAIN : isFat ? fat : 1);
        if (exterior === Tissue.Muscle) expect(neighbor.wall, q.join(',')).toBe('band-D/E');
        if (exterior === Tissue.QuadratusLumborum) expect(s0028SourceValue(q, 'posteriorMuscle').d, q.join(',')).toBeLessThan(0);
        const bin = isFat ? lit : dark;
        bin[exterior] = (bin[exterior] ?? 0) + 1;
      }
  // La cobertura del contacto con la pared cuenta la franja completa de grasa y músculo. El oráculo anterior comprueba
  // el medio y la ganancia en cada punto, incluido el origen del músculo.
  expect(dark[Tissue.PerirenalFat]).toBeGreaterThan(40);
  // La cúpula y la cuña del lóbulo izquierdo (533) se apartan de la grasa visceral que rotula el TAC, y
  // la de los primeros 33 mm bajo la pared cuenta ya como preperitoneal. Eran 382; sin la cola del lóbulo izquierdo ni las
  // arrugas de la cara visceral (560), 256.
  expect(lit[Tissue.MesentericFat]).toBeGreaterThan(240);
  expect(dark[Tissue.Fat]).toBeGreaterThan(300);
  expect(dark[Tissue.Fat] + (dark[Tissue.Muscle] ?? 0)).toBeGreaterThan(600);
  expect(dark[Tissue.Diaphragm]).toBeGreaterThan(300);
});

it('los dos programas conservan el mismo refuerzo según el tejido exterior', () => {
  const statement = (n: number) =>
    new RegExp(
      `if\\s*\\(\\s*(\\w+)\\s*==\\s*\\w+(?:\\s*\\|\\|\\s*\\1\\s*==\\s*\\w+){${n - 1}}\\s*\\)\\s*\\w+\\s*=\\s*\\d+\\.\\d{7}\\s*;`,
      'g',
    );
  const common = personShader(PASSES.FRAG_RAWFIELD, { person: 'current' }),
    own = personShader(PASSES.FRAG_RAWFIELD, { person: 's0028', bundle: B });
  expect(common.match(statement(2))).toHaveLength(1);
  expect(common.match(statement(3))).toBeNull();
  expect(own.match(statement(2))).toEqual(common.match(statement(2)));
  expect(own.match(statement(3))).toBeNull();
  expect(common).not.toContain('#define S28_LIVER_SEAM_GAIN');
  for (const source of [PASSES.FRAG_RAWFIELD, PASSES.FRAG_RAWFIELD_STEERED]) {
    const echo = personShader(source, { person: 's0028', bundle: B });
    expect(echo).toContain(`#define S28_LIVER_SEAM_GAIN ${S0028_LIVER_SEAM_GAIN.toFixed(4)}`);
    expect(echo).toContain('if (exterior == T_FAT && capsuleNeighbor.iface == IF_PERITONEUM) capsuleGain = S28_LIVER_SEAM_GAIN;');
    expect(echo).toContain('if (c.iface == IF_PERITONEUM && c.tissue == T_FAT) gain *= S28_LIVER_SEAM_GAIN;');
  }
});

it('la grasa preperitoneal lleva el peritoneo sobre el hígado, a su distancia de él (decisión 379)', () => {
  // La grasa preperitoneal queda por fuera del peritoneo: su línea va en la superficie hepática también cuando entre la pared y el
  // hígado hay grasa del TAC. Oráculo propio: la carta de pared y la distancia al hígado, leídas aquí.
  let drawn = 0,
    far = 0,
    uncharted = 0;
  const liver = B.fields.find((f) => f.name === 'liver')!;
  for (let k = 0; k < liver.dimensions[2]; k += 2)
    for (let j = 0; j < liver.dimensions[1]; j += 2)
      for (let i = 0; i < liver.dimensions[0]; i += 2) {
        const p: Vec3 = [liver.originMm[0] + 1.5 * i, liver.originMm[1] + 1.5 * j, liver.originMm[2] + 1.5 * k];
        const c = scene.classify(p, BASELINE_CALIBER);
        if (c.tissue !== Tissue.Fat || c.solids?.owners[0]?.id !== 'compatible_fat') continue;
        // Junto al riñón y a la costilla manda su cara, que queda más cerca.
        if (c.interface === Interface.RenalCapsule || c.interface === Interface.RibCortex) continue;
        const inside = s0028InsideWall(p),
          liverMm = s0028SourceValue(p, 'liver').d,
          tag = p.join(',');
        if (inside === null || !(inside < S0028_PREPERITONEAL_MM)) {
          // Sin carta de pared no hay cara de la que tomar la normal: ahí no se dibuja.
          if (liverMm < S0028_LIVER_SEAM_MM) uncharted++;
          expect(c.interface, tag).not.toBe(Interface.Peritoneum);
        } else if (liverMm < S0028_LIVER_SEAM_MM) {
          drawn++;
          expect(c.interface, tag).toBe(Interface.Peritoneum);
          expect(c.interfaceDistance, tag).toBeCloseTo(Math.max(liverMm, 0), 9);
        } else {
          far++;
          expect(c.interface, tag).not.toBe(Interface.Peritoneum);
        }
      }
  // En un nodo de cada dos, 1.246 con la línea: el lóbulo izquierdo idealizado (533) toca menos grasa rotulada; junto a él, la
  // grasa estimada lleva la misma línea (prueba del contacto superficial). Con el contorno ideal (560) son 909: el hígado llena la
  // grasa que había hasta la pared y acaba 45 mm antes por la izquierda.
  expect(drawn).toBeGreaterThan(860);
  expect(far).toBeGreaterThan(5000);
  expect(uncharted).toBeGreaterThan(100);
});
