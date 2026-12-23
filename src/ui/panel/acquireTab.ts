import { shownCaseLabel } from '../../app/blindMode';
import type { RespiratoryPattern } from '../../physiology/patientState';
import { PROBE_LIFT_LIMITS } from '../../probe/probe';
import { note, slider } from '../controls';
import type { PanelContext } from './context';
import { sweepRow } from './dopplerTab';
import { buildImageAdvanced, IMAGE_ADVANCED_INFO } from './imageControls';
import { buildProbePositionCopy } from './probePosition';

/**
 * Pestaña Adquirir: la sonda (ángulos y presión), la respiración y los mandos avanzados de la imagen, plegados;
 * arriba, con el modo M, su barrido (decisión 80). La profundidad y la ganancia están en la barra inferior y las
 * ventanas, en los pasos del examen. Devuelve la sección del modo M, que el panel muestra solo en ese modo.
 */
export function buildAcquireTab(ctx: PanelContext, p: HTMLElement): HTMLElement {
  const s = ctx.sim;
  const m = ctx.section(p, 'Modo M', {
    info: 'Arrastra la línea M sobre la imagen, haz clic donde la quieras o, con la imagen enfocada (Tab), muévela con ← →: cada cuadro copia esa línea, con los grises de la imagen, a la franja de abajo. Para la colapsabilidad de la VCI, pulsa Medir.',
  });
  sweepRow(ctx, m);

  const probe = ctx.section(p, 'Sonda', {
    info: 'Arrastra la piel 3D o el sector 2D. W A S D desliza · Q E rota · ← → bascula · ↑ ↓ inclina · R F presión · ⇧ fino.',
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
      format: (v) => `${v.toFixed(1)} mm`,
    }),
  );
  const pos = note(probe);
  ctx.track({
    sync: () =>
      (pos.textContent = `φ ${((s().pose.phi * 180) / Math.PI).toFixed(0)}° · z ${(s().pose.z / 10).toFixed(1)} cm · acoplamiento ${(s().renderer.meanCoupling() * 100).toFixed(0)} %`),
  });
  buildProbePositionCopy(ctx, probe);

  buildRespirationControls(ctx, p);

  buildImageAdvanced(ctx, ctx.section(p, 'Imagen', { collapsed: true, info: IMAGE_ADVANCED_INFO }));
  return m.parentElement!;
}

/** Las cuatro maniobras; la apnea espiratoria, la del Doppler, se pide también en la barra. */
export function buildRespirationControls(ctx: PanelContext, p: HTMLElement): void {
  const s = ctx.sim;
  const resp = ctx.section(p, 'Respiración', {
    info: 'La cava se mide respirando; el Doppler, en apnea espiratoria (también en la barra). El corazón, el flujo y el reloj continúan.',
  });
  const info = note(resp);
  ctx.track({
    sync: () => {
      const { patient, breathing } = s();
      info.textContent = `${shownCaseLabel(patient.id, ctx.store.get().debug)} · FC ${patient.heartRateBpm} lpm · ${breathing ? `resp ${patient.respiratoryRateMin}/min` : 'en apnea'}`;
    },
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
      () => s().patient.respiratoryPattern,
      (v) => ctx.setRespiration(v),
    )
    .classList.add('grid2');
}
