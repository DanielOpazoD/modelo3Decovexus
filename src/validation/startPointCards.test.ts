import { describe, expect, it } from 'vitest';
import { loadS0028 } from '../../tools/anatomy/s0028Windows';
import { START_POINTS, startPointsFor } from '../app/startPoints';
import { WINDOW_GROUPS, windowMenuPoints } from '../app/windowGroups';
import { NORMAL_ADULT } from '../cases';
import {
  CURRENT_WINDOW_MM,
  CURRENT_WINDOW_YAW,
  HEART_WINDOW_TILT,
  currentStartPoint,
  startPointDistanceMm,
  yawDelta,
} from '../ui/startPointCards';
import { AnatomyScene } from './support/legacyPerson/scene';

/**
 * Ventanas de los pasos del examen: la tarjeta resaltada es la ventana en la que está la sonda
 * (su punto de partida a ≤ `CURRENT_WINDOW_MM` sobre la piel y su plano a < `CURRENT_WINDOW_YAW` de giro), sin
 * ambigüedad entre ventanas vecinas.
 */
const torso = new AnatomyScene(NORMAL_ADULT).torso;

describe('Tarjetas de ventanas: la ventana actual', () => {
  it('cada punto de partida es la ventana actual en su pose (también con φ una vuelta más) y lejos de todos no hay ninguna', () => {
    for (const sp of START_POINTS) {
      const tilt = sp.tilt ?? 0;
      expect(currentStartPoint({ phi: sp.phi, z: sp.z, yaw: sp.yaw, tilt }, torso)).toBe(sp.id);
      expect(currentStartPoint({ phi: sp.phi + 2 * Math.PI, z: sp.z + 5, yaw: sp.yaw, tilt }, torso)).toBe(sp.id);
    }
    // epigastrio alto, a más de 10 cm de todas
    expect(currentStartPoint({ phi: Math.PI / 2, z: 150, yaw: 0, tilt: 0 }, torso)).toBeNull();
  });

  it('el radio de la ventana actual es menor que la distancia entre las dos ventanas más próximas, salvo la del corazón, que separa la inclinación', () => {
    let closest = Infinity;
    for (const a of START_POINTS)
      for (const b of START_POINTS) {
        if (a === b || a.id === 'heart4c' || b.id === 'heart4c') continue;
        closest = Math.min(closest, startPointDistanceMm({ phi: a.phi, z: a.z }, b, torso));
      }
    expect(closest).toBeGreaterThan(CURRENT_WINDOW_MM);
  });

  it('en el epigastrio de s0028, inclinar la sonda hacia la cabeza pasa de la VCI al corazón, y abanicar no saca de ninguna ventana (decisión 545)', () => {
    const { torso: body } = loadS0028().scene;
    const points = startPointsFor(body, { person: 's0028' });
    const epi = points.find((s) => s.id === 'epigastric')!,
      heart = points.find((s) => s.id === 'heart4c')!;
    expect(startPointDistanceMm({ phi: epi.phi, z: epi.z }, heart, body)).toBeLessThan(CURRENT_WINDOW_MM);
    const at = (tilt: number) => currentStartPoint({ phi: epi.phi, z: epi.z, yaw: epi.yaw, tilt }, body);
    expect(at(epi.tilt ?? 0)).toBe('epigastric');
    expect(at(heart.tilt!)).toBe('heart4c');
    expect(at(HEART_WINDOW_TILT - 0.01)).toBe('epigastric');
    expect(at(HEART_WINDOW_TILT + 0.01)).toBe('heart4c');
    // abanicar 30° a cada lado, la maniobra que piden sus indicaciones, no apaga la tarjeta de ninguna otra ventana. La aorta sí la
    // pierde hacia la cava, que corre a su lado (decisión 555)
    for (const sp of points)
      for (const fan of sp.id === 'heart4c' ? [] : sp.id === 'aortaSagittal' ? [0.52] : [-0.52, 0.52])
        expect(currentStartPoint({ phi: sp.phi, z: sp.z, yaw: sp.yaw, tilt: (sp.tilt ?? 0) + fan }, body), `${sp.id} ${fan}`).toBe(sp.id);
  });

  it('bajar la sonda siguiendo la cava no la lleva a la ventana de la aorta, y bajar por la aorta no saca de ella (decisión 555)', () => {
    const { torso: body } = loadS0028().scene;
    const points = startPointsFor(body, { person: 's0028' });
    const cava = points.find((s) => s.id === 'subxiphoid')!,
      aorta = points.find((s) => s.id === 'aortaSagittal')!;
    // Medido con el clasificador en 94 planos: con la inclinación de la cava el plano solo corta la cava, y con la de la aorta, la
    // aorta, aunque la sonda se corra 8 mm por la piel a un lado o a otro.
    for (const dz of [-15, 0, 15])
      for (const phi of [aorta.phi - 0.05, aorta.phi, aorta.phi + 0.05]) {
        const at = (tilt: number) => currentStartPoint({ phi, z: aorta.z + dz, yaw: cava.yaw, tilt }, body);
        expect(at(cava.tilt!), `cava ${dz} ${phi}`).not.toBe('aortaSagittal');
        expect(at(aorta.tilt!), `aorta ${dz} ${phi}`).toBe('aortaSagittal');
      }
  });

  it('la ventana actual es la del giro de la sonda: la subxifoidea (sagital) y la epigástrica (transversa) a 32 mm (decisión 83)', () => {
    // 1,5 cm a la derecha de la línea media, a la altura de las dos: 15 mm de la epigástrica y 17 de la subxifoidea
    const between = { phi: Math.acos(-15 / torso.a), z: -20, tilt: 0 };
    expect(currentStartPoint({ ...between, yaw: 0 }, torso)).toBe('subxiphoid');
    expect(currentStartPoint({ ...between, yaw: -Math.PI / 2 }, torso)).toBe('epigastric');
    // en el punto de la epigástrica con la sonda sagital no se está en ninguna (la subxifoidea queda a 32 mm)
    const epi = START_POINTS.find((s) => s.id === 'epigastric')!;
    expect(currentStartPoint({ phi: epi.phi, z: epi.z, yaw: 0, tilt: 0 }, torso)).toBeNull();
    // a 45° de giro ya no, ni con la sonda girada 180° (el marcador al otro lado: la imagen en espejo y, en las ventanas
    // basculadas o abanicadas, otro plano: la subcostal girada corta la aorta, la AMS y la vena renal izquierda)
    expect(currentStartPoint({ phi: epi.phi, z: epi.z, yaw: epi.yaw + CURRENT_WINDOW_YAW - 0.01, tilt: 0 }, torso)).toBe('epigastric');
    expect(currentStartPoint({ phi: epi.phi, z: epi.z, yaw: epi.yaw + CURRENT_WINDOW_YAW + 0.01, tilt: 0 }, torso)).toBeNull();
    for (const sp of START_POINTS)
      expect(currentStartPoint({ phi: sp.phi, z: sp.z, yaw: sp.yaw + Math.PI, tilt: sp.tilt ?? 0 }, torso), sp.id).toBeNull();
    // un giro NaN no es ninguna ventana
    expect(currentStartPoint({ phi: epi.phi, z: epi.z, yaw: Number.NaN, tilt: 0 }, torso)).toBeNull();
    // la diferencia de giro, por el arco corto, simétrica y en 0 … π (también a través de ±π)
    expect(yawDelta(0.1, -0.1)).toBeCloseTo(0.2, 12);
    expect(yawDelta(-0.1, 0.1)).toBeCloseTo(0.2, 12);
    expect(yawDelta(3.1, -3.1)).toBeCloseTo(2 * Math.PI - 6.2, 12);
    expect(yawDelta(Math.PI / 2, -Math.PI / 2)).toBeCloseTo(Math.PI, 12);
    expect(yawDelta(7, 7 - 2 * Math.PI)).toBeCloseTo(0, 12);
  });
});

describe('El examen en cuatro pasos (212 y 534)', () => {
  it('ofrece cuatro grupos y once accesos únicos, compartidos con las marcas 3D', () => {
    expect(WINDOW_GROUPS.map((group) => group.label)).toEqual(['Cava', 'Suprahepática', 'Porta', 'Riñón']);
    expect(WINDOW_GROUPS.map((group) => group.windows.map(([id]) => id))).toEqual([
      ['subxiphoid', 'epigastric', 'heart4c', 'aortaSagittal'],
      ['intercostal', 'subcostal'],
      ['portal', 'portalSubcostal'],
      ['renal', 'hepatorenal', 'splenorenal'],
    ]);
    const visible = windowMenuPoints(torso);
    expect(visible).toHaveLength(11);
    expect(new Set(visible.map((point) => point.id)).size).toBe(11);
    for (const point of visible) expect(START_POINTS).toContain(point);
    expect(visible.some((point) => point.id === 'flank' || point.id === 'portalTrunk')).toBe(false);
  });
});
