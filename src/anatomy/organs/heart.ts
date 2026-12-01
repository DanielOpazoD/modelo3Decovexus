import { smoothstep, type Vec3 } from '../../core/vec3';
import type { AnatomyPerson } from '../person';
import { sdDiaphragmSlope, sdEllipsoidLocal, smoothMax, smoothMin, type Diaphragm, type Torso } from '../primitives';
import { Tissue } from '../tissues';

/**
 * Corazón y mediastino (decisión 85) como módulo de órgano (decisión 46). Por encima de la cúpula (`sdDiaphragm` < 0) no
 * todo es pulmón: el corazón, en su saco pericárdico, apoya en el centro tendinoso y en la hemicúpula izquierda, y lo
 * rodea el tejido del mediastino (grasa y tejido conectivo), que sigue por detrás hasta la columna alrededor de la aorta
 * torácica; los pulmones quedan a los lados y detrás. Marco levógiro: x = izquierda del paciente, y = anterior, z = craneal.
 *
 * - Cuatro cavidades de sangre (elipsoides): el VI y el VD en el marco de los ventrículos, cuyo eje largo va de la base
 *   (atrás, arriba y a la derecha) a la punta (delante, abajo y a la izquierda: 45° a la izquierda del plano sagital y
 *   29° hacia abajo); la AD y la AI alineadas con el tronco. El VD es una media luna: su elipsoide sin lo que queda a
 *   menos del tabique interventricular del VI; la AD, sin lo que queda a menos del tabique interauricular de la AI y del
 *   auriculoventricular del VI. La AI apoya en la base del VI. Tricúspide y mitral son orificios abiertos (las cavidades se
 *   solapan: la mitral, de 14–20 mm), sin valvas.
 * - El miocardio de cada cámara rodea su cavidad; el pericardio es la capa de 1,5 mm que envuelve el miocardio y dibuja
 *   la cara pericárdica (`Interface.Pericardium`, de un lado). Sobre la cúpula el saco apoya en el diafragma: cavidades y
 *   miocardio se recortan a su pared y al pericardio por encima del suelo (`heartFloor`; la cara inferior es plana).
 * - Mediastino: 5 mm de grasa alrededor del saco, 15 mm más junto a la cúpula alrededor de los ventrículos (la grasa de los
 *   ángulos cardiofrénicos), unida de forma suave a la columna del mediastino posterior (aorta torácica, esófago y ácigos,
 *   que no se modelan aparte) desde la cúpula.
 * - La VCI entra en el suelo de la AD (`ivcAtrium`); atlas y alternativa conservan sus propios registros estáticos (315).
 *
 * Cifras [ESTIMADO] sobre valores publicados de un adulto (ASE/EACVI 2015: AD ≤ 53 × 44 mm; VD basal 25–41 mm y pared libre
 * 3–5 mm; VI telediastólico 42–58 mm con pared de 6–10 mm; AI 27–40 mm AP), con la geometría de un esquema de elipsoides
 * encajado en el tórax del modelo (poco profundo: 106 mm de la cara anterior de la vértebra a la pared anterior), no de una
 * malla segmentada: el VD basal (23–27 mm en el plano de cuatro cámaras) y la AI (27 mm AP) quedan en el límite inferior.
 * Las constantes del shader salen de aquí.
 */

/** Ejes del marco de los ventrículos (filas de la base): largo (base → punta), septal (VI → VD) y el tercero. */
export const HEART_AXES: readonly [Vec3, Vec3, Vec3] = [
  [0.6203, 0.6203, -0.48],
  [-0.7071, 0.7071, 0],
  [0.3394, 0.3394, 0.8772],
];
/** Origen del marco de los ventrículos: el centro de la cavidad del VI (mm, marco del tronco). */
export const HEART_ORIGIN: Vec3 = [39, 30, 50];

/**
 * Cavidades: centro y semiejes (mm). VI y VD en el marco de los ventrículos (largo, septal, tercero); AD y AI en el del
 * tronco (x, y, z).
 */
export const HEART_CAVITIES = {
  lv: { c: [0, 0, 0] as Vec3, r: [37, 21, 21] as Vec3 },
  rv: { c: [-9, 27, -10] as Vec3, r: [40, 22, 32] as Vec3 },
  ra: { c: [-22, 6, 70] as Vec3, r: [22, 21, 30] as Vec3 },
  la: { c: [13, 5, 83] as Vec3, r: [24, 14, 23] as Vec3 },
} as const;

/**
 * La AD inclinada hacia delante por arriba (coseno y seno de 25°, en el plano sagital): su suelo, atrás, recibe la VCI; su
 * parte alta queda delante de la AI.
 */
export const RA_TILT = [0.9063, 0.4226] as const;

/**
 * Grosores (mm): pared de cada cámara (VI, VD, AD, AI), tabiques interventricular, interauricular y auriculoventricular, y
 * pericardio.
 */
export const HEART_WALLS = { lv: 8, rv: 4, ra: 2, la: 2.5, ivs: 9, ias: 4, avs: 6, pericardium: 1.5 } as const;

/**
 * Más de esto (mm) por encima de la cúpula, la VCI solo existe dentro de la AD (el suelo de la aurícula: el pericardio y su
 * pared, más 1,5 mm por la pendiente de la cúpula bajo el lado medial de la VCI): su orificio está en ese suelo y su embudo
 * no atraviesa paredes ni tabiques aunque la congestión la dilate (hasta ×1,57 en los casos); fuera de la aurícula gana el
 * corazón.
 */
export const IVC_ORIFICE_MM = HEART_WALLS.pericardium + HEART_WALLS.ra + 1.5;
/**
 * Forma del corazón de una persona: marco de los ventrículos y sus cuatro cavidades, con las mismas paredes y tabiques. Sin ella
 * (`AnatomyPerson.heart`) vale la esquemática de arriba. Las coordenadas son anteriores al registro (`heartShift`).
 */
export interface HeartShape {
  readonly origin: Vec3;
  readonly axes: readonly [Vec3, Vec3, Vec3];
  /** AD según EKO-neon: excursión radial, aplanamiento posterior y fracción del descenso tricuspídeo que sigue el techo. */
  readonly atrialReservoir?: Vec3;
  readonly cavities: {
    readonly lv: { readonly c: Vec3; readonly r: Vec3 };
    readonly rv: { readonly c: Vec3; readonly r: Vec3 };
    readonly ra: { readonly c: Vec3; readonly r: Vec3 };
    readonly la: { readonly c: Vec3; readonly r: Vec3 };
  };
}
export const HEART_SHAPE: HeartShape = { origin: HEART_ORIGIN, axes: HEART_AXES, cavities: HEART_CAVITIES };
const RA_POSTERIOR_BLEND_MM = 6;

/**
 * Latido del corazón (decisión 410): escala de los semiejes de sus cavidades, [VI largo, VI corto, VD largo, VD corto, AD].
 * Los ventrículos se encogen alrededor de su centro; los tabiques y el epicardio se quedan en su sitio (los del reposo), de modo
 * que la pared se engruesa en sístole. [ESTIMADO] Telesístole de un adulto sano: el VI acorta 10 % su eje largo y 33 % el corto
 * (diámetro 40 → 27 mm, fracción de eyección ≈ 60 %); el VD, 15 % y 20 % (cambio de área ≈ 35 %), por su función sistólica. La
 * AD se llena mientras los ventrículos se vacían: es la del reposo (su TAC) en la telesístole y un 15 % más baja tras la
 * contracción auricular: su techo baja hacia el suelo, donde entra la cava, que no se mueve, y su anchura junto a la entrada no
 * cambia (la subxifoidea sigue viendo la cava entrar en ella, decisión 391).
 */
export type HeartBeat = readonly [number, number, number, number, number];
export const HEART_AT_REST: HeartBeat = [1, 1, 1, 1, 1];
export const CHAMBER_SHORTENING = { lvLong: 0.1, lvShort: 0.33, rvLong: 0.15, rvShort: 0.2, ra: 0.15 } as const;
export function heartBeatOf(ventricles?: { lv: number; rv: number }): HeartBeat {
  if (!ventricles) return HEART_AT_REST;
  const k = CHAMBER_SHORTENING,
    { lv, rv } = ventricles;
  return [1 - k.lvLong * lv, 1 - k.lvShort * lv, 1 - k.rvLong * rv, 1 - k.rvShort * rv, 1 - k.ra * (1 - lv)];
}
const shapeOf = (person?: AnatomyPerson): HeartShape => person?.heart ?? HEART_SHAPE;
/** Estimated inferior approach lip, derived from the existing atrium and orifice thickness. */
export const raApproachTopZ = (shape: HeartShape): number =>
  shape.cavities.ra.c[2] - Math.hypot(shape.cavities.ra.r[1] * RA_TILT[1], shape.cavities.ra.r[2] * RA_TILT[0]) + IVC_ORIFICE_MM;
export const RA_APPROACH_TOP_Z = raApproachTopZ(HEART_SHAPE);

/**
 * Mediastino: grasa alrededor del saco (mm), unión suave con la columna (mm), grasa de los ángulos cardiofrénicos (en la
 * cúpula el margen crece `padMm`, nada a `padHeightMm` por encima) y columna del mediastino posterior, un cilindro
 * elíptico en z desde la cúpula hasta `top` (centro x, y y semiejes).
 */
export const MEDIASTINUM = {
  fatMm: 5,
  blendMm: 16,
  padMm: 15,
  padHeightMm: 20,
  column: { x: 6, y: -18, ax: 27, ay: 16, top: 130 },
  /**
   * Decisión 331: con el atlas, la columna llega por detrás a sus cuerpos vertebrales, más hondos que los del tronco
   * esquemático (con la de arriba acababa en y −34 y dejaba pulmón entre la aorta y la vértebra); el borde anterior no cambia.
   */
  atlasColumn: { x: 6, y: -28, ax: 32, ay: 26 },
  /** Cota de ambas posiciones del saco y columna posterior fija (315):
   * unión de la esfera original y su traslación; radio 94 + |shift|/2 < 108.
   * Es sólo descarte, no una envolvente de tejido añadido.
   */
  bound: { c: [22, 22, 47.5] as Vec3, r: 108 },
} as const;

/** Registro estático del conjunto, no de una cámara aislada (315).
 * Hitos regionales s0028: transición cava-corazón z≈12, suelo anterior z≈−3.
 * R1: retirar 10 mm del avance anterior evita VD–esternón; +2 conserva
 * la luz del eje cava existente. El espacio retroesternal de s0028 no se homologa
 * exactamente con este corazón esquemático (máscara heart sin VD separado).
 * Traslada VI/VD/AD/AI, tabiques, saco y envolvente juntos; no cambia tamaños.
 * [EXTRAPOLACIÓN PROPIA] / NEEDS_CALIBRATION: no hay máscara de AD separada.
 */
export const HEART_ATLAS_SHIFT: Vec3 = [0, 2, -25];
/** Misma traslación estática que heartShift en GLSL, según el atlas cargado. @twin organo-corazon */
export function heartShift(person?: AnatomyPerson): Vec3 {
  return person?.assets.buffers.abdominal ? HEART_ATLAS_SHIFT : [0, 0, 0];
}
function registeredHeartPoint(m: Vec3, person?: AnatomyPerson): Vec3 {
  if (!person?.assets.buffers.abdominal) return m;
  const shift = heartShift(person);
  return [m[0] - shift[0], m[1] - shift[1], m[2] - shift[2]];
}

const W = HEART_WALLS;
const MED = MEDIASTINUM;
const WALL4 = [W.lv, W.rv, W.ra, W.la] as const;

/**
 * Distancia al suelo del corazón (mm, negativa por encima de la cúpula): la del diafragma con su pendiente limitada a 2,
 * dDome·max(1, pendiente/2) = (z_cúpula − z)/min(pendiente, 2). En el borde de una hemicúpula, donde su altura sube con
 * tangente vertical, `sdDiaphragm` casi se anula en toda la columna de encima y el recorte del corazón y la grasa de la
 * cúpula levantaban allí cortinas de miocardio en las cavidades y aletas de grasa en el pulmón; con la pendiente de hasta 2
 * (63°) la distancia es la del plano tangente, la misma que antes en la cúpula lisa.
 */
export function heartFloor(dDome: number, slope: number): number {
  return dDome * Math.max(1, slope / 2);
}

/** `heartFloor` en el punto m (TS: la cara del pericardio, el corte y el navegador 3D). */
export function domeFloor(m: Vec3, d: Diaphragm, torso: Torso): number {
  const [dDome, slope] = sdDiaphragmSlope(m, d, torso);
  return heartFloor(dDome, slope);
}

/** Coordenadas de un punto en el marco de los ventrículos. */
export function heartFrame(m: Vec3, person?: AnatomyPerson): Vec3 {
  m = registeredHeartPoint(m, person);
  const { origin, axes: a } = shapeOf(person);
  const d: Vec3 = [m[0] - origin[0], m[1] - origin[1], m[2] - origin[2]];
  return [
    d[0] * a[0][0] + d[1] * a[0][1] + d[2] * a[0][2],
    d[0] * a[1][0] + d[1] * a[1][1] + d[2] * a[1][2],
    d[0] * a[2][0] + d[1] * a[2][1] + d[2] * a[2][2],
  ];
}

/** Coordenadas de un punto en el marco de la AD (su centro, inclinada `RA_TILT` en el plano sagital). */
export function raFrame(m: Vec3, person?: AnatomyPerson): Vec3 {
  m = registeredHeartPoint(m, person);
  const [c, s] = RA_TILT,
    ra = shapeOf(person).cavities.ra.c;
  const y = m[1] - ra[1];
  const z = m[2] - ra[2];
  return [m[0] - ra[0], y * c - z * s, y * s + z * c];
}

/** Elipsoide de la AD sin los tabiques (mm, negativa dentro): la VCI que entra en ella. */
export function raSdf(m: Vec3, person?: AnatomyPerson): number {
  return sdEllipsoidLocal(raFrame(m, person), shapeOf(person).cavities.ra.r);
}

/** Inferior crossing of the statically registered tilted RA at this XY.
 * Outside its projection, the lowest pole bounds the approach; no atrial opening is invented.
 */
export function raInferiorZ(x: number, y: number, person?: AnatomyPerson): number {
  const shift = heartShift(person);
  x -= shift[0];
  y -= shift[1];
  const ra = shapeOf(person).cavities.ra;
  const [c, s] = RA_TILT,
    [rx, ry, rz] = ra.r,
    dx = x - ra.c[0],
    dy = y - ra.c[1],
    a = (s * s) / (ry * ry) + (c * c) / (rz * rz),
    b = 2 * dy * c * s * (1 / (rz * rz) - 1 / (ry * ry)),
    cc = (dx * dx) / (rx * rx) + dy * dy * ((c * c) / (ry * ry) + (s * s) / (rz * rz)) - 1,
    discriminant = b * b - 4 * a * cc;
  return shift[2] + ra.c[2] + (discriminant >= 0 ? (-b - Math.sqrt(discriminant)) / (2 * a) : -Math.hypot(ry * s, rz * c));
}

/**
 * La VCI junto a la aurícula (en `classify`, tras hallar el tubo de la VCI; `floor` = `heartFloor`): la cavidad de la AD,
 * con sus tabiques tallados y recortada por la cúpula, y si el punto está fuera de ella a más de `IVC_ORIFICE_MM` sobre la
 * cúpula, donde la VCI no existe (gana el corazón: la VCI dilatada no borra el tabique interauricular ni entra en la AI).
 * `cut` es la distancia (cota) a las dos fronteras que eso crea.
 */
export function ivcAtrium(m: Vec3, floor: number, person?: AnatomyPerson): { cavity: number; outside: boolean; cut: number } {
  const ra = heartChambers(m, person)[2];
  const cavity = Math.max(ra, floor + W.pericardium + W.ra);
  const approach = Math.min(raInferiorZ(m[0], m[1], person), raApproachTopZ(shapeOf(person)) + heartShift(person)[2]) - m[2];
  // A diaphragm below the inherited atrium must not delete the intervening cava.
  // Above the actual atrial entry, the original septal/outer exclusion remains.
  return {
    cavity,
    outside: ra >= 0 && floor < -IVC_ORIFICE_MM && approach < 0,
    cut: Math.min(cavity, Math.max(-ra, floor + IVC_ORIFICE_MM, approach)),
  };
}

/**
 * Distancias (mm, negativas dentro) a las cavidades del VI, VD, AD y AI, con los tabiques tallados: el VD, a `ivs` del VI;
 * la AD, a `ias` de la AI y a `avs` del VI. Sin el recorte de la cúpula. Con `beat`, los ventrículos en ese instante del latido;
 * los tabiques se tallan siempre desde el VI en reposo.
 */
export function heartChambers(m: Vec3, person?: AnatomyPerson, beat: HeartBeat = HEART_AT_REST): [number, number, number, number] {
  return heartChambersAt(m, person, beat);
}

/** `heartChambers` en un instante del latido. @twin organo-corazon */
export function heartChambersAt(m: Vec3, person: AnatomyPerson | undefined, beat: HeartBeat): [number, number, number, number] {
  const q = heartFrame(m, person);
  const { cavities: cav, atrialReservoir } = shapeOf(person);
  const lv0 = sdEllipsoidLocal(q, cav.lv.r);
  const lv = sdEllipsoidLocal(q, [cav.lv.r[0] * beat[0], cav.lv.r[1] * beat[1], cav.lv.r[2] * beat[1]]);
  const rvR: Vec3 = [cav.rv.r[0] * beat[2], cav.rv.r[1] * beat[3], cav.rv.r[2] * beat[3]];
  const rv = Math.max(sdEllipsoidLocal([q[0] - cav.rv.c[0], q[1] - cav.rv.c[1], q[2] - cav.rv.c[2]], rvR), W.ivs - lv0);
  const a = registeredHeartPoint(m, person);
  const la = sdEllipsoidLocal([a[0] - cav.la.c[0], a[1] - cav.la.c[1], a[2] - cav.la.c[2]], cav.la.r);
  // la AD, más baja hacia su polo inferior (en su marco, z = −r_z): el suelo por donde entra la cava no se mueve
  const f = raFrame(m, person),
    r = cav.ra.r,
    s = beat[4];
  let radial = 1,
    z = f[2] + (1 - s) * r[2];
  if (atrialReservoir) {
    // La pared libre cambia de anchura lejos del ostio. El techo sigue parte del descenso tricuspídeo, con el polo de la cava fijo.
    radial -= (1 - s) * atrialReservoir[0] * smoothstep(-0.85 * r[2], -0.15 * r[2], f[2]);
    z += atrialReservoir[2] * (1 - beat[2]) * cav.rv.r[0] * smoothstep(0, r[2], f[2]);
  }
  const ell = sdEllipsoidLocal([f[0], f[1], z], [r[0] * radial, r[1] * radial, r[2] * s]);
  const free = atrialReservoir ? smoothMax(ell, -f[1] - atrialReservoir[1] * r[1] * radial, RA_POSTERIOR_BLEND_MM) : ell;
  const ra = Math.max(free, Math.max(W.ias - la, W.avs - lv0));
  return [lv, rv, ra, la];
}

/** Resultado de `thorax`: tejido, distancia a la frontera y valor de la distancia de la cara del pericardio (1e3 sin ella). */
export interface ThoraxClass {
  tissue: Tissue;
  bd: number;
  ifd: number;
}

/**
 * Tórax, por encima de la cúpula (`dDome` = `sdDiaphragm` < 0; `floor` = `heartFloor`): sangre de una cavidad, miocardio,
 * pericardio o grasa del mediastino (los dos, `Tissue.Mediastinum`), o pulmón. Cavidades y miocardio se recortan por encima
 * del suelo a su pared y al pericardio; el saco (miocardio y pericardio) no. La capa del pericardio dibuja su cara (de un
 * lado) a la distancia del epicardio recortado. La grasa de los ángulos cardiofrénicos solo rodea los ventrículos (junto a
 * las aurículas y la VCI, el pulmón baja hasta el saco). La distancia a la frontera no cuenta los tubos (como en el hígado)
 * y es una cota salvo junto al borde de una hemicúpula (el suelo no es allí una distancia); `classify` le suma la columna
 * y la pared.
 */
export function thorax(m: Vec3, dDome: number, floor: number, person?: AnatomyPerson, beat: HeartBeat = HEART_AT_REST): ThoraxClass {
  const b = MED.bound;
  const out = Math.hypot(m[0] - b.c[0], m[1] - b.c[1], m[2] - b.c[2]) - b.r;
  if (out > 0) return { tissue: Tissue.Lung, bd: Math.min(-dDome, out), ifd: 1e3 };
  // las cavidades laten (decisión 410); el epicardio y la grasa salen de las del reposo
  const c0 = heartChambers(m, person);
  const c = beat === HEART_AT_REST ? c0 : heartChambers(m, person, beat);
  const p = W.pericardium;
  let cav = 1e3;
  let epi = 1e3;
  for (let i = 0; i < 4; i++) {
    cav = Math.min(cav, Math.max(c[i], floor + p + WALL4[i]));
    epi = Math.min(epi, c0[i] - WALL4[i]);
  }
  if (cav < 0) return { tissue: Tissue.Blood, bd: -cav, ifd: 1e3 };
  // el epicardio, recortado a la capa del pericardio sobre la cúpula
  const epiC = Math.max(epi, floor + p);
  if (epiC < 0) return { tissue: Tissue.Myocardium, bd: Math.min(-epiC, cav), ifd: 1e3 };
  if (epi < p) return { tissue: Tissue.Mediastinum, bd: Math.min(epiC, -dDome), ifd: epiC };
  const pad = MED.padMm * Math.min(1, Math.max(0, 1 + floor / MED.padHeightMm));
  const fe = Math.min(c0[0] - W.lv - pad, c0[1] - W.rv - pad, c0[2] - W.ra, c0[3] - W.la);
  const fat = (fe - p - MED.fatMm) / (1 + MED.padMm / MED.padHeightMm);
  // la columna del mediastino posterior: elipse en (x, y) cortada por arriba en `top`
  const k = person?.assets.buffers.abdominal ? MED.atlasColumn : MED.column;
  const column = Math.max(sdEllipsoidLocal([m[0] - k.x, m[1] - k.y, 0], [k.ax, k.ay, 1e3]), m[2] - MED.column.top);
  const med = smoothMin(fat, column, MED.blendMm);
  if (med < 0) return { tissue: Tissue.Mediastinum, bd: Math.min(-med, Math.min(epiC, -dDome)), ifd: 1e3 };
  return { tissue: Tissue.Lung, bd: Math.min(med, -dDome), ifd: 1e3 };
}

/**
 * Epicardio recortado por el suelo (mm, negativa dentro del miocardio y las cavidades; `floor` = `heartFloor`): la cara
 * del pericardio (`faceSdf`) y la malla del navegador 3D. Solo TS.
 */
export function heartOuterSdf(m: Vec3, floor: number, person?: AnatomyPerson): number {
  const c = heartChambers(m, person);
  return Math.max(Math.min(c[0] - W.lv, c[1] - W.rv, c[2] - W.ra, c[3] - W.la), floor + W.pericardium);
}

const vec = (v: readonly number[]): string => `vec${v.length}(${v.map((x) => x.toFixed(4)).join(',')})`;
/** vec3 del shader: origen y ejes del marco de los ventrículos; semiejes del VI; centro y semiejes del VD, de la AD y de la AI. */
const vectorsOf = ({ origin, axes, cavities: c }: HeartShape) => [origin, ...axes, c.lv.r, c.rv.c, c.rv.r, c.ra.c, c.ra.r, c.la.c, c.la.r];
const V3 = vectorsOf(HEART_SHAPE);
const ATRIAL_GLSL = /* glsl */ `float ra = sdEllipsoidLocal(raFrame(m) + vec3(0.0, 0.0, (1.0 - s) * HV[8].z), HV[8] * vec3(1.0, 1.0, s));`;
const atrialReservoirGlsl = ([freeWall, posterior, roof]: Vec3) => /* glsl */ `
  vec3 f=raFrame(m),r=HV[8];
  float radial=1.0-(1.0-s)*${freeWall.toFixed(2)}*smoothstep(-0.85*r.z,-0.15*r.z,f.z);
  float z=f.z+(1.0-s)*r.z+${roof.toFixed(2)}*(1.0-b.z)*HV[6].x*smoothstep(0.0,r.z,f.z);
  float ra=sdEllipsoidLocal(vec3(f.xy,z),r*vec3(radial,radial,s));
  ra=-smoothMin(-ra,f.y+${posterior.toFixed(2)}*r.y*radial,${RA_POSTERIOR_BLEND_MM.toFixed(1)});
`;
/**
 * Textos de `HEART_GLSL` que dependen de la forma. Una persona con forma propia los sustituye por los suyos en su shader.
 */
export const heartShapeGlsl = (shape: HeartShape) => ({
  vectors: vectorsOf(shape).map(vec).join(','),
  atrium: shape.atrialReservoir ? atrialReservoirGlsl(shape.atrialReservoir) : ATRIAL_GLSL,
});
/**
 * vec4 del shader: paredes; tabiques y pericardio; grasa, unión, grasa de la cúpula y su altura; columna (x, y, semiejes);
 * esfera envolvente; tope de la columna, suelo de la AD e inclinación de la AD; columna con el atlas (decisión 331).
 */
const V4 = [
  WALL4,
  [W.ivs, W.ias, W.avs, W.pericardium],
  [MED.fatMm, MED.blendMm, MED.padMm, MED.padHeightMm],
  [MED.column.x, MED.column.y, MED.column.ax, MED.column.ay],
  [...MED.bound.c, MED.bound.r],
  [MED.column.top, IVC_ORIFICE_MM, ...RA_TILT],
  [MED.atlasColumn.x, MED.atlasColumn.y, MED.atlasColumn.ax, MED.atlasColumn.ay],
];

/**
 * Gemelo GLSL (usa `sdEllipsoidLocal` y `smoothMin` de la anatomía; las constantes, en `HV` y `HW` con el orden de `V3` y
 * `V4`): `thorax` recibe en `n` la normal de la cúpula (de ella saca el suelo, `heartFloor`) y devuelve el tejido (T_BLOOD,
 * T_MYOCARDIUM, T_MEDIASTINUM o T_LUNG), su distancia a la frontera en `bd` y la de la cara del pericardio en `ifd` (1e3 sin
 * ella); en la capa del pericardio deja en `n` la normal del epicardio (la del elipsoide de la cámara más cercana, o la de
 * la cúpula donde el saco apoya en ella), y en el pulmón cuya frontera más cercana es la del mediastino, la de esa frontera
 * (el espejo de la pasada A). Una sola llamada a `epiNormal`. La matriz lleva los ejes en columnas: (m − O)·B da las
 * coordenadas del marco.
 * @twin organo-corazon
 */
export const HEART_GLSL = /* glsl */ `
const vec3 HV[${V3.length}] = vec3[${V3.length}](${V3.map(vec).join(',')});
const vec4 HW[${V4.length}] = vec4[${V4.length}](${V4.map(vec).join(',')});
const vec4 HEART_SHORTENING = ${vec([CHAMBER_SHORTENING.lvLong, CHAMBER_SHORTENING.lvShort, CHAMBER_SHORTENING.rvLong, CHAMBER_SHORTENING.rvShort])};
const float RA_SHORTENING = ${CHAMBER_SHORTENING.ra.toFixed(4)};
const mat3 HB = mat3(HV[1], HV[2], HV[3]);
vec3 heartShift() { return uAbdominalAtlasEnabled!=0 ? ${vec(HEART_ATLAS_SHIFT)} : vec3(0.0); }
vec3 heartFrame(vec3 m) { return (m - heartShift() - HV[0]) * HB; }
vec3 raFrame(vec3 m) { vec3 d = m - heartShift() - HV[7]; return vec3(d.x, d.y * HW[5].z - d.z * HW[5].w, d.y * HW[5].w + d.z * HW[5].z); }
float raSdf(vec3 m) { return sdEllipsoidLocal(raFrame(m), HV[8]); }
// normal del epicardio: la del elipsoide de la cámara más cercana (e: epicardio de cada una; VI y VD del marco al tronco; la
// AD, con la inversa de la rotación de raFrame)
vec3 epiNormal(vec3 m, vec4 e, float epi) {
  vec3 q = heartFrame(m);
  vec3 g = raFrame(m) / (HV[8] * HV[8]);
  return normalize(epi == e.x ? HB * (q / (HV[4] * HV[4])) : epi == e.y ? HB * ((q - HV[5]) / (HV[6] * HV[6]))
    : epi == e.z ? vec3(g.x, g.y * HW[5].z + g.z * HW[5].w, g.z * HW[5].z - g.y * HW[5].w) : (m - heartShift() - HV[9]) / (HV[10] * HV[10]));
}
vec4 heartChambersAt(vec3 m, vec4 b, float s) {
  vec3 q = heartFrame(m);
  float lv0 = sdEllipsoidLocal(q, HV[4]);
  float lv = sdEllipsoidLocal(q, HV[4] * b.xyy);
  float la = sdEllipsoidLocal(m - heartShift() - HV[9], HV[10]);
  ${ATRIAL_GLSL}
  return vec4(lv, max(sdEllipsoidLocal(q - HV[5], HV[6] * b.zww), HW[1].x - lv0), max(ra, max(HW[1].y - la, HW[1].z - lv0)), la);
}
vec4 heartChambers(vec3 m) { return heartChambersAt(m, vec4(1.0), 1.0); }
// (cavidad de la AD tallada y recortada por el suelo hF, fuera de ella a más de IVC_ORIFICE_MM sobre él (1/0), cota de sus
// fronteras)
float raInferiorZ(vec2 p) {
  vec2 d=p-heartShift().xy-HV[7].xy;
  vec3 r=HV[8];
  float c=HW[5].z,s=HW[5].w;
  float a=s*s/(r.y*r.y)+c*c/(r.z*r.z);
  float b=2.0*d.y*c*s*(1.0/(r.z*r.z)-1.0/(r.y*r.y));
  float cc=d.x*d.x/(r.x*r.x)+d.y*d.y*(c*c/(r.y*r.y)+s*s/(r.z*r.z))-1.0;
  float disc=b*b-4.0*a*cc;
  return heartShift().z+HV[7].z+(disc>=0.0?(-b-sqrt(disc))/(2.0*a):-length(vec2(r.y*s,r.z*c)));
}
vec3 ivcAtrium(vec3 m, float hF) {
  float ra = heartChambers(m).z;
  float cavity = max(ra, hF + HW[1].w + HW[0].z);
  float approach=min(raInferiorZ(m.xy),${RA_APPROACH_TOP_Z.toFixed(8)}+heartShift().z)-m.z;
  return vec3(cavity, ra >= 0.0 && hF < -HW[5].y && approach < 0.0 ? 1.0 : 0.0, min(cavity, max(max(-ra, hF + HW[5].y),approach)));
}
int thorax(vec3 m, float dDome, out float bd, out float ifd, inout vec3 n) {
  ifd = 1e3;
  // el suelo del corazón (heartFloor): la pendiente de la cúpula sale de su normal (n.z = −1/pendiente), limitada a 2
  float hF = dDome * max(1.0, -0.5 / n.z);
  float outside = distance(m, HW[4].xyz) - HW[4].w;
  bd = min(-dDome, outside);
  if (outside > 0.0) return T_LUNG;
  vec4 c0 = heartChambers(m);
  vec4 c = heartChambersAt(m, vec4(1.0) - HEART_SHORTENING * uMotion.yyzz, 1.0 - RA_SHORTENING * (1.0 - uMotion.y));
  float p = HW[1].w;
  vec4 cc = max(c, vec4(hF + p) + HW[0]);
  float cav = min(min(cc.x, cc.y), min(cc.z, cc.w));
  vec4 e = c0 - HW[0];
  float epi = min(min(e.x, e.y), min(e.z, e.w));
  bd = -cav;
  if (cav < 0.0) return T_BLOOD;
  float epiC = max(epi, hF + p);
  bd = min(-epiC, cav);
  if (epiC < 0.0) return T_MYOCARDIUM;
  // la grasa: alrededor del saco y, junto a los ventrículos, la de los ángulos cardiofrénicos sobre la cúpula
  vec4 f = e - vec4(vec2(HW[2].z * clamp(1.0 + hF / HW[2].w, 0.0, 1.0)), 0.0, 0.0);
  float fe = min(min(f.x, f.y), min(f.z, f.w));
  float fat = (fe - p - HW[2].x) / (1.0 + HW[2].z / HW[2].w);
  // la columna del mediastino posterior: elipse en (x, y) cortada por arriba; con el atlas, la que llega a sus vértebras
  vec4 k = uAbdominalAtlasEnabled != 0 ? HW[6] : HW[3];
  vec2 q = m.xy - k.xy;
  float ell = sdEllipsoidLocal(vec3(q, 0.0), vec3(k.zw, 1e3));
  float column = max(ell, m.z - HW[5].x);
  float med = smoothMin(fat, column, HW[2].y);
  bool sac = epi < p;
  bd = sac ? min(epiC, -dDome) : med < 0.0 ? min(-med, min(epiC, -dDome)) : min(med, -dDome);
  if (sac) ifd = epiC;
  // la normal: en el saco, la del epicardio (donde apoya en la cúpula, la de ella, la que trae n); en el pulmón que se
  // alcanza desde el mediastino (su frontera, más cerca que la cúpula), la de esa frontera, la del saco o la de la columna
  // (su tapa, +z), para el espejo de la pasada A: con la de la cúpula el camino reflejado se perdía (una zona negra)
  bool mirror = !sac && med >= 0.0 && med < -dDome;
  if (mirror && fat >= column) n = m.z - HW[5].x > ell ? vec3(0.0, 0.0, 1.0) : normalize(vec3(q / (k.zw * k.zw), 0.0));
  else if (sac ? epi > hF + p : mirror) n = epiNormal(m, sac ? e : f, sac ? epi : fe);
  return sac || med < 0.0 ? T_MEDIASTINUM : T_LUNG;
}
`;
