import { caseTeacherNotes, type CaseTeacherNotes } from '../../app/teacherNotes';
import type { EquivalenceReport } from '../../app/equivalenceCheck';
import { FRAME_PASSES } from '../../ultrasound/passGraph';
import { errorLog, errorMessage } from '../../app/errorLog';
import { TISSUES } from '../../anatomy/tissues';
import { FLUID_TIME_ACCELERATION, type AppliedIntervention, type Intervention } from '../../physiology/circulation';
import { classifyModifiedVexus, classifyVexusC } from '../../vexus/classification';
import { hasRespiratoryCycle } from '../../vexus/ivcCollapse';
import { measurePhysiologyTruth } from '../../vexus/measurements';
import { button, element, controlId, note, row } from '../controls';
import type { PanelContext } from './context';
import {
  contextText,
  gradeValueText,
  hepaticPeaksText,
  ivcDiameterText,
  patternText,
  renalText,
  portalPulsatilityText,
  velocityText,
} from './vexusText';
import { VenousViewer } from './venousViewer';

/** Niveles de PEEP de la botonera (cmH₂O): 12 es la del caso ventilado. */
const PEEP_LEVELS = ['0', '5', '10', '12', '15'];
/** Un bolo o un diurético de la botonera (mL). */
const FLUID_STEP_ML = { bolusSmall: 250, bolusLarge: 500, diuresis: 500 } as const;

/** Rótulo de una intervención aplicada (para el estado y el anuncio). */
export function interventionText(i: Intervention): string {
  if (i.kind === 'peep') return `PEEP ${i.cmH2O} cmH₂O`;
  const ml = Math.round(i.volumeMl);
  return i.kind === 'bolus' ? `adición de ${ml} mL al modelo` : `retirada de ${ml} mL del modelo`;
}

/** Anuncio de lo aplicado (región `role="status"`): lo recortado al límite del paciente se dice. */
export function announcement(requested: Intervention, applied: AppliedIntervention | null): string {
  if (!applied) return 'Sin efecto: el volumen ya está en su límite para este paciente.';
  if (applied.kind === 'peep') return `PEEP a ${applied.cmH2O} cmH₂O.`;
  const text = interventionText(applied);
  const capped = requested.kind !== 'peep' && applied.volumeMl < requested.volumeMl ? ' (recortado al límite del paciente)' : '';
  return `${text[0].toUpperCase()}${text.slice(1)} en curso${capped}.`;
}

/** Tiempo del escenario; no equivale a una evolución farmacológica o clínica validada. */
export function elapsedText(i: AppliedIntervention, t: number): string {
  const s = Math.max(0, t - i.t0);
  if (i.kind === 'peep') return `hace ${s.toFixed(0)} s`;
  return `hace ${s.toFixed(0)} s de simulación`;
}

/** El ⓘ conserva la explicación del caso inicial. Al salir de Docente se vacían ambos textos. */
export function renderCaseNotes(el: HTMLElement, info: Text, notes: CaseTeacherNotes | null): void {
  el.textContent = '';
  info.textContent = '';
  if (!notes) return;
  const name = element('div');
  name.className = 'case-name';
  name.textContent = notes.label;
  const context = element('p');
  context.textContent = `Contexto real: ${contextText(notes.context)}`;
  const mechanism = element('div');
  mechanism.textContent = notes.mechanism;
  const question = element('strong');
  question.textContent = notes.question;
  el.append(name, context, mechanism, question);
  const explanation = notes.trap === null ? `Caso de referencia, sin trampa. ${notes.reference}` : notes.trap;
  info.textContent = `Notas del caso inicial. ${explanation} «Resultado» usa solo las medidas del alumno.`;
}

/** Pestaña Docente: verdad fisiológica, intervenciones y estado de la adquisición (solo con la casilla activada). */
export class TeacherTab {
  #venous: VenousViewer | null = null;
  get comparisonOpen(): boolean {
    return this.#venous?.dialog.open ?? false;
  }
  #debugEl!: HTMLElement;
  #acquisition!: HTMLElement;
  #diagnostics!: HTMLElement;
  #caseEl!: HTMLElement;
  readonly #caseInfo = document.createTextNode('');
  /** Caso y modo de lo que solo ve el docente, ya pintado (se repinta solo si cambian). */
  #caseKey = '';
  /** Valores del estado del lazo (una fila por magnitud). */
  #loopRows!: Record<'rap' | 'co' | 'volume' | 'peep' | 'tr' | 'last', HTMLElement>;
  #announceEl!: HTMLElement;
  /** Informe de equivalencia TS ↔ GLSL (lo alimenta el bucle principal a baja cadencia). */
  equivalence: EquivalenceReport | null = null;
  /** Descarga del diagnóstico (versión, GPU, caso, equipo, errores); la conecta `main.ts`. */
  onExportDiagnostics: () => void = () => undefined;
  /**
   * «Reiniciar paciente»: vuelve a cargar el caso (la sesión reconstruye el simulador) y devuelve el error si no pudo;
   * lo conecta `main.ts`.
   */
  onResetPatient: () => unknown = () => null;
  /** Tras una intervención aplicada: borra las mediciones del alumno y dice si había alguna; lo conecta el panel. */
  onIntervention: () => boolean = () => false;
  #announceTimer: ReturnType<typeof setTimeout> | null = null;

  readonly #ctx: PanelContext;

  constructor(ctx: PanelContext, host: HTMLElement) {
    this.#ctx = ctx;
    this.#build(host);
  }

  #build(p: HTMLElement): void {
    const caseSec = this.#ctx.section(p, 'Caso y trampa', { info: this.#caseInfo });
    this.#caseEl = element('div');
    this.#caseEl.className = 'case-notes';
    caseSec.appendChild(this.#caseEl);
    button(row(caseSec), 'Abrir comparación venosa', () => {
      this.#venous ??= new VenousViewer(this.#ctx, caseSec);
      this.#venous.open();
    });
    this.#buildInterventions(p);
    const sec = this.#ctx.section(p, 'Verdad fisiológica', {
      collapsed: true,
      info:
        'La referencia usa los últimos 6 s del motor. La estimación con contexto aplica las reglas docentes del proyecto a esa referencia. ' +
        'El intento del alumno puede corresponder a otro momento.',
    });
    this.#debugEl = note(sec);
    this.#debugEl.classList.add('debug');
    this.#acquisition = note(this.#ctx.section(p, 'Estado y adquisición', { collapsed: true }));
    this.#acquisition.classList.add('readings');
    const diag = this.#ctx.section(p, 'Diagnóstico', {
      collapsed: true,
      info: 'Versión, commit, navegador, GPU, caso, equipo y últimos errores, en un JSON. Sin datos del usuario.',
    });
    button(row(diag), 'Descargar diagnóstico', () => this.onExportDiagnostics());
    this.#diagnostics = note(diag);
    this.#diagnostics.classList.add('readings');
    this.#ctx.track({ sync: () => this.#applyTeacherMode() });
  }

  /**
   * Intervenciones sobre el lazo cerrado (decisión 79): bolo, diurético y PEEP con el estado y el tiempo
   * transcurrido; «Reiniciar paciente» vuelve al caso. Solo existe en la pestaña Docente (oculta al alumno).
   */
  #buildInterventions(p: HTMLElement): void {
    const sim = this.#ctx.sim;
    const sec = this.#ctx.section(p, 'Intervenciones', {
      collapsed: true,
      info:
        `La PAD media sale del cruce del retorno venoso con la curva de Starling del VD; las ondas conservan su forma. ` +
        `Las perturbaciones de volumen usan una cinética sintética acelerada ×${FLUID_TIME_ACCELERATION}; no modelan ` +
        `dosis, farmacología ni respuesta clínica. La PEEP cambia las condiciones del modelo. «Reiniciar paciente» ` +
        `vuelve al caso. Cada intervención borra las mediciones de «Resultado»: el grado no mezcla el antes y el después.`,
    });
    const fluids = row(sec);
    fluids.classList.add('compact');
    const fluidButtons: Array<{ el: HTMLButtonElement; sign: 1 | -1 }> = [
      {
        el: button(fluids, `Añadir ${FLUID_STEP_ML.bolusSmall} mL`, () =>
          this.#apply({ kind: 'bolus', volumeMl: FLUID_STEP_ML.bolusSmall }),
        ).el,
        sign: 1,
      },
      {
        el: button(fluids, `Añadir ${FLUID_STEP_ML.bolusLarge} mL`, () =>
          this.#apply({ kind: 'bolus', volumeMl: FLUID_STEP_ML.bolusLarge }),
        ).el,
        sign: 1,
      },
      {
        el: button(fluids, `Retirar ${FLUID_STEP_ML.diuresis} mL`, () =>
          this.#apply({ kind: 'diuresis', volumeMl: FLUID_STEP_ML.diuresis }),
        ).el,
        sign: -1,
      },
    ];
    // sin sitio en ese sentido (límite del volumen o del llenado del caso) el botón se marca como no disponible, sin
    // `disabled`: con el teclado el foco se quedaría en el cuerpo de la página. Un clic entonces solo explica por qué
    this.#ctx.track({
      sync: () => {
        const c = sim().physiology.circulation;
        for (const b of fluidButtons) b.el.setAttribute('aria-disabled', String(c.fluidRoom(b.sign) < 1));
      },
    });
    const peepRow = element('div');
    peepRow.className = 'field-row';
    const peepLabel = element('span');
    peepLabel.className = 'grow';
    peepLabel.id = controlId('peep');
    peepLabel.textContent = 'PEEP (cmH₂O)';
    peepRow.appendChild(peepLabel);
    // una PEEP pedida fuera de la botonera (por la API) no enciende ningún botón
    this.#ctx
      .segmented(
        peepRow,
        PEEP_LEVELS.map((v) => [v, v]),
        () => String(sim().physiology.circulation.state.peepTargetCmH2O),
        (v) => {
          const cmH2O = Number(v);
          // la PEEP ya pedida (vigente o en transición) no cambia al paciente: ni intervención ni mediciones archivadas
          if (cmH2O === sim().physiology.circulation.state.peepTargetCmH2O)
            this.#announce(`Sin cambios: la PEEP pedida ya es de ${cmH2O} cmH₂O.`);
          else this.#apply({ kind: 'peep', cmH2O });
        },
      )
      .setAttribute('aria-labelledby', peepLabel.id);
    sec.appendChild(peepRow);
    // Los controles quedan antes de los valores y anuncios variables: al reaparecer el status no mueve el clic de reinicio.
    button(fluids, 'Reiniciar paciente', () => {
      const error = this.onResetPatient();
      this.#announce(error ? `No se pudo reiniciar el paciente: ${errorMessage(error)}` : 'Paciente reiniciado: vuelve al caso.');
      this.#ctx.sync();
      this.#renderLoop();
    });
    const dl = element('dl');
    dl.className = 'loop-state';
    const field = (label: string) => {
      const dt = element('dt');
      dt.textContent = label;
      const dd = element('dd');
      dl.append(dt, dd);
      return dd;
    };
    this.#loopRows = {
      rap: field('PAD media'),
      co: field('Gasto'),
      volume: field('Volumen'),
      peep: field('PEEP'),
      tr: field('IT'),
      last: field('Última'),
    };
    sec.appendChild(dl);
    // anuncio de lo aplicado para los lectores de pantalla (el estado numérico cambia 4 veces por segundo y no se anuncia)
    this.#announceEl = note(sec);
    this.#announceEl.setAttribute('role', 'status');
    this.#renderLoop();
  }

  /** Cambio de caso o reinicio: el aviso de la intervención anterior ya no vale y las notas pasan al caso nuevo. */
  onSimulatorChanged(): void {
    this.#clearReadings();
    this.#venous?.clear();
    this.#venous?.update();
    this.#clearAnnouncement();
    this.#renderLoop();
    this.#applyTeacherMode();
  }

  /**
   * Lo que solo ve el docente, según el modo (decisión 82): con él, las notas del caso; al apagarlo, las notas, el estado
   * del lazo (PAD, gasto e IT del caso), el anuncio y la verdad se vacían, también en el DOM oculto de la pestaña. Se
   * repinta solo al cambiar de caso o de modo.
   */
  #applyTeacherMode(): void {
    const teacher = this.#ctx.store.get().debug;
    const id = this.#ctx.sim().patient.id;
    const key = `${id}|${teacher}`;
    if (key === this.#caseKey) return;
    this.#caseKey = key;
    this.#venous?.update();
    renderCaseNotes(this.#caseEl, this.#caseInfo, caseTeacherNotes(id, teacher));
    if (teacher) {
      this.#renderLoop();
      return;
    }
    this.#clearAnnouncement();
    this.#clearReadings();
    for (const el of Object.values(this.#loopRows)) el.textContent = '';
  }

  #clearReadings(): void {
    this.#debugEl.textContent = '';
    this.#acquisition.textContent = '';
    this.#diagnostics.textContent = '';
  }

  #apply(i: Intervention): void {
    const applied = this.#ctx.sim().physiology.intervene(i);
    let text = announcement(i, applied);
    if (applied && this.onIntervention()) text += ' Mediciones archivadas: el grado no mezcla el antes y el después.';
    this.#announce(text);
    this.#ctx.sync();
    this.#renderLoop();
  }

  /** Mensaje en la región `role="status"`: se vacía y se escribe un instante después, para que se lea aunque se repita. */
  #announce(text: string): void {
    this.#clearAnnouncement();
    this.#announceTimer = setTimeout(() => {
      this.#announceEl.textContent = text;
      this.#announceTimer = null;
    }, 50);
  }

  #clearAnnouncement(): void {
    if (this.#announceTimer !== null) clearTimeout(this.#announceTimer);
    this.#announceTimer = null;
    this.#announceEl.textContent = '';
  }

  /** Estado del lazo cerrado frente al caso y la última intervención con el tiempo transcurrido (solo en modo docente). */
  #renderLoop(): void {
    if (!this.#ctx.store.get().debug) return;
    const e = this.#ctx.sim().physiology;
    const c = e.circulation;
    const s = c.state;
    const k = c.loop;
    const lpm = (mlS: number) => ((mlS * 60) / 1000).toFixed(1);
    const sign = (v: number) => (Math.round(v) === 0 ? '0' : `${v < 0 ? '−' : '+'}${Math.abs(Math.round(v))}`);
    const last = c.interventions[c.interventions.length - 1];
    const r = this.#loopRows;
    r.rap.textContent = `${s.rapMeanMmHg.toFixed(1)} mmHg · caso ${k.rap0.toFixed(1)}`;
    r.co.textContent = `${lpm(s.cardiacOutputMlS)} L/min · caso ${lpm(k.co0)}`;
    r.volume.textContent = `${sign(s.fluidDeltaMl)} de ${sign(s.fluidTargetMl)} mL`;
    r.peep.textContent = `${s.peepCmH2O.toFixed(0)} cmH₂O`;
    r.tr.textContent = `${s.tricuspidRegurgitation.toFixed(2)} · caso ${k.tr0.toFixed(2)}`;
    r.last.textContent = last ? `${interventionText(last)}, ${elapsedText(last, e.clock.t)}` : 'ninguna';
  }

  renderVenous(): void {
    this.#venous?.update();
  }

  renderDebug(): void {
    if (!this.#ctx.store.get().debug || this.#ctx.store.get().tab !== 'docente') return;
    this.#renderLoop();
    const sim = this.#ctx.sim();
    const s = sim.sample;
    const t = sim.physiology.clock.t;
    let truth = 'VERDAD FISIOLÓGICA: acumulando historial…\n';
    if (t > 8) {
      try {
        const m = measurePhysiologyTruth(sim.physiology, { fromT: t - 6, toT: t });
        const veins = { ivcMaxDiameterMm: m.ivcMaxMm, hepatic: m.hepaticPattern, portalPulsatilityFraction: m.portalPF };
        const g = classifyVexusC({ ...veins, renal: m.renalPattern });
        // Las dos lecturas usan la misma ventana del motor. Solo la segunda incorpora el contexto del caso.
        const context = caseTeacherNotes(sim.patient.id, true)?.context ?? {};
        const gc = classifyVexusC({ ...veins, renal: m.renalPattern }, context);
        truth =
          `VERDAD FISIOLÓGICA (últimos 6 s)\n` +
          (hasRespiratoryCycle(sim.physiology.samples, t - 6, t)
            ? `  VCI AP máx/mín ${ivcDiameterText(m.ivcMaxMm)}/${ivcDiameterText(m.ivcMinMm)} mm → colapso ${(m.ivcCollapse * 100).toFixed(0)} %\n`
            : `  VCI AP actual ${ivcDiameterText(s.ivc.dApMm)} mm · colapsabilidad respiratoria no aplicable: sin ciclo completo\n`) +
          `  VSH S/D/A ${hepaticPeaksText(m.hvS, m.hvD).join('/')}/${velocityText(m.hvA)} cm/s → ${patternText(m.hepaticPattern)}\n` +
          `  Porta · medianas ${velocityText(m.pvMax)}/${velocityText(m.pvMin)} cm/s · PF ${portalPulsatilityText(m.portalPF)}\n` +
          `  V. interlobar S/D/mín ${velocityText(m.rvS)}/${velocityText(m.rvD)}/${velocityText(m.rvMin)} cm/s → ${renalText(m.renalPattern)}\n` +
          `  Velocidades medias de la sección: el espectro traza el centro de la luz, unas 1,5 veces más\n` +
          `  Grado C de referencia: ${gradeValueText(g)} (motor)\n` +
          `  Con el contexto del caso, el proyecto estima C ${gradeValueText(gc)} y mVExUS ${gradeValueText(classifyModifiedVexus(veins, context))}.\n` +
          '  «Resultado» usa solo las medidas del alumno.\n';
      } catch (e) {
        truth = `VERDAD FISIOLÓGICA: — (${errorMessage(e)})\n`;
      }
    }
    const g = sim.gateInfo;
    const fd = sim.gateExpectedShiftHz();
    const comp = sim.sampleVolume.lastComposition;
    const gateTxt = sim.pw.enabled
      ? `PUERTA PW\n  vaso en el centro: ${g?.vessel ?? 'ninguno'} · ángulo haz–flujo ${g?.beamAngleToFlowDeg?.toFixed(0) ?? '—'}°\n` +
        `  transmisión ${g ? (20 * Math.log10(Math.max(1e-6, g.transmission))).toFixed(0) : '—'} dB · fD física en el centro ${fd !== null ? fd.toFixed(0) + ' Hz' : '—'}\n` +
        `  volumen: sangre ${(comp.bloodFraction * 100).toFixed(0)} % · arterial ${(comp.arterialFraction * 100).toFixed(0)} % · pared ${(comp.wallFraction * 100).toFixed(0)} %\n`
      : '';
    const eq = this.equivalence;
    const eqTxt = eq
      ? `ANATOMÍA TS ↔ GLSL: acuerdo ${(eq.agreement * 100).toFixed(1)} % · interior ${(eq.interiorAgreement * 100).toFixed(1)} %` +
        (eq.worst.length ? ` · peor: ${eq.worst.map((w) => `${TISSUES[w.cpu].name}→${TISSUES[w.gpu].name} ${w.count}`).join(', ')}` : '') +
        '\n'
      : '';
    const gpu = sim.renderer.gpuTimings();
    const perPass = gpu?.perPass;
    const gpuTxt = !gpu
      ? 'GPU: el navegador no expone temporizadores (o aún no hay medidas)\n'
      : perPass
        ? `GPU ${gpu.frameMs.toFixed(1)} ms/cuadro: ${FRAME_PASSES.filter((p) => perPass[p.id] !== undefined)
            .map((p) => `${p.label} ${perPass[p.id]!.toFixed(2)}`)
            .join(' · ')}\n`
        : `GPU ≈ ${gpu.frameMs.toFixed(1)} ms/cuadro (este navegador no separa las pasadas)\n`;
    const loop = sim.physiology.circulation.state;
    const errs = errorLog.recent(5);
    const errTxt = errs.length
      ? `ERRORES (${errorLog.size})\n` +
        errs.map((e) => `  [${e.source}] ${e.message}${e.count > 1 ? ` ×${e.count}` : ''}`).join('\n') +
        '\n'
      : '';
    this.#diagnostics.textContent = errTxt + eqTxt + gpuTxt;
    this.#debugEl.textContent =
      `t ${t.toFixed(2)} s · latido ${s.beatIndex} · fase ${s.cardiacPhase.toFixed(2)} · resp ${s.resp.volume.toFixed(2)}\n` + truth;
    this.#acquisition.textContent =
      `P_AD ${s.pRa.toFixed(1)} · P_VCI ${s.pIvc.toFixed(1)} (Ptm ${s.pIvcTransmural.toFixed(1)}) · P_hep ${s.pHepatic.toFixed(1)} · P_abd ${s.pAbd.toFixed(1)} mmHg\n` +
      `Lazo: PAD media ${loop.rapMeanMmHg.toFixed(1)} (llenado ${loop.fillingRapMmHg.toFixed(1)}) · Pmsf ${loop.pmsfMmHg.toFixed(1)} mmHg · GC ${((loop.cardiacOutputMlS * 60) / 1000).toFixed(2)} L/min\n` +
      `Q_hv ${s.qHepaticVein.toFixed(1)} · Q_pv ${s.qPortal.toFixed(1)} · Q_ha ${s.qHepaticArtery.toFixed(1)} mL/s · VCI AP/lat ${ivcDiameterText(s.ivc.dApMm)}/${s.ivc.dLatMm.toFixed(1)} mm\n` +
      `u VSH dcha ${(s.velocities.hvRight / 10).toFixed(1)} · porta ${(s.velocities.pvTrunk / 10).toFixed(1)} · VCI ${(s.velocities.ivcSupra / 10).toFixed(1)} · v. interlobar ${(s.velocities.interlobarVein2 / 10).toFixed(1)} cm/s\n` +
      gateTxt;
  }
}
