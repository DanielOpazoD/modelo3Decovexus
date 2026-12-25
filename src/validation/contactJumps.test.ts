// @tier slow
import { beforeAll, expect, it } from 'vitest';
import { START_POINTS, startPointsFor } from '../app/startPoints';
import type { Vec3 } from '../core/vec3';
import { probeContact } from '../probe/contact';
import { CONVEX_C35 } from '../probe/probe';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import type { AnatomyScene } from './support/legacyPerson/scene';

let s: AnatomyScene;
beforeAll(() => {
  ({ scene: s } = loadS0028Fixture());
}, 60_000);

const DEG = Math.PI / 180;
/** Recorrido y paso del barrido en cada eje: ±15 mm, ±0,15 rad alrededor del cuerpo y ±20° en los tres giros de la mano. */
const SWEEPS = {
  z: [15, 1],
  phi: [0.15, 0.01],
  yaw: [20 * DEG, DEG],
  rock: [20 * DEG, DEG],
  tilt: [20 * DEG, DEG],
} as const;

/**
 * Un apoyo que cambia de golpe hace saltar la imagen en profundidad. Con la pared y las costillas del TAC, la cara de la sonda saltaba
 * 2,8 mm al deslizar la intercostal, 2,1 al rodear la renal y 1,6 al balancear la esplenorrenal. Se afinan los tres pasos más bruscos de
 * cada barrido hasta 1/128 (0,008 mm o 0,008°): un movimiento continuo se queda en nada y un salto conserva su tamaño. Solo mide la
 * cara: el tejido a 45 mm aún salta más de 1 mm en 16 de 130 pasos así afinados (7,4 como mucho; con el TAC, 65 y 16,2).
 */
it.each(START_POINTS.map((p) => p.id))(
  '%s: la cara de la sonda no salta al deslizar, girar, balancear ni inclinar',
  (id) => {
    const apart = (a: Vec3, b: Vec3) => Math.hypot(...a.map((x, i) => x - b[i]));
    const sp = startPointsFor(s.torso, { person: 's0028' }).find((p) => p.id === id)!;
    const pose = { ...sp, lift: 0, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 };
    for (const [axis, [half, step]] of Object.entries(SWEEPS)) {
      const face = (u: number) => probeContact({ ...pose, [axis]: pose[axis as keyof typeof SWEEPS] + u }, CONVEX_C35, s.torso).frame.face;
      const steps = Math.round((2 * half) / step),
        faces = Array.from({ length: steps + 1 }, (_, k) => face(k * step - half)),
        bend = (k: number) =>
          faces[k - 1] && faces[k + 1] ? apart(faces[k + 1].map((x, i) => 2 * faces[k][i] - x) as Vec3, faces[k - 1]) : Infinity;
      // Un salto entre k y k + 1 quiebra el avance en los dos extremos del paso.
      const sharpest = Array.from({ length: steps }, (_, k) => k).sort(
        (a, b) => Math.min(bend(b), bend(b + 1)) - Math.min(bend(a), bend(a + 1)),
      );
      for (const k of sharpest.slice(0, 3)) {
        let [from, to] = [k * step - half, (k + 1) * step - half],
          [a, b] = [faces[k], faces[k + 1]];
        for (let split = 1; split < 128; split *= 2) {
          const middle = (from + to) / 2,
            m = face(middle);
          if (apart(a, m) > apart(m, b)) [to, b] = [middle, m];
          else [from, a] = [middle, m];
        }
        // Medido, 0,06 mm.
        expect(apart(a, b), `${axis} ${(axis === 'z' ? from : from / DEG).toFixed(2)}`).toBeLessThan(0.15);
      }
    }
  },
  180_000,
);
