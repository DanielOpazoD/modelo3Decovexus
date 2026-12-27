import type { MutantManifest } from '../manifest';

/** Vasos y vía biliar de s0028 (decisiones 384, 385 y 389). */
export const s0028Vessels: MutantManifest = {
  module: 'src/anatomy/people/s0028/vessels.ts',
  mutants: [
    {
      name: 'coledoco-dentro-del-duodeno',
      origin: 'decisión 384',
      breaks: 'El colédoco de s0028 vuelve a recorrer la luz del duodeno: un anillo de pared gruesa sin sentido junto al riñón.',
      from: "  if (inside(cbd[0].p, 'digestiveTract'))",
      to: '  if (cbd.length < 0)',
      tests: ['src/validation/s0028Vessels.test.ts'],
    },
    {
      name: 'suprahepatica-izquierda-fuera-de-su-ventana',
      origin: 'decisión 547',
      breaks: 'La suprahepática izquierda llega a la cava en línea recta, sale del plano de la subcostal y su boca se ve estrangulada.',
      from: '  bendBeforeConfluence(vessels);\n  for',
      to: '  for',
      tests: ['src/validation/s0028Windows.test.ts'],
    },
    {
      name: 'triada-con-la-arteria-cruzando',
      origin: 'decisión 412',
      breaks: 'La hepática propia cruza por detrás del colédoco y la subcostal portal pierde el tramo común en eje largo.',
      from: '      [-33.2, 21.1, -70, 2],',
      to: '      [-33, 15.8, -76.3, 2],',
      tests: ['src/validation/s0028Vessels.test.ts'],
    },
    {
      name: 'porta-derecha-con-gancho',
      origin: 'decisión 385',
      breaks: 'La porta derecha vuelve a sobrepasar el origen de su rama anterior: gancho en la ventana intrahepática.',
      from: '  shapePortalTree(vessels);',
      to: '',
      tests: ['src/validation/s0028Vessels.test.ts'],
    },
    {
      name: 'porta-posterior-fuera-del-plano',
      origin: 'decisión 568',
      breaks: 'La rama posterior sale del plano de la epigástrica antes de tiempo: se ve solo su muñón.',
      from: '  posterior.splice(1, 2, bend(posterior[0], add([0, -1, -0.2], out, 1 / Math.hypot(...out)), posterior[3], along(posterior, 4)));',
      to: '',
      tests: ['src/validation/s0028Vessels.test.ts'],
    },
    {
      name: 'suprahepatica-media-sobre-la-cava',
      origin: 'decisión 568',
      breaks: 'La suprahepática media baja con el codo de su TAC y roza la cava en la intercostal portal: un cuerno en su contorno.',
      from: "  trunkOf(vessels, 'hvMiddle')!.tube.nodes.splice(6, 2);",
      to: '',
      tests: ['src/validation/s0028Vessels.test.ts'],
    },
    {
      name: 'vena-renal-en-cuna-dentro-del-seno',
      origin: 'decisión 389',
      breaks: 'La vena renal vuelve a nacer 15 mm dentro del seno, afilada: una cuña negra que se lee como pelvis dilatada.',
      from: '  startRenalVeinsAtHilum(vessels);',
      to: '',
      tests: ['src/validation/s0028Vessels.test.ts'],
    },
    {
      name: 'vci-del-tac-donde-se-mide',
      origin: 'decisiones 396 y 464',
      breaks: 'La VCI de s0028 vuelve al calibre de su TAC donde se mide: el diámetro del caso sano supera 20 mm a 2 cm de la aurícula.',
      from: '  shapeIvcBetweenMeasurementSites(vessels);',
      to: '',
      tests: ['src/validation/s0028IvcSite.test.ts'],
    },
    {
      name: 'pediculo-portal-sin-avance',
      origin: 'decisión 529',
      breaks: 'La cava dilatada de los casos congestivos vuelve a invadir la luz del tronco portal.',
      from: 'const PEDICLE_LIFT: Vec3 = [-0.4, 6.5, -0.9];',
      to: 'const PEDICLE_LIFT: Vec3 = [0, 0, 0];',
      tests: ['src/validation/s0028IvcSite.test.ts'],
    },
    {
      name: 'suprahepatica-posterior-tendida-entera',
      origin: 'decisión 530',
      breaks: 'La rama posterior de la suprahepática derecha atraviesa la rama portal posterior: dos luces separadas fundidas en una.',
      from: "        kept = id === 'hvRightPosterior'",
      to: "        kept = id === ('' as string)",
      tests: ['src/validation/vesselOverlap.test.ts'],
    },
    {
      name: 'pediculo-portal-hasta-la-suprahepatica-izquierda',
      origin: 'decisión 529',
      breaks: 'La rama portal lateral izquierda avanza con el pedículo y toca la suprahepática izquierda.',
      from: '(z > -79 ? 3 : 1)',
      to: '1',
      tests: ['src/validation/vesselOverlap.test.ts'],
    },
    {
      name: 'suprahepaticas-con-area-del-tac',
      origin: 'decisión 392',
      breaks: 'Las suprahepáticas vuelven al área de flujo de su TAC: la VSH va 2,7 veces más rápida y se pliega a la escala de partida.',
      from: '    if (!/^hv|^pvRight$/.test(v.id)) v.refRadius = trunk[0];',
      to: '    if (v.id !== "pvRight") v.refRadius = trunk[0];',
      tests: ['src/validation/s0028ExamChain.test.ts'],
    },
    {
      name: 'porta-derecha-con-area-del-tac',
      origin: 'decisión 551',
      breaks:
        'La porta derecha vuelve al área de su TAC: corre más que el tronco y, con el flujo invertido, no cabe en ninguna escala alcanzable.',
      from: '    if (!/^hv|^pvRight$/.test(v.id)) v.refRadius = trunk[0];',
      to: '    if (!/^hv/.test(v.id)) v.refRadius = trunk[0];',
      tests: ['src/validation/s0028Vessels.test.ts'],
    },
  ],
};

/** Datos de construcción de la persona s0028. */
export const s0028Cpu: MutantManifest = {
  module: 'src/anatomy/people/s0028/cpu.ts',
  mutants: [
    {
      name: 'intestino-delgado-con-liquido',
      origin: 'decisión 384',
      breaks: 'El duodeno y el intestino delgado de s0028 vuelven a dibujarse llenos de líquido anecoico.',
      from: '    smallBowelContents: Tissue.GastricContents,',
      to: '    smallBowelContents: undefined,',
      tests: ['src/validation/s0028SolidsClassify.test.ts'],
    },
    {
      name: 'interlobares-de-delante-atras',
      origin: 'decisión 395',
      breaks:
        'Las interlobares de s0028 vuelven al giro de la otra persona: cruzan el plano renal y la puerta queda a 57° del vaso; desde la decisión 402, la red de datos deja de coincidir con el árbol de la persona.',
      from: 'export const S0028_INTERLOBAR_TURN = 0;',
      to: 'export const S0028_INTERLOBAR_TURN = -0.4 * Math.PI;',
      tests: ['src/validation/s0028Windows.test.ts', 'src/validation/s0028RenalNetwork.test.ts'],
    },
  ],
};

/** Aspecto de las caras de s0028 en la imagen. */
export const s0028Look: MutantManifest = {
  module: 'src/anatomy/people/s0028/gpu.ts',
  mutants: [
    {
      name: 'pericardio-solo-de-frente',
      origin: 'flanco auricular poco visible en subcostal y subxifoidea (decisión 595)',
      breaks: 'Con la pendiente y la ganancia comunes, la reflexión especular a 60° queda por debajo del eco de la sangre.',
      from: '  [Interface.Pericardium]: { slopeRms: 0.7, gain: 0.5 },',
      to: '',
      tests: ['src/validation/s0028TissueLook.test.ts'],
    },
    {
      name: 'espejo-pleural-sin-normalizar',
      origin: 'arco diafragmático saturado tras el hígado (criterio del responsable)',
      breaks: 'La especular y la difusa del diafragma con pulmón detrás ganan 7,5 dB y el arco se recorta en una banda gruesa.',
      from: '  [Interface.Pleura]: { slopeRms: 0.5, gain: 0.42 },',
      to: '  [Interface.Pleura]: { slopeRms: 0.5 },',
      tests: ['src/validation/s0028TissueLook.test.ts'],
    },
    {
      name: 'cortical-sin-normalizar',
      origin: 'saturación de la cortical con el lóbulo de la decisión 368',
      breaks: 'La especular y la difusa ganan 6,9 dB y la cima lumbar se ensancha por recorte de blancos.',
      from: '  [Interface.RibCortex]: { slopeRms: 0.5, gain: 0.45 },',
      to: '  [Interface.RibCortex]: { slopeRms: 0.5 },',
      tests: ['src/validation/s0028TissueLook.test.ts'],
    },
    {
      name: 'scarpa-tan-brillante-como-las-demas',
      origin: 'decisión 390',
      breaks: 'La fascia de Scarpa vuelve a brillar como la fascia profunda: las caras de la pared parecen todas iguales.',
      from: '  [Interface.Scarpa]: { gain: 0.35 },',
      to: '',
      tests: ['src/validation/s0028TissueLook.test.ts'],
    },
    {
      name: 'vesicula-solo-de-frente',
      origin: 'decisión 579',
      breaks: 'La pared de la vesícula vuelve a la pendiente de la tabla: a 35° pierde 29 dB y el anillo queda en dos arcos sueltos.',
      from: '  [Interface.GallbladderLumen]: { slopeRms: 0.3 },',
      to: '',
      tests: ['src/validation/s0028Gallbladder.test.ts'],
    },
  ],
};
