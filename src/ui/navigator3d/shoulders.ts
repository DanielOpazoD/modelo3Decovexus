import { smoothstep, type Vec3 } from '../../core/vec3';
import { torsoSkinPoint, type Torso } from '../../anatomy/primitives';

export const REGISTERED_TRUNK_TOP = 120;
export const SHOULDER_TOP = 248;

// [Centro Y, 32 radios en LAS]. Extraídos del TAC con tools/anatomy/s0028-navigator-shoulders.py.
const sections = [
  [
    -2, 213, 198, 175, 160, 144, 127, 113, 103, 98, 101, 110, 124, 141, 158, 178, 206, 217, 209, 182, 159, 140, 124, 114, 109, 107, 109,
    116, 126, 140, 159, 183, 209,
  ],
  [
    -4, 216, 206, 178, 153, 135, 119, 104, 93, 87, 89, 99, 114, 131, 152, 181, 210, 217, 204, 175, 151, 131, 116, 106, 100, 99, 102, 108,
    119, 136, 156, 182, 208,
  ],
  [
    -8, 219, 208, 180, 151, 129, 111, 92, 74, 68, 72, 85, 102, 122, 146, 178, 209, 215, 200, 167, 139, 120, 108, 100, 95, 92, 94, 99, 108,
    122, 143, 171, 205,
  ],
  [
    12, 219, 184, 141, 100, 62, 56, 72, 88, 96, 94, 85, 76, 65, 62, 63, 92, 189, 214, 185, 153, 131, 115, 104, 100, 99, 99, 101, 107, 121,
    151, 192, 220,
  ],
];

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

/** Extensión de la piel visible, con la sección registrada como ancla. */
export function shoulderPoint(phi: number, z: number, torso: Torso): Vec3 {
  const p = torsoSkinPoint(phi, z, torso);
  if (z <= REGISTERED_TRUNK_TOP) return p;
  const angle = (phi / (2 * Math.PI)) * 32;
  const k = Math.floor(angle);
  const radius = (row: number[]) => {
    const at = (offset: number) => row[1 + ((k + offset + 32) % 32)];
    return cubic(at(-1), at(0), at(1), at(2), angle - k);
  };
  const height = Math.min(3, (z - REGISTERED_TRUNK_TOP) / 24);
  const j = Math.min(2, Math.floor(height));
  const interpolate = (sample: (row: number[]) => number) =>
    cubic(
      sample(sections[Math.max(0, j - 1)]),
      sample(sections[j]),
      sample(sections[j + 1]),
      sample(sections[j === 2 ? j : j + 2]),
      height - j,
    );
  const blend = smoothstep(REGISTERED_TRUNK_TOP, 144, z);
  const dr = blend * (interpolate(radius) - radius(sections[0]));
  const x = p[0] + dr * Math.cos(phi);
  const y = p[1] + dr * Math.sin(phi) + blend * (interpolate((row) => row[0]) - sections[0][0]);
  // Prolongación visual hacia la base del cuello, donde el campo de imagen del TAC se acaba.
  const neck = smoothstep(174, SHOULDER_TOP, z);
  return [x + neck * (50 * Math.cos(phi) - x), y + neck * (12 + 43 * Math.sin(phi) - y), z];
}
