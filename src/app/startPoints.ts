import type { AnatomyIdentity } from '../anatomy/anatomyBundle';
import type { Torso } from '../anatomy/primitives';
/**
 * «Puntos de partida» (decisión 17): posiciones cutáneas con los ángulos de partida de cada
 * ventana, hacia las que la sonda se DESLIZA; la ventana diagnóstica hay que afinarla (en la
 * subcostal de la decisión 83 el margen es estrecho: moverla 1 cm, o girarla o abanicarla 5°,
 * pierde la VSH media en eje largo). Los consumen el carril (tarjetas, decisión 75) y el
 * navegador 3D (anillos sobre la piel). φ en el marco anatómico (0 = izquierda del paciente,
 * π/2 = anterior), z en mm.
 */
export interface StartPoint {
  id:
    | 'subxiphoid'
    | 'epigastric'
    | 'intercostal'
    | 'subcostal'
    | 'flank'
    | 'portal'
    | 'portalTrunk'
    | 'renal'
    | 'hepatorenal'
    | 'portalSubcostal'
    | 'splenorenal'
    | 'aortaSagittal'
    | 'heart4c';
  label: string;
  phi: number;
  z: number;
  yaw: number;
  /** Basculación dentro del plano (talón-punta), + = haz hacia la cabeza. */
  rock?: number;
  /** Inclinación fuera del plano (abanicar). */
  tilt?: number;
  /** Color del anillo en el navegador 3D. */
  color: string;
  hint: string;
}

/**
 * Decisión 545: cuatro cámaras subcostal, bajo el xifoides y casi tendida, con el marcador a la derecha del paciente, como en el resto
 * del abdomen: la imagen es la del ecocardiograma, que invierte a la vez el marcador y la pantalla. Buscada en s0028.
 */
const HEART_POSE = { phi: 1.57, z: -35, yaw: -1.291, rock: -0.1453, tilt: 0.9356 };

export const START_POINTS: readonly StartPoint[] = [
  {
    id: 'subxiphoid',
    color: '#7ce8a0',
    label: 'Subcostal · VCI longitudinal',
    // Paramediana derecha (x ≈ −32 mm en la piel): la normal cutánea de la elipse
    // converge hacia la línea media, así el plano sagital cruza la VCI (x −22) en
    // profundidad. El haz se bascula hacia la cabeza (rock), no se abanica.
    phi: Math.PI / 2 + 0.2,
    z: -20,
    yaw: 0,
    rock: 0.45,
    hint: 'VCI subcostal en eje largo hasta la aurícula derecha. Marcador craneal; bascula hacia la cabeza y afina hacia la derecha.',
  },
  {
    id: 'epigastric',
    color: '#ff9470',
    label: 'Epigástrico',
    // Transversa epigástrica (decisión 83): línea media 2 cm bajo la punta del xifoides, marcador a la derecha del
    // paciente (a la izquierda de la pantalla) y haz perpendicular. La VCI retrohepática oval a la izquierda con el
    // hígado (caudado y ligamento venoso) delante, la aorta redonda a la derecha del centro apoyada en la vértebra y el
    // cuerpo vertebral centrado en la base con su sombra; el cartílago del reborde costal derecho asoma en la esquina
    // del campo cercano. Deslizando hacia los pies salen de la cara anterior de la aorta el celíaco (1 cm) y la AMS
    // (2,4 cm); abanicando el haz 26° hacia la cabeza la derecha y la media llegan a la VCI y la izquierda se acerca,
    // cortadas de través (observación de la decisión 83 con el antiguo límite de 40°, retirado en la 205).
    phi: Math.PI / 2,
    z: -20,
    yaw: -Math.PI / 2,
    hint: 'VCI subcostal en eje corto, con aorta y vértebra como referencias. Marcador hacia la derecha del paciente; abanica hacia la cabeza para las suprahepáticas.',
  },
  {
    id: 'intercostal',
    color: '#ffc857',
    label: 'Intercostal dcho',
    // 8.º espacio intercostal (entre la 8.ª y la 9.ª costillas) en la línea axilar media, con la sonda a lo largo
    // del espacio (las costillas suben hacia atrás), el marcador hacia la axila y sin basculación: ninguna
    // costilla entra en el sector en toda su profundidad (quedan a ~14 mm a cada lado del plano; girar la sonda
    // 2° mete la 9.ª en un borde) y la vértebra asoma al fondo. Las suprahepáticas derecha y media y la VCI se ven
    // por el hígado; la cortina pulmonar entra por el lado craneal (4 de 61 líneas en espiración, 13 en el máximo
    // de la respiración tranquila y 39 en inspiración profunda). Con la sonda que solo empuja (decisión 63) apoyan
    // las líneas de ±21° (122 de 192, con la presión máxima sobre costillas, 16 mm): en la sección la pared
    // lateral del tórax tiene 69 mm de radio y la pared de los bordes no queda paralela a la cara ni hundiendo la
    // sonda 50 mm. La alternativa coronal (marcador craneal) entre dos costillas en la axilar media apoya entera
    // pero cruza 3–5 costillas (a 17–22 mm en z, el sector abarca ±47 mm a su profundidad; una casi en el centro),
    // deja 44–59 líneas de hígado frente a 122 y solo abanicada hacia atrás (la del flanco, algo más alta) da un
    // ángulo Doppler ≤ 50° (decisión 63). Con las costillas óseas (decisión 62) la pose de antes (φ 0,88π, z 8,
    // yaw 0,35, casi craneocaudal) cruzaba seis costillas y dejaba seis sombras; a lo largo del 7.º espacio
    // (φ 0,94π, z 19) la cortina tapaba en espiración medio sector, las suprahepáticas incluidas (decisión 61).
    phi: Math.PI,
    z: 0,
    yaw: -1.15,
    hint: 'Acceso lateral intercostal derecho. Alinea la huella con el espacio y el marcador hacia la axila; afina para despejar costillas y pulmón.',
  },
  {
    id: 'subcostal',
    color: '#b4e36a',
    label: 'Subcostal · VSH',
    // Suprahepática subxifoidea en su variante sagital (la VCI con la VSH media), desde debajo del reborde costal derecho
    // (decisión 83): 5,5 cm bajo el xifoides y 1,7 cm a la derecha de la línea media; marcador craneal girado 23° hacia
    // la izquierda del paciente, basculado 14° y abanicado 23° hacia la derecha: el haz va 21° hacia la cabeza y 13°
    // hacia la derecha. La VSH media recorre el plano ~5 cm hasta el tronco común y la VCI; la derecha desemboca a su lado
    // en un tramo corto; más allá, la VCI entera y la aurícula derecha, que apoya en la cúpula (decisión 85: antes quedaban
    // tras el pulmón que había sobre ella). A 1–2 cm de la VCI la VSH media queda a 32° del haz en espiración (47° en la
    // inspiración tranquila; 40° y 47° antes de que se curvara en este plano, decisión 90): la puerta PW del protocolo, que la
    // cadena del alumno mide en examChain.test.ts. Desde la punta del xifoides el haz no llega a la dirección de la VSH media
    // con la basculación máxima (40°): la corta de través, con las suprahepáticas junto a la VCI (el «conejo»
    // incompleto que se ve abanicando la epigástrica hacia la cabeza).
    phi: 1.68,
    z: -55,
    yaw: 0.4,
    rock: 0.25,
    tilt: -0.398,
    hint: 'Suprahepática media bajo el reborde costal derecho. Marcador craneal; abanica hacia la VCI y coloca la puerta a 1–2 cm de su unión.',
  },
  {
    id: 'flank',
    color: '#5cc8ff',
    label: 'Flanco · VCI',
    // Línea axilar media; el haz se abanica un poco hacia atrás (tilt −0,2) para
    // que el plano coronal pase por la VCI (y −16) y no delante de ella.
    phi: Math.PI * 1.04,
    z: -20,
    yaw: 0,
    tilt: -0.2,
    hint: 'VCI coronal desde el flanco; abanica hacia atrás por el hígado.',
  },
  {
    id: 'portal',
    color: '#c08cff',
    label: 'Porta · intrahepática',
    // Decisión 168: rama derecha e hilio rodeados de hígado. No prolongar el tronco extrahepático
    // en esta adquisición ni confundir la rama con el sitio de medición VExUS. Poses estimadas por rayos.
    phi: 3.5,
    z: -90,
    yaw: 0.7,
    rock: 0.2,
    tilt: -0.4,
    hint: 'Porta intrahepática desde lateral: ajusta caja, escala y foco. Esta rama no sustituye el tronco principal para medir VExUS.',
  },
  {
    id: 'portalTrunk',
    color: '#b49ad9',
    label: 'Porta · tronco PW',
    // Tronco principal para la puerta del protocolo, lejos de la bifurcación; geometría conservada.
    phi: 3.466,
    z: -66,
    yaw: 0.08,
    rock: -0.3,
    tilt: -0.2,
    hint: 'Tronco principal para VExUS. Ajusta ángulo y escala; puerta PW lejos de la bifurcación y la arteria.',
  },
  {
    id: 'renal',
    color: '#f28cb1',
    label: 'Renal',
    // Línea axilar posterior, plano coronal-oblicuo que contiene el eje largo del riñón
    // (barrido de poses: ≈ 10 cm de riñón en el plano con seno y pirámides).
    // Decisión 166: 5 mm caudal al punto previo, que ahora queda bajo la 11.ª costilla.
    // Se ajusta la adquisición; el riñón, los vasos y el esqueleto conservan su posición.
    phi: Math.PI * 1.18,
    z: -90,
    yaw: -0.3,
    tilt: -0.4,
    hint: 'Riñón derecho en eje largo desde el flanco posterior. Afina cápsula, corteza y seno; para PW, busca una vena interlobar.',
  },
  {
    id: 'hepatorenal',
    label: 'Hepatorrenal',
    color: '#e8bf79',
    phi: 3.2,
    z: -80,
    yaw: -0.1,
    tilt: -0.4,
    rock: 0.1,
    hint: 'Hígado y riñón derecho en eje largo. Compara corteza y parénquima hepático a igual profundidad, evitando vasos, pirámides y seno.',
  },
  {
    id: 'portalSubcostal',
    label: 'Porta · subcostal',
    color: '#b49ad9',
    // [EXTRAPOLACIÓN PROPIA] Búsqueda subcostal sobre anatomía fija (212), no calibración humana.
    phi: 1.55,
    z: -100,
    yaw: -0.494953,
    rock: 0.465943,
    tilt: -0.031699,
    hint: 'Porta subcostal: PW en el tronco, lejos de la bifurcación. 15 cm; foco 10 cm.',
  },
  {
    // Decisión 408: coronal por la línea axilar posterior izquierda, entre costillas; búsqueda sobre la anatomía fija de s0028.
    id: 'splenorenal',
    label: 'Esplenorrenal',
    color: '#d99ac0',
    phi: -0.2,
    z: -70,
    yaw: 0.123,
    rock: -0.219,
    tilt: 0.275,
    hint: 'Bazo y riñón izquierdo en coronal desde la línea axilar posterior izquierda, entre costillas. Compara el bazo con la corteza renal y busca la interfase esplenorrenal. La inspiración baja el riñón.',
  },
  {
    // Decisión 411: sagital paramediano izquierdo en el epigastrio, por debajo de la subxifoidea; búsqueda sobre la anatomía fija de s0028.
    id: 'aortaSagittal',
    label: 'Aorta',
    color: '#e0786a',
    phi: 1.7,
    z: -125,
    yaw: -0.016,
    rock: 0.098,
    tilt: 0.084,
    hint: 'Aorta abdominal en eje largo sobre las vértebras. Busca el tronco celíaco y, debajo, la mesentérica superior, paralela por delante, con la vena renal izquierda entre ambas.',
  },
  {
    id: 'heart4c',
    label: 'Subcostal · corazón',
    color: '#f0806e',
    ...HEART_POSE,
    hint: 'Cuatro cámaras bajo el xifoides, con la sonda casi tendida hacia la cabeza.',
  },
];

type PoseFields = Pick<StartPoint, 'phi' | 'z' | 'yaw' | 'rock' | 'tilt'>;
/** Offline landmark/ray calibration of the shared BodyParts3D-derived torso; see REFERENCE_TORSO.md. */
const REFERENCE_POSES = {
  hepatorenal: { phi: 3.2, z: -80, yaw: 0, tilt: -0.4, rock: -0.2 },
  subxiphoid: {
    phi: 1.65,
    z: -15,
    yaw: 0.02476,
    rock: 0.591491,
    tilt: -0.055956,
  },
  epigastric: {
    phi: 1.55,
    z: -35,
    yaw: -1.606158,
    rock: 0.198376,
    tilt: 0.266738,
  },
  intercostal: {
    phi: 3.0,
    z: -50,
    yaw: 0.991606 - Math.PI,
    rock: -0.326097,
    tilt: 0.445188,
  },
  subcostal: {
    phi: 1.65,
    z: -60,
    yaw: 0.697698,
    rock: 0.323154,
    tilt: -0.502037,
  },
  flank: {
    phi: 3.0,
    z: -20,
    yaw: -0.041424,
    rock: 0.142559,
    tilt: 0.166586,
  },
  portal: {
    phi: 3.5,
    z: -60,
    yaw: 1.1,
    rock: -0.2,
    tilt: 0.2,
  },
  portalTrunk: {
    phi: 3.3,
    z: -55,
    yaw: 0.107927,
    rock: -0.309003,
    tilt: 0.133669,
  },
  renal: {
    // Registered renal axis (176): aim through the real flank, not the former anterior kidney.
    phi: 3.35,
    z: -75,
    yaw: -0.175994,
    rock: -0.218131,
    tilt: -0.41084,
  },
  portalSubcostal: { phi: 1.6, z: -95, yaw: -0.509852, rock: 0.39367, tilt: -0.007846 },
  // [EXTRAPOLACIÓN PROPIA] la de s0028 (decisión 408): sin búsqueda en este torso
  splenorenal: { phi: -0.2, z: -70, yaw: 0.123, rock: -0.219, tilt: 0.275 },
  // [EXTRAPOLACIÓN PROPIA] la de s0028 (decisión 411): sin búsqueda en este torso
  aortaSagittal: { phi: 1.7, z: -125, yaw: -0.016, rock: 0.098, tilt: 0.084 },
  // [EXTRAPOLACIÓN PROPIA] la de s0028 (decisión 545): sin búsqueda en este torso
  heart4c: HEART_POSE,
} satisfies Record<StartPoint['id'], PoseFields>;
const REFERENCE_POINTS: readonly StartPoint[] = START_POINTS.map((sp) => ({
  ...sp,
  ...REFERENCE_POSES[sp.id],
  hint:
    sp.id === 'portalSubcostal'
      ? 'Rama portal derecha desde subcostal derecho. PW en la luz, lejos de bifurcaciones. 15 cm; foco 10 cm.'
      : sp.id === 'intercostal'
        ? 'Intercostal derecha: marcador hacia la axila posterior. Afina entre costillas hasta la suprahepática derecha.'
        : sp.id === 'renal'
          ? 'Desde el flanco derecho, afina el eje largo renal y una vena interlobar para PW.'
          : sp.hint,
}));
/** Poses del abdomen registrado. s0028 las heredó hasta la decisión 346: siguen siendo los planos de referencia de sus pruebas de contacto. */
export const ABDOMINAL_POSES = {
  // 315: encuadre tras reconciliar cava y bloque cardíaco; cara caudal para
  // alcanzar AD por el hígado, con margen angular en poses vecinas.
  subxiphoid: { phi: 1.6, z: -60, yaw: -0.02516291680704072, rock: 0.3, tilt: -0.1 },
  // Transverse hepatic window above the bowel-gas barrier, without relocating any organ.
  // The previous caudal plane hid both posterior vessels; contract and native trials precede this adjustment.
  epigastric: { phi: 1.55, z: -35, yaw: -Math.PI / 2, rock: 0, tilt: 0.15 },
  intercostal: { phi: 2.5, z: -35, yaw: -1.2, rock: 0.08958884100807597, tilt: 0.15439831127567974 },
  subcostal: { phi: 2, z: -80, yaw: 0.6280025227578521, rock: 0.3259201915316282, tilt: -0.03886141881794285 },
  flank: { phi: 3.1, z: -75, yaw: 0.1767952406260464, rock: 0.4707775613505776, tilt: -0.04687503959831865 },
  // Pose de rótulos redondeados elegida por Daniel en esta misma versión.
  portal: { phi: (173 * Math.PI) / 180, z: -40, yaw: (-72 * Math.PI) / 180, rock: (-6 * Math.PI) / 180, tilt: (-2 * Math.PI) / 180 },
  // [EXTRAPOLACIÓN PROPIA] Línea axilar anterior: el riñón entero, con su eje largo en el plano y el hígado arriba a la izquierda, sin costilla delante ni
  // pérdida de contacto. Verificado por la captura completa de la vena interlobar (309).
  renal: { phi: 2.627, z: -142.6, yaw: -0.006, rock: 0.089, tilt: -0.363 },
  portalTrunk: { phi: 3.05, z: -80, yaw: 0.22135021897142884, rock: -0.13225461110004316, tilt: 0.11100678455374574 },
  // Riñón en eje largo con el hígado delante y todo el sector en contacto; la sombra costal cae sobre el hígado (300).
  hepatorenal: { phi: 2.96, z: -115.333, yaw: -0.008, rock: -0.114, tilt: -0.253 },
  // [EXTRAPOLACIÓN PROPIA] Reborde derecho registrado; rama portal derecha, no tronco (213).
  portalSubcostal: { phi: 2.85, z: -95, yaw: -0.622104, rock: 0.080718, tilt: 0.136272 },
  // [EXTRAPOLACIÓN PROPIA] la de s0028 (decisión 408): sin búsqueda en el abdomen registrado
  splenorenal: { phi: -0.2, z: -70, yaw: 0.123, rock: -0.219, tilt: 0.275 },
  // [EXTRAPOLACIÓN PROPIA] la de s0028 (decisión 411): sin búsqueda en el abdomen registrado
  aortaSagittal: { phi: 1.7, z: -125, yaw: -0.016, rock: 0.098, tilt: 0.084 },
  // [EXTRAPOLACIÓN PROPIA] la de s0028 (decisión 545): sin búsqueda en el abdomen registrado
  heart4c: HEART_POSE,
} as const;
const ABDOMINAL_POINTS: readonly StartPoint[] = START_POINTS.map((sp) => ({
  ...sp,
  ...ABDOMINAL_POSES[sp.id],
  hint:
    sp.id === 'portalSubcostal'
      ? 'Rama portal derecha desde subcostal derecho. PW en la luz, lejos de bifurcaciones. 15 cm; foco 10 cm.'
      : sp.id === 'intercostal'
        ? 'Intercostal derecha, marcador hacia la axila posterior. Rota o abanica para adquirir la suprahepática entre costillas.'
        : sp.id === 'portal'
          ? 'Rama portal intrahepática desde lateral. Para medir VExUS, usa el tronco principal.'
          : sp.id === 'portalTrunk'
            ? 'Tronco portal desde lateral. Afina el hilio y sitúa la puerta en el tronco.'
            : sp.id === 'renal'
              ? 'Riñón derecho entero: eje largo axilar anterior. Distingue vena y arteria interlobares.'
              : sp.hint,
}));
// Decisiones 329 y 330: con el riñón derecho por defecto inclinado y subido bajo el hígado, su eje largo desde la axilar
// anterior (renal, con puertas PW en vena y arteria interlobares) y desde la media, con el hígado delante (hepatorrenal), por
// búsqueda de pose sobre la anatomía fija. s0028 conserva las suyas.
// Decisión 331: la subxifoidea se desliza 15 mm hacia la cabeza y se abanica 1,7° más a la derecha, como haría un
// ecografista: la unión cavoauricular queda en el sector con la suprahepática que desemboca junto a ella, y la columna sale
// del plano (antes, la AD en el borde y una VCI recta de borde a borde sobre la sombra vertebral).
// La ventana hepatorrenal entra entre costillas: conserva el eje largo y el seno renal,
// y deja visible el parénquima hepático que antes quedaba detrás de la sombra costal.
// Decisión 336: encuadres de VCI transversal y suprahepáticas revisados sobre la misma anatomía.
const DEFAULT_POSES: Partial<Record<StartPoint['id'], PoseFields>> = {
  renal: { phi: 2.804, z: -120.3, yaw: 0.113, rock: -0.154, tilt: -0.368 },
  hepatorenal: { phi: 2.8, z: -115, yaw: -0.12, rock: -0.163, tilt: -0.431 },
  subxiphoid: { ...ABDOMINAL_POSES.subxiphoid, z: -45, tilt: -0.13 },
  epigastric: { phi: 1.5, z: -20, yaw: -1.750796, rock: 0, tilt: 0.1 },
  intercostal: { phi: 2.25, z: -60, yaw: -1.6, rock: 0.089589, tilt: 0.354398 },
  subcostal: { phi: 1.95, z: -100, yaw: 0.688003, rock: 0.07592, tilt: -0.188861 },
};
const DEFAULT_POINTS: readonly StartPoint[] = ABDOMINAL_POINTS.map((sp) => ({ ...sp, ...DEFAULT_POSES[sp.id] }));
// Decisión 346: s0028 tiene sus propias poses, halladas sobre su anatomía (`tools/anatomy/find-s0028-poses.ts`): con las de la otra
// persona, «portal» e «intercostal» caían sobre el pulmón y la hepatorrenal perdía contacto. Apuntan a la porta de sus máscaras y a
// su riñón. Decisión 349: con la cava y las suprahepáticas de su TAC, la intercostal sigue la derecha en eje largo, la subcostal
// muestra la confluencia de la derecha y la media, y la subxifoidea vuelve al eje de la cava. La epigástrica ya mostraba su hito.
const S0028_POSES: typeof DEFAULT_POSES = {
  flank: { phi: 3.10064, z: -73.1148, yaw: 0.14194, rock: 0.41677, tilt: 0.04343 },
  epigastric: { phi: 1.54968, z: -37.1716, yaw: -1.54573, rock: -0.07517, tilt: 0.06332 },
  // Decisión 385 (valoración del responsable): el plano sigue la porta derecha hasta su rama anterior (luz continua de 54 a 81 mm)
  // y sale de la grasa junto a la vesícula que dibujaba una concavidad en el borde del hígado.
  // Decisión 542: entre dos costillas, la rama derecha y el tronco van a lo largo del haz (118 mm de luz negra, y al inspirar no se
  // pierden; la pose de la 529 bajaba de 77 a 15 mm). La puerta queda a 14° del vaso; antes, a 46°.
  portal: { phi: 3.16735, z: -64.2629, yaw: -0.165, rock: 0.0482, tilt: 0.26739 },
  // El protocolo adquiere el tronco en su tramo largo con señal incluso si el flujo se enlentece (decisiones 294 y 489).
  portalTrunk: { phi: 3.23889, z: -79.8315, yaw: 0.08775, rock: 0.08815, tilt: 0.25638 },
  // Decisión 386 (valoración del responsable: «con dudas», 3 de 5): oblicua subcostal clásica, con la porta principal y su rama
  // derecha en eje largo sobre la cava y la aorta. Sustituye a la de la decisión 381, que solo enseñaba el codo de la bifurcación.
  // Decisión 412: el colédoco y la hepática propia corren paralelos sobre la porta en este plano.
  portalSubcostal: { phi: 1.60843, z: -98.4429, yaw: -1.1975, rock: 0.10139, tilt: 0.1257 },
  // Decisión 383 (valoración del responsable): el plano contiene el tramo final de la suprahepática derecha y su unión con la
  // cava; antes solo el 38 % de ese tramo quedaba en el plano y una sombra ocupaba un tercio del sector. Decisión 388: la huella
  // gira hacia el espacio intercostal y la costilla central deja de caer sobre la vena (del 20 % de su luz en sombra a 0).
  // Decisión 470. El plano se centra en el tramo terminal de la vena durante la inspiración tranquila. Decisión 530: con la vena
  // tendida en su ventana, el tronco se ve entero hasta la cava en eje largo; la costilla solo tapa su punta.
  intercostal: { phi: 3.47509, z: -55.8642, yaw: 0.02767, rock: -0.09365, tilt: 0.06186 },
  // Decisión 469: la oblicua incluye el trayecto de la VSH media hasta la cava al final de la espiración.
  subcostal: { phi: 2.18829, z: -80.6185, yaw: 1.28966, rock: 0.35968, tilt: -0.3463 },
  // Decisión 391: bajo el xifoides y abanicada 23° hacia la cabeza, la cava entra en la aurícula derecha dentro del sector (13
  // rayos claros y 31 mm de aurícula); antes la entrada quedaba en el borde y la aurícula, fuera.
  // Decisión 471. Este giro abre el corte de la aurícula junto a la cava durante la inspiración tranquila.
  subxiphoid: { phi: 1.48239, z: -53.3991, yaw: -0.05599, rock: 0.45221, tilt: -0.16346 },
  // Decisión 466: desde más posterior, la sombra del colon queda en el borde caudal y se ven los dos polos en ambas apneas.
  hepatorenal: { phi: 3.31368, z: -107.547, yaw: -0.48515, rock: -0.31897, tilt: -0.16215 },
  // Decisiones 408 y 542: bazo craneal y riñón izquierdo debajo, entero. El apoyo baja 43 mm y la costilla sale del centro del sector.
  splenorenal: { phi: -0.00498, z: -124.6066, yaw: 0.30087, rock: 0.23333, tilt: 0.07731 },
  // Decisión 411: aorta en eje largo con el origen del tronco celíaco y la mesentérica superior en el plano, y la renal izquierda
  // entre las dos (a ≤ 3 mm del plano); búsqueda con su hito en s0028Windows.
  aortaSagittal: { phi: 1.69357, z: -123.1817, yaw: -0.01684, rock: 0.11072, tilt: 0.08861 },
  // Decisiones 395 y 516: eje largo para las interlobares. El apoyo y el balanceo esquivan el borde de la 11.ª costilla.
  renal: { phi: 3.23173, z: -129.9244, yaw: -0.35732, rock: 0.24186, tilt: -0.14178 },
};
// Indicaciones propias de s0028 donde la heredada describía la pose de la otra persona.
const S0028_HINTS: Partial<Record<StartPoint['id'], string>> = {
  portal:
    'Intercostal derecha, marcador craneal. La porta sube hacia la sonda: PW en la rama derecha o, más hondo, en el tronco principal.',
  portalSubcostal:
    'Oblicua subcostal: porta principal y rama derecha en eje largo sobre la cava. PW en el tronco, lejos de la bifurcación.',
  intercostal:
    'Intercostal derecha, coronal con el marcador craneal. Afina entre costillas hasta la unión de la suprahepática derecha con la cava.',
  subcostal:
    'Oblicua subcostal derecha. Marcador hacia la izquierda del paciente, al xifoides. En espiración, sigue la suprahepática media y coloca la puerta 1–2 cm antes de la cava.',
  renal:
    'Riñón derecho en eje largo, coronal desde la línea axilar media. Sigue el par en Color y centra la puerta PW entre arteria y vena.',
};
const S0028_POINTS: readonly StartPoint[] = ABDOMINAL_POINTS.map((sp) => ({
  ...sp,
  ...S0028_POSES[sp.id],
  hint: S0028_HINTS[sp.id] ?? sp.hint,
}));
/** Scene-specific presets; legacy tests/torso retain their own poses. */
export function startPointsFor(
  torso: Pick<Torso, 'a' | 'b' | 'profile'>,
  identity: Pick<AnatomyIdentity, 'person'>,
): readonly StartPoint[] {
  if (identity.person === 's0028') return S0028_POINTS;
  return torso.profile && torso.profile.length !== 520 ? DEFAULT_POINTS : torso.profile ? REFERENCE_POINTS : START_POINTS;
}
