import type { InstalledPerson } from './anatomy/person';
import { shownCaseLabel, teacherToggleAllowed } from './app/blindMode';
import { registerDevtools } from './app/devtools';
import { buildDiagnostics, buildLabel, diagnosticsFileName, gpuInfo } from './app/diagnostics';
import { modeHasColor, modeHasPw } from './app/equipment';
import { compareTissueGrids } from './app/equivalenceCheck';
import { ErrorBudget } from './app/errorBudget';
import { errorLog, errorMessage } from './app/errorLog';
import { FirstGpuFrame } from './app/firstGpuFrame';
import { EARLY_CHECK_MS, GpuFramePacer } from './app/gpuFramePacer';
import { gpuPageTurns as gpuTurns } from './app/gpuPageTurns';
import { ProbeAnimator } from './app/probeAnimation';
import { SimulationSession } from './app/session';
import type { Simulator } from './app/simulator';
import { S0028_POINTS, type StartPoint } from './app/startPoints';
import { markStartup, startupTraceEnabled } from './app/startupTrace';
import { Store, type ImagingMode } from './app/store';
import { windowPreset } from './app/windowPreset';
import { CASES, CASE_IDS, isCaseId } from './cases';
import { nyquistVelocityCms } from './core/units';
import { NonFiniteStateError } from './physiology/engine';
import type { ProbePose } from './probe/probe';
import { slideProbe, translateProbe } from './probe/translation';
import { Banner } from './ui/controllers/banner';
import { bindCine } from './ui/controllers/cine';
import { bindGpuLifecycle } from './ui/controllers/gpuLifecycle';
import { HeartRateDisplay, hudImage, hudText, renderLines } from './ui/controllers/hud';
import { bindImageClick } from './ui/controllers/imageClick';
import { buildLayerMenu } from './ui/controllers/layerMenu';
import { setPressed, setUnavailable, syncText } from './ui/controls';
import type { CutMapView } from './ui/cutMapView';
import { bindCollapsible, bindPopover } from './ui/disclosure';
import { SpectrogramView, drawEcg, drawOverlay } from './ui/displays';
import { bindKeyboardShortcuts } from './ui/keyboardShortcuts';
import { MModeView } from './ui/mModeView';
import type { Navigator3D } from './ui/navigator3d';
import { ControlPanel, pressMode, tabAfterMode } from './ui/panel';
import { buildImageKnobs } from './ui/panel/imageControls';
import { territoryText } from './ui/panel/vexusText';
import type { SavedPw } from './ui/panel/measureTab';
import { SpectralConsole } from './ui/panel/spectralConsole';
import { ProbeInput } from './ui/probeInput';
import { currentStartPoint, ExamSteps } from './ui/startPointCards';
import { ecgT, traceRight } from './ui/sweep';
import { drawVelocityRuler } from './ui/velocityRuler';

export async function start(person: InstalledPerson, signal: AbortSignal): Promise<void> {
  markStartup('bootstrap:begin');
  try {
    await gpuTurns.prepare();
    signal.throwIfAborted();
    /**
     * Raíz de composición (Fase 1): crea la sesión de simulación, el estado de UI y las vistas, y
     * los conecta. La lógica vive en módulos con una sola responsabilidad: `SimulationSession`
     * (simulador vivo + equipo + cambio de caso transaccional), `ui/controllers/*` (HUD, clic en la
     * imagen, pérdida de GPU, avisos, menú de capas) y `ErrorBudget` (bucle que se degrada, no muere).
     * Todo el tiempo procede del reloj de la simulación.
     */
    const $ = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Falta el elemento #${id}`);
      return el as T;
    };

    const app = $<HTMLElement>('app');
    const glCanvas = $<HTMLCanvasElement>('gl');
    const overlay = $<HTMLCanvasElement>('overlay');
    const ecgCanvas = $<HTMLCanvasElement>('ecg');
    const spectrumCanvas = $<HTMLCanvasElement>('spectrum');
    const pwScaleCanvas = $<HTMLCanvasElement>('pw-scale');
    const mCanvas = $<HTMLCanvasElement>('mmode');
    const cutCanvas = $<HTMLCanvasElement>('cutmap');
    const navHost = $<HTMLElement>('nav3d');
    const navBlock = $('nav-block');
    const navStatus = $('nav-status');
    const hud = { tl: $<HTMLElement>('hud-tl'), tr: $<HTMLElement>('hud-tr'), br: $<HTMLElement>('hud-br') };
    const status = $<HTMLElement>('status');
    const liveChip = $<HTMLElement>('live-chip');
    const caseSelect = $<HTMLSelectElement>('case-select');
    const caseName = $('case-name');
    const sectorWrap = $<HTMLElement>('sector-wrap');
    const contactWarning = $('contact-warning');
    let contactSide = 0;
    function showContactWarning(side: number): void {
      if (side === contactSide) return;
      contactSide = side;
      contactWarning.style.marginInline = ['', '0 auto', 'auto 0', 'auto'][side];
      contactWarning.textContent = side ? `Poco apoyo ${['', 'a la izquierda', 'a la derecha', 'de la sonda'][side]}` : '';
    }
    $<HTMLElement>('build-info').textContent = buildLabel(__APP_VERSION__, __GIT_COMMIT__);

    for (const c of CASES) {
      const o = document.createElement('option');
      o.value = c.id;
      caseSelect.appendChild(o);
    }
    /**
     * Nombres del selector: descriptivos por defecto (decisión 393); «Paciente A/B/C» solo en el modo alumno ciego
     * (`?alumno`, guía §17) mientras el docente no lo desactive.
     */
    function labelCases(teacher: boolean): void {
      for (const o of Array.from(caseSelect.options)) o.textContent = shownCaseLabel(o.value, teacher, location.search);
      showSelectedCase();
    }
    /** El rótulo multilínea refleja la opción visible, también en modo ciego y al revertir un cambio fallido. */
    function showSelectedCase(): void {
      caseName.textContent = caseSelect.selectedOptions[0].text;
    }
    labelCases(false);

    // Ningún fallo es silencioso: excepciones no capturadas, promesas rechazadas y
    // oyentes del store que lanzan terminan en el registro (pestaña Docente).
    errorLog.installGlobalHandlers(window);
    const store = new Store(
      {
        mode: 'B',
        tab: 'adquirir',
        frozen: false,
        debug: false,
        audio: false,
        caseId: CASE_IDS[0],
        torso: true,
        settings: false,
        tool: 'none',
      },
      (e) => errorLog.report('ui', e),
    );

    function fatal(message: string): never {
      gpuTurns.dispose();
      document.body.innerHTML = '';
      const d = document.createElement('div');
      d.className = 'error';
      d.textContent = `No se pudo iniciar el simulador: ${message}`;
      document.body.appendChild(d);
      throw new Error(message);
    }

    // Preview revisable: aún no sustituye el adulto por defecto sin validar todas las ventanas.
    // Con `?e2e=1`, la referencia física de las pruebas: pose por defecto, fundamental, sin filtro de moteado y en apnea. Con
    // `?e2e=app`, la e2e carga sus ganchos y arranca como el usuario: así prueba también la configuración que se ve. `&apnea`
    // arranca además en apnea: las comparaciones de imagen parten del mismo estado en cada ejecución y en cada versión.
    const query = new URLSearchParams(location.search);
    const e2eMode = query.get('e2e');
    const asUser = e2eMode === null || e2eMode === 'app';
    let session: SimulationSession;
    try {
      markStartup('simulation:begin');
      session = new SimulationSession(glCanvas, CASE_IDS[0], person, !asUser || query.has('apnea'));
      markStartup('simulation:ready');
    } catch (e) {
      fatal(errorMessage(e));
    }
    const sim = (): Simulator => session.sim;
    const dispatch = session.equipment.dispatch.bind(session.equipment);
    function applyWindowPreset(id: StartPoint['id']): void {
      for (const cmd of windowPreset(id, sim().transducer.f0Doppler)) dispatch(cmd);
    }
    // La app arranca en la ventana subxifoidea, la primera del protocolo VExUS, y no en la pose por defecto del
    // simulador (sobre las costillas del flanco). También, en armónica tisular (decisión 77), el modo B de un equipo
    // abdominal moderno.
    if (asUser) {
      const first = S0028_POINTS[0];
      sim().setPose({ ...sim().pose, phi: first.phi, z: first.z, yaw: first.yaw, rock: first.rock ?? 0, tilt: first.tilt ?? 0 });
      applyWindowPreset(first.id);
      dispatch({ type: 'harmonic', enabled: true });
      // Como un equipo abdominal moderno (decisión 313)
      dispatch({ type: 'bmode', patch: { speckleReduction: 1 } });
    }
    const banner = new Banner(sectorWrap);

    // --- Vistas ------------------------------------------------------------------
    const spectrogram = new SpectrogramView(spectrumCanvas);
    const mview = new MModeView(mCanvas);
    // Mapa del plano (el corte del carril izquierdo) con carga diferida, como el navegador 3D: la imagen no lo necesita
    // para su primer cuadro y el chunk principal no carga su código; si falla, la aplicación sigue sin él.
    let cutMap: CutMapView | null = null;
    let cutNotice: HTMLDivElement | null = null;
    const cutUnavailable = (unavailable: boolean): void => {
      if (!unavailable) {
        cutNotice?.remove();
        cutNotice = null;
      } else if (!cutNotice) {
        cutNotice = document.createElement('div');
        cutNotice.className = 'banner cut-error';
        cutNotice.setAttribute('role', 'alert');
        cutNotice.textContent = 'No se pudo cargar el plano anatómico. El corte no está disponible. ';
        const reload = document.createElement('button');
        reload.className = 'primary';
        reload.textContent = 'Recargar';
        reload.onpointerdown = (event) => event.stopPropagation();
        reload.onclick = () => location.reload();
        cutNotice.append(reload);
        sectorWrap.append(cutNotice);
      }
    };
    markStartup('cut:import');
    void import('./ui/cutMapView')
      .then(({ CutMapView }) => {
        const drawCutMap = (advanceWatchdog = true): void => {
          if (!gpu.lost && !panel.venousComparisonOpen) {
            try {
              cutMap?.draw(sim(), performance.now(), 8, advanceWatchdog);
            } catch (error) {
              errorLog.report('corte', error);
            }
          }
        };
        cutMap = new CutMapView(cutCanvas, drawCutMap, cutUnavailable);
        // GPU backpressure can suspend RAF delivery while CPU tasks still run.
        // Service the real acquired snapshot at its existing idle cadence; these
        // ticks neither acquire GPU frames nor advance the active-frame watchdog.
        const cutTimer = window.setInterval(() => drawCutMap(false), 1000 / 8);
        window.addEventListener('pagehide', (event) => {
          if (!event.persisted) window.clearInterval(cutTimer);
        });
        cutMap.setLabels(store.get().debug);
        markStartup('cut:ready');
      })
      .catch((e: unknown) => {
        errorLog.report('corte', e);
        cutUnavailable(true);
      });
    const panelHost = $('panel');
    const panel = new ControlPanel(panelHost, sim, store, dispatch, setPoseManual);
    markStartup('controls:ready');
    panel.onCapture = () => drawTraces(sim());
    panel.onNotice = (text) => banner.show(text, 6000);
    buildImageKnobs(panel, $('image-knobs'));
    // sobre la imagen, donde se mide: el aviso no la encoge ni recibe los gestos de la sonda
    const { captureCard } = panel.measurements;
    captureCard.addEventListener('pointerdown', (e) => e.stopPropagation());
    sectorWrap.append(captureCard);
    $('exam-grade').before(panel.measurements.liveEl);
    session.equipment.subscribe(() => panel.sync());
    // Los gestos, las teclas y la animación PIDEN la pose (`requestPose`): cambia al instante, pero su contacto se resuelve
    // una vez por cuadro y después de enviar la ecografía (`settleContact` en `frame`). Resolverlo cuesta varios
    // milisegundos de CPU y, hecho antes, retrasaba el envío hasta que la GPU ya no terminaba antes del siguiente refresco;
    // varios eventos del ratón en un mismo cuadro dejan además de resolver un contacto cada uno (decisión 342).
    // congelada, la animación hacia una ventana se pausa y sigue al descongelar (decisión 80)
    const probeAnimator = new ProbeAnimator(
      () => sim().pose,
      (p) => sim().requestPose(p),
      () => !store.get().frozen,
    );
    function setPoseManual(p: Parameters<Simulator['setPose']>[0]): void {
      probeAnimator.cancel(); // cualquier gesto manual cancela la animación
      sim().requestPose(p);
    }
    // El examen: cuatro pasos que llevan la sonda a su ventana (se desliza hasta su punto de partida) y dan su resultado
    const exam = new ExamSteps($('start-points'), {
      onPick: (sp) => {
        // El paso pide una adquisición 2D nueva: sale de cine y cancela la medición pendiente.
        // Los gestos libres no pasan por esta ruta y conservan el modo.
        spectralConsole.selectStep(exam.step);
        // Las venas del riñón no se ven en 2D: su ventana entra con Color (decisión 540). La hepatorrenal y la esplenorrenal, en 2D.
        const mode = sp.id === 'renal' ? 'color' : 'B';
        // Elegir ventana es mover la sonda: Ajustes sigue en sus mandos, también si entra con Color.
        store.set({ mode, tab: tabAfterMode('B', store.get().tab), frozen: false, tool: 'none' });
        imageClick.cancelCaliper();
        applyWindowPreset(sp.id);
        probeAnimator.goTo(sp);
        nav?.showWindow(sp, exam.windows);
        syncBookmarks();
      },
      getPose: () => sim().pose,
      getTorso: () => sim().scene.torso,
      animating: () => probeAnimator.active,
      result: (step) => panel.measurements.examResult(step),
    });
    const grade = $<HTMLButtonElement>('exam-grade');
    const gradeValue = $('exam-value');
    const measureBtn = $<HTMLButtonElement>('measure');
    panel.track({
      sync: () => {
        exam.sync();
        // La primera medida puede bastar. En modo ciego el resumen solo ofrece revisar el intento.
        const summary = panel.measurements.examGrade;
        syncText(gradeValue, summary || 'Pendiente');
        grade.disabled = !summary;
        const ivcAction = panel.measurements.examResult('ivc') ? 'Repetir VCI' : 'Medir VCI';
        syncText(measureBtn, modeHasPw(store.get().mode) ? 'Medir' : exam.step === 'ivc' ? ivcAction : 'Activar PW');
      },
    });
    grade.onclick = () => {
      if (panel.measurements.awaitingReview) panel.measurements.review();
      else panel.measurements.showResult();
    };
    const bookmarks = $('window-bookmarks');
    const markPlane = $<HTMLButtonElement>('window-mark');
    const restorePlane = $<HTMLButtonElement>('window-restore');
    const planes = new Map<string, ProbePose>();
    const planeKey = () => `${sim().patient.id}/${exam.home.id}`;
    function syncBookmarks(): void {
      restorePlane.disabled = !planes.has(planeKey());
    }
    function goToPlane(pose: Parameters<ProbeAnimator['goTo']>[0]): void {
      store.set({ frozen: false, tool: 'none' });
      imageClick.cancelCaliper();
      probeAnimator.goTo(pose);
      exam.sync();
    }
    $('window-home').onclick = () => goToPlane(exam.home);
    markPlane.onclick = () => {
      const pose = sim().renderer.displayedAnatomy?.pose;
      if (pose) planes.set(planeKey(), { ...pose });
      syncBookmarks();
    };
    restorePlane.onclick = () => {
      const pose = planes.get(planeKey());
      if (pose) goToPlane(pose);
    };
    $('probe-reset').after(bookmarks);
    $('probe-position').after($('runtime-info'));
    bindPopover($<HTMLButtonElement>('nav-help'), $('nav-help-pop'));
    bindCollapsible($<HTMLButtonElement>('cut-toggle'), $('cut-block'), false);
    let lastFps = 0;
    panel.onExportDiagnostics = () => {
      const s = sim();
      const id = s.scene.identity;
      const d = buildDiagnostics({
        version: __APP_VERSION__,
        commit: __GIT_COMMIT__,
        buildTime: __BUILD_TIME__,
        userAgent: navigator.userAgent,
        gpu: gpuInfo(s.renderer.gl),
        viewport: { width: window.innerWidth, height: window.innerHeight, devicePixelRatio: window.devicePixelRatio },
        caseId: s.patient.id,
        // Selección explícita: la identidad instalada lleva además campos que el tipo no declara.
        anatomy: { person: id.person, frameId: id.frameId, revision: id.revision },
        simTimeS: s.physiology.clock.t,
        fps: lastFps,
        gpuMs: s.renderer.gpuTimings(),
        equipment: s.equipment,
        circulation: { state: s.physiology.circulation.state, interventions: [...s.physiology.circulation.interventions] },
        errors: errorLog.recent(50),
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
      a.download = diagnosticsFileName(d);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const biotype = $<HTMLSelectElement>('biotype');
    $('tabpanel-adquirir').prepend(biotype.parentElement!);
    biotype.onchange = panel.onResetPatient = () => {
      const error = session.reloadCase(+biotype.value);
      if (error) biotype.value = String(sim().patient.habitus.wallOffsetMm ?? 0);
      if (error) banner.show(`No se pudo reiniciar el paciente: ${errorMessage(error)}`, 6000);
      return error;
    };
    // con la imagen congelada la sonda no se mueve: la rueda y ← → recorren el cine (decisión 80)
    const input = new ProbeInput(
      sectorWrap,
      () => sim().pose,
      setPoseManual,
      () => !store.get().frozen,
      (p, phi, z) => translateProbe(p, phi, z, sim().scene.torso, sim().transducer),
      (p, dx, dy) => {
        // mm de paciente por píxel CSS de la imagen que se ve
        const mm = glCanvas.width / glCanvas.clientWidth / sim().renderer.display.scale;
        return slideProbe(p, dx * mm, dy * mm, sim().scene.torso, sim().transducer);
      },
    );
    let nav: Navigator3D | null = null;
    let mountNavigator: (() => WebGL2RenderingContext | undefined) | undefined;
    let navigatorTurnRequested = false;

    function navigatorAlert(message: string): HTMLElement {
      navStatus.className = 'banner';
      navStatus.setAttribute('role', 'alert');
      navStatus.textContent = message;
      return navStatus;
    }

    function navigatorFailed(error: unknown): void {
      if (signal.aborted) return;
      errorLog.report('navegador3d', error);
      const failed = nav;
      nav = null;
      try {
        failed?.dispose();
      } catch (cleanupError) {
        errorLog.report('navegador3d', cleanupError);
      }
      navHost.replaceChildren(navigatorAlert('Vista 3D no disponible'));
    }

    function loadNavigator(): void {
      markStartup('navigator:import');
      void import('./ui/navigator3d')
        .then(async ({ Navigator3D }) => {
          markStartup('navigator:surface:begin');
          const surfaces = await person.loadSurfaces();
          markStartup('navigator:surface:ready');
          signal.throwIfAborted();
          mountNavigator = () => {
            if (signal.aborted) return;
            let context: WebGL2RenderingContext | undefined;
            try {
              markStartup('navigator:construct');
              nav = new Navigator3D(
                navHost,
                sim().scene,
                sim().transducer,
                {
                  getPose: () => sim().pose,
                  setPose: setPoseManual,
                  getFrame: () => sim().renderer.displayedFrame?.anatomy.frame ?? sim().frame,
                  getDepthMm: () => sim().renderer.displayedFrame?.bmode.depthMm ?? sim().bmode.depthMm,
                  getRespCaudalMm: () => (sim().renderer.displayedFrame?.anatomy.sample ?? sim().sample).resp.diaphragmCaudalMm,
                  getCaliber: () => sim().anatomy.caliberFor(sim().renderer.displayedFrame?.anatomy.sample ?? sim().sample),
                  onContextChange: (state) => {
                    if (state === 'lost') navHost.append(navigatorAlert('Recuperando 3D…'));
                    else navStatus.remove();
                  },
                },
                surfaces,
              );
              context = nav.gpuContext;
              nav.setStudentMode(!store.get().debug);
              nav.showWindow(exam.home, exam.windows);
              markStartup('navigator:draw');
              nav.draw();
              markStartup('navigator:drawn');
              navStatus.remove();
              for (const button of navControls) button.disabled = false;
              markStartup('navigator:ready');
            } catch (error) {
              navigatorFailed(error);
            }
            // Incluso un primer dibujo que lanza pudo haber encolado comandos.
            return context;
          };
        })
        .catch(navigatorFailed);
    }
    registerDevtools(
      sim,
      () => ({ nav, cutMap, spectrogram }),
      dispatch,
      () => loopFrames,
    );
    const heartRate = new HeartRateDisplay();
    session.onSimulatorChanged((next) => {
      showContactWarning(0);
      markPlane.disabled = !next.renderer.displayedAnatomy;
      syncBookmarks();
      heartRate.resetRrHistory();
      cutMap?.onSimulatorChanged(next);
      nav?.setAnatomy(next.scene);
      spectrogram.reset();
      mview.reset();
      panel.onSimulatorChanged();
      cine.sync();
    });

    // --- Controles de la barra ----------------------------------------------------
    const modeButtons = {
      B: $<HTMLButtonElement>('mode-b'),
      M: $<HTMLButtonElement>('mode-m'),
      color: $<HTMLButtonElement>('mode-color'),
      pw: $<HTMLButtonElement>('mode-pw'),
    };
    const pwActions = $('pw-actions');
    const dopplerChange = $('doppler-change');
    const pwCapture = $('pw-capture');
    const pwArchive = $('pw-archive');
    const pwArchiveLabel = $('pw-archive-label');
    const pwArchiveClose = $<HTMLButtonElement>('pw-archive-close');
    let reviewedPw: { take: SavedPw; wasFrozen: boolean; previousT: number | null; detail: HTMLDetailsElement } | null = null;
    function showDopplerChange(message: string): void {
      const { mode } = store.get();
      const on = modeHasPw(mode);
      if (dopplerChange.textContent !== message) dopplerChange.textContent = message;
      pwArchive.hidden = !reviewedPw;
      panelHost.querySelector<HTMLElement>('.console-tabs')!.inert = measureBtn.inert = !!reviewedPw;
      pwActions.hidden = !reviewedPw && !on;
      pwCapture.hidden = !on || !!reviewedPw;
      app.classList.toggle('pw-on', on || !!reviewedPw);
      app.classList.toggle('m-on', mode === 'M' && !reviewedPw);
    }
    // En una columna la barra se queda a la vista, pero lo que abre está más abajo: se trae junto a ella, sin taparlo. `margin` son
    // los px que ocupa la barra ahí: 56 pegada al borde (la fila de «Medir») y 153 entera, encima de los ajustes.
    const reveal = (id: string, margin: number) =>
      requestAnimationFrame(() => {
        $(id).style.scrollMargin = `${margin}px 0`;
        if (innerWidth <= 1000) $(id).scrollIntoView({ block: 'nearest' });
      });
    function applyMode(mode: ImagingMode): void {
      const s = sim();
      const wasColor = s.color.enabled;
      const wasPw = s.pw.enabled;
      const f0 = s.transducer.f0Doppler;
      const oldColor = Math.round(nyquistVelocityCms(s.color.prfHz, f0));
      const oldPw = Math.round(s.pwNyquistCms());
      dispatch({ type: 'mode', mode });
      if (s.pw.enabled && !wasPw) {
        s.pwChain.reset();
        spectrogram.reset();
        reveal('spectrum', 56);
      }
      const on = { B: mode === 'B', M: mode === 'M', color: modeHasColor(mode), pw: modeHasPw(mode) };
      let k: keyof typeof on;
      for (k in on) {
        modeButtons[k].classList.toggle('active', on[k]);
        modeButtons[k].setAttribute('aria-pressed', String(on[k]));
      }
      const color = Math.round(nyquistVelocityCms(s.color.prfHz, f0));
      const pw = Math.round(s.pwNyquistCms());
      const changed = [];
      if (wasColor && on.color && color !== oldColor) changed.push(`Color ±${color} cm/s`);
      if (wasPw && on.pw && pw !== oldPw) changed.push(`PW ±${pw} cm/s`);
      if (exam.home.id === 'heart4c' && (on.color || on.pw)) showDopplerChange('Dentro del corazón no se simula flujo');
      else showDopplerChange(changed.length ? `Ajuste automático · ${changed.join(' · ')}` : '');
    }
    for (const id in modeButtons) {
      const key = id as keyof typeof modeButtons;
      modeButtons[key].addEventListener('click', () => pressMode(store, key));
    }
    // Un solo botón para medir lo del paso: mide y guarda el espectro con PW, arma el calibrador de la cava (sobre la
    // imagen o sobre la franja M) y, en los demás pasos, abre antes el PW. Tras un clic del ratón suelta el foco: Espacio
    // sigue congelando.
    const holdBreath = () => panel.setRespiration('apnea-expiratory');
    measureBtn.addEventListener('click', (e) => {
      if (measureBtn.ariaDisabled === 'true') return;
      const { mode } = store.get();
      if (e.detail) measureBtn.blur();
      if (modeHasPw(mode)) {
        spectralConsole.measure();
        reveal('spectrum', 56);
        return;
      }
      if (exam.step === 'ivc') {
        // El corazón y la aorta no enseñan la cava: el calibrador guardaría otra luz como suya. Antes, a su eje largo.
        const away = /^(heart4c|aorta)/.test(currentStartPoint(sim().pose, sim().scene.torso) ?? '');
        if (away) exam.open('subxiphoid');
        panel.measurements.arm(mode === 'M' && !away ? 'mmode' : 'caliper', measureBtn, !e.detail);
      } else {
        // En apnea desde ya: la puerta se pone sobre una vena quieta (decisión 544).
        if (sim().breathing) holdBreath();
        pressMode(store, 'pw', { frozen: false });
      }
    });
    const settings = $('settings');
    const settingsBtn = $<HTMLButtonElement>('settings-toggle');
    settingsBtn.addEventListener('click', () => {
      store.set({ settings: !store.get().settings });
      reveal('settings', 153);
    });
    const freezeBtn = $<HTMLButtonElement>('freeze');
    freezeBtn.addEventListener('click', () => store.set({ frozen: !store.get().frozen }));
    const apneaBtn = $<HTMLButtonElement>('apnea');
    apneaBtn.addEventListener('click', () => (sim().apnea ? panel.setRespiration('quiet') : holdBreath()));
    panel.track({ sync: () => setPressed(apneaBtn, sim().apnea) });
    const audioBtn = $<HTMLButtonElement>('audio-toggle');
    audioBtn.addEventListener('click', () => void toggleAudio());
    async function toggleAudio(): Promise<void> {
      try {
        if (sim().audio.enabled) await sim().audio.disable();
        else await sim().audio.enable();
      } catch (e) {
        errorLog.report('audio', e);
        banner.show(`Audio no disponible: ${errorMessage(e)}`, 5000);
      }
      store.set({ audio: sim().audio.enabled });
    }
    const torsoBtn = $<HTMLButtonElement>('torso-toggle');
    torsoBtn.addEventListener('click', () => store.set({ torso: !store.get().torso }));
    const debugToggle = $<HTMLInputElement>('debug-toggle');
    // en producción la casilla «Docente» solo aparece con ?docente (el alumno no la ve)
    debugToggle.parentElement!.hidden = !teacherToggleAllowed(import.meta.env.DEV, location.search);
    debugToggle.addEventListener('change', () =>
      store.set({
        debug: debugToggle.checked,
        settings: debugToggle.checked || store.get().settings,
        tab: debugToggle.checked ? 'docente' : store.get().tab === 'docente' ? 'adquirir' : store.get().tab,
      }),
    );
    caseSelect.addEventListener('change', () => {
      if (isCaseId(caseSelect.value)) store.set({ caseId: caseSelect.value });
    });
    const navZoomIn = $<HTMLButtonElement>('nav-zoom-in');
    const navZoomOut = $<HTMLButtonElement>('nav-zoom-out');
    const navCenter = $<HTMLButtonElement>('nav-center');
    const navLayers = $<HTMLButtonElement>('nav-layers');
    const navControls = [navZoomIn, navZoomOut, navCenter, navLayers];
    navZoomIn.addEventListener('click', () => nav?.zoomBy(0.85));
    navZoomOut.addEventListener('click', () => nav?.zoomBy(1 / 0.85));
    navCenter.addEventListener('click', () => nav?.centerOnProbe());
    const layerMenu = buildLayerMenu($('layer-menu'), navLayers, (patch) => nav?.setLayers(patch));
    /** Modo alumno: sin nombre del caso, sin rótulos en el corte y sin vasos en el 3D. */
    function applyTeacherMode(teacher: boolean): void {
      labelCases(teacher);
      cutMap?.setLabels(teacher);
      nav?.setStudentMode(!teacher);
      layerMenu.setLocked('vessels', !teacher, 'Visible en modo docente');
    }
    applyTeacherMode(false);

    // la capa de rótulos es la imagen enfocable: no recibe el puntero, así que un clic en la imagen no le da el foco
    panel.measureImage = overlay;
    const imageClick = bindImageClick({
      host: sectorWrap,
      canvas: glCanvas,
      keys: overlay,
      getSim: sim,
      store,
      setIvcCaliper: (...args) => {
        const notice = reviewedPw ? '' : panel.setIvcCaliper(...args);
        if (notice) banner.show(notice, 6000);
      },
      dispatch,
    });
    panel.cancelCaliper = imageClick.cancelCaliper;
    bindKeyboardShortcuts(store, dispatch, imageClick.cancelCaliper);
    // el cine y la franja M eran del renderizador viejo (decisión 80)
    const gpu = bindGpuLifecycle(glCanvas, sim, banner, () => {
      closePwReview(true);
      panel.measurements.forgetPwCines();
      cine.sync();
      mview.reset();
    });
    const cineSlider = $<HTMLInputElement>('cine');
    const cine = bindCine({
      bar: $('cine-bar'),
      slider: cineSlider,
      label: $('cine-time'),
      freezeButton: freezeBtn,
      host: sectorWrap,
      getSim: sim,
      store,
    });
    function closePwReview(restore: boolean): void {
      const previous = reviewedPw;
      if (!previous) return;
      reviewedPw = null;
      previous.detail.open = false;
      exam.review = undefined;
      exam.sync();
      const { take } = previous;
      if (take.renderer === take.sim.renderer) take.renderer.selectCineArchive(null);
      showDopplerChange('');
      spectrogram.reset();
      if (restore && previous.take.sim === sim()) {
        store.set({ frozen: previous.wasFrozen });
        cine.sync();
        if (previous.previousT !== null) cine.seek(previous.previousT, false);
      }
      presentReview();
    }
    // Rótulos, puerta y trazas se actualizan desde el mismo cuadro, incluso si la GPU sigue ocupada.
    function presentReview(): void {
      presentationDirty = true;
      drawAcquiredViews(sim(), performance.now(), false);
      drawHud(sim(), 0);
    }
    pwArchiveClose.onclick = () => {
      const row = reviewedPw?.detail;
      closePwReview(true);
      row?.querySelector('summary')?.focus({ preventScroll: true });
    };
    panel.onReviewPw = (take, detail) => {
      if (!take || !detail) {
        closePwReview(true);
        return;
      }
      if (reviewedPw?.detail === detail) return;
      if (take.sim !== sim() || take.renderer !== take.sim.renderer || gpu.lost) {
        banner.show('Cine guardado no disponible.', 3000);
        return;
      }
      // Entre dos filas se conserva la posición anterior a la primera revisión.
      reviewedPw = reviewedPw
        ? { ...reviewedPw, take, detail }
        : { take, wasFrozen: store.get().frozen, previousT: cine.cursorT(), detail };
      exam.review = take.kind;
      exam.sync();
      imageClick.cancelCaliper();
      store.set({ frozen: true, tool: 'none' });
      take.renderer.selectCineArchive(take.archive);
      pwArchiveLabel.textContent = `Toma guardada · ${territoryText(take.kind)}`;
      showDopplerChange('');
      spectrogram.reset();
      cine.sync();
      cine.tick();
      presentReview();
    };
    const spectralConsole = new SpectralConsole(
      measureBtn,
      sim,
      store,
      panel.measurements,
      dispatch,
      () => (cineSlider.value !== cineSlider.max ? cine.cursorT() : null) ?? sim().physiology.clock.t,
      () => drawTraces(sim()),
      holdBreath,
      async () => {
        const { SpectralEditor } = await import('./ui/panel/spectralEditor');
        return new SpectralEditor(
          $('pw-manual'),
          spectrumCanvas,
          () => spectrogram.axes,
          () => drawTraces(sim()),
        );
      },
    );
    cineSlider.addEventListener('input', () => spectralConsole.sync());
    let ecgRight = 0;
    let ecgSpan = 0;
    ecgCanvas.addEventListener('click', (e) => {
      if (!store.get().frozen || !ecgSpan) return;
      const rect = ecgCanvas.getBoundingClientRect();
      cine.seek(ecgT(e.clientX - rect.left, ecgRight, ecgSpan, rect.width));
      spectralConsole.sync();
    });
    session.equipment.subscribe((next, prev, cmd) => {
      spectralConsole.sync();
      if (cmd.type === 'mode') return;
      const f0 = sim().transducer.f0Doppler;
      const changed: string[] = [];
      if (next.color.enabled && next.color.prfHz !== prev.color.prfHz && !(cmd.type === 'color' && cmd.patch.prfHz !== undefined))
        changed.push(`Color ±${Math.round(nyquistVelocityCms(next.color.prfHz, f0))} cm/s`);
      if (next.pw.enabled && next.pw.prfHz !== prev.pw.prfHz && !(cmd.type === 'pw' && cmd.patch.prfHz !== undefined))
        changed.push(`PW ±${Math.round(sim().pwNyquistCms())} cm/s`);
      if (changed.length) showDopplerChange(`Escala limitada por la profundidad · ${changed.join(' · ')}`);
      else if (next.color.prfHz !== prev.color.prfHz || next.pw.prfHz !== prev.pw.prfHz) showDopplerChange('');
    });
    // calibres de la VCI en modo M sobre la franja (decisión 80)
    mCanvas.addEventListener('click', (e) => {
      const p = store.get().tool === 'mmode' ? mview.pick(e.clientX, e.clientY) : null;
      if (p) panel.addMPoint(p, mview.window());
    });

    // --- Estado de UI → sesión -------------------------------------------------------
    let freezeLayoutPending = false;
    store.subscribe((st, prev) => {
      if (st.mode !== prev.mode) {
        closePwReview(false);
        applyMode(st.mode);
      }
      if (st.frozen !== prev.frozen) {
        if (!st.frozen) closePwReview(false);
        sim().frozen = st.frozen;
        setPressed(freezeBtn, st.frozen);
        freezeBtn.querySelector('span')!.textContent = st.frozen ? 'Reanudar' : 'Congelar';
        freezeBtn.title = st.frozen ? 'Reanudar la exploración (Espacio)' : 'Congelar la imagen (Espacio)';
        // Hasta presentar el cine, conservar el aspecto adquirido de B y su anotación en el espacio disponible.
        glCanvas.style.height = overlay.style.height = 'auto';
        sectorWrap.style.overflow = 'clip';
        freezeLayoutPending = true;
        app.classList.toggle('frozen', st.frozen);
        showDopplerChange('');
        liveChip.textContent = st.frozen ? 'Congelado' : 'En vivo';
        liveChip.className = `chip ${st.frozen ? 'freeze' : 'live'}`;
      }
      if (st.audio !== prev.audio) setPressed(audioBtn, st.audio);
      audioBtn.hidden = !st.audio && !modeHasPw(st.mode);
      if (st.settings !== prev.settings) {
        if (!st.settings) closePwReview(true);
        settings.hidden = !st.settings;
        setPressed(settingsBtn, st.settings);
        settingsBtn.setAttribute('aria-expanded', String(st.settings));
      }
      if (st.torso !== prev.torso) {
        navBlock.hidden = !st.torso;
        setPressed(torsoBtn, st.torso);
      }
      if (st.caseId !== prev.caseId) {
        const error = session.loadCase(st.caseId);
        if (error) {
          // transaccional: sigue el caso anterior; el selector y el estado vuelven atrás, y el aviso dice cuál sigue
          const label = (id: string) => shownCaseLabel(id, st.debug, location.search);
          banner.show(`No se pudo cargar «${label(st.caseId)}»; sigue «${label(prev.caseId)}». Motivo: ${errorMessage(error)}`, 6000);
          caseSelect.value = prev.caseId;
          store.set({ caseId: prev.caseId });
        }
        showSelectedCase();
      }
      if (st.debug !== prev.debug) applyTeacherMode(st.debug);
      spectralConsole.sync();
      if (st.frozen !== prev.frozen) drawTraces(sim(), false);
    });

    // --- Tamaño de lienzos -------------------------------------------------------
    function fitCanvases(): void {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(320, Math.floor(sectorWrap.clientWidth * dpr));
      const h = Math.max(240, Math.floor(sectorWrap.clientHeight * dpr));
      if (glCanvas.width !== w || glCanvas.height !== h) {
        glCanvas.width = w;
        glCanvas.height = h;
        overlay.width = w;
        overlay.height = h;
      }
      fitTraceCanvases();
    }

    /** La consola y sus capturas pueden hacerse visibles entre adquisiciones GPU. */
    function fitTraceCanvases(): void {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const c of [ecgCanvas, spectrumCanvas, pwScaleCanvas, mCanvas, cutCanvas]) {
        // el corte se calcula por píxel en CPU: resolución 1× basta
        const k = c === cutCanvas ? 1 : dpr;
        const cw = Math.floor(c.clientWidth * k);
        const ch = Math.floor(c.clientHeight * k);
        if (cw > 0 && ch > 0 && (c.width !== cw || c.height !== ch)) {
          c.width = cw;
          c.height = ch;
          if (c === spectrumCanvas) spectrogram.reset();
        }
      }
    }
    window.addEventListener(
      'resize',
      () => {
        fitCanvases();
      },
      { signal },
    );

    // --- Bucle principal ---------------------------------------------------------
    let last = performance.now();
    let frames = 0;
    let frameTime = 0;
    let lastStatus = 0;
    /** Vueltas completas de JS (nunca se reinicia); la valla confirma aparte el primer cuadro GPU. */
    let loopFrames = 0;
    const firstGpuFrame = new FirstGpuFrame(startupTraceEnabled, markStartup);
    const gpuFramePacer = new GpuFramePacer();
    const errorBudget = new ErrorBudget();
    let loopDegraded = false;
    let eqPrevCpu: CutMapView['lastMap'] = null;
    let presentationDirty = true;
    let presentedCpuState: unknown[] = [];
    let presentedCutMap: unknown;
    let submittedGpuState: unknown[] = [];
    let submittedNavRevision = 0;
    // An unchanged 2D canvas must not keep submitting compositor work while the
    // software GPU is busy. Cut interaction invalidates its annotation in that turn.
    for (const event of ['pointermove', 'pointerleave', 'click', 'keydown'])
      cutCanvas.addEventListener(event, () => (presentationDirty = true), true);

    /** Una referencia de presentación para historial y captura; también se publica al pulsar «Medir». */
    function drawTraces(s: Simulator, allowGpu = true): void {
      fitTraceCanvases();
      const replay = reviewedPw?.take.replay;
      const t = replay?.end ?? s.physiology.clock.t;
      const pw = replay?.pw ?? s.pw;
      // el ECG siempre está a la vista (el espectro, solo con PW; la franja M, con el modo M) y comparte con ellos el
      // eje de tiempo; con el cine llevan el cursor de su cuadro y se desplazan con él (decisión 80)
      const secondsVisible = ecgCanvas.clientWidth / (pw.sweepMmS * 3.2);
      const cursorT = cine.cursorT();
      const tRight = traceRight(t, cursorT, secondsVisible);
      ecgRight = tRight;
      ecgSpan = secondsVisible;
      const stasis = replay ? replay.stasis : spectralConsole.stasis;
      drawEcg(ecgCanvas, s, secondsVisible, tRight, cursorT, stasis, replay);
      const baseline = replay?.baseline ?? s.pwDisplayBaseline;
      spectrogram.draw(
        s,
        replay?.columns ?? s.spectral.columns,
        tRight,
        secondsVisible,
        cursorT,
        replay?.overlay ?? spectralConsole.overlay ?? panel.captureOverlay,
        baseline,
        replay ? null : spectralConsole.calipers,
        stasis,
        replay,
      );
      if (pw.enabled) {
        drawVelocityRuler(pwScaleCanvas, replay?.nyquist ?? s.pwNyquistCms(), baseline, pw.invert);
        if (!replay) spectralConsole.refreshPresentation();
      }
      const m = !replay && s.mmode.enabled;
      const empty = m && s.renderer.mStrip.count < 2;
      // Congelada antes de llenarse, la franja no se puede medir: lo dicen ella y el botón.
      const notice = empty && s.frozen ? 'Franja M vacía: reanuda' : '';
      measureBtn.title = exam.step === 'ivc' ? notice : '';
      if (m) {
        setUnavailable(measureBtn, exam.step === 'ivc' && (gpu.lost || empty));
        if (allowGpu && !gpu.lost) mview.draw(s.renderer, tRight, secondsVisible, cursorT, panel.mMarks, notice);
      }
    }

    /** Presentar el estado adquirido en CPU no necesita otra adquisición ni otro dibujo 3D. */
    function drawAcquiredViews(s: Simulator, now: number, allowGpu: boolean): void {
      fitTraceCanvases();
      // Always service the Worker, including progress, cancellation and new maps.
      if (!gpu.lost) cutMap?.draw(s, now, 8, allowGpu);
      const r = s.renderer;
      let side = 0;
      if (!s.frozen && !gpu.lost && r.displayedFrame) {
        const count = s.transducer.lines;
        const third = Math.floor(count / 3);
        // θ positivo queda a la izquierda. Una banda de recuperación evita avisos repetidos en el límite.
        const left = r.meanCoupling(count - third) < (contactSide & 1 ? 0.55 : 0.3);
        const right = r.meanCoupling(0, third) < (contactSide & 2 ? 0.55 : 0.3);
        side = (left ? 1 : 0) + (right ? 2 : 0);
      }
      showContactWarning(side);
      const map = cutMap?.lastMap?.map;
      const state = [
        s,
        s.renderer.displayedFrame,
        s.equipment,
        s.pwChain.revision,
        store.get(),
        s.physiology.clock.t,
        panel.captureOverlay,
        spectralConsole.overlay,
        spectralConsole.calipers,
        spectralConsole.stasis,
        reviewedPw,
        panel.mMarks,
        panel.mMarks.length,
        imageClick.marks,
        overlay.width,
        overlay.height,
        ecgCanvas.width,
        ecgCanvas.height,
        spectrumCanvas.width,
        spectrumCanvas.height,
        mCanvas.width,
        mCanvas.height,
        allowGpu && s.mmode.enabled,
      ];
      const tracesChanged = presentationDirty || !state.every((value, i) => value === presentedCpuState[i]);
      if (!tracesChanged && map === presentedCutMap) return;
      presentationDirty = false;
      presentedCpuState = state;
      presentedCutMap = map;
      // Un mapa nuevo solo invalida el contorno anatómico, no ECG/espectro/M.
      if (tracesChanged) drawTraces(s, allowGpu);
      drawOverlay(overlay, s, reviewedPw?.take.replay.pw.angleCorrection);
      if (!reviewedPw) imageClick.drawMarks(overlay);
      cutMap?.drawHighlight(overlay, s, !gpu.lost);
    }

    function drawHud(s: Simulator, dt: number): void {
      const h = hudText({
        patientLabel: shownCaseLabel(s.patient.id, store.get().debug, location.search),
        frozen: s.frozen,
        heartRateBpm: reviewedPw
          ? 60 / (s.renderer.displayedAnatomy?.sample ?? s.sample).rr
          : heartRate.update(s.sample.lastR, s.sample.rr, dt),
        atrialFibrillation: s.patient.rhythm === 'atrial-fibrillation',
        transducerMHz: s.transducer.f0B / 1e6,
        ...hudImage(s),
        gate: s.displayedPwCursor,
        mSweepMmS: s.displayedMLine === undefined ? undefined : s.pw.sweepMmS,
      });
      renderLines(hud.tl, h.topLeft);
      renderLines(hud.tr, h.topRight);
      renderLines(hud.br, h.bottomRight);
    }

    function frame(now: number, dt: number): boolean {
      if (loopFrames === 0) markStartup('frame:begin');
      const s = sim();
      // El espectro ya está a su tamaño. Reencuadrar B y su anotación juntos cuando la GPU admite presentar.
      if (freezeLayoutPending) {
        freezeLayoutPending = false;
        glCanvas.style.height = overlay.style.height = sectorWrap.style.overflow = '';
      }
      fitCanvases();
      if (loopFrames === 0) markStartup('advance:begin');
      s.advance(dt, { keepContact: true });
      if (loopFrames === 0) markStartup('advance:ready');
      const comparisonOpen = panel.venousComparisonOpen;
      if (comparisonOpen) panel.renderVenous();
      // El visor es modal: no gastar GPU en imágenes ocultas. El reloj y la adquisición IQ
      // siguen en advance; al cerrar se vuelve a dibujar el estado actual, sin cambiar frozen.
      // Si ya se adquiría M, mantener sus columnas y cine: no fabricar un hueco temporal.
      if ((!comparisonOpen || s.mmode.enabled) && !gpu.lost) {
        if (loopFrames === 0) markStartup('ultrasound:begin');
        s.render();
        // La GPU empieza ya con la ecografía: lo que sigue en este cuadro (3D, trazas, rótulos) es CPU y no debe retrasarla.
        s.renderer.gl.flush();
        if (loopFrames === 0) markStartup('ultrasound:ready');
        firstGpuFrame.submit(s.renderer.gl);
        cine.tick();
      }
      if (!comparisonOpen && store.get().torso) {
        // El 3D muestra la misma pose que la imagen de este cuadro y también entra ya en la GPU.
        const drawn = nav?.renderRevision;
        nav?.draw();
        if (nav && nav.renderRevision !== drawn) nav.gpuContext.flush();
      }
      // Con la ecografía y el 3D ya en la GPU: teclas mantenidas, animación hacia una ventana y el contacto de la pose
      // pedida. La pose nueva se ve en el cuadro siguiente.
      input.tick(dt);
      probeAnimator.tick(dt);
      s.settleContact();
      if (!comparisonOpen) drawAcquiredViews(s, now, true);
      const t = s.physiology.clock.t;
      drawHud(s, dt);
      frames++;
      frameTime += dt;
      if (now - lastStatus > 250) {
        lastStatus = now;
        lastFps = frames / Math.max(1e-3, frameTime);
        const statusText = `${lastFps.toFixed(0)} fps · t ${t.toFixed(1)} s`;
        if (status.textContent !== statusText) status.textContent = statusText;
        frames = 0;
        frameTime = 0;
        // Comprobación TS ↔ GLSL en vivo (solo docente): mapa GPU vs mapa del Worker, misma rejilla.
        // La lectura GPU es asíncrona: el mapa devuelto se compara con la instantánea CPU anterior.
        if (comparisonOpen) {
          eqPrevCpu = null;
          panel.setEquivalence(null);
        } else if (store.get().debug && !gpu.lost) {
          const cpu = cutMap?.lastMap ?? null;
          const gpuMap = cpu ? s.gpuTissueMap(cpu) : null;
          panel.setEquivalence(gpuMap && eqPrevCpu ? compareTissueGrids(eqPrevCpu.map, gpuMap) : null);
          eqPrevCpu = cpu;
        }
        panel.renderDebug();
        panel.sync(); // la pose y el acoplamiento cambian con el ratón; el equipo avisa por su cuenta
        // Una toma pendiente espera a que se vuelva a ver la imagen que congela.
        if (s.pw.enabled) spectralConsole.tick(!comparisonOpen && !gpu.lost);
        markPlane.disabled = !s.renderer.displayedAnatomy;
        exam.sync();
      }
      const state = [s.renderer, s.renderer.cineShownFrame, nav?.renderRevision, presentedCpuState, gpu.lost];
      // Una pausa estable no envía comandos: no fabricar una valla/flush.
      // Cine, tamaño, cámara, modos y recuperación invalidan esta identidad.
      // Docente/visor y los dos primeros cuadros conservan el drenaje completo.
      const work = loopFrames < 2 || !s.frozen || comparisonOpen || store.get().debug || state.some((v, i) => v !== submittedGpuState[i]);
      submittedGpuState = state;
      return work;
    }

    /**
     * Adquisición de un cuadro (con la GPU libre): avanza, dibuja y envía la ecografía y el 3D, y deja su valla en vuelo. La
     * llaman el RAF y la comprobación temprana de la valla (decisión 405).
     */
    function acquire(now: number): void {
      // Solo se llega aquí con las vallas drenadas. La carga de red del 3D ocurre fuera del turno.
      const mount = store.get().torso ? mountNavigator : undefined;
      if (mount && !navigatorTurnRequested) {
        navigatorTurnRequested = true;
        void gpuTurns.prepare(1);
        if (!gpuTurns.ready) return;
      }
      // Acumular el tiempo entre cuadros adquiridos, con el mismo techo de 0,25 s.
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      // undefined conserva el drenaje conservador si frame lanza tras enviar trabajo parcial.
      let gpuWork: boolean | undefined;
      let preparedContext: WebGL2RenderingContext | undefined;
      try {
        if (mount) mountNavigator = undefined;
        preparedContext = mount?.();
        gpuWork = frame(now, dt);
      } finally {
        // Drain even a partially submitted frame before another page prepares
        // contexts. No lease is released merely because JS returned or threw.
        try {
          if (gpuWork !== false || preparedContext) {
            const contexts = [sim().renderer.gl];
            if (preparedContext) contexts.push(preparedContext);
            if (nav && (gpuWork === undefined || nav.renderRevision !== submittedNavRevision)) contexts.push(nav.gpuContext);
            gpuFramePacer.submit(...contexts);
            submittedNavRevision = nav?.renderRevision ?? 0;
          }
        } finally {
          // submit puede lanzar después de crear una valla válida: el turno
          // debe registrarse también para poder liberarlo cuando termine.
          gpuTurns.submitted();
          if (gpuWork === false && !preparedContext) gpuTurns.completed();
        }
      }
      loopFrames++;
      if (loopFrames === 1) markStartup('frame:first');
      if (loopFrames === 2) {
        markStartup('frame:second');
        loadNavigator();
      }
      if (loopDegraded) {
        loopDegraded = false; // se recuperó: el aviso de error persistente ya no aplica
        if (!gpu.lost) banner.hide();
      }
    }

    /**
     * Comprobación temprana de la valla (decisión 405): si el RAF encontró la GPU ocupada, se mira cada ~1 ms hasta el refresco
     * siguiente y, en cuanto termina, se adquiere sin esperar otra RAF. Sigue habiendo un solo cuadro en vuelo (decisión 342); solo
     * se aprovecha el resto del intervalo. La arma únicamente el RAF: con la pestaña oculta no dibuja nada.
     */
    let earlyCheck = 0;
    let earlyFrom = 0;
    function armEarlyCheck(): void {
      if (earlyCheck) return;
      earlyFrom = performance.now();
      earlyCheck = window.setTimeout(checkEarly, 1);
    }
    function checkEarly(): void {
      earlyCheck = 0;
      try {
        if (!gpuFramePacer.inFlight) return;
        if (!gpuFramePacer.settled()) {
          if (performance.now() - earlyFrom < EARLY_CHECK_MS) earlyCheck = window.setTimeout(checkEarly, 1);
          return;
        }
        const gpuReady = gpuFramePacer.ready();
        if (!gpuFramePacer.inFlight) gpuTurns.completed();
        if (gpuReady && gpuTurns.ready) acquire(performance.now());
      } catch (e) {
        if (!gpuFramePacer.inFlight) gpuTurns.dispose();
        errorLog.report(e instanceof NonFiniteStateError ? 'fisiología' : 'bucle', e);
      }
    }

    function loop(now: number): void {
      if (earlyCheck) {
        clearTimeout(earlyCheck);
        earlyCheck = 0;
      }
      try {
        firstGpuFrame.poll();
        const gpuReady = gpuFramePacer.ready();
        if (!gpuFramePacer.inFlight) gpuTurns.completed();
        if (!gpuReady || !gpuTurns.ready) {
          // El Worker, los rótulos y las franjas 2D siguen presentando la instantánea
          // disponible. No encolar ecografía, 3D ni la conversión GPU del modo M.
          if (!panel.venousComparisonOpen) drawAcquiredViews(sim(), now, false);
          if (gpuFramePacer.inFlight) armEarlyCheck();
          requestAnimationFrame(loop);
          return;
        }
        acquire(now);
      } catch (e) {
        if (!gpuFramePacer.inFlight) gpuTurns.dispose();
        errorLog.report(e instanceof NonFiniteStateError ? 'fisiología' : 'bucle', e);
        if (errorBudget.fail(now)) {
          // Error persistente: avisar y reintentar a 1 Hz en vez de detener la aplicación para siempre
          loopDegraded = true;
          banner.show(`Error persistente en el bucle (se reintenta cada segundo): ${errorMessage(e)}`);
          setTimeout(() => requestAnimationFrame(loop), 1000);
          return;
        }
      }
      requestAnimationFrame(loop);
    }
    fitCanvases();
    markStartup('loop:scheduled');
    requestAnimationFrame(loop);
  } catch (error) {
    gpuTurns.dispose();
    throw error;
  }
}
