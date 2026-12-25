import type { Vec3 } from '../../../core/vec3';
import type { SourceVolume } from '../../sourceVolume';

/**
 * Corazón sano de s0028 (decisión 545). La forma es la del corazón promedio de 19 adultos sanos de Rodero y otros (2021, PLoS Comput
 * Biol 17:e1008851; Zenodo 4593739, CC BY 4.0), llevada a las cámaras de esta persona según las máscaras de su propio TAC
 * (TotalSegmentator v1, Zenodo 6802614, CC BY 4.0). `tools/anatomy/s0028-heart/` lo construye y lo instala en un hueco del atlas
 * torácico: no ocupa textura nueva.
 *
 * Dos volúmenes en telediástole:
 * - `HEART_FIELDS`: R, distancia a la sangre de las cámaras (negativa dentro); G, distancia a la cara externa. Los ejes van
 *   girados (textura x, y, z = modelo y, z, x) porque así caben. Bien dentro de la sangre, G guarda −8 − cámara.
 * - `HEART_MOTION`: el desplazamiento del punto de reposo que ocupa cada punto en telesístole, (x, y) y (z, ·). Un solo modo: el plano
 *   valvular baja hacia la punta, que apenas se mueve; la pared se engruesa casi sin cambiar de volumen (−3 %); las aurículas se llenan.
 */
export const HEART_FIELDS: SourceVolume = {
  originMm: [-22.5, -16.5, -40],
  dimensions: [84, 87, 109],
  offset: [96, 52, 389],
  pitchMm: 1.15,
};
export const HEART_MOTION: readonly [SourceVolume, SourceVolume] = [
  { originMm: [-56, -40, -28], dimensions: [37, 30, 32], offset: [0, 52, 478], pitchMm: 4 },
  { originMm: [-56, -40, -28], dimensions: [37, 30, 32], offset: [38, 52, 478], pitchMm: 4 },
];

/** Eje del VI de la base a la punta y dirección del tabique, unitarios; centro del anillo mitral (mm, marco del modelo). */
export const LV_AXIS: Vec3 = [0.625, 0.694, -0.358];
export const LV_SEPTAL: Vec3 = [-0.78, 0.578, -0.241];
export const LV_BASE: Vec3 = [29.38, 9.34, 28.95];
/** Mitad del tabique interauricular, dirección de la AD a la AI y a cuánto de esa mitad se para la cava (mm), aunque se dilate. */
export const ATRIAL_SEPTUM: Vec3 = [-6.28, 8.98, 32.99];
export const ATRIAL_AXIS: Vec3 = [0.6234, -0.7596, 0.1855];
export const ATRIAL_SEPTUM_MM = 3.5;
/** Altura (z, mm) desde la que hay tabique entre la cava y la AI: más abajo, la cava pasa sola y no se recorta. */
export const ATRIAL_SEPTUM_FROM_Z = 22;

/** Válvula auriculoventricular: centro del anillo, eje hacia el ventrículo, dirección de la bisagra de la valva mayor y semiejes. */
export interface CuspValve {
  readonly center: Vec3;
  readonly axis: Vec3;
  readonly major: Vec3;
  /** Semieje hacia la valva mayor y el otro; longitud de la valva mayor y de la menor (mm). */
  readonly size: readonly [number, number, number, number];
}
/**
 * Anillos ajustados para que la bisagra se apoye en la pared en toda su vuelta: la anterior mitral, en la continuidad con la aorta; la
 * septal tricúspide, unos 5 mm más cerca de la punta, el escalón de un corazón sano. Las valvas miden lo que pide cerrar ese anillo como en una válvula sana: los cuerpos se encuentran a
 * 4–5 mm de su plano y los bordes libres se apoyan uno en otro 4–6 mm más, hacia el ventrículo [ESTIMADO].
 */
export const MITRAL: CuspValve = {
  center: [28.8, 7.62, 26.1],
  axis: [0.688, 0.6773, -0.2605],
  major: [-0.4613, 0.6854, 0.5634],
  size: [14.98, 14.67, 23.7, 16.5],
};
export const TRICUSPID: CuspValve = {
  center: [0.4, 34.07, 15.43],
  axis: [0.6203, 0.7808, -0.0745],
  major: [-0.7837, 0.6208, -0.0192],
  size: [15.95, 17.92, 25.3, 17.4],
};
/** Parte de la valva que es cuerpo; el resto, el borde de coaptación. */
export const LEAFLET_BODY = 0.77;
/** Ángulos (rad) del cuerpo y del borde de cada valva desde el plano del anillo: cerrada (dos primeros) y abierta. */
export const LEAFLET_ANGLES = { major: [0.25, 1.5, 1.01, 1.48], minor: [0.36, 1.5, 1.31, 1.7], cusp: [0.2, 1.3, 1.31, 1.66] } as const;
/** Válvulas semilunares: centro, dirección del flujo y radio del anillo. */
export const AORTIC = { center: [17.09, 24.34, 42.75] as Vec3, axis: [-0.7317, 0.103, 0.6738] as Vec3, radius: 10.8 };
export const PULMONARY = { center: [26.14, 36.56, 62.07] as Vec3, axis: [-0.1, -0.9743, 0.2009] as Vec3, radius: 10.5 };
/** Mitad del grosor de las valvas y de las cúspides, y radio de las cuerdas (mm): los de una válvula sana. */
export const LEAFLET_HALF_MM = 0.5;
export const CUSP_HALF_MM = 0.45;
export const CHORDA_MM = 0.25;
/** Puntas de los papilares anterolateral y posteromedial. */
export const PAPILLARY_TIPS: readonly [Vec3, Vec3] = [
  [55.66, 18.91, 28.59],
  [42.84, 21.98, 8.34],
];
/** Las distancias del reposo se acortan al deformarse: cota de la frontera más cercana, que solo pasa de ella el 0,5 % del corazón vacío. */
export const HEART_BOUND = 0.5;
/** Caja del corazón en el modelo (mm). */
export const HEART_BOX = [
  [-42, 86],
  [-24, 75],
  [-18, 84],
] as const;
/** Alcance (mm) de las caras del corazón y paso del tetraedro de su normal. */
export const HEART_FACE_MM = 1.2;
export const HEART_NORMAL_MM = 1;
/** Centro del pulso de una cara, dentro de quien la dibuja (mm): el `IFACE_SHIFT_MM` de la pasada B. */
export const HEART_FACE_SHIFT_MM = 0.35;

/**
 * Aspecto del miocardio en modo B. La hélice gira unos 9° por milímetro de pared y el eco cae cuando el haz corre a lo largo de la
 * fibra: hasta 14,5 dB en tejido aislado (Mottley y Miller 1988), aquí menos porque la apertura mezcla direcciones. Las variaciones
 * lentas dan la asimetría del gris de los ecocardiogramas reales [EXTRAPOLACIÓN PROPIA].
 */
export const MYOCARDIUM_LOOK = {
  helixStart: 1.05,
  helixPerMm: 0.2,
  helixDepthMm: 10,
  fiberDb: 8,
  /** Caída con el haz paralelo a las láminas de la pared (dB), y elipsoide que da su normal: aspecto y centro sobre el eje (mm). */
  sheetDb: 12,
  wallAspect: 3.2,
  wallCenterMm: 12,
  /** El brillo crece desde el endocardio (dB) hasta esa profundidad de pared (mm): el borde de la sangre no es un corte neto. */
  depthDb: -12,
  depthMm: 7,
  /** Láminas paralelas a la pared: grosor y longitud; grano y manchas (mm), con la excursión de cada variación en dB. */
  laminaMm: [1.3, 7],
  laminaDb: 20,
  grainMm: 2.4,
  grainDb: 8,
  patchMm: 14,
  patchDb: 26,
  /** Las paredes auriculares, finas y sin hélice, bajo el miocardio ventricular. */
  atrialDb: -6,
  /** Tope de esas tres caídas y la de las láminas juntas (dB): la pared se apaga según el haz, pero nunca tanto como la sangre. */
  lossDb: -16,
  /** Nivel de las caras frente a la tabla común y sus trozos. */
  endocardiumDb: -15,
  valveDb: -12,
  /** El epicardio que toca el saco, la línea más viva de la pared sin llegar a la pleura; y el que tiene grasa por fuera, casi sin línea. */
  pericardiumDb: -4,
  epicardiumDb: -12,
  facePatchMm: 5,
  facePatchDb: 14,
  /** Pulmón pegado al corazón: mm hasta su saco (entero y nada) y altura desde la que lo está (z; por debajo, el hígado y la cava). */
  lungGapMm: [12, 16],
  lungFromZ: [18, 30],
  /** Lo que pierde el haz al rebotar en él (dB, ida y vuelta). */
  lungMirrorDb: 35,
  /** Lo que le falta al haz reflejado para salir por la piel (mm): hasta el primero no hay espejo; desde el segundo, entero (565). */
  lungMirrorSkinMm: [100, 145],
} as const;
