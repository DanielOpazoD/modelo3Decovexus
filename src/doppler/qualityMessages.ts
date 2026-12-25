import type { MeasurementQuality } from './measureQuality';
import { unsteady } from './qualityIssue';
import { wrongVesselText } from './vesselIdentity';

const RENAL_IDENTITY_REASON = 'domina la arteria y no se identifica la vena con seguridad (en apnea, ajusta la puerta)';
const ALIASING_REASON = 'aliasing (sube la escala; en su tope, reduce la profundidad)';

/**
 * Texto para el alumno: qué pasó y cómo corregirlo. Si lo adquirido fue respirando (`breathed`), una señal inestable no acusa a la
 * puerta, que puede estar bien puesta (decisión 544).
 */
export function qualityText(
  q: Pick<MeasurementQuality, 'issue' | 'wrongVessel' | 'renalArterialDominance' | 'renalGateExit' | 'wallFilterLow'>,
  breathed = false,
): string {
  if (breathed && unsteady(q.issue)) return 'no medible: la respiración mueve el vaso (mide en apnea)';
  if (q.renalGateExit) return 'La vena salió de la puerta · recolócala y repite';
  if (!q.renalArterialDominance) return primaryQualityText(q);
  // Amplíe o espere solo después de localizar la vena. El plegado sigue siendo un obstáculo físico independiente.
  const identity = primaryQualityText({ issue: 'renal-identity' });
  return q.issue === 'aliasing' ? `${identity}. También hay ${ALIASING_REASON}` : identity;
}

function primaryQualityText(q: Pick<MeasurementQuality, 'issue' | 'wrongVessel' | 'wallFilterLow'>): string {
  switch (q.issue) {
    case null:
      return 'medible';
    case 'wrong-vessel':
      return q.wrongVessel
        ? wrongVesselText(q.wrongVessel.kind, q.wrongVessel.found)
        : 'no medible: vaso equivocado (en apnea, recoloca la puerta)';
    case 'renal-identity':
      return `no medible automáticamente: ${RENAL_IDENTITY_REASON}`;
    case 'no-signal':
      return 'no medible: no hay flujo en la puerta (¿está sobre el vaso?)';
    case 'intermittent':
      return 'no medible: señal irregular entre latidos (recoloca la puerta)';
    case 'inconsistent':
      return 'no medible: la onda cambia entre latidos (revisa la puerta)';
    case 'aliasing':
      return `no medible: ${ALIASING_REASON}`;
    case 'wall-filter':
      // con el filtro bajo el suelo lo fijan el margen y la rejilla de la FFT (`flowBandMinHz`): bajarlo no lo mueve
      return q.wallFilterLow
        ? 'no medible: el valle llega a la línea de base y la PF no se cuantifica (el filtro ya está bajo: repite la captura en apnea)'
        : 'no medible: el valle cae en el filtro de pared (baja el filtro de pared)';
    case 'few-beats':
      return 'no medible: pocos latidos (espere 4 latidos completos con la puerta quieta; si está congelada, reanude el PW)';
  }
}
