import { CURRENT_BUNDLE } from '../anatomy/anatomyBundle';
import type { Torso } from '../anatomy/primitives';
import type { Territory } from '../vexus/classification';
import { startPointsFor, type StartPoint } from './startPoints';

/**
 * Los cuatro pasos del examen, en su orden, con sus ventanas (la primera es la del paso); los presets históricos de
 * calibración conservan sus IDs fuera de la lista.
 */
export const WINDOW_GROUPS = [
  {
    id: 'ivc',
    label: 'Cava',
    windows: [
      ['subxiphoid', 'Eje largo'],
      ['epigastric', 'Eje corto'],
      ['heart4c', 'Corazón'],
      ['aortaSagittal', 'Aorta'],
    ],
  },
  {
    id: 'hepatic',
    label: 'Suprahepática',
    windows: [
      ['intercostal', 'Intercostal'],
      ['subcostal', 'Subcostal'],
    ],
  },
  {
    id: 'portal',
    label: 'Porta',
    windows: [
      ['portal', 'Intrahepática'],
      ['portalSubcostal', 'Subcostal'],
    ],
  },
  {
    id: 'renal',
    label: 'Riñón',
    windows: [
      ['renal', 'Focalizada'],
      ['hepatorenal', 'Hepatorrenal'],
      ['splenorenal', 'Esplenorrenal'],
    ],
  },
] as const satisfies readonly { id: Territory; label: string; windows: readonly (readonly [StartPoint['id'], string])[] }[];

/** La lista y las marcas 3D comparten las mismas once posiciones; no son límites al movimiento libre. */
export function windowMenuPoints(torso: Pick<Torso, 'a' | 'b' | 'profile' | 'person'>): readonly StartPoint[] {
  const points = startPointsFor(torso, torso.person?.assets.identity ?? CURRENT_BUNDLE);
  return WINDOW_GROUPS.flatMap(({ windows }) => windows.map(([id]) => points.find((sp) => sp.id === id)!));
}
