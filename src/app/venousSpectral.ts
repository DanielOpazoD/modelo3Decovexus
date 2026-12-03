import { AnatomyQuery } from '../anatomy/query';
import { AnatomyScene } from '../anatomy/scene';
import { C_RECONSTRUCTION_MM_S, nyquistVelocityCms, prfFromNyquistCms } from '../core/units';
import type { Vec3 } from '../core/vec3';
import { PwDopplerChain } from '../doppler/pwChain';
import { SPECTRAL_CAPTURE_SECONDS } from '../doppler/spectral';
import type { GateGeometry } from '../doppler/sampleVolume';
import type { GateVesselSample } from '../doppler/vesselIdentity';
import type { PhysiologySample } from '../physiology/engine';
import type { PatientState } from '../physiology/patientState';
import type { Beat } from '../physiology/rhythm';
import type { VesselId } from '../physiology/vessels';
import { probeContact, type ProbeContact } from '../probe/contact';
import type { BModeSettings } from '../ultrasound/renderer';
import { CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import { maxPrfForDepth } from './equipment';
import { bestGateOnVessel, type GatePlacement } from './gatePlacement';
import { acousticWindowWeight } from './gateTransmission';
import { pwGate, type PwGateInfo } from './pwGate';
import { startPointsFor, type StartPoint } from './startPoints';

/** Experimental acquisition settings; calibration is separate from physiological normality. */
export const VENOUS_SPECTRAL_SCALES = [50, 30, 50] as const;
export const VENOUS_FORWARD_SIGN = [-1, 1, -1] as const;
export type RenalSpectralWindow = 'venous' | 'paired';
export type HepaticSpectralWindow = 'standard' | 'tilted';
const WINDOWS: readonly { window: StartPoint['id']; vessels: readonly VesselId[]; gateMm: number }[] = [
  { window: 'intercostal', vessels: ['hvRight'], gateMm: 4 },
  { window: 'portalTrunk', vessels: ['pvTrunk'], gateMm: 6 },
  { window: 'renal', vessels: ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'], gateMm: 4 },
];

export const VENOUS_GATE_LENGTHS_MM = WINDOWS.map((w) => w.gateMm);
/** Profundidad máxima de la puerta virtual; su ventana acústica se mide hasta la misma, no hasta la profundidad B del alumno. */
const GATE_SEARCH_MM = 175;
/** Segundos de historial que muestra y procesa el visor comparativo. */
export const VENOUS_HISTORY_S = 6;

/**
 * Muestras que un territorio procesa en una actualización del visor: las llegadas desde la anterior (reloj `previousT`)
 * más un trozo de recuperación de 32. Así el atraso nunca crece, a ningún ritmo de cuadros, y baja 32 muestras por
 * actualización sin procesar de golpe los seis segundos de historial (decisión 129). Una adquisición nueva
 * (`processedT` = −∞) empieza en `startT`, el inicio del historial visible; una atrasada sigue donde iba mientras
 * `samples` (los 12 s del motor) conserve sus muestras, sin el hueco que reiniciaría la IQ.
 */
export function venousCatchUpBatch(
  samples: readonly PhysiologySample[],
  startT: number,
  processedT: number,
  previousT: number,
): readonly PhysiologySample[] {
  const from = samples.findIndex((s) => s.t > processedT && (processedT > -Infinity || s.t >= startT));
  if (from < 0) return [];
  let arrived = 0;
  while (arrived < samples.length && samples[samples.length - 1 - arrived].t > previousT) arrived++;
  return samples.slice(from, from + arrived + 32);
}

/** Latidos para cualquier captura cuya ventana termine dentro del historial, aunque la IQ vaya atrasada respecto de `t`. */
export function venousMeasurementBeats(rhythm: { beatsBetween(t0: number, t1: number): Beat[] }, t: number): Beat[] {
  return rhythm.beatsBetween(Math.max(0, t - VENOUS_HISTORY_S - SPECTRAL_CAPTURE_SECONDS), t);
}

/** A missing anatomical window is an acquisition limitation, not a numerical engine failure. */
export class AcousticWindowUnavailableError extends Error {
  constructor(readonly window: StartPoint['id']) {
    super('No acoustic gate found for ' + window);
    this.name = 'AcousticWindowUnavailableError';
  }
}

/** Three virtual probe acquisitions through the same anatomical window code as the simulator.
 * Independent scene/query instances isolate probe compression; physiology remains shared and read-only.
 */
export class VenousSpectralAcquisition {
  readonly f0Hz = CONVEX_C35_PROFILE.geometry.f0Doppler;
  readonly scales: number[];
  readonly wallFilters: number[];
  readonly chains: PwDopplerChain[];
  readonly gateTracks: GateVesselSample[][];
  readonly materialCenters: Vec3[];
  readonly #gateLengthsMm: number[];
  readonly gateDepthsMm: readonly number[];
  readonly gateInfo: PwGateInfo[] = [];
  readonly #contexts: { anatomy: AnatomyQuery; contact: ProbeContact; best: GatePlacement; index: number }[];
  readonly #settings: Pick<BModeSettings, 'focusMm'>;
  readonly #seed: number;
  #lastT: number | null = null;
  #steps = 0;

  constructor(
    anatomy: AnatomyQuery,
    sample: PhysiologySample,
    seed: number,
    patient: PatientState,
    settings: Pick<BModeSettings, 'focusMm'>,
    renalWindow: RenalSpectralWindow = 'venous',
    hepaticWindow: HepaticSpectralWindow = 'standard',
    /** Restrict to one territory (0=hepatic, 1=portal, 2=renal); its public arrays then use index 0. */
    onlyWindow?: number,
  ) {
    if (onlyWindow !== undefined && (!Number.isInteger(onlyWindow) || onlyWindow < 0 || onlyWindow >= WINDOWS.length))
      throw new RangeError('Invalid PW territory');
    const windows = WINDOWS.map((w, index) => ({ ...w, index })).filter((w) => onlyWindow === undefined || w.index === onlyWindow);
    this.scales = windows.map(({ index }) => VENOUS_SPECTRAL_SCALES[index]);
    this.wallFilters = windows.map(() => 15);
    this.gateTracks = windows.map(() => []);
    this.#gateLengthsMm = windows.map(({ gateMm }) => gateMm);
    this.#seed = seed;
    this.#settings = { focusMm: settings.focusMm };
    const profile = CONVEX_C35_PROFILE,
      tr = profile.geometry;
    this.#contexts = windows.map(({ window, vessels, index }) => {
      const paired = window === 'renal' && renalWindow === 'paired';
      const scene = new AnatomyScene(patient, undefined, anatomy.scene.person),
        query = new AnatomyQuery(scene);
      // Reuse the exact reference body selected when the observed simulator was constructed.
      const bodyProfile = scene.torso.profile,
        observedProfile = anatomy.scene.torso.profile;
      // Atlas habitus expands a fresh exterior profile per scene. Equal coordinates
      // preserve registration; object identity does not establish that physical contract.
      if (
        bodyProfile !== observedProfile &&
        (!bodyProfile ||
          !observedProfile ||
          bodyProfile.length !== observedProfile.length ||
          !bodyProfile.every((v, i) => v === observedProfile[i]))
      )
        throw new Error('The reference body changed during acquisition setup');
      const sp = startPointsFor(scene.torso, scene.identity).find((s) => s.id === window)!;
      // En el atlas ambas puertas se adquieren en el nuevo plano renal (276).
      // Las anatomías anteriores conservan sus barridos auditados.
      const pairedTilt = paired && !scene.hasAbdominalAtlas ? ((scene.torso.profile ? 3.5 : 2) * Math.PI) / 180 : 0;
      // Reversing the registered intercostal marker also reverses local tilt.
      // Keep the audited physical 2-degree sweep, rather than sweeping away.
      const hepaticTilt = window === 'intercostal' && hepaticWindow === 'tilted' ? ((scene.torso.profile ? -1 : 1) * Math.PI) / 90 : 0;
      // Audited acquisition pose, not a velocity or brightness correction.
      const contact = probeContact(
        {
          phi: sp.phi,
          z: sp.z,
          yaw: sp.yaw,
          rock: sp.rock ?? 0,
          tilt: (sp.tilt ?? 0) - pairedTilt + hepaticTilt,
          lift: 0,
        },
        tr,
        scene.torso,
      );
      query.setProbeCompression(contact);
      const weight = acousticWindowWeight(query, contact.frame, tr, contact, sample, GATE_SEARCH_MM, profile.dopplerEffectiveMHz);
      const best = bestGateOnVessel(
        query,
        contact.frame,
        tr,
        sample,
        paired ? ['interlobarArtery1', 'interlobarArtery2', 'interlobarArtery3'] : vessels,
        GATE_SEARCH_MM,
        paired ? 0.2 : 1.2,
        weight,
      );
      if (!best) throw new AcousticWindowUnavailableError(window);
      return { anatomy: query, contact, best, index };
    });
    this.gateDepthsMm = this.#contexts.map((c) => c.best.r);
    this.materialCenters = this.#contexts.map((c, i) => c.anatomy.deformation.toMaterial(this.gate(i, sample).center, sample.resp));
    this.chains = this.#contexts.map((c) => new PwDopplerChain(c.anatomy, seed + 7919 * (c.index + 1), undefined, { maxColumns: 4096 }));
  }

  gateLengthMm(index: number): number {
    return this.#gateLengthsMm[index];
  }

  setGateLengthMm(index: number, lengthMm: number): void {
    if (!this.#contexts[index] || ![2, 4, 6].includes(lengthMm)) throw new RangeError('Puerta PW fuera de dominio');
    this.#gateLengthsMm[index] = lengthMm;
  }

  /** The far edge must return before the next pulse; this viewer does not simulate HPRF. */
  prfHz(index: number): number {
    return Math.min(
      prfFromNyquistCms(this.scales[index], this.f0Hz),
      maxPrfForDepth(this.gateDepthsMm[index] + this.gateLengthMm(index) / 2, C_RECONSTRUCTION_MM_S),
    );
  }

  nyquistCms(index: number): number {
    return nyquistVelocityCms(this.prfHz(index), this.f0Hz);
  }

  gate(index: number, sample: PhysiologySample): GateGeometry {
    const { anatomy, contact, best } = this.#contexts[index];
    const result = pwGate(
      anatomy,
      contact.frame,
      contact,
      CONVEX_C35_PROFILE,
      this.#settings.focusMm,
      { theta: best.theta, depthMm: best.r, gateMm: this.gateLengthMm(index) },
      sample,
    );
    this.gateInfo[index] = result.info;
    return result.gate;
  }

  /** Input timestamps remain authoritative. A gap resets acquisition instead of bridging absent samples. */
  push(samples: readonly PhysiologySample[], dt: number): void {
    if (!(dt > 0) || !Number.isFinite(dt)) throw new Error('Paso temporal inválido');
    const prfs = this.chains.map((_, i) => this.prfHz(i));
    for (const s of samples) {
      if (!Number.isFinite(s.t)) throw new Error('Tiempo no finito');
      if (this.#lastT !== null && s.t <= this.#lastT) continue;
      if (this.#lastT !== null && Math.abs(s.t - this.#lastT - dt) > 1e-6) this.reset();
      for (const [i, chain] of this.chains.entries()) {
        chain.begin(prfs[i], this.f0Hz, 0, this.wallFilters[i], s.t);
        if (this.#steps % 8 === 0) chain.setGate(this.gate(i, s), s);
        // Each virtual probe stays on its anatomical window; respiratory dropout remains observable.
        chain.step(s, [0, 0, 0], dt);
        chain.flush();
        const { vessels, renalProjection } = chain.sampleVolume.lastComposition;
        this.gateTracks[i].push({ t: s.t, vessels: { ...vessels }, renalProjection });
        while (this.gateTracks[i].length && this.gateTracks[i][0].t < s.t - 8) this.gateTracks[i].shift();
      }
      this.#lastT = s.t;
      this.#steps++;
    }
  }

  reset(): void {
    for (const chain of this.chains) chain.reset();
    for (const track of this.gateTracks) track.length = 0;
    this.#lastT = null;
    this.#steps = 0;
  }

  /** Replay a history with new equipment, retaining the already selected probe/gate geometry.
   * A fresh particle population is essential: history replay must not reuse future advection state.
   */
  reacquire(): void {
    for (const [i, context] of this.#contexts.entries())
      this.chains[i] = new PwDopplerChain(context.anatomy, this.#seed + 7919 * (context.index + 1), undefined, { maxColumns: 4096 });
    this.reset();
  }
}
