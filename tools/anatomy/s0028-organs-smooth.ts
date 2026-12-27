/**
 * Contornos idealizados de los órganos de s0028 que aún llevaban el de su máscara del TAC (decisión 564): riñones con su seno, bazo,
 * páncreas, tubo digestivo, músculo posterior, columna lumbar y torácica y pulmón, cuya base dibuja el diafragma. La máscara tiene
 * mellas y ondas de 1–4 mm que la imagen enseña como cápsulas a saltos, paredes que ondulan y una línea del diafragma rota.
 *
 *   node --import tsx tools/anatomy/s0028-organs-smooth.ts abdominal.gz thoracic.gz interior.json [--write]
 *   node --import tsx tools/anatomy/build-s0028-surfaces.ts
 *   npx prettier --write src/anatomy/s0028SurfaceData.ts src/anatomy/s0028WallData.ts src/anatomy/people/s0028/descriptor.ts
 *
 * Los tres archivos son la entrada, siempre la misma para no alisar dos veces: `git cat-file blob c91694b3:` de
 * `src/anatomy/s0028/abdominal-direct.gzip.bin`, `src/anatomy/s0028/thoracic-direct.gzip.bin` y
 * `src/anatomy/s0028RenalInteriorRuns.json`. De ellos salen solo los campos que este paso cambia, cada uno fijado por su hash; el
 * corazón, las costillas, el cartílago y la carta de pared se leen del árbol y no se escriben. El hígado con que se reparten el contacto
 * es también el de partida: el ideal va detrás y se asienta en estos contornos. Va tras las costillas y la pared, y se repite si cambian.
 * La cadena entera, en una orden: `s0028-ideal.ts`.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HALF, toHalf } from '../../src/anatomy/halfFloat';
import { S0028_KIDNEY_FRAMES } from '../../src/anatomy/people/s0028/cpu';
import { S0028_BUNDLE as B } from '../../src/anatomy/people/s0028/descriptor';
import { S0028_RENAL_CODES, s0028RenalRunCodes } from '../../src/anatomy/people/s0028/solids';
import { S0028_RENAL_INTERIOR as R } from '../../src/anatomy/s0028RenalInteriorData';
import { mix, smoothstep, type Vec3 } from '../../src/core/vec3';
import { distanceTo, gaussian, packAtlas, readAtlas, type Grid } from './s0028-atlas-file';
import { renalPyramids } from './s0028RenalPyramids';
import { encodeS0028RenalRuns, writeS0028RenalRuns } from './s0028RenalRuns';
import { loadS0028 } from './s0028Windows';

type Field = (typeof B.fields)[number];
type Name = Field['name'];
const MM = 1.5;
/** Radio (mm) de la unión suave con que dos órganos se aplanan al tocarse (como `s0028-organs-off-wall.ts`). */
const BLEND_MM = 2;
const MARGIN_MM = 0.25;
/** El bazo, algo más: la pared no respira, y el borde que la tocaba se quedaba quieto con ella. */
const SPLEEN_MARGIN_MM = 1;

/**
 * Desviación (mm) del alisado, radio (mm) del cierre previo (las mellas más estrechas que su doble desaparecen) y tope (mm) de lo que se
 * mueve el borde: los picos finos (el receso del pulmón, las apófisis de una vértebra) se quedan aunque el alisado se los lleve. El
 * volumen no cambia: la superficie alisada se desplaza entera lo que haga falta (`keepVolume`).
 */
const SHAPES: Partial<Record<Name, { sigma: number; close: number; reach: number; sha256: string }>> = {
  kidneyRight: { sigma: 4.5, close: 15, reach: Infinity, sha256: 'd119ed1ea88ca73c417465645a857858a4ef19ea99b38acf7d262274990ecdb2' },
  kidneyLeft: { sigma: 4.5, close: 15, reach: Infinity, sha256: 'f5f51f6022f5352ab6d2c3bd95c569e6e4670dd9fbc7fc4f68f26b18af0c142b' },
  spleen: { sigma: 4, close: 6, reach: 4, sha256: 'b6bb29bdcc8166d66db66ddc8ff19fc60c878dde9b485997dcff40306cd8dec9' },
  pancreas: { sigma: 3, close: 3, reach: 3, sha256: '39628c5e7b5e553943cd5f21ac2f7d50830492df48985eca2ca396bcbd341920' },
  digestiveTract: { sigma: 2.5, close: 0, reach: 3, sha256: 'b4a0f682371272ff5d482782df4e7f90e3b5064432b044bef931a6741c597838' },
  posteriorMuscle: { sigma: 3, close: 0, reach: 3, sha256: 'f1c73da5bdbec6e6c4e834b53554bed54a4c5aeaa62b11fabfa07527d07fc275' },
  lumbarSacralBone: { sigma: 2.2, close: 0, reach: 1.5, sha256: 'afb23af1cc9b77d5091902af020c1fc3687773e56c5a2e37c56aa89d444bf582' },
  thoracicBone: { sigma: 2.2, close: 0, reach: 1.5, sha256: '0bd3183d291be7c6a8dc4c22a2a870022f6c0de4f8f6b343aee9a3f2b6e2e32b' },
  lung: { sigma: 3.5, close: 0, reach: 1.25, sha256: 'b7f3c6a635d9c39f32d6c0e63e4d0ab8d32cbbe4c43ee744079d2994720b3855' },
};
/** El seno se alisa menos: sus prolongaciones hacia los cálices miden unos milímetros. */
const SINUS_SIGMA_MM = 2;
/** Normal del plano largo de cada riñón visto desde el flanco (derecho, izquierdo): el de las ventanas renal, hepatorrenal y esplenorrenal. */
const FLANK_PLANE: readonly Vec3[] = [
  [0.16, 0.91, 0.385],
  [-0.28, 0.91, 0.3],
];
/** Los rótulos del seno (grasa, colector) se deciden por mayoría suave en torno a cada vóxel. */
const LABEL_SIGMA_MM = 2.5;

/** Medio grosor de partida (mm) del antro en ayunas, transición al cuerpo gástrico y alisado de la superficie media. */
const ANTRUM_HALF_MM = 7;
const ANTRUM_MM = [10, 16] as const;
const ANTRUM_SIGMA_MM = 6;

const smax = (a: number, b: number) => {
  const h = Math.max(BLEND_MM - Math.abs(a - b), 0) / BLEND_MM;
  return Math.max(a, b) + (h * h * BLEND_MM) / 4;
};
const fieldOf = (name: Name) => B.fields.find((f) => f.name === name)!;
const wordsOf = (raw: Uint8Array) => new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
const [abdominalPath, thoracicPath, interiorPath] = process.argv.slice(2);
const source = { abdominal: wordsOf(readAtlas(abdominalPath)), thoracic: wordsOf(readAtlas(thoracicPath)) };
const target = {
  abdominal: wordsOf(readAtlas('src/anatomy/s0028/abdominal-direct.gzip.bin')),
  thoracic: wordsOf(readAtlas('src/anatomy/s0028/thoracic-direct.gzip.bin')),
};
const at = (f: Field, i: number, j: number, k: number) => {
  const [W, H] = B[f.asset].textureDimensions;
  return 2 * ((k + f.offset[2]) * W * H + (j + f.offset[1]) * W + i + f.offset[0]);
};
function each(f: Field, visit: (i: number, j: number, k: number, c: number) => void): void {
  const [n0, n1, n2] = f.dimensions;
  for (let k = 0, c = 0; k < n2; k++) for (let j = 0; j < n1; j++) for (let i = 0; i < n0; i++, c++) visit(i, j, k, c);
}
/** Los nodos de la columna torácica en `thoracicBone`: T1 a T12. Las costillas del mismo campo no se tocan. */
const isVertebra = (label: number) => label >= 25 && label <= 36;
/** Lo que este paso cambia de cada campo; el resto de sus nodos queda como esté en el árbol. */
const changes = (name: Name, label: number) =>
  name === 'thoracicBone' ? isVertebra(label) : name === 'lumbarSacralBone' ? label <= 5 : true;

/** Un campo con margen alrededor: el cierre y el alisado miran más allá de su caja, donde la distancia sigue creciendo. */
const PAD = 14;
interface Volume {
  readonly f: Field;
  readonly N: Grid;
  readonly d: Float64Array;
}
const cellOf = (N: Grid, i: number, j: number, k: number) => ((k + PAD) * N[1] + j + PAD) * N[0] + i + PAD;
function read(name: Name): Volume {
  const f = fieldOf(name),
    N = f.dimensions.map((n) => n + 2 * PAD) as unknown as Grid,
    d = new Float64Array(N[0] * N[1] * N[2]).fill(16),
    hash = createHash('sha256');
  const words = source[f.asset];
  const row: number[] = [];
  each(f, (i, j, k) => {
    const w = at(f, i, j, k),
      label = HALF[words[w + 1]];
    if (!changes(name, label)) return;
    d[cellOf(N, i, j, k)] = HALF[words[w]];
    row.push(words[w]);
  });
  const sha = hash.update(new Uint8Array(new Uint16Array(row).buffer)).digest('hex');
  const pinned = SHAPES[name]!.sha256;
  if (sha !== pinned) throw new Error(`${name}: este paso parte del campo de c91694b3 (${sha})`);
  return { f, N, d };
}
/** Distancia con signo (mm) al borde de `mask`, en vóxeles enteros: solo para operar con radios grandes. */
const signed = (mask: Uint8Array, N: Grid): Float64Array => {
  const out = distanceTo(mask, N, MM),
    inside = distanceTo(
      Uint8Array.from(mask, (m) => 1 - m),
      N,
      MM,
    );
  return out.map((d, c) => (d > 0 ? d - MM / 2 : MM / 2 - inside[c]));
};
/** Cierre de radio r: la unión del campo con lo que ninguna bola de ese radio alcanza desde fuera. */
function close(d: Float64Array, N: Grid, r: number): Float64Array {
  if (!r) return d;
  const near = signed(
    Uint8Array.from(d, (v) => (v < 0 ? 1 : 0)),
    N,
  );
  const beyond = distanceTo(
    Uint8Array.from(near, (v) => (v >= r ? 1 : 0)),
    N,
    MM,
  );
  return d.map((v, c) => (near[c] >= r ? v : Math.min(v, r - beyond[c])));
}
const inside = (d: Float64Array) => d.reduce((n, v) => n + (v < 0 ? 1 : 0), 0);
/** La superficie de nivel del campo alisado que encierra `cells` vóxeles, llevada a cero. Los de `lost` no cuentan: los ocupa otro. */
function keepVolume(d: Float64Array, cells: number, lost?: Uint8Array): Float64Array {
  let [lo, hi] = [-6, 6];
  for (let n = 0; n < 30; n++) {
    const c = (lo + hi) / 2;
    if (d.reduce((sum, v, i) => sum + (v < c && !lost?.[i] ? 1 : 0), 0) < cells) lo = c;
    else hi = c;
  }
  return d.map((v) => v - hi);
}

const { scene } = loadS0028();
const regional = scene.person.cpu.regional!;
const nodeAt = (f: Field, i: number, j: number, k: number) =>
  [f.originMm[0] + i * MM, f.originMm[1] + j * MM, f.originMm[2] + k * MM] as Vec3;
/** Lo que un nodo sobresale por dentro de la pared medida (mm; negativo, dentro de ella). 16 donde la carta no mide. */
const clearOfWall = (p: Vec3, estimated = false): number => {
  const q = regional.s0028WallAt(p);
  return q?.kind === 'known' && (estimated || !q.estimated) ? q.depthMm - q.interfaceMm : 16;
};
/** Los nodos que la pared le quita al bazo: lo que pierde ahí lo recupera en el resto de su contorno. */
function inWall({ f, N, d }: Volume): Uint8Array {
  const out = new Uint8Array(d.length);
  each(f, (i, j, k) => {
    if (clearOfWall(nodeAt(f, i, j, k), true) < SPLEEN_MARGIN_MM) out[cellOf(N, i, j, k)] = 1;
  });
  return out;
}
/** El pulmón se alisa junto con la pared en que se apoya y luego se le resta: alisado solo, la pleura se despegaba de ella. */
function withWall({ f, N, d }: Volume): Float64Array {
  const out = d.slice();
  each(f, (i, j, k) => {
    const c = cellOf(N, i, j, k);
    if (d[c] > 0 && d[c] < 16) out[c] = Math.min(d[c], clearOfWall(nodeAt(f, i, j, k)));
  });
  return out;
}

/** Junto a la cava y la aorta (mm al eje; se funde en `KEEP_FADE_MM`) el pulmón se queda como estaba: corta la cava dilatada, y moverlo
 * cambiaba hasta 0,5 mm el diámetro que mide el examen y mordía la aorta. */
const KEEP_MM = { ivcInfra: 20, ivcSupra: 20, aorta: 14 } as const;
const KEEP_FADE_MM = 8;
const kept = (Object.keys(KEEP_MM) as (keyof typeof KEEP_MM)[]).flatMap((id) => {
  const nodes = scene.vesselById.get(id)!.tube.nodes;
  return nodes.slice(1).map((n, i) => [nodes[i].p, n.p, KEEP_MM[id]] as const);
});
function keepAtVessels({ f, N, d }: Volume, next: Float64Array): Float64Array {
  const out = next.slice();
  each(f, (i, j, k) => {
    const p = nodeAt(f, i, j, k),
      c = cellOf(N, i, j, k);
    let beyond = Infinity;
    for (const [a, b, mm] of kept) beyond = Math.min(beyond, segmentDistance(p, a, b) - mm);
    const t = Math.min(1, Math.max(0, beyond / KEEP_FADE_MM));
    out[c] = d[c] + (next[c] - d[c]) * t * t * (3 - 2 * t);
  });
  return out;
}
function segmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const u = b.map((v, i) => v - a[i]),
    q = p.map((v, i) => v - a[i]),
    t = Math.min(1, Math.max(0, (u[0] * q[0] + u[1] * q[1] + u[2] * q[2]) / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2 || 1)));
  return Math.hypot(...q.map((v, i) => v - u[i] * t));
}

/** Los vasos interlobares cada milímetro: las pirámides se apartan de ellos. */
const renalVessels = scene.vessels
  .filter((v) => v.id.startsWith('interlobar'))
  .flatMap(({ tube: { nodes } }) =>
    nodes.slice(1).flatMap((n, i) => {
      const a = nodes[i],
        steps = Math.ceil(Math.hypot(...n.p.map((v, k) => v - a.p[k])));
      return Array.from({ length: steps + 1 }, (_, s) => {
        const t = s / steps;
        return [a.p.map((v, k) => v + (n.p[k] - v) * t) as Vec3, a.r + (n.r - a.r) * t] as const;
      });
    }),
  );

const smooth = new Map<Name, Volume & { readonly raw: Float64Array }>();
for (const [name, { sigma, close: r, reach }] of Object.entries(SHAPES) as [Name, NonNullable<(typeof SHAPES)[Name]>][]) {
  if (name.startsWith('kidney')) continue;
  const v = read(name),
    closed = close(name === 'lung' ? withWall(v) : v.d, v.N, r);
  const even = keepVolume(
    gaussian(closed, v.N, sigma / MM),
    inside(name === 'lung' ? closed : v.d),
    name === 'spleen' ? inWall(v) : undefined,
  );
  // El tope se mide contra el campo cerrado, algo alisado (1 mm) para que tampoco los picos conserven el escalón del vóxel.
  const own = gaussian(closed, v.N, 1 / MM);
  const next = even.map((d, c) => -smax(-Math.max(d, own[c] - reach), -(own[c] + reach)));
  smooth.set(name, {
    ...v,
    raw: v.d,
    d: name === 'lung' ? keepAtVessels(v, next) : name === 'digestiveTract' ? fastingAntrum(v, next) : next,
  });
}

/**
 * El antro en ayunas sigue una superficie media lisa, con el canto romo. Alisado como un volumen cualquiera se afinaba hacia los
 * lados y su luz acababa en cuña. En el tramo distal (478) las dos paredes se separan más en el centro que junto a los extremos.
 * Se aplica donde el estómago mide menos de `ANTRUM_MM[0]` de medio grosor y se funde con el resto hasta `ANTRUM_MM[1]`.
 */
function fastingAntrum({ f, N }: Volume, d: Float64Array): Float64Array {
  const [nx, , nz] = N,
    flat: Grid = [nx, nz, 1],
    column = () => new Float64Array(nx * nz),
    [thick, mid] = [column(), column()],
    out = d.slice();
  const stomach = new Uint8Array(d.length);
  each(f, (i, j, k) => {
    const c = cellOf(N, i, j, k);
    stomach[c] = HALF[source[f.asset][at(f, i, j, k) + 1]] % 128 === 1 ? 1 : 0;
    if (!stomach[c] || d[c] >= 0) return;
    const q = (k + PAD) * nx + i + PAD;
    thick[q]++;
    mid[q] += f.originMm[1] + j * MM;
  });
  const print = gaussian(
    signed(
      Uint8Array.from(thick, (n) => (n ? 1 : 0)),
      flat,
    ),
    flat,
    ANTRUM_SIGMA_MM / MM / 2,
  );
  /** Media suave de una medida de las columnas, lejos del canto, donde la mide bien. */
  const spread = (value: (q: number) => number) => {
    const weight = Float64Array.from(print, (e, q) => (e < -4 && thick[q] ? 1 : 0)),
      sum = gaussian(
        weight.map((w, q) => (w ? value(q) : 0)),
        flat,
        ANTRUM_SIGMA_MM / MM,
      ),
      total = gaussian(weight, flat, ANTRUM_SIGMA_MM / MM);
    return sum.map((v, q) => (total[q] > 1e-4 ? v / total[q] : NaN));
  };
  const half = spread((q) => (thick[q] * MM) / 2),
    y = spread((q) => mid[q] / thick[q]);
  each(f, (i, j, k) => {
    const c = cellOf(N, i, j, k),
      q = (k + PAD) * nx + i + PAD;
    if (!stomach[c] || !(half[q] < ANTRUM_MM[1])) return;
    // [ESTIMADO] Del centro (x,z LAS = 17,−98 mm) al canto distal, en 24 mm, el semiespesor objetivo baja de 9,5 a 6 mm.
    // Caben dos paredes de 4–4,5 mm y la luz. Fundir el óvalo a 17–35 mm del centro y al ensancharse el cuerpo (7–11 mm)
    // para que tampoco aparezca un escalón entre el antro y el cuerpo en el corte sagital.
    const radius = Math.hypot(f.originMm[0] + i * MM - 17, f.originMm[2] + k * MM + 98),
      oval = mix(9.5, 6, smoothstep(0, 24, radius)),
      weight = (1 - smoothstep(17, 35, radius)) * (1 - smoothstep(ANTRUM_HALF_MM, 11, half[q])),
      h = mix(Math.max(half[q], ANTRUM_HALF_MM), oval, weight),
      slope = Math.hypot(1, (y[q + 1] - y[q - 1]) / 2 / MM || 0, (y[q + nx] - y[q - nx]) / 2 / MM || 0),
      slab = Math.hypot(Math.max(print[q] + h, 0), (f.originMm[1] + j * MM - y[q]) / slope) - h;
    out[c] = slab + (d[c] - slab) * smoothstep(ANTRUM_MM[0], ANTRUM_MM[1], half[q]);
  });
  return out;
}

// Riñones: el contorno entero (parénquima y seno) se cierra y se alisa como una sola pieza; el seno se le resta después, con la boca del
// hilio abierta. Así el borde convexo es una curva regular y el seno conserva su sitio.
const runs = JSON.parse(readFileSync(interiorPath, 'utf8')) as string[];
const labels: Uint8Array[] = [];
(['kidneyRight', 'kidneyLeft'] as const).forEach((name, side) => {
  const v = read(name),
    { N, f } = v,
    box = R.boxes[side],
    codes = s0028RenalRunCodes(runs[side], box.dimensions[0] * box.dimensions[1] * box.dimensions[2]),
    shift = box.originMm.map((o, a) => Math.round((o - f.originMm[a]) / MM));
  const label = new Uint8Array(v.d.length),
    cells: number[] = [];
  for (let x = 0, c = 0; x < box.dimensions[0]; x++)
    for (let y = 0; y < box.dimensions[1]; y++)
      for (let z = 0; z < box.dimensions[2]; z++, c++) {
        const at = cellOf(N, x + shift[0], y + shift[1], z + shift[2]);
        cells.push(at);
        label[at] = codes[c] & 7;
      }
  const sinusMask = label.map((l, c) => (l >= 3 && v.d[c] >= 0 ? 1 : 0)),
    sinus = signed(sinusMask, N),
    both = v.d.map((d, c) => Math.min(d, sinus[c]));
  const { sigma, close: r } = SHAPES[name]!;
  const solidRaw = close(both, N, r);
  const solid = keepVolume(gaussian(solidRaw, N, sigma / MM), inside(both));
  // Lo que el cierre añade junto al hilio es boca del seno si el seno le queda más cerca que el parénquima.
  const mouth = Uint8Array.from(v.d, (d, c) => (d >= 0 && sinus[c] < d ? 1 : 0));
  const hollow = keepVolume(gaussian(signed(mouth, N), N, SINUS_SIGMA_MM / MM), inside(signed(mouth, N)));
  const next = solid.map((d, c) => smax(d, -hollow[c]));
  smooth.set(name, { f, N, raw: v.d, d: next });
  // Rótulos: dentro, corteza salvo las pirámides alisadas; fuera, seno donde el hueco y el contorno entero lo contienen.
  // El 5 (corteza) y el 4 (médula) dentro del parénquima son su borde contra el seno: ahí no hay cápsula que dibujar.
  const soft = (l: number) =>
    gaussian(
      Float64Array.from(label, (x) => (x === l ? 1 : 0)),
      N,
      LABEL_SIGMA_MM / MM,
    );
  /** Lectura trilineal de un campo del volumen en un punto del cuerpo. */
  const reader = (g: Float64Array) => (p: Vec3) => {
    const q = p.map((x, a) => Math.min(N[a] - 1.001, Math.max(0, (x - f.originMm[a]) / MM + PAD))),
      a = q.map(Math.floor),
      t = q.map((x, n) => x - a[n]);
    let sum = 0;
    for (let n = 0; n < 8; n++) {
      const o = [n & 1, (n >> 1) & 1, n >> 2];
      sum += g[((a[2] + o[2]) * N[1] + a[1] + o[1]) * N[0] + a[0] + o[0]] * o.reduce((w, b, m) => w * (b ? t[m] : 1 - t[m]), 1);
    }
    return sum;
  };
  const bodyAt = (c: number): Vec3 => nodeAt(f, (c % N[0]) - PAD, (Math.floor(c / N[0]) % N[1]) - PAD, Math.floor(c / N[0] / N[1]) - PAD);
  const solidAt = reader(solid);
  const { distance: medulla } = renalPyramids(
    (p) => -solidAt(p),
    reader(hollow),
    cells.filter((c) => next[c] < 0).map(bodyAt),
    renalVessels,
    { center: S0028_KIDNEY_FRAMES[side].center, normal: FLANK_PLANE[side] },
  );
  const fatty = soft(3),
    fluid = soft(4),
    other = soft(5);
  for (const c of cells) {
    let l = 0;
    if (next[c] < 0) {
      const facing = hollow[c] < 3 && next[c] > -3 && hollow[c] < -solid[c];
      l = medulla(bodyAt(c)) < 0 ? (facing ? 4 : 2) : facing ? 5 : 1;
    }
    // Fuera, el seno.
    else if (hollow[c] < 0.75 && solid[c] < 0.75) l = fluid[c] > 0.5 ? 4 : other[c] > fatty[c] ? 5 : 3;
    label[c] = l;
  }
  labels.push(Uint8Array.from(cells, (c) => S0028_RENAL_CODES[label[c]]));
  const parenchyma = cells.filter((c) => next[c] < 0),
    pyramids = parenchyma.filter((c) => label[c] === 2 || label[c] === 4);
  console.log(`${name}: pirámides, ${((100 * pyramids.length) / parenchyma.length).toFixed(1)} % del parénquima`);
  console.log(
    `${name}: parénquima ${ml(inside(v.d))} → ${ml(inside(next))} ml; contorno entero ${ml(inside(both))} → ${ml(inside(solid))} ml`,
  );
});
function ml(cells: number) {
  return ((cells * MM ** 3) / 1000).toFixed(1);
}

// Contactos: un punto con dos dueños queda sin material. Entre dos campos de este paso, cada uno cede la mitad (la superficie media); contra
// lo que este paso no mueve, cede entero. La suma de los dos campos no baja de cero en ningún nodo, ni por tanto entre nodos.
const others = B.fields.filter((f) => !['gallbladder', 'aorta', 'inferior_vena_cava', 'portal_vein_and_splenic_vein'].includes(f.name));
/** Distancia de un campo en un nodo de otro: las rejillas están alineadas. `still`: solo la parte que este paso no mueve. */
function nodeOf(f: Field, g: Field, i: number, j: number, k: number): readonly [number, number, number] | null {
  const n = [i, j, k].map((v, a) => v + Math.round((f.originMm[a] - g.originMm[a]) / MM)) as [number, number, number];
  return n.every((v, a) => v >= 0 && v < g.dimensions[a]) ? n : null;
}
/** Los que quedan por dentro de toda la pared, medida o estimada, como los deja el paso de la pared (`s0028-wall-ideal.ts`). */
const WITHIN_WALL: readonly Name[] = ['spleen', 'digestiveTract', 'lung'];
/** El hueso gana a los vasos en la clasificación: alisado puede retirarse de ellos, no entrar. Tramos con su radio y la pared (mm). */
const lumens = scene.vessels.flatMap(({ tube: { nodes } }) =>
  nodes.slice(1).map((n, i) => [nodes[i].p, n.p, Math.max(n.r, nodes[i].r) + 2] as const),
);
const inVessel = (p: Vec3) => lumens.some(([a, b, r]) => segmentDistance(p, a, b) < r);
const packed: Partial<Record<Name, Float64Array>> = {};
for (const [name, { f, N, d, raw }] of smooth) {
  const next = new Float64Array(f.dimensions[0] * f.dimensions[1] * f.dimensions[2]);
  each(f, (i, j, k, c) => {
    let v = d[cellOf(N, i, j, k)];
    const own = v;
    if (own < 6)
      for (const g of others) {
        if (g.name === name && g.name !== 'thoracicBone' && g.name !== 'lumbarSacralBone') continue;
        const n = nodeOf(f, g, i, j, k);
        if (!n) continue;
        const mover = smooth.get(g.name),
          w = at(g, ...n),
          still = (g.name === 'liver' ? source : target)[g.asset];
        if (mover && g.name !== name) v = Math.max(v, smax(own, (own - mover.d[cellOf(mover.N, ...n)]) / 2));
        if (!mover || (g.name !== name && !changes(g.name, HALF[still[w + 1]]))) v = Math.max(v, smax(own, -HALF[still[w]]));
      }
    if (v < 6 && !['posteriorMuscle', 'lumbarSacralBone', 'thoracicBone'].includes(name)) {
      const p = nodeAt(f, i, j, k);
      v = Math.max(v, smax(own, (name === 'spleen' ? SPLEEN_MARGIN_MM : MARGIN_MM) - clearOfWall(p, WITHIN_WALL.includes(name))));
      // Una pared estimada no quita sitio a un órgano medido, pero lo que el cierre añade tampoco entra en ella.
      v = Math.max(v, Math.min(MARGIN_MM - clearOfWall(p, true), raw[cellOf(N, i, j, k)]));
    }
    if (name.endsWith('Bone') && Math.abs(v) < 6 && v < raw[cellOf(N, i, j, k)] && inVessel(nodeAt(f, i, j, k)))
      v = raw[cellOf(N, i, j, k)];
    next[c] = v;
  });
  packed[name] = next;
}

/** Distancia guardada: a 1/8 mm cerca del borde (hasta `fine`) y al milímetro lejos, hacia fuera, y nunca 0 (un empate que CPU y GPU
 * resolverían distinto). */
function stored(d: number, fine: number): number {
  const step = Math.abs(d) < fine ? 1 / 8 : 1,
    v = Math.min(16, Math.max(-16, Math.ceil(d / step) * step));
  return toHalf(v === 0 ? 1 / 16 : v);
}
for (const [name, next] of Object.entries(packed) as [Name, Float64Array][]) {
  const f = fieldOf(name),
    words = target[f.asset];
  let before = 0,
    after = 0,
    border = 0,
    sum = 0,
    worst = 0;
  each(f, (i, j, k, c) => {
    const w = at(f, i, j, k);
    if (!changes(name, HALF[words[w + 1]])) return;
    const old = HALF[source[f.asset][w]],
      word = stored(next[c], name === 'digestiveTract' ? 8 : 5); // los pliegues del estómago llegan a 7 mm del borde
    if (old < 0) before++;
    if (HALF[word] < 0) after++;
    if (Math.abs(old) < 0.8) {
      border++;
      sum += Math.abs(HALF[word] - old);
      worst = Math.max(worst, Math.abs(HALF[word] - old));
    }
    words[w] = word;
  });
  console.log(
    `${name}: ${ml(before)} → ${ml(after)} ml; el borde se mueve ${(sum / border).toFixed(2)} mm de media y ${worst.toFixed(1)} como mucho`,
  );
}
const write = process.argv.includes('--write');
const bytes = (words: Uint16Array) => new Uint8Array(words.buffer, words.byteOffset, words.byteLength);
packAtlas('abdominal', bytes(target.abdominal), write);
packAtlas('thoracic', bytes(target.thoracic), write);
const encoded = labels.map((l) => encodeS0028RenalRuns(l));
console.log('interior renal, caracteres', encoded.map((r) => r.length).join(' + '), 'antes', runs.map((r) => r.length).join(' + '));
if (write) writeS0028RenalRuns(encoded);
