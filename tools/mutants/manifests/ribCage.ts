import type { MutantManifest } from '../manifest';

const mutant = (name: string, breaks: string, from: string, to: string, test: string) => ({
  name,
  origin: 'decisiones 561 y 562',
  breaks,
  from,
  to,
  tests: [`src/validation/${test}.test.ts`],
});

/** La parrilla costal rígida bajo la sonda (561). */
export const ribCage: MutantManifest = {
  module: 'src/anatomy/people/s0028/ribCage.ts',
  mutants: [
    mutant(
      'costillas-sin-nivelar',
      'La hoja conserva entera la inclinación del cuerpo.',
      'body - clamp(body, -level, level)',
      'body',
      'ribCage',
    ),
    mutant('tejido-aplastado', 'El tejido de encima de la costilla se aplasta sin límite.', 'KEEP = 0.55', 'KEEP = 0', 'ribCage'),
    mutant(
      'punta-flotante-sostiene',
      'La punta de una flotante sostiene la pared.',
      'ACROSS_MM = [5, 8.5,',
      'ACROSS_MM = [0, 1,',
      'ribCage',
    ),
    mutant('hoja-con-esquina', 'La pared pasa de la hoja a la piel en seco.', 'BEND_MM = 6', 'BEND_MM = 0', 'ribCage'),
    mutant(
      'cara-interna-con-escalon',
      'La cara interna, más honda a un lado de la costilla, no se acerca a la de entre costillas.',
      'if (!(over > 0 && most > 0)) return',
      'if (over < Infinity) return',
      'ribCage',
    ),
    mutant('costilla-que-cede', 'Al acercar la cara interna sube también la costilla.', 'D + give / squeeze]', 'D]', 'ribCage'),
  ],
};

/** Lo rígido, repartido entre líneas vecinas (562). */
export const rigid: MutantManifest = {
  module: 'src/anatomy/people/s0028/rigid.ts',
  mutants: [
    mutant(
      'rigido-por-linea',
      'Cada línea calcula lo suyo y la compresión salta.',
      'Math.exp(-0.5 * ((j - k) / RIGID_SMOOTH_NODES) ** 2)',
      'j === k ? 1 : 0',
      's0028RigidSector',
    ),
  ],
};
