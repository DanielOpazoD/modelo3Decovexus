import type { VexusContext } from '../vexus/classification';
import type { CaseId } from './index';

/**
 * Lo que solo ve el docente de cada caso (decisión 82): los confusores reales (`context`) y por qué el caso engaña (`trap`; `null` en los casos de referencia). Fuera del
 * `PatientState` y de la viñeta: este módulo solo lo importa `app/teacherNotes.ts`, que solo importa la pestaña Docente,
 * cargada en su propio chunk en modo docente, así que el JS que descarga el alumno no lleva ni las trampas ni los
 * confusores reales (`codeSplitting.test.ts`; el nombre del caso y su `PatientState` sí van en él: `blind-mode-screen-only`). `cases.test.ts` exige la coherencia con la fisiología (la FA con el ritmo, la ventilación
 * con el modo, la presión intraabdominal ≥ 12 mmHg y la cirrosis con la resistencia intrahepática).
 */
export type CaseTeaching = {
  context: VexusContext;
  mechanism: string;
  question: string;
} & ({ trap: string } | { trap: null; reference: string });

export const CASE_TEACHING: Readonly<Record<CaseId, CaseTeaching>> = {
  'normal-adult': {
    context: {},
    mechanism: 'La inspiración espontánea estrecha la cava.',
    question: '¿En qué momento medirías su diámetro máximo?',
    trap: null,
    reference:
      'Sigue la VCI en eje largo durante un ciclo. Comprueba que mantienes el mismo tramo y que los puntos tocan paredes opuestas.',
  },
  'severe-congestion': {
    context: {},
    mechanism: 'La presión auricular elevada se transmite a las venas abdominales.',
    question: '¿Qué territorios muestran cambios graves?',
    trap: null,
    reference: 'Comprueba la cava y compara la onda S suprahepática, la pulsatilidad portal y la continuidad del flujo venoso renal.',
  },
  'af-moderate-congestion': {
    context: { atrialFibrillation: true },
    mechanism: 'La FA elimina la onda A y hace variar los intervalos RR.',
    question: '¿Qué cambia al comparar varios latidos?',
    trap: null,
    reference:
      'Compara varios ciclos con el ECG. La pérdida de contracción auricular puede amortiguar la onda S. Un solo latido puede engañar.',
  },
  'refractory-right-heart-failure': {
    context: {},
    mechanism: 'La IT masiva puede invertir el flujo portal en sístole.',
    question: '¿Cómo explicarías una pulsatilidad superior al 100 %?',
    trap: null,
    reference:
      'Si el flujo se invierte, el mínimo es negativo y la diferencia entre máximo y mínimo supera el máximo. Descarta plegado y comprueba la dirección del flujo.',
  },
  'abdominal-hypertension': {
    context: { raisedIntraAbdominalPressure: true },
    mechanism: 'La presión abdominal comprime la cava pese a la presión auricular elevada.',
    question: '¿Por qué una cava pequeña no descarta congestión?',
    trap:
      'VCI comprimida: el cálculo literal de grado 0 no cierra la interpretación. ' +
      'La PIA (presión vesical de 16 mmHg) supera la PAD media (13–14). La VCI colapsable mide 14–16 mm (≈ 11 en imagen). ' +
      'La VSH desemboca bajo el diafragma, por encima de la compresión. La IT funcional invierte la S, que aislada no prueba congestión. ' +
      'Si la D se pliega al estrecharse la VSH, sube la escala PW. En apnea espiratoria, PF 24–26 % y flujo renal continuo. ' +
      'El modelo atenúa las ondas sin comprimir el riñón ni su vena. Con los tres Doppler del caso inicial, el proyecto estima un grado de 0–2. ' +
      'Contrástalo con la oliguria y la disfunción del VD.',
  },
  'tricuspid-regurgitation': {
    context: {},
    mechanism: 'La IT puede invertir la onda S con una PAD media casi normal.',
    question: '¿Qué aportan la porta y la vena renal?',
    trap:
      'VExUS 2 con discordancia entre territorios. La IT invierte la S hepática con PAD media de 8–9 mmHg en este modelo. ' +
      'La VCI es de ≈ 26 mm (≈ 21 en la imagen: la sonda la aplana), la porta es leve (≈ 35–42 %) y el riñón continuo. La PAD media no describe por sí sola ' +
      'la exposición venosa pulsátil: no superar un corte de una cohorte no demuestra ausencia de congestión. ' +
      'Conserva el hallazgo hepático y relaciónalo con las otras venas y la clínica (sin edemas, peso estable). ' +
      'El grado no demuestra lesión renal ni prescribe tratamiento.',
  },
  'mechanical-ventilation': {
    context: { positivePressureVentilation: true },
    mechanism: 'La presión positiva puede dilatar la cava y reducir su variación respiratoria.',
    question: '¿Qué cambia si mides en pausa espiratoria?',
    trap:
      'Grado 1: VCI dilatada sin patrones orgánicos graves en la referencia de este escenario. La presión positiva ' +
      'modifica la presión pleural, la PAD y la VCI; no permite descartar congestión ni inferir volemia por sí sola. ' +
      'La VCI es de ≈ 25 mm en pausa (≈ 22 en la imagen: la sonda la aplana) y 25–28 ventilando. Documenta las condiciones respiratorias ' +
      'y compara adquisiciones compatibles. En pausa espiratoria los tres Doppler de referencia son normales. ' +
      'Con el ventilador ciclando, la adquisición hepática puede ser no medible o producir una inversión espuria ' +
      '(limitación del simulador); revisa señal, ECG y calidad antes de interpretar.',
  },
  'cirrhosis-pulmonary-hypertension': {
    context: { cirrhosis: true },
    mechanism: 'La resistencia del hígado cirrótico atenúa la pulsatilidad portal.',
    question: '¿Qué hallazgos no explica la porta por sí sola?',
    trap:
      'La porta subestima la congestión. La resistencia intrahepática (gradiente portal ≈ 15 mmHg) amortigua la pulsatilidad. ' +
      'Con PAD media de 17–18 mmHg, la PF del motor es 32–35 % (leve). Sin cirrosis sería 69–76 %. En apnea, el alumno suele medir 34–42 %. ' +
      'La cirrosis puede aplanar la onda suprahepática, efecto ausente del modelo. La estimación docente excluye la porta y conserva ' +
      'la S invertida. Junto con el flujo renal monofásico, explica el grado 3 del caso inicial.',
  },
};
