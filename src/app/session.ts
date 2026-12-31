import type { InstalledPerson } from '../anatomy/person';
import { findCase, isCaseId, type CaseId } from '../cases';
import { C_RECONSTRUCTION_MM_S } from '../core/units';
import { clonePatient, type PatientState } from '../physiology/patientState';
import { EquipmentController } from './equipment';
import { errorLog } from './errorLog';
import { Simulator, defaultEquipment } from './simulator';

/**
 * Sesión de simulación (Fase 1): dueña del `Simulator` vivo y del estado del equipo, que
 * sobrevive a los cambios de caso. El cambio de caso es transaccional: el simulador nuevo
 * se construye antes de tocar nada; si falla, sigue el anterior y se devuelve el error. El
 * renderizador (programas GLSL compilados) pasa al simulador nuevo con su escena.
 */
type Listener = (next: Simulator, prev: Simulator) => void;

export class SimulationSession {
  private current: Simulator;
  readonly equipment: EquipmentController;
  private listeners = new Set<Listener>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    firstCase: CaseId,
    private readonly person: InstalledPerson,
    /** La e2e física (`?e2e=1`) se calibró en apnea espiratoria; el usuario encuentra al paciente respirando (decisión 535). */
    private readonly held = false,
  ) {
    this.current = new Simulator(this.patient(firstCase), canvas, undefined, undefined, person);
    this.equipment = new EquipmentController(defaultEquipment(), {
      halfSectorRad: this.current.transducer.halfSector,
      cMmS: C_RECONSTRUCTION_MM_S,
    });
    this.current.equipment = this.equipment.state;
    this.equipment.subscribe((next) => {
      this.current.equipment = next;
    });
  }

  get sim(): Simulator {
    return this.current;
  }

  /** Cambia de caso; devuelve el error si no se pudo (el caso anterior sigue activo). */
  loadCase(id: CaseId): unknown {
    if (this.current.patient.id === id) return null;
    return this.rebuild(id);
  }

  /**
   * «Reiniciar paciente» (decisión 79): vuelve a cargar el caso actual desde su definición, sin las intervenciones
   * ni la apnea pedida (vuelve a respirar); la sonda y el equipo se conservan, como en un cambio de caso.
   */
  reloadCase(offset?: number): unknown {
    const id = this.current.patient.id;
    return isCaseId(id) ? this.rebuild(id, offset) : new Error(`caso desconocido: ${id}`);
  }

  private patient(id: CaseId): PatientState {
    const patient = clonePatient(findCase(id));
    if (this.held) patient.respiratoryPattern = 'apnea-expiratory';
    return patient;
  }

  private rebuild(id: CaseId, offset = this.current.patient.habitus.wallOffsetMm ?? 0): unknown {
    const prev = this.current;
    let next: Simulator;
    try {
      const patient = this.patient(id);
      if (![0, -4, 4].includes(offset)) throw new Error('Biotipo desconocido');
      if (offset) patient.habitus.wallOffsetMm = offset;
      next = new Simulator(patient, this.canvas, prev.audio, prev.renderer, this.person);
    } catch (e) {
      errorLog.report('caso', e);
      // si llegó a cambiarse la escena del renderizador compartido, vuelve a la del caso anterior; su imagen ya se borró
      if (prev.renderer.scene !== prev.scene) {
        try {
          prev.renderer.setScene(prev.scene);
        } catch (e2) {
          errorLog.report('caso', e2);
        }
        prev.beginAcquisitionEpoch();
      }
      return e;
    }
    next.setPose(prev.pose);
    next.equipment = this.equipment.state;
    next.frozen = prev.frozen;
    this.current = next;
    prev.dispose({ keepRenderer: true });
    // serie nueva: congelada, ningún calibre se apoya en la imagen del paciente anterior hasta el primer cuadro propio
    next.beginAcquisitionEpoch();
    for (const l of this.listeners) l(next, prev);
    return null;
  }

  onSimulatorChanged(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}
