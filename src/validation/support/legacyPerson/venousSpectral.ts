import type { AnatomyQuery } from '../../../anatomy/query';
import {
  VenousSpectralAcquisition as CoreAcquisition,
  type HepaticSpectralWindow,
  type RenalSpectralWindow,
} from '../../../app/venousSpectral';
import type { PatientState } from '../../../physiology/patientState';
import type { PhysiologySample } from '../../../physiology/engine';
import type { BModeSettings } from '../../../ultrasound/renderer';
import { startPointsFor } from './startPoints';
export * from '../../../app/venousSpectral';

/** La adquisición del producto con las ventanas de la escena de la prueba; la procedural conserva sus barridos de 2° (276). */
export class VenousSpectralAcquisition extends CoreAcquisition {
  constructor(
    anatomy: AnatomyQuery,
    sample: PhysiologySample,
    seed: number,
    patient: PatientState,
    settings: Pick<BModeSettings, 'focusMm'>,
    renalWindow: RenalSpectralWindow = 'venous',
    hepaticWindow: HepaticSpectralWindow = 'standard',
    onlyWindow?: number,
  ) {
    const sweep = Math.PI / 90,
      { identity } = anatomy.scene;
    const points = startPointsFor(identity).map((sp) => {
      if (identity.person === 's0028') return sp;
      if (sp.id === 'renal' && renalWindow === 'paired') return { ...sp, tilt: (sp.tilt ?? 0) - sweep };
      // El producto abanica hacia el lado contrario: aquí se compensa.
      if (sp.id === 'intercostal' && hepaticWindow === 'tilted') return { ...sp, tilt: (sp.tilt ?? 0) + 2 * sweep };
      return sp;
    });
    super(anatomy, sample, seed, patient, settings, renalWindow, hepaticWindow, onlyWindow, points);
  }
}
