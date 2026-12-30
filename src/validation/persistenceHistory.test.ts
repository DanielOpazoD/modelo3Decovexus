import { describe, expect, it } from 'vitest';
import { Simulator } from '../app/simulator';
import { NORMAL_ADULT } from '../cases';
import { clonePatient } from '../physiology/patientState';
import { slideProbe } from '../probe/translation';
import { FRAG_PERSIST } from '../ultrasound/shaders/passes.glsl';
import { fixtureInstalled } from './support/legacyPerson/state';
import { recordingGl } from './support/recordingGl';

/**
 * Renderizador real sobre el WebGL falso: el peso de la historia (`uPersist`) que recibe la pasada P en cada
 * cuadro. La historia está en píxeles del lienzo con el abanico de su profundidad: si es de otra geometría (otra
 * profundidad, otro lienzo u otra rodaja) o se acaba de limpiar, mezclarla duplicaría el abanico u oscurecería
 * el cuadro, así que ese cuadro no la pesa.
 */
function rig(compound = false) {
  const rec = recordingGl({ width: 320, height: 240 });
  const sim = new Simulator(clonePatient(NORMAL_ADULT), rec.canvas, undefined, undefined, fixtureInstalled());
  sim.equipment = { ...sim.equipment, bmode: { ...sim.equipment.bmode, compound, persistence: 0.8 } };
  const frame = (): number => {
    rec.draws.length = 0;
    sim.advance(0.06);
    sim.render();
    const p = rec.draws.filter((d) => d.frag === FRAG_PERSIST);
    expect(p).toHaveLength(1);
    return p[0].uniforms.uPersist[0];
  };
  return { ...rec, sim, frame };
}

describe('persistencia: la historia solo se mezcla con su misma geometría', () => {
  it('el primer cuadro no mezcla la historia recién creada (negra); los siguientes sí', () => {
    const { frame } = rig();
    expect(frame()).toBe(0);
    expect(frame()).toBeCloseTo(0.8, 6);
    expect(frame()).toBeCloseTo(0.8, 6);
  });

  it('otra profundidad corta la historia en ese cuadro', () => {
    const { sim, frame } = rig();
    frame();
    frame();
    sim.equipment = { ...sim.equipment, bmode: { ...sim.bmode, depthMm: sim.bmode.depthMm - 30 } };
    expect(frame()).toBe(0);
    expect(frame()).toBeCloseTo(0.8, 6);
  });

  it('al abanicar se corta la historia de otro plano también con el compuesto apagado', () => {
    const { sim, frame } = rig();
    frame();
    expect(frame()).toBeCloseTo(0.8, 6);
    const before = sim.renderer.cineFrame(sim.renderer.cineCount - 1).persistenceEpoch;
    // 0,13° cambia la rodaja más de dos muestras al fondo del sector.
    sim.setPose({ ...sim.pose, tilt: sim.pose.tilt + 0.0023 });
    expect(frame()).toBe(0);
    const current = sim.renderer.cineFrame(sim.renderer.cineCount - 1).persistenceEpoch;
    expect(current).toBe(before + 1);
    expect(frame()).toBeCloseTo(0.8, 6);
    expect(sim.renderer.cineFrame(sim.renderer.cineCount - 1).persistenceEpoch).toBe(current);
  });

  it.each([true, false])('el arrastre lateral acumula el recorrido hasta cruzar una línea en el foco, compuesto=%s', (compound) => {
    const { sim, frame } = rig(compound);
    const r = sim.renderer;
    const start = { ...sim.pose, yaw: 0, rock: 0, tilt: 0 };
    const slide = (mm: number) => sim.setPose(slideProbe(start, mm, 0, sim.scene.torso, sim.transducer));
    // El mismo recorrido de 1,05 mm cruza una línea a 85 mm de foco (0,90 mm), pero no a 150 mm (1,30 mm).
    for (const focusMm of [150, 85]) {
      sim.equipment = { ...sim.equipment, bmode: { ...sim.bmode, focusMm } };
      slide(0);
      frame();
      for (const mm of [0.35, 0.7]) {
        slide(mm);
        expect(frame()).toBeCloseTo(0.8, 6);
      }
      const epoch = r.cineFrame(r.cineCount - 1).persistenceEpoch;
      for (const [step, mm] of [1.05, 0].entries()) {
        slide(mm);
        expect(frame()).toBeCloseTo(focusMm === 85 ? 0 : 0.8, 6);
        expect(r.cineFrame(r.cineCount - 1).persistenceEpoch).toBe(epoch + (focusMm === 85 ? step + 1 : 0));
        if (compound && focusMm === 85) {
          expect(r.compoundState()).toMatchObject({ look: 0, validCount: 1 });
          for (const count of [2, 3]) {
            expect(frame()).toBeCloseTo(0.8, 6);
            expect(r.compoundState().validCount).toBe(count);
          }
        }
      }
    }
  });

  it('al bascular en el mismo plano acumula el giro y descarta las miradas al cruzar una línea', () => {
    const { sim, frame } = rig(true);
    const r = sim.renderer;
    const rock = (degrees: number) => sim.setPose({ ...sim.pose, tilt: 0, rock: (degrees * Math.PI) / 180 });
    rock(0);
    frame();
    frame();
    frame();
    // A 18 cm, el paso entre líneas es de 1,49 mm. El eje recorre 1,26 mm a 0,4° y 1,88 mm a 0,6°.
    for (const degrees of [0.2, 0.4]) {
      rock(degrees);
      expect(frame()).toBeCloseTo(0.8, 6);
      expect(r.compoundState().validCount).toBe(3);
    }
    for (const degrees of [0.6, -0.4]) {
      const epoch = r.cineFrame(r.cineCount - 1).persistenceEpoch;
      rock(degrees);
      expect(frame()).toBe(0);
      expect(r.cineFrame(r.cineCount - 1).persistenceEpoch).toBe(epoch + 1);
      expect(r.compoundState()).toMatchObject({ look: 0, validCount: 1 });
      for (const count of [2, 3]) {
        expect(frame()).toBeCloseTo(0.8, 6);
        expect(r.compoundState().validCount).toBe(count);
      }
    }
  });

  it('sin compuesto, el mismo giro de medio grado cruza una línea a 18 cm y queda por debajo a 10 cm', () => {
    const { sim, frame } = rig();
    for (const depthMm of [100, 180]) {
      sim.equipment = { ...sim.equipment, bmode: { ...sim.bmode, depthMm } };
      sim.setPose({ ...sim.pose, tilt: 0, rock: 0 });
      expect(frame()).toBe(0);
      sim.setPose({ ...sim.pose, rock: Math.PI / 360 });
      expect(frame()).toBeCloseTo(depthMm === 100 ? 0.8 : 0, 6);
      expect(frame()).toBeCloseTo(0.8, 6);
    }
  });

  it('al apretar o soltar en el mismo plano, la presión adquirida delimita la persistencia y las miradas', () => {
    const { sim, frame } = rig(true);
    const r = sim.renderer;
    const epoch = () => r.cineFrame(r.cineCount - 1).persistenceEpoch;
    frame();
    frame();
    frame();
    const before = epoch();
    // A 18 cm, dos muestras son 0,35 mm. La historia parte del apoyo inicial, no del último paso.
    for (const lift of [-0.15, -0.3]) {
      sim.setPose({ ...sim.pose, lift });
      expect(frame()).toBeCloseTo(0.8, 6);
      expect(r.compoundState().validCount).toBe(3);
    }
    for (const lift of [-0.45, -6, 0]) {
      const previous = epoch();
      sim.setPose({ ...sim.pose, lift });
      expect(frame()).toBe(0);
      expect(epoch()).toBe(previous + 1);
      expect(r.compoundState()).toMatchObject({ look: 0, validCount: 1 });
      for (const count of [2, 3]) {
        expect(frame()).toBeCloseTo(0.8, 6);
        expect(r.compoundState().validCount).toBe(count);
      }
    }
    expect(epoch()).toBe(before + 3);
  });

  it('al reconstruir el cine recuerda el apoyo de ese cuadro aunque el compuesto esté apagado', () => {
    const { sim, canvas, frame } = rig();
    sim.setPose({ ...sim.pose, lift: -3 });
    frame();
    frame();
    sim.setPose({ ...sim.pose, lift: 0 });
    frame();
    sim.frozen = true;
    sim.renderer.cineSeal();
    canvas.width -= 16;
    sim.renderer.showCine(0);
    sim.renderer.cineExit();
    sim.frozen = false;
    expect(frame()).toBe(0);
    expect(frame()).toBeCloseTo(0.8, 6);
  });

  it('un abanico gradual descarta las miradas de la rodaja anterior al acumular dos muestras', () => {
    const { sim, frame } = rig(true);
    frame();
    frame();
    frame();
    expect(sim.renderer.compoundState().validCount).toBe(3);
    const base = sim.pose;
    for (const tilt of [0.0008, 0.0016]) {
      sim.setPose({ ...base, tilt: base.tilt + tilt });
      expect(frame()).toBeCloseTo(0.8, 6);
      expect(sim.renderer.compoundState().validCount).toBe(3);
    }
    sim.setPose({ ...base, tilt: base.tilt + 0.0025 });
    expect(frame()).toBe(0);
    expect(sim.renderer.compoundState()).toMatchObject({ look: 0, valid: [true, false, false] });
    expect(frame()).toBeCloseTo(0.8, 6);
    expect(sim.renderer.compoundState().validCount).toBe(2);
  });

  it('tras redimensionar el cine, un cuadro de otra rodaja tampoco pesa al volver a vivo', () => {
    const { sim, canvas, frame } = rig();
    frame();
    frame();
    sim.setPose({ ...sim.pose, tilt: sim.pose.tilt + 0.003 });
    frame();
    sim.frozen = true;
    sim.renderer.cineSeal();
    canvas.width -= 16;
    sim.renderer.showCine(0);
    sim.renderer.cineExit();
    sim.frozen = false;
    expect(frame()).toBe(0);
    expect(frame()).toBeCloseTo(0.8, 6);
  });

  it('otro tamaño del lienzo corta la historia y su época: el cine no mezcla a través del cambio', () => {
    const { sim, canvas, frame } = rig();
    frame();
    frame();
    const before = sim.renderer.cineFrame(sim.renderer.cineCount - 1).persistenceEpoch;
    canvas.width -= 16;
    expect(frame()).toBe(0);
    expect(sim.renderer.cineFrame(sim.renderer.cineCount - 1).persistenceEpoch).not.toBe(before);
    expect(frame()).toBeCloseTo(0.8, 6);
  });

  it('tras cambiar de escena (historia limpiada a negro) el primer cuadro no la mezcla', () => {
    const { sim, frame } = rig();
    frame();
    frame();
    sim.renderer.setScene(sim.scene);
    expect(frame()).toBe(0);
    expect(frame()).toBeCloseTo(0.8, 6);
  });

  it('decisión 80: si el lienzo cambia con la imagen congelada, la historia es el cuadro mostrado y al descongelar sigue', () => {
    const { sim, canvas, frame } = rig();
    frame();
    frame();
    sim.frozen = true;
    sim.renderer.cineSeal();
    canvas.width -= 16;
    sim.renderer.showCine(sim.renderer.cineCount - 1);
    sim.renderer.cineExit();
    sim.frozen = false;
    expect(frame()).toBeCloseTo(0.8, 6);
    // y si además cambió la profundidad, el primer cuadro en vivo la corta
    sim.frozen = true;
    sim.renderer.cineSeal();
    canvas.width += 16;
    sim.renderer.showCine(sim.renderer.cineCount - 1);
    sim.renderer.cineExit();
    sim.equipment = { ...sim.equipment, bmode: { ...sim.bmode, depthMm: sim.bmode.depthMm - 30 } };
    sim.frozen = false;
    expect(frame()).toBe(0);
  });
});
