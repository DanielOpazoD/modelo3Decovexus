import { expect, it } from 'vitest';
import { S0028_POINTS, type StartPoint } from '../app/startPoints';
import { windowPreset } from '../app/windowPreset';
import { CONVEX_C35 } from '../probe/probe';
import photo from './fixtures/s0028-start-points.json';

/**
 * Foto de las trece ventanas de s0028: `points`, la lista entera de `S0028_POINTS` (orden, títulos, poses, colores e indicaciones), y
 * `presets`, los ajustes con que se abre cada una (profundidad, foco, caja de Color y puerta PW). Un cambio deliberado se copia a la
 * foto en el mismo commit, con su decisión.
 */
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

it('la lista de puntos de partida de s0028 es la de la foto', () => {
  expect(json(S0028_POINTS)).toStrictEqual(photo.points);
  expect(new Set(photo.points.map((p) => p.id)).size).toBe(13);
});

it('cada ventana de s0028 se abre con los ajustes de la foto', () => {
  const presets = photo.points.map(({ id }) => {
    const preset: Record<string, object> = {};
    for (const command of windowPreset(id as StartPoint['id'], CONVEX_C35.f0Doppler)) {
      if (!('patch' in command)) throw new Error(`${id}: orden ${command.type} sin foto`);
      preset[command.type] = { ...preset[command.type], ...command.patch };
    }
    return [id, preset];
  });
  expect(json(Object.fromEntries(presets))).toStrictEqual(photo.presets);
});
