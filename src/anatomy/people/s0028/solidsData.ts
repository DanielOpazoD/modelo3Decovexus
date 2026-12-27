import { smoothstep, type Vec3 } from '../../../core/vec3';
import { S0028_RENAL_INTERIOR as R } from '../../s0028RenalInteriorData';
import { Tissue } from '../../tissues';
import { S0028_BUNDLE as B } from './descriptor';
export const S0028_RENAL_FACE_MM = 1.2;
// [ESTIMADO] Sobre la base 4,5 del seno (520), la grasa del TAC queda 1,94 dB por encima del contenido
// sin subclasificar. Con 5 dB de salto, los islotes de grasa daban puntos blancos al cruzar el hilio.
export const S0028_SINUS_FAT_GAIN = 1.5;
export const S0028_SINUS_OTHER_GAIN = 1.2;
/**
 * Donde la carta de pared no conoce la celda, la grasa a más de esta profundidad bajo la piel (mm) es visceral: el panículo de
 * esta persona mide 29 mm de mediana y 39 en su percentil 90, y la cara interna de su pared, 38 y 48.
 */
export const S0028_SUBCUTANEOUS_REACH_MM = 50;
/** Profundidad bajo la piel (mm) desde la que la cara anterior del pulmón lleva lámina de diafragma (decisión 375). */
export const S0028_DIAPHRAGM_DEEP_MM = 60;
/**
 * Fascia superficial del panículo (la capa membranosa que todo ecografista ve como una línea continua dentro de la grasa): el TAC no
 * la resuelve, así que su profundidad es una fracción estimada del espesor de la grasa de esta persona, no una medida.
 */
export const S0028_SCARPA_FRACTION = 0.45;
/**
 * La grasa pegada por dentro a la pared (preperitoneal, propia de la pared) es hipoecoica como el panículo; la de más adentro es
 * visceral y ecogénica. Espesor máximo estimado de esa lámina (mm): en el epigastrio de esta persona mide 10 a 12 mm, y llega a 33
 * entre la pared y la cúpula del lóbulo izquierdo (decisión 533).
 */
export const S0028_PREPERITONEAL_MM = 33;
/**
 * Distancia (mm) al corazón hasta la que la grasa es epicárdica o pericárdica (decisión 380): hipoecoica, como la del panículo. Con
 * el material brillante de la grasa visceral, entre el hígado y el corazón salía una banda blanca. Bajo el corazón baja, mm a mm entre z 30
 * y 20, hasta 5: con 15, el borde de esa grasa cruzaba tras la cava hasta la pleura como un bloque oscuro de lado recto (decisión 558).
 */
export const S0028_EPICARDIAL_MM = 15;
export const S0028_EPICARDIAL_LOW_MM = 5;
/** La distancia es z menos esto, entre los dos límites. */
export const S0028_EPICARDIAL_Z0 = 15;
// Los espesores de grasa, desde aquí hasta `S0028_LIVER_FAT_MM`, y las inclinaciones de `S0028_GUT_LAYER_FADE` se eligieron a mano; ni el
// TAC ni ninguna fuente los dan para esta persona. [ESTIMADO]
/**
 * Espesor (mm) de la grasa perirrenal alrededor de cada riñón (decisión 563): la cápsula adiposa de un adulto mide 1–2 cm. Sale de la
 * distancia al riñón, así que su contorno (Gerota) es una curva paralela a él; antes seguía los vóxeles «grasos» de dos cajas del TAC.
 */
export const S0028_PERIRENAL_MM = 14;
/**
 * Desde dónde (mm por dentro de la pared) la lámina hipoecoica pegada a ella deja paso a la grasa visceral, en `S0028_PREPERITONEAL_FADE_MM`:
 * en el flanco y por detrás, enseguida (dentro está la pararrenal); por delante termina a los 33 mm de arriba. De un valor al otro se
 * pasa poco a poco, según lo adelante que esté el punto (y, mm): con un límite de caja salía un borde vertical en la grasa (decisión 563).
 */
export const S0028_PREPERITONEAL_START_MM = [5, 21] as const;
export const S0028_PREPERITONEAL_Y = [0, 50] as const;
export const S0028_PREPERITONEAL_FADE_MM = 12;
export const s0028PreperitonealStart = (y: number): number =>
  S0028_PREPERITONEAL_START_MM[0] +
  (S0028_PREPERITONEAL_START_MM[1] - S0028_PREPERITONEAL_START_MM[0]) * smoothstep(...S0028_PREPERITONEAL_Y, y);
/**
 * El mismo paso donde la carta no mide la pared, en torno a los 50 mm de arriba. Cada grano de 1 mm es de una grasa o de la otra, y las
 * proporciones cambian poco a poco. A menos de `S0028_LIVER_FAT_MM` del hígado no se mezclan: su cápsula refleja según la grasa que toca.
 */
export const S0028_SUBCUTANEOUS_FADE_MM = 24;
export const S0028_LIVER_FAT_MM = 2;
/** De 0 a 1, distinto en cada grano de 1 mm: una sucesión de Kronecker, igual en CPU y GPU y sin lecturas (563). */
export const S0028_FAT_GRAIN = [0.7549, 0.5698, 0.4243] as const;
export const s0028FatGrain = (m: Vec3): number => {
  const v = S0028_FAT_GRAIN.reduce((sum, w, i) => sum + w * Math.floor(m[i]), 0);
  return v - Math.floor(v);
};
/** Inclinación (|y| de la normal) por debajo de la que cada capa del tubo digestivo deja de verse: primero la serosa, luego la muscular y al final la submucosa (564). */
export const S0028_GUT_LAYER_FADE: Readonly<Record<number, number>> = {
  [Tissue.SoftCapsule]: 0.75,
  [Tissue.GutMuscularis]: 0.65,
  [Tissue.GutSubmucosa]: 0.3,
};
/** A menos de esto del hígado la pared no dibuja su línea de peritoneo: la cápsula hepática es esa misma línea, no una segunda. */
export const S0028_LIVER_SEAM_MM = 4;
/**
 * [ESTIMADO] Amplitud del contacto grasa preperitoneal–hígado, en ambas caras del mismo límite sin resolver (379).
 * En portal subcostal y subcostal el pico oblicuo supera la mediana hepática en 18–19 dB. Con −10,5 dB en el eco
 * y el moteado intacto se estiman unos 10 dB de contraste: una línea fina y discreta. Con −17,7 dB (0,13) se perdía
 * en el moteado (GPU real). No se modifica la impedancia de los tejidos.
 */
export const S0028_LIVER_SEAM_GAIN = 0.3;
/** Lo que la línea de la pared se aparta de su cara (mm) por cada mm que el hígado se le acerca desde ahí: a 2 mm de él ya no se ve. [ESTIMADO] */
export const S0028_SEAM_FADE = 0.25;
/** Colocación xyz de cada página 32×32 RG16F de una tabla en el atlas abdominal: x/32 + 6·y/32 + 48·z, tres cifras en base 36. */
export const s0028Pages = (pages: string): number[][] =>
  Array.from({ length: pages.length / 3 }, (_, i) => {
    const c = parseInt(pages.slice(3 * i, 3 * i + 3), 36);
    return [(c % 6) * 32, (Math.floor(c / 6) % 8) * 32, Math.floor(c / 48)];
  });
/** Subidas de una tabla de páginas: la página i son las palabras 2048·i a 2048·(i + 1) de `words`, en su colocación. */
export const s0028PageUploads = (pages: readonly number[][], words: Uint16Array) =>
  pages.map((offset, i) => ({ offset, size: [32, 32, 1], data: words.subarray(2048 * i, 2048 * (i + 1)) }));
/** Páginas de la grasa P3 en el atlas abdominal. */
export const s0028FatPages = (): number[][] => s0028Pages(B.solids.pages);
/** Páginas del interior renal en el atlas abdominal (`R.pageCount`, tres cifras cada una), con el mismo código que la grasa. */
export const s0028RenalPages = (): number[][] => s0028Pages(R.pages);
/** Páginas de la grasa del abdomen a 3 mm, con el mismo código que la grasa P3. */
export const s0028WideFatPages = (): number[][] => s0028Pages(B.wideFat.pages);
/** Entero exacto (0–2047) como half float, como lo guarda una página RG16F. */
export const intHalf = (n: number): number => {
  if (n === 0) return 0;
  const e = Math.floor(Math.log2(n));
  return ((e + 15) << 10) | ((n / 2 ** e - 1) * 1024);
};
/** Radio (mm) del cuerpo vertebral lumbar con que su cortical reparte el eco: un cilindro vertical (decisión 368). [ESTIMADO] */
export const S0028_LUMBAR_BODY_RADIUS_MM = 22;
/** Margen de unión de las dos luces junto al ostio cavoauricular [ESTIMADO]. */
export const S0028_CAVOATRIAL_BLEND_MM = 4;
/**
 * Discos entre los cuerpos vertebrales (decisión 531). El TAC no los rotula y quedaban como grasa, que deja pasar el haz entero:
 * detrás de cada uno salía una barra brillante y la columna parecía un peine. A menos de `reachMm` del hueso, la grasa que queda en
 * la columna de los cuerpos es fibrocartílago: un cilindro que sigue a los cuerpos de T8 a L5 medidos en su TAC. De `low` a `high`
 * retrocede `backwardMm`; de `asideLow` a `asideHigh` se desvía `asideMm` y pierde `slim` de su ancho, como los cuerpos torácicos.
 * Acaba a `behindMm` de su eje, en el dorso de los cuerpos: el canal medular queda libre. Desde `narrowFrom` los cuerpos son más
 * cortos y el dorso avanza `narrow` mm por mm. Termina en `floor`, bajo L5-S1: delante del sacro no hay discos. [ESTIMADO]
 */
export const S0028_DISC = {
  reachMm: 7,
  radiusMm: 18,
  x: 12.5,
  y: -23.5,
  low: -180,
  high: -20,
  backwardMm: 28.5,
  asideLow: -90,
  asideHigh: 90,
  asideMm: 16.5,
  slim: 0.3,
  behindMm: 9.5,
  narrowFrom: 40,
  narrow: 0.14,
  floor: -228,
} as const;
/** Lo que un disco sustituye: solo grasa. Las paredes de los vasos, el músculo y el diafragma que lo rozan se conservan. */
export const S0028_DISC_FATS: readonly Tissue[] = [Tissue.Fat, Tissue.MesentericFat, Tissue.PerirenalFat, Tissue.RetroperitonealFat];
