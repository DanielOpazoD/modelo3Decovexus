import type { InstalledPerson } from './person';
/** La única anatomía es s0028 (decisión 565). Su arista diferida la audita el grafo del build. */
export async function loadPerson(signal: AbortSignal): Promise<InstalledPerson> {
  signal.throwIfAborted();
  const installed = await (await import('./people/s0028/runtime')).loadPerson(signal);
  signal.throwIfAborted();
  return installed;
}
