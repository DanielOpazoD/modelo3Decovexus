/** Manifiestos de mutantes, uno por módulo (decisión 322, punto 8). Un módulo nuevo se añade aquí. */
import type { MutantManifest } from '../manifest';
import { blindMode, cases } from './cases';
import { contact } from './contact';
import { cutMapWorker } from './cutMapWorker';
import { elevationShare } from './elevationShare';
import { passes } from './passes';
import { retroTexture } from './retroTexture';
import { speckleField } from './speckleField';
import { ribCage, rigid } from './ribCage';
import { s0028Classifier } from './s0028Classifier';
import { s0028Gallbladder } from './s0028Gallbladder';
import { heartTiming, heartWindow, obliqueFaces, s0028Heart } from './s0028Heart';
import { s0028Cpu, s0028Look, s0028Vessels } from './s0028Person';
import { s0028Solids } from './s0028Solids';
import { s0028Wall } from './s0028Wall';
import { s0028WallGlsl } from './s0028WallGlsl';
import { scene } from './scene';
import { startPoints } from './startPoints';
import { structureIdentity } from './structureIdentity';
import { transmissionTwin } from './transmissionTwin';
import { tubeGrid } from './tubeGrid';

export const MANIFESTS: readonly MutantManifest[] = [
  contact,
  ribCage,
  rigid,
  s0028Wall,
  s0028WallGlsl,
  s0028Solids,
  scene,
  s0028Classifier,
  cutMapWorker,
  structureIdentity,
  startPoints,
  s0028Vessels,
  s0028Gallbladder,
  s0028Heart,
  heartTiming,
  heartWindow,
  obliqueFaces,
  s0028Cpu,
  s0028Look,
  cases,
  blindMode,
  elevationShare,
  tubeGrid,
  passes,
  transmissionTwin,
  retroTexture,
  speckleField,
];
