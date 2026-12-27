import { personShader } from '../../gpu/personShader';
import type { InstalledCpuPerson, PersonGpuPlan } from '../../person';
import { Interface } from '../../interfaces';
import { Tissue } from '../../tissues';
import { S0028_MUSCLE_BACKSCATTER } from '../../gpu/s0028Wall.glsl';
import { packS0028DepthQuads } from './depthTexture';
import { S0028_BUNDLE } from './descriptor';
import { s0028FieldMaskUploads } from './fieldMask';
import { S0028_TUBE_SEGMENTS } from './vessels';
/**
 * Aspecto de las caras de s0028 (decisión 368). La cortical ósea se ve como un arco brillante y continuo aunque el haz no le llegue
 * de frente: el hueso es rugoso a la escala de la onda. Con la pendiente de 0,15 de la otra persona, la cortical de una vértebra
 * salía en destellos sueltos. Valor [EXTRAPOLACIÓN PROPIA].
 */
export const S0028_INTERFACE_LOOK = Object.freeze({
  // [EXTRAPOLACIÓN PROPIA] interfaceAmplitude divide por la pendiente de la tabla (0,15).
  // El factor 0,15/0,50 = 0,30 devolvería a la especular su escala 1/s y a la difusa su amplitud original (−10,46 dB en
  // ambas). Con 0,45 (−6,9 dB) la columna se lee hiperecogénica a través del hígado sin volver a la banda gruesa. [ESTIMADO]
  [Interface.RibCortex]: { slopeRms: 0.5, gain: 0.45 },
  // El diafragma con el pulmón detrás, igual (decisión 542): de refilón desaparecía y el hígado seguía sin borde en su espejo.
  // Como en la cortical (583), interfaceAmplitude divide por la pendiente de la tabla (0,21): con el lóbulo ancho el arco se
  // recortaba en una banda blanca gruesa. 0,21/0,5 devuelve a la especular su escala 1/s y a la difusa su amplitud original
  // (−7,5 dB en ambas). [EXTRAPOLACIÓN PROPIA]
  [Interface.Pleura]: { slopeRms: 0.5, gain: 0.42 },
  // [ESTIMADO] El lóbulo más ancho recupera el contorno auricular en oblicuo (595). A 60° y 90 mm, sin inclinación local,
  // la especular queda 11,3 dB bajo su pico frontal tras el reparto entre líneas (546). La ganancia limita el brillo de frente.
  [Interface.Pericardium]: { slopeRms: 0.7, gain: 0.5 },
  // [ESTIMADO] Eco especular de la vesícula a 35° de incidencia, −10 dB respecto al pico.
  // El lóbulo se ensancha y la componente difusa gana 3,1 dB. Se conservan las facetas, el espesor y la bilis.
  [Interface.GallbladderLumen]: { slopeRms: 0.3 },
  // La fascia de Scarpa, más tenue que la fascia profunda y el peritoneo: las caras de la pared no brillan todas igual (decisión
  // 390, criterio del responsable). −9 dB; con 0,5 apenas cambiaba y con 0 desaparecía [EXTRAPOLACIÓN PROPIA].
  [Interface.Scarpa]: { gain: 0.35 },
});

/**
 * Aspecto de los tejidos de s0028 donde la tabla común no basta para leer la imagen (decisión 355). Su grasa visceral es la del
 * TAC, no una cáscara analítica: con 1,3–2,5 dB sobre el hígado los bordes de hígado, riñón y páncreas no se distinguían. Y su
 * estómago y su colon conservan la atenuación del contenido digestivo de la 355. Valores [EXTRAPOLACIÓN PROPIA].
 */
export const S0028_TISSUE_LOOK = Object.freeze({
  // Calibración visual de las pirámides frente a las columnas corticales en el barrido hepatorrenal (521); con la forma de la 564,
  // a 0,18 las de los polos salían como manchas redondas. [ESTIMADO]
  [Tissue.RenalMedulla]: { backscatter: 0.24 },
  [Tissue.PerirenalFat]: { backscatter: 3 },
  [Tissue.MesentericFat]: { backscatter: 2.6 },
  // El músculo de la pared se ve más oscuro que su grasa, como una lente hipoecoica entre fascias (decisión 366), y estriado: fondo
  // 12 dB más oscuro con las estrías del mismo brillo (decisión 390).
  [Tissue.Muscle]: { backscatter: S0028_MUSCLE_BACKSCATTER },
  // Nivel del miocardio antes de las caídas por fibra, lámina y profundidad de `heartLook` (decisión 545).
  [Tissue.Myocardium]: { backscatter: 2.2 },
  // Páncreas algo más ecogénico que el hígado y menos que la grasa que lo rodea: se distingue de los dos (decisión 367).
  [Tissue.Pancreas]: { backscatter: 1.9 },
  // El fondo y las partículas de la luz se ajustan en TISSUES y strongScatter. También los usa el delgado (384).
  [Tissue.GastricContents]: { backscatter: 0.45, attenuation: 2.5 },
  [Tissue.ColonicContents]: { backscatter: 3.5, attenuation: 5 },
  // [ESTIMADO] En B, +10,8 dB sobre la grasa visceral antes de promediar los 1,2 mm de pared aórtica con el haz.
  // Color conserva la amplitud de la decisión 370 para no amplificar el movimiento del tejido.
  [Tissue.ArteryWall]: { backscatter: 9, colorBackscatter: 4.5 },
  // [ESTIMADO] +4,3 dB en B en el manguito periportal de 0,5–1,4 mm. Su dispersión llega también de canto, donde
  // se pierde la reflexión especular. Color conserva la amplitud de la decisión 357.
  [Tissue.VesselWallPortal]: { backscatter: 9, colorBackscatter: 5.5 },
});
export function gpuPlan(person: InstalledCpuPerson): PersonGpuPlan {
  return Object.freeze({
    specializeFragment: (source: string) => personShader(source, { person: 's0028', bundle: S0028_BUNDLE }),
    bodyDepthTexture: () => packS0028DepthQuads(person.assets.buffers.abdominal),
    uploads: [
      ...person.cpu.regional!.s0028WallUploads(),
      ...person.cpu.regional!.s0028SolidsUploads(),
      // el mapa de ocupación de campos (decisión 400): el mismo que consulta la CPU (decisión 417), calculado una vez desde los campos
      ...s0028FieldMaskUploads(person.cpu.regional!.s0028FieldMask()),
    ],
    tubeSegments: S0028_TUBE_SEGMENTS,
    tissueLook: S0028_TISSUE_LOOK,
    interfaceLook: S0028_INTERFACE_LOOK,
  });
}
