import { expect, it } from 'vitest';
import { S0028_MUSCLE_BACKSCATTER, S0028_STRIATION_GLSL, S0028_STRIATION_KEPT_BACKSCATTER } from '../anatomy/gpu/s0028Wall.glsl';
import { INTERFACE_COUNT, INTERFACES, Interface } from '../anatomy/interfaces';
import { S0028_INTERFACE_LOOK, S0028_TISSUE_LOOK } from '../anatomy/people/s0028/gpu';
import { HEART_FACE_SHIFT_MM, MYOCARDIUM_LOOK } from '../anatomy/people/s0028/heartModel';
import { S0028_LUMBAR_BODY_RADIUS_MM } from '../anatomy/people/s0028/solidsData';
import { Tissue, TISSUES } from '../anatomy/tissues';
import { wallThicknessMm } from '../anatomy/vesselTree';
import { focalGain, frequencyRatio } from '../ultrasound/beamEcho';
import { axialSigmaMm, lateralSigmaMm } from '../ultrasound/beamModel';
import { applyComplexKernel, CLUTTER, clutterParams, lateralKernel } from '../ultrasound/clutter';
import {
  corticalShape,
  curvatureCoherence,
  diffuseEchoField,
  facetEchoField,
  facetTiltRms,
  IFACE_SHIFT_MM,
  interfaceUniforms,
  obliqueShape,
} from '../ultrasound/interfaceEcho';
import { VENOUS_TAIL_MM } from '../ultrasound/pleura';
import { DEFAULT_BMODE, DISPLAY_REF_DB } from '../ultrasound/renderer';
import { bmodeBeam, CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import { WALL_TEXTURE } from '../ultrasound/wallTexture';
import { circleVessel, envBilinear, FINE, HALF, LINES, linePitch, median, RC, simulate } from './support/interfaceTwin';

const db = (power: number) => 10 * Math.log10(power);
const ampDb = (ratio: number) => 20 * Math.log10(ratio);
const back = (t: Tissue) => (S0028_TISSUE_LOOK as Record<number, { backscatter?: number }>)[t]?.backscatter ?? TISSUES[t].backscatter;

it('s0028: la grasa visceral separa hígado y riñón, y el contenido digestivo conserva ecos y atenuación (decisión 355)', () => {
  // Lo que separa los órganos en la imagen es el contraste con la grasa que los rodea: al menos 4 dB sobre el hígado y 5 sobre la
  // corteza renal; el seno sigue siendo lo más brillante del riñón.
  for (const fat of [Tissue.PerirenalFat, Tissue.MesentericFat]) {
    expect(db(back(fat) / back(Tissue.Liver))).toBeGreaterThan(4);
    expect(db(back(fat) / back(Tissue.RenalCortex))).toBeGreaterThan(5);
    expect(back(fat)).toBeLessThan(back(Tissue.RenalSinus));
  }
  expect(back(Tissue.PerirenalFat)).toBeGreaterThan(back(Tissue.MesentericFat));
  // El panículo y la grasa preperitoneal conservan el material hipoecoico de la pared.
  expect(back(Tissue.Fat)).toBe(TISSUES[Tissue.Fat].backscatter);
  // Estómago y colon llenos: ecos propios (no anecoico como el líquido) y más atenuación que el hígado, que deja sombra detrás.
  const look = S0028_TISSUE_LOOK as Record<number, { backscatter?: number; attenuation?: number; speckleClump?: number }>;
  for (const content of [Tissue.GastricContents, Tissue.ColonicContents]) {
    expect(back(content)).toBeGreaterThan(20 * TISSUES[Tissue.Fluid].backscatter);
    expect(TISSUES[content].alpha1 * (look[content].attenuation ?? 1)).toBeGreaterThan(TISSUES[Tissue.Liver].alpha1);
  }
  const clump = look[Tissue.GastricContents].speckleClump ?? TISSUES[Tissue.GastricContents].speckleClump;
  expect(clump).toBeGreaterThan(TISSUES[Tissue.Liver].speckleClump ?? 0);
  expect(clump).toBeLessThan(TISSUES[Tissue.ColonicContents].speckleClump!);
  // El páncreas queda entre el hígado y la grasa que lo rodea: al menos 2 dB sobre el uno y 1 bajo la otra (decisión 367).
  expect(db(back(Tissue.Pancreas) / back(Tissue.Liver))).toBeGreaterThan(2);
  expect(db(back(Tissue.MesentericFat) / back(Tissue.Pancreas))).toBeGreaterThan(1);
  // Las cotas de 357 y 370 equivalen a 12 dB en amplitud. El contraste tras el haz se comprueba abajo.
  expect(ampDb(back(Tissue.VesselWallPortal) / back(Tissue.Liver))).toBeGreaterThan(12);
  expect(TISSUES[Tissue.VesselWallPortal].backscatter).toBe(2.6);
  expect(back(Tissue.VesselWallThin)).toBe(TISSUES[Tissue.VesselWallThin].backscatter);
  expect(ampDb(back(Tissue.ArteryWall) / back(Tissue.Liver))).toBeGreaterThan(12);
  expect(ampDb(back(Tissue.ArteryWall) / back(Tissue.VesselWallThin))).toBeGreaterThan(12);
  // Solo aspecto: ningún tejido cambia de velocidad, densidad ni clase (gas, hueso).
  for (const [t, row] of Object.entries(look)) {
    const wall = [Tissue.ArteryWall, Tissue.VesselWallPortal].includes(Number(t));
    expect(Object.keys(row).filter((k) => !['backscatter', 'speckleClump', 'attenuation'].includes(k))).toEqual(
      wall ? ['colorBackscatter'] : [],
    );
  }
  expect(S0028_TISSUE_LOOK[Tissue.ArteryWall].colorBackscatter).toBe(4.5);
  expect(S0028_TISSUE_LOOK[Tissue.VesselWallPortal].colorBackscatter).toBe(5.5);
});

// Contraste mínimo en los flancos y oscuridad mínima del centro respecto al fondo, en dB [ESTIMADO].
// El vaso de 4 mm de diámetro controla el relleno de las ramas próximas al límite de resolución lateral.
it.each([
  ['VesselWallPortal', Interface.PortalLumen, 4, Tissue.Liver, 12, 12],
  ['VesselWallPortal', Interface.PortalLumen, 2, Tissue.Liver, 2, 6],
  ['ArteryWall', Interface.ArteryLumen, 8, Tissue.MesentericFat, 6, 12],
] as const)(
  's0028: %s en los flancos tras la PSF, sin rellenar la luz (cara %i, radio %i mm)',
  (name, face, radius, outside, minDb, darkDb) => {
    // Corte a 10 cm. La aorta lleva los 1,2 mm de vesselTree, la porta el espesor que corresponde a su radio.
    const wall = Tissue[name];
    const thickness = wallThicknessMm({ wallTissue: wall, wallMm: 1.2 }, radius);
    const tube = circleVessel([0, 100], radius, thickness, back(wall), 0, face);
    const image = simulate(
      {
        classify(p) {
          const c = tube.classify(p);
          return c.kind === 'liver' ? { ...c, back: back(outside) } : c;
        },
      },
      { model: 'echo', r0: 85, r1: 115, focus: 100, venousTailMm: VENOUS_TAIL_MM },
    );
    const rim: number[] = [],
      reference: number[] = [],
      lumen: number[] = [];
    for (let deg = 0; deg < 360; deg += 3) {
      const angle = (deg * Math.PI) / 180;
      const at = (r: number) => {
        const x = r * Math.sin(angle),
          y = RC + 100 + r * Math.cos(angle);
        return envBilinear(image, ((Math.atan2(x, y) / HALF + 1) * LINES) / 2 - 0.5, Math.hypot(x, y) - RC);
      };
      reference.push(at(radius + 5));
      lumen.push(at(radius / 4));
      if (Math.abs(Math.cos(angle)) < 0.5) rim.push(Math.max(...Array.from({ length: 11 }, (_, i) => at(radius + (i * thickness) / 10))));
    }
    const background = median(reference);
    // En al menos tres cuartos de los flancos (60–90°), donde se pierde la especular.
    expect(ampDb(rim.sort((a, b) => a - b)[Math.floor(rim.length / 4)] / background)).toBeGreaterThan(minDb);
    expect(ampDb(background / median(lumen))).toBeGreaterThan(darkDb);
  },
);

it('s0028 conserva el calibre aparente en B de una VCI de 20 mm al añadir el eco de pared', () => {
  // Radio de referencia y espesor de ivcInfra. Pulso fundamental, profundidad y foco de la subxifoidea.
  const scene = circleVessel([0, 100], 10, 0.8, back(Tissue.VesselWallThin), 0, Interface.IvcLumen);
  const image = (venousTailMm: number) => simulate(scene, { model: 'echo', depth: 165, focus: 85, r0: 85, r1: 115, venousTailMm });
  const base = image(0);
  const current = image(VENOUS_TAIL_MM);
  // Como en interfaceEcho, umbral fijo a −20 dB del pico original de cada pared. Desde fuera hacia el centro.
  const shift = (line: number, posterior: boolean) => {
    // Muestras nativas de la pared al centro. Un pico del hígado vecino sesgaría el nivel de cruce.
    const indices = Array.from({ length: Math.floor(base.nv / 2) }, (_, i) => (posterior ? base.nv - 1 - i : i) * base.lines + line);
    const wall = indices.findIndex((i) => base.cls[i].kind === 'wall');
    expect(wall).toBeGreaterThanOrEqual(0);
    const profile = (img: typeof base) => indices.slice(wall).map((i) => img.env[i]);
    const before = profile(base);
    const peak = Math.max(...before);
    const start = before.indexOf(peak);
    const edge = (a: number[]) => {
      expect(a[start]).toBeGreaterThan(peak / 10);
      const i = a.findIndex((v, j) => j > start && v <= peak / 10);
      expect(i).toBeGreaterThan(start);
      return i - 1 + (peak / 10 - a[i - 1]) / (a[i] - a[i - 1]);
    };
    return (edge(profile(current)) - edge(before)) * base.dr;
  };
  // [ESTIMADO] Ocho líneas centrales, a menos de 4 mm del eje. Tolerancia del responsable en el diámetro, en mm.
  for (let u = LINES / 2 - 4; u < LINES / 2 + 4; u++) {
    expect(Math.abs(shift(u, false) + shift(u, true)), `línea ${u}`).toBeLessThanOrEqual(0.3);
  }
});

it('s0028: las pirámides conservan ecos internos y se separan de las columnas corticales al abanicar (521)', () => {
  const medulla = back(Tissue.RenalMedulla);
  expect(medulla).toBeGreaterThan(back(Tissue.Blood));
  // Unos 10 dB por debajo de la corteza: a 12 las pirámides se leían como quistes, y a 7 no se veían (decisión 564).
  expect(medulla).toBeLessThanOrEqual(back(Tissue.RenalCortex) / 2.5);
  expect(medulla).toBeGreaterThanOrEqual(back(Tissue.RenalCortex) / 3.5);
});

it('s0028: el músculo de la pared, más oscuro que su grasa y estriado; Scarpa, más tenue que las otras caras (decisión 390)', () => {
  // Criterio del responsable (14-11-2026): grasa y músculo tenían el mismo gris rayado y las caras de la pared brillaban igual.
  // La retrodispersión y la reflectividad son amplitudes: 20·log10.
  expect(ampDb(back(Tissue.Fat) / back(Tissue.Muscle))).toBeGreaterThan(8);
  // Las estrías conservan el brillo absoluto de la decisión 366 (fondo 0,24): solo baja el fondo entre ellas. El GLSL de s0028 sube
  // su peso con la ganancia común G: 1 + (G − 1)·k = 0,24·G / fondo.
  expect(back(Tissue.Muscle)).toBe(S0028_MUSCLE_BACKSCATTER);
  const ratio = (S0028_STRIATION_KEPT_BACKSCATTER / S0028_MUSCLE_BACKSCATTER).toFixed(4);
  expect(S0028_STRIATION_GLSL).toContain(`((${ratio}*WT_STRIA_GAIN-1.0)/(WT_STRIA_GAIN-1.0))*mask`);
  const gain = WALL_TEXTURE.striationBack / TISSUES[Tissue.Muscle].backscatter,
    boost = (Number(ratio) * gain - 1) / (gain - 1);
  expect(back(Tissue.Muscle) * (1 + (gain - 1) * boost)).toBeCloseTo(S0028_STRIATION_KEPT_BACKSCATTER * gain, 6);
  const own = interfaceUniforms(1, undefined, S0028_INTERFACE_LOOK),
    shared = interfaceUniforms(1),
    amplitude = (u: Float32Array, face: Interface) => u[4 * face];
  for (const face of [Interface.DeepFascia, Interface.Peritoneum])
    expect(ampDb(amplitude(own, face) / amplitude(own, Interface.Scarpa)), Interface[face]).toBeGreaterThan(12);
  // Control: con la tabla común Scarpa queda a menos de 7 dB de la fascia profunda.
  expect(ampDb(amplitude(shared, Interface.DeepFascia) / amplitude(shared, Interface.Scarpa))).toBeLessThan(7);
  // Solo cambian las caras con aspecto propio; el resto sube igual que en la otra persona.
  for (let face = 1; face < INTERFACE_COUNT; face++)
    if (!(face in S0028_INTERFACE_LOOK)) expect(own.subarray(4 * face, 4 * face + 4)).toEqual(shared.subarray(4 * face, 4 * face + 4));
});

it('s0028: el eco especular del pericardio supera al de la pared a 60° y se apaga a 75° (decisión 595)', () => {
  const face = Interface.Pericardium;
  const { geometry, beam } = CONVEX_C35_PROFILE;
  const k0 = (2 * Math.PI) / beam.lambdaMm;
  // Flanco auricular a 90 mm. Faceta sin inclinación local, en contacto con el saco. Paso de línea de obliqueShape en GLSL.
  const gap = ((geometry.curvatureRadius + 90) * 2 * geometry.halfSector) / geometry.lines;
  const echo = (deg: number, own = true) => {
    const c = Math.cos((deg * Math.PI) / 180);
    const spec = facetEchoField(face, c, 1, IFACE_SHIFT_MM, k0, undefined, own ? S0028_INTERFACE_LOOK : undefined);
    // heartFace en el centro del pulso exterior, con el reparto entre líneas de la decisión 546 y sin la variación local.
    const pulse = obliqueShape(0, c, gap) + obliqueShape(2 * HEART_FACE_SHIFT_MM, c, gap);
    return spec * pulse * 10 ** (MYOCARDIUM_LOOK.pericardiumDb / 20);
  };
  // [ESTIMADO] Antes de la PSF, frente al miocardio con pérdida máxima, al menos 6 dB por encima a 60° y 20 dB por debajo a 75°.
  const wall = back(Tissue.Myocardium) * 10 ** (MYOCARDIUM_LOOK.lossDb / 20);
  expect(echo(60, false)).toBeLessThan(back(Tissue.Blood));
  expect(echo(60)).toBeGreaterThan(2 * wall);
  expect(echo(75)).toBeLessThan(wall / 10);
  // [ESTIMADO] Limitar el brillo de frente y la subida de la difusa (menos de 6 dB) al ensanchar el lóbulo.
  expect(echo(0)).toBeLessThan(echo(0, false) / 2);
  const diffuse = diffuseEchoField(face, 1, IFACE_SHIFT_MM, k0, undefined, S0028_INTERFACE_LOOK);
  expect(diffuse).toBeLessThan(2 * diffuseEchoField(face, 1, IFACE_SHIFT_MM, k0));
  // Se ensancha la respuesta angular y se conserva la inclinación de las facetas (572).
  const tilt = 4 * face + 3;
  expect(interfaceUniforms(k0, undefined, S0028_INTERFACE_LOOK)[tilt]).toBe(interfaceUniforms(k0)[tilt]);
});

it('s0028: la cortical ancha conserva sus facetas de 5° y, de refilón, no da destellos (decisión 572)', () => {
  const K0 = (2 * Math.PI * 3.5e6) / 1540 / 1000,
    own = interfaceUniforms(K0, undefined, S0028_INTERFACE_LOOK),
    shared = interfaceUniforms(K0),
    rad = (deg: number) => (deg * Math.PI) / 180;
  const face = Interface.RibCortex;
  // El aspecto ensancha el lóbulo (pendiente 0,5: 1/(4s²) = 1); la faceta sigue siendo la de la tabla de la cara.
  expect(own[4 * face + 2]).toBeCloseTo(1, 6);
  expect(shared[4 * face + 2]).toBeGreaterThan(5);
  expect(own[4 * face + 3]).toBe(shared[4 * face + 3]);
  expect(Math.sqrt(own[4 * face + 3] % 1)).toBeCloseTo(facetTiltRms(INTERFACES[face].slopeRms), 6);
  // Ningún aspecto deja una faceta sin lóbulo propio: kf = 1 − 4·σ_t²/(4s²) es el radicando de la GLSL.
  for (let id = 1; id < INTERFACE_COUNT; id++) expect(1 - 4 * (own[4 * id + 3] % 1) * own[4 * id + 2], Interface[id]).toBeGreaterThan(0.5);
  const tilt = Math.sqrt(own[4 * face + 3] % 1);
  expect(tilt).toBeCloseTo(Math.tan(rad(5)), 6);
  // Un platillo vertebral a 71° con la faceta 2σ hacia la sonda, frente a la misma cara de frente.
  const cosF = (sigma: number) => Math.cos(rad(71) - Math.atan(2 * sigma)),
    echo = (c: number) => facetEchoField(Interface.RibCortex, c, 1, IFACE_SHIFT_MM, K0, undefined, S0028_INTERFACE_LOOK),
    glint = echo(cosF(tilt)) / echo(1);
  expect(glint).toBeLessThan(0.2);
  // Además reparte su pulso hasta la línea vecina (1,17 mm a 130 mm con 192 líneas): su punto más alto queda bajo el 4 % del eco de frente.
  const peak = Math.max(...Array.from({ length: 200 }, (_, i) => corticalShape(i / 100, Math.cos(rad(71)), 1.17)));
  expect(peak).toBeLessThan(0.25);
  expect(glint * peak).toBeLessThan(0.04);
  // Control: con la faceta inclinada según la pendiente del aspecto (σ_t 0,25, lóbulo propio 0,75·s²) devolvía más de la mitad
  // del eco de su cara de frente, en un pulso sin repartir.
  const c2 = cosF(0.25) ** 2;
  expect(Math.exp(-(1 - c2) / c2 / 0.75) / c2).toBeGreaterThan(0.5);
});

it('s0028: el diafragma con pulmón detrás conserva el lóbulo ancho sin ganar amplitud', () => {
  const K0 = (2 * Math.PI * 3.5e6) / 1540 / 1000,
    face = Interface.Pleura,
    look = S0028_INTERFACE_LOOK[face],
    own = interfaceUniforms(K0, undefined, S0028_INTERFACE_LOOK),
    shared = interfaceUniforms(K0);
  // El lóbulo sigue siendo el de la 542 (pendiente 0,5). Como en la cortical (583), la ganancia 0,21/0,5 devuelve a la difusa
  // su amplitud de tabla y a la especular su escala 1/s: de frente queda unos 8 dB bajo la cara estrecha, no por encima.
  expect(own[4 * face + 2]).toBeCloseTo(1, 6);
  expect(look.gain * (look.slopeRms / INTERFACES[face].slopeRms)).toBeCloseTo(1, 2);
  const front = (l?: typeof S0028_INTERFACE_LOOK) => facetEchoField(face, 1, 1, IFACE_SHIFT_MM, K0, undefined, l);
  expect(ampDb(front(S0028_INTERFACE_LOOK) / front())).toBeLessThan(-6.5);
  expect(ampDb(front(S0028_INTERFACE_LOOK) / front())).toBeGreaterThan(-9.5);
  expect(own[4 * face] / shared[4 * face]).toBeCloseTo(look.gain, 6);
});

it('s0028: la cima lumbar conserva un pico brillante y fino sin recorte tras la PSF', () => {
  // [ESTIMADO] Cima a 130 mm en armónica, con la atenuación hepática compensada por la TGC.
  // Especular frontal coherente entre líneas, sin moteado. Núcleos de las pasadas C y D del banco de caras.
  const face = Interface.RibCortex,
    r = 130,
    beam = bmodeBeam(CONVEX_C35_PROFILE, { harmonic: true }),
    k0 = (2 * Math.PI) / beam.lambdaMm,
    { depthMm, focusMm } = DEFAULT_BMODE,
    dr = depthMm / FINE,
    sigma = axialSigmaMm(r, beam) / dr,
    radius = Math.ceil(2.5 * sigma),
    weights = Array.from({ length: 2 * radius + 1 }, (_, i) => Math.exp(-0.5 * ((i - radius) / sigma) ** 2)),
    lat = lateralSigmaMm(r, focusMm, beam),
    kernel = lateralKernel(lat / linePitch(r), clutterParams(0, CLUTTER.fatRefMm, true)),
    lateral = Math.hypot(...applyComplexKernel(kernel, () => [1, 0])),
    curv = curvatureCoherence(lat, 1, 1 / S0028_LUMBAR_BODY_RADIUS_MM, 0, k0 * frequencyRatio(r, beam)),
    spec = (cosF: number) => facetEchoField(face, cosF, curv, IFACE_SHIFT_MM, k0, undefined, S0028_INTERFACE_LOOK),
    gain = (2 * focalGain(r, focusMm, beam) * lateral) / (Math.sqrt(Math.PI) * Math.hypot(...weights));
  const level = (offset: number) => {
    const axial = weights.reduce((sum, w, i) => {
      const d = IFACE_SHIFT_MM + (offset + i - radius) * dr;
      return sum + (d < 0 ? 0 : w * corticalShape(d, 1, linePitch(r)));
    }, 0);
    return ampDb(gain * spec(1) * axial) + DISPLAY_REF_DB;
  };
  // [ESTIMADO] Pico en el blanco con un recorte menor de 3 dB (la columna se lee hiperecogénica, criterio del responsable) y
  // caída de al menos 6 dB a ±3 muestras (±0,53 mm), ya bajo el blanco: la línea no se ensancha.
  const peak = level(0);
  expect(peak).toBeLessThan(3);
  expect(peak).toBeGreaterThan(-3);
  for (const offset of [-3, 3]) {
    expect(level(offset)).toBeLessThan(peak - 6);
    expect(level(offset)).toBeLessThan(-3);
  }
  // [ESTIMADO] A 45° la faceta pierde brillo, pero conserva al menos la mitad de la amplitud antes del reparto entre líneas.
  expect(spec(Math.SQRT1_2)).toBeLessThan(spec(1));
  expect(spec(Math.SQRT1_2)).toBeGreaterThan(spec(1) / 2);
  // Ensanchar el lóbulo deja la difusa 3,5 dB sobre la de la tabla común (0,45·0,5/0,15 = 1,5): con la compensación exacta
  // (0,30) la columna no se leía hiperecogénica a través del hígado.
  expect(diffuseEchoField(face, 1, IFACE_SHIFT_MM, k0, undefined, S0028_INTERFACE_LOOK)).toBeCloseTo(
    1.5 * diffuseEchoField(face, 1, IFACE_SHIFT_MM, k0),
    5,
  );
});
