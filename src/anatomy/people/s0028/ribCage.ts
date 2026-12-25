import { clamp, smoothstep, type Vec3 } from '../../../core/vec3';
import { nodeSin, type CompressionNode } from '../../compression';
import type { createSourceQueries } from './atlas';

/**
 * La parrilla costal es rígida (decisión 561). La cara convexa hunde la piel, la grasa y el músculo, pero las costillas no se doblan
 * con ella: sin esto la cara interna de la pared quedaba sobre un arco concéntrico con la sonda y cada costilla giraba con él, la
 * izquierda «\» y la derecha «/», 15–30° cada una, cuando en el cuerpo sin comprimir son paralelas a menos de 4°.
 *
 * Aquí la hoja que pasa por sus crestas se mueve como un plano: una recta del plano de imagen va a otra recta, nivelada hasta
 * `LEVEL_MAX`; lo que pase de ahí se ve como inclinación. Su empuje medio es el del contacto o, si es más, el que deja sin aplastar el
 * tejido de encima (`KEEP`). Donde la cara interna de la pared queda más honda que entre las costillas, el músculo de debajo se
 * comprime como el de encima. Solo cambia la tabla por nodo que ya viaja a la GPU.
 */

// Todos los valores de este bloque se eligieron a mano; ninguno es una medida. [ESTIMADO]
/** Empuje medio (mm) sobre las costillas con que la hoja manda entera: una en el borde de la cara, sin apretar, no sostiene nada. */
const ENGAGED_MM = 3;
/** Hondura (mm) de la línea dentro de la costilla con que cuenta entera: entra y sale del sector sin saltos. */
const FULL_DEPTH_MM = 0.6;
/**
 * Anchura (mm) en la imagen con que una costilla sostiene la pared: entera entre `[1]` y `[2]`, nada fuera de `[0]` y `[3]`. Cortada de
 * través ocupa 10–17. La punta de una flotante, unos 5, cede con el flanco; una cortada a lo largo, más de 25, no tiene cresta que nivelar.
 */
const ACROSS_MM = [5, 8.5, 20, 27] as const;
/** La hoja pasa esto (mm) por encima de la entrada media de las líneas en la costilla: su cresta. */
const CREST_MM = 1.5;
/** Alcance lateral (nodos, unos 60 mm) con que una costilla sostiene la pared de al lado. [ESTIMADO] */
const REACH = 46;
/** Inclinación que el operador absorbe al apoyar la sonda (pendiente, 11°). [ESTIMADO] */
const LEVEL_MAX = 0.2;
/** Varianza lateral (mm²) que amortigua la recta de una sola costilla; dos dan unos 480. */
const LEVEL_VARIANCE_MM2 = 50;
/** Con poco empuje se nivela menos (mm de empuje por unidad de pendiente): el giro no levanta la pared en el otro lado. */
const PUSH_PER_SLOPE_MM = 30;
/** El tejido entre la sonda y la costilla conserva al menos esta parte de su espesor: con más, la hoja baja y se inclina. [ESTIMADO] */
const KEEP = 0.55;
/** Brazo mínimo (mm) con que se inclina la hoja cuando una costilla topa con la piel. */
const LEVER_MM = 15;
/** Más allá de las costillas la piel cede menos que la hoja: la pared pasa de una a otra con una curva de ± estos mm, sin esquina. [ESTIMADO] */
const BEND_MM = 6;

/** Primera costilla bajo un nodo: distancia (mm) a la que entra la línea y cuánto cuenta (0–1). */
export type RibHit = readonly [entryMm: number, weight: number] | null;

/** Media de `f` con los pesos `w`; un nodo sin peso no se consulta. */
const average = (w: readonly number[], f: (k: number) => number) =>
  w.reduce((m, v, k) => (v ? m + v * f(k) : m), 0) / w.reduce((a, b) => a + b, 0);

/** La tabla de compresión con las costillas rígidas; `inner`, distancia (mm) a la cara interna. Sin costilla que sostenga la pared sale igual. */
export function seatOnRibs(
  nodes: CompressionNode[],
  ribs: readonly RibHit[],
  R: number,
  halfSector: number,
  inner: readonly number[] = [],
): CompressionNode[] {
  const sin = nodes.map((_, k) => nodeSin(k, halfSector)),
    cos = sin.map((s) => Math.sqrt(1 - s * s)),
    r = ribs.map((rib) => R + (rib?.[0] ?? 0)),
    // Nodos seguidos que cruza la misma costilla hacia un lado.
    run = (k: number, step: number): number => (ribs[k] ? ribs[k][1] + run(k + step, step) : 0),
    held = ribs.map((rib, k) => {
      const width = rib ? (run(k, 1) + run(k, -1) - rib[1]) * r[k] * (sin[1] - sin[0]) : 0;
      return rib ? rib[1] * smoothstep(ACROSS_MM[0], ACROSS_MM[1], width) * (1 - smoothstep(ACROSS_MM[2], ACROSS_MM[3], width)) : 0;
    }),
    /** Apoyo de la costilla más cercana hasta `reach` nodos hacia un lado (0, hacia los dos). */
    support = (k: number, side: number, reach = REACH) =>
      Math.max(...held.map((w, j) => (side * (j - k) < 0 ? 0 : w * (1 - smoothstep(0, reach, Math.abs(j - k)))))),
    // Cuánto está cada nodo entre dos costillas, o bajo una.
    between = nodes.map((_, k) => (Number.isFinite(inner[k]) ? support(k, 1) * support(k, -1) : 0));
  if (!held.some((w) => w > 0)) return nodes;
  const mean = (f: (k: number) => number) => average(held, f),
    x0 = mean((k) => r[k] * sin[k]),
    y0 = mean((k) => r[k] * cos[k]),
    x = r.map((d, k) => d * sin[k] - x0),
    // La recta de las crestas en el cuerpo sin comprimir, de pendiente `body`, y bajo la sonda, empujada y nivelada.
    body = mean((k) => x[k] * (r[k] * cos[k] - y0)) / (mean((k) => x[k] ** 2) + LEVEL_VARIANCE_MM2),
    push = mean((k) => -nodes[k][1] * cos[k]),
    level = Math.min(LEVEL_MAX, push / PUSH_PER_SLOPE_MM),
    seen = body - clamp(body, -level, level),
    at = (k: number, y: number, slope: number) => (y0 - CREST_MM + y - slope * x0) / (cos[k] - slope * sin[k]) - R,
    rigid = nodes.map((_, k) => at(k, 0, body)),
    worst = (f: (k: number) => number) => Math.max(0, ...held.map((w, k) => w * f(k))),
    // Lo que falta para no aplastar de más el tejido de encima.
    deep = push + worst((k) => (KEEP * (rigid[k] - nodes[k][0]) - at(k, push, seen)) * (cos[k] - seen * sin[k])),
    // Bajo el borde de la cara la piel apenas se hunde y la costilla no puede bajar más que ella: la hoja entera se inclina lo justo,
    // para que siga recta y paralela a su vecina.
    lean = (side: number) =>
      worst((k) => (side * x[k] > 0 ? ((at(k, deep, seen) - rigid[k] + nodes[k][0]) * cos[k]) / Math.max(LEVER_MM, side * x[k]) : 0)),
    slope = seen + lean(-1) - lean(1),
    hold = nodes.map((_, k) => smoothstep(0, ENGAGED_MM, push) * Math.min(1, support(k, 1) + support(k, -1)));
  const seated = nodes.map(([s0, sD, D], k): CompressionNode => {
    const plane = rigid[k] - at(k, deep, slope),
      // La costilla no se curva: la hoja solo se dobla fuera de ella.
      width = 1e-6 + BEND_MM * (1 - support(k, 0, 3)),
      shift = Math.min(0, Math.max(plane, s0) + Math.max(0, width - Math.abs(plane - s0)) ** 2 / (4 * width));
    return [s0, sD + hold[k] * (shift - sD), Math.max(1, D + hold[k] * (rigid[k] - shift - D))];
  });
  // Hondura de la cara interna, medida desde la hoja nivelada, y la que tiene entre las costillas.
  const under = (k: number) => (R + inner[k] - seated[k][1]) * (cos[k] - slope * sin[k]),
    flat = average(between, under);
  return seated.map(([s0, sD, D], k) => {
    const over = Number.isFinite(inner[k]) ? hold[k] * (under(k) - flat) : 0,
      squeeze = (sD - s0) / D,
      // La hoja no se mueve: su compresión sigue hacia abajo, como mucho hasta la cara interna.
      most = Math.min(-sD, (squeeze * (inner[k] - sD - D)) / (1 + squeeze));
    if (!(over > 0 && most > 0)) return [s0, sD, D];
    const give = over / (1 + (over / most) ** 4) ** 0.25;
    return [s0, sD + give, D + give / squeeze];
  });
}

/** Lo que el contacto sabe de cada nodo: distancia (mm) a la piel y a la cara interna de la pared. */
interface FaceNode {
  readonly rs: number | null;
  readonly rW: number;
}
interface Frame {
  readonly curvatureCenter: Vec3;
  readonly axial: Vec3;
  readonly lateral: Vec3;
}
interface Face {
  readonly curvatureRadius: number;
  readonly halfSector: number;
}

export function createRibQueries({ s0028SourceValue }: Pick<ReturnType<typeof createSourceQueries>, 's0028SourceValue'>) {
  /** Primera costilla que cruza cada línea de la sonda en el tronco sin comprimir. */
  const hits = (face: readonly FaceNode[], { curvatureCenter, axial, lateral }: Frame, { curvatureRadius: R, halfSector }: Face) =>
    face.map(({ rs, rW }, k): RibHit => {
      if (rs === null) return null;
      const s = nodeSin(k, halfSector),
        c = Math.sqrt(1 - s * s),
        // Algunas costillas quedan 3–4 mm bajo la cara interna de la pared.
        end = Math.min(rW + 10, rs + 80);
      let entry = 0,
        deepest = 0,
        before = 16;
      for (let t = rs; t < end || deepest; t += 0.75) {
        const at = curvatureCenter.map((v, i) => v + (axial[i] * c + lateral[i] * s) * (R + t)) as Vec3,
          { d, label } = s0028SourceValue(at, 'thoracicBone');
        if (d < 0 && label < 25) {
          if (!deepest) entry = t - (0.75 * d) / (d - before);
          deepest = Math.max(deepest, -d);
        } else if (deepest) break;
        before = d;
      }
      return deepest ? [entry, Math.min(1, deepest / FULL_DEPTH_MM)] : null;
    });

  /** Reparto de la carga del contacto (`probe/contact.ts`) entre la pared y las costillas; `inner`, su cara interna sin saltos. */
  const s0028SeatWall = (
    nodes: CompressionNode[],
    face: readonly FaceNode[],
    inner: readonly number[],
    frame: Frame,
    tr: Face,
  ): CompressionNode[] => seatOnRibs(nodes, hits(face, frame, tr), tr.curvatureRadius, tr.halfSector, inner);
  return { s0028SeatWall };
}
