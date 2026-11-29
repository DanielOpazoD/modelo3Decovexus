import type { Vec3 } from '../../../core/vec3';
import type { VesselId } from '../../../physiology/vessels';
import { S0028_RENAL_NETWORK } from '../../s0028RenalNetworkData';
import type { VesselDef } from '../../vesselTree';

// Trayectos del seno hacia la corteza, en una columna del riñón izquierdo (decisión 486).
// Los centros son materiales y el TAC fija el compartimento; el trayecto de los vasos es estimado.
const LEFT_INTERLOBAR = [
  [
    'interlobarArteryLeft',
    'renalArteryLeft',
    'interlobarArtery1',
    false,
    [
      [71.02, -27.92, -109.11, 1.2],
      [79.12, -25.15, -106.32, 1.1],
      [86.6, -22.53, -104.0, 0.75],
      [87.56, -22.11, -103.96, 0.5],
    ],
  ],
  [
    'interlobarVeinLeft',
    'renalVeinLeft',
    'interlobarVein1',
    true,
    [
      [71.61, -26.87, -111.74, 1.6],
      [79.67, -24.18, -108.78, 1.45],
      [87.0, -21.8, -105.82, 0.85],
      [87.84, -21.61, -105.23, 0.5],
    ],
  ],
] as const;

/**
 * Red interlobar del riñón derecho de s0028 (decisión 402). Cada arteria va junto a su vena, como en un riñón real, y la puerta PW
 * sobre una recoge las dos; los pares salen del seno por las columnas de corteza de su TAC, alrededor de todo el seno, y se doblan
 * en arcuata: el riñón enseña vasos también al abanicar o deslizar la sonda fuera del plano de la ventana. Las madres conservan
 * su vena original (la de la puerta del alumno) y su `refRadius`; las ramas comparten su id y su velocidad (`flowFactor` 1) y no
 * definen área. [EXTRAPOLACIÓN PROPIA: la disposición; el TAC sin contraste no muestra los vasos intrarrenales.]
 */
export function placeS0028RenalNetwork(vessels: VesselDef[]): VesselDef[] {
  const branches: VesselDef[] = [];
  for (const [k, mother, artery, vein] of S0028_RENAL_NETWORK)
    for (const [kind, nodes] of [
      ['Artery', artery],
      ['Vein', vein],
    ] as const) {
      const id = `interlobar${kind}${k}` as VesselId;
      const parent = vessels.find((v) => v.id === id && v.flowFactor === undefined);
      if (!parent) throw new Error('Interlobar madre ausente: ' + id);
      const tube = { ...parent.tube, nodes: nodes.map(([x, y, z, r]) => ({ p: [x, y, z] as Vec3, r })) };
      if (mother) parent.tube = tube;
      else branches.push({ ...parent, tube, flowFactor: 1 });
    }
  for (const [id, main, template, venous, data] of LEFT_INTERLOBAR) {
    const root = vessels.find((v) => v.id === main);
    const model = vessels.find((v) => v.id === template);
    if (!root || !model) throw new Error('Falta la raíz o el calibre de referencia de ' + id);
    const nodes = data.map(([x, y, z, r]) => ({ p: [x, y, z] as Vec3, r }));
    const origin = venous ? root.tube.nodes[0] : root.tube.nodes.at(-1)!;
    nodes.unshift({ p: origin.p, r: nodes[0].r });
    if (venous) nodes.reverse();
    // Las madres izquierdas preceden a los alias derechos en el canal de vasos del corte.
    branches.unshift({ ...model, id, tube: { ...model.tube, nodes } });
  }
  return branches;
}
