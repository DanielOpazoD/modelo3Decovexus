import type { QualityIssue } from './measureQuality';

/** Señal que va y viene: la puerta no está sobre el vaso, o la respiración lo mueve. */
export const unsteady = (issue: QualityIssue | null): boolean =>
  issue === 'no-signal' || issue === 'intermittent' || issue === 'inconsistent';
