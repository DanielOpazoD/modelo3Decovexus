import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { prepareGlslMangle, readSources, transformWithMangle } from '../../tools/build/glslMinify';
import { packGlslTemplates } from '../../tools/build/glslPacking';
import { bindingNames, compactBindings } from '../../tools/build/glslUniformNames';
import abi from '../../tools/build/fixtures/person-glsl-abi.json';
import { personBindingAbi, personShaderAbi } from '../../tools/build/personShaderAbi';
import type { personShader } from '../anatomy/gpu/personShader';
import { S0028_BUNDLE } from '../anatomy/people/s0028/descriptor';
import pinned from './fixtures/shader-hashes.json';
import { loadShaderGraph } from './support/shaderGraph';

const root = process.cwd();
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
function programs(privateExtension = false) {
  const sources = readSources(join(root, 'src'));
  if (privateExtension)
    sources.push({
      path: join(root, 'src/anatomy/people/s0028/private-extension.ts'),
      code: 'export const shader = /* glsl */ `uniform float uAAbdominalPrivate; float privateS28(float x) { return x; }`;',
    });
  const code = new Map(sources.map((s) => [s.path, s.code]));
  const mangle = personShaderAbi(prepareGlslMangle(sources));
  const all = sources.map((s) => s.code).join('\n');
  const bindings = personBindingAbi(bindingNames(all), all);
  const transforms = {
    source: (_path: string, text: string) => text,
    productionTransforms: (path: string, text: string) =>
      packGlslTemplates(compactBindings(transformWithMangle(text, path, mangle, { compact: true }), bindings), path, root),
  };
  return Object.fromEntries(
    Object.entries(transforms).map(([mode, transform]) => {
      const shaders = loadShaderGraph(join(root, 'src/ultrasound/shaders/passes.glsl.ts'), code, transform);
      const specialize = loadShaderGraph(join(root, 'src/anatomy/gpu/personShader.ts'), code, transform)
        .personShader as typeof personShader;
      return [
        mode,
        Object.fromEntries(
          Object.entries(shaders)
            .filter(([name, value]) => /^(FRAG_\w+|VERT)$/.test(name) && typeof value === 'string')
            .map(([name, value]) => [
              name,
              {
                common: hash(value as string),
                s0028: hash(specialize(value as string, { person: 's0028', bundle: S0028_BUNDLE })),
              },
            ]),
        ),
      ];
    }),
  );
}

const MODES = ['source', 'productionTransforms'] as const;
let current: ReturnType<typeof programs> | undefined;
/** Los 39 programas ensamblados una sola vez por archivo: cada ensamblado tarda varios segundos. */
const now = () => (current ??= programs());

it('los 39 programas de s0028, fuente y transformados, son los de la foto vigente (decisión 414)', () => {
  expect(abi.base).toMatch(/^[0-9a-f]{40}$/);
  const result = now();
  const photo = Object.fromEntries(
    MODES.map((mode) => [mode, Object.fromEntries(Object.entries(result[mode]).map(([name, value]) => [name, value.s0028]))]),
  );
  // Mantenimiento, tras un cambio DELIBERADO de GLSL: `VEXUS_UPDATE_SHADER_HASHES=1 npx vitest run
  // src/validation/personShaders.test.ts` reescribe la foto. Su diff en la PR dice qué programas cambiaron. Procedimiento completo:
  // docs/engineering/cambio-glsl.md.
  if (process.env.VEXUS_UPDATE_SHADER_HASHES) {
    writeFileSync(join(root, 'src/validation/fixtures/shader-hashes.json'), JSON.stringify(photo, null, 2) + '\n');
    Object.assign(pinned, photo);
  }
  for (const mode of MODES) expect(Object.keys(photo[mode])).toHaveLength(39);
  expect(photo).toEqual(pinned);
});

it('la especialización de s0028 se aplica: los programas que clasifican difieren de la fuente común, y el resto no', () => {
  // Con dientes: si dejara de aplicarse (o se aplicara a todo), la foto anterior seguiría «pasando» tras una actualización a ciegas.
  // 25 programas llevan la anatomía, las dos miradas A especializan la apertura y la pasada D, la política de trayectos (586).
  const { source } = now();
  const specialized = Object.values(source).filter((p) => p.common !== p.s0028).length;
  expect(specialized).toBe(28);
  for (const name of ['FRAG_TRANSMISSION', 'FRAG_TRANSMISSION_STEERED']) {
    expect(source[name].s0028, name).not.toBe(source[name].common);
  }
  expect(source.VERT.common).toBe(source.VERT.s0028);
});

it('un uniform/símbolo privado nuevo no altera ningún programa', () => {
  expect(programs(true)).toEqual(now());
});
