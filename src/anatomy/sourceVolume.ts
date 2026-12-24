import type { Vec3 } from '../core/vec3';
import { HALF } from './halfFloat';

/** A fixed RG16F brick: R is distance, G categorical identity, in the common material frame. */
export interface SourceVolume {
  readonly originMm: readonly number[];
  readonly dimensions: readonly number[];
  readonly offset: readonly number[];
  readonly pitchMm: number;
}

/** Trilinear interpolation of the same eight nodes as the GPU reader; no per-query arrays or closures. `channel` 1 reads G. @twin volumen-fuente */
export function sourceDistance(data: Uint16Array, p: Vec3, f: SourceVolume, textureDimensions: readonly number[], channel = 0): number {
  const qx = (p[0] - f.originMm[0]) / f.pitchMm,
    qy = (p[1] - f.originMm[1]) / f.pitchMm,
    qz = (p[2] - f.originMm[2]) / f.pitchMm;
  if (qx < 0 || qy < 0 || qz < 0 || qx > f.dimensions[0] - 1 || qy > f.dimensions[1] - 1 || qz > f.dimensions[2] - 1) return 16;
  const ax = Math.min(f.dimensions[0] - 2, Math.floor(qx)),
    ay = Math.min(f.dimensions[1] - 2, Math.floor(qy)),
    az = Math.min(f.dimensions[2] - 2, Math.floor(qz)),
    tx = qx - ax,
    ty = qy - ay,
    tz = qz - az,
    sy = 2 * textureDimensions[0],
    sz = sy * textureDimensions[1],
    base = (az + f.offset[2]) * sz + (ay + f.offset[1]) * sy + 2 * (ax + f.offset[0]) + channel;
  // Nested interpolation preserves every finite constant field exactly,
  // including the clipped distance16 used by the mesentery eligibility test.
  const a000 = HALF[data[base]],
    a100 = HALF[data[base + 2]],
    a010 = HALF[data[base + sy]],
    a110 = HALF[data[base + sy + 2]],
    a001 = HALF[data[base + sz]],
    a101 = HALF[data[base + sz + 2]],
    a011 = HALF[data[base + sz + sy]],
    a111 = HALF[data[base + sz + sy + 2]],
    x00 = a000 + tx * (a100 - a000),
    x10 = a010 + tx * (a110 - a010),
    x01 = a001 + tx * (a101 - a001),
    x11 = a011 + tx * (a111 - a011),
    y0 = x00 + ty * (x10 - x00),
    y1 = x01 + ty * (x11 - x01);
  // Preserve the previous positive zero at an exact nodal zero.
  return 0 + (y0 + tz * (y1 - y0));
}

/**
 * `sourceDistance` de un campo fijo con sus constantes resueltas una vez: las mismas operaciones en el mismo orden, sin leer el
 * descriptor por punto (`s0028Depth.test.ts` lo exige bit a bit en cada campo de s0028). Para los recorridos que leen un campo miles de veces por pose.
 */
export function sourceDistanceReader(
  data: Uint16Array,
  f: SourceVolume,
  textureDimensions: readonly number[],
): (x: number, y: number, z: number) => number {
  const [o0, o1, o2] = f.originMm,
    [n0, n1, n2] = f.dimensions,
    [f0, f1, f2] = f.offset,
    pitch = f.pitchMm,
    sy = 2 * textureDimensions[0],
    sz = sy * textureDimensions[1];
  return (x, y, z) => {
    const qx = (x - o0) / pitch,
      qy = (y - o1) / pitch,
      qz = (z - o2) / pitch;
    if (qx < 0 || qy < 0 || qz < 0 || qx > n0 - 1 || qy > n1 - 1 || qz > n2 - 1) return 16;
    const ax = Math.min(n0 - 2, Math.floor(qx)),
      ay = Math.min(n1 - 2, Math.floor(qy)),
      az = Math.min(n2 - 2, Math.floor(qz)),
      tx = qx - ax,
      ty = qy - ay,
      tz = qz - az,
      base = (az + f2) * sz + (ay + f1) * sy + 2 * (ax + f0);
    const a000 = HALF[data[base]],
      a100 = HALF[data[base + 2]],
      a010 = HALF[data[base + sy]],
      a110 = HALF[data[base + sy + 2]],
      a001 = HALF[data[base + sz]],
      a101 = HALF[data[base + sz + 2]],
      a011 = HALF[data[base + sz + sy]],
      a111 = HALF[data[base + sz + sy + 2]],
      x00 = a000 + tx * (a100 - a000),
      x10 = a010 + tx * (a110 - a010),
      x01 = a001 + tx * (a101 - a001),
      x11 = a011 + tx * (a111 - a011),
      y0 = x00 + ty * (x10 - x00),
      y1 = x01 + ty * (x11 - x01);
    return 0 + (y0 + tz * (y1 - y0));
  };
}

/** Nearest label only when identity is requested; a clipped distance16 is still inside the brick. */
export function sourceLabel(data: Uint16Array, p: Vec3, f: SourceVolume, textureDimensions: readonly number[]): number {
  const qx = (p[0] - f.originMm[0]) / f.pitchMm,
    qy = (p[1] - f.originMm[1]) / f.pitchMm,
    qz = (p[2] - f.originMm[2]) / f.pitchMm;
  if (qx < 0 || qy < 0 || qz < 0 || qx > f.dimensions[0] - 1 || qy > f.dimensions[1] - 1 || qz > f.dimensions[2] - 1) return 0;
  const [w, h] = textureDimensions;
  return HALF[data[2 * ((Math.round(qz) + f.offset[2]) * w * h + (Math.round(qy) + f.offset[1]) * w + Math.round(qx) + f.offset[0]) + 1]];
}

/** Interpolación de los mismos ocho nodos RG16F en alta precisión del shader.
 * El filtrado fijo cuantiza pesos y puede cambiar el signo junto a una superficie (223).
 * Usar cerca de las interfaces óseas; no altera la rejilla ni el campo fuente.
 * @twin volumen-fuente
 */
export const SOURCE_DISTANCE_GLSL = /* glsl */ `
#define SOURCE_NODE(x,y,z) texelFetch(field,a+off+ivec3(x,y,z),0).r
float sourceDistancePrecise(highp sampler3D field, vec3 q, ivec3 dim, ivec3 off) {
  ivec3 a = min(ivec3(floor(q)), dim - 2);
  vec3 t = q - vec3(a);
  vec4 lo = vec4(SOURCE_NODE(0,0,0), SOURCE_NODE(1,0,0), SOURCE_NODE(0,1,0), SOURCE_NODE(1,1,0));
  vec4 hi = vec4(SOURCE_NODE(0,0,1), SOURCE_NODE(1,0,1), SOURCE_NODE(0,1,1), SOURCE_NODE(1,1,1));
  vec2 u = mix(lo.xz, lo.yw, t.x), v = mix(hi.xz, hi.yw, t.x);
  return mix(mix(u.x, u.y, t.y), mix(v.x, v.y, t.y), t.z);
}
#undef SOURCE_NODE
`;
