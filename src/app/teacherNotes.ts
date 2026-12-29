import { isCaseId } from '../cases';
import { CASE_TEACHING, type CaseTeaching } from '../cases/teaching';
import { caseDisplayLabel } from './blindMode';

export type CaseTeacherNotes = CaseTeaching & { label: string };

/**
 * Notas del docente (decisión 82); `null` para el alumno o para un caso desconocido. Solo la importa la pestaña
 * Docente, que se carga en su propio chunk en modo docente: el JS del alumno no lleva los confusores reales ni las
 * trampas (`codeSplitting.test.ts`).
 */
export function caseTeacherNotes(caseId: string, teacher: boolean): CaseTeacherNotes | null {
  if (!teacher || !isCaseId(caseId)) return null;
  return { label: caseDisplayLabel(caseId, true), ...CASE_TEACHING[caseId] };
}
