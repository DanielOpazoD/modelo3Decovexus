import { EQUIPMENT_LIMITS } from '../../app/equipment';
import { PW_WALL_FILTER_MIN_HZ } from '../../core/highPass';
import { nyquistVelocityCms, velocityFromShiftMmS } from '../../core/units';
import { dopplerScaleBounds, dopplerScaleCommand, windowPwPrfHz } from '../../app/dopplerScale';
import { button, controlId, element, note, row, slider } from '../controls';
import type { PanelContext } from './context';

/** Subpaneles de Doppler; el panel muestra el que corresponde al modo activo (los dos en tríplex). */
export interface DopplerPanels {
  empty: HTMLElement;
  color: HTMLElement[];
  pw: HTMLElement[];
}

/**
 * Barrido de las franjas (25/50/100 mm/s): rótulo, botonera y unidad en una fila. Uno solo para el espectro, el
 * ECG y el modo M (decisión 80), que comparten el eje de tiempo.
 */
export function sweepRow(ctx: PanelContext, parent: HTMLElement): void {
  const r = element('div');
  r.className = 'field-row';
  const sl = element('span');
  sl.className = 'grow';
  sl.id = controlId('barrido');
  sl.textContent = 'Barrido';
  r.appendChild(sl);
  ctx
    .segmented<'25' | '50' | '100'>(
      r,
      [
        ['25', '25'],
        ['50', '50'],
        ['100', '100'],
      ],
      () => String(ctx.sim().pw.sweepMmS) as '25' | '50' | '100',
      (v) => ctx.dispatch({ type: 'pw', patch: { sweepMmS: Number(v) } }),
    )
    .setAttribute('aria-labelledby', sl.id);
  const unit = element('span');
  unit.className = 'unit';
  unit.textContent = 'mm/s';
  r.appendChild(unit);
  parent.appendChild(r);
}

/** En tríplex ambos modos conservan sus mandos diarios. Solo se abre un grupo de ajustes cada vez. */
export function buildDopplerTab(ctx: PanelContext, p: HTMLElement): DopplerPanels {
  const s = ctx.sim;
  const empty = row(p);
  empty.classList.add('empty');
  const c = ctx.section(p, 'Doppler color', {
    info: 'Mueve la caja arrastrando o con Tab y flechas. En tríplex sigue a la puerta PW. Si el color pasa de rojo a azul, sube la escala para descartar aliasing. El filtro atenúa el flujo lento. El ángulo de la sonda influye en el color.',
  });
  const color = row(c);
  ctx.track(
    slider(color, {
      label: 'Escala',
      min: dopplerScaleBounds('color')[0],
      max: dopplerScaleBounds('color')[1],
      step: 1,
      get: () => Math.round(nyquistVelocityCms(s().color.prfHz, s().transducer.f0Doppler)),
      set: (v, drag) => ctx.dispatch(dopplerScaleCommand(s().equipment, s().profile, 'color', v, drag)),
      format: (v) => `±${v} cm/s`,
    }),
  );
  ctx.track(
    slider(color, {
      label: 'Ganancia',
      ...EQUIPMENT_LIMITS.colorGainDb,
      get: () => s().color.gainDb,
      set: (v) => ctx.dispatch({ type: 'color', patch: { gainDb: v } }),
      format: (v) => `${v} dB`,
    }),
  );

  const w = ctx.section(p, 'Doppler pulsado', {
    info: 'Coloca la puerta arrastrando o con Tab y flechas. La autoescala encuadra el trazado. El RVSI mide las pausas de la vena.',
  });
  const vessel = row(w);
  const target = element('select');
  target.id = 'pw-target';
  target.className = 'grow';
  target.setAttribute('aria-label', 'Vaso PW');
  // el paso del examen lo fija; el alumno puede cambiarlo, y equivocarse de vaso
  target.append(new Option('Elige el vaso', ''), new Option('Suprahepática', 'hepatic'), new Option('Porta', 'portal'));
  target.append(new Option('Vena interlobar', 'renal'));
  vessel.append(target);
  const autoScale = button(
    vessel,
    'Autoescala',
    () => {
      const enable = s().pw.scaleAuto === false;
      // Una señal ya plegada puede parecer lenta. Reabrir el rango del preajuste permite observar ambos sentidos.
      ctx.dispatch({ type: 'pw', patch: { ...(enable && { prfHz: windowPwPrfHz(s().transducer.f0Doppler) }), scaleAuto: enable } });
    },
    () => s().pw.scaleAuto !== false,
  );
  ctx.track({
    sync: () => {
      // Encuadra la vena elegida: en el paso de la cava no hay ninguna.
      autoScale.el.hidden = !target.value;
      autoScale.sync();
    },
  });
  const pw = row(w);
  ctx.track(
    slider(pw, {
      label: 'Escala',
      // En cm/s rotulados, como el pie y la regla: la corrección angular reescala la cifra y sus límites.
      min: () => dopplerScaleBounds('pw', s().pw.angleCorrection)[0],
      max: () => dopplerScaleBounds('pw', s().pw.angleCorrection)[1],
      step: 1,
      get: () => Math.round(s().pwNyquistCms()),
      set: (v, drag) => ctx.dispatch(dopplerScaleCommand(s().equipment, s().profile, 'pw', v, drag)),
      format: (v) => `±${v} cm/s`,
    }),
  );
  ctx.track(
    slider(pw, {
      label: 'Ganancia',
      ...EQUIPMENT_LIMITS.gainDb,
      get: () => s().pw.gainDb,
      set: (v) => ctx.dispatch({ type: 'pw', patch: { gainDb: v } }),
      format: (v) => `${v} dB`,
    }),
  );
  ctx.track(
    slider(w, {
      label: 'Puerta',
      min: 1,
      max: 10,
      step: 0.5,
      get: () => s().pw.gateMm,
      set: (v) => ctx.dispatch({ type: 'pw', patch: { gateMm: v } }),
      format: (v) => `${v.toFixed(1).replace('.', ',')} mm`,
    }),
  );

  const colorSettings = ctx.section(p, 'Ajustes de Color', { collapsed: true });
  ctx.track(
    slider(colorSettings, {
      label: 'Filtro de pared',
      min: 20,
      max: 400,
      step: 10,
      get: () => s().color.wallFilterHz,
      set: (v) => ctx.dispatch({ type: 'color', patch: { wallFilterHz: v } }),
      format: (v) => `${Math.round(v)} Hz`,
    }),
  );
  const cutoff = note(colorSettings);
  ctx.track({
    sync: () => {
      const hz = s().color.wallFilterHz;
      const velocity = velocityFromShiftMmS(hz, s().transducer.f0Doppler, 0) / 10;
      cutoff.textContent = `Filtro ${Math.round(hz)} Hz ≈ ${velocity.toFixed(1).replace('.', ',')} cm/s axiales. Atenuación gradual. No es un límite de velocidad absoluta.`;
    },
  });
  const cr = row(colorSettings);
  ctx.track(
    button(
      cr,
      'Invertir mapa',
      () => ctx.dispatch({ type: 'color', patch: { invert: !s().color.invert } }),
      () => s().color.invert,
    ),
  );
  const box = element('div');
  box.className = 'field-row stepper';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Tamaño de la caja de color');
  const boxLabel = element('span');
  boxLabel.textContent = 'Caja';
  box.appendChild(boxLabel);
  button(box, '−', () => ctx.dispatch({ type: 'scaleColorBox', factor: 1 / 1.15 })).el.setAttribute('aria-label', 'Achicar la caja');
  button(box, '+', () => ctx.dispatch({ type: 'scaleColorBox', factor: 1.15 })).el.setAttribute('aria-label', 'Agrandar la caja');
  cr.appendChild(box);

  const pwSettings = ctx.section(p, 'Ajustes de PW', {
    collapsed: true,
    info: 'La corrección angular solo cambia la velocidad rotulada. La señal adquirida se conserva.',
  });
  ctx.track(
    slider(pwSettings, {
      label: 'Línea de base',
      min: -0.45,
      max: 0.45,
      step: 0.05,
      get: () => s().pwDisplayBaseline,
      set: (v) => ctx.dispatch({ type: 'pw', patch: { baselineShift: v } }),
      format: (v) => `${(v * 100).toFixed(0)} %`,
    }),
  );
  ctx.track(
    slider(pwSettings, {
      label: 'Filtro de pared',
      min: PW_WALL_FILTER_MIN_HZ,
      max: 300,
      step: 5,
      get: () => s().pw.wallFilterHz,
      set: (v) => ctx.dispatch({ type: 'pw', patch: { wallFilterHz: v } }),
      format: (v) => `${Math.round(v)} Hz`,
    }),
  );
  const actions = row(pwSettings);
  ctx.track(
    button(
      actions,
      'Base automática',
      () =>
        ctx.dispatch({
          type: 'pw',
          patch: s().pw.baselineAuto === false ? { baselineAuto: true } : { baselineAuto: false, baselineShift: s().pwDisplayBaseline },
        }),
      () => s().pw.baselineAuto !== false,
    ),
  );
  ctx.track(
    button(
      actions,
      'Invertir espectro',
      () => ctx.dispatch({ type: 'pw', patch: { invert: !s().pw.invert } }),
      () => s().pw.invert,
    ),
  );

  sweepRow(ctx, pwSettings);
  ctx.track(
    slider(pwSettings, {
      label: 'Corrección angular',
      min: -80,
      max: 80,
      step: 1,
      get: () => (s().pw.angleCorrection * 180) / Math.PI,
      set: (v) => ctx.dispatch({ type: 'pw', patch: { angleCorrection: (v * Math.PI) / 180 } }),
      format: (v) => `${v.toFixed(0)}°`,
    }),
  );
  ctx.track(
    slider(pwSettings, {
      label: 'Volumen del audio',
      min: 0,
      max: 1,
      step: 0.05,
      get: () => s().audio.volume,
      set: (v) => s().audio.setVolume(v),
      format: (v) => `${(v * 100).toFixed(0)} %`,
    }),
  );

  const toggle = (body: HTMLElement) => body.parentElement!.querySelector<HTMLButtonElement>('button.section-toggle')!;
  // El botón de arranque desaparece al activar un modo. El foco sigue en el panel, incluso si estaba plegado.
  const activate = (mode: 'color' | 'pw', body: HTMLElement) => {
    ctx.store.set({ mode, tab: 'doppler' });
    const head = toggle(body);
    if (head.ariaExpanded === 'false') head.click();
    head.focus();
  };
  button(empty, 'Activar Color', () => activate('color', c)).el.ariaKeyShortcuts = 'C';
  button(empty, 'Activar PW', () => activate('pw', w)).el.ariaKeyShortcuts = 'P';
  const settings = [toggle(colorSettings), toggle(pwSettings)];
  for (const head of settings) {
    head.addEventListener('click', () => {
      if (head.ariaExpanded === 'true') settings.find((other) => other !== head && other.ariaExpanded === 'true')?.click();
    });
  }
  return { empty, color: [c.parentElement!, colorSettings.parentElement!], pw: [w.parentElement!, pwSettings.parentElement!] };
}
