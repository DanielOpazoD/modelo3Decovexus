import { readFileSync } from 'node:fs';
import { type Mesh, type MeshBasicMaterial, type Sprite, SRGBColorSpace, TorusGeometry } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { windowMenuPoints } from '../app/windowGroups';
import { NORMAL_ADULT } from '../cases';
import { buildStaticTarget } from '../ui/navigator3d';
import { CM } from '../ui/navigator3d/common';
import { buildOrientation, buildWindowMarks } from '../ui/navigator3d/labels';
import { AnatomyScene } from './support/legacyPerson/scene';

const scene = new AnatomyScene(NORMAL_ADULT);

describe('Anillos de las ventanas en el 3D', () => {
  it('hay uno por ventana del examen, con su color, sobre la piel y sin rótulos', () => {
    const points = windowMenuPoints();
    const marks = buildWindowMarks(scene).children as Mesh<TorusGeometry, MeshBasicMaterial>[];
    expect(marks).toHaveLength(points.length);
    marks.forEach((ring, i) => {
      expect(ring.geometry).toBeInstanceOf(TorusGeometry);
      expect(ring.material.color.getHexString()).toBe(points[i].color.slice(1).toLowerCase());
      expect(ring.position.z).toBeCloseTo(points[i].z * CM, 9);
    });
  });
});

describe('Orientación del torso 3D (decisión 22)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('D y I quedan fuera de la piel, cada una en el lado del paciente, y no encogen con la distancia', () => {
    const texts: string[] = [];
    const ctx = { measureText: () => ({ width: 20 }), fillRect: () => undefined, fillText: (t: string) => texts.push(t) };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const labels = buildOrientation(scene).children as Sprite[];
    expect(texts).toEqual(['D', 'I']);
    // x crece hacia la izquierda del paciente
    const edge = scene.torso.a * CM;
    expect(labels[0].position.x).toBeLessThan(-edge);
    expect(labels[1].position.x).toBeGreaterThan(edge);
    for (const { material, scale } of labels) {
      expect(material.sizeAttenuation).toBe(false);
      // alto de la letra (28 de los 64 px del lienzo) en la columna de 264 px con 35° de campo: ≥ 12 px
      expect(((scale.y * 28) / 64) * (264 / (2 * Math.tan((35 * Math.PI) / 360)))).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('Escena estática guardada del navegador 3D', () => {
  it('el destino guardado pide a three el mismo tono y color que la pantalla, y la versión instalada lo sigue cumpliendo', () => {
    const target = buildStaticTarget(64, 48, 4);
    expect([target.width, target.height, target.samples]).toEqual([64, 48, 4]);
    expect(target.depthTexture).not.toBeNull();
    expect(target.texture.colorSpace).toBe(SRGBColorSpace);
    // Mismo formato en la textura y en su búfer multimuestra: con formatos distintos la resolución del antialiasing falla.
    expect(target.texture.internalFormat).toBe('RGBA8');
    expect((target as unknown as { isXRRenderTarget?: boolean }).isXRRenderTarget).toBe(true);
    // three solo aplica el mapeo de tono y la codificación sRGB a la pantalla o a un destino con esa marca. Si una
    // versión nueva lo cambia, el cuerpo guardado saldría sin tono ni gamma: esta prueba obliga a revisarlo al actualizar.
    const programs = readFileSync('node_modules/three/src/renderers/webgl/WebGLPrograms.js', 'utf8');
    expect(programs).toContain('currentRenderTarget === null || currentRenderTarget.isXRRenderTarget === true');
    expect(programs).toContain('currentRenderTarget.isXRRenderTarget === true ? currentRenderTarget.texture.colorSpace');
    target.depthTexture?.dispose();
    target.dispose();
  });
});
