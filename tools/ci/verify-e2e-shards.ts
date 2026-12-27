/** Collection only: every native test-list of both tiers is recollected and compared by exact spec/project ID. */
import { writePlan } from './e2ePlanIO';
import { GRADAS, gradaActual } from './grada';
// La grada de esta ejecución, la última: su plan es el que queda escrito.
const actual = gradaActual();
for (const grada of [...GRADAS.filter((g) => g !== actual), actual]) writePlan(undefined, grada);
