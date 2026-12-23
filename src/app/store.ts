import type { CaseId } from '../cases';
import type { ImagingMode } from './equipment';
/**
 * Almacén de estado de la aplicación (solo UI): modo de imagen, pestaña de la
 * consola, congelación, docente, navegador. El núcleo de simulación no depende
 * de él; la UI se suscribe y reacciona. Observable tipado sin dependencias.
 */
export type { ImagingMode } from './equipment';
export type PanelTab = 'adquirir' | 'doppler' | 'medir' | 'docente';
export type MeasureTool = 'none' | 'caliper' | 'mmode';

export interface AppState {
  mode: ImagingMode;
  tab: PanelTab;
  frozen: boolean;
  debug: boolean;
  audio: boolean;
  caseId: CaseId;
  torso: boolean;
  /** El cajón de ajustes está abierto. */
  settings: boolean;
  tool: MeasureTool;
}

type Listener = (state: AppState, prev: AppState) => void;

export class Store {
  private state: AppState;
  private listeners = new Set<Listener>();

  constructor(
    initial: AppState,
    /** Un oyente que lanza no corta a los demás: su error se entrega aquí. */
    private readonly onListenerError: (e: unknown) => void = () => undefined,
  ) {
    this.state = initial;
  }

  get(): AppState {
    return this.state;
  }

  set(patch: Partial<AppState>): void {
    const prev = this.state;
    const next = { ...prev, ...patch };
    // el calibrador marca sobre la imagen o la franja de su modo: al cambiarlo se desarma
    if (next.mode !== prev.mode) next.tool = patch.tool ?? 'none';
    let changed = false;
    for (const k of Object.keys(patch) as (keyof AppState)[]) {
      if (prev[k] !== next[k]) changed = true;
    }
    if (!changed) return;
    this.state = next;
    for (const l of this.listeners) {
      try {
        l(next, prev);
      } catch (e) {
        this.onListenerError(e);
      }
    }
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}
