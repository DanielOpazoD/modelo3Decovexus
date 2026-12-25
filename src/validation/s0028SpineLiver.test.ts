import { beforeAll, expect, it } from 'vitest';
import { Interface } from '../anatomy/interfaces';
import { S0028_DISC as DISC, S0028_LUMBAR_BODY_RADIUS_MM } from '../anatomy/people/s0028/solidsData';
import { tubeQuery } from '../anatomy/primitives';
import { S0028_TRUNKS } from '../anatomy/s0028TrunksData';
import { Tissue } from '../anatomy/tissues';
import type { Vec3 } from '../core/vec3';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import { s0028InsideWall } from './support/legacyPerson/s0028Wall';
import { type AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

let scene: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
}, 60_000);
const tissue = (p: Vec3) => scene.classify(p, BASELINE_CALIBER).tissue;
const bone = (p: Vec3) => Math.min(s0028SourceValue(p, 'lumbarSacralBone').d, s0028SourceValue(p, 'thoracicBone').d);
/** Cuerpos vertebrales medidos en el hueso del TAC, en su plano medio: altura, x del centro y dorso (y, mm). */
const BODIES = [
  [-204, 13, -34.5],
  [-168, 13, -33],
  [-136, 12.7, -37.8],
  [-100, 11.8, -47],
  [-68, 10.2, -54.3],
  [-40, 8.3, -60.3],
  [-20, 6.7, -61.6],
  [4, 4.7, -61.8],
  [28, 1.7, -61.2],
  [52, -1.2, -60.3],
  [72, -2.8, -57.4],
  [92, -3.5, -54],
] as const;
/** Centro (x) y dorso (y) de la columna a la altura z, también en un disco: entre los dos cuerpos medidos más próximos. */
const spine = (z: number) => {
  const i = Math.max(
      1,
      Math.min(
        BODIES.length - 1,
        BODIES.findIndex((b) => b[0] >= z),
      ),
    ),
    [a, b] = [BODIES[i - 1], BODIES[i]],
    t = (z - a[0]) / (b[0] - a[0]);
  return { x: a[1] + t * (b[1] - a[1]), dorsum: a[2] + t * (b[2] - a[2]) };
};

it('los discos unen los cuerpos y dejan libre el canal medular (decisión 531)', () => {
  let discs = 0,
    canal = 0;
  const filled: string[] = [];
  for (let z = -204; z <= 92; z += 1) {
    const { x, dorsum } = spine(z);
    // En el centro de la columna de los cuerpos no queda grasa por la que pase el haz.
    const middle: Vec3 = [x, dorsum + 12, z];
    if (bone(middle) > 0) {
      discs++;
      expect(tissue(middle), `hueco entre cuerpos en z ${z}`).toBe(Tissue.Cartilage);
    }
    // Detrás del dorso, a la altura de un cuerpo o de un disco, está el canal: sin cartílago.
    for (const behind of [3, 6, 9, 12]) {
      const p: Vec3 = [x, dorsum - behind, z];
      if (bone(p) <= 0) continue;
      canal++;
      if (tissue(p) === Tissue.Cartilage) filled.push(p.map((v) => v.toFixed(0)).join(','));
    }
  }
  expect(discs).toBeGreaterThan(40);
  expect(canal).toBeGreaterThan(300);
  expect(filled).toEqual([]);
  // Al lado de un cuerpo no hay disco: la columna de los discos lo sigue y se estrecha con él, y solo asoma un borde.
  for (const z of [28, 50, 70, 90]) {
    const { x, dorsum } = spine(z);
    for (const side of [-1, 1]) {
      const beside = Array.from({ length: 100 }, (_, i): Vec3 => [x + side * i * 0.25, dorsum + 12, z]);
      const mm = beside.filter((p) => tissue(p) === Tissue.Cartilage).length * 0.25;
      expect(mm, `cartílago junto al cuerpo en z ${z}, lado ${side}`).toBeLessThan(3);
    }
  }
  // Bajo L5-S1 no hay cuerpos que unir: la grasa presacra sigue siendo grasa.
  const presacral = Array.from({ length: 41 * 41 }, (_, i): Vec3 => [(i % 41) - 7, Math.floor(i / 41) - 45, -240]);
  expect(presacral.filter((p) => tissue(p) === Tissue.Cartilage)).toEqual([]);
});

it('la cortical lumbar registrada no hereda la curvatura ni el eje de la columna analítica (decisión 368)', () => {
  // La cara anterior de tres cuerpos lumbares, desde delante.
  const points = [-168, -136, -100].map((z) => {
    const p: Vec3 = [spine(z).x, 30, z];
    while (bone(p) > 0.4) p[1] -= 0.1;
    expect(scene.classify(p, BASELINE_CALIBER).interface, `z ${z}`).toBe(Interface.RibCortex);
    return p;
  });
  const faces = () => points.map((p) => scene.faceGradient(p, BASELINE_CALIBER)!);
  const before = faces(),
    { r, x0, y0 } = scene.spine;
  try {
    Object.assign(scene.spine, { r: 1.7 * r, x0: x0 + 30, y0: y0 - 20 });
    expect(faces()).toEqual(before);
  } finally {
    Object.assign(scene.spine, { r, x0, y0 });
  }
  for (const face of before) {
    expect(face.curvature).toBe(1 / S0028_LUMBAR_BODY_RADIUS_MM);
    expect(face.axis).toEqual([0, 0, 1]);
    // Mira hacia delante, a la sonda.
    expect(face.normal[1]).toBeGreaterThan(0.8);
  }
});

it('la aorta conserva su pared junto a los discos (decisión 531)', () => {
  const wall: Partial<Record<Tissue, number>> = {},
    // La luz dibujada: la de su máscara difiere hasta 1,6 mm de ella.
    { tube } = scene.vesselById.get('aorta')!;
  // El tramo en que la columna de los discos toca la aorta: el tórax bajo.
  for (let z = 16; z <= 88; z += 4)
    for (let x = -10; x <= 40; x += 0.5)
      for (let y = -60; y <= -15; y += 0.5) {
        const p: Vec3 = [x, y, z],
          { d } = tubeQuery(p, tube);
        if (d > 0.3 && d < 0.7 && bone(p) > 0 && bone(p) < DISC.reachMm) wall[tissue(p)] = (wall[tissue(p)] ?? 0) + 1;
      }
  expect(wall[Tissue.ArteryWall]).toBeGreaterThan(500);
  expect(wall[Tissue.Cartilage]).toBeUndefined();
});

it('el hígado idealizado es una sola pieza y su caudado sigue apoyado en la cava (decisión 533)', () => {
  // Componentes conexas del campo, en vóxeles de 1,5 mm: la primera versión dejaba dos islas de 7 y 2 ml en la punta izquierda.
  const STEP = 1.5,
    size: Vec3 = [170, 150, 130],
    origin: Vec3 = [-130, -100, -170],
    cells = new Uint8Array(size[0] * size[1] * size[2]);
  const index = (i: number, j: number, k: number) => (k * size[1] + j) * size[0] + i;
  for (let k = 0; k < size[2]; k++)
    for (let j = 0; j < size[1]; j++)
      for (let i = 0; i < size[0]; i++)
        if (s0028SourceValue([origin[0] + i * STEP, origin[1] + j * STEP, origin[2] + k * STEP], 'liver').d < 0) cells[index(i, j, k)] = 1;
  // Escalones del techo: columnas que cambian más de 6 mm en 6 mm de x. En el TAC, 25 a la izquierda y 134 a la derecha; apagar la
  // cúpula de golpe hacia la punta del lóbulo dejaba 99 y 195.
  const roof = (i: number, j: number) => {
    let k = size[2] - 1;
    while (k >= 0 && !cells[index(i, j, k)]) k--;
    return k < 0 ? NaN : k * STEP;
  };
  // Desde la decisión 539 el lóbulo llega hasta la pared y su techo baja con ella: ahí la pendiente es la del reborde costal.
  const alongWall = (i: number, j: number) => {
    const [left, right] = [roof(i - 2, j), roof(i + 2, j)],
      low = left < right ? i - 2 : i + 2,
      insideMm = s0028InsideWall([origin[0] + low * STEP, origin[1] + j * STEP, origin[2] + (left + right) / 2]);
    return insideMm !== null && insideMm < 10;
  };
  const steps = (from: number, to: number) => {
    let n = 0;
    for (let j = 0; j < size[1]; j++)
      for (let i = Math.ceil((from - origin[0]) / STEP); origin[0] + i * STEP < to; i++)
        if (Math.abs(roof(i + 2, j) - roof(i - 2, j)) > 6 && !alongWall(i, j)) n++;
    return n;
  };
  expect(steps(5, 42), 'escalones del lóbulo izquierdo').toBeLessThan(40);
  expect(steps(-75, -30), 'escalones junto al lóbulo derecho').toBeLessThan(80);
  const pieces: number[] = [];
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] !== 1) continue;
    const queue = [start];
    cells[start] = 2;
    for (let head = 0; head < queue.length; head++) {
      const c = queue[head],
        at = [c % size[0], Math.floor(c / size[0]) % size[1], Math.floor(c / size[0] / size[1])];
      for (const [axis, by] of [0, 1, 2].flatMap((a) => [[a, 1] as const, [a, -1] as const])) {
        const next = [...at];
        next[axis] += by;
        if (next[axis] < 0 || next[axis] >= size[axis]) continue;
        const n = index(next[0], next[1], next[2]);
        if (cells[n] === 1) queue.push(((cells[n] = 2), n));
      }
    }
    pieces.push(queue.length);
  }
  expect(pieces).toHaveLength(1);
  expect((pieces[0] * STEP ** 3) / 1000).toBeGreaterThan(1250);
  // Delante de la cava retrohepática, a menos de 2 mm de su luz: con el caudado borrado quedaban hasta 30 mm de grasa.
  const cava = S0028_TRUNKS.ivcInfra[1];
  for (let z = -65; z <= -48; z += 1) {
    const i = cava.findIndex((n, k) => k > 0 && (cava[k - 1][2] - z) * (n[2] - z) <= 0),
      [a, b] = [cava[i - 1], cava[i]],
      t = (z - a[2]) / (b[2] - a[2]),
      [x, y] = [0, 1].map((k) => a[k] + t * (b[k] - a[k]));
    let front = y;
    while (s0028SourceValue([x, front, z], 'inferior_vena_cava').d < 0) front += 0.25;
    expect(s0028SourceValue([x, front + 2, z], 'liver').d, `z ${z}`).toBeLessThan(0);
  }
}, 60_000);
