import { add, dot, scale, smoothstep, type Vec3 } from '../core/vec3';
import { warpAt, type ProbeCompression, type Warp } from './compression';
import { torsoDepth, torsoDepthGradient } from './primitives';
import { RESPIRATORY_DIRECTION as DIR } from './respiratoryDirection';
import type { AnatomyScene } from './scene';

/** Derivada analítica del mismo peso, fuera de las uniones no diferenciables del perfil torácico. @twin deformacion */
export function respiratoryWeightGradient(scene: AnatomyScene, m: Vec3): Vec3 {
  const regional = scene.person?.cpu.regional;
  const flank = regional?.s0028FlankRespiratoryGradient(m);
  if (flank?.blend === 1) return flank.gradient;
  const s0028 = regional?.s0028WallFaceGradient(m, 2);
  // s0028 U: sin cara interna; el peso es la rampa por profundidad de su fila, smoothstep(p10, p90, −τ), y ∇ = −∇τ.
  const ramp = s0028 === null ? scene.person.cpu.regional!.s0028RespiratoryRamp(m) : null;
  if (s0028 === null && ramp === null) return [0, 0, 0];
  const [lo, hi] = ramp ? [ramp.d0, ramp.d1] : [0, 25];
  const inside = ramp ? ramp.x : s0028 ? s0028.sd : -torsoDepth(m, scene.torso) - scene.wallThickness();
  const [dx, dy, dz] = scene.respiratorySpineOffset(m);
  const r = Math.hypot(dx, dy, dz);
  const wall = smoothstep(lo, hi, inside);
  const spine = smoothstep(scene.spine.r + 5, scene.spine.r + 35, r);
  const slope = (a: number, b: number, x: number): number => {
    const u = (x - a) / (b - a);
    return u > 0 && u < 1 ? (6 * u * (1 - u)) / (b - a) : 0;
  };
  const model = scene.person.cpu.respiratorySupport;
  const renal = model?.weight(m) ?? 0;
  const delta = model ? model.follow - spine : 0;
  const a = -(spine + delta * renal) * slope(lo, hi, inside);
  const b = (wall * (1 - renal) * slope(scene.spine.r + 5, scene.spine.r + 35, r)) / Math.max(r, 1e-9);
  const support = model && renal > 0 && renal < 1 ? model.gradient(m) : [0, 0, 0];
  const d = wall * delta;
  const grad: Vec3 = [b * dx + d * support[0], b * dy + d * support[1], b * dz + d * support[2]];
  if (a !== 0) {
    // ∇inside: −∇τ en el tronco genérico y en la rampa U; en D/E, la derivada de la cara interna.
    const g = s0028 ? scale(s0028.gradient, -1) : torsoDepthGradient(m, scene.torso);
    grad[0] += a * g[0];
    grad[1] += a * g[1];
    grad[2] += a * g[2];
  }
  if (!flank) return grad;
  // Todo el anclaje lateral está fuera del soporte de la columna y del riñón.
  return add(add(scale(grad, 1 - flank.blend), scale(flank.gradient, flank.blend)), scale(flank.blendGradient, flank.weight - wall));
}

/** Inverse-transpose order: respiratory covector first, then probe compression. */
export function anatomyWarpAt(scene: AnatomyScene, p: Vec3, m: Vec3, displacementMm: number, compression: ProbeCompression | null): Warp {
  const w = warpAt(p, compression);
  if (displacementMm === 0) return w;
  const g = respiratoryWeightGradient(scene, m);
  const factor = displacementMm / (1 + displacementMm * dot(DIR, g));
  return { ...w, respiratory: [factor * g[0], factor * g[1], factor * g[2]] };
}
