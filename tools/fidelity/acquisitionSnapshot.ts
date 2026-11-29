import type { StartPoint } from '../../src/app/startPoints';

/** Callback serializable: inspect the frame that was actually presented, not a worker result. */
export function acquisitionSnapshot(view: StartPoint['id']) {
  const hooks = window.__vexusTest!;
  const sim = hooks.sim();
  // Freezing the live image seals it without selecting a replay index.
  const shown = sim.renderer.cineShownFrame ?? (sim.renderer.cineCount ? sim.renderer.cineFrame(sim.renderer.cineCount - 1) : null);
  const anatomy = sim.renderer.displayedAnatomy;
  if (!sim.frozen || !shown || !anatomy) throw new Error('Acquisition must be frozen with a presented frame');
  return structuredClone({
    schemaVersion: 3,
    view,
    caseId: sim.patient.id,
    seed: anatomy.seed,
    liveSeed: sim.patient.seed,
    patient: sim.patient,
    sample: anatomy.sample,
    anatomyMode: sim.scene.identity.person === 's0028' ? 's0028' : sim.scene.hasAbdominalAtlas ? 'atlas' : 'legacy',
    pose: anatomy.pose,
    livePose: sim.pose,
    presentedFrame: shown.n,
    loopFrames: hooks.framesRendered(),
    acquiredTimeSeconds: shown.t,
    presentedSampleTimeSeconds: anatomy.sample.t,
    clock: { step: sim.physiology.clock.step, dtSeconds: sim.physiology.clock.dt, timeSeconds: sim.sample.t },
    frame: anatomy.frame,
    currentFrame: sim.frame,
    compression: anatomy.compression,
    respiration: { pattern: sim.patient.respiratoryPattern, ...anatomy.sample.resp },
    transducer: anatomy.transducer,
    liveTransducer: sim.transducer,
    bmode: sim.displayed.bmode,
    color: sim.displayed.color,
    pw: sim.pw,
    compound: sim.renderer.compoundState(),
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    errors: hooks.loggedErrors(),
  });
}

export type AcquisitionSnapshot = ReturnType<typeof acquisitionSnapshot>;

/** Identity checks protect the instrument; they do not certify anatomy or clinical fidelity. */
export function validateAcquisition(
  snapshot: Pick<
    AcquisitionSnapshot,
    | 'anatomyMode'
    | 'caseId'
    | 'color'
    | 'presentedFrame'
    | 'acquiredTimeSeconds'
    | 'presentedSampleTimeSeconds'
    | 'errors'
    | 'frame'
    | 'currentFrame'
    | 'schemaVersion'
    | 'pose'
    | 'livePose'
    | 'seed'
    | 'liveSeed'
    | 'transducer'
    | 'liveTransducer'
  >,
  expected: { anatomy: string; caseId: string; time?: number; receiverFrame?: number },
): void {
  if (snapshot.schemaVersion !== 3) throw new Error('Acquisition lacks separate acquired and live pose/seed provenance');
  if (!Number.isFinite(snapshot.seed) || !Number.isFinite(snapshot.liveSeed) || snapshot.seed !== snapshot.liveSeed)
    throw new Error('Presented seed differs from the live patient');
  const acquired = snapshot.transducer,
    live = snapshot.liveTransducer;
  if (!acquired || !live || !['convex', 'phased'].includes(acquired.type) || acquired.type !== live.type)
    throw new Error('Invalid or different transducer provenance');
  for (const key of [
    'curvatureRadius',
    'footprintMm',
    'elevationMm',
    'halfSector',
    'lines',
    'f0B',
    'f0Doppler',
    'elevationFocusMm',
  ] as const) {
    const a = acquired[key],
      b = live[key];
    // An infinite radius is the documented planar limit; other settings must be finite.
    if (!(Number.isFinite(a) || (key === 'curvatureRadius' && a === Infinity)) || a !== b)
      throw new Error('Presented transducer differs from the live profile');
  }
  if (!Number.isSafeInteger(acquired.lines) || acquired.lines < 1) throw new Error('Invalid transducer line count');
  if (snapshot.anatomyMode !== expected.anatomy || snapshot.caseId !== expected.caseId) throw new Error('Unexpected acquisition domain');
  if (snapshot.color.enabled) throw new Error('B-mode audit requires color disabled');
  if (!Number.isSafeInteger(snapshot.presentedFrame) || snapshot.presentedFrame < 1) throw new Error('Invalid presented frame');
  if (
    expected.receiverFrame !== undefined &&
    (!Number.isSafeInteger(expected.receiverFrame) || expected.receiverFrame < 1 || snapshot.presentedFrame !== expected.receiverFrame)
  )
    throw new Error('Presented image differs from the registered receiver phase');
  if (
    !Number.isFinite(snapshot.acquiredTimeSeconds) ||
    !Number.isFinite(snapshot.presentedSampleTimeSeconds) ||
    Math.abs(snapshot.acquiredTimeSeconds - snapshot.presentedSampleTimeSeconds) > 1e-9
  )
    throw new Error('Presented anatomy and signal times differ');
  if (expected.time !== undefined && (!Number.isFinite(expected.time) || Math.abs(snapshot.acquiredTimeSeconds - expected.time) > 1e-9))
    throw new Error('Static acquisition did not reach its requested time');
  if (snapshot.errors.length) throw new Error('Acquisition contains renderer errors');
  // An animator may change controls while both cached frames remain unchanged.
  for (const key of ['phi', 'z', 'lift', 'yaw', 'rock', 'tilt'] as const) {
    const a = snapshot.pose[key],
      b = snapshot.livePose[key];
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > 1e-8) throw new Error('Presented pose differs from the live probe');
  }
  // A cine frame selected before a pose change must not be attributed to the current probe.
  for (const key of ['face', 'axial', 'lateral', 'elevation', 'curvatureCenter'] as const) {
    const a = snapshot.frame[key],
      b = snapshot.currentFrame[key];
    if (a.some((v, i) => !Number.isFinite(v) || !Number.isFinite(b[i]) || Math.abs(v - b[i]) > 1e-8))
      throw new Error('Presented geometry differs from the recorded probe');
  }
}
