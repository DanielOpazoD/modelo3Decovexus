import { INTERFACES, Interface, interfaceReflectivity } from '../anatomy/interfaces';
import { TUBE_GAP_REACH_MM } from '../anatomy/gpu/tubeGrid';
import { LUNG_CURTAIN } from '../anatomy/organs/lungCurtain';
import { TUBE_NOISE_MAX } from '../anatomy/primitives';
import { Tissue } from '../anatomy/tissues';
import { cross, normalize, type Vec3 } from '../core/vec3';
import { roughnessCoherence } from './interfaceEcho';
import { RECEIVER_NOISE, glslFloat } from './receiver';
import { scattererField } from './speckleField';

/**
 * Pleura parietal y cortina pulmonar (decisión 61): lo que la pasada B dibuja bajo la pared cuando el haz
 * cruza el pulmón de la cortina. Antes la cortina era el espejo del diafragma (decisión 57): tras ella solo
 * quedaban tres gaussianas finas a múltiplos de la profundidad del gas y el resto era negro. En las
 * imágenes reales (Lee 2017, J Med Ultrasound 25:101, figs. 1B y 5; PMC10132878 fig. 2A) la pleura es la
 * línea más brillante, debajo hay una neblina gris con bandas horizontales y líneas A que se apagan con la
 * profundidad, el pulmón desliza con la respiración y el borde de la cortina es blando y oblicuo (~1 cm).
 *
 * Modelo, a lo largo del camino de la muestra (la línea de la mirada 0 o el camino dirigido, decisión 58),
 * con t la transmisión de amplitud de una vía, T = t² la de ida y vuelta (A, sin el acoplamiento), D la
 * distancia al cruce exacto de la pleura (A0) y E(d) = f(d)·T(d) el eco directo de la pared a la distancia
 * d (f, el campo de la pasada B: moteado anclado, grumos y ecos de interfaz de la pared):
 *
 *  - línea pleural: eco especular de la cara `Interface.PleuraWall` (Fresnel músculo/gas, lóbulo de
 *    Kirchhoff, rugosidad de Ament, perfil de integral unidad del lado del músculo) por T(D);
 *  - cada reflexión especular en la pleura dentro de la serie vale R_p·χ, su reflexión COHERENTE: el
 *    Fresnel por la misma coherencia de Ament que da el nivel de la línea pleural, χ = exp(−2(k0·σz·cosθ)²)
 *    (la parte difusa de la superficie rugosa se va en otras direcciones). Con R_p ≈ 1 a secas, como el
 *    plan, la copia espejo de la pared salía tan brillante como el hígado (gemelo: neblina 0,99 × el hígado);
 *  - copia espejo (sonda → pleura → sube hasta d → dispersa → pleura → sonda), a la distancia aparente
 *    2D − d: E(d)·(R_p·χ)²·(T(D)/T(d))²;
 *  - copia directa (sonda → pleura → cara de la sonda → baja hasta d → dispersa), a D + d: E(d)·G, con
 *    G = R_p·χ·R_t·T(D) la ganancia de una ida y vuelta pleura–sonda; el camino recíproco (sonda → d →
 *    dispersa → cara → pleura → sonda) tiene el mismo retardo y la misma fase y se suma coherente: ×2;
 *  - cada ida y vuelta más multiplica por G y desplaza D, y los caminos del mismo retardo se suman: el orden n
 *    de la copia espejo tiene n + 1 y el de la directa n + 2; espejo y directa se alternan y se solapan en
 *    cada intervalo [nD, (n+1)D], así que cada muestra necesita a lo sumo dos muestras de la pared, en
 *    las distancias d_M = (n+2)D − s y d_F = s − (n+1)D con n = ⌊s/D⌋ − 1;
 *  - líneas A: las réplicas del eco pleural (la copia directa con d = D): orden k a kD, G^(k−1) por la
 *    línea pleural. La copia espejo NO lleva el eco pleural (en d = D su camino es el del eco directo, y
 *    en cualquier orden coincide con una réplica de la directa): sin doble cuenta;
 *  - deslizamiento: un componente incoherente anclado a las coordenadas materiales del pulmón, que baja
 *    con la respiración (el descenso de la propia cortina), con grano alargado a lo largo de la pleura;
 *  - borde blando: la fracción del haz que da en el aire en el cruce de la pleura es
 *    f = Φ(dz/σ), σ² = (σe·|e_z|)² + (σl·|l_z|)² + σ_taper², con dz la distancia al borde caudal de la
 *    cortina, σe y σl las anchuras de dos vías del haz en elevación y lateral a la profundidad de la
 *    pleura y e, l sus direcciones; bajo la pleura la muestra es f·(pulmón) + (1 − f)·(el tejido de
 *    detrás, con la transmisión que ignora la lámina de pulmón).
 *
 * Gemelos: estas funciones (TS, pruebas y banco) y `PLEURA_GLSL` (pasada B, los dos programas), misma
 * fórmula; la geometría del camino dirigido en `steeredSample` (`steering.ts`).
 * @twin pleura
 * @twin gemelo-pleura
 */

/** Reflexión de la pleura R_p: |Fresnel| músculo/gas de la tabla de caras (≈ 0,9995). */
export const PLEURA_RP = interfaceReflectivity(Interface.PleuraWall);
/**
 * Reflexión efectiva de la cara de la sonda y la piel, R_t [ESTIMADO 0,3; calibrable 0,2–0,5]: fija la
 * ganancia de cada ida y vuelta de la reverberación (líneas A y copias directas de la pared).
 */
export const PLEURA_RT = 0.3;
export const PLEURA_RT_RANGE = [0.2, 0.5] as const;
/** Estrechamiento del borde del pulmón en el receso, σ_taper (mm) [ESTIMADO 3–5]. */
export const CURTAIN_TAPER_MM = 4;
export const CURTAIN_TAPER_RANGE_MM = [3, 5] as const;
/**
 * A0 registra la pleura de una línea si el cruce está a menos de esto del borde por el lado del hígado
 * (mm): con σ ≤ 5,6 mm (σ_taper 5, el haz más ancho de la imagen) la fracción de aire ya es < 10⁻³.
 */
export const CURTAIN_RECORD_MM = 20;
/**
 * El pulmón del receso es la cortina de la pleura registrada (sin espejo, con su ΔL) solo si su primer segmento
 * grueso empieza a ≤ esto (en segmentos) del cruce D (decisión 62, enmienda de la 61). Una línea que pasa junto al
 * borde de la cortina registra su pleura con el volumen parcial del borde y, 50–90 mm más allá, toca el pulmón
 * del receso posterior: ese pulmón es el espejo del diafragma (decisión 57), no la lámina de la pleura, y el
 * hígado de en medio conserva su atenuación.
 */
export const CURTAIN_CONTIGUOUS_SEGMENTS = 1;
/** Fracción de aire por debajo de la cual la línea no tiene cortina (y por encima de 1 − esto, ni tejido detrás). */
export const CURTAIN_MIN_AIR = 1e-3;
/**
 * Deslizamiento: nivel mostrado junto a la pleura respecto al moteado del hígado a esa profundidad (dB) [ESTIMADO −8 a
 * −12]. El tope del rango: su grano alargado sostiene la anisotropía de la neblina (gemelo: 2,57 con −8; 2,50 con −9).
 * @twin gemelo-pleura
 */
export const SLIDING_DB = -8;
export const SLIDING_DB_RANGE = [-12, -8] as const;
/**
 * Ganancia coherente (dB) que las pasadas C y D dan al campo del deslizamiento sobre la que dan al moteado del
 * hígado: su grano es más largo que la PSF (3 mm a lo largo de la pleura frente a ~1,4 mm de FWHM lateral),
 * así que se suma casi en fase dentro de los núcleos de energía unidad [MEDIDO con el gemelo B → C → D,
 * `pleuraTwin.test.ts`: 8,9 dB a 1–3 mm bajo la pleura]. El campo va a SLIDING_DB − esto para que la imagen
 * lo muestre a SLIDING_DB.
 * @twin gemelo-pleura
 */
export const SLIDING_PSF_GAIN_DB = 9;
/** Deslizamiento: caída con la profundidad bajo la pleura (e-fold, mm) [ESTIMADO 10–20]. */
export const SLIDING_EFOLD_MM = 15;
export const SLIDING_EFOLD_RANGE_MM = [10, 20] as const;
/** Grano del deslizamiento a lo largo de la pleura y en profundidad (mm) [ESTIMADO]: 6 veces más largo que hondo. */
export const SLIDING_LAT_MM = 3;
export const SLIDING_AX_MM = 0.5;
/** Semilla del campo del deslizamiento (otra población que el moteado de los tejidos). */
export const SLIDING_SALT = 23.17;
/** La serie se suma solo mientras su término puede pasar de la décima parte del ruido del receptor. */
export const PLEURA_SERIES_FLOOR = RECEIVER_NOISE / 10;
/**
 * Eco de las caras de la pared en sus copias bajo la pleura (decisión 62) sobre el de la pared directa
 * [ESTIMADO 0,25–0,5]: la imagen coherente de una cara especular se degrada en el camino de la reverberación
 * (cuatro pasos más por la pared, con su aberración de fase, y la pleura, que no es plana a la escala del haz),
 * cosa que χ, la rugosidad fina, no recoge; el moteado es incoherente y no la pierde. Con 1 las copias de las
 * fascias quedaban a +8–12 dB sobre la neblina de entre ellas y la imagen bajo la pleura era un peine de arcos
 * brillantes (captura con SwiftShader, intercostal en inspiración); con 0,35 (y las caras de σz 0,075 mm) son
 * las bandas tenues de las referencias (Lee 2017, fig. 5B: +2–4 dB en el gemelo) y el deslizamiento sigue a la
 * vista en todo el rango (la banda de 2–6 mm bajo la pleura correlaciona 0,66 con 0,25 y 0,75 con 0,5 al bajar
 * el pulmón 2 mm; aceptación < 0,8).
 * @twin gemelo-pleura
 */
export const WALL_COPY_FACE_GAIN = 0.35;
export const WALL_COPY_FACE_GAIN_RANGE = [0.25, 0.5] as const;
/**
 * Cota del campo de la pared en una muestra (moteado de la piel a 3σ, 1,4·3, más el pico de una cara de la
 * pared en su copia: `WALL_COPY_FACE_GAIN_RANGE[1]` por el pico de la más brillante con su variación máxima a 2
 * MHz, ≈ 105; `pleura.test.ts` lo comprueba): decide cuándo se deja de sumar la serie (`PLEURA_SERIES_FLOOR`).
 */
export const PLEURA_WALL_FIELD_BOUND = 57;
/** Pasos del punto fijo que busca la línea cuyo cruce de la pleura corta un camino dirigido. */
export const PLEURA_STEER_ITERATIONS = 3;
/** Profundidad de la pleura (mm) con que empieza ese punto fijo si la línea de la muestra no tiene pleura. */
export const PLEURA_STEER_GUESS_MM = 30;
/** Pulmón de la cortina en la marca de gas de A1 (decisión 61): no es un impacto de gas para A2 ni A. */
export const CURTAIN_GAS_KIND = 3;
/** σ elevacional de una vía de la pasada B en el foco de la lente (mm) y su rango de Rayleigh: `elevSigma`. */
export const ELEV_SIGMA0_MM = 1.6;
export const ELEV_RAYLEIGH_MM = 45;

/**
 * σ elevacional de una vía de la pasada B a la profundidad r (`elevSigma`, mm). En armónica (decisión 77) la
 * emisión va a λ1 = 2λ (cintura y rango de Rayleigh ×2) con la fuente ∝ p1² (÷√2) y la recepción a λ: la σ
 * equivalente de una vía es √2 × la de dos vías de ese par (en fundamental, la de siempre).
 */
export function elevSigmaMm(r: number, elevationFocusMm: number, harmonic = false): number {
  const s = ELEV_SIGMA0_MM * Math.sqrt(1 + ((r - elevationFocusMm) / ELEV_RAYLEIGH_MM) ** 2);
  if (!harmonic) return s;
  const sT = Math.SQRT2 * ELEV_SIGMA0_MM * Math.sqrt(1 + ((r - elevationFocusMm) / (2 * ELEV_RAYLEIGH_MM)) ** 2);
  return (Math.SQRT2 * s * sT) / Math.sqrt(s * s + sT * sT);
}

/** Φ(x) con la erf de Abramowitz y Stegun 7.1.26 (error ≤ 1,5·10⁻⁷): la misma cuenta que la GLSL. */
export function normalCdf(x: number): number {
  const z = Math.abs(x) * Math.SQRT1_2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const erf = 1 - poly * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** Escala (mm) y tope de la distancia al borde que la pasada de elevación guarda en la fracción de su tejido (decisión 415). */
export const ELEV_BD_SCALE_MM = 8;
export const ELEV_BD_MAX_MM = 7.99;

/**
 * Parte del haz de dos vías que cae al otro lado de un borde, vista desde un plano lateral de elevación (decisión 415). El plano
 * lateral está a `se` (σ de una vía) del central y a `bd` del borde de su propio tejido: el borde queda a `se − bd` del plano
 * central, y la parte del haz de dos vías (σ = se/√2) más allá de él es 1 − Φ((se − bd)·√2/se). Antes era un cuarto fijo, y una
 * luz de 4 mm se veía de 1,5. Con la distancia desconocida (`bd` = 0: tejidos que salen de máscaras de vóxel) sigue el cuarto.
 * @twin pleura
 */
export function elevationShare(bd: number, se: number): number {
  if (bd <= 0) return 0.25;
  return 1 - normalCdf((Math.max(se - bd, 0) * Math.SQRT2) / se);
}

/**
 * [EXTRAPOLACIÓN PROPIA] Corte en elevación de una vena localmente cilíndrica (627).
 * El rayo sale de la luz cuando |ρ·n + t·e_perp| = R. El plano lateral ya está fuera:
 * si el cilindro local no alcanza el borde real en ese tramo, usar el extremo observado.
 * @twin pleura
 */
export function venousExitMm(depth: number, radius: number, normalDot: number, axisDot: number, se: number): number {
  const rho = Math.max(0, radius - depth);
  const a = Math.max(1e-6, 1 - axisDot * axisDot);
  const b = rho * normalDot;
  return Math.min(se, (Math.sqrt(b * b + a * (radius * radius - rho * rho)) - b) / a);
}

/** [ESTIMADO] Alcance a 1/e en mm, acotado en profundidad para no velar el centro de la luz. */
export const VENOUS_TAIL_MM = 2;
/** [ESTIMADO] Como máximo el 40 % del radio local de curvatura. En el eje de un cilindro queda ≤ exp(−6,25). */
const VENOUS_TAIL_RADIUS = 0.4;
/** [ESTIMADO] En la VCI y venas de pared fina. Con 2,8, una línea de la VCI de 20 mm pierde 0,36 mm tras el pulso. */
const VENOUS_TAIL_GAIN = 2.3;
/** [ESTIMADO] La porta tiene suelo de reflectividad 0,15 y manguito brillante. A 1,4 la rama de 4 mm conserva 6,56 dB de contraste. */
const PORTAL_TAIL_GAIN = 1.4;
// Una amplitud por índice de Interface, de None a PortalLumen. B lee el mismo vector sin recalcular la ganancia por muestra.
const VENOUS_WALL_AMPLITUDES = [0, VENOUS_TAIL_GAIN, VENOUS_TAIL_GAIN, PORTAL_TAIL_GAIN].map(
  (gain, face) => gain * interfaceReflectivity(face),
);

/**
 * [EXTRAPOLACIÓN PROPIA] Si los tres planos son sangre, la cuadratura pierde toda contribución de la pared. Aproximamos
 * el eco residual de una lámina fina con el perfil de dos vías (σ = se/√2) en la distancia normal material. Es una
 * anchura efectiva, no una integral 3D. Se suma sobre la fase del moteado antes de la transmisión y de las PSF C y D.
 * Solo en tubos (el endocardio también usa VeinLumen, con curvatura cero). El límite es cero con Color y en M.
 * @twin pleura
 */
export function venousWallTail(face: Interface, distanceMm: number, curvature: number, se: number, limitMm: number): number {
  if (limitMm <= 0 || curvature <= 0 || face < Interface.VeinLumen || face > Interface.PortalLumen) return 0;
  const offset = distanceMm / Math.min(se, limitMm, VENOUS_TAIL_RADIUS / curvature);
  return VENOUS_WALL_AMPLITUDES[face] * Math.exp(-offset * offset);
}

/**
 * Distancia al borde del plano central con la que la pasada B decide si clasifica sus planos laterales: la de la clasificación
 * y, además, el hueco hasta la pared del tubo más cercano (decisión 418). `classify` no cuenta los tubos en la de un órgano (el
 * hígado da la de su cápsula), y sin ellos un vaso que pasa junto al plano sin cortarlo no rellenaba: sus planos laterales
 * heredaban el tejido central. Solo hasta `TUBE_GAP_REACH_MM`, y no desde una luz, cuya distancia ya es la de su propia pared.
 * `gap` da ese hueco (`tubeGap`, en el soporte de validación) y solo se pide si hace falta.
 * @twin pleura
 */
export function boundaryWithTubes(bd: number, tissue: Tissue, se: number, gap: () => number): number {
  const reach = Math.min(se + 0.5, TUBE_GAP_REACH_MM);
  if (bd <= reach || tissue === Tissue.Blood || tissue === Tissue.Fluid) return bd;
  const g = gap();
  return g <= reach ? g : bd;
}

/**
 * σ del borde blando (mm): σ² = (σe·|e_z|)² + (σl·|l_z|)² + σ_taper², con σe y σl las anchuras de DOS
 * vías del haz en elevación y lateral a la profundidad de la pleura y e_z, l_z las componentes
 * craneocaudales de esas direcciones.
 */
export function curtainEdgeSigmaMm(
  sigmaElev2Mm: number,
  sigmaLatMm: number,
  elevZ: number,
  latZ: number,
  taperMm = CURTAIN_TAPER_MM,
): number {
  return Math.sqrt((sigmaElev2Mm * elevZ) ** 2 + (sigmaLatMm * latZ) ** 2 + taperMm * taperMm);
}

/** Fracción del haz que da en el pulmón: Φ(dz/σ); dz, distancia al borde caudal (positiva hacia el pulmón). */
export function curtainAirFraction(dzMm: number, sigmaMm: number): number {
  return normalCdf(dzMm / sigmaMm);
}

/**
 * Fracción de aire de una línea (gemelo de `curtainAirFraction` de la GLSL): el haz de dos vías a la
 * profundidad D de la pleura, con la dirección `dir` de la línea, el eje de elevación del marco y la PSF
 * lateral de dos vías del equipo (`lateralSigmaMm` de `beamModel.ts` con su foco).
 * @twin pleura
 */
export function curtainAirFractionAt(
  dz: number,
  D: number,
  dir: Vec3,
  elevation: Vec3,
  elevationFocusMm: number,
  lateralSigma: (r: number) => number,
  harmonic = false,
): { fAir: number; sigmaMm: number } {
  const lat = normalize(cross(elevation, dir));
  const sigmaMm = curtainEdgeSigmaMm(elevSigmaMm(D, elevationFocusMm, harmonic) * Math.SQRT1_2, lateralSigma(D), elevation[2], lat[2]);
  return { fAir: curtainAirFraction(dz, sigmaMm), sigmaMm };
}

/**
 * Peso de las miradas dirigidas en K bajo la cortina (decisión 61): cada mirada reverbera bajo la pleura a
 * múltiplos de su propio camino, y la media de tres dejaba cada línea A partida en tres arcos (los equipos no
 * componen en pulmón). Bajo la pleura de la mirada 0 (r > D, fAir ≥ CURTAIN_MIN_AIR) la dirigida pesa 1 − fAir
 * (0 en la cortina entera, sin costura en el borde blando); fuera, 1. Gemelo de `curtainSteerWeight` (GLSL).
 * @twin pleura
 */
export function curtainSteerWeight(r: number, D: number, fAir: number): number {
  return D > 0 && fAir >= CURTAIN_MIN_AIR && r > D ? 1 - fAir : 1;
}

/** Anchura 10–90 % (mm) de un borde gaussiano de σ: 2·1,2816·σ. */
export function edgeWidth1090Mm(sigmaMm: number): number {
  return 2 * 1.2815516 * sigmaMm;
}

/**
 * Centro de la fila de la pasada A más honda que no toca el pulmón (mm): la fila k lleva la pérdida de su
 * segmento, clasificado en su centro, así que la transmisión hasta la pleura, sin la del gas, es la de la
 * fila k_D = ⌈D/paso − ½⌉ − 1. Interpolar entre filas mezclaba hasta 6,75 dB de gas (un segmento) según
 * dónde cayera la pleura en su fila.
 */
export function pleuraCapMm(D: number, step: number): number {
  return (Math.max(Math.ceil(D / step - 0.5) - 1, 0) + 0.5) * step;
}

/**
 * χ de la pleura parietal con la incidencia de la línea (Ament, la de su cara en la tabla): la parte coherente
 * de su reflexión especular, la que forma las imágenes de la serie (`pleuraCoherence`).
 */
export function pleuraCoherence(cosI: number, k0: number): number {
  return roughnessCoherence(cosI, INTERFACES[Interface.PleuraWall].roughnessMm, k0);
}

/**
 * G = R_p·χ·R_t·T(D): ganancia de una ida y vuelta pleura–cara de la sonda con la reflexión coherente de la
 * pleura (T sin el acoplamiento).
 */
export function pleuraRoundTrip(tD: number, chi: number, rt = PLEURA_RT): number {
  return PLEURA_RP * chi * rt * tD;
}

/**
 * Distancias de la pared que muestrea la serie a la distancia s del camino (s > D): el orden n = ⌊s/D⌋ − 1
 * de las idas y vueltas, la copia espejo d_M = (n+2)D − s y la directa d_F = s − (n+1)D, las dos en [0, D].
 */
export function pleuraSeriesDepths(s: number, D: number): { n: number; mirror: number; forward: number } {
  const n = Math.max(Math.floor(s / D) - 1, 0);
  return { n, mirror: (n + 2) * D - s, forward: s - (n + 1) * D };
}

/** Orden de la réplica del eco pleural más cercana a s: k = max(1, redondeo(s/D)); 1 es la línea pleural. */
export function aLineOrder(s: number, D: number): number {
  return Math.max(1, Math.floor(s / D + 0.5));
}

/** Gⁿ con G⁰ = 1 aunque G sea 0 (en GLSL pow(0, 0) no está definido): `seriesPow`. */
export function seriesPow(G: number, n: number): number {
  return n < 0.5 ? 1 : Math.max(G, 1e-30) ** n;
}

/**
 * Ganancia de la copia espejo de orden n sobre el campo de la pared f(d): (n + 1)·(R_p·χ)²·T(D)²/T(d)·Gⁿ
 * (= E(d)·(R_p·χ)²·(T(D)/T(d))²·Gⁿ / f por cada camino). Las n idas y vueltas pleura–sonda más pueden ir antes o
 * después de la dispersión: n + 1 caminos del mismo retardo y la misma fase, que se suman coherentes.
 */
export function mirrorGain(tD: number, td: number, chi: number, G: number, n: number): number {
  const rp = PLEURA_RP * chi;
  return (n + 1) * ((rp * rp * tD * tD) / Math.max(td, 1e-6)) * seriesPow(G, n);
}

/**
 * Ganancia de la copia directa de orden n sobre f(d): (n + 2)·T(d)·G^(n+1) (= E(d)·G^(n+1) / f por camino). La
 * dispersión puede ir en cualquiera de las n + 2 posiciones de la secuencia de rebotes (con n = 0: sonda → pleura
 * → cara → d y sonda → d → cara → pleura), caminos del mismo retardo y la misma fase.
 */
export function forwardGain(td: number, G: number, n: number): number {
  return (n + 2) * td * G * seriesPow(G, n);
}

/** Ganancia de la réplica k del eco pleural (k = 1: la línea pleural). */
export function aLineGain(G: number, k: number): number {
  return seriesPow(G, k - 1);
}

/**
 * Un término de lo que la pasada B suma bajo la pleura a la distancia s del camino, sobre el campo de la
 * pared f en `depth` (espejo y directa) o sobre el perfil de la pleura en δ = `depth` (líneas A): la
 * amplitud es `gain`·f(depth) o `gain`·eco pleural(δ), sin el acoplamiento ni la fracción de aire.
 */
export interface PleuraTerm {
  family: 'pleura' | 'mirror' | 'forward';
  order: number;
  depth: number;
  gain: number;
}

/**
 * Los términos del pulmón a la distancia s del camino (gemelo de la rama de la cortina de la pasada B): la
 * réplica del eco pleural más cercana (siempre; k = 1 es la línea pleural, que también dibuja el músculo
 * por encima de D) y, bajo la pleura, las dos copias de la pared con su orden, salvo si la serie ya cae
 * bajo la décima del ruido (`fieldBound`: cota de |f|·acoplamiento). `chi`: la coherencia de la pleura con la
 * incidencia de la línea (`pleuraCoherence`); `tAt(d)`: T(d) sin acoplamiento, con la fila de la pleura por
 * tope (`pleuraCapMm`).
 * @twin pleura
 */
export function pleuraTerms(
  s: number,
  D: number,
  tD: number,
  chi: number,
  tAt: (d: number) => number,
  fieldBound = PLEURA_WALL_FIELD_BOUND,
): PleuraTerm[] {
  const G = pleuraRoundTrip(tD, chi);
  const k = aLineOrder(s, D);
  const out: PleuraTerm[] = [{ family: 'pleura', order: k, depth: k * D - s, gain: aLineGain(G, k) * tD }];
  if (s <= D) return out;
  const { n, mirror, forward } = pleuraSeriesDepths(s, D);
  const gn = seriesPow(G, n);
  if (!(gn * tD * fieldBound > PLEURA_SERIES_FLOOR)) return out;
  out.push({ family: 'mirror', order: n, depth: mirror, gain: mirrorGain(tD, tAt(mirror), chi, G, n) });
  out.push({ family: 'forward', order: n, depth: forward, gain: forwardGain(tAt(forward), G, n) });
  return out;
}

/**
 * Amplitud del campo del deslizamiento a h mm bajo la pleura (respecto al moteado del hígado antes de la PSF,
 * sin transmisión): 10^((SLIDING_DB − SLIDING_PSF_GAIN_DB)/20)·e^(−h/e-fold).
 */
export function slidingAmplitude(h: number): number {
  return 10 ** ((SLIDING_DB - SLIDING_PSF_GAIN_DB) / 20) * Math.exp(-h / SLIDING_EFOLD_MM);
}

/**
 * Coordenada de retícula del deslizamiento: el punto material de la pleura con la z del pulmón (que ha
 * bajado `caudalMm`: el pulmón que estaba en z + descenso en espiración) a escala del grano a lo largo de
 * la pleura, más h mm hacia dentro (−normal de la piel) a escala del grano en profundidad.
 */
export function slidingLattice(pD: Vec3, outwardNormal: Vec3, caudalMm: number, h: number): Vec3 {
  const a = h / SLIDING_AX_MM;
  return [
    pD[0] / SLIDING_LAT_MM - outwardNormal[0] * a,
    pD[1] / SLIDING_LAT_MM - outwardNormal[1] * a,
    (pD[2] + caudalMm) / SLIDING_LAT_MM - outwardNormal[2] * a,
  ];
}

/** Campo del deslizamiento (`slidingField` de la pasada B, sin transmisión): `seed` es el uSeed del cuadro. */
export function slidingField(pD: Vec3, outwardNormal: Vec3, caudalMm: number, h: number, seed: number, salt = 0): [number, number] {
  const f = scattererField(slidingLattice(pD, outwardNormal, caudalMm, h), 1, seed + SLIDING_SALT + salt);
  const a = slidingAmplitude(h);
  return [f[0] * a, f[1] * a];
}

/**
 * Fracción de aire del haz en el cruce de la pleura y peso de las miradas dirigidas bajo la cortina, en GLSL:
 * los comparten B (el borde blando) y K. Usa `elevSigma`, `lateralSigmaMm` (`LATERAL_PSF_GLSL`) y `uElev`, y
 * declara `uHits2`, la salida de la pleura de A0: (D, dz, ΔL dB, tipo) por línea.
 */
export const CURTAIN_AIR_GLSL = /* glsl */ `
uniform sampler2D uHits2; // A0 h2 (decisión 61): pleura parietal de cada línea
const float CURTAIN_TAPER_MM = ${glslFloat(CURTAIN_TAPER_MM)};
const float CURTAIN_MIN_AIR = ${glslFloat(CURTAIN_MIN_AIR)};
// Φ(x), erf de Abramowitz y Stegun 7.1.26
float normalCdf(float x) {
  float z = abs(x) * 0.70710678;
  float t = 1.0 / (1.0 + 0.3275911 * z);
  float poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  float e = 1.0 - poly * exp(-z * z);
  return x >= 0.0 ? 0.5 * (1.0 + e) : 0.5 * (1.0 - e);
}
// Parte del haz de dos vías al otro lado de un borde, vista desde un plano lateral de elevación (decisión 415)
float elevationShare(float bd, float se) {
  if (bd <= 0.0) return 0.25;
  return 1.0 - normalCdf(max(se - bd, 0.0) * 1.41421356 / se);
}
float curtainEdgeSigmaMm(float se2, float sl, float ez, float lz) {
  return sqrt(se2 * se2 * ez * ez + sl * sl * lz * lz + CURTAIN_TAPER_MM * CURTAIN_TAPER_MM);
}
// Fracción del haz de dos vías (elevSigma es de una vía) que da en el pulmón en el cruce de la pleura
float curtainAirFraction(float dz, float dRow, vec3 dir) {
  vec3 lat = normalize(cross(uElev, dir));
  return normalCdf(dz / curtainEdgeSigmaMm(elevSigma(dRow) * 0.70710678, lateralSigmaMm(dRow), uElev.z, lat.z));
}
// Peso de las miradas dirigidas en K: 1 − fAir bajo la pleura de la cortina de la mirada 0, 1 fuera
float curtainSteerWeight(float r, float D, float fAir) { return D > 0.0 && fAir >= CURTAIN_MIN_AIR && r > D ? 1.0 - fAir : 1.0; }
`;

/**
 * `boundaryWithTubes` en GLSL, para los programas de la pasada B que clasifican el plano central (el directo y la etapa de
 * clasificación). `Cls.tgap` y `Cls.shell` salen del bucle de tubos del clasificador; `tubeNearbyGap` añade los tubos que ese
 * bucle no evaluó: los candidatos fuera de su esfera pero a menos del alcance de ella (solo si `Cls.shell` dice que hay alguno)
 * y los «cercanos» de la celda de la rejilla. El hueco va por lo bajo (sin el ruido del radio): de más solo cuesta una
 * clasificación.
 */
export const TUBE_GAP_GLSL = /* glsl */ `
float tubeNearbyGap(vec3 m, float reach, bool shell) {
  ivec3 cell = tubeCandidates(m);
  float tgap = 1e3;
  int first = shell ? 0 : cell.y;
  for (int k = 0; k < MAX_TUBES; k++) {
    int i = first + k;
    if (i >= cell.y + cell.z) break;
    int t = uTubeGridEnabled != 0 ? int(tubeGridTexel(cell.x + i).x) : i;
    vec4 bs = sceneTexel(t * TUBE_HDR + 3);
    float ds = distance(m, bs.xyz);
    // un tubo no sale de su esfera: más lejos de ella que el alcance no cuenta; los candidatos dentro de la suya ya los evaluó
    // el clasificador (Cls.tgap)
    if (ds > bs.w + reach || (i < cell.y && ds <= bs.w)) continue;
    float rho; float rl; int sg; float ss; float sa;
    float sd = tubeQuery(m, t, rho, rl, sg, ss, sa);
    vec4 hw = sceneTexel(t * TUBE_HDR + 1);
    tgap = min(tgap, sd - (int(hw.y + 0.5) == T_WALL_PORTAL ? clamp(0.24 * rl, 0.5, 1.4) : hw.x) - ${glslFloat(TUBE_NOISE_MAX)} * rl);
  }
  return tgap;
}
void countTubes(inout Cls c, vec3 m, float se) {
  float reach = min(se + 0.5, ${glslFloat(TUBE_GAP_REACH_MM)});
  if (c.bd <= reach || c.tissue == T_BLOOD || c.tissue == T_FLUID) return;
  float tgap = c.tgap;
  if (tgap > reach) tgap = min(tgap, tubeNearbyGap(m, reach, c.shell <= reach));
  if (tgap <= reach) c.bd = tgap;
}
`;
// Keep this template outside the containing GLSL template so the build compacts it.
const COUNT_TUBES_GLSL = /* glsl */ `
  countTubes(c, m, se);`;

/**
 * La misma física en GLSL, común a los dos programas de la pasada B (va detrás de `elevationTissues` y `fieldFor`: usa
 * `elevSigma`, `lateralSigmaMm`, `fieldFor`, `anchoredClump`, `interfaceEcho`, `wallFaceEchoFlat`,
 * `scattererField`, `uSeed`, `uElev` y `uCurtain`). Lleva `CURTAIN_AIR_GLSL` (y con él `uHits2`).
 */
// Keep this template outside the containing GLSL template so the build compacts it.
export function mediumFieldGlsl(cached: boolean, phased = false): string {
  const field = phased ? 'fieldForPh' : 'fieldFor';
  const phase = phased ? 'ph0, g, ' : '';
  return /* glsl */ `  vec3 m = toMaterial(p);
  Warp w = anatomyWarpAt(p, m);
  Cls c = ${cached ? 'rawClass()' : 'classifyWith(m, withCurtain)'};${cached ? '' : COUNT_TUBES_GLSL}
  vec2 f0 = ${field}(m, se, c.tissue, ${phase}normalize(p - uCurvC), w);
  vec3 p1 = p + uElev * se, p2 = p - uElev * se;
  vec3 m1 = toMaterial(p1), m2 = toMaterial(p2);
  vec2 sideBd;
  ivec2 sideT = ${cached ? 'rawElevation(sideBd)' : 'elevationTissues(m1, m2, se, c, withCurtain, sideBd)'};
  vec2 f1 = ${field}(m1, se, sideT.x, ${phase}normalize(p1 - uCurvC), w);
  vec2 f2 = ${field}(m2, se, sideT.y, ${phase}normalize(p2 - uCurvC), w);
  // Reparto del haz en elevación (decisión 415): un cuarto a cada lado dentro de un mismo tejido; junto a un borde, la parte del
  // haz que de verdad cae al otro lado según la distancia del plano lateral a ese borde.
  vec2 share = vec2(sideT.x == c.tissue ? 0.25 : elevationShare(sideBd.x, se), sideT.y == c.tissue ? 0.25 : elevationShare(sideBd.y, se));
  // El borde más cercano del parénquima puede ser ajeno al vaso. Estimar el cruce desde la luz.
  if (uElevFocus.y > 0.0 && c.tissue == T_BLOOD && (c.iface == IF_VEIN || c.iface == IF_PORTAL) &&
      c.kc > 0.0 && any(notEqual(sideT, ivec2(T_BLOOD)))) {
    float R = 1.0 / c.kc;
    float rho = max(0.0, R - c.ifd / length(c.n));
    float axisDot = dot(c.tangent, uElev);
    float a = max(1e-6, 1.0 - axisDot * axisDot);
    float b = rho * dot(normalize(c.n), uElev);
    vec2 exits = (sqrt(b*b + a*(R*R-rho*rho)) - vec2(b,-b)) / a;
    vec2 z = min(exits / se, vec2(1.0)) * 1.41421356;
    if (sideT.x != T_BLOOD) share.x = min(share.x, 1.0 - normalCdf(z.x));
    if (sideT.y != T_BLOOD) share.y = min(share.y, 1.0 - normalCdf(z.y));
  }
  float sideMag = (1.0 - share.x - share.y) * length(f0) + (share.x * length(f1) + share.y * length(f2));
  // venousWallTail: solo si ninguno de los tres planos ya aporta la pared o el tejido de detrás.
  if (uElevFocus.y > 0.0 && c.iface >= IF_VEIN && c.iface <= IF_PORTAL &&
      c.kc > 0.0 && ivec3(c.tissue, sideT) == ivec3(T_BLOOD)) {
    float venousSpreadMm = min(min(se, uElevFocus.y), ${glslFloat(VENOUS_TAIL_RADIUS)} / c.kc);
    float venousOffset = c.ifd / (length(c.n) * venousSpreadMm);
    float venousWallAmplitude = vec4(${VENOUS_WALL_AMPLITUDES.join(',')})[c.iface];
    sideMag += venousWallAmplitude * exp(-venousOffset * venousOffset);
  }
  vec2 field = length(f0) > 1e-6 ? f0 * (sideMag / length(f0)) : f0;
  float clump = uTissueClump4[c.tissue / 4][c.tissue % 4];
  if (clump > 0.0) field *= anchoredClump(m, se, clump, float(c.tissue) * TISSUE_SALT_STEP);
  // densidad de dispersores a escala de milímetros (decisión 89), del plano central como los grumos
  field *= densityGain(m, c.tissue);
  // eco de interfaz (decisiones 57 y 65): la especular, real (fase 0 común a la cara), y la difusa sobre el fasor
  // unidad del moteado de la muestra (incoherente, anclada)
  vec2 e = ${cached ? 'texelFetch(uRawEcho, ivec2(gl_FragCoord.xy), 0).xy' : 'interfaceEcho(c, m, dir, r, se, w, withCurtain)'};
  spec = e.x;
  return field * (1.0 + e.y / max(length(field), 1e-6));`;
}

export function wallFieldBodyGlsl(phased = false): string {
  const base = phased ? 'fieldForPhBase' : 'fieldForBase';
  const phase = phased ? 'ph0, g, ' : '';
  return /* glsl */ `  vec3 m = toMaterial(p);
  Cls c;
  float depth;
  vec3 tn;
  if (!classifyWall(m, c, depth, tn)) { c.tissue = T_FAT; c.n = tn; }
  vec2 field = ${base}(m, se, c.tissue, ${phase}normalize(p - uCurvC), w);
  float clump = uTissueClump4[c.tissue / 4][c.tissue % 4];
  if (clump > 0.0) field *= anchoredClump(m, se, clump, float(c.tissue) * TISSUE_SALT_STEP);
  return field + vec2(WALL_COPY_FACE_GAIN * wallFaceEchoFlat(c, m, dir, w), 0.0);`;
}

export function pleuraGlsl(mediumBody?: string, cached = false): string {
  return /* glsl */ `${CURTAIN_AIR_GLSL}
uniform sampler2D uTrans2; // A o2: rayo único (x la mirada 0, y la dirigida): tope de la transmisión sin la lámina; z la
                           // fracción del haz que sobrevive a los huesos y w la de los especulares (decisiones 88 y 91)
const float PLEURA_RP = ${glslFloat(PLEURA_RP)};
const float PLEURA_RT = ${glslFloat(PLEURA_RT)};
const float CURTAIN_Z0 = ${glslFloat(LUNG_CURTAIN.z0)};
const float SLIDING_AMP = ${glslFloat(slidingAmplitude(0))};
const float SLIDING_EFOLD_MM = ${glslFloat(SLIDING_EFOLD_MM)};
const float SLIDING_LAT_MM = ${glslFloat(SLIDING_LAT_MM)};
const float SLIDING_AX_MM = ${glslFloat(SLIDING_AX_MM)};
const float SLIDING_SALT = ${glslFloat(SLIDING_SALT)};
const float PLEURA_SERIES_FLOOR = ${glslFloat(PLEURA_SERIES_FLOOR)};
const float PLEURA_WALL_FIELD_BOUND = ${glslFloat(PLEURA_WALL_FIELD_BOUND)};
const float WALL_COPY_FACE_GAIN = ${glslFloat(WALL_COPY_FACE_GAIN)};
float pleuraCapMm(float D, float step) { return (max(ceil(D / step - 0.5) - 1.0, 0.0) + 0.5) * step; }
// χ de Ament de la pleura parietal: la parte coherente de su reflexión especular
float pleuraCoherence(float cosI) { float x = uIface[IF_PLEURA_WALL].y * cosI; return exp(-0.5 * x * x); }
float pleuraRoundTrip(float tD, float chi) { return PLEURA_RP * chi * PLEURA_RT * tD; }
float seriesPow(float g, float n) { return n < 0.5 ? 1.0 : pow(max(g, 1e-30), n); }
// (n, d espejo, d directa) a la distancia s > D
vec3 pleuraSeriesDepths(float s, float D) {
  float n = max(floor(s / D) - 1.0, 0.0);
  return vec3(n, (n + 2.0) * D - s, s - (n + 1.0) * D);
}
float aLineOrder(float s, float D) { return max(1.0, floor(s / D + 0.5)); }
float slidingAmplitude(float h) { return SLIDING_AMP * exp(-h / SLIDING_EFOLD_MM); }
// Retícula de slidingLattice para la cara sin espejo (630). El haz aproxima la normal en el retorno.
// El cruce está en el mundo: la traslación caudal se descuenta una sola vez.
vec3 pleuralGrain(vec3 hit, vec3 ray, float h) {
  return (hit + vec3(0.0, 0.0, uResp.x)) / SLIDING_LAT_MM + ray * (h / SLIDING_AX_MM);
}
// Deslizamiento anclado al pulmón (bajado CURTAIN_Z0 − uCurtain.x), grano alargado a lo largo de la pleura
vec2 slidingField(vec3 pD, float h, float salt) {
  vec3 m = toMaterial(pD);
  vec3 q = (m + vec3(0.0, 0.0, CURTAIN_Z0 - uCurtain.x)) / SLIDING_LAT_MM - torsoNormal(m) * (h / SLIDING_AX_MM);
  return scattererField(q, 1.0, uSeed + SLIDING_SALT + salt) * slidingAmplitude(h);
}
// Campo del medio de la imagen en p (mirada 0): clasificación (withCurtain = false bajo la pleura de la cortina:
// lo de detrás de la lámina), tres planos de elevación (¼ ½ ¼, fasor del central), grumos (decisión 56) y eco de
// interfaz (decisión 57: coherente, fase 0 común a la cara, antes de la transmisión). Una llamada por programa y
// fuera de bucles: faceGradient, en el eco, es el código más pesado de B. La jacobiana de la compresión de la
// sonda en p (decisión 63) lleva al mundo la incidencia del eco y de la textura de la pared, en los tres planos. La
// especular va aparte (spec): la pasada B la multiplica por la de sus pares en la apertura (A o2.w, decisión 91; en las
// líneas de la cortina, por la del rayo central, decisión 88).
vec2 mediumField(vec3 p, vec3 dir, float r, float se, bool withCurtain, out float spec) {
${mediumBody ?? mediumFieldGlsl(cached)}
}
// La pared que copia la serie (decisión 61) en p, con el camino en dir: el prefijo de la pared de classify (piel,
// costillas y las capas de la decisión 62, sin órganos ni tubos: la muestra está antes de la pleura), moteado
// anclado con la textura de la pared (fieldForBase: sin la del psoas y del cuadrado, decisión 81), grumos del plano
// central y el eco de cara plana de su capa
// (wallFaceEchoFlat por WALL_COPY_FACE_GAIN: las bandas horizontales tenues de la neblina). Si la muestra pasa
// de la cara interna (en una
// mirada dirigida, ≤ 0,3 mm al final de la copia, junto a la réplica de la pleura), es la capa más honda: la
// grasa preperitoneal, sin cara. Barata a propósito: va en el bucle de la serie, y el JIT de SwiftShader se
// dispara con código pesado en un bucle (faceGradient no puede ir aquí). w: la jacobiana de la compresión de la
// sonda en la pleura de la línea (decisión 63): la de la pared de encima, sin calcularla otra vez en el bucle.
vec2 wallField(vec3 p, vec3 dir, float se, Warp w) {
${wallFieldBodyGlsl()}
}
`;
}
/** Lado GLSL de un par TS/GLSL (`tools/twins/registry.ts`). @twin pleura */
export const PLEURA_GLSL = pleuraGlsl();
