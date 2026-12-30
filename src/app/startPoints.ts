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
 * Las trece ventanas de s0028, halladas sobre su anatomía (`tools/anatomy/find-s0028-poses.ts`, decisión 346): apuntan a la cava, las
 * suprahepáticas, la porta y los riñones de su TAC.
 */
export const S0028_POINTS: readonly StartPoint[] = [
  {
    id: 'subxiphoid',
    label: 'Subcostal · VCI longitudinal',
    color: '#7ce8a0',
    // Decisión 548: la cava por su centro hasta la aurícula derecha (391), con la suprahepática izquierda desembocando justo antes, que es la
    // referencia para medirla. La pose de la 471 cortaba la cava por su centro, pero de la vena solo dejaba un punto.
    phi: 1.6117,
    z: -60.5624,
    yaw: 0.0093,
    rock: 0.3913,
    tilt: -0.0668,
    hint: 'VCI subcostal en eje largo hasta la aurícula derecha. Marcador craneal; bascula hacia la cabeza y afina hacia la derecha.',
  },
  {
    id: 'epigastric',
    label: 'Epigástrico',
    color: '#ff9470',
    phi: 1.54968,
    z: -37.1716,
    yaw: -1.54573,
    rock: -0.07517,
    tilt: 0.06332,
    hint: 'VCI subcostal en eje corto, con aorta y vértebra como referencias. Marcador hacia la derecha del paciente; abanica hacia la cabeza para las suprahepáticas.',
  },
  {
    id: 'intercostal',
    label: 'Intercostal dcho',
    color: '#ffc857',
    // Decisión 383 (valoración del responsable): el plano contiene el tramo final de la suprahepática derecha y su unión con la
    // cava; antes solo el 38 % de ese tramo quedaba en el plano y una sombra ocupaba un tercio del sector. Decisión 388: la huella
    // gira hacia el espacio intercostal y la costilla central deja de caer sobre la vena (del 20 % de su luz en sombra a 0).
    // Decisión 470. El plano se centra en el tramo terminal de la vena durante la inspiración tranquila. Decisión 530: con la vena
    // tendida en su ventana, el tronco se ve entero hasta la cava en eje largo; la costilla solo tapa su punta.
    phi: 3.47509,
    z: -55.8642,
    yaw: 0.02767,
    rock: -0.09365,
    tilt: 0.06186,
    hint: 'Intercostal derecha, coronal con el marcador craneal. Afina entre costillas hasta la unión de la suprahepática derecha con la cava.',
  },
  {
    id: 'subcostal',
    label: 'Subcostal · VSH',
    color: '#b4e36a',
    // Decisión 547: sagital bajo el xifoides, con la VSH izquierda casi a lo largo del haz hasta la cava. El hígado baja dentro del plano y la
    // vena no se pierde al respirar; la oblicua de la 469 cortaba la media y la perdía en seis de cada diez fases.
    phi: 1.629,
    z: -69.4447,
    yaw: 0.0336,
    rock: 0.3435,
    tilt: -0.0597,
    hint: 'Sagital bajo el xifoides, con el marcador craneal. La suprahepática izquierda baja a la cava junto a la aurícula: coloca la puerta 1–2 cm antes de la cava.',
  },
  {
    id: 'flank',
    label: 'Flanco · VCI',
    color: '#5cc8ff',
    phi: 3.10064,
    z: -73.1148,
    yaw: 0.14194,
    rock: 0.41677,
    tilt: 0.04343,
    hint: 'VCI coronal desde el flanco; abanica hacia atrás por el hígado.',
  },
  {
    id: 'portal',
    label: 'Porta · intrahepática',
    color: '#c08cff',
    // Decisión 385 (valoración del responsable): el plano sigue la porta derecha hasta su rama anterior (luz continua de 54 a 81 mm)
    // y sale de la grasa junto a la vesícula que dibujaba una concavidad en el borde del hígado.
    // Decisión 542: entre dos costillas, la rama derecha y el tronco van a lo largo del haz (118 mm de luz negra, y al inspirar no se
    // pierden; la pose de la 529 bajaba de 77 a 15 mm). La puerta queda a 14° del vaso; antes, a 46°.
    phi: 3.16735,
    z: -64.2629,
    yaw: -0.165,
    rock: 0.0482,
    tilt: 0.26739,
    hint: 'Intercostal derecha, marcador craneal. La porta sube hacia la sonda: PW en la rama derecha o, más hondo, en el tronco principal.',
  },
  {
    id: 'portalTrunk',
    label: 'Porta · tronco PW',
    color: '#b49ad9',
    // El protocolo adquiere el tronco en su tramo largo con señal incluso si el flujo se enlentece (decisiones 294 y 489).
    phi: 3.23889,
    z: -79.8315,
    yaw: 0.08775,
    rock: 0.08815,
    tilt: 0.25638,
    hint: 'Tronco portal desde lateral. Afina el hilio y sitúa la puerta en el tronco.',
  },
  {
    id: 'renal',
    label: 'Renal',
    color: '#f28cb1',
    // Decisiones 395 y 516: eje largo para las interlobares. El apoyo y el balanceo esquivan el borde de la 11.ª costilla.
    phi: 3.23173,
    z: -129.9244,
    // Orientación fina para incluir la arteria vecina sin perder el eje de la vena (611).
    yaw: -0.36332,
    rock: 0.24286,
    tilt: -0.13878,
    hint: 'Riñón derecho en eje largo, coronal desde la línea axilar media. Sigue el par en Color y centra la puerta PW entre arteria y vena.',
  },
  {
    id: 'hepatorenal',
    label: 'Hepatorrenal',
    color: '#e8bf79',
    // Decisión 466: desde más posterior, la sombra del colon queda en el borde caudal y se ven los dos polos en ambas apneas.
    phi: 3.31368,
    z: -107.547,
    yaw: -0.48515,
    rock: -0.31897,
    tilt: -0.16215,
    hint: 'Hígado y riñón derecho en eje largo. Compara corteza y parénquima hepático a igual profundidad, evitando vasos, pirámides y seno.',
  },
  {
    id: 'portalSubcostal',
    label: 'Porta · subcostal',
    color: '#b49ad9',
    // Decisión 386 (valoración del responsable: «con dudas», 3 de 5): oblicua subcostal clásica, con la porta principal y su rama
    // derecha en eje largo sobre la cava y la aorta. Sustituye a la de la decisión 381, que solo enseñaba el codo de la bifurcación.
    // Decisión 412: el colédoco y la hepática propia corren paralelos sobre la porta en este plano.
    phi: 1.60843,
    z: -98.4429,
    yaw: -1.1975,
    rock: 0.10139,
    tilt: 0.1257,
    hint: 'Oblicua subcostal: porta principal y rama derecha en eje largo sobre la cava. PW en el tronco, lejos de la bifurcación.',
  },
  {
    id: 'splenorenal',
    label: 'Esplenorrenal',
    color: '#d99ac0',
    // Decisiones 408 y 542: coronal por la línea axilar posterior izquierda, entre costillas; bazo craneal y riñón izquierdo debajo, entero.
    // El apoyo baja 43 mm y la costilla sale del centro del sector.
    phi: -0.00498,
    z: -124.6066,
    yaw: 0.30087,
    rock: 0.23333,
    tilt: 0.07731,
    hint: 'Bazo y riñón izquierdo en coronal desde la línea axilar posterior izquierda, entre costillas. Compara el bazo con la corteza renal y busca la interfase esplenorrenal. La inspiración baja el riñón.',
  },
  {
    id: 'aortaSagittal',
    label: 'Aorta',
    color: '#e0786a',
    // Decisión 411: sagital paramediano izquierdo, por debajo de la subxifoidea; aorta en eje largo con el origen del tronco celíaco y la
    // mesentérica superior en el plano, y la renal izquierda entre las dos (a ≤ 3 mm del plano); búsqueda con su hito en s0028Windows.
    phi: 1.69357,
    z: -123.1817,
    yaw: -0.01684,
    rock: 0.11072,
    tilt: 0.08861,
    hint: 'Aorta abdominal en eje largo sobre las vértebras. Busca el tronco celíaco y, debajo, la mesentérica superior, paralela por delante, con la vena renal izquierda entre ambas.',
  },
  {
    id: 'heart4c',
    label: 'Subcostal · corazón',
    color: '#ff7ad1',
    // Decisión 545: subcostal, bajo el xifoides y casi tendida, con el marcador a la derecha del paciente, como en el resto del abdomen: la
    // imagen es la del ecocardiograma, que invierte a la vez el marcador y la pantalla.
    phi: 1.57,
    z: -35,
    yaw: -1.291,
    rock: -0.1453,
    tilt: 0.9356,
    hint: 'Las cuatro cámaras, vistas a través del hígado: sonda bajo el xifoides, casi tendida y apuntando a la cabeza. Solo 2D.',
  },
];
