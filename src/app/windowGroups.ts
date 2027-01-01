import type { Territory } from '../vexus/classification';
import { S0028_POINTS, type StartPoint } from './startPoints';

/**
 * Los cuatro pasos del examen, en su orden, con sus ventanas (la primera es la del paso); el tercer campo acorta solo el rótulo visible. Los presets históricos de
 * calibración conservan sus IDs fuera de la lista.
 */
export const WINDOW_GROUPS = [
  {
    id: 'ivc',
    label: 'Subcostal',
    windows: [
      ['subxiphoid', 'Eje largo', 'Largo'],
      ['epigastric', 'Eje corto', 'Corto'],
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
] as const satisfies readonly { id: Territory; label: string; windows: readonly (readonly [StartPoint['id'], string, string?])[] }[];

/** La lista y las marcas 3D comparten las mismas once posiciones; no son límites al movimiento libre. */
export function windowMenuPoints(): readonly StartPoint[] {
  return WINDOW_GROUPS.flatMap(({ windows }) => windows.map(([id]) => S0028_POINTS.find((sp) => sp.id === id)!));
}
