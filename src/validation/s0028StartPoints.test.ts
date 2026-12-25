import { beforeAll, expect, it } from 'vitest';
import { startPointsFor, type StartPoint } from '../app/startPoints';
import { windowPreset } from '../app/windowPreset';
import { CASES } from '../cases';
import { CONVEX_C35 } from '../probe/probe';
import photo from './fixtures/s0028-start-points.json';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { AnatomyScene } from './support/legacyPerson/scene';

/**
 * Foto de las trece ventanas de s0028: `points`, la lista entera de `startPointsFor` (orden, títulos, poses, colores e indicaciones), y
 * `presets`, los ajustes con que se abre cada una (profundidad, foco, caja de Color y puerta PW). Un cambio deliberado se copia a la
 * foto en el mismo commit, con su decisión.
 */
beforeAll(() => {
  loadS0028Fixture();
}, 60_000);

const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

it('la lista de puntos de partida de s0028 es la de la foto, en todos los casos', () => {
  for (const patient of CASES) {
    const { torso, identity } = new AnatomyScene(patient);
    expect(identity.person).toBe('s0028');
    expect(json(startPointsFor(torso, { person: 's0028' })), patient.id).toStrictEqual(photo.points);
  }
  expect(new Set(photo.points.map((p) => p.id)).size).toBe(13);
});

it('cada ventana de s0028 se abre con los ajustes de la foto', () => {
  const presets = photo.points.map(({ id }) => {
    const preset: Record<string, object> = {};
    for (const command of windowPreset(id as StartPoint['id'], CONVEX_C35.f0Doppler, true, true, true)) {
      if (!('patch' in command)) throw new Error(`${id}: orden ${command.type} sin foto`);
      preset[command.type] = { ...preset[command.type], ...command.patch };
    }
    return [id, preset];
  });
  expect(json(Object.fromEntries(presets))).toStrictEqual(photo.presets);
});
