import type { Vec3 } from '../core/vec3';
import type { VentricularEmptying } from '../physiology/ventricles';
import type { GastricWall } from './organs/abdomen';
import type { GallbladderShape } from './organs/gallbladder';
import type { createSourceQueries } from './people/s0028/atlas';
import type { createHeartQueries } from './people/s0028/heart';
import type { createRibQueries } from './people/s0028/ribCage';
import type { createSolidsQueries } from './people/s0028/solids';
import type { createWallQueries } from './people/s0028/wall';
import type { PersonAssets, PersonIdentity } from './personAssets';
import type { createAbdominalQueries, createThoracicQueries } from './personAtlas';
import type { IndexedSourceSurface } from './s0028Surface';
import type { AnatomyScene } from './scene';
import type { DuctDef, VesselDef } from './vesselTree';
import type { Tissue } from './tissues';

export interface AnatomyPerson {
  readonly classifyInside: (
    scene: AnatomyScene,
    ...args: Parameters<AnatomyScene['classifyInside']>
  ) => ReturnType<AnatomyScene['classifyInside']>;
  readonly classifyWall: (
    scene: AnatomyScene,
    ...args: Parameters<AnatomyScene['classifyWall']>
  ) => ReturnType<AnatomyScene['classifyWall']>;
  readonly assets: PersonAssets;
  readonly atlas: ReturnType<typeof createAbdominalQueries> & ReturnType<typeof createThoracicQueries>;
  readonly skinMm: number;
  /** Construction-only refinement of this person’s registered vascular landmarks. */
  readonly curveVessels?: (vessels: VesselDef[]) => void;
  /** Vía biliar de esta persona a partir de la de referencia (s0028, decisión 384); solo construcción. */
  readonly placeDucts?: (ducts: DuctDef[]) => DuctDef[];
  /** Vesícula propia como pera de nodos (s0028, decisión 413): sustituye a la del atlas, contraída en su TAC. */
  readonly gallbladder?: Pick<GallbladderShape, 'nodes' | 'blendMm'>;
  /** Tope de ramas hepáticas procedurales por vaso madre, cuando la persona ya trae ramas propias y los tubos van justos. */
  readonly hepaticBranchesPerParent?: number;
  /** Poda ya resuelta de esas ramas (`pruning` de `buildHepaticBranches`): el árbol no cambia si se retoca el contorno del hígado. */
  readonly branchPruning?: string;
  /**
   * Giro (rad) alrededor del eje largo del riñón de la fila de interlobares que mira a la ventana renal (decisiones 309 y 395); sin
   * él, `ATLAS_INTERIOR_TURN`, el de la otra persona.
   */
  readonly interlobarTurn?: number;
  /** Radio (mm) del cuerpo vertebral lumbar con que su cortical reparte el eco (decisión 368). */
  readonly lumbarBodyRadiusMm?: number;
  /** Tras colocar las ramas procedurales: el eje de los vasos madre como curva (más nodos, mismos extremos). */
  readonly smoothVessels?: (vessels: VesselDef[]) => void;
  /**
   * Red interlobar de la persona (s0028, decisión 402): cambia las interlobares madre y devuelve sus ramas, que van al final de la
   * lista, tras las hepáticas (no mueven el índice, la semilla de su forma, de ningún otro tubo).
   */
  readonly renalNetwork?: (vessels: VesselDef[]) => VesselDef[];
  /** Región y amplitud del movimiento propio sobre el anclaje respiratorio paravertebral. */
  readonly respiratorySupport?: {
    readonly follow: number;
    readonly spineOffset: (dx: number, dy: number, z: number) => Vec3;
    readonly weight: (point: Vec3) => number;
    readonly gradient: (point: Vec3) => Vec3;
  };
  readonly regional?: ReturnType<typeof createSourceQueries> &
    ReturnType<typeof createWallQueries> &
    ReturnType<typeof createSolidsQueries> &
    ReturnType<typeof createHeartQueries> &
    ReturnType<typeof createRibQueries>;
  readonly fitBody: (profile: Float32Array, wallMm: number, skinMm: number) => Float32Array;
  readonly digestiveWallMm: (label: number) => number;
  readonly digestiveGas: (point: Vec3, label: number) => number;
  readonly isColon: (label: number) => boolean;
  /** Tejido de la luz del duodeno y el intestino delgado cuando no es líquido anecoico (s0028, decisión 384); sin él, `Tissue.Fluid`. */
  readonly smallBowelContents?: Tissue;
  /** Capas del estómago cuando la persona conserva otras (s0028, decisión 332); sin ellas, `GASTRIC_WALL`. */
  readonly gastricWall?: GastricWall;
  /** Cámara cardíaca de un punto material, en ese instante del latido (telediástole por defecto), en el corazón de esta persona; sin ella, la del esquema de `organs/heart.ts`. */
  readonly heartChamber?: (m: Vec3, at?: VentricularEmptying) => 'lv' | 'rv' | 'la' | 'ra' | null;
  /** Marco nuevo (copia propia) del riñón del atlas (0 derecho, 1 izquierdo) cuando la persona lo mueve (decisiones 329 y 330); sin él, el de la escena. */
  readonly kidneyFrame?: (side: number) => { center: Vec3; u: Vec3; v: Vec3; w: Vec3; sinusRadii?: Vec3 };
}

export interface AtlasUpload {
  readonly offset: readonly number[];
  readonly size: readonly number[];
  readonly data: Uint16Array;
}

export interface PersonGpuPlan {
  readonly specializeFragment: (source: string) => string;
  readonly uploads: readonly AtlasUpload[];
  /** EDT en RGBA16F para las personas que usan la unidad de coeficientes corporales como lector de profundidad. */
  readonly bodyDepthTexture?: () => { readonly width: number; readonly height: number; readonly data: Uint16Array };
  /** Tramos por tubo que recorre el shader de esta persona; sin él, `MAX_TUBE_SEGMENTS`. */
  readonly tubeSegments?: number;
  /**
   * Aspecto de los tejidos de esta persona en la imagen, donde difiere de la tabla común (`TISSUES`): retrodispersión, agrupación
   * del moteado y factor sobre la atenuación, por índice de tejido. Color comparte la amplitud de B salvo que se indique
   * `colorBackscatter`. Solo cambia lo que se sube a la GPU.
   */
  readonly tissueLook?: Readonly<
    Record<
      number,
      { readonly backscatter?: number; readonly colorBackscatter?: number; readonly speckleClump?: number; readonly attenuation?: number }
    >
  >;
  /**
   * Aspecto por cara de esta persona: pendiente de la rugosidad (decisión 368) y ganancia de amplitud (decisión 390) con que se
   * sube su eco de interfaz.
   */
  readonly interfaceLook?: Readonly<Record<number, { slopeRms?: number; gain?: number }>>;
}

export interface InstalledCpuPerson {
  readonly identity: PersonIdentity;
  readonly assetKey: string;
  readonly assets: PersonAssets;
  readonly cpu: AnatomyPerson;
}

export interface PersonSurfaces {
  readonly indexed?: readonly IndexedSourceSurface[];
}

export interface InstalledPerson extends InstalledCpuPerson {
  readonly loadSurfaces: () => Promise<PersonSurfaces>;
  readonly gpu: PersonGpuPlan;
}
