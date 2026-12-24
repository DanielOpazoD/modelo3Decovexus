import * as THREE from 'three';
import { windowMenuPoints } from '../../app/windowGroups';
import { torsoNormal, torsoSkinPoint } from '../../anatomy/primitives';
import type { AnatomyScene } from '../../anatomy/scene';
import { CM, surfaceAt } from './common';

/**
 * Anillos de los puntos de partida sobre la piel, con el color de su ventana. Sin nombres: los da la lista del examen, cuya
 * tarjeta actual lleva el color de su anillo; el navegador enseña solo los del paso activo.
 */
export function buildWindowMarks(a: AnatomyScene): THREE.Group {
  const g = new THREE.Group();
  for (const m of windowMenuPoints(a.torso)) {
    const p = surfaceAt(a, m.phi, m.z, 1.01);
    const n = new THREE.Vector3(...torsoNormal(torsoSkinPoint(m.phi, m.z, a.torso), a.torso));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.12, 8, 24), new THREE.MeshBasicMaterial({ color: m.color }));
    ring.name = m.id;
    ring.position.copy(p);
    ring.lookAt(p.clone().add(n));
    g.add(ring);
  }
  return g;
}

/** Lados del paciente (decisión 22), junto a las caderas y con el mismo tamaño en pantalla a cualquier distancia. */
export function buildOrientation(a: AnatomyScene): THREE.Group {
  const g = new THREE.Group();
  for (const [text, side] of [
    ['D', -1],
    ['I', 1],
  ] as const) {
    const sp = labelSprite(text, '#e6ebf2');
    sp.position.set(side * (a.torso.a * CM + 5), 0, -33);
    sp.renderOrder = 10;
    sp.material.sizeAttenuation = false;
    sp.scale.set(0.3, 0.075, 1);
    g.add(sp);
  }
  return g;
}

export function labelSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  const w = ctx.measureText(text).width + 24;
  ctx.fillRect(128 - w / 2, 8, w, 48);
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }));
  sprite.scale.set(6.4, 1.6, 1);
  return sprite;
}

/**
 * Sonda convexa: lente curva (huella 62 mm, radio 60 mm), cabezal, hombros,
 * mango con cintura, alivio de tracción y cable. Marco local: x lateral
 * (marcador), y elevación, z hacia el paciente (lente en z = 0, cuerpo en −z).
 */
