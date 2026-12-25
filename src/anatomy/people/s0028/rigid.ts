import { compressionSpanMm, profile, rigidDepth, type CompressionNode, type RigidNode } from '../../compression';
/**
 * Tope de κ. La pared (d < D, la solución del contacto P2) no se toca: sólo se reparametriza la caída del empuje bajo su
 * cara interna, donde g' ≤ 1,5·|s_D|/S ≤ 0,25 y κ·g' ≤ 0,75. Un hueso o cartílago dentro de la pared (costillas bajo la
 * cara) no se puede dejar quieto sin aplastar la pared: sigue como antes (lo resuelve el contacto con hueso, P8).
 */
const RIGID_KAPPA_MAX = 3;
/** Desviación (nodos, 1,1° cada uno) del alisado de la tabla rígida entre líneas. */
// [ESTIMADO]: elegida a mano; con ella ningún salto entre líneas pasa de 1,1 mm (562).
const RIGID_SMOOTH_NODES = 2;

/**
 * s0028 (r3): κ y L del nodo rígido de una línea y el hueso que debe quedar quieto (Infinity si no lo hay o lo cruza el riñón). Recibe
 * los parámetros (s₀, s_D, D) ya suavizados por la B-spline, los que se evalúan en ella, con huesos o cartílagos a las profundidades
 * rígidas `bones` y tramos renales `renal` ([entrada, salida], …). Con un hueso Z bajo la pared al alcance de la caída y κ ≤ 3, el
 * empuje acaba en él y el riñón de delante, de su primera entrada a su última salida antes de Z, se traslada entero: κ = S/(Z − D − L).
 * Sin hueso, o si un tramo renal lo cruza o el riñón no cabe con κ ≤ 3, la caída se retrasa tras el riñón: κ = 1 y el alcance crece en
 * L, que acaba en la salida del último tramo que empiece antes del final de la caída ya retrasada, Z + L (decisión 360). Las dos
 * formas se encuentran cuando el hueso se aleja (κ → 1): así dos líneas vecinas no empujan distinto la misma cápsula (decisión 562).
 * Los tramos más allá de Z no cuentan: con un riñón a cada lado de una vértebra (flanco), la vértebra queda quieta.
 */
export function rigidSpan(
  n: CompressionNode,
  bones: readonly number[],
  renal: readonly number[],
): { kappa: number; L: number; bone: number } {
  const D = n[2],
    S = compressionSpanMm(n[1]),
    ahead = (limit: number): number => Math.max(0, Math.max(0, ...renal.filter((x, i) => i % 2 && x <= limit)) - (renal[0] ?? 0)),
    bone = bones.find((b) => b > D && S / Math.max(b - D - ahead(b), 1e-3) <= RIGID_KAPPA_MAX) ?? Infinity,
    held = bone - ahead(bone) < D + S,
    Z = held ? bone : D + S;
  let L = ahead(Z);
  const crossed = renal.some((x, i) => !(i % 2) && x < Z && renal[i + 1] > Z);
  if (held && !crossed) return { kappa: S / (Z - D - L), L, bone };
  for (let i = 0; i < renal.length; i += 2) if (renal[i] < Z + L) L = renal[i + 1] - renal[0];
  return { kappa: 1, L, bone: held ? Infinity : bone };
}

/**
 * La tabla rígida de la cara entera, alisada entre líneas (decisión 562). Cada línea calcula lo suyo (`rigidSpan`) y dos vecinas
 * pueden diferir de golpe (una alcanza un hueso o el otro labio del seno renal y la otra no): sin alisar, la cápsula del riñón y lo
 * que hay detrás daban saltos de hasta 4 mm en un grado. κ, L y la entrada del riñón se promedian con una gaussiana de
 * `RIGID_SMOOTH_NODES`; después, el hueso de cada línea recupera su condición (σ(Z) ≥ D + S): L se recorta para dejarle sitio y κ
 * sube lo que haga falta, así vértebras y sacro siguen quietos. Sin riñón en la línea, la entrada es la de su vecina más cercana.
 */
export function rigidTable(
  nodes: readonly CompressionNode[],
  bones: readonly (readonly number[])[],
  renal: readonly (readonly number[])[],
): RigidNode[] {
  const raw = nodes.map((n, k) => rigidSpan(n, bones[k], renal[k])),
    withKidney = raw.flatMap((r, k) => (r.L ? [k] : []));
  if (!withKidney.length) return raw.map((r) => [r.kappa, 0, 0]);
  const entry = nodes.map((_, k) => renal[withKidney.reduce((a, b) => (Math.abs(b - k) < Math.abs(a - k) ? b : a))][0]),
    mean = (value: (j: number) => number, k: number): number => {
      let sum = 0,
        weight = 0;
      for (let j = Math.max(0, k - 3 * RIGID_SMOOTH_NODES); j <= Math.min(nodes.length - 1, k + 3 * RIGID_SMOOTH_NODES); j++) {
        const w = Math.exp(-0.5 * ((j - k) / RIGID_SMOOTH_NODES) ** 2);
        sum += w * value(j);
        weight += w;
      }
      return sum / weight;
    };
  // Entre dos vértebras la κ caía y la cápsula de delante se hundía: antes de promediar, cada línea toma la mayor de sus vecinas. Lejos
  // del riñón la κ de cada línea queda como estaba: la cava y la aorta no se estrechan ni un cuarto de milímetro.
  const R = 2 * RIGID_SMOOTH_NODES,
    stiff = raw.map((_, k) => Math.max(...raw.slice(Math.max(0, k - R), k + R + 1).map((r) => r.kappa)));
  return nodes.map((n, k) => {
    const D = n[2],
      S = compressionSpanMm(n[1]),
      Z = raw[k].bone,
      at = mean((j) => entry[j], k),
      L = Math.max(
        0,
        Math.min(
          mean((j) => raw[j].L, k),
          Z - at,
          Z - D - S / RIGID_KAPPA_MAX,
        ),
      ),
      kappa = Math.max(
        raw[k].kappa + (mean((j) => stiff[j], k) - raw[k].kappa) * mean((j) => (raw[j].L ? 1 : 0), k),
        S / Math.max(Z - D - L, 1e-3),
      );
    return [kappa, rigidEntry(n, kappa, at), L];
  });
}

/** d₁: profundidad en el mundo del punto rígido `entry` de una línea cuya caída lleva κ: d₁ + g(σ(d₁)) = entrada (bisección; es monótona). */
function rigidEntry(n: CompressionNode, kappa: number, entry: number): number {
  const at = (m: number) => m + profile(rigidDepth(m, [kappa, Infinity, 0], n[2])[0], n[0], n[1], n[2]).g;
  let lo = entry - 1,
    hi = entry - n[0] + 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (at(m) < entry) lo = m;
    else hi = m;
  }
  return Math.max(n[2], (lo + hi) / 2);
}
