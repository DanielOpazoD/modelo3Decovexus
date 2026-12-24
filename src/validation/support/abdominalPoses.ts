/** Poses del abdomen registrado, que s0028 heredó hasta la decisión 346: los planos de referencia de sus pruebas de contacto, fuera del producto. */
export const ABDOMINAL_POSES = {
  // 315: encuadre tras reconciliar cava y bloque cardíaco; cara caudal para
  // alcanzar AD por el hígado, con margen angular en poses vecinas.
  subxiphoid: { phi: 1.6, z: -60, yaw: -0.02516291680704072, rock: 0.3, tilt: -0.1 },
  // Transverse hepatic window above the bowel-gas barrier, without relocating any organ.
  // The previous caudal plane hid both posterior vessels; contract and native trials precede this adjustment.
  epigastric: { phi: 1.55, z: -35, yaw: -Math.PI / 2, rock: 0, tilt: 0.15 },
  intercostal: { phi: 2.5, z: -35, yaw: -1.2, rock: 0.08958884100807597, tilt: 0.15439831127567974 },
  subcostal: { phi: 2, z: -80, yaw: 0.6280025227578521, rock: 0.3259201915316282, tilt: -0.03886141881794285 },
  flank: { phi: 3.1, z: -75, yaw: 0.1767952406260464, rock: 0.4707775613505776, tilt: -0.04687503959831865 },
  // Pose de rótulos redondeados elegida por Daniel en esta misma versión.
  portal: { phi: (173 * Math.PI) / 180, z: -40, yaw: (-72 * Math.PI) / 180, rock: (-6 * Math.PI) / 180, tilt: (-2 * Math.PI) / 180 },
  // [EXTRAPOLACIÓN PROPIA] Línea axilar anterior: el riñón entero, con su eje largo en el plano y el hígado arriba a la izquierda, sin costilla delante ni
  // pérdida de contacto. Verificado por la captura completa de la vena interlobar (309).
  renal: { phi: 2.627, z: -142.6, yaw: -0.006, rock: 0.089, tilt: -0.363 },
  portalTrunk: { phi: 3.05, z: -80, yaw: 0.22135021897142884, rock: -0.13225461110004316, tilt: 0.11100678455374574 },
  // Riñón en eje largo con el hígado delante y todo el sector en contacto; la sombra costal cae sobre el hígado (300).
  hepatorenal: { phi: 2.96, z: -115.333, yaw: -0.008, rock: -0.114, tilt: -0.253 },
  // [EXTRAPOLACIÓN PROPIA] Reborde derecho registrado; rama portal derecha, no tronco (213).
  portalSubcostal: { phi: 2.85, z: -95, yaw: -0.622104, rock: 0.080718, tilt: 0.136272 },
};
