import { smoothstep, type Vec3 } from '../../../core/vec3';
import { RESPIRATORY_DIRECTION as DIR } from '../../respiratoryDirection';

/**
 * Lecho renal derecho de s0028, por fuera de la proyección de sus vértebras. La meseta cubre el arco cortical
 * de ambos polos y del cuerpo que cruza el abanico hepatorrenal. h es transversal al movimiento, s va con él.
 * La salida caudal gradual limita la pendiente del peso. Dentro de la pared, su peso sigue mandando.
 */
export const S0028_RENAL_SUPPORT = {
  lateral: [-92, -80, -16, -13.5],
  transverse: [-65, -61, -19, -11],
  axial: [48, 73, 175, 245],
  follow: 0.8,
} as const;

/** Flanco derecho junto al hígado. La transición sigue el anclaje profundo tras el retiro cutáneo de unos 6 mm. */
export const S0028_FLANK_SUPPORT = {
  lateral: [-98, -87],
  transverse: [-58, -51, -24, -16],
  depth: [34, 86],
} as const;

function slope(lo: number, hi: number, x: number): number {
  const t = (x - lo) / (hi - lo);
  return t > 0 && t < 1 ? (6 * t * (1 - t)) / (hi - lo) : 0;
}

/** Segundo tramo del eje de apoyo lumbar, ajustado al perfil sagital del TAC (mm, LAS).
 * Desde el eje dorsal se adelanta hacia los cuerpos lumbares inferiores. El eje dorsal sigue fijando el arco posterior. */
export const LUMBAR_AXIS = { upperZ: -40, left: 12, anterior: 38, caudal: -148 } as const;

/** Residuo hasta el eje más próximo. En el interior del tramo es perpendicular a su tangente,
 * por lo que también da la dirección del gradiente de distancia. @twin deformacion */
export function lumbarOffset(dx: number, dy: number, z: number): Vec3 {
  const { upperZ, left, anterior, caudal } = LUMBAR_AXIS;
  const dz = z - upperZ;
  const t = Math.max(0, Math.min(1, (dy * anterior + dz * caudal) / (anterior * anterior + caudal * caudal)));
  const y = dy - t * anterior,
    h = dz - t * caudal;
  const x = dx - left;
  return x * x + y * y + h * h < dx * dx + dy * dy ? [x, y, h] : [dx, dy, 0];
}

type Band = readonly [number, number, number, number];

function bandWeight(x: number, [lowerEdge, lowerFlat, upperFlat, upperEdge]: Band): number {
  return smoothstep(lowerEdge, lowerFlat, x) - smoothstep(upperFlat, upperEdge, x);
}

function bandSlope(x: number, [lowerEdge, lowerFlat, upperFlat, upperEdge]: Band): number {
  return slope(lowerEdge, lowerFlat, x) - slope(upperFlat, upperEdge, x);
}

/** Peso del anclaje lateral. Sus límites son ortogonales al desplazamiento respiratorio. @twin deformacion */
export function rightFlankBlend([x, y, z]: Vec3): number {
  const { lateral, transverse } = S0028_FLANK_SUPPORT;
  if (x >= lateral[1]) return 0;
  return (1 - smoothstep(...lateral, x)) * bandWeight(-DIR[2] * y + DIR[1] * z, transverse);
}

/** Derivada del anclaje lateral en coordenadas del cuerpo. @twin deformacion */
export function rightFlankBlendGradient([x, y, z]: Vec3): Vec3 {
  const { lateral, transverse } = S0028_FLANK_SUPPORT;
  const across = -DIR[2] * y + DIR[1] * z;
  const alongAcross = (1 - smoothstep(...lateral, x)) * bandSlope(across, transverse);
  return [-slope(...lateral, x) * bandWeight(across, transverse), -DIR[2] * alongAcross, DIR[1] * alongAcross];
}

export const flankDepthWeight = (depth: number): number => smoothstep(...S0028_FLANK_SUPPORT.depth, depth);
export const flankDepthSlope = (depth: number): number => slope(...S0028_FLANK_SUPPORT.depth, depth);

/** Participación del movimiento renal, frente a la fijación paravertebral. @twin deformacion */
export function rightRenalSupport([x, y, z]: Vec3): number {
  const { lateral, transverse, axial } = S0028_RENAL_SUPPORT;
  if (x <= lateral[0] || x >= lateral[3]) return 0;
  const transverseMm = -DIR[2] * y + DIR[1] * z;
  const axialMm = DIR[1] * y + DIR[2] * z;
  return bandWeight(x, lateral) * bandWeight(transverseMm, transverse) * bandWeight(axialMm, axial);
}

/** Derivada del mismo peso en el marco del cuerpo. @twin deformacion */
export function rightRenalSupportGradient([x, y, z]: Vec3): Vec3 {
  const { lateral, transverse, axial } = S0028_RENAL_SUPPORT;
  const transverseMm = -DIR[2] * y + DIR[1] * z;
  const axialMm = DIR[1] * y + DIR[2] * z;
  const wx = bandWeight(x, lateral);
  const wt = bandWeight(transverseMm, transverse);
  const ws = bandWeight(axialMm, axial);
  const gx = bandSlope(x, lateral) * wt * ws;
  const gt = wx * bandSlope(transverseMm, transverse) * ws;
  const gs = wx * wt * bandSlope(axialMm, axial);
  return [gx, -DIR[2] * gt + DIR[1] * gs, DIR[1] * gt + DIR[2] * gs];
}
