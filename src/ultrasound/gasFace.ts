import { glslFloat } from './receiver';
import { valueNoise } from './speckleField';
import { mix, smoothstep, type Vec3 } from '../core/vec3';

/**
 * Cara y sombra sucia del gas intestinal (decisión 325). Antes, el primer gas de una línea (A0, tipo 2) solo apagaba lo
 * de detrás: la mucosa contra el gas no tenía cara (`classify` no da interfaz al gas), así que el gas era una columna
 * negra de techo liso con una cola de ecos uniforme en todas las líneas, igual que la sombra limpia de un hueso.
 *
 * En una ecografía real la interfaz tejido/gas refleja casi toda la energía (la R de la pleura, tejido/aire), pero no
 * es lisa: burbujas, pliegues y contenido mezclado la rompen en tramos brillantes y huecos, a profundidades algo
 * distintas; detrás, la sombra es «sucia» (reverberaciones entre burbujas) y en algunos puntos nace una cola de cometa.
 *
 * Modelo [EXTRAPOLACIÓN PROPIA]: tres ruidos de valor anclados al cuerpo en el punto del primer gas de la línea (celdas
 * de `cellMm` y `streakCellMm`, como las facetas de las caras, decisión 65) dan, por línea,
 *  - dónde cae la cara dentro del segmento grueso de A0 en que empieza el gas (el gas empieza en (gasHit − paso, gasHit]),
 *  - la ganancia de su eco, de `faceMin` a 1, con el perfil y la amplitud de la pleura (`IF_PLEURA`, tejido/aire) en
 *    incidencia normal,
 *  - si la línea lleva una estría de la sombra sucia (cola de cometa): la cola incoherente de siempre (`tailBase`, la
 *    de antes) crece hasta `tailBase + tailStreak` y se modula en bandas de `ringDownMm` (reverberación dentro de las
 *    burbujas).
 * El hueso no cambia: su sombra limpia sigue siendo la de las decisiones 54, 88 y 91.
 */
export const GAS_FACE = {
  /** Celda (mm) del ruido de la cara: el tamaño de burbujas y pliegues [ESTIMADO, 2–5 mm]. */
  cellMm: 2.5,
  /** Celda (mm) del ruido de las estrías de la sombra sucia [ESTIMADO]. */
  streakCellMm: 3,
  /** Ganancia mínima del eco de la cara (−16 dB): los huecos entre tramos brillantes [ESTIMADO]. */
  faceMin: 0.15,
  /** Cola incoherente sin estría: la de antes de la decisión 325 (~−10 dB del parénquima junto al gas). */
  tailBase: 0.3,
  /** Lo que añade una estría (cola de cometa) a la cola [ESTIMADO: +11 dB en el pico de sus bandas, +6 de media]. */
  tailStreak: 0.75,
  /**
   * Pleura sin espejo (peso negativo, 547). En el trayecto corto pared–pleura se pierden menos ecos de ida y vuelta.
   * [ESTIMADO] +8 dB sobre la base de la 575 para que el grano se vea entre las líneas A de la intercostal.
   */
  smoothFaceTail: 0.75,
  /** [ESTIMADO] Retorno a la base según profundidad pleural (mm), entre la intercostal (28–42) y la pleura tras la cava (>120) de s0028. */
  smoothFaceFadeMm: [45, 90],
  /**
   * Caída de la cola con la distancia al gas (e-fold, mm): 0,58 dB/mm. Con los 40 mm de antes (0,22 dB/mm) caía más despacio de lo
   * que la TGC nominal la amplifica (0,30 dB/mm) y bajo el pulmón quedaba un gris que no se apagaba hasta el fondo de la imagen. Las
   * reverberaciones pagan en cada vuelta la atenuación del tejido que cruzan y la pérdida de cada rebote. [ESTIMADO, 10–20 mm]
   */
  tailEfoldMm: 15,
  /**
   * Ganancia de las réplicas (líneas A) de la mirada 0 por la ganancia de la cara del gas de esa línea (2,2 medial y 8 lateral en la
   * pleura lisa de frente, 0,15–1 en el intestino, 0 de refilón). La réplica k vale (0,9 + esto·cara)·R_t^(k−1)·T_gas^k. Las réplicas
   * siguen el brillo de la cara. Antes valían 0,9·0,5^(k−1)·T_gas^k con cualquier cara y quedaban 52 dB bajo la
   * línea pleural, sin verse. Con 5, la segunda queda unos 29 dB bajo la pleura y la tercera, unos 23 dB bajo la segunda (envolvente de la
   * intercostal de s0028). Solo la mirada 0: en las dirigidas la pleura refleja fuera del eje. [ESTIMADO a la vista]
   */
  replicaGain: 5,
  /** Periodo (mm) de las bandas de la estría: reverberación en burbujas de ~1 mm [ESTIMADO]. */
  ringDownMm: 1.5,
  /** Sal de los ruidos (ajena a las de las facetas). */
  salt: 71.3,
} as const;

/**
 * Gemelo de `bowelGas` (GLSL): para el punto del primer gas `pGas` (mm) y el paso de A0, el retroceso de la cara desde
 * gasHit hacia la sonda (mm, en [0, paso)), la ganancia de su eco y el peso de la estría (0–1).
 * @twin gas-intestinal
 */
export function bowelGas(pGas: Vec3, stepMm: number): [number, number, number] {
  const q: Vec3 = [pGas[0] / GAS_FACE.cellMm, pGas[1] / GAS_FACE.cellMm, pGas[2] / GAS_FACE.cellMm];
  const qs: Vec3 = [pGas[0] / GAS_FACE.streakCellMm, pGas[1] / GAS_FACE.streakCellMm, pGas[2] / GAS_FACE.streakCellMm];
  const u = valueNoise(q, GAS_FACE.salt);
  const v = valueNoise(q, GAS_FACE.salt + 7);
  const w = valueNoise(qs, GAS_FACE.salt + 13);
  return [smoothstep(0.2, 0.8, v) * stepMm, GAS_FACE.faceMin + (1 - GAS_FACE.faceMin) * smoothstep(0.3, 0.7, u), smoothstep(0.55, 0.75, w)];
}

/** Gemelo de `bowelGasTail` (GLSL). El primer gas está a gasHit mm de la sonda y la muestra a d mm bajo él. @twin gas-intestinal */
export function bowelGasTail(streak: number, d: number, gasHit: number): number {
  if (streak < 0) return mix(GAS_FACE.smoothFaceTail, GAS_FACE.tailBase, smoothstep(...GAS_FACE.smoothFaceFadeMm, gasHit));
  const band = 0.55 + 0.45 * Math.cos((2 * Math.PI * d) / GAS_FACE.ringDownMm);
  return (GAS_FACE.tailBase + GAS_FACE.tailStreak * streak) * (1 + (band - 1) * streak);
}

/** Pasada B (las dos miradas). Necesita `valueNoise` (`SPECKLE_TISSUE_GLSL`). @twin gas-intestinal */
export const BOWEL_GAS_GLSL = /* glsl */ `
// Cara y sombra sucia del gas intestinal (decisión 325, gasFace.ts): (retroceso de la cara desde gasHit, ganancia de su
// eco, peso de la estría), de tres ruidos anclados al cuerpo en el punto del primer gas
vec3 bowelGas(vec3 p, float step) {
  vec3 q = p / ${glslFloat(GAS_FACE.cellMm)};
  float u = valueNoise(q, ${glslFloat(GAS_FACE.salt)});
  float v = valueNoise(q, ${glslFloat(GAS_FACE.salt + 7)});
  float w = valueNoise(p / ${glslFloat(GAS_FACE.streakCellMm)}, ${glslFloat(GAS_FACE.salt + 13)});
  return vec3(smoothstep(0.2, 0.8, v) * step, ${glslFloat(GAS_FACE.faceMin)} + ${glslFloat(1 - GAS_FACE.faceMin)} * smoothstep(0.3, 0.7, u), smoothstep(0.55, 0.75, w));
}
float bowelGasTail(float w, float d, float gasHit) {
  if (w < 0.0) return mix(${glslFloat(GAS_FACE.smoothFaceTail)}, ${glslFloat(GAS_FACE.tailBase)}, smoothstep(${GAS_FACE.smoothFaceFadeMm.map(glslFloat).join(', ')}, gasHit));
  float band = 0.55 + 0.45 * cos(6.2831853 * d / ${glslFloat(GAS_FACE.ringDownMm)});
  return (${glslFloat(GAS_FACE.tailBase)} + ${glslFloat(GAS_FACE.tailStreak)} * w) * (1.0 + (band - 1.0) * w);
}
`;
