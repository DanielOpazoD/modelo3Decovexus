import type { ProbePose } from '../probe/probe';

/** Diferencia (rad, −π … π) de `from` a `to` por el arco corto. */
const arc = (to: number, from: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * Animación continua y cancelable de la sonda hacia un punto de partida
 * (decisión 17: «animar, nunca teletransportar»). Cualquier gesto manual la
 * cancela vía `cancel()`; `tick` acerca la pose con una constante de tiempo de
 * ≈ 0,3 s (el giro por el arco corto) y termina, en el punto exacto, cuando toda la pose queda a menos de
 * 0,003 rad / 0,5 mm / 0,005 rad del objetivo: también la basculación, la inclinación y la separación (decisión 83:
 * antes solo miraba φ, z y el giro, y volver a pulsar una tarjeta con la sonda ya en su punto dejaba el abanico).
 * Con `live` falso (imagen congelada) se pausa sin cancelarse y sigue desde ahí al descongelar, como `ProbeInput`
 * (decisiones 80 y 261): la sonda no se mueve congelada y la imagen no salta al descongelar.
 */
export class ProbeAnimator {
  private target: ProbePose | null = null;

  constructor(
    private readonly getPose: () => ProbePose,
    private readonly setPose: (p: ProbePose) => void,
    private readonly live: () => boolean = () => true,
  ) {}

  get active(): boolean {
    return this.target !== null;
  }

  goTo({ phi, z, yaw, rock = 0, tilt = 0, lift = 0 }: Pick<ProbePose, 'phi' | 'z' | 'yaw'> & Partial<ProbePose>): void {
    this.target = { phi, z, yaw, rock, tilt, lift };
  }

  cancel(): void {
    this.target = null;
  }

  tick(dt: number): void {
    const t = this.target;
    if (!t || !this.live()) return;
    const p = this.getPose();
    const k = Math.min(1, dt * 3.5);
    const next: ProbePose = {
      ...p,
      phi: p.phi + arc(t.phi, p.phi) * k,
      z: p.z + (t.z - p.z) * k,
      yaw: p.yaw + arc(t.yaw, p.yaw) * k,
      rock: p.rock + arc(t.rock, p.rock) * k,
      tilt: p.tilt + arc(t.tilt, p.tilt) * k,
      lift: p.lift + (t.lift - p.lift) * k,
    };
    const arrived =
      Math.abs(arc(t.phi, next.phi)) < 0.003 &&
      Math.abs(t.z - next.z) < 0.5 &&
      Math.abs(arc(t.yaw, next.yaw)) < 0.005 &&
      Math.abs(arc(t.rock, next.rock)) < 0.005 &&
      Math.abs(arc(t.tilt, next.tilt)) < 0.005 &&
      Math.abs(t.lift - next.lift) < 0.5;
    if (!arrived) {
      this.setPose(next);
      return;
    }
    // en el punto exacto: la pose de partida que miden las pruebas (`startPoints.test.ts`)
    this.setPose(t);
    this.target = null;
  }
}
