import type { RespiratoryPattern } from '../../physiology/patientState';
import { PROBE_LIFT_LIMITS } from '../../probe/probe';
import { button, note, row, slider } from '../controls';
import type { PanelContext } from './context';
import { sweepRow } from './dopplerTab';
import { buildImageAdvanced, IMAGE_ADVANCED_INFO } from './imageControls';
import { buildProbePositionCopy } from './probePosition';

/**
 * La sonda empieza abierta. La profundidad, la ganancia y la apnea espiratoria siguen en la barra.
 * Devuelve la sección de barrido que el panel muestra solo en modo M.
 */
export function buildAcquireTab(ctx: PanelContext, p: HTMLElement): HTMLElement {
  const s = ctx.sim;
  const m = ctx.section(p, 'Modo M', {
    collapsed: true,
    info: 'Arrastra la línea M, haz clic donde la quieras o, con la imagen enfocada (Tab), usa ← →. Mide la VCI en la franja M.',
  });
  sweepRow(ctx, m);

  const probe = ctx.section(p, 'Sonda', {
    info: 'Arrastra la piel 3D o el sector 2D. W A S D desliza · Q E rota · ← → bascula · ↑ ↓ inclina · R F presión. Mantén Mayús para afinar con el teclado.',
  });
  const deg = (v: number) => `${v.toFixed(0)}°`;
  ctx.track(
    slider(probe, {
      label: 'Rotación',
      min: -180,
      max: 180,
      step: 1,
      get: () => (s().pose.yaw * 180) / Math.PI,
      set: (v) => ctx.setPose({ ...s().pose, yaw: (v * Math.PI) / 180 }),
      format: deg,
    }),
  );
  ctx.track(
    slider(probe, {
      label: 'Inclinación',
      min: -180,
      max: 180,
      step: 1,
      get: () => (s().pose.tilt * 180) / Math.PI,
      set: (v) => ctx.setPose({ ...s().pose, tilt: (v * Math.PI) / 180 }),
      format: deg,
    }),
  );
  ctx.track(
    slider(probe, {
      label: 'Basculación',
      min: -180,
      max: 180,
      step: 1,
      get: () => (s().pose.rock * 180) / Math.PI,
      set: (v) => ctx.setPose({ ...s().pose, rock: (v * Math.PI) / 180 }),
      format: deg,
    }),
  );
  ctx.track(
    slider(probe, {
      label: 'Presión',
      min: -PROBE_LIFT_LIMITS.max,
      max: -PROBE_LIFT_LIMITS.min,
      step: 0.5,
      get: () => -s().pose.lift,
      set: (v) => ctx.setPose({ ...s().pose, lift: -v }),
      format: (v) => `${v < 0 ? 'Separación ' : v > 0 ? 'Compresión ' : ''}${Math.abs(v).toFixed(1).replace('.', ',')} mm`,
    }),
  );
  note(probe, 'En cada barra, ← → ajustan 1° o 0,5 mm.');
  const reset = row(probe);
  reset.id = 'probe-reset';
  ctx.track(button(reset, 'Poner ángulos y presión a cero', () => ctx.setPose({ ...s().pose, yaw: 0, rock: 0, tilt: 0, lift: 0 })));
  buildRespirationControls(ctx, p);
  buildImageAdvanced(ctx, ctx.section(p, 'Imagen', { collapsed: true, info: IMAGE_ADVANCED_INFO }));

  const technical = ctx.section(p, 'Datos técnicos', { collapsed: true });
  const pos = note(technical);
  pos.id = 'probe-position';
  ctx.track({
    sync: () =>
      (pos.textContent = `φ ${((s().pose.phi * 180) / Math.PI).toFixed(0)}° · z ${(s().pose.z / 10).toFixed(1).replace('.', ',')} cm · acoplamiento ${(s().renderer.meanCoupling() * 100).toFixed(0)} %`),
  });
  buildProbePositionCopy(ctx, technical);
  return m.parentElement!;
}

/** Las cuatro maniobras; la apnea espiratoria, la del Doppler, se pide también en la barra. */
export function buildRespirationControls(ctx: PanelContext, p: HTMLElement): void {
  const resp = ctx.section(p, 'Respiración', {
    collapsed: true,
    info: 'La cava se mide respirando; el Doppler, en apnea espiratoria, también en la barra.',
  });
  ctx
    .segmented<RespiratoryPattern>(
      resp,
      [
        ['quiet', 'Tranquila'],
        ['deep', 'Profunda'],
        ['apnea-expiratory', 'Apnea espiratoria'],
        ['apnea-inspiratory', 'Apnea inspiratoria'],
      ],
      () => ctx.sim().patient.respiratoryPattern,
      (v) => ctx.setRespiration(v),
    )
    .classList.add('grid2');
}
