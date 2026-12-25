/**
 * Testigos de la pared de s0028 (decisión 559) sobre los recursos instalados. Se corre al cambiar la carta o la piel:
 *
 *   node --import tsx tools/anatomy/s0028-wall-witnesses.ts [--write]
 *
 * - `s0028-conflict-witnesses.json`: conserva los puntos que siguen en choque, completa los de grasa del TAC con la pared (hasta 30, y 19
 *   en el panículo) y apunta quién es ahora el dueño único de cada punto liberado.
 * - `s0028-wall-chart.json`: rehace la proyección directa de cada punto sobre la carta, sin el lector del simulador.
 *
 * Parte siempre de los testigos fijados en c91694b3, no de los del árbol: el resultado depende solo de ellos y de los recursos instalados,
 * y repetirlo, o probar antes otra pared, no lo cambia.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Tissue } from '../../src/anatomy/tissues';
import { HALF } from '../../src/anatomy/halfFloat';
import type { Vec3 } from '../../src/core/vec3';
import { S0028_BUNDLE as B } from '../../src/validation/support/legacyPerson/anatomyBundle';
import { loadS0028Fixture } from '../../src/validation/support/legacyPerson/loadS0028Fixture';
import { BASELINE_CALIBER } from '../../src/validation/support/legacyPerson/scene';
import { readAtlas } from './s0028-atlas-file';
import { chartOf, depthWords } from './s0028-wall-ideal';

const CONFLICTS = 'src/validation/fixtures/s0028-conflict-witnesses.json',
  CHART = 'src/validation/fixtures/s0028-wall-chart.json';
const FAT = 'compatible_fat+wall',
  MOST = { points: 30, fatBand: 19 },
  /** Separación (mm) entre dos testigos nuevos, y cuánto se puede mover cada uno sin dejar de serlo. */
  APART_MM = 1.5,
  FIRM_MM = 0.3;

type Point = [number, number, number];
/** Lo que el archivo cuenta de esta corrida, a continuación de su historia. */
const METHOD = ` La decisión 559 idealiza la pared: siguen los testigos que siguen en choque; los de grasa y pared se completan hasta ${MOST.points}, y ${MOST.fatBand} en el panículo, con puntos separados ${APART_MM} mm que aguantan ${FIRM_MM} mm en los tres ejes; y «cleared» registra el dueño único de cada punto liberado, que ahora puede ser también la pared.`;

interface Conflicts {
  method: string;
  pairs: string[];
  points: [number, number, number, number][];
  fatBand: Point[];
  cleared: { point: Point; owner: string; tissue: string }[];
}
const { scene, capacity } = loadS0028Fixture(),
  regional = scene.person.cpu.regional!;
const read = <T>(path: string) => JSON.parse(execFileSync('git', ['cat-file', 'blob', `c91694b3:${path}`], { encoding: 'utf8' })) as T,
  save = (path: string, value: unknown) => process.argv.includes('--write') && writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

const owners = (p: Vec3) => regional.s0028Owners(p, regional.s0028WallAt(p));
const pairAt = (p: Vec3): string => {
  const o = owners(p);
  return o.state === 'conflict'
    ? o.owners
        .map((w) => w.id)
        .sort()
        .join('+')
    : '';
};
/** Choque de grasa y pared que aguanta `FIRM_MM` en los tres ejes. */
const firm = (p: Vec3) =>
  [0, 1, 2].every((k) => [-FIRM_MM, FIRM_MM].every((d) => pairAt(p.map((v, i) => (i === k ? v + d : v)) as Vec3) === FAT));
/** En la grasa del panículo, a 0,5 mm o más de la fascia. */
const inFatBand = (p: Vec3) => {
  const q = regional.s0028WallAt(p);
  return q?.kind === 'known' && q.outerMm - q.depthMm >= 0.5;
};

const conflicts = read<Conflicts>(CONFLICTS),
  fatPair = conflicts.pairs.indexOf(FAT),
  points = conflicts.points.filter(([x, y, z, k]) => pairAt([x, y, z]) === conflicts.pairs[k]),
  fatPoints = points.filter((p) => p[3] === fatPair).map((p) => p.slice(0, 3) as Point),
  fatBand = conflicts.fatBand.filter((p) => pairAt(p) === FAT && inFatBand(p));
const add = (list: Point[], p: Point, most: number) => {
  if (list.length < most && !list.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < APART_MM)) list.push(p);
};
for (const { originMm: o, dimensions: n } of B.solids.boxes)
  for (let z = 0; z < 2 * n[2]; z++)
    for (let y = 0; y < 2 * n[1]; y++)
      for (let x = 0; x < 2 * n[0]; x++) {
        if (fatPoints.length >= MOST.points && fatBand.length >= MOST.fatBand) break;
        const p = [x, y, z].map((v, k) => +(o[k] + 0.75 * v + 0.375).toFixed(2)) as Point;
        if (pairAt(p) !== FAT || !firm(p)) continue;
        if (inFatBand(p)) add(fatBand, p, MOST.fatBand);
        add(fatPoints, p, MOST.points);
      }
conflicts.points = [...points.filter((p) => p[3] !== fatPair), ...fatPoints.map((p): [number, number, number, number] => [...p, fatPair])];
// Un par sin testigos sale de la lista.
const left = conflicts.pairs.filter((_, k) => conflicts.points.some((p) => p[3] === k));
for (const p of conflicts.points) p[3] = left.indexOf(conflicts.pairs[p[3]]);
conflicts.pairs = left;
conflicts.fatBand = fatBand;
conflicts.cleared = conflicts.cleared.flatMap(({ point }) => {
  const o = owners(point);
  if (o.state !== 'known' || o.owners.length !== 1) return [];
  return [{ point, owner: o.owners[0].id, tissue: Tissue[scene.classify(point, BASELINE_CALIBER).tissue] }];
});
conflicts.method += METHOD;
console.log(`en choque ${conflicts.points.length} (grasa y pared ${fatPoints.length}); en el panículo ${fatBand.length}`);
console.log(`liberados ${conflicts.cleared.length}, de la pared ${conflicts.cleared.filter((c) => c.owner === 'wall').length}`);
save(CONFLICTS, conflicts);

/** Profundidad bajo la piel (mm, negativa dentro): trilineal del campo del atlas. */
const D = B.depth,
  depth = depthWords(new Uint16Array(readAtlas('src/anatomy/s0028/abdominal-direct.gzip.bin').slice().buffer));
const depthAt = (p: readonly number[]): number => {
  const u = p.map((v, k) => (v - D.originMm[k]) / D.pitchMm),
    low = u.map(Math.floor);
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const [i, j, k] = low.map((v, a) => v + ((c >> a) & 1)),
      w = u.reduce((product, v, a) => product * ((c >> a) & 1 ? v - low[a] : 1 - v + low[a]), 1);
    sum += w * HALF[depth[(k * D.dimensions[1] + j) * D.dimensions[0] + i]];
  }
  return sum;
};
const tiles = new Uint16Array(capacity, 4096, B.wall.payloadBytes / 2),
  bounds = [chartOf(tiles, 0, 0), chartOf(tiles, 0, 1)],
  /** Centro (y, mm) desde el que cada fila mide su ángulo: va tras las 16 teselas. */
  centre = (row: number) => HALF[tiles[16 * 65 * 91 * 4 + 2 * row + 1]];
const chart = read<{ point: number[]; direct: { row: number; col: number; depth: number; bounds: number[] } }[]>(CHART);
for (const f of chart) {
  // Pie sobre la piel: p − d·∇d/|∇d|², con el gradiente por diferencias a 1,5 mm.
  const d = depthAt(f.point),
    slope = [0, 1, 2].map((k) => {
      const at = (s: number) => depthAt(f.point.map((v, a) => (a === k ? v + s : v)));
      return (at(1.5) - at(-1.5)) / 3;
    }),
    size = slope.reduce((s, v) => s + v * v, 0),
    [x, y, z] = f.point.map((v, k) => v - (d * slope[k]) / size),
    row = (z + 210) / 1.5,
    r = Math.floor(row),
    turn = Math.atan2(y - centre(r) - (row - r) * (centre(r + 1) - centre(r)), x) / (2 * Math.PI),
    col = 512 * (turn - Math.floor(turn)),
    c = Math.floor(col);
  f.direct = {
    row,
    col,
    depth: -d,
    bounds: bounds.map((face) => {
      const at = (i: number) => face[i * 512 + (c % 512)] * (1 - col + c) + face[i * 512 + ((c + 1) % 512)] * (col - c);
      return at(r) * (1 - row + r) + at(r + 1) * (row - r);
    }),
  };
  console.log(`carta: fila ${row.toFixed(2)}, columna ${col.toFixed(2)}, caras ${f.direct.bounds.map((v) => v.toFixed(2)).join(' y ')} mm`);
}
save(CHART, chart);
