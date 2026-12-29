import type { CaseId } from './index';

/**
 * Viñeta de cada caso (decisión 82): lo que el operador sabe antes de medir (historia, ventilador, presión vesical,
 * ECG), sin nombrar el diagnóstico ni el grado. La ve también el alumno, en la pestaña Resultado, así que viaja en el chunk
 * principal; los confusores reales y la explicación de la trampa van aparte, en `teaching.ts`, que solo carga la
 * pestaña Docente. Fuera del `PatientState`, que es la verdad latente del motor. `blindMode.test.ts` exige que ninguna
 * delate el grado, la congestión, la trampa o la PAD.
 */
export const CASE_VIGNETTES: Readonly<Record<CaseId, string>> = {
  'normal-adult':
    'Varón, 30 años · ECG sinusal\nRespira espontáneamente.\nVoluntario en un taller de ecografía. Sin antecedentes ni medicación.',
  'severe-congestion':
    'Mujer, 72 años · ECG sinusal\nRespira espontáneamente.\nDisnea progresiva, edemas en piernas y oliguria desde hace dos semanas. Creatinina en ascenso desde el ingreso.',
  'af-moderate-congestion':
    'Varón, 68 años · ECG con fibrilación auricular a unos 95 lpm\nRespira espontáneamente.\nUna semana de palpitaciones y disnea.',
  'refractory-right-heart-failure':
    'Varón, 66 años · ECG sinusal\nRespira espontáneamente.\nTercer ingreso del año. Disnea en reposo, edemas hasta los muslos e ictericia leve.\nIT masiva por cable de marcapasos · VD muy dilatado. Creatinina al doble en una semana pese a furosemida en perfusión.',
  'abdominal-hypertension':
    'Varón, 64 años · ECG sinusal\nRespira espontáneamente.\nDía 2 tras laparotomía urgente por obstrucción intestinal. Abdomen tenso y distendido. Oliguria. Presión vesical 16 mmHg.\nHipertensión pulmonar con disfunción del VD e IT.',
  'tricuspid-regurgitation':
    'Varón, 59 años · ECG sinusal\nRespira espontáneamente.\nControl por IT grave. Eco del mes pasado con FEVI conservada. Asintomático, sin edemas. Peso estable con su diurético habitual.',
  'mechanical-ventilation':
    'Mujer, 52 años · ECG sinusal\nUCI · Intubada y sedada · ventilación controlada por volumen.\nNeumonía grave. PEEP 12 cmH₂O y frecuencia 16/min. Balance hídrico neutro en las últimas 48 h.',
  'cirrhosis-pulmonary-hypertension':
    'Varón, 61 años · ECG sinusal\nRespira espontáneamente.\nIngreso por disnea y edemas en piernas. Cirrosis alcohólica y varices esofágicas ligadas. La ascitis está controlada con diuréticos.\nEco reciente con hipertensión pulmonar y VD dilatado.',
};
