import type { ProbePose } from '../probe/probe';
import { appKey } from './keyRouting';

/**
 * Teclas que mueven la sonda (⇧ solo las afina). Las demás no entran en el conjunto de teclas mantenidas: Intro sobre
 * una tarjeta de ventana, mantenida unos cuadros, hacía que `tick` llamara a `setPose` sin mover nada y ese gesto
 * «manual» cancelaba el deslizamiento que la propia tarjeta acababa de pedir (decisión 83).
 */
const MOVE_KEYS: ReadonlySet<string> = new Set(['a', 'd', 'w', 's', 'q', 'e', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'r', 'f']);

/**
 * Entrada de la sonda (guía §8; base F.5): ratón, trackpad, teclado y táctil
 * producen la misma pose. No hay botones de «vista»: el alumno debe encontrar
 * la ventana desplazando, rotando, basculando e inclinando.
 *
 *  Arrastre izq.        deslizar en los ejes de la imagen: el tejido va con el cursor (decisión 538)
 *  Arrastre der./⌥      basculación (horizontal) e inclinación (vertical)
 *  Rueda                rotación (yaw); ⇧+rueda: presión/separación
 *  Dos dedos            juntos, basculación e inclinación; girándolos, rotación
 *  Teclas: A/D W/S deslizar por el tronco (φ, z) · Q/E rotar · ←/→ bascular · ↑/↓ inclinar · R/F presión
 * Con la imagen congelada (`live` falso) no mueve la sonda: la rueda y ← → recorren el cine (decisión 80).
 */
export class ProbeInput {
  /** El ratón bascula e inclina (botón derecho o ⌥) en vez de deslizar. */
  private angle = false;
  private keys = new Set<string>();
  /** Dónde va el ratón o cada dedo apoyado sobre la imagen. */
  private pointers = new Map<number, { x: number; y: number }>();

  constructor(
    private readonly el: HTMLElement,
    private readonly getPose: () => ProbePose,
    private readonly setPose: (p: ProbePose) => void,
    private readonly live: () => boolean = () => true,
    private readonly translate: (pose: ProbePose, phi: number, z: number) => ProbePose = (pose, phi, z) => ({ ...pose, phi, z }),
    /** Arrastre de la imagen, en píxeles CSS. */
    private readonly slide: (pose: ProbePose, dx: number, dy: number) => ProbePose = (pose) => pose,
  ) {
    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (!appKey(e)) return;
      const key = e.key.toLowerCase();
      if (key === 'shift' || MOVE_KEYS.has(key)) this.keys.add(key);
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
    });
    // En macOS no llega el keyup de una tecla soltada con ⌘ pulsado: al soltar ⌘ se sueltan todas (la repetición
    // automática devuelve la que siga pulsada) salvo ⇧, que no se repite.
    window.addEventListener('keyup', (e) => {
      if (e.key !== 'Meta') return void this.keys.delete(e.key.toLowerCase());
      this.keys.clear();
      if (e.shiftKey) this.keys.add('shift');
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  private onDown = (e: PointerEvent): void => {
    if (!this.live()) return;
    this.angle = e.button === 2 || e.altKey;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    // Un dedo sin registrar colocaba la caja o la puerta: al llegar el segundo, los dos llevan la sonda.
    if (!prev && !(this.pointers.size && e.pointerType === 'touch' && e.target === this.el)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Congelar no mueve la sonda; consume solo el cursor de un gesto ya activo.
    // Al reanudar, los movimientos ignorados no se convierten en un salto.
    if (!prev || !this.live()) return;
    const fine = e.shiftKey ? 0.3 : 1,
      dx = (e.clientX - prev.x) * fine,
      dy = (e.clientY - prev.y) * fine;
    const p = this.getPose();
    const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (!other && !this.angle) return this.setPose(this.slide(p, dx, dy));
    let { yaw } = p;
    if (other) {
      // Dos dedos: juntos basculan e inclinan; girados uno alrededor del otro, giran la sonda lo mismo.
      const ax = prev.x - other.x,
        ay = prev.y - other.y,
        bx = ax + dx,
        by = ay + dy;
      yaw += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    }
    this.setPose({ ...p, yaw, rock: p.rock + dx * 0.004, tilt: p.tilt + dy * 0.004 });
  };

  private onUp = (e: PointerEvent): void => void this.pointers.delete(e.pointerId);

  private onWheel = (e: WheelEvent): void => {
    if (!this.live()) return;
    e.preventDefault();
    const p = this.getPose();
    if (e.shiftKey) this.setPose({ ...p, lift: p.lift + e.deltaY * 0.01 });
    else this.setPose({ ...p, yaw: p.yaw + e.deltaY * 0.0005 });
  };

  /** Integra las teclas mantenidas (llamar cada cuadro con dt en segundos); sin una tecla de movimiento no toca la pose. */
  tick(dt: number): void {
    if (!this.live() || ![...this.keys].some((k) => MOVE_KEYS.has(k))) return;
    const original = this.getPose();
    let p = { ...original };
    const fine = this.keys.has('shift') ? 0.3 : 1;
    const slide = 40 * dt * fine; // mm/s
    const rot = 0.9 * dt * fine; // rad/s
    if (this.keys.has('a')) p.phi += slide * 0.008;
    if (this.keys.has('d')) p.phi -= slide * 0.008;
    if (this.keys.has('w')) p.z += slide;
    if (this.keys.has('s')) p.z -= slide;
    if (p.phi !== original.phi || p.z !== original.z) p = this.translate(original, p.phi, p.z);
    if (this.keys.has('q')) p.yaw -= rot;
    if (this.keys.has('e')) p.yaw += rot;
    if (this.keys.has('arrowleft')) p.rock -= rot;
    if (this.keys.has('arrowright')) p.rock += rot;
    if (this.keys.has('arrowup')) p.tilt -= rot;
    if (this.keys.has('arrowdown')) p.tilt += rot;
    if (this.keys.has('r')) p.lift -= slide * 0.25;
    if (this.keys.has('f')) p.lift += slide * 0.25;
    this.setPose(p);
  }
}
