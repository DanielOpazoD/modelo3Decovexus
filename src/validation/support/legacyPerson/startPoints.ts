import type { PersonIdentity } from '../../../anatomy/personAssets';
import { S0028_POINTS, type StartPoint } from '../../../app/startPoints';

/** Ventanas de la escena procedural, el apoyo de las pruebas (decisión 567). */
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
    // Decisión 545: subcostal, bajo el xifoides y casi tendida, con el marcador a la derecha del paciente, como en el resto del abdomen: la
    // imagen es la del ecocardiograma, que invierte a la vez el marcador y la pantalla. Buscada en s0028.
    id: 'heart4c',
    label: 'Subcostal · corazón',
    color: '#ff7ad1',
    phi: 1.57,
    z: -35,
    yaw: -1.291,
    rock: -0.1453,
    tilt: 0.9356,
    hint: 'Las cuatro cámaras, vistas a través del hígado: sonda bajo el xifoides, casi tendida y apuntando a la cabeza. Solo 2D.',
  },
];

/** Las ventanas de la escena que usa la prueba. */
export function startPointsFor(identity: Pick<PersonIdentity, 'person'>): readonly StartPoint[] {
  return identity.person === 's0028' ? S0028_POINTS : START_POINTS;
}
