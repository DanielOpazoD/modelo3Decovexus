import { torsoSkinPoint, type Torso } from '../anatomy/primitives';
import { S0028_POINTS, type StartPoint } from '../app/startPoints';
import { WINDOW_GROUPS } from '../app/windowGroups';
import type { ProbePose } from '../probe/probe';
import type { Territory } from '../vexus/classification';
import { element, syncText } from './controls';

type StartPointId = StartPoint['id'];

/** Radio (mm, sobre la piel) dentro del cual la sonda «está» en una ventana. */
export const CURRENT_WINDOW_MM = 20;

/**
 * Giro máximo (rad) entre la sonda y una ventana para estar en ella. La epigástrica y la subxifoidea (decisión 83) distan
 * 25 mm sobre la piel y se distinguen por 90° de giro: sin esto, una sonda sagital entre las dos (la VCI en eje largo)
 * se marcaba «Epigástrico».
 */
export const CURRENT_WINDOW_YAW = Math.PI / 4;

/**
 * Inclinación (rad) desde la que la sonda está en la ventana del corazón y no en la epigástrica, que se apoya a 3 mm con casi el mismo
 * giro (decisión 545): la que mete la sangre de las cámaras en el plano. De las demás, solo la aorta mira la inclinación (decisión 555):
 * abanicar no saca de ninguna otra.
 */
export const HEART_WINDOW_TILT = 0.7;

/**
 * Diferencia de giro (rad, 0 … π) por el arco corto. Girar π no da la misma ventana: el marcador queda al otro lado (la
 * imagen en espejo) y, con basculación o inclinación, el haz apunta a otro sitio. NaN si alguno lo es.
 */
export function yawDelta(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

/** Distancia (mm) entre la sonda y un punto de partida: cuerda entre sus dos apoyos en la piel. */
export function startPointDistanceMm(
  pose: Pick<ProbePose, 'phi' | 'z'>,
  sp: StartPoint,
  torso: Pick<Torso, 'a' | 'b' | 'profile' | 'person'>,
): number {
  const t = { ...torso, zMin: -300, zMax: 300, skinMm: 2, fatMm: 0, muscleMm: 0, preperitonealMm: 0 };
  const a = torsoSkinPoint(pose.phi, pose.z, t),
    b = torsoSkinPoint(sp.phi, sp.z, t);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * La ventana en la que está la sonda: el punto de partida más cercano a ≤ `maxMm` cuyo giro difiere del de la sonda
 * menos de `CURRENT_WINDOW_YAW`, o ninguno. La del corazón manda sobre la epigástrica desde `HEART_WINDOW_TILT`. La cava y la
 * aorta corren paralelas y se ven casi desde el mismo punto de la piel: lo que elige una u otra es la inclinación, y es la que decide.
 */
export function currentStartPoint(
  pose: Pick<ProbePose, 'phi' | 'z' | 'yaw' | 'tilt'>,
  torso: Pick<Torso, 'a' | 'b' | 'profile' | 'person'>,
  maxMm = CURRENT_WINDOW_MM,
): StartPointId | null {
  let best: StartPointId | null = null;
  let bestMm = maxMm;
  const aside = (id: StartPointId) => Math.abs(pose.tilt - S0028_POINTS.find((p) => p.id === id)!.tilt!);
  for (const sp of S0028_POINTS) {
    if (sp.id === 'aortaSagittal' && aside('subxiphoid') < aside(sp.id)) continue;
    // escrito para que un giro NaN no cuente como ventana
    if (!(yawDelta(pose.yaw, sp.yaw) < CURRENT_WINDOW_YAW)) continue;
    const d = startPointDistanceMm(pose, sp, torso);
    if (sp.id === 'heart4c') {
      if (pose.tilt > HEART_WINDOW_TILT && d <= maxMm) return sp.id;
      continue;
    }
    if (d <= bestMm) {
      best = sp.id;
      bestMm = d;
    }
  }
  return best;
}

export interface ExamStepsDeps {
  /** Lleva la sonda al punto de partida (se desliza: decisión 17). */
  onPick: (sp: StartPoint) => void;
  getPose: () => ProbePose;
  getTorso: () => Pick<Torso, 'a' | 'b' | 'profile' | 'person'>;
  /** La sonda se está deslizando hacia la ventana elegida. */
  animating: () => boolean;
  /** Lo medido en un paso, o vacío si aún no se midió. */
  result: (step: Territory) => string;
}

/**
 * El examen en cuatro pasos (decisión 534): cada uno lleva la sonda a su ventana y muestra su resultado; solo el paso
 * activo enseña sus otras ventanas. Resalta la ventana actual: la elegida mientras la sonda se desliza hacia ella y,
 * después, aquella en cuyo punto de partida está la sonda, con su giro.
 */
export class ExamSteps {
  readonly #cards = new Map<StartPointId, HTMLButtonElement>();
  readonly #steps: Array<{
    id: Territory;
    windows: StartPointId[];
    row: HTMLElement;
    head: HTMLButtonElement;
    options: HTMLElement;
    value: HTMLElement;
  }> = [];
  #target: StartPoint;
  /** El cine muestra un territorio sin mover la sonda ni cambiar el destino al reanudar. */
  review?: Territory;
  #step: Territory = WINDOW_GROUPS[0].id;

  constructor(
    host: HTMLElement,
    private readonly deps: ExamStepsDeps,
  ) {
    this.#target = S0028_POINTS[0];
    for (const { id: step, label, windows } of WINDOW_GROUPS) {
      const row = element('li');
      row.className = 'step';
      const head = element('button');
      head.type = 'button';
      head.className = 'step-head';
      head.dataset.step = step;
      const name = element('span');
      name.className = 'step-name';
      name.textContent = label;
      const value = element('span');
      value.className = 'step-value';
      head.append(name, value);
      const options = element('div');
      options.className = 'win-options';
      options.setAttribute('role', 'group');
      options.setAttribute('aria-label', `Ventanas · ${label}`);
      const pick = (sp: StartPoint) => {
        this.#target = sp;
        this.#step = step;
        deps.onPick(sp);
        this.sync();
      };
      const own = windows.map(([id, text, short]) => {
        const sp = S0028_POINTS.find((point) => point.id === id)!;
        const card = element('button');
        card.type = 'button';
        card.className = 'win-card';
        card.dataset.window = id;
        card.style.setProperty('--win', sp.color);
        card.title = sp.hint;
        card.textContent = short ?? text;
        card.setAttribute('aria-label', `${text} · ${label}`);
        card.addEventListener('click', () => pick(sp));
        options.append(card);
        this.#cards.set(id, card);
        return sp;
      });
      // El paso ya abierto devuelve la sonda a la ventana en que se estaba.
      head.addEventListener('click', () => pick(own.includes(this.#target) ? this.#target : own[0]));
      row.append(head, options);
      host.append(row);
      this.#steps.push({ id: step, windows: own.map(({ id }) => id), row, head, options, value });
    }
    this.sync();
  }

  get home(): StartPoint {
    return this.#target;
  }

  open(id: StartPointId): void {
    this.#cards.get(id)!.click();
  }

  /** Las ventanas del paso activo. */
  get windows(): readonly StartPointId[] {
    return this.#steps.find(({ id }) => id === this.#step)!.windows;
  }

  get step(): Territory {
    return this.#step;
  }

  sync(): void {
    const current = this.deps.animating() ? this.#target.id : currentStartPoint(this.deps.getPose(), this.deps.getTorso());
    for (const [id, card] of this.#cards) {
      card.classList.toggle('current', id === current);
      if (id === current) card.setAttribute('aria-current', 'true');
      else card.removeAttribute('aria-current');
    }
    for (const { id, row, head, options, value } of this.#steps) {
      const active = id === (this.review ?? this.#step);
      const text = this.deps.result(id);
      row.classList.toggle('active', active);
      row.classList.toggle('done', !!text);
      options.hidden = !active || !!this.review;
      head.setAttribute('aria-expanded', String(!options.hidden));
      value.classList.toggle('sr-only', text === 'Guardada');
      syncText(value, text);
    }
  }
}
