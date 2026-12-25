/**
 * Poda de las ramas hepáticas de s0028 (`branchPruning`, decisión 560): la cadena con la que `buildHepaticBranches` da, sin mirar
 * la cápsula, el mismo árbol que daría mirándola.
 *
 *   node --import tsx tools/anatomy/s0028-branch-pruning.ts
 *
 * La vigente salió del hígado de la decisión 539 (los recursos de c91694b3). Solo se repite para volver a sortear el árbol: cambia de sitio
 * casi todas las ramas a partir de la primera distinta.
 */
import { AnatomyScene } from '../../src/anatomy/scene';
import { NORMAL_ADULT } from '../../src/cases';
import { loadS0028 } from './s0028Windows';

const person = loadS0028().scene.person;
const treeWith = (branchPruning: string) => {
  const scene = new AnatomyScene(NORMAL_ADULT, undefined, { ...person, cpu: { ...person.cpu, branchPruning } });
  return JSON.stringify(scene.vessels.map((v) => v.tube.nodes));
};
const wanted = treeWith('');
let pruning = '';
for (;;) {
  // Una letra sobrante no cambia nada: la cadena está completa cuando todas valen.
  const fit = [...'x01234567-'].filter((mark) => treeWith(pruning + mark) === wanted);
  if (fit.length === 10) break;
  if (!fit.length) throw new Error(`Ninguna letra reproduce el árbol tras «${pruning}»`);
  pruning += fit.at(-1);
}
console.log(pruning);
