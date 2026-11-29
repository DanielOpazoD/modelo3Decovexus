import { smoothstep, type Vec3 } from '../../../core/vec3';
import { RESPIRATORY_DIRECTION as DIR } from '../../respiratoryDirection';

/**
 * Espacio retroperitoneal derecho del TAC de s0028, por fuera de la proyección de sus vértebras (decisión 467).
 * h es perpendicular al desplazamiento respiratorio, s va con él. La salida caudal de 100 mm limita la pendiente
 * del peso en la dirección del movimiento. Dentro de la pared, su peso sigue mandando.
 */
export const S0028_RENAL_SUPPORT = {
  lateral: [-62, -56, -16, -13.5],
  transverse: [-65, -61, -42, -36],
  axial: [48, 73, 128, 228],
  follow: 0.8,
} as const;

function slope(lo: number, hi: number, x: number): number {
  const t = (x - lo) / (hi - lo);
  return t > 0 && t < 1 ? (6 * t * (1 - t)) / (hi - lo) : 0;
}

type Band = readonly [number, number, number, number];

function bandWeight(x: number, [lowerEdge, lowerFlat, upperFlat, upperEdge]: Band): number {
  return smoothstep(lowerEdge, lowerFlat, x) - smoothstep(upperFlat, upperEdge, x);
}

function bandSlope(x: number, [lowerEdge, lowerFlat, upperFlat, upperEdge]: Band): number {
  return slope(lowerEdge, lowerFlat, x) - slope(upperFlat, upperEdge, x);
}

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
