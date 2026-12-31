/** @twin clasificacion */
import { clamp, mix, smoothstep, type Vec3 } from '../../../core/vec3';
import { EMPTY_ATLAS } from '../../emptyAtlas';
import { Interface } from '../../interfaces';
import { abdomenQuery } from '../../organs/abdomen';
import { gallbladderSdf } from '../../organs/gallbladder';
import { smoothMin } from '../../primitives';
import type { S0028Ownership } from '../../people/s0028/solids';
import { beyondAtrialSeptum, HEART_DIASTOLE, nearGreatVessels, type HeartPoint } from './heart';
import { ATRIAL_SEPTUM_FROM_Z } from './heartModel';
import {
  S0028_CAVOATRIAL_BLEND_MM,
  S0028_LIVER_SEAM_MM,
  S0028_PERIRENAL_MM,
  S0028_SEAM_FADE,
  S0028_PREPERITONEAL_MM,
  S0028_RENAL_FACE_MM,
  S0028_DIAPHRAGM_DEEP_MM,
  S0028_EPICARDIAL_LOW_MM,
  S0028_EPICARDIAL_MM,
  S0028_LIVER_FAT_MM,
  S0028_PREPERITONEAL_FADE_MM,
  S0028_SUBCUTANEOUS_FADE_MM,
  S0028_GUT_LAYER_FADE,
  s0028FatGrain,
  s0028PreperitonealStart,
  S0028_EPICARDIAL_Z0,
  S0028_SUBCUTANEOUS_REACH_MM,
} from '../../people/s0028/solidsData';
import type { AnatomyScene, Classification, VesselCaliber } from '../../scene';
import { NONE } from '../../scene';
import { DIAPHRAGM_THICKNESS_MM, Tissue } from '../../tissues';
export function classifyWall(
  scene: AnatomyScene,
  m: Vec3,
  d: number,
): { final: true; layer?: boolean; cls: Classification } | { final: false; wallMm: number; solids?: S0028Ownership } {
  if (d < 1.5)
    return {
      final: true,
      cls: {
        ...NONE,
        tissue: Tissue.Skin,
        boundaryDistance: Math.min(d, 1.5 - d),
        interface: Interface.SkinFat,
        interfaceDistance: 1.5 - d,
        wall: 'skin-E',
      },
    };
  const regional = scene.person.cpu.regional!,
    q = regional.s0028WallAt(m, scene.torso.wallOffsetMm);
  let solids = regional.s0028Owners(m, q);
  // La grasa no pisa el diafragma: junto a la base del pulmón, un vóxel «graso» es volumen parcial de aire y músculo. Ahí el punto
  // queda sin dueño y lo dibuja el diafragma, también junto al riñón (decisión 563).
  if (solids.owners[0]?.id === 'compatible_fat' && s0028Diaphragm(regional, m, d - (scene.torso.wallOffsetMm ?? 0)) !== null)
    solids = { state: 'U', owners: [], kidneyMm: solids.kidneyMm };
  const owner = solids.owners[0]?.id;
  // P3: dos o más dueños independientes son conflicto: se conservan todos y no se elige material (U).
  if (solids.state === 'conflict')
    return { final: true, cls: { ...NONE, tissue: Tissue.UnsegmentedSoftTissue, boundaryDistance: 0, solids } };
  for (const name of owner === 'bone' || owner === 'cartilage' ? ['thoracicBone', 'lumbarSacralBone', 'sacrum', 'cartilage'] : []) {
    const source = regional.s0028SourceValue(m, name);
    if (source.d < 0)
      return {
        final: true,
        cls: {
          solids,
          ...NONE,
          tissue:
            name === 'cartilage'
              ? Tissue.Cartilage
              : (name === 'lumbarSacralBone' && source.label <= 5) ||
                  (name === 'thoracicBone' && (scene.person?.cpu.atlas ?? EMPTY_ATLAS).thoracicMaterial(source.label) === 'vertebra')
                ? Tissue.Vertebra
                : Tissue.Bone,
          boundaryDistance: -source.d,
          ...(name === 'cartilage' ? { interface: Interface.Perichondrium, interfaceDistance: -source.d } : {}),
        },
      };
  }
  // La pared solo si es su dueña, como en la GPU (`k==16`): una pared estimada no disputa un órgano medido (decisión 376), y aquí
  // tampoco lo pinta encima; antes la CPU dibujaba pared donde la máscara del asa la reclamaba y la GPU, el asa.
  if (owner !== 'wall' || q?.kind !== 'known' || q.depthMm >= q.interfaceMm)
    return { final: false, wallMm: d - (q?.kind === 'known' ? q.depthMm - q.interfaceMm : 1e3), solids };
  // Capas de la pared de esta persona (decisión 352): la grasa y la banda vienen de su TAC; la fascia superficial es estimada. La
  // vaina anterior se ve desde la grasa y desde el músculo: una cara que solo se dibujaba por un lado quedaba a medio trazo.
  const fat = q.depthMm < q.outerMm;
  let face = Interface.SkinFat,
    faceMm = q.depthMm - 1.5;
  if (fat) {
    const scarpa = Math.abs(q.depthMm - q.superficialFasciaMm),
      fascia = q.outerMm - q.depthMm;
    if (scarpa < faceMm) [face, faceMm] = [Interface.Scarpa, scarpa];
    if (fascia < faceMm) [face, faceMm] = [Interface.DeepFascia, fascia];
  } else {
    const anterior = q.depthMm - q.outerMm,
      posterior = q.innerMm - q.depthMm;
    [face, faceMm] = anterior < posterior ? [Interface.DeepFascia, Math.abs(anterior)] : [Interface.Peritoneum, Math.abs(posterior)];
  }
  // Pegada al hígado, la línea del peritoneo va en la superficie hepática, sobre su cápsula: una sola línea, no dos (decisión 361). La de
  // la pared se apaga poco a poco al acercarse a ella: cortada de golpe, la fascia interna empezaba en el borde del hígado (559).
  if (face === Interface.Peritoneum) {
    const liverMm = regional.s0028SourceValue(m, 'liver').d;
    faceMm = Math.min(faceMm + S0028_SEAM_FADE * Math.max(0, S0028_LIVER_SEAM_MM + faceMm - liverMm), Math.max(liverMm, 0));
  }
  return {
    final: true,
    layer: true,
    cls: {
      ...NONE,
      tissue: fat ? Tissue.Fat : Tissue.Muscle,
      boundaryDistance: Math.max(
        0,
        fat ? Math.min(q.depthMm - 1.5, q.outerMm - q.depthMm) : Math.min(q.depthMm - q.outerMm, q.innerMm - q.depthMm),
      ),
      interface: face,
      interfaceDistance: faceMm,
      wall: fat ? 'fat-D/E' : 'band-D/E',
      solids,
    },
  };
}
/**
 * Diafragma de s0028 (decisión 348): la lámina de `DIAPHRAGM_THICKNESS_MM` pegada por debajo a la base de su propio pulmón, donde
 * ninguna máscara reclama el punto. Devuelve los mm bajo el pulmón, o null. «Por debajo»: 3 mm más arriba el pulmón queda al
 * menos 1 mm más cerca. Sustituye a la cúpula analítica de la otra persona, que no coincidía con este pulmón. También por delante
 * del pulmón (3 mm más atrás queda más cerca), lejos de la piel: es el diafragma entre el hígado o la cava y el receso posterior
 * (decisión 375); junto a la pared torácica anterior no hay lámina.
 * @twin s0028-diafragma
 */
export function s0028Diaphragm(
  regional: { s0028SourceValue: (p: Vec3, name: string) => { d: number } },
  m: Vec3,
  belowSkinMm: number,
): number | null {
  // Solo el pulmón: la misma lámina en torno al corazón lo rodeaba de un anillo brillante, como una diana (decisión 532).
  const d = regional.s0028SourceValue(m, 'lung').d;
  if (!(d >= 0 && d < DIAPHRAGM_THICKNESS_MM)) return null;
  if (regional.s0028SourceValue([m[0], m[1], m[2] + 3], 'lung').d < d - 1) return d;
  if (belowSkinMm > S0028_DIAPHRAGM_DEEP_MM && regional.s0028SourceValue([m[0], m[1] - 3, m[2]], 'lung').d < d - 1) return d;
  return null;
}
/** Junto al corazón de s0028 la grasa es epicárdica (decisiones 380 y 558). */
const nearHeart = (scene: AnatomyScene, m: Vec3) =>
  scene.person.cpu.regional!.s0028SourceValue(m, 'heart').d <
  clamp(m[2] - S0028_EPICARDIAL_Z0, S0028_EPICARDIAL_LOW_MM, S0028_EPICARDIAL_MM);
/** @twin clasificacion */
export function classifyInside(
  scene: AnatomyScene,
  m: Vec3,
  caliber: VesselCaliber,
  withCurtain: boolean,
  depth: number,
  wallMm: number,
  spineDistance: number,
  solids?: S0028Ownership,
): Classification {
  const regional = scene.person.cpu.regional!;
  // r5: el interior renal sale del rótulo offline del propio TAC (corteza y médula E, seno graso y colector D); lo demás U.
  const owner = solids?.owners[0]?.id;
  const renal = owner?.startsWith('kidney');
  const interior = regional.s0028RenalInterior(m);
  {
    const lung = regional.s0028SourceValue(m, 'lung');
    if (lung.d < 0) return { ...NONE, tissue: Tissue.Lung, boundaryDistance: -lung.d };
  }
  const tube = scene.classifyTubes(m, caliber);
  if (tube && tube.interface !== Interface.IvcLumen) return tube;
  const heart = regional.s0028SourceValue(m, 'heart').d;
  const dDome = 1e3;
  const beat = caliber.ventricles ?? HEART_DIASTOLE;
  const adjacent = (owner === undefined || owner === 'compatible_fat') && nearGreatVessels(m);
  if (tube) {
    if (heart >= 0 && !adjacent) return tube;
    const k = S0028_CAVOATRIAL_BLEND_MM;
    const rest = regional.heartMaterial(m, beat);
    const septum = beyondAtrialSeptum(rest);
    // El límite ya incluye z − 22. Con el término opuesto queda el menor del plano oblicuo y −|z − 22| en reposo.
    const band = Math.min(septum, ATRIAL_SEPTUM_FROM_Z - rest[2]);
    // Con la cava dilatada el labio posterior asoma del saco. Recortarlo solo dentro deja una segunda punta de sangre.
    if (heart >= 0 && band <= -k && septum < 0) return tube;
    const atrium = regional.heartRest(rest).blood;
    const blood = tube.tissue === Tissue.Blood;
    const distance = blood ? -tube.interfaceDistance : tube.interfaceDistance;
    // [ESTIMADO] En los 4 mm de la unión (mezcla al 50 % a 2 mm), la cava cede hasta seguir la aurícula de este latido.
    // El mismo borde recorta la luz del tubo y la unión con la cámara. La pared expuesta recupera la normal de heartAt.
    const joined = smoothMin(atrium, distance, k);
    const rim = Math.max(septum, mix(joined, atrium, smoothstep(-k, 0, band)));
    const ostium = Math.max(atrium - k, rim);
    if (heart < 0 && ostium < 0) {
      return blood
        ? {
            ...tube,
            boundaryDistance: Math.min(tube.boundaryDistance, -ostium),
            interface: Interface.None,
            interfaceDistance: NONE.interfaceDistance,
          }
        : { ...NONE, tissue: Tissue.Blood, boundaryDistance: -ostium };
    }
    if (blood && rim < 0) return { ...tube, boundaryDistance: Math.min(tube.boundaryDistance, -rim) };
  }
  if (heart < 0) return heartClass(regional.heartAt(m, beat, heart)!);
  // El corazón sano no cabe entero en el saco del TAC: fuera siguen hasta 3 mm de pared y las raíces de la aorta y la pulmonar, donde
  // ningún otro órgano reclama el punto (decisión 545).
  if (adjacent) {
    const vessel = regional.heartAt(m, beat, 1);
    if (vessel) return heartClass(vessel);
  }
  const dGb = gallbladderSdf(m, scene.gallbladder);
  if (dGb < 0)
    return { ...NONE, tissue: Tissue.Fluid, boundaryDistance: -dGb, interface: Interface.GallbladderLumen, interfaceDistance: -dGb };
  if (dGb < scene.gallbladderWallMm)
    return {
      ...NONE,
      tissue: Tissue.BileDuctWall,
      boundaryDistance: Math.min(dGb, scene.gallbladderWallMm - dGb),
      interface: Interface.GallbladderLumen,
      interfaceDistance: dGb,
    };
  // El quiste izquierdo, líquido de un quiste simple (E rotulada en su dueño).
  if (renal)
    return renalFace(
      {
        ...NONE,
        // Lo que no es pirámide es corteza: el parénquima de un riñón sano no tiene vóxeles sin rótulo en su borde (decisión 564).
        tissue: owner === 'kidney_cyst_left' ? Tissue.Fluid : interior === 2 || interior === 4 ? Tissue.RenalMedulla : Tissue.RenalCortex,
        boundaryDistance: -solids!.owners[0].d,
      },
      solids!,
      interior,
    );
  if (scene.hasAbdominalAtlas) {
    const abdomen = abdomenQuery(m, scene.person?.cpu);
    if (abdomen) {
      // Las capas del tubo digestivo se ven donde el haz las cruza de frente; hacia los lados se funden en una pared uniforme (564).
      const fade = owner === 'stomach' || owner === 'bowel' ? S0028_GUT_LAYER_FADE[abdomen.tissue] : undefined;
      return { ...NONE, ...abdomen, ...(fade && Math.abs(abdomen.boundaryNormal[1]) < fade ? { tissue: Tissue.Bowel } : {}) };
    }
  }
  const liver = scene.classifyLiver(m, dDome, 1e3, NO_KIDNEY, dGb - scene.gallbladderWallMm);
  if (liver) return liver;
  {
    const muscle = regional.s0028SourceValue(m, 'posteriorMuscle');
    if (muscle.d < 0 && muscle.label > 0)
      return { ...NONE, tissue: muscle.label <= 2 ? Tissue.Psoas : Tissue.QuadratusLumborum, boundaryDistance: -muscle.d };
    // Diafragma de esta persona (decisión 348): la máscara de cada órgano ya ganó antes; no corta el hígado.
    const dome = owner ? null : s0028Diaphragm(regional, m, -depth - (scene.torso.wallOffsetMm ?? 0));
    if (dome !== null) return renalFace(scene.classifyDiaphragm(dome, regional.s0028InsideWall(m) ?? Infinity), solids!, interior);
    // Lo que ninguna máscara reclama es grasa, la rotule o no el TAC (vóxel a vóxel salía a parches): cuál, lo dice su sitio (563).
    // Dentro de la cavidad es ecogénica (351 y 364): perirrenal, la más brillante, en torno al riñón, y mesentérica o pararrenal más
    // allá. Pegada por dentro a la pared (preperitoneal) o al corazón (epicárdica, 380) es hipoecoica como el panículo. Donde la carta
    // no mide la pared, cuenta la profundidad bajo la piel. De una a otra se pasa poco a poco, grano a grano: no hay línea entre ellas.
    const inside = regional.s0028InsideWall(m);
    const sinus = SINUS_TISSUE[interior];
    const visceral = inside !== null || -depth > S0028_SUBCUTANEOUS_REACH_MM;
    const preperitoneal = inside !== null && inside < S0028_PREPERITONEAL_MM;
    // La grasa preperitoneal queda por fuera del peritoneo: su línea va sobre el hígado, también del lado de la grasa (decisión
    // 379). Sin esto la línea sólo se dibujaba donde no hay grasa entre la pared y el hígado.
    const liverMm = preperitoneal && sinus === undefined ? regional.s0028SourceValue(m, 'liver').d : Infinity;
    const beyond =
      inside === null
        ? (-depth - S0028_SUBCUTANEOUS_REACH_MM) / S0028_SUBCUTANEOUS_FADE_MM + 0.5
        : (inside - s0028PreperitonealStart(m[1])) / S0028_PREPERITONEAL_FADE_MM;
    const fat =
      visceral && solids!.kidneyMm < S0028_PERIRENAL_MM
        ? Tissue.PerirenalFat
        : beyond < (liverMm < S0028_LIVER_FAT_MM ? 0.5 : s0028FatGrain(m)) || nearHeart(scene, m)
          ? Tissue.Fat
          : Tissue.MesentericFat;
    return renalFace(
      {
        ...NONE,
        tissue: sinus ?? fat,
        boundaryDistance: 0,
        ...(owner || sinus !== undefined ? {} : { approximation: 'grasa-estimada' as const }),
        ...(owner || (visceral && sinus === undefined) ? {} : { wall: 'U' as const }),
        ...peritonealFace(liverMm),
      },
      solids!,
      interior,
    );
  }
}
const heartClass = (h: HeartPoint): Classification => ({
  ...NONE,
  tissue: h.tissue,
  boundaryDistance: h.bd,
  boundaryNormal: h.normal,
  interface: h.face,
  interfaceDistance: h.faceMm,
});
function peritonealFace(liverMm: number) {
  return liverMm < S0028_LIVER_SEAM_MM ? { interface: Interface.Peritoneum, interfaceDistance: Math.max(liverMm, 0) } : {};
}

/** La cápsula rodea al riñón; en el seno y en la corteza que lo mira no hay cara: allí se veía como trozos blancos sueltos (564). */
function renalFace(c: Classification, solids: S0028Ownership, interior: number): Classification {
  const d = Math.abs(solids.kidneyMm);
  return interior < 3 && d < S0028_RENAL_FACE_MM && d < c.interfaceDistance
    ? { ...c, interface: Interface.RenalCapsule, interfaceDistance: d }
    : c;
}

/** Seno graso y colector sólo en el hueco del hilio, fuera de la máscara renal. */
const SINUS_TISSUE: Readonly<Record<number, Tissue>> = { 3: Tissue.RenalSinus, 4: Tissue.RenalPelvis, 5: Tissue.RenalSinus };

/** s0028 P3: sin arquitectura ni grasa perirrenal analíticas (Morison sin grasa inventada). */
const NO_KIDNEY = { dPeriMm: 1e3, periThin: false } as const;
