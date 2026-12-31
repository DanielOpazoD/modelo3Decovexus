import { beforeAll, expect, it } from 'vitest';
import {
  hepatorenalColonAngle,
  hepatorenalPoleBalance,
  loadS0028,
  portalDarkLumen,
  renalSection,
  renalWindowCoverage,
  s0028AtriumWindow,
  sectorFraction,
  shadowedLumen,
  s0028WindowTargets,
  scoreWindow,
  type WindowScore,
} from '../../tools/anatomy/s0028Windows';
import { Interface } from '../anatomy/interfaces';
import { S0028_KIDNEY_FRAMES } from '../anatomy/people/s0028/cpu';
import { S0028_BUNDLE } from '../anatomy/people/s0028/descriptor';
import { S0028_INTERFACE_LOOK } from '../anatomy/people/s0028/gpu';
import { torsoDepth, torsoSkinPoint } from '../anatomy/primitives';
import { Tissue, TISSUES } from '../anatomy/tissues';
import { bestGateOnVessel } from '../app/gatePlacement';
import { S0028_POINTS, type StartPoint } from '../app/startPoints';
import { windowPreset } from '../app/windowPreset';
import { NORMAL_ADULT, SEVERE_CONGESTION } from '../cases';
import { add, dot, scale, sub, type Vec3 } from '../core/vec3';
import { PhysiologyEngine } from '../physiology/engine';
import { probeContact } from '../probe/contact';
import { CONVEX_C35, lineDirection, pointOnLine, probeFrame, type ProbePose } from '../probe/probe';
import { lateralSigmaMm } from '../ultrasound/beamModel';
import { CLUTTER, clutterParams, lateralKernel } from '../ultrasound/clutter';
import {
  corticalShape,
  faceDelta,
  facetCosine,
  facetEchoField,
  facetTilt,
  IFACE_MIN_COS,
  IFACE_SHIFT_MM,
} from '../ultrasound/interfaceEcho';
import { bmodeBeam, CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import { mirrorCrossing } from '../ultrasound/transmission';
import { K0, LINES, linePitch, thetaOf } from './support/interfaceTwin';
import { BASELINE_CALIBER } from './support/legacyPerson/scene';

let person: ReturnType<typeof loadS0028>;
beforeAll(() => {
  person = loadS0028();
}, 60_000);
const poseOf = (id: string): ProbePose => {
  const sp = S0028_POINTS.find((p) => p.id === id)!;
  return { phi: sp.phi, z: sp.z, lift: 0, yaw: sp.yaw, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 };
};
const scores = (): Record<string, WindowScore> =>
  Object.fromEntries(s0028WindowTargets(person.scene).map((t) => [t.id, scoreWindow(person.anatomy, person.sample, poseOf(t.id), t)]));

it('la piel se acerca a la fascia al reducir un cuarto del panículo de s0028', () => {
  const { scene } = person;
  const wall = scene.person.cpu.regional!;
  // Espesores y puntos de la fascia profunda del modelo anterior, en mm LAS y sin compresión.
  for (const [id, phi, z, originalFat, fascia] of [
    ['subxiphoid', 1.538, -47.8, 26.79, [3.96, 95.52, -57.32]],
    ['subcostal', 2.187, -84.5, 28.11, [-61, 85.97, -84.5]],
    ['hepatorenal', 3.308, -105.2, 31.19, [-119.96, -18.88, -114.5]],
    ['splenorenal', -0.082, -81.5, 25.41, [139.66, -7.63, -84.28]],
  ] as const) {
    const skin = torsoSkinPoint(phi, z, scene.torso);
    const surface = wall.s0028WallAt(skin)!;
    const deep = wall.s0028WallAt([...fascia])!;
    expect(surface.kind, id).toBe('known');
    expect(deep.kind, id).toBe('known');
    if (surface.kind !== 'known' || deep.kind !== 'known') continue;
    expect(Math.abs(surface.depthMm), id).toBeLessThan(0.1);
    // En la esplenorrenal la carta fuente pasa de 20 a 40 mm de grasa en 1 cm; la pared idealizada reparte ese escalón y su fascia baja
    // 2,5–3,1 mm (decisión 559).
    const step = id === 'splenorenal' ? 1.5 : 0;
    expect(Math.abs(surface.outerMm - 1.5 - 0.75 * originalFat), id).toBeLessThan(1.5 + step);
    expect(Math.abs(deep.depthMm - deep.outerMm), id).toBeLessThan(3 + step);
  }
});

it('cada ventana de s0028 muestra su hito: dentro del sector, sin hueso ni pulmón delante y con la sonda apoyada', () => {
  for (const [id, q] of Object.entries(scores())) {
    const tag = `${id}: ${JSON.stringify(q)}`;
    expect(q.seen, tag).toBeGreaterThanOrEqual(0.8);
    // Las ventanas de suprahepáticas apoyan junto al reborde costal: una quinta parte de sus líneas queda sin acoplar.
    expect(q.coupled, tag).toBeGreaterThanOrEqual(['intercostal', 'subcostal'].includes(id) ? 0.75 : 0.9);
    // Fracción de la profundidad libre de barreras: las que miran hacia la cava ven el pulmón al fondo.
    // La esplenorrenal entra entre costillas con el receso pulmonar por encima del bazo (decisión 408).
    // Detrás de su riñón, los discos cierran los huecos por los que el haz seguía entre vértebras (531): sin ellos da 0,610 y con
    // ellos 0,587, con el riñón igual de visible (`seen`, `centred`).
    // La porta intrahepática mira entre dos costillas (561): el paso de 4 mm de esta medida se saltaba una línea que ya cruzaba la
    // costilla (0,754) y ahora no se la salta (0,714). Con paso de 0,5 mm queda igual, de 0,710 a 0,709; la prueba siguiente cuenta esas líneas.
    const special: Record<string, number> = { splenorenal: 0.58, intercostal: 0.6, subcostal: 0.6, subxiphoid: 0.6, portal: 0.7 };
    expect(q.clear, tag).toBeGreaterThanOrEqual(special[id] ?? 0.75);
  }
});

it('portal subcostal: el frente vertebral devuelve un arco fino también al cruzar el disco', () => {
  const { anatomy, scene, sample } = person,
    tr = CONVEX_C35,
    contact = probeContact(poseOf('portalSubcostal'), tr, scene.torso),
    caliber = anatomy.caliberFor(sample),
    face = Interface.RibCortex,
    echo = (cos: number) => facetEchoField(face, cos, 1, IFACE_SHIFT_MM, K0, undefined, S0028_INTERFACE_LOOK);
  anatomy.setProbeCompression(contact);
  // [ESTIMADO] Pico especular antes de curvatura y propagación, ≥ 1/8 del frontal (−18 dB). Sector x≈383–445 a 700 px.
  // Paso axial de 0,1 mm. Con el platillo solo se iluminaban 10 de estas 24 líneas. Los flancos rasantes quedan fuera.
  const threshold = echo(1) / 8;
  for (let i = 61; i <= 84; i++) {
    const theta = thetaOf(i),
      dir = lineDirection(contact.frame, theta);
    let width = 0;
    for (let j = 1180; j <= 1300; j++) {
      const r = j / 10,
        c = anatomy.classifyWorld(pointOnLine(contact.frame, tr, theta, r), sample);
      if (c.tissue === Tissue.Cartilage || c.tissue === Tissue.Vertebra) break;
      if (c.interface !== face) continue;
      const g = scene.faceGradient(c.material, caliber)!,
        cos = -dot(g.normal, dir);
      if (cos < IFACE_MIN_COS) continue;
      const delta = faceDelta(c.interfaceDistance, g.norm, cos),
        gap = ((tr.curvatureRadius + r) * 2 * tr.halfSector) / tr.lines,
        peak = echo(facetCosine(g.normal, dir, facetTilt(c.material, face)));
      if (peak * corticalShape(delta, cos, gap, c.interfaceDistance) >= threshold) width++;
    }
    expect(width, `línea ${i}`).toBeGreaterThan(0);
    expect(width, `línea ${i}`).toBeLessThanOrEqual(11); // [ESTIMADO] ≤ 1,1 mm al umbral, incluido el reparto lateral de 572.
  }
  // Bajo la muesca derecha (x≈453, y≈370) sigue habiendo disco y ya no una segunda cortical dentro de él.
  const inner = scene.classify([24, -44.8, -83.2], caliber);
  expect(inner.tissue).toBe(Tissue.Cartilage);
  expect(inner.interface).not.toBe(face);
});

it('las costillas ideales no tapan más líneas que las del TAC (decisión 561)', () => {
  const { anatomy, scene, sample } = person,
    LINES = 193;
  // Líneas que cruzan hueso antes de 60 mm con las costillas y el contacto anteriores (c91694b3), con paso de 0,25 mm.
  const before = { intercostal: 57, portal: 51, flank: 63, portalTrunk: 52 };
  for (const [id, most] of Object.entries(before)) {
    const contact = probeContact(poseOf(id), CONVEX_C35, scene.torso);
    anatomy.setProbeCompression(contact);
    let covered = 0;
    for (let i = 0; i < LINES; i++) {
      const theta = ((2 * i + 1) / LINES - 1) * CONVEX_C35.halfSector;
      for (let r = 0; r < 60; r += 0.25) {
        if (anatomy.classifyWorld(pointOnLine(contact.frame, CONVEX_C35, theta, r), sample).tissue !== Tissue.Bone) continue;
        covered++;
        break;
      }
    }
    expect(covered, id).toBeLessThanOrEqual(most);
    // Con dientes: las cuatro ventanas miran entre costillas.
    expect(covered, id).toBeGreaterThan(30);
  }
});

it('la esplenorrenal deja libres el riñón izquierdo y el bazo en las dos apneas y al abanicar', () => {
  const { anatomy, scene, sample } = person;
  const pose = poseOf('splenorenal');
  const inspiration = new PhysiologyEngine({ ...NORMAL_ADULT, respiratoryPattern: 'apnea-inspiratory' }, scene.vesselAreas());
  while (inspiration.clock.step < 500) inspiration.step();
  for (const [phase, state] of [
    ['espiración', sample],
    ['inspiración', inspiration.sample],
  ] as const)
    for (const delta of [-0.035, 0, 0.035]) {
      const coverage = renalWindowCoverage(anatomy, state, { ...pose, tilt: pose.tilt + delta }, 140, 'left');
      const description = `${phase}, abanico ${delta}: ${JSON.stringify(coverage)}`;
      expect(coverage.renalVisibleFraction, description).toBeGreaterThan(0.85);
      expect(coverage.visibleRenalMm2, description).toBeGreaterThan(1800);
      expect(coverage.visibleSpleenMm2, description).toBeGreaterThan(900);
    }
});

it('la subcostal portal enseña la porta principal en eje largo sobre la cava (decisiones 381 y 386)', () => {
  // Valoración del responsable del 14-11-2026: la reconocía «con dudas» (3 de 5). La pose de la decisión 381 solo enseñaba el
  // codo de la bifurcación (32 mm de luz continua); la oblicua subcostal clásica pone la porta principal y su rama derecha en
  // eje largo. Misma medida de luz negra de la decisión 381, sobre todo el sector.
  const roi = { theta: [-0.5, 0.5] as [number, number], r: [40, 140] as [number, number] };
  const now = portalDarkLumen(person.anatomy, person.sample, poseOf('portalSubcostal'), roi, 2);
  // Medido el 14-11-2026: 79,2 mm.
  expect(now.lengthMm).toBeGreaterThan(70);
  // Control: la pose de la decisión 381 (32,3 mm) y la anterior a ella (19 mm).
  for (const before of [
    { phi: 1.6, z: -49.4, lift: 0, yaw: -1.627, rock: 0.295, tilt: 0.255 },
    { phi: 1.6, z: -50, lift: 0, yaw: -1.602, rock: 0.295, tilt: 0.255 },
  ])
    expect(portalDarkLumen(person.anatomy, person.sample, before, roi, 2).lengthMm).toBeLessThan(40);
});

/** Coordenadas cartesianas en mm desde el centro de la cara, x hacia la derecha de la imagen. */
function portalPlane(tiltDeg: number) {
  const pose = poseOf('portalSubcostal');
  const contact = probeContact({ ...pose, tilt: pose.tilt + (tiltDeg * Math.PI) / 180 }, CONVEX_C35, person.scene.torso);
  person.anatomy.setProbeCompression(contact);
  const { face, axial, lateral } = contact.frame;
  return (x: number, y: number) => add(add(face, scale(axial, y)), scale(lateral, -x));
}

it('la cápsula gira progresivamente frente al antro al abanicar la subcostal portal', () => {
  const { scene, anatomy, sample } = person;
  // [ESTIMADO] Seguir la unión en el plano inicial y 5° a cada lado. Pasa cerca del eje a 38 mm de la cara.
  // Medir en diagonal cada 4 mm permite seguir tanto el borde horizontal como el vertical.
  const step = 4;
  for (const tilt of [-5, 0, 5]) {
    const point = portalPlane(tilt);
    // La distancia del atlas evita cortar el contorno en los vasos. Para cada posición u, buscar el cruce en la perpendicular v.
    const edge: number[] = [];
    for (let u = -16; u <= 12; u += step) {
      const inside = (v: number) => {
        const p = point((u + v) * Math.SQRT1_2, 38 + (u - v) * Math.SQRT1_2);
        return scene.liverBaseSdf(anatomy.deformation.toMaterial(p, sample.resp)) < 0;
      };
      let lo = -20,
        hi = 24;
      expect(inside(lo)).toBe(true);
      expect(inside(hi)).toBe(false);
      while (hi - lo > 0.02) {
        const mid = (lo + hi) / 2;
        if (inside(mid)) lo = mid;
        else hi = mid;
      }
      edge.push((lo + hi) / 2);
    }
    const angles = edge.slice(1).map((v, i) => (Math.atan2(v - edge[i], step) * 180) / Math.PI);
    const turns = angles.slice(1).map((v, i) => angles[i] - v);
    // [ESTIMADO] La esquina concentraba 54° en un paso. Limitar el giro a 35° por paso y exigir más de 10° en tres
    // pasos para detectar un tramo plano. Un arco de 10 mm de radio gira unos 23° por cada 4 mm de longitud.
    const tag = `${tilt}°: ${turns.map(Math.round).join(', ')}`;
    expect(Math.max(...turns.map(Math.abs)), tag).toBeLessThan(35);
    for (let i = 0; i + 3 < angles.length; i++) expect(angles[i] - angles[i + 3], tag).toBeGreaterThan(10);
  }
});

it('la luz del antro se ensancha en el centro y se afina hacia ambos extremos en la subcostal portal', () => {
  const point = portalPlane(0);
  // [ESTIMADO] Tres cuerdas del tramo antral bajo la pared, desde el borde hepático hacia el cuerpo gástrico.
  const widths = [16, 32, 48].map((x) => {
    const lumen: number[] = [];
    for (let y = 24; y <= 59; y += 0.25) {
      const hit = person.anatomy.classifyWorld(point(x, y), person.sample);
      if (hit.tissue !== Tissue.GastricContents) continue;
      expect(person.scene.person.cpu.regional!.s0028SourceValue(hit.material, 'digestiveTract').label % 128).toBe(1);
      lumen.push(y);
    }
    expect(lumen.length).toBeGreaterThan(0);
    expect(lumen.at(-1)! - lumen[0] + 0.25).toBe(lumen.length * 0.25);
    return lumen.length * 0.25;
  });
  // [ESTIMADO] Dos mm de diferencia, más de un vóxel del atlas (1,5 mm) y de cuatro píxeles a 700 px de ancho.
  expect(widths[1] - Math.max(widths[0], widths[2])).toBeGreaterThan(2);
});

it('la unión de la porta con la rama derecha contiene el haz en la subcostal', () => {
  const { anatomy, scene, sample } = person;
  const contact = probeContact(poseOf('portalSubcostal'), CONVEX_C35, scene.torso);
  anatomy.setProbeCompression(contact);
  const { face, elevation } = contact.frame;
  const trunk = scene.vesselById.get('pvTrunk')!.tube.nodes;
  const right = scene.vesselById.get('pvRight')!.tube.nodes;
  // El TAC muestra luz a ambos lados del plano en el cuello. A 10 cm, un centro que solo contiene el rayo medio
  // se ve gris por los ecos fuera de plano. Debe haber sangre en el eje proyectado y a 2,5 mm a cada lado.
  const beginningOfRight = scale(add(right[0].p, right[1].p), 0.5);
  for (const [index, anchor] of [...trunk.slice(-2).map((node) => node.p), beginningOfRight].entries()) {
    const world = anatomy.deformation.toWorld(anchor, sample.resp);
    const offset = dot(sub(world, face), elevation);
    for (const side of [-2.5, 0, 2.5]) {
      const point = add(world, scale(elevation, side - offset));
      const { tissue, vessel } = anatomy.classifyWorld(point, sample);
      expect(tissue, `tramo ${index + 1}, elevación ${side} mm`).toBe(Tissue.Blood);
      expect(vessel).toMatch(/^pv(?:Trunk|Right|Left)$/);
    }
  }
});

it('la hepatorrenal muestra el riñón a lo largo, sin costillas cruzando el campo ni el duodeno al lado (decisión 383)', () => {
  // Valoración del responsable del 14-11-2026: «puntos hiperecogénicos con sombra» y «una estructura tubular al lado del riñón».
  // El riñón derecho de este TAC mide 91 mm; la medida lee la clasificación de la CPU, no el render.
  const now = renalSection(person.anatomy, person.sample, poseOf('hepatorenal'), 140);
  // Medido el 14-11-2026: 82,5 mm, una línea de 41 con hueso y 0,8 % del sector con luz de duodeno o vía biliar.
  expect(now.lengthMm).toBeGreaterThan(78);
  expect(now.boneNear).toBeLessThanOrEqual(0.05);
  expect(now.bowelLumen).toBeLessThan(0.012);
  // Control: el corte más anterior tras registrar el plano bajo la piel nueva y girar 3,4° hacia el duodeno.
  const anterior: ProbePose = { phi: 3.21261, z: -91.3496, lift: 0, yaw: -1.10646, rock: 0.07464, tilt: -0.31037 };
  const before = renalSection(person.anatomy, person.sample, anterior, 140);
  expect(before.lengthMm).toBeLessThan(70);
  expect(before.boneNear).toBeGreaterThan(0.05);
  expect(before.bowelLumen).toBeGreaterThan(0.015);
});

it('la hepatorrenal de s0028 conserva dos polos redondeados y deja el colon hacia el borde caudal en ambas apneas', () => {
  const engine = new PhysiologyEngine({ ...NORMAL_ADULT, respiratoryPattern: 'apnea-inspiratory' }, person.scene.vesselAreas());
  for (let step = 0; step < Math.round(2 / engine.clock.dt); step++) engine.step();
  const pose = poseOf('hepatorenal');
  const before: ProbePose = { phi: 3.2, z: -95, yaw: -0.8, rock: -0.188, tilt: -0.281, lift: 0 };
  const central = CONVEX_C35.halfSector / 2;
  // En el corte anterior, una columna de contenido atenúa el haz junto al riñón. El centro debe quedar libre en las dos apneas.
  for (const sample of [person.sample, engine.sample]) {
    const phase = `diafragma a ${sample.resp.diaphragmCaudalMm} mm`;
    expect(hepatorenalColonAngle(person.anatomy, sample, pose), phase).toBeGreaterThan(central);
    // Salir del riñón también despejaría el colon. Se exige el corte largo que se ve en la lámina de la decisión 466.
    expect(renalSection(person.anatomy, sample, pose, 140).lengthMm, phase).toBeGreaterThan(95);
    expect(hepatorenalPoleBalance(person.anatomy, sample, pose), phase).toBeGreaterThan(0.72);
  }
  expect(hepatorenalColonAngle(person.anatomy, person.sample, before)).toBeLessThan(central);
});

it('la intercostal muestra la suprahepática derecha entrando en la cava: una sola luz negra (decisión 383)', () => {
  // Valoración del responsable del 14-11-2026: «que quede más claro la unión de las venas hepáticas con la vena cava inferior».
  // La misma medida de luz negra de la decisión 381, sobre la vena, sobre la cava y sobre las dos juntas.
  const roi = { theta: [-0.5, 0.5] as [number, number], r: [40, 176] as [number, number] };
  const lumen = (pose: ProbePose, vessels: RegExp) => portalDarkLumen(person.anatomy, person.sample, pose, roi, 2, vessels);
  const pose = poseOf('intercostal');
  const vein = lumen(pose, /^hvRight/),
    cava = lumen(pose, /^ivc/),
    both = lumen(pose, /^(hvRight|ivc)/);
  // Medido el 14-11-2026: vena 51,6 mm y 288 mm², cava 139 mm y 2.440 mm², y las dos unidas en una sola pieza de 2.728 mm².
  expect(vein.lengthMm).toBeGreaterThan(45);
  expect(both.areaMm2).toBeGreaterThan(cava.areaMm2 + 0.8 * vein.areaMm2);
  // Control: en la pose anterior la vena (32,9 mm) y la cava no llegaban a unirse en el plano.
  const old: ProbePose = { phi: 3.55, z: -100, lift: 0, yaw: -0.838, rock: 0.488, tilt: 0.456 };
  expect(lumen(old, /^(hvRight|ivc)/).areaMm2).toBeLessThan(lumen(old, /^ivc/).areaMm2 + 0.5 * lumen(old, /^hvRight/).areaMm2);
});

it('la subcostal enseña la suprahepática izquierda hasta la cava en toda la respiración, no solo en espiración (decisión 547)', () => {
  const patient = { ...NORMAL_ADULT, respiratoryPattern: 'quiet' as const };
  const engine = new PhysiologyEngine(patient, person.scene.vesselAreas());
  const period = 60 / patient.respiratoryRateMin;
  const roi = { theta: [-0.5, 0.5] as [number, number], r: [30, 150] as [number, number] };
  const lumen = (pose: ProbePose, vessels: RegExp) => portalDarkLumen(person.anatomy, engine.sample, pose, roi, 2, vessels);
  const pose = poseOf('subcostal');
  const oblique: ProbePose = { phi: 2.18829, z: -80.6185, lift: 0, yaw: 1.28966, rock: 0.35968, tilt: -0.3463 };
  let lost = 0;
  // Cinco fases del segundo ciclo, con el diafragma entre 0 y 10 mm.
  for (const phase of [0, 0.2, 0.4, 0.6, 0.8]) {
    while (engine.clock.t < period * (1 + phase)) engine.step();
    const vein = lumen(pose, /^(hvLeft|hvCommonTrunk)$/),
      cava = lumen(pose, /^ivc/),
      // En la confluencia el dueño de la sangre puede ser la media, que llega al mismo tronco.
      joined = lumen(pose, /^(hv|ivc)/),
      tag = `fase ${phase}, diafragma a ${engine.sample.resp.diaphragmCaudalMm.toFixed(1)} mm`;
    // Medido el 24-12-2026: de 38 a 43 mm.
    expect(vein.lengthMm, tag).toBeGreaterThan(35);
    expect(joined.areaMm2, tag).toBeGreaterThan(cava.areaMm2 + 0.75 * vein.areaMm2);
    // Control: la oblicua de la decisión 469 no enseña ninguna suprahepática fuera de la espiración.
    if (lumen(oblique, /^hv/).lengthMm < 10) lost++;
  }
  expect(lost).toBeGreaterThanOrEqual(3);
});

it('la intercostal conserva la unión de la suprahepática derecha con la cava en inspiración tranquila', () => {
  const patient = { ...NORMAL_ADULT, respiratoryPattern: 'quiet' as const };
  const engine = new PhysiologyEngine(patient, person.scene.vesselAreas());
  // Pico de la segunda inspiración. El ascenso ocupa el 40 % de cada ciclo.
  const peak = Math.round((1.4 * 60) / (patient.respiratoryRateMin * engine.clock.dt));
  while (engine.clock.step < peak) engine.step();

  const pose = poseOf('intercostal');
  const roi = { theta: [-0.45, 0.39] as [number, number], r: [70, 169] as [number, number] };
  const lumen = (vessels: RegExp) => portalDarkLumen(person.anatomy, engine.sample, pose, roi, 1.5, vessels);
  const right = lumen(/^hvRight$/);
  const cava = lumen(/^ivc/);
  const joined = lumen(/^(hvRight$|ivc)/);

  expect(right.lengthMm).toBeGreaterThan(40);
  expect(joined.areaMm2).toBeGreaterThan(cava.areaMm2 + 0.75 * right.areaMm2);
  expect(shadowedLumen(person.anatomy, engine.sample, pose, roi, /^hvRight$/).shadowed).toBeLessThan(0.1);
});

it('en la intercostal la costilla no tapa la suprahepática derecha: solo alcanza su punta (decisiones 388 y 530)', () => {
  // Revisión del 14-11-2026: con la pose de la decisión 383 la costilla central tapaba el tramo alto de la vena y esta parecía
  // prolongar su sombra hasta la cava. Es donde se coloca el Doppler de la vena hepática.
  const roi = { theta: [-0.5, 0.5] as [number, number], r: [40, 176] as [number, number] };
  // Con la vena tendida en su ventana (decisión 530) el plano la corta entera, hasta su división. La costilla alcanza la punta y el
  // arranque de sus ramas (18 %) y quedan a la vista 549 mm²; con el corte que la dejaba a medias eran 383.
  const now = shadowedLumen(person.anatomy, person.sample, poseOf('intercostal'), roi, /^hvRight/);
  expect(now.lumenMm2 * (1 - now.shadowed)).toBeGreaterThan(530);
  expect(now.shadowed).toBeLessThan(0.2);
  // Control: la pose de la decisión 383 deja en sombra el 46 %.
  const before: ProbePose = { phi: 3.475, z: -70, lift: 0, yaw: -0.05, rock: 0.075, tilt: 0.112 };
  expect(shadowedLumen(person.anatomy, person.sample, before, roi, /^hvRight/).shadowed).toBeGreaterThan(0.4);
});

it('la intrahepática sigue la porta derecha y no corta la grasa junto a la vesícula (decisión 385)', () => {
  // Valoración del responsable del 14-11-2026: «demasiado brusco cómo se separa la porta en su rama» y «raro el borde del
  // hígado, como si tuviera concavidad». La concavidad era grasa junto a la vesícula entrando por el borde del sector.
  const roi = { theta: [-0.5, 0.5] as [number, number], r: [30, 126] as [number, number] };
  const fat = new Set([Tissue.Fat, Tissue.MesentericFat, Tissue.PerirenalFat, Tissue.UnsegmentedSoftTissue]);
  const measure = (pose: ProbePose) => ({
    lumen: portalDarkLumen(person.anatomy, person.sample, pose, roi, 2).lengthMm,
    fat: sectorFraction(person.anatomy, person.sample, pose, fat, [30, 110]),
  });
  const now = measure(poseOf('portal')),
    before = measure({ phi: 2.8, z: -65, lift: 0, yaw: -0.996, rock: 0.097, tilt: 0.067 }),
    lower = measure({ ...poseOf('portal'), z: poseOf('portal').z - 10 });
  // Medido el 25-12-2026: luz portal continua de 83 mm y 8,9 % de grasa; la pose anterior, 34 mm. Su grasa (12 %) la llena ya el
  // contorno ideal del hígado (560) y el control pasa a la propia pose 1 cm más abajo, que vuelve a cortarla: 11,3 %.
  expect(now.lumen).toBeGreaterThan(72);
  expect(now.fat).toBeLessThan(0.095);
  expect(before.lumen).toBeLessThan(60);
  expect(lower.fat).toBeGreaterThan(0.105);
});

it('en la portal, el borde del espejo no dibuja un lado recto y nítido sobre la cava', () => {
  const { anatomy, scene, sample } = person;
  const contact = probeContact(poseOf('portal'), CONVEX_C35, scene.torso);
  anatomy.setProbeCompression(contact);
  const severe = new PhysiologyEngine({ ...SEVERE_CONGESTION, respiratoryPattern: 'apnea-expiratory' }, scene.vesselAreas());
  while (severe.clock.step < Math.round(2 / severe.clock.dt)) severe.step();
  const beam = bmodeBeam(CONVEX_C35_PROFILE, { harmonic: true });
  const cp = clutterParams(0, CLUTTER.fatRefMm, true);
  for (const state of [sample, severe.sample]) {
    const at = (l: number, r: number) => anatomy.classifyWorld(pointOnLine(contact.frame, CONVEX_C35, thetaOf(l), r), state);
    // Base del pulmón en el flanco de la cava. Misma marcha que A0 con 160 filas en 160 mm.
    const hit = new Float64Array(LINES).fill(-1);
    for (let l = 115; l < LINES; l++) {
      const lung = (r: number) => at(l, r).tissue === Tissue.Lung;
      for (let r = 0.5; r < 160; r++) {
        if (!lung(r)) continue;
        hit[l] = mirrorCrossing(lung, r, 1);
        break;
      }
    }
    const edge = hit.findIndex((r) => r >= 0);
    expect(hit[edge]).toBeCloseTo(114.5, 0);
    expect(at(edge - 16, 129.5).vessel).toBe('ivcInfra');
    // Escalón de contraste aislado: sangre directa y parénquima reflejado de fases independientes, potencia tras D.
    // [ESTIMADO] 0,15 de haz útil (0,14–0,16 en las líneas directas junto al corte). Más de 6 dB entre líneas
    // duplica el eco en ~1,2 mm. El control sin dispersión lo hacía durante los 20 mm de este lado de la luz.
    for (const scatter of [false, true]) {
      let run = 0;
      let longest = 0;
      for (let r = 125.5; r < 145; r++) {
        expect(at(edge - 1, r).tissue).toBe(Tissue.Blood);
        expect(at(edge, r).tissue).toBe(Tissue.Blood);
        const pitch = linePitch(r);
        const level = (l: number) => {
          const mirror = { rMm: r, lineSpacingMm: pitch, hitMm: (k: number) => hit[l + k] };
          const w = lateralKernel(lateralSigmaMm(r, 100, beam) / pitch, cp, 0.15, scatter ? mirror : undefined);
          const power = w.reduce((sum, [re, im], i) => {
            const source = l + i - (w.length - 1) / 2;
            const tissue = source >= edge ? Tissue.Liver : Tissue.Blood;
            return sum + (re * re + im * im) * TISSUES[tissue].backscatter ** 2;
          }, 0);
          return 10 * Math.log10(power);
        };
        const profile = Array.from({ length: 20 }, (_, i) => level(edge - 16 + i));
        expect(profile[0]).toBeLessThan(-40);
        expect(profile.at(-1)).toBeGreaterThan(-1);
        // [ESTIMADO] A media luz, transición del 10 al 90 % entre 6 y 12 mm. Una franja más ancha invadiría el centro.
        if (r === 133.5) {
          const width = pitch * profile.filter((v) => v >= -20 && v <= 20 * Math.log10(0.9)).length;
          if (scatter) {
            expect(width).toBeGreaterThan(6);
            expect(width).toBeLessThan(12);
          } else expect(width).toBeLessThan(4);
        }
        run = profile.some((v, i) => i > 0 && Math.abs(v - profile[i - 1]) > 6) ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      if (scatter) expect(longest).toBeLessThanOrEqual(2);
      else expect(longest).toBe(20);
    }
  }
});

it('la subxifoidea enseña la cava entrando en la aurícula derecha, en el centro y en sus vecinas (decisión 391)', () => {
  // Cinco rayos claros vecinos y 20 mm de aurícula, a más de 5° del borde.
  const sp = poseOf('subxiphoid');
  for (const [rock, tilt] of [
    [0, 0],
    [0.035, 0],
    [-0.035, 0],
    [0, 0.035],
    [0, -0.035],
  ]) {
    const now = s0028AtriumWindow(person.anatomy, person.sample, { ...sp, rock: sp.rock + rock, tilt: sp.tilt + tilt });
    // Medido el 15-11-2026 en el centro: 13 rayos y 31 mm; en las vecinas, de 10 rayos y 21 mm a 15 y 36.
    expect(now.accepted, JSON.stringify({ rock, tilt, ...now })).toBe(true);
  }
  // Control: la pose anterior (decisión 351) dejaba la entrada a 30° de un sector de ±34° y la aurícula fuera.
  const before = { phi: 1.65, z: -65, lift: 0, yaw: -0.037, rock: 0.063, tilt: -0.115 };
  expect(s0028AtriumWindow(person.anatomy, person.sample, before).longestRun).toBe(0);
});

it('el eje largo de la cava la corta por su centro y enseña la suprahepática que marca dónde medirla (decisión 548)', () => {
  const patient = { ...NORMAL_ADULT, respiratoryPattern: 'quiet' as const };
  const engine = new PhysiologyEngine(patient, person.scene.vesselAreas());
  const period = 60 / patient.respiratoryRateMin;
  const roi = { theta: [-0.5, 0.5] as [number, number], r: [30, 150] as [number, number] };
  /** Distancia media (mm) del plano al centro de la cava, entre la unión con las suprahepáticas y el borde caudal del hígado. */
  const offCentre = (pose: ProbePose) => {
    const contact = probeContact(pose, CONVEX_C35, person.scene.torso);
    person.anatomy.setProbeCompression(contact);
    const isCava = (p: Vec3) => {
      const c = person.anatomy.classifyWorld(p, engine.sample);
      return c.tissue === Tissue.Blood && !!c.vessel?.startsWith('ivc');
    };
    const means = [0, -0.1, -0.2].map((theta) => {
      let sum = 0,
        n = 0;
      for (let r = 70; r < 135; r += 2)
        for (let e = -16; e <= 16; e++)
          if (isCava(pointOnLine(contact.frame, CONVEX_C35, theta, r).map((x, i) => x + e * contact.frame.elevation[i]) as Vec3)) {
            sum += e;
            n++;
          }
      return Math.abs(sum / n);
    });
    return Math.max(...means);
  };
  const lumen = (pose: ProbePose, vessels: RegExp) => portalDarkLumen(person.anatomy, engine.sample, pose, roi, 2, vessels);
  const pose = poseOf('subxiphoid');
  for (const phase of [0, 0.5]) {
    while (engine.clock.t < period * (1 + phase)) engine.step();
    const vein = lumen(pose, /^hv(Left|Middle|CommonTrunk)$/),
      cava = lumen(pose, /^ivc/),
      joined = lumen(pose, /^(hv|ivc)/),
      tag = `fase ${phase}, diafragma a ${engine.sample.resp.diaphragmCaudalMm.toFixed(1)} mm`;
    expect(offCentre(pose), tag).toBeLessThan(2.5);
    expect(vein.lengthMm, tag).toBeGreaterThan(26);
    expect(joined.areaMm2, tag).toBeGreaterThan(cava.areaMm2 + 0.75 * vein.areaMm2);
  }
  // Controles: la pose anterior no enseñaba la vena, y la primera de la suprahepática (547) cortaba la cava a 6 mm de su centro.
  expect(lumen({ phi: 1.48239, z: -53.3991, lift: 0, yaw: -0.05599, rock: 0.45221, tilt: -0.16346 }, /^hvLeft$/).lengthMm).toBeLessThan(12);
  expect(offCentre({ phi: 1.6477, z: -69.4756, lift: 0, yaw: 0.0048, rock: 0.3078, tilt: -0.0391 })).toBeGreaterThan(4);
  expect(offCentre(poseOf('subcostal'))).toBeLessThan(3.5);
});

it('la subxifoidea conserva la entrada en la aurícula al abanicar en inspiración tranquila', () => {
  const patient = { ...NORMAL_ADULT, respiratoryPattern: 'quiet' as const };
  const engine = new PhysiologyEngine(patient, person.scene.vesselAreas());
  // Pico de la segunda inspiración. El ascenso ocupa el 40 % de cada ciclo.
  const peak = Math.round((1.4 * 60) / (patient.respiratoryRateMin * engine.clock.dt));
  while (engine.clock.step < peak) engine.step();

  const pose = poseOf('subxiphoid');
  for (const degrees of [-5, 5]) {
    const view = s0028AtriumWindow(person.anatomy, engine.sample, { ...pose, rock: pose.rock + (degrees * Math.PI) / 180 });
    expect(view.accepted, JSON.stringify({ degrees, ...view })).toBe(true);
  }
});

it('la ventana renal conserva el parénquima visible en ambas apneas y con un abanico corto', () => {
  const { anatomy, scene, sample } = person;
  const pose = poseOf('renal');
  const inspiration = new PhysiologyEngine({ ...NORMAL_ADULT, respiratoryPattern: 'apnea-inspiratory' }, scene.vesselAreas());
  while (inspiration.clock.step < 500) inspiration.step();
  for (const [phase, state] of [
    ['espiración', sample],
    ['inspiración', inspiration.sample],
  ] as const)
    for (const degrees of [-3, 0, 3]) {
      const tilt = pose.tilt + (degrees * Math.PI) / 180;
      const coverage = renalWindowCoverage(anatomy, state, { ...pose, tilt }, 150, 'right');
      const tag = `${phase}, abanico ${degrees}°: ${JSON.stringify(coverage)}`;
      expect(coverage.renalVisibleFraction, tag).toBeGreaterThan(degrees === 0 ? 0.99 : 0.93);
      expect(coverage.visibleRenalMm2, tag).toBeGreaterThan(2900);
    }
});

it('la ventana renal ofrece una vena interlobar a lo largo del haz, y sus interlobares van hacia el borde convexo (decisión 395)', () => {
  // Con un giro de la fila de −0,4π iban de delante atrás y la mejor puerta quedaba a 57° del vaso (cos 0,54):
  // la S pequeña de la renal monofásica, cerca del suelo, salía bifásica. Medido el 15-11-2026: cos 0,93 con 1,3 mm a la pared.
  const frame = S0028_KIDNEY_FRAMES[0];
  for (const id of ['interlobarVein1', 'interlobarVein2', 'interlobarVein3', 'interlobarArtery2'] as const) {
    // el tramo interlobar: desde la decisión 402 la vena empieza en su arcuata y la arteria acaba en ella (dos nodos cada una)
    const all = person.scene.vessels.find((v) => v.id === id && v.flowFactor === undefined)!.tube.nodes;
    const nodes = id.includes('Vein') ? all.slice(-3) : all.slice(0, 3);
    const d = nodes[0].p.map((x, i) => x - nodes.at(-1)!.p[i]);
    const toBorder = -(d[0] * frame.hilum[0] + d[1] * frame.hilum[1] + d[2] * frame.hilum[2]) / Math.hypot(...d);
    // la vena va del borde al seno (sentido del flujo); la arteria al revés: lo que cuenta es la dirección
    expect(Math.abs(toBorder), id).toBeGreaterThan(0.85);
  }
  const pose = poseOf('renal');
  const contact = probeContact(pose, CONVEX_C35, person.scene.torso);
  person.anatomy.setProbeCompression(contact);
  const best = bestGateOnVessel(
    person.anatomy,
    contact.frame,
    CONVEX_C35,
    person.sample,
    ['interlobarVein1', 'interlobarVein2', 'interlobarVein3'],
    135,
  );
  expect(best, 'sin puerta en una interlobar').not.toBeNull();
  expect(best!.cosAngle).toBeGreaterThan(0.85);
});

it('las indicaciones de las tarjetas de s0028 describen sus propias poses', () => {
  const torso = person.scene.torso;
  const sp = (id: StartPoint['id']) => S0028_POINTS.find((p) => p.id === id)!;
  // Coronal: la normal del plano (elevación) apunta de delante atrás; el marcador (lateral), a la cabeza.
  const frame = (id: StartPoint['id']) => probeFrame(poseOf(id), torso, CONVEX_C35);
  // Subcostal portal (decisión 386): la ventana del tronco en la cadena del alumno; la intrahepática remite a él para VExUS.
  expect(sp('portalSubcostal').hint).toMatch(/PW en el tronco/);
  expect(sp('portal').hint).toMatch(/tronco principal/);
  // Renal (decisión 395): coronal con la piel en la axilar media, a < 5 mm en x del punto más lateral del contorno a esa altura.
  const { phi, z } = sp('renal');
  let lateralMost = Infinity;
  for (let a = 0; a < 2 * Math.PI; a += 0.01) lateralMost = Math.min(lateralMost, torsoSkinPoint(a, z, torso)[0]);
  expect(torsoSkinPoint(phi, z, torso)[0] - lateralMost).toBeLessThan(5);
  expect(Math.abs(frame('renal').elevation[1])).toBeGreaterThan(0.9);
  expect(frame('renal').lateral[2]).toBeGreaterThan(0.9);
  expect(sp('renal').hint).toMatch(/coronal desde la línea axilar media/);
  // Intercostal (decisiones 383 y 388): la coronal clásica, con el marcador craneal y no hacia la axila posterior.
  expect(Math.abs(frame('intercostal').elevation[1])).toBeGreaterThan(0.9);
  expect(frame('intercostal').lateral[2]).toBeGreaterThan(0.9);
  expect(sp('intercostal').hint).toMatch(/marcador craneal/);
  // Subcostal (decisión 547): sagital, con la normal del plano de lado a lado y el marcador craneal.
  expect(Math.abs(frame('subcostal').elevation[0])).toBeGreaterThan(0.95);
  expect(frame('subcostal').lateral[2]).toBeGreaterThan(0.9);
  expect(sp('subcostal').hint).toMatch(/marcador craneal/);
});

it('cada tarjeta con Doppler enmarca en su caja de color el sitio de la puerta sobre su vaso', () => {
  // Lo que importa al alumno es que el sitio de la puerta (la técnica del operador) quede dentro de la caja de partida
  // (`windowPreset`). Medido el 15-11-2026: intercostal (84 mm),
  // subcostal (69), intrahepática en la rama derecha (77, a 42°), subcostal portal (96) y renal (86), todas dentro.
  for (const [id, vessels] of [
    ['intercostal', ['hvRight']],
    ['subcostal', ['hvLeft']],
    ['portal', ['pvRight']],
    ['portalSubcostal', ['pvTrunk']],
    ['renal', ['interlobarVein1', 'interlobarVein2', 'interlobarVein3']],
  ] as const) {
    const color: { theta0?: number; theta1?: number; r0?: number; r1?: number } = {};
    let depthMm = 180;
    for (const c of windowPreset(id, CONVEX_C35.f0Doppler)) {
      if (c.type === 'color') Object.assign(color, c.patch);
      if (c.type === 'bmode' && c.patch.depthMm !== undefined) depthMm = c.patch.depthMm;
    }
    const contact = probeContact(poseOf(id), CONVEX_C35, person.scene.torso);
    person.anatomy.setProbeCompression(contact);
    const gate = bestGateOnVessel(person.anatomy, contact.frame, CONVEX_C35, person.sample, [...vessels], depthMm - 5);
    expect(gate, `${id}: sin puerta`).not.toBeNull();
    const tag = `${id}: puerta θ ${gate!.theta.toFixed(2)} r ${gate!.r.toFixed(0)}, caja ${JSON.stringify(color)}`;
    expect(gate!.theta >= color.theta0! && gate!.theta <= color.theta1!, tag).toBe(true);
    expect(gate!.r >= color.r0! && gate!.r <= color.r1!, tag).toBe(true);
  }
});

it('la puerta de partida no toca ningún vaso en las siete ventanas Doppler: el alumno elige la vena (decisión 555)', () => {
  // A 90 mm caía en el borde de la rama portal derecha y dentro del tronco: la app aceptaba una toma que nadie había puesto.
  for (const id of ['portal', 'portalSubcostal', 'subcostal', 'intercostal', 'renal', 'hepatorenal', 'splenorenal'] as const) {
    const pw = { theta: NaN, depthMm: NaN };
    for (const c of windowPreset(id, CONVEX_C35.f0Doppler)) if (c.type === 'pw') Object.assign(pw, c.patch);
    const contact = probeContact(poseOf(id), CONVEX_C35, person.scene.torso);
    person.anatomy.setProbeCompression(contact);
    const { frame } = contact;
    for (let dr = -8; dr <= 8; dr++)
      for (let lat = -5; lat <= 5; lat++) {
        const p = add(pointOnLine(frame, CONVEX_C35, pw.theta, pw.depthMm + dr), scale(frame.lateral, lat));
        expect(person.anatomy.classifyWorld(p, person.sample).vessel, `${id} ${dr} ${lat}`).toBeNull();
      }
  }
});

it('el riñón derecho de s0028 mide 110 mm, sin pisar a sus vecinos, y la ventana renal lo enseña casi entero (decisión 387)', () => {
  // Valoración del responsable del 14-11-2026: «el riñón parece corto». El de su TAC medía 91 mm y 108 ml; se alarga a lo
  // largo de su eje, con el centro y el ancho fijos. Oráculo: el campo del riñón y el interior renal, leídos aquí punto a punto.
  const regional = person.scene.person.cpu.regional!,
    field = S0028_BUNDLE.fields.find((f) => f.name === 'kidneyRight')!;
  const frame = S0028_KIDNEY_FRAMES[0],
    long = frame.long,
    hilum = frame.hilum;
  let voxels = 0,
    labelled = 0,
    conflicts = 0,
    [lo, hi, wlo, whi] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let k = 0; k < field.dimensions[2]; k++)
    for (let j = 0; j < field.dimensions[1]; j++)
      for (let i = 0; i < field.dimensions[0]; i++) {
        const p: Vec3 = [field.originMm[0] + 1.5 * i, field.originMm[1] + 1.5 * j, field.originMm[2] + 1.5 * k];
        if (!(regional.s0028SourceValue(p, 'kidneyRight').d < 0)) continue;
        voxels++;
        const d = p.map((v, a) => v - frame.center[a]);
        const t = d[0] * long[0] + d[1] * long[1] + d[2] * long[2],
          w = d[0] * hilum[0] + d[1] * hilum[1] + d[2] * hilum[2];
        [lo, hi, wlo, whi] = [Math.min(lo, t), Math.max(hi, t), Math.min(wlo, w), Math.max(whi, w)];
        // Corteza (1, y 5 junto al seno) o médula (2, y 4 junto al seno).
        if ([1, 2, 4, 5].includes(regional.s0028RenalInterior(p))) labelled++;
        if ((i + j + k) % 3 === 0 && person.scene.classify(p, BASELINE_CALIBER).solids?.state === 'conflict') conflicts++;
      }
  // Medido el 14-11-2026: 109,6 mm de polo a polo, 59,0 de ancho, 128,2 ml, 98,4 % con corteza o médula, ningún conflicto.
  expect(hi - lo).toBeGreaterThan(105);
  expect(hi - lo).toBeLessThan(113);
  expect(whi - wlo).toBeLessThan(62);
  expect((voxels * 3.375) / 1000).toBeLessThan(135);
  expect(labelled / voxels).toBeGreaterThan(0.95);
  expect(conflicts).toBe(0);
  // La ventana renal enseña 106,9 mm de riñón (decisión 395; antes, 99,1); con el de 91 mm, 80,6.
  expect(renalSection(person.anatomy, person.sample, poseOf('renal'), 140).lengthMm).toBeGreaterThan(95);
});

it('en color, la tríada de la subcostal portal enseña arteria y porta con flujo en el mismo sentido y el colédoco sin flujo (decisión 479)', () => {
  // Se recorre el eje de cada tubo dentro del plano de la ventana y se mira su tejido y su velocidad a lo largo del haz.
  const contact = probeContact(poseOf('portalSubcostal'), CONVEX_C35, person.scene.torso);
  person.anatomy.setProbeCompression(contact);
  const f = contact.frame;
  const axisOf = (id: string) =>
    (person.scene.vessels.find((v) => v.id === id && v.flowFactor === undefined) ?? person.scene.ducts.find((d) => d.id === id))!.tube
      .nodes;
  /**
   * Muestras cada milímetro del eje de un tubo cuya luz corta el plano de imagen (el eje a menos de su radio menos 2 mm del
   * plano, o a ≤ 1 mm en los finos): el punto del plano bajo el eje, con su tejido y su velocidad hacia la sonda.
   */
  const along = (id: string) => {
    const out: { tissue: Tissue; towards: number | null }[] = [];
    const nodes = axisOf(id);
    for (let i = 0; i + 1 < nodes.length; i++) {
      const [a, b] = [nodes[i], nodes[i + 1]],
        n = Math.max(1, Math.round(Math.hypot(...a.p.map((v, k) => v - b.p[k]))));
      for (let s = 0; s < n; s++) {
        const onAxis = a.p.map((v, k) => v + ((b.p[k] - v) * s) / n),
          radius = a.r + ((b.r - a.r) * s) / n,
          elevation = onAxis.reduce((sum, v, k) => sum + (v - f.face[k]) * f.elevation[k], 0);
        if (Math.abs(elevation) > Math.max(1, radius - 2)) continue;
        const p = onAxis.map((v, k) => v - elevation * f.elevation[k]) as Vec3;
        // El eje es anatomía (coordenadas materiales): la sonda apoyada la desplaza a lo largo del haz, dentro del mismo plano.
        const c = person.anatomy.classifyMaterial(p, person.sample),
          beam = p.map((v, k) => v - f.curvatureCenter[k]),
          norm = Math.hypot(...beam);
        out.push({
          tissue: c.tissue,
          towards: c.bloodVelocity ? -c.bloodVelocity.reduce((sum, v, k) => sum + (v * beam[k]) / norm, 0) : null,
        });
      }
    }
    return out;
  };
  const [artery, portal, duct] = [along('hepaticArtery'), along('pvTrunk'), along('cbd')];
  const share = (samples: typeof artery, ok: (s: (typeof artery)[number]) => boolean) => samples.filter(ok).length / samples.length;
  const mean = (samples: typeof artery) => samples.reduce((sum, s) => sum + (s.towards ?? 0), 0) / samples.length;
  // El eje arterial aparece en un tramo de 2–3 cm. La porta y el colédoco siguen visibles en un recorrido más largo.
  expect(artery.length).toBeGreaterThanOrEqual(20);
  expect(artery.length).toBeLessThanOrEqual(30);
  for (const samples of [portal, duct]) expect(samples.length).toBeGreaterThan(30);
  for (const samples of [artery, portal]) expect(share(samples, (s) => s.tissue === Tissue.Blood && s.towards !== null)).toBe(1);
  // Las dos se alejan de la sonda (hacia el hígado, azul en el mapa habitual), y la arteria va más deprisa.
  expect(share(artery, (s) => s.towards! < 0)).toBeGreaterThan(0.9);
  expect(share(portal, (s) => s.towards! < 0)).toBe(1);
  expect(mean(artery)).toBeLessThan(2 * mean(portal));
  // El colédoco es líquido quieto: sin velocidad en ningún punto.
  expect(share(duct, (s) => s.tissue === Tissue.Fluid && s.towards === null)).toBe(1);
});

it('los biotipos desplazan la piel en cada ventana y conservan la fascia profunda y el peritoneo', () => {
  const { torso } = person.scene;
  const wall = person.scene.person.cpu.regional!;
  for (const { phi, z, id } of S0028_POINTS) {
    const p = torsoSkinPoint(phi, z, torso);
    const base = wall.s0028WallAt(p);
    for (const wallOffsetMm of [-4, 4]) {
      const variant = { ...torso, wallOffsetMm };
      const skin = torsoSkinPoint(phi, z, variant);
      expect(torsoDepth(skin, variant), id).toBeCloseTo(0, 3);
      expect(torsoDepth(skin, torso), id).toBeCloseTo(wallOffsetMm, 3);
      if (base?.kind !== 'known') continue;
      const q = wall.s0028WallAt(p, wallOffsetMm);
      if (q?.kind !== 'known') throw new Error(id);
      expect(q.outerMm, id).toBeGreaterThan(q.superficialFasciaMm);
      for (const key of ['outerMm', 'innerMm', 'interfaceMm'] as const)
        expect(q[key] - q.depthMm, id).toBeCloseTo(base[key] - base.depthMm, 6);
    }
  }
});
