import { prfFromNyquistCms } from '../core/units';
import { TGC_BANDS } from '../ultrasound/tgcBands';
import { windowPwPrfHz } from './dopplerScale';
import type { EquipmentCommand } from './equipment';
import { portalPreset } from './portalPreset';
import { renalPreset } from './renalPreset';
import type { StartPoint } from './startPoints';

// Profundidad de exploración por plano (597), sin mover el foco ni la caja de Color del órgano (542).
type Framing = readonly [depthMm: number, focusMm: number, territory?: 'portal' | 'renal', box?: readonly number[]];
const FRAMING: Record<StartPoint['id'], Framing> = {
  subxiphoid: [180, 85],
  epigastric: [195, 115],
  flank: [205, 120],
  intercostal: [200, 125],
  subcostal: [185, 85, undefined, [-0.14, 0.34, 46, 112]],
  portal: [185, 100, 'portal', [-0.28, 0.12, 55, 115]],
  portalTrunk: [180, 130, 'portal'],
  portalSubcostal: [190, 100, 'portal'],
  renal: [180, 90, 'renal', [-0.42, 0.22, 58, 120]],
  hepatorenal: [185, 90, 'renal', [-0.18, 0.46, 57, 113]],
  splenorenal: [180, 90, 'renal', [-0.34, 0.24, 63, 116]],
  aortaSagittal: [190, 90],
  heart4c: [195, 100],
};

/** Explicit starting equipment per window, independent of case/diagnosis and prior window.
 * Applied at startup and on card selection. Mode switches and free probe motion preserve manual settings.
 * Cursor starts at a neutral point, shallower than the veins (at 90 mm it grazed the portal wall: decision 555); no vessel is selected. Harmonic preference is retained.
 * Requested scales remain subject to the physical B/Color/PW acquisition schedule.
 */
export function windowPreset(id: StartPoint['id'], f0Hz: number): readonly EquipmentCommand[] {
  const [depthMm, focusMm, territory, box] = FRAMING[id];
  const commands: EquipmentCommand[] = [
    {
      type: 'bmode',
      patch: {
        depthMm: 180,
        focusMm: 90,
        gainDb: 0,
        dynamicRangeDb: 70,
        tgcDb: Array<number>(TGC_BANDS).fill(0),
        persistence: 0.35,
        compound: true,
      },
    },
    {
      type: 'color',
      patch: {
        theta0: -0.25,
        theta1: 0.25,
        r0: 60,
        r1: 120,
        // La misma escala inicial en Color y tríplex para las suprahepáticas (607).
        prfHz: id === 'intercostal' || id === 'subcostal' ? windowPwPrfHz(f0Hz) : prfFromNyquistCms(30, f0Hz),
        wallFilterHz: 50,
        gainDb: 6,
        invert: false,
        ensemble: 8,
      },
    },
    {
      type: 'pw',
      patch: {
        theta: 0,
        depthMm: 40,
        gateMm: 4,
        scaleAuto: true,
        prfHz: windowPwPrfHz(f0Hz),
        wallFilterHz: 20,
        gainDb: 0,
        sweepMmS: 50,
        baselineShift: 0,
        baselineAuto: true,
        angleCorrection: 0,
        invert: false,
      },
    },
  ];
  if (territory === 'portal') commands.push(...portalPreset(f0Hz, id === 'portalTrunk', id === 'portalSubcostal'));
  if (territory === 'renal') commands.push(...renalPreset(f0Hz));
  commands.push({ type: 'bmode', patch: { depthMm, focusMm } });
  if (box) commands.push({ type: 'color', patch: { theta0: box[0], theta1: box[1], r0: box[2], r1: box[3] } });
  return commands;
}
