/**
 * Clasificación VExUS C (Beaubien-Souligny 2020) tal como la operativiza la
 * base de conocimiento A.1:
 *
 *   VCI < 20 mm → grado 0.
 *   VCI ≥ 20 mm → contar patrones GRAVES: 0 → 1; 1 → 2; ≥2 → 3.
 *   Porta: PF < 30 % normal; 30 ≤ PF < 50 leve; PF ≥ 50 grave (50 inclusivo).
 *   Suprahepática: S > D normal; S < D (S anterógrada) leve; S retrógrada grave.
 *   Renal: continuo normal; discontinuo S+D leve; solo diastólico grave.
 *
 * Reglas de incertidumbre ([EXTRAPOLACIÓN PROPIA] de la base): si falta un
 * territorio se devuelve el intervalo de grados compatible y estado
 * «incompleto». PF no se limita a 100 %. Una porta globalmente hepatófuga
 * hace inaplicable PF. S = D se registra como frontera y se incluye en «leve».
 *
 * Esta función SOLO recibe observables. No conoce el PatientState. El contexto clínico que el operador conoce (historia,
 * ECG, ventilador: `VexusContext`) puede volver poco fiable un hallazgo o la puerta de la VCI; entonces el territorio
 * cuenta como no evaluado para el intervalo de grados y el resultado lleva el aviso con su motivo. Solo deja de contar el
 * hallazgo que el confusor puede falsear, según hacia dónde sesga (`Discount`): el riñón normal de una ERC o la porta
 * normal de un deportista siguen contando, y la S invertida de un cirrótico también (decisión 82, revisión de la
 * literatura de VExUS del 26-09-2026).
 */
export type HepaticPattern = 'normal' | 'mild' | 'severe' | 'indeterminate' | 'not-assessed';
export type RenalPattern =
  'continuous' | 'biphasic' | 'monophasic' | 'systolic-only' | 'indeterminate' | 'reversal-out-of-scheme' | 'not-assessed';
export type PortalClass = 'normal' | 'mild' | 'severe' | 'invalid-input' | 'not-applicable' | 'not-assessed';

export interface VexusInputs {
  ivcMaxDiameterMm: number | null;
  hepatic: HepaticPattern;
  /** Fracción de pulsatilidad portal en %, null si no evaluada, NaN si no aplicable. */
  portalPulsatilityFraction: number | null;
  renal: RenalPattern;
}

export interface VexusResult {
  /** Grado único si se puede determinar; null si no. */
  grade: 0 | 1 | 2 | 3 | null;
  gradeRange: [number, number] | null;
  status: 'complete' | 'incomplete' | 'ivc-not-assessed' | 'invalid-input';
  ivcDilated: boolean | null;
  portalClass: PortalClass;
  hepaticClass: HepaticPattern;
  renalClass: RenalPattern;
  severeCount: number;
  missingCount: number;
  /** PF próxima al umbral (±1 punto) — la base pide señalarlo, no redondear en silencio. */
  portalNearThreshold: boolean;
  /**
   * VCI a ±2 mm del umbral de 20 mm: la literatura no unifica el corte (>2 frente a ≥2 cm; 2,1 cm en la tabla de la
   * ASE; 1,7 cm en talla pequeña) y 2 mm es el error típico de colocar los calibradores.
   */
  ivcNearThreshold: boolean;
  /** Avisos de fiabilidad por el contexto clínico, con el territorio y el motivo. */
  warnings: ReliabilityWarning[];
  inputIssues: { territory: 'ivc' | 'portal'; reason: string }[];
}

/** Territorios del VExUS: la puerta de la VCI y las tres venas. */
export type Territory = 'ivc' | 'hepatic' | 'portal' | 'renal';

/**
 * Qué hallazgo de un territorio deja de contar para el grado, según hacia dónde sesga el confusor: `severe`, solo el
 * grave (el confusor da falsos positivos: la ERC con el riñón, el deportista con la porta; el hallazgo normal sigue
 * siendo fiable); `not-severe`, solo el que no es grave (el confusor puede ocultar la congestión: la cirrosis aplana la
 * suprahepática, pero no invierte la S); `any`, cualquiera (la cirrosis con la porta, que puede errar en los dos
 * sentidos).
 */
export type Discount = 'severe' | 'not-severe' | 'any';

/**
 * Aviso de fiabilidad por el contexto. `discounts`: qué hallazgos del territorio puede quitar el confusor (sin él, solo
 * avisa). `excluded`: que quitó el hallazgo medido y el territorio cuenta como no evaluado para el intervalo de grados;
 * solo lo decide `classifyVexusC`, con el hallazgo (`contextWarnings`, sin hallazgos, lo deja en `false`).
 */
export interface ReliabilityWarning {
  territory: Territory;
  reason: string;
  excluded: boolean;
  discounts?: Discount;
}

/**
 * Contexto clínico que el operador conoce y que la literatura de VExUS señala como confusor. Todos opcionales: sin
 * contexto, la clasificación es la de siempre.
 */
export interface VexusContext {
  /** Enfermedad renal crónica avanzada o en diálisis: el Doppler intrarrenal puede alterarse sin congestión. */
  advancedCkd?: boolean;
  /** Cirrosis o hipertensión portal: la porta deja de seguir a la PAD y la suprahepática se aplana. */
  cirrhosis?: boolean;
  /** Sin ECG simultáneo: S y D se rotulan mal. */
  noEcg?: boolean;
  /** Fibrilación auricular: la onda S se reduce sin congestión. */
  atrialFibrillation?: boolean;
  /** Ventilación con presión positiva: interpretar la VCI con el contexto respiratorio, sin descartar el grado. */
  positivePressureVentilation?: boolean;
  /** Presión intraabdominal elevada o ascitis a tensión: la VCI puede ser pequeña con la PAD alta (grado 0 falso). */
  raisedIntraAbdominalPressure?: boolean;
  /** Deportista: la porta puede ser pulsátil en reposo y la VCI grande sin congestión. */
  athlete?: boolean;
}

/**
 * Avisos por contexto [LITERATURA, revisión del 26-09-2026: Koratala 2022 y 2026; Leyba 2026; Martin 2025; Kidney360
 * 2022; Clin Kidney J 2024; Med Clin N Am 2025]. Pueden quitar un hallazgo (`discounts`, ver `Discount`) la ERC
 * avanzada (el riñón grave), la cirrosis (la porta siempre; la suprahepática si no está invertida) y el deportista (la
 * porta grave); la FA, la falta de ECG, la ventilación y la VCI del deportista solo avisan. La presión intraabdominal
 * alta se trata aparte: una VCI < 20 mm no cierra en grado 0.
 */
export function contextWarnings(ctx: VexusContext = {}): ReliabilityWarning[] {
  const w: ReliabilityWarning[] = [];
  const discount = (territory: Territory, reason: string, discounts: Discount) => w.push({ territory, reason, excluded: false, discounts });
  const warn = (territory: Territory, reason: string) => w.push({ territory, reason, excluded: false });
  if (ctx.advancedCkd)
    discount('renal', 'ERC avanzada o diálisis: el patrón intrarrenal puede ser bifásico o monofásico sin congestión', 'severe');
  if (ctx.cirrhosis) {
    discount('portal', 'cirrosis: la pulsatilidad portal no sigue a la PAD', 'any');
    discount('hepatic', 'cirrosis: el parénquima rígido aplana la onda suprahepática y puede ocultar la congestión', 'not-severe');
  }
  if (ctx.athlete) {
    discount('portal', 'deportista: la porta puede ser pulsátil en reposo sin congestión', 'severe');
    warn('ivc', 'deportista: la VCI puede estar dilatada sin PAD alta');
  }
  if (ctx.noEcg) warn('hepatic', 'sin ECG: S y D se rotulan sin referencia');
  if (ctx.atrialFibrillation) warn('hepatic', 'fibrilación auricular: la onda S se reduce sin congestión');
  // Rola et al. 2024, doi:10.1186/s13089-024-00395-0: la ventilación/PEEP no descarta un VExUS elevado.
  if (ctx.positivePressureVentilation) warn('ivc', 'presión positiva: puede alterar la VCI; no descarta congestión ni mide volemia');
  if (ctx.raisedIntraAbdominalPressure) warn('ivc', 'presión intraabdominal alta: la VCI puede ser pequeña con la PAD alta');
  return w;
}

/** Media distancia al umbral de la VCI dentro de la cual se avisa (mm). */
export const IVC_NEAR_THRESHOLD_MM = 2;

export const IVC_THRESHOLD_MM = 20;
export const PF_MILD = 30;
export const PF_SEVERE = 50;

export function classifyPortal(pf: number | null): PortalClass {
  if (pf === null) return 'not-assessed';
  if (Number.isNaN(pf)) return 'not-applicable';
  if (!Number.isFinite(pf) || pf < 0) return 'invalid-input';
  if (pf < PF_MILD) return 'normal';
  if (pf < PF_SEVERE) return 'mild';
  return 'severe';
}

export function classifyVexusC(input: VexusInputs, ctx: VexusContext = {}): VexusResult {
  const portalClass = classifyPortal(input.portalPulsatilityFraction);
  const hepaticClass = input.hepatic;
  const renalClass = input.renal;
  const pf = input.portalPulsatilityFraction;
  const portalNearThreshold = pf !== null && Number.isFinite(pf) && (Math.abs(pf - PF_MILD) <= 1 || Math.abs(pf - PF_SEVERE) <= 1);
  const ivc = input.ivcMaxDiameterMm;
  const inputIssues: VexusResult['inputIssues'] = [];
  if (ivc !== null && !Number.isNaN(ivc) && (!Number.isFinite(ivc) || ivc <= 0))
    inputIssues.push({ territory: 'ivc', reason: 'el diámetro debe ser finito y mayor que cero' });
  if (portalClass === 'invalid-input') inputIssues.push({ territory: 'portal', reason: 'la PF debe ser finita y no negativa' });
  const ivcNearThreshold = ivc !== null && Number.isFinite(ivc) && Math.abs(ivc - IVC_THRESHOLD_MM) <= IVC_NEAR_THRESHOLD_MM;
  // cada confusor quita solo el hallazgo que puede falsear (`Discount`); un territorio sin medir ya cuenta como no
  // evaluado, y la VCI nunca se quita (la presión intraabdominal abre el intervalo más abajo)
  const assessed = {
    hepatic: hepaticClass === 'normal' || hepaticClass === 'mild' || hepaticClass === 'severe',
    portal: portalClass === 'normal' || portalClass === 'mild' || portalClass === 'severe',
    renal: renalClass === 'continuous' || renalClass === 'biphasic' || renalClass === 'monophasic',
  };
  const severe = { hepatic: hepaticClass === 'severe', portal: portalClass === 'severe', renal: renalClass === 'monophasic' };
  const discounted = (w: ReliabilityWarning): boolean => {
    if (!w.discounts || w.territory === 'ivc' || !assessed[w.territory]) return false;
    return w.discounts === 'any' || (w.discounts === 'severe') === severe[w.territory];
  };
  const warnings = contextWarnings(ctx).map((w) => ({ ...w, excluded: discounted(w) }));
  const excluded = new Set(warnings.filter((w) => w.excluded).map((w) => w.territory));

  // un hallazgo que el contexto quita cuenta como no evaluado para el intervalo (su clase se sigue informando)
  let severeCount = 0;
  let missingCount = 0;
  for (const territory of ['hepatic', 'portal', 'renal'] as const) {
    if (excluded.has(territory) || !assessed[territory]) missingCount++;
    else if (severe[territory]) severeCount++;
  }

  const base = {
    portalClass,
    hepaticClass,
    renalClass,
    severeCount,
    missingCount,
    portalNearThreshold,
    ivcNearThreshold,
    warnings,
    inputIssues,
  };

  if (inputIssues.length) return { grade: null, gradeRange: null, status: 'invalid-input', ivcDilated: null, ...base };

  if (ivc === null || !Number.isFinite(ivc)) {
    return { grade: null, gradeRange: null, status: 'ivc-not-assessed', ivcDilated: null, ...base };
  }
  const dilated = ivc >= IVC_THRESHOLD_MM;
  const gradeFromSevere = (n: number): 1 | 2 | 3 => (n === 0 ? 1 : n === 1 ? 2 : 3);
  const lo = gradeFromSevere(severeCount);
  const hi = gradeFromSevere(Math.min(3, severeCount + missingCount));
  if (!dilated) {
    // con la presión intraabdominal alta una VCI pequeña no descarta la congestión: el intervalo va de 0 al grado que
    // darían las venas con la VCI dilatada
    if (ctx.raisedIntraAbdominalPressure) return { grade: null, gradeRange: [0, hi], status: 'incomplete', ivcDilated: false, ...base };
    return { grade: 0, gradeRange: [0, 0], status: 'complete', ivcDilated: false, ...base };
  }
  if (lo === hi) {
    return { grade: lo, gradeRange: [lo, hi], status: missingCount ? 'incomplete' : 'complete', ivcDilated: true, ...base };
  }
  return { grade: null, gradeRange: [lo, hi], status: 'incomplete', ivcDilated: true, ...base };
}

/**
 * VExUS modificado sin riñón (mVExUS; Martin 2025, Ultrasound J): la VCI, la suprahepática y la porta. Con la VCI ≥ 20 mm,
 * 0 patrones graves → 1, 1 → 2, 2 → 3. Frente a la PAD > 12 mmHg: AUC 0,85 (tradicional 0,87) y concordancia κ 0,85.
 * Útil sin ventana renal o con el territorio renal poco fiable.
 */
export function classifyModifiedVexus(input: Omit<VexusInputs, 'renal'>, ctx: VexusContext = {}): VexusResult {
  // el riñón no forma parte de mVExUS: se pasa como neutro (ni grave ni ausente) y se informa como no evaluado
  const r = classifyVexusC({ ...input, renal: 'continuous' }, { ...ctx, advancedCkd: false });
  return { ...r, renalClass: 'not-assessed' };
}

/** Fracción de pulsatilidad portal (%) sin recorte: puede superar 100 si Vmín < 0. */
export function portalPulsatilityFraction(vMax: number, vMin: number): number {
  if (!(vMax > 0) || !Number.isFinite(vMax) || !Number.isFinite(vMin) || vMin > vMax) return Number.NaN;
  return (100 * (vMax - vMin)) / vMax;
}

/**
 * Suelo de la interrupción renal en la verdad fisiológica (cm/s de envolvente): lo más alto que puede estar un valle para que la
 * medición lo lea como pausa con el ajuste con que se abre el PW renal (±40 cm/s y filtro a 20 Hz), el suelo de su envolvente más
 * medio bin, 71 Hz (decisiones 447 y 571). La medición observada no usa este valor: pasa su propio suelo, el mismo corte en Hz
 * convertido con su PRF y su ángulo. La verdad lo compara con lo que leería la envolvente (`RENAL_ENVELOPE_FACTOR`).
 */
export const RENAL_INTERRUPTION_FLOOR_CMS = 2.2;
/**
 * Lo que la envolvente lee de una vena interlobar sobre su media seccional, en la puerta que elige la búsqueda en la ventana renal:
 * la sangre del centro de la luz, (n + 2)/n con el perfil n = 3 de sus tubos (`AnatomyQuery`), por el coseno de su ángulo con el
 * haz, 0,885. El espectro dibuja la sangre más rápida de la puerta, no la media: con la media y un suelo de 2 cm/s, la verdad daba
 * por pausa un valle de 1,5–2 cm/s que la envolvente lee a 2,8–3,1, sobre su suelo (decisión 571).
 */
export const RENAL_ENVELOPE_FACTOR = (5 / 3) * 0.885;
/** Fracción del máximo por debajo de la cual el valle se lee como línea de base en la escala del espectro. */
export const RENAL_INTERRUPTION_FRACTION = 0.1;

/** Fracción de D que debe alcanzar la S para que la vena interrumpida sea bifásica y no monofásica. */
const RENAL_BIPHASIC_S_FRACTION = 0.3;
/**
 * Lo que se descuenta a una onda por el ensanche del espectro (bins): lo ponen la ventana de Hann y el suavizado 3 × 3. A ±50 cm/s con el
 * filtro a 20 Hz, una banda con su máximo entre 2,25 y 3,5–3,6 bins se lee en 4, con el suelo en el bin 3 (decisión 447). Por encima del
 * suelo, el exceso neto va de 0,3 bins a ±40 a 1,1 a ±92: medio basta para los casos del programa y no se pasa en la escala inicial; a ±80
 * la frontera sigue baja, en 0,27 de D (decisión 569).
 */
const RENAL_READING_EXCESS_BINS = 0.5;

/**
 * Resolución de una S leída sobre el espectro (decisión 447). `floorCms`: el suelo de la envolvente, la velocidad más baja que
 * mira (`envelopeFloorHz`); `stepCms`: un bin. Una onda bajo el suelo en el filtro de pared, en él o hasta ½ bin más arriba se
 * lee en el suelo + 1 bin. `pauseCeilingCms` (decisión 571): hasta dónde puede subir el suelo + ½ bin para que un valle leído
 * junto al suelo cuente como pausa; sin él, o con un suelo más grueso, ese valle cuenta como flujo.
 */
export interface RenalSResolution {
  floorCms: number;
  stepCms: number;
  pauseCeilingCms?: number;
}

/** Lectura separada del suelo de la envolvente (447), tanto para el patrón como para cada marca. */
export function renalSResolved(peak: number, resolution: RenalSResolution): boolean {
  return peak > resolution.floorCms + 2 * resolution.stepCms;
}

/**
 * Patrón venoso intrarrenal a partir de los picos S y D (anterógrados, cm/s) y del mínimo
 * RESOLUBLE del ciclo: el valle sostenido lo bastante para verse en el espectro (una pausa más
 * breve que la ventana de análisis no llega a la línea de base, ver `RENAL_GAP_MIN_S`). Continuo:
 * el flujo nunca se interrumpe, por pulsátil que sea (mín > max(suelo, 10 % del máximo));
 * bifásico: se interrumpe pero hay pico sistólico y diastólico (S ≥ 30 % de D); monofásico: solo
 * pico diastólico. Un mínimo retrógrado con S y D presentes se informa «fuera del esquema».
 * Umbrales [EXTRAPOLACIÓN PROPIA] de la descripción cualitativa de la base (D.9, A.1).
 *
 * Con `sResolution` (la S medida en un espectro, decisión 447), una S leída a ≤ suelo + 1 bin no sube del suelo más de ½ bin: su
 * onda cabe entre 0 y el suelo + ½ bin. Leída hasta un bin más arriba, entre el suelo y lo leído. El patrón se decide si la
 * frontera de 0,3·D queda fuera de ese intervalo; si cae dentro, sus fases no se resuelven a esa escala. Más arriba, S y D se
 * comparan sin el medio bin que el espectro añade a las dos (decisión 569): pesa más en la S, que es la pequeña, y a ±92 cm/s la
 * frontera bajaba a 0,23 de D. La verdad no lo pasa: su S es exacta.
 *
 * Un valle bajo el suelo solo es una pausa si el suelo queda por debajo de 0,3 del pico, lo que «monofásico» ya exige de D: en una vena
 * lenta o casi perpendicular al haz, el valle de un flujo continuo también cae ahí (decisión 570).
 *
 * El valle se lee como la S (decisión 571): hasta el suelo + 1 bin es una banda que no sube del suelo más de ½ bin. Cuenta como pausa
 * si ese tope no pasa de `pauseCeilingCms`, el del ajuste de partida; con un suelo más grueso sigue contando como flujo, porque ahí
 * también se lee el valle de una vena continua.
 */
export function renalPatternFromPeaks(
  sPeak: number,
  dPeak: number,
  vMin: number,
  floorCms = RENAL_INTERRUPTION_FLOOR_CMS,
  sResolution?: RenalSResolution,
): RenalPattern {
  if (![sPeak, dPeak, vMin, floorCms].every(Number.isFinite) || floorCms < 0) return 'not-assessed';
  if (sResolution && !(sResolution.floorCms >= 0 && sResolution.stepCms > 0 && Number.isFinite(sResolution.floorCms + sResolution.stepCms)))
    return 'not-assessed';
  const vMax = Math.max(sPeak, dPeak);
  if (!(vMax > 0)) return 'not-assessed';
  // El suelo pertenece a la observabilidad del instrumento, no a un nuevo criterio clínico.
  if (vMax <= floorCms) return 'indeterminate';
  if (dPeak <= floorCms) return 'systolic-only';
  if (vMin > Math.max(floorCms, RENAL_INTERRUPTION_FRACTION * vMax)) {
    const { floorCms: floor, stepCms: step, pauseCeilingCms: ceiling } = sResolution ?? { floorCms: 0, stepCms: 0 };
    if (ceiling === undefined || vMin > floor + step || floor + RENAL_READING_EXCESS_BINS * step > ceiling) return 'continuous';
  }
  if (sResolution) {
    const { floorCms: floor, stepCms: step } = sResolution;
    if (floor >= RENAL_BIPHASIC_S_FRACTION * vMax) return 'indeterminate';
    if (!renalSResolved(sPeak, sResolution)) {
      const highest = sPeak <= floor + step ? floor + RENAL_READING_EXCESS_BINS * step : sPeak;
      return highest < RENAL_BIPHASIC_S_FRACTION * dPeak ? 'monophasic' : 'indeterminate';
    }
  }
  const excess = RENAL_READING_EXCESS_BINS * (sResolution?.stepCms ?? 0);
  if (sPeak - excess >= RENAL_BIPHASIC_S_FRACTION * (dPeak - excess)) return vMin < -0.2 * vMax ? 'reversal-out-of-scheme' : 'biphasic';
  return 'monophasic';
}

/** Patrón suprahepático a partir de picos con signo (positivo = hacia la AD). */
export function hepaticPatternFromPeaks(sPeak: number, dPeak: number): HepaticPattern {
  if (!Number.isFinite(sPeak) || !Number.isFinite(dPeak)) return 'not-assessed';
  if (sPeak === 0 || dPeak <= 0) return 'indeterminate';
  if (sPeak < 0) return 'severe';
  if (sPeak > dPeak) return 'normal';
  return 'mild';
}
