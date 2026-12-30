import { smoothstep, type Vec3 } from '../../../core/vec3';
import type { TubeNode } from '../../primitives';
import { S0028_HEPATIC_BRANCHES, S0028_PORTAL_BRANCHES, S0028_TRUNKS } from '../../s0028TrunksData';
import type { DuctDef, VesselDef } from '../../vesselTree';
import { gallbladderPearSdf } from '../../organs/gallbladder';
import { S0028_GALLBLADDER } from './gallbladder';

/** Un extremo a esta distancia (mm) o menos del eje anterior de un vaso nacía o moría en él. */
const TOUCH_MM = 3;

interface Hit {
  /** Distancia al eje y longitud de arco del punto más cercano. */
  d: number;
  s: number;
  point: Vec3;
}
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, add(b, a, -1), t);
function setNodes(v: VesselDef, nodes: TubeNode[]): void {
  v.tube = { ...v.tube, nodes };
}
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function arcs(nodes: readonly TubeNode[]): number[] {
  let s = 0;
  return nodes.map((n, i) => (s += i ? distance(n.p, nodes[i - 1].p) : 0));
}

function closest(nodes: readonly TubeNode[], q: Vec3): Hit {
  const s = arcs(nodes);
  let best: Hit = { d: Infinity, s: 0, point: nodes[0].p };
  for (let i = 0; i + 1 < nodes.length; i++) {
    const a = nodes[i].p,
      ab = add(nodes[i + 1].p, a, -1),
      l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    const t = l2 ? Math.min(1, Math.max(0, ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1] + (q[2] - a[2]) * ab[2]) / l2)) : 0;
    const point = add(a, ab, t),
      d = distance(q, point);
    if (d < best.d) best = { d, s: s[i] + t * (s[i + 1] - s[i]), point };
  }
  return best;
}

/** Radio del eje a la longitud de arco `at`, lineal entre sus nodos. */
function radiusAt(nodes: readonly TubeNode[], at: number): number {
  const s = arcs(nodes),
    i = Math.min(nodes.length - 2, Math.max(0, s.findIndex((x) => x > at) - 1)),
    t = s[i + 1] > s[i] ? Math.min(1, Math.max(0, (at - s[i]) / (s[i + 1] - s[i]))) : 0;
  return nodes[i].r + (nodes[i + 1].r - nodes[i].r) * t;
}
/** El vaso que da nombre al id, no sus ramas procedurales, que lo comparten. */
const trunkOf = (vessels: readonly VesselDef[], id: string) => vessels.find((v) => v.id === id && v.flowFactor === undefined);
/** Nodo de tubo de una fila [x, y, z, r] de las tablas. */
const tubeNode = ([x, y, z, r]: readonly number[]): TubeNode => ({ p: [x, y, z], r });

/**
 * Troncos de s0028 desde sus propias máscaras (decisión 345): aorta, tronco portal, ramas portales derecha e izquierda y vena
 * esplénica dejan los hitos de la otra persona. Los vasos que nacían o morían en un tronco lo siguen: su extremo va al mismo
 * extremo del tronco nuevo, o al punto más cercano de su eje, y el desplazamiento se apaga linealmente hasta el otro extremo,
 * que se queda donde estaba. Sus propios hijos los siguen igual. Solo construcción: CPU, Worker y GPU reciben los mismos nodos.
 */
export function placeS0028Vessels(vessels: VesselDef[]): void {
  const before = new Map(vessels.map((v) => [v, v.tube.nodes]));
  /** Desplazamiento de cada vaso ya colocado, en función de la longitud de arco sobre su eje anterior. */
  const moved = new Map<VesselDef, (hit: Hit) => Vec3>();
  for (const v of vessels) {
    const trunk = (S0028_TRUNKS as Partial<Record<VesselDef['id'], readonly [number, readonly (readonly number[])[]]>>)[v.id];
    if (!trunk) continue;
    const old = before.get(v)!,
      length = arcs(old).at(-1)!,
      nodes = trunk[1].map(tubeNode);
    setNodes(v, nodes);
    // Las suprahepáticas conservan el área de flujo de referencia (decisión 392): la de su TAC (3,4 mm de radio la derecha,
    // frente a 5,6) es la segmentación de una vena fina y hacía la VSH 2,7 veces más rápida, plegada a la escala de partida. Igual la porta derecha
    // (decisión 551): con 3,9 mm de radio, menos que la izquierda, corría más que el tronco, y en la vena sana es al revés.
    if (!/^hv|^pvRight$/.test(v.id)) v.refRadius = trunk[0];
    moved.set(v, (hit) =>
      add(hit.s < 1e-6 ? nodes[0].p : hit.s > length - 1e-6 ? nodes[nodes.length - 1].p : closest(nodes, hit.point).point, hit.point, -1),
    );
  }
  for (;;) {
    const followers: [VesselDef, (hit: Hit) => Vec3][] = [];
    for (const v of vessels) {
      if (moved.has(v)) continue;
      const old = before.get(v)!,
        s = arcs(old),
        length = s[s.length - 1];
      // Cada extremo sigue al vaso ya colocado cuyo eje anterior toca más de cerca.
      const ends = [old[0].p, old[old.length - 1].p].map((q) => {
        let pull: Vec3 | null = null,
          near = TOUCH_MM;
        for (const [parent, shift] of moved) {
          const hit = closest(before.get(parent)!, q);
          if (hit.d <= near) [near, pull] = [hit.d, shift(hit)];
        }
        return pull;
      });
      if (!ends[0] && !ends[1]) continue;
      const shift = (at: number): Vec3 => lerp(ends[0] ?? [0, 0, 0], ends[1] ?? [0, 0, 0], at / length);
      setNodes(
        v,
        old.map((n, i) => ({ ...n, p: add(n.p, shift(s[i])) })),
      );
      followers.push([v, (hit) => shift(hit.s)]);
    }
    if (!followers.length) break;
    for (const [v, shift] of followers) moved.set(v, shift);
  }
  reroute(vessels);
  accompany(vessels, 'splenicArtery', 'portalSplenic');
  addOwnBranches(vessels);
  bendBeforeConfluence(vessels);
  for (const v of vessels)
    setNodes(
      v,
      v.tube.nodes.map((n) => layVein(v.id, n)),
    );
  flareHepaticVeins(vessels);
  shapePortalTree(vessels);
  fitJunctions(vessels);
  startRenalVeinsAtHilum(vessels);
}

/** Avance del pedículo portal sobre la cava (mm), en el plano de la subcostal portal. */
const PEDICLE_LIFT: Vec3 = [-0.4, 6.5, -0.9];
/**
 * El pedículo portal pasa por delante de la cava también cuando esta se dilata (decisión 529). Porta, arterias y vía biliar
 * se trasladan juntas: el campo es uniforme a lo largo del tronco y conserva su forma y su ángulo Doppler. Se apaga el triple de
 * rápido hacia la cabeza, para que la rama lateral izquierda no alcance la suprahepática izquierda, y no mueve las venas de la cava
 * ni la aorta.
 * [EXTRAPOLACIÓN PROPIA]
 */
export function liftPedicle(n: TubeNode): TubeNode {
  const [x, y, z] = n.p,
    away = Math.hypot(x + 10, 1.6 * y - 19, (z + 79) * (z > -79 ? 3 : 1));
  return { ...n, p: add(n.p, PEDICLE_LIFT, (1 - smoothstep(25, 100, away)) * smoothstep(-5, 5, y)) };
}

/** Tramos para los calibres de s0028, del hilio a la suprahepática derecha y antes de la aurícula, en z material. */
const IVC_MEASUREMENT_SPANS = [
  [-95, -36],
  [-6, 5],
] as const;
const IVC_PROFILE_TRANSITION_MM = 8;
/**
 * Recupera el perfil del TAC entre las dos zonas de medida (decisión 464). Cada zona usa el radio de referencia de la
 * fisiología. Fuera de ellas se recupera progresivamente el radio del tronco del TAC. Los cuatro extremos se insertan
 * tras el alisado y la interpolación `smoothRadius` une la transición en CPU y GPU.
 */
function shapeIvcBetweenMeasurementSites(vessels: VesselDef[]): void {
  const supra = trunkOf(vessels, 'ivcSupra');
  const ivc = trunkOf(vessels, 'ivcInfra');
  if (!supra || !ivc) return;
  const reference = supra.refRadius;
  const ends = IVC_MEASUREMENT_SPANS.flat();
  const nodes = ivc.tube.nodes.flatMap((n, k, all) => {
    const next = all[k + 1];
    if (!next) return [n];
    const anchors = ends
      .filter((z) => n.p[2] < z && next.p[2] > z)
      .map((z): TubeNode => {
        const t = (z - n.p[2]) / (next.p[2] - n.p[2]);
        return { p: [n.p[0] + t * (next.p[0] - n.p[0]), n.p[1] + t * (next.p[1] - n.p[1]), z], r: reference };
      });
    return [n, ...anchors];
  });
  setNodes(
    ivc,
    nodes.map((n) => {
      const z = n.p[2];
      const distanceToSite = Math.min(...IVC_MEASUREMENT_SPANS.map(([lo, hi]) => Math.max(0, lo - z, z - hi)));
      const weight = smoothstep(0, IVC_PROFILE_TRANSITION_MM, distanceToSite);
      const r = z > IVC_MEASUREMENT_SPANS[1][1] ? 0.85 * reference : n.r;
      return { ...n, r: reference + weight * (r - reference) };
    }),
  );
  // [EXTRAPOLACIÓN PROPIA] Los extremos se solapan fuera de los sitios de medida (603).
  // Al desplazar la entrada torácica hacia la izquierda y la cabeza, el eje del TAC sigue
  // cubierto y se reduce el saliente posterior de la cava al inspirar.
  const inlet = supra.tube.nodes[0];
  inlet.p = add(inlet.p, [2, 0, 1.5]);
  inlet.r = 0.7 * reference;
}

/**
 * La vena renal de s0028 nace en el hilio (decisión 389). El árbol común la hace nacer 15 mm dentro del seno con 2 mm de radio
 * (decisión 87, `RENAL_VEIN_SINUS_V`), pero el seno de su TAC llega hasta 26–28 mm del centro: los 10 mm afilados quedaban en
 * mitad del seno y la ventana renal mostraba una cuña negra de 10 × 16 mm, que se lee como una pelvis dilatada. Sin la red
 * interlobar continua (decisión 339, solo de `current`), ese nodo no es raíz de nadie: se quita y la vena empieza en el nodo
 * del hilio, con su calibre y su tapa redonda. Solo construcción.
 */
function startRenalVeinsAtHilum(vessels: VesselDef[]): void {
  for (const v of vessels)
    if ((v.id === 'renalVeinRight' || v.id === 'renalVeinLeft') && v.flowFactor === undefined && v.tube.nodes.length > 2)
      setNodes(v, v.tube.nodes.slice(1));
}

/** Nodo medio de la curva que sale de `a` hacia `u` y llega a `b` según `w` (Hermite); el alisado posterior la completa. */
function bend(a: TubeNode, u: Vec3, b: TubeNode, w: Vec3): TubeNode {
  const reach = distance(a.p, b.p) / 8;
  return { p: add(add(lerp(a.p, b.p, 0.5), u, reach / Math.hypot(...u)), w, -reach / Math.hypot(...w)), r: (a.r + b.r) / 2 };
}

/**
 * La porta idealizada (decisión 568): en el TAC sus uniones son tubos rectos que se cruzan en codo, con calibres que saltan. Aquí
 * la mesentérica entra en la dirección del tronco, la derecha sigue sin esquina en su rama anterior y el calibre decrece de la
 * confluencia a la periferia.
 * El área de flujo (`refRadius`) no cambia. Solo construcción.
 * [EXTRAPOLACIÓN PROPIA]
 */
function shapePortalTree(vessels: VesselDef[]): void {
  const [trunk, right, anterior, posterior] = ['pvTrunk', 'pvRight', 'pvRightAnterior', 'pvRightPosterior'].map(
      (id) => trunkOf(vessels, id)!.tube.nodes,
    ),
    along = (nodes: readonly TubeNode[], i: number): Vec3 => add(nodes[i].p, nodes[i - 1].p, -1),
    taper = (nodes: readonly TubeNode[], from: number, to: number) => {
      const s = arcs(nodes);
      nodes.forEach((n, i) => (n.r = from + ((to - from) * s[i]) / s.at(-1)!));
    };
  // El tronco sale de la confluencia sin su cuello y la mesentérica entra en él según su dirección: una Y, no un codo.
  trunk.splice(1, 2);
  taper(trunk, 5.7, 5.6);
  // Sin el atlas abdominal no hay mesentérica.
  const smv = trunkOf(vessels, 'portalSmv')?.tube.nodes,
    mouth = { p: trunk[1].p, r: 5 };
  smv?.push(bend(smv.at(-1)!, along(smv, smv.length - 1), mouth, along(trunk, 2)), mouth);
  // La derecha termina donde nace su rama anterior, que la continúa sin esquina (decisión 385).
  const birth = anterior[0];
  right.splice(-1, 1, birth);
  anterior[1].p = lerp(right.at(-2)!.p, birth.p, 1.5);
  // La izquierda conserva su calibre: si naciera tan ancha como la derecha, su flujo opuesto mancharía el color de la bifurcación.
  taper(right, 5.4, 3.6);
  // La posterior se abre de la derecha en una curva que no sale del plano de la epigástrica: antes se veía sólo su muñón.
  const out = along(right, 2);
  posterior.splice(1, 2, bend(posterior[0], add([0, -1, -0.2], out, 1 / Math.hypot(...out)), posterior[3], along(posterior, 4)));
  // Las ramas propias de los ejes que se han movido los siguen en su unión.
  for (const v of vessels)
    if (v.flowFactor !== undefined && /^pvRightPosterior|^hvMiddle/.test(v.id)) {
      const root = v.tube.nodes.at(v.id.startsWith('hv') ? -1 : 0)!;
      root.p = closest(trunkOf(vessels, v.id)!.tube.nodes, root.p).point;
    }
}

/** Plano de la ventana en que se toma cada suprahepática: normal y distancia al origen (mm), de su pose de inicio. */
const VEIN_WINDOWS: readonly [string, Vec3, number][] = [
  ['hvMiddle', [-0.4783, 0.2288, 0.8479], -9.46],
  ['hvRight', [0.3044, -0.9523, 0.0198], -1.76],
  ['hvLeft', [0.9992, 0.0403, 0.0037], -6.2],
];
/**
 * Las suprahepáticas siguen en el plano de su ventana hasta la periferia (decisiones 530 y 547). En el TAC se desvían de él
 * (la media, hasta 10 mm; la derecha, hasta 25 en su punta, que apenas se mueve): la imagen las cortaba con todo su calibre, en una
 * punta roma, y no llegaba a verse su división. No se mueven lo que está a más de 30 mm del plano ni la confluencia de la media y la
 * izquierda; la rama posterior de la derecha solo cambia en su unión, porque tendida entera atravesaría la rama portal posterior. La
 * tributaria de la izquierda no cambia: corre fuera del plano y tendida cruzaría la rama portal lateral.
 * [EXTRAPOLACIÓN PROPIA]
 */
export function layVein(id: string, n: TubeNode): TubeNode {
  if (id === 'hvLeftTributary') return n;
  const confluence = tubeNode(S0028_TRUNKS.hvCommonTrunk[1][0]).p;
  for (const [family, normal, offset] of VEIN_WINDOWS)
    if (id.startsWith(family)) {
      const away = n.p[0] * normal[0] + n.p[1] * normal[1] + n.p[2] * normal[2] - offset,
        laid = (1 - smoothstep(10, 30, Math.abs(away))) * smoothstep(0, 12, distance(n.p, confluence)),
        kept = id === 'hvRightPosterior' ? 1 - smoothstep(0, 12, distance(n.p, tubeNode(S0028_TRUNKS.hvRightPosterior[1].at(-1)!).p)) : 1;
      const p = add(n.p, normal, -0.85 * away * laid * kept);
      // [EXTRAPOLACIÓN PROPIA] La izquierda pasa por delante y por encima de la rama lateral de la porta.
      // La curva se anula en la confluencia y en la punta, sin desplazamiento lateral (605).
      const lift = id === 'hvLeft' ? 1 - smoothstep(0, 35, distance(n.p, [-6, 32, -40])) : 0;
      return { ...n, p: lift ? add(p, [0, 3, 3], lift) : p };
    }
  return n;
}

/**
 * La izquierda llega a la confluencia en línea recta desde 28 mm antes. Un nodo a 13 mm deja que `layVein` la tienda hasta ahí: sin él,
 * salía de su plano en ese tramo y la desembocadura se veía estrangulada (decisión 547). Entra en el tronco común 7 mm después que la
 * media: así la cortan a la vez su ventana y la del eje largo de la cava, que pasa por el centro de esta (548). Su tributaria la sigue
 * en la unión. La media también llega recta, sin los dos nodos anteriores al último (568): su codo rozaba la cava en la intercostal portal.
 */
function bendBeforeConfluence(vessels: VesselDef[]): void {
  const [left, trunk, tributary] = ['hvLeft', 'hvCommonTrunk', 'hvLeftTributary'].map((id) => trunkOf(vessels, id)!.tube.nodes),
    p = lerp(trunk[0].p, trunk[1].p, 7 / distance(trunk[0].p, trunk[1].p)),
    b = left.pop()!,
    a = left.at(-1)!,
    t = 1 - 13 / distance(a.p, p),
    end = tributary.at(-1)!;
  left.push({ p: lerp(a.p, p, t), r: a.r + (b.r - a.r) * t }, { ...b, p });
  end.p = closest(left, end.p).point;
  trunkOf(vessels, 'hvMiddle')!.tube.nodes.splice(6, 2);
}

const HEPATIC_TRUNKS = new Set(['hvRight', 'hvMiddle', 'hvLeft']);
/** Calibre mínimo (radio, mm) con que una suprahepática principal llega a la cava, y tramo final en que se abre hasta él. */
const HEPATIC_MOUTH_MM = 4;
const HEPATIC_FLARE_MM = 25;
/** Calibre (radio, mm) con que una tributaria llega a su vena: el de dos hijas iguales de una madre de 3,6 mm (ley de Murray). */
const TRIBUTARY_MOUTH_MM = 2.9;
/**
 * Suprahepáticas idealizadas (decisión 365): el calibre de cada vena y de cada tributaria propia nunca disminuye hacia su
 * desembocadura, y las tres principales se abren en sus últimos 25 mm hasta 8 mm de diámetro al menos. Medido en su TAC, la
 * derecha llegaba a 7,2 mm a medio trayecto y se estrechaba a 5,6 antes de la cava: en la imagen, un palo en lugar de una vena que
 * se abre al confluir. Desde la decisión 530 una curva las acota por arriba: a medio trayecto quedan algo más finas que en el TAC.
 * El tronco común no es más fino que las venas que recibe. Los nodos van de la punta a la unión. El radio de
 * referencia (el área de flujo) no cambia. La velocidad local sí depende de la sección donde se coloque la puerta.
 */
function flareHepaticVeins(vessels: VesselDef[]): void {
  let mouth = 0;
  for (const v of vessels) {
    if (!v.id.startsWith('hv') || v.id === 'hvCommonTrunk') continue;
    const nodes = v.tube.nodes,
      s = arcs(nodes),
      length = s[s.length - 1],
      open = HEPATIC_TRUNKS.has(v.id) && v.flowFactor === undefined;
    let widest = 0;
    setNodes(
      v,
      nodes.map((n, k) => {
        const t = Math.min(1, (length - s[k]) / HEPATIC_FLARE_MM),
          flared = open ? HEPATIC_MOUTH_MM + (n.r - HEPATIC_MOUTH_MM) * t * t * (3 - 2 * t) : n.r;
        widest = Math.max(widest, n.r, flared);
        // Decrece de la desembocadura a la punta, como una vena que reparte su caudal entre sus tributarias (decisión 530).
        const tip = nodes[0].r;
        return { ...n, r: Math.min(widest, tip + ((open ? HEPATIC_MOUTH_MM : TRIBUTARY_MOUTH_MM) - tip) * (s[k] / length) ** 0.6) };
      }),
    );
    if (open && v.id !== 'hvRight') mouth = Math.max(mouth, widest);
  }
  for (const v of vessels)
    if (v.id === 'hvCommonTrunk')
      setNodes(
        v,
        v.tube.nodes.map((n) => ({ ...n, r: Math.max(n.r, mouth) })),
      );
}

/** Radio (mm) con que se apaga la punta de una rama propia: por debajo de la resolución, sin acabar en una bola. */
const BRANCH_TIP_MM = 0.6;
/**
 * Ramas propias de s0028 que su TAC muestra además de las que tienen nombre: portales (decisión 357, del origen a la punta) y
 * tributarias suprahepáticas (decisión 358, de la punta a la unión). Como las procedurales, comparten el id de su madre (su
 * velocidad por `flowFactor`, su pared más fina) y no definen su área; van al final de la lista, tras las madres, y las
 * procedurales ocupan los tubos que queden.
 */
function addOwnBranches(vessels: VesselDef[]): void {
  const add = (mother: string, nodes: readonly (readonly number[])[], tip: number) => {
    const parent = trunkOf(vessels, mother);
    if (!parent) return;
    vessels.push({
      id: parent.id,
      tube: { kind: 'tube', nodes: nodes.map(([x, y, z, r], i) => ({ p: [x, y, z], r: i === tip ? BRANCH_TIP_MM : r })), apScale: 1 },
      refRadius: nodes[nodes.length - 1 - tip][3],
      profileN: parent.profileN,
      wallTissue: parent.wallTissue,
      wallMm: Math.max(0.4, parent.wallMm * 0.7),
      flowFactor: 0.85,
    });
  };
  for (const [mother, nodes] of S0028_PORTAL_BRANCHES) add(mother, nodes, nodes.length - 1);
  for (const [mother, nodes] of S0028_HEPATIC_BRANCHES) add(mother, nodes, 0);
}

/**
 * Ninguna vena ni rama portal llega a otra más gruesa que ella en ese punto: el radio de su extremo no pasa del de la luz en la
 * que desemboca o de la que nace. Con el radio medido en su propio eje, una tributaria de 3,9 mm que desemboca en un tramo de
 * 2,8 dejaba un nudo oscuro en la unión.
 */
function fitJunctions(vessels: VesselDef[]): void {
  const family = (v: VesselDef) => (v.id.startsWith('hv') ? 'hv' : v.id.startsWith('pv') || v.id.startsWith('portal') ? 'pv' : null);
  for (const v of vessels) {
    const kin = family(v);
    if (!kin) continue;
    const nodes = v.tube.nodes.map((n) => ({ ...n }));
    for (const end of [0, nodes.length - 1]) {
      let limit = Infinity;
      for (const other of vessels) {
        if (other === v || family(other) !== kin) continue;
        const axis = other.tube.nodes,
          s = arcs(axis),
          hit = closest(axis, nodes[end].p);
        // Solo si llega al interior del otro eje: dos extremos que se tocan son hermanos o continuación, no madre e hija.
        if (hit.d > 2.5 || hit.s < 2 || hit.s > s[s.length - 1] - 2) continue;
        // Radio de la otra luz en ese punto, lineal entre sus nodos.
        limit = Math.min(limit, radiusAt(axis, hit.s));
      }
      if (limit < nodes[end].r) nodes[end].r = limit;
    }
    setNodes(v, nodes);
  }
}

/**
 * Vasos sin máscara cuyo trayecto heredado de la otra persona atravesaba la luz de otro vaso de s0028 (decisión 354): nodos
 * interiores (x, y, z, radio) en mm LAS; los extremos marcados con `keep` conservan el que ya tenían (su unión o su órgano).
 * - `portalSmv`: seguida corte a corte en el propio TAC (su realce portal, 130–150 HU) desde la confluencia: baja por delante del
 *   hueco entre la cava y la aorta, no por dentro de la cava. Entera de la tabla, sin su ondulación de 2 mm a la altura de −120;
 *   `shapePortalTree` la lleva hasta el tronco portal.
 * - `sma`, `renalArteryRight` y las hepáticas: no se distinguen en esta fase del TAC. Trazadas por relación anatómica [EXTRAPOLACIÓN PROPIA]: la
 *   mesentérica nace de la cara anterior de la aorta, cruza por delante de la vena renal izquierda y baja a la izquierda de su
 *   vena; la renal derecha pasa por detrás de la cava. La hepática común atravesaba el tronco portal por su centro: sale del
 *   tronco celíaco por encima de la confluencia y queda por delante de la porta, y la hepática propia continúa desde ahí.
 * - Tríada portal (decisiones 409, 412 y 479): la hepática propia acompaña a la porta por detrás del colédoco. En el hilio es
 *   más fina que el conducto y su curva deja un tramo corto en eje largo. Sigue a la porta derecha hasta su rama anterior.
 */
const ROUTES: Partial<Record<VesselDef['id'], { keep: readonly ('first' | 'last')[]; nodes: readonly (readonly number[])[] }>> = {
  portalSmv: {
    keep: [],
    nodes: [
      [-0.5, 21, -174, 2],
      [1, 21.4, -156, 2.6],
      [2.3, 21.8, -147, 3.2],
      [1.8, 20.6, -138, 3.8],
      [1.7, 19.5, -129, 4.4],
      [0.6, 19.5, -111, 4.9],
      [1.7, 18.4, -102, 5],
    ],
  },
  sma: {
    keep: ['first', 'last'],
    nodes: [
      [15, 6, -107, 3.3],
      [12, 20, -116, 3.2],
      [11, 24, -126, 3.1],
      [10, 23, -145, 3],
      [9, 22, -170, 2.8],
      [-8, 16, -200, 2.5],
    ],
  },
  commonHepaticArtery: {
    keep: ['first'],
    nodes: [
      [2, 4.5, -76, 2.4],
      [1, 12, -73.5, 2.4],
      [-6, 21, -72.5, 2.4],
    ],
  },
  hepaticArtery: {
    keep: [],
    nodes: [
      [-6, 21, -72.5, 2.4],
      [-16.4, 22.7, -74, 2.08],
      [-24.6, 22.2, -72.2, 1.98],
      [-33.2, 21.1, -70, 2],
      [-41.2, 19.6, -66.7, 2],
      [-50.2, 18.1, -62.65, 1.96],
      [-59.5, 16.8, -56.3, 1.8],
      [-67, 16.4, -51, 1.8],
      [-69.5, 15.2, -46, 1.8],
    ],
  },
  renalArteryRight: {
    keep: ['first', 'last'],
    nodes: [
      [6, -11, -131, 3],
      [-3, -19, -132, 2.8],
      [-11, -23, -132, 2.6],
      [-24, -25, -133, 2.4],
    ],
  },
};
function reroute(vessels: VesselDef[]): void {
  for (const v of vessels) {
    const route = ROUTES[v.id];
    if (!route || v.flowFactor !== undefined) continue;
    const old = v.tube.nodes,
      inner = route.nodes.map(tubeNode);
    setNodes(v, [...(route.keep.includes('first') ? [old[0]] : []), ...inner, ...(route.keep.includes('last') ? [old.at(-1)!] : [])]);
  }
}

/** Separación entre una arteria sin máscara y la vena de la persona a la que acompaña (mm, hacia la cabeza). */
const COMPANION_MM = 5;

/**
 * Una arteria sin máscara acompaña a la vena de esta persona que sí la tiene: conserva su origen y sus radios, y recorre el eje de
 * la vena en sentido contrario, `COMPANION_MM` por encima. La esplénica de la otra persona atravesaba el riñón izquierdo de s0028;
 * en la anatomía real corre con su vena por el borde superior del páncreas hasta el hilio esplénico. [EXTRAPOLACIÓN PROPIA]
 */
function accompany(vessels: VesselDef[], artery: VesselDef['id'], vein: VesselDef['id']): void {
  const a = vessels.find((v) => v.id === artery),
    along = vessels.find((v) => v.id === vein)?.tube.nodes;
  if (!a || !along) return;
  const old = a.tube.nodes,
    path = [...along].reverse().slice(1, old.length);
  setNodes(a, [old[0], ...path.map((n, i) => ({ p: add(n.p, [0, 0, COMPANION_MM]), r: old[Math.min(i + 1, old.length - 1)].r }))]);
}

/** Tramos por tubo que recorre el shader de s0028 (el de la otra persona, `MAX_TUBE_SEGMENTS`). */
export const S0028_TUBE_SEGMENTS = 24;
/** Giro máximo entre dos tramos consecutivos de un eje suavizado (rad): por debajo no se ve la esquina con el moteado. */
const SMOOTH_TURN = (8 * Math.PI) / 180;
/** Vasos sin máscara propia cuyo eje, movido con los troncos, también se dibuja como curva. */
const SMOOTHED: readonly VesselDef['id'][] = ['portalSmv', 'sma', 'splenicArtery', 'renalVeinLeft', 'renalVeinRight'];

/** Punto de la Catmull-Rom centrípeta por p1 y p2 (vecinos p0 y p3) en t ∈ [0, 1]: pasa por los nodos y no hace bucles. */
function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const knot = (a: Vec3, b: Vec3) => Math.max(1e-3, Math.sqrt(distance(a, b)));
  const t1 = knot(p0, p1),
    t2 = t1 + knot(p1, p2),
    t3 = t2 + knot(p2, p3),
    u = t1 + t * (t2 - t1);
  const mix = (a: Vec3, b: Vec3, ta: number, tb: number): Vec3 => lerp(a, b, (u - ta) / (tb - ta));
  const a1 = mix(p0, p1, 0, t1),
    a2 = mix(p1, p2, t1, t2),
    a3 = mix(p2, p3, t2, t3);
  return mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2);
}

/** Longitud recta que cuenta como un giro de `SMOOTH_TURN` al repartir los nodos (mm): un tramo recto largo también recibe alguno. */
const SMOOTH_LENGTH_MM = 90;

/**
 * El eje de un tubo como curva (decisión 354): el motor dibuja tramos rectos entre nodos, y con 9 nodos un vaso que gira se ve
 * quebrado. La curva es la Catmull-Rom centrípeta que pasa por los mismos nodos (los extremos, que son uniones con otros vasos, no
 * se mueven); se muestrea fina y los nodos nuevos se reparten a giro acumulado constante, de modo que ninguna unión gire más de
 * `SMOOTH_TURN` mientras quepan en `maxSegments` tramos. El radio sigue lineal entre los nodos originales.
 */
export function smoothAxis(nodes: readonly TubeNode[], maxSegments = S0028_TUBE_SEGMENTS): TubeNode[] {
  const n = nodes.length;
  if (n < 3) return [...nodes];
  const at = (i: number): Vec3 =>
    i < 0 ? lerp(nodes[0].p, nodes[1].p, -1) : i >= n ? lerp(nodes[n - 1].p, nodes[n - 2].p, -1) : nodes[i].p;
  const FINE = 12,
    fine: TubeNode[] = [nodes[0]];
  for (let i = 0; i + 1 < n; i++)
    for (let k = 1; k <= FINE; k++) {
      const t = k / FINE;
      fine.push(
        k === FINE
          ? nodes[i + 1]
          : { p: catmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), t), r: nodes[i].r + (nodes[i + 1].r - nodes[i].r) * t },
      );
    }
  // Medida acumulada en cada muestra: el giro de la curva hasta ella más su longitud, en unidades de `SMOOTH_TURN`.
  const step = fine.slice(1).map((q, i) => add(q.p, fine[i].p, -1)),
    length = step.map((d) => Math.hypot(d[0], d[1], d[2])),
    measure = [0];
  for (let i = 0; i < step.length; i++) {
    const a = step[Math.max(0, i - 1)],
      b = step[i],
      cosine = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.max(1e-9, length[Math.max(0, i - 1)] * length[i]);
    measure.push(measure[i] + Math.acos(Math.min(1, Math.max(-1, cosine))) / SMOOTH_TURN + length[i] / SMOOTH_LENGTH_MM);
  }
  const total = measure[measure.length - 1],
    segments = Math.min(maxSegments, Math.max(1, Math.ceil(total)));
  const out: TubeNode[] = [nodes[0]];
  let j = 0;
  for (let k = 1; k < segments; k++) {
    const target = (k * total) / segments;
    while (j + 1 < fine.length - 1 && measure[j + 1] <= target) j++;
    // La muestra más cercana al objetivo, siempre por delante de la anterior.
    const pick = j + 1 < fine.length - 1 && target - measure[j] > measure[j + 1] - target ? j + 1 : j;
    if (pick > 0 && fine[pick] !== out[out.length - 1]) out.push(fine[pick]);
  }
  out.push(nodes[n - 1]);
  return out;
}

/**
 * [EXTRAPOLACIÓN PROPIA] En los tramos rectos el alisado puede saltarse los nodos
 * de la apertura (365). Desde cada sección, la siguiente debe abrirse al menos
 * en proporción al recorrido que falta hasta la boca. No se toca ningún extremo.
 */
function openHepaticTrunks(vessels: VesselDef[]): void {
  for (const id of HEPATIC_TRUNKS) {
    const nodes = trunkOf(vessels, id)!.tube.nodes;
    const s = arcs(nodes),
      last = nodes.length - 1;
    for (let i = 1; i < last; i++) {
      const prev = nodes[i - 1].r;
      const fraction = (s[i] - s[i - 1]) / (s[last] - s[i - 1]);
      nodes[i].r = Math.max(nodes[i].r, prev + fraction * (nodes[last].r - prev));
    }
  }
}

/**
 * El esqueleto del TAC enumera las madres antes que sus ramas. Una rama puede nacer de otra,
 * aunque ambas compartan el id de un tronco. Tras alisar, reunimos solo los orígenes que se
 * apartan más de 1 mm del eje y evitamos un ensanchamiento al salir de él (606).
 */
function joinPortalBranches(vessels: VesselDef[]): void {
  const axes: TubeNode[][] = [];
  for (const v of vessels) {
    if (!v.id.startsWith('pv')) continue;
    const nodes = v.tube.nodes;
    if (v.flowFactor !== undefined) {
      const root = nodes[0];
      const { axis, hit } = axes.map((axis) => ({ axis, hit: closest(axis, root.p) })).sort((a, b) => a.hit.d - b.hit.d)[0];
      if (hit.d > 1) {
        root.p = hit.point;
        const limit = Math.min(root.r, radiusAt(axis, hit.s));
        for (const n of nodes) n.r = Math.min(n.r, limit);
      }
    }
    axes.push(nodes);
  }
}

/** La izquierda conserva sus seis tramos (605) para respetar la reserva de la red renal. */
function segmentLimit(id: VesselDef['id']): number {
  if (id === 'hvLeft') return 6;
  if (id in S0028_TRUNKS) return S0028_TUBE_SEGMENTS;
  if (id === 'splenicArtery') return 9;
  if (id === 'portalSmv') return 11;
  return 10;
}

/**
 * Los troncos de las máscaras y los vasos que los acompañan con su eje curvo. Después se ajusta el perfil de la VCI a sus
 * tramos de medida (decisión 464). Las ramas procedurales ya están colocadas.
 */
export function smoothS0028Vessels(vessels: VesselDef[]): void {
  for (const v of vessels)
    // Las ramas portales propias, cortas y ya ajustadas a cinco nodos, se quedan como están.
    if (v.flowFactor === undefined && (v.id in S0028_TRUNKS || SMOOTHED.includes(v.id)))
      setNodes(v, smoothAxis(v.tube.nodes, segmentLimit(v.id)));
  openHepaticTrunks(vessels);
  shapeIvcBetweenMeasurementSites(vessels);
  for (const v of vessels) if (!/^(ivc|hv|renal)/.test(v.id)) setNodes(v, v.tube.nodes.map(liftPedicle));
  joinPortalBranches(vessels);
}

/** Centro del cuerpo de la vesícula en ayunas de s0028 (decisión 413), en mm LAS: hacia él se busca el cístico. */
const S0028_GALLBLADDER_CENTER: Vec3 = S0028_GALLBLADDER.nodes[1].p;

/**
 * Conductos de la tríada portal de s0028 (decisiones 409 y 412), nodos (x, y, z, radio) en mm LAS. El colédoco sube desde la
 * cabeza del páncreas y corre por delante de la hepática propia en el plano de la subcostal portal. La confluencia biliar queda
 * delante de la porta derecha y cada hepático sigue a su porta. Antes de la decisión 409 el colédoco iba a 3,5–11 mm de la
 * porta y los hepáticos cruzaban la porta izquierda y las suprahepáticas.
 * [EXTRAPOLACIÓN PROPIA: el TAC sin contraste biliar no los muestra; es la imagen idealizada del eje largo del hilio.]
 */
const S0028_BILE_DUCTS: Partial<Record<DuctDef['id'], readonly (readonly number[])[]>> = {
  cbd: [
    [-25, 15, -103, 2.6],
    [-19.5, 28, -84, 2.6],
    [-17.9, 29.4, -78, 2.6],
    [-25.6, 29.2, -74.8, 2.56],
    [-41.9, 27, -67.7, 2.48],
    [-55.1, 24.7, -61.9, 2.4],
  ],
  rightHepaticDuct: [
    [-55.1, 24.7, -61.9, 1.6],
    [-61.2, 22.6, -59, 1.6],
    [-67.5, 22, -52, 1.4],
    [-70, 22.5, -45, 1.3],
  ],
  leftHepaticDuct: [
    [-55.1, 24.7, -61.9, 1.5],
    [-51, 31.5, -61, 1.45],
    [-41, 35.5, -61, 1.4],
    [-31, 38.5, -57.5, 1.3],
    [-15, 38, -55.5, 1.2],
    [13, 44, -40, 1.1],
  ],
};
/** El colédoco de referencia se conserva por debajo de esta altura (mm): su porción intrapancreática, recortada en la papila. */
const S0028_CBD_FLOOR_Z = -100;
/**
 * Altura (mm) a la que el cístico deja el colédoco: 21 mm hasta la vesícula sin cruzar tubo digestivo ni páncreas. Es un dato y no
 * una búsqueda sobre las máscaras: retocar el contorno del hígado no lo mueve (decisión 560).
 */
const S0028_CYSTIC_JOIN_Z = -72.434;

/**
 * Vía biliar de s0028 (decisión 384). La de referencia se trazó para la otra persona: aquí su colédoco recorría 26 mm por dentro de
 * la luz del duodeno y se veía como un anillo de pared gruesa sin sentido junto al riñón, y su cístico nacía a 14 mm de la
 * vesícula. El colédoco termina donde sale del duodeno (la papila, en su pared) y el cístico nace en la vesícula de esta persona (su
 * pera en ayunas desde la decisión 413); por encima de la cabeza del páncreas, colédoco y hepáticos siguen a la porta
 * (`S0028_BILE_DUCTS`, decisión 409).
 * `sourceValue` es la distancia con signo a una máscara de la fuente. Solo construcción: CPU, Worker y GPU reciben los mismos nodos.
 */
export function placeS0028Ducts(ducts: DuctDef[], sourceValue: (p: Vec3, name: string) => { d: number }): DuctDef[] {
  const inside = (p: Vec3, name: string) => sourceValue(p, name).d < 0;
  const own = (id: DuctDef['id']) => S0028_BILE_DUCTS[id]?.map((n) => liftPedicle(tubeNode(n)));
  let cbd = ducts.find((d) => d.id === 'cbd')!.tube.nodes;
  if (inside(cbd[0].p, 'digestiveTract'))
    // Del extremo distal hacia el hilio, a pasos de 0,5 mm: el primer punto fuera del tubo digestivo es el nuevo extremo.
    outer: for (let i = 0; i + 1 < cbd.length; i++) {
      const length = distance(cbd[i].p, cbd[i + 1].p);
      for (let s = 0; s < length; s += 0.5) {
        const p = lerp(cbd[i].p, cbd[i + 1].p, s / length);
        if (inside(p, 'digestiveTract')) continue;
        cbd = [{ p, r: cbd[i].r + ((cbd[i + 1].r - cbd[i].r) * s) / length }, ...cbd.slice(i + 1)];
        break outer;
      }
    }
  cbd = [...cbd.filter((n) => n.p[2] < S0028_CBD_FLOOR_Z), ...own('cbd')!];
  // Cístico: recto desde el colédoco hacia el cuerpo de la vesícula, hasta el primer punto de su pera.
  const above = cbd.findIndex((n) => n.p[2] > S0028_CYSTIC_JOIN_Z),
    [low, high] = [cbd[above - 1].p, cbd[above].p],
    join = lerp(low, high, (S0028_CYSTIC_JOIN_Z - low[2]) / (high[2] - low[2])),
    reach = distance(join, S0028_GALLBLADDER_CENTER);
  let neck = join;
  for (let t = 0; t < reach && gallbladderPearSdf(neck, S0028_GALLBLADDER) >= 0; t += 0.5)
    neck = lerp(join, S0028_GALLBLADDER_CENTER, t / reach);
  return ducts.map((duct) => {
    if (duct.id === 'cbd') return { ...duct, tube: { ...duct.tube, nodes: cbd } };
    if (duct.id === 'cysticDuct') {
      const [a, b, c] = duct.tube.nodes;
      const nodes = [
        { p: neck, r: a.r },
        { p: lerp(neck, join, 0.5), r: b.r },
        { p: join, r: c.r },
      ];
      return { ...duct, tube: { ...duct.tube, nodes } };
    }
    const nodes = own(duct.id);
    return nodes ? { ...duct, tube: { ...duct.tube, nodes } } : duct;
  });
}
