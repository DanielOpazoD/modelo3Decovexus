import { beforeAll, expect, it } from 'vitest';
import { S0028_DISC as DISC } from '../anatomy/people/s0028/solidsData';
import { S0028_TRUNKS } from '../anatomy/s0028TrunksData';
import { Tissue } from '../anatomy/tissues';
import { smoothstep, type Vec3 } from '../core/vec3';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { s0028SourceValue } from './support/legacyPerson/s0028Source';
import { type AnatomyScene, BASELINE_CALIBER } from './support/legacyPerson/scene';

let scene: AnatomyScene;
beforeAll(() => {
  ({ scene } = loadS0028Fixture());
}, 60_000);
const tissue = (p: Vec3) => scene.classify(p, BASELINE_CALIBER).tissue;
const bone = (p: Vec3) => Math.min(s0028SourceValue(p, 'lumbarSacralBone').d, s0028SourceValue(p, 'thoracicBone').d);
/** Centro (x) y frente (y) de los cuerpos vertebrales a la altura z, según el disco que los une. */
const spine = (z: number) => {
  const up = smoothstep(DISC.low, DISC.high, z);
  return { x: DISC.x - DISC.asideMm * up * up, front: DISC.y + DISC.radiusMm - DISC.backwardMm * up };
};

it('los discos unen los cuerpos y dejan libre el canal medular (decisión 531)', () => {
  let discs = 0,
    canal = 0;
  const filled: string[] = [];
  for (let z = -210; z <= 60; z += 1) {
    const { x, front } = spine(z);
    // En el centro de la columna de los cuerpos no queda grasa por la que pase el haz.
    const middle: Vec3 = [x, front - 12, z];
    if (bone(middle) > 0) {
      discs++;
      expect(tissue(middle), `hueco entre cuerpos en z ${z}`).toBe(Tissue.Cartilage);
    }
    // Detrás de los cuerpos, a media altura de cualquiera de ellos o de un disco, no hay cartílago.
    for (const behind of [29, 32, 35, 38]) {
      const p: Vec3 = [x, front - behind, z];
      if (bone(p) <= 0) continue;
      canal++;
      if (tissue(p) === Tissue.Cartilage) filled.push(p.map((v) => v.toFixed(0)).join(','));
    }
  }
  expect(discs).toBeGreaterThan(40);
  expect(canal).toBeGreaterThan(300);
  expect(filled).toEqual([]);
});

it('la aorta conserva su pared junto a los discos (decisión 531)', () => {
  const wall: Partial<Record<Tissue, number>> = {};
  for (const z of [-56, -60, -68, -76, -84, -90])
    for (let x = -10; x <= 40; x += 0.5)
      for (let y = -60; y <= -15; y += 0.5) {
        const p: Vec3 = [x, y, z],
          d = s0028SourceValue(p, 'aorta').d;
        if (d > 0.3 && d < 0.7 && bone(p) > 0 && bone(p) < DISC.reachMm) wall[tissue(p)] = (wall[tissue(p)] ?? 0) + 1;
      }
  expect(wall[Tissue.ArteryWall]).toBeGreaterThan(100);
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
