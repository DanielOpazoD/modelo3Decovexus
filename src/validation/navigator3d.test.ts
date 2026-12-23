import { readFileSync } from 'node:fs';
import { type Mesh, type MeshBasicMaterial, type Sprite, SRGBColorSpace, TorusGeometry } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HILUM_NOTCH, kidneyLocal } from '../anatomy/organs/kidney';
import { windowMenuPoints } from '../app/windowGroups';
import { NORMAL_ADULT } from '../cases';
import type { Vec3 } from '../core/vec3';
import { buildStaticTarget } from '../ui/navigator3d';
import { CM } from '../ui/navigator3d/common';
import { buildOrientation, buildWindowMarks } from '../ui/navigator3d/labels';
import { buildKidneyMesh, buildLiverMesh } from '../ui/navigator3d/organs';
import { AnatomyScene } from './support/legacyPerson/scene';

/**
 * El navegador 3D extrae sus mallas del MISMO campo implícito que corta el haz:
 * estas pruebas comprueban que la malla reproduce los rasgos del SDF (escotadura
 * hiliar del riñón, fisura umbilical del hígado) y no un elipsoide liso.
 */
const scene = new AnatomyScene(NORMAL_ADULT);

function verticesMm(mesh: ReturnType<typeof buildKidneyMesh>): Vec3[] {
  const pos = mesh.geometry.getAttribute('position');
  const s = mesh.scale.x / CM;
  const out: Vec3[] = [];
  for (let i = 0; i < pos.count; i++)
    out.push([pos.getX(i) * s + mesh.position.x / CM, pos.getY(i) * s + mesh.position.y / CM, pos.getZ(i) * s + mesh.position.z / CM]);
  return out;
}

describe('Mallas 3D por marching cubes sobre el SDF (decisiones 37 y 40)', () => {
  it('el riñón 3D tiene la escotadura hiliar: la cara medial se hunde ≥ 6 mm respecto al elipsoide', () => {
    const k = scene.kidneyRight;
    const verts = verticesMm(buildKidneyMesh(k));
    expect(verts.length).toBeGreaterThan(2000);
    // vértices en la banda del hilio (cara +v, |u| < 8, |w| < 8) en coordenadas locales
    let vMax = -Infinity;
    let vMaxLateral = -Infinity;
    for (const p of verts) {
      const q = kidneyLocal(p, k);
      if (Math.abs(q[0]) < 8 && Math.abs(q[2]) < 8) vMax = Math.max(vMax, q[1]);
      // misma cara pero fuera de la escotadura (|u| ≈ 30): el elipsoide sin hundir
      if (Math.abs(Math.abs(q[0]) - 30) < 4 && Math.abs(q[2]) < 8) vMaxLateral = Math.max(vMaxLateral, q[1]);
    }
    expect(Number.isFinite(vMax)).toBe(true);
    expect(k.radii[1] - vMax).toBeGreaterThan(6);
    expect(HILUM_NOTCH.radii[1]).toBeGreaterThan(6);
    expect(vMax).toBeLessThan(vMaxLateral);
  });

  it('el hígado 3D lleva la fisura umbilical: falta superficie anterior en x ≈ 15 bajo z −30', () => {
    const verts = verticesMm(buildLiverMesh(scene));
    expect(verts.length).toBeGreaterThan(5000);
    const yMaxAt = (x: number, z: number) => {
      let y = -Infinity;
      for (const p of verts) if (Math.abs(p[0] - x) < 1.5 && Math.abs(p[2] - z) < 2 && p[1] > 0) y = Math.max(y, p[1]);
      return y;
    };
    // en la fisura la superficie anterior más externa está ≥ 8 mm más honda que 12 mm al lado
    expect(yMaxAt(27, -48) - yMaxAt(15, -48)).toBeGreaterThan(8);
    // por encima de zMax no hay fisura
    expect(Math.abs(yMaxAt(27, -15) - yMaxAt(15, -15))).toBeLessThan(4);
  });
});

describe('Anillos de las ventanas en el 3D', () => {
  it('hay uno por ventana del examen, con su color, sobre la piel y sin rótulos', () => {
    const points = windowMenuPoints(scene.torso);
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
