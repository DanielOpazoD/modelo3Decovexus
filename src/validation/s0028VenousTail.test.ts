import { expect, it } from 'vitest';
import { Interface, interfaceReflectivity } from '../anatomy/interfaces';
import { gpuPlan, S0028_TISSUE_LOOK } from '../anatomy/people/s0028/gpu';
import { Tissue, TISSUES } from '../anatomy/tissues';
import { Simulator } from '../app/simulator';
import { NORMAL_ADULT } from '../cases';
import { clonePatient } from '../physiology/patientState';
import { greyOfLevel } from '../ultrasound/greyMap';
import { VENOUS_TAIL_MM, venousWallTail } from '../ultrasound/pleura';
import { COLOR_PRIORITY_GREY, DEFAULT_BMODE, DISPLAY_REF_DB } from '../ultrasound/renderer';
import {
  FRAG_RAWFIELD,
  FRAG_RAWFIELD_CACHED,
  FRAG_RAWFIELD_CACHED_STEERED,
  FRAG_RAWFIELD_STEERED,
} from '../ultrasound/shaders/passes.glsl';
import { median, planarWall, simulate } from './support/interfaceTwin';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { fixturePerson } from './support/legacyPerson/state';
import { recordingGl } from './support/recordingGl';

// [ESTIMADO] Corte longitudinal a 10 cm. Tras el pulso queda 1 mm de transición en las paredes finas y 1,5 mm
// con el manguito portal. El banco de caras usa fundamental y compensa la atenuación por completo.
it.each([
  { name: 'porta', face: Interface.PortalLumen, radius: 6, thickness: 1.4, start: 1.5 },
  { name: 'VCI', face: Interface.IvcLumen, radius: 10, thickness: 0.8, start: 1 },
  { name: 'suprahepática', face: Interface.VeinLumen, radius: 4, thickness: 0.5, start: 1 },
])('$name conserva ecos tenues junto a la pared y el centro anecoico', ({ face, radius, thickness, start }) => {
  const portal = face === Interface.PortalLumen;
  const wall = portal ? S0028_TISSUE_LOOK[Tissue.VesselWallPortal].backscatter : TISSUES[Tissue.VesselWallThin].backscatter;
  const scene = planarWall(100, 0, thickness, wall, 0, face, radius);
  const { gainDb, dynamicRangeDb: range } = portal ? { gainDb: -2, dynamicRangeDb: 65 } : DEFAULT_BMODE;
  const profile = (venousTailMm: number) => {
    const image = simulate(scene, { model: 'echo', focus: 100, r0: 85, r1: 115, venousTailMm });
    const band = (from: number, to: number) => {
      const values: number[] = [];
      image.cls.forEach((c, i) => {
        // [ESTIMADO] 30 líneas centrales. Distancia anatómica fija en ambas adquisiciones.
        if (Math.abs((i % image.lines) - (image.lines - 1) / 2) >= 15 || c.kind !== 'blood' || c.ifd === undefined) return;
        if (c.ifd < from || c.ifd >= to) return;
        const db = 20 * Math.log10(image.env[i]) + DISPLAY_REF_DB + gainDb;
        values.push(255 * greyOfLevel(Math.max(0, Math.min(1, (db + range) / range))));
      });
      return median(values);
    };
    // Primer y segundo milímetro tras la transición y tercio central del radio. Objetivos en gris de la revisión visual.
    return [band(start, start + 1), band(start + 1, start + 2), band((2 * radius) / 3, radius)];
  };
  const [rim, inner, center] = profile(VENOUS_TAIL_MM);
  expect(profile(0)[0]).toBeLessThan(12);
  expect(rim).toBeGreaterThanOrEqual(15);
  expect(rim).toBeLessThanOrEqual(30);
  expect(inner).toBeLessThan(rim);
  expect(center).toBeLessThanOrEqual(12);
});

it('el eco se apaga hacia el eje y respeta ramas finas, endocardio, arterias y vía biliar', () => {
  for (const face of [Interface.PortalLumen, Interface.VeinLumen, Interface.IvcLumen]) {
    const tail = (d: number, r: number, se: number) => venousWallTail(face, d, 1 / r, se, VENOUS_TAIL_MM);
    expect(tail(0, 6, 1.8)).toBeGreaterThan(0);
    expect(tail(0, 6, 1.8) / interfaceReflectivity(face)).toBeCloseTo(face === Interface.PortalLumen ? 1.4 : 2.3, 6);
    expect(tail(1.8, 6, 1.8) / tail(0, 6, 1.8)).toBeCloseTo(1 / Math.E, 6);
    expect(tail(0.8, 2, 2) / tail(0, 2, 2)).toBeCloseTo(1 / Math.E, 6);
    expect(tail(4, 10, 4)).toBeCloseTo(tail(4, 10, 2), 6);
    // [ESTIMADO] En el eje de un tubo de 4 mm de diámetro, menos de una décima del eco propio de la sangre.
    expect(tail(2, 2, 2)).toBeLessThan(0.1 * TISSUES[Tissue.Blood].backscatter);
    expect(venousWallTail(face, 1, 1 / 6, 2, 0)).toBe(0);
  }
  expect(venousWallTail(Interface.VeinLumen, 0, 0, 2, VENOUS_TAIL_MM)).toBe(0);
  for (const face of [Interface.None, Interface.ArteryLumen, Interface.DuctLumen])
    expect(venousWallTail(face, 0, 1 / 6, 2, VENOUS_TAIL_MM)).toBe(0);
});

it('las cuatro variantes de B exigen sangre en los tres planos y usan la distancia por la normal del tubo', () => {
  for (const source of [FRAG_RAWFIELD, FRAG_RAWFIELD_STEERED, FRAG_RAWFIELD_CACHED, FRAG_RAWFIELD_CACHED_STEERED]) {
    expect(source).toContain('c.tissue == T_BLOOD && (c.iface == IF_VEIN || c.iface == IF_PORTAL)');
    for (const axis of ['x', 'y'])
      expect(source).toContain(`if (sideT.${axis} != T_BLOOD) share.${axis} = min(share.${axis}, 1.0 - normalCdf(z.${axis}))`);
    expect(source).toContain('uElevFocus.y > 0.0 && c.iface >= IF_VEIN && c.iface <= IF_PORTAL');
    expect(source).toContain('c.kc > 0.0 && ivec3(c.tissue, sideT) == ivec3(T_BLOOD)');
    expect(source).toContain('venousSpreadMm = min(min(se, uElevFocus.y), 0.4 / c.kc)');
    expect(source).toContain('c.ifd / (length(c.n) * venousSpreadMm)');
    // Cada índice de Interface debe seleccionar la amplitud del gemelo con la precisión de un float del shader.
    const values = /venousWallAmplitude = vec4\(([^)]+)\)\[c\.iface\]/.exec(source)?.[1].split(',').map(Number);
    expect(values).toHaveLength(4);
    for (const face of [Interface.None, Interface.VeinLumen, Interface.IvcLumen, Interface.PortalLumen])
      expect(Math.fround(values![face])).toBe(Math.fround(venousWallTail(face, 0, 1 / 6, 2, VENOUS_TAIL_MM)));
    expect(source).toContain('sideMag += venousWallAmplitude * exp(-venousOffset * venousOffset)');
  }
});

it('s0028 conserva el gris que decide la prioridad de Color y el pulso de medida de M', () => {
  loadS0028Fixture();
  const cpu = fixturePerson();
  const rec = recordingGl({ width: 320, height: 240 });
  const sim = new Simulator(clonePatient(NORMAL_ADULT), rec.canvas, undefined, undefined, {
    ...cpu,
    gpu: gpuPlan(cpu),
    loadSurfaces: () => Promise.resolve({}),
  });
  const frame = (color: boolean, mmode: boolean) => {
    sim.equipment = {
      ...sim.equipment,
      color: { ...sim.equipment.color, enabled: color },
      mmode: { ...sim.equipment.mmode, enabled: mmode },
    };
    rec.draws.length = 0;
    sim.render({ forceColor: color });
    const raw = rec.draws.filter((d) => d.frag.includes('sideMag += venousWallAmplitude'));
    expect(raw).toHaveLength(1);
    if (color) {
      const scan = rec.draws.find((d) => d.uniforms.uColorOn?.[0] === 1);
      expect(scan?.uniforms.uColorPriority).toEqual([COLOR_PRIORITY_GREY]);
    }
    return raw[0].uniforms.uElevFocus;
  };
  const focus = sim.transducer.elevationFocusMm;
  for (const mode of ['Color', 'M']) {
    // Formar también una mirada dirigida con el eco residual antes de cambiar de modo.
    expect(frame(false, false)).toEqual([focus, VENOUS_TAIL_MM]);
    expect(frame(false, false)).toEqual([focus, VENOUS_TAIL_MM]);
    expect(sim.renderer.compoundState().valid).toEqual([true, true, false]);
    expect(frame(mode === 'Color', mode === 'M')).toEqual([focus, 0]);
    expect(sim.renderer.compoundState().valid).toEqual([true, false, false]);
  }
  expect(frame(false, false)).toEqual([focus, VENOUS_TAIL_MM]);
  expect(rec.misuse).toEqual([]);
  sim.renderer.dispose();
});
