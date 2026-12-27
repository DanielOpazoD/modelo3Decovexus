import { describe, expect, it } from 'vitest';
import { Tissue, attenuationDbPerCm } from '../anatomy/tissues';
import { NORMAL_ADULT } from '../cases';
import { CONVEX_C35, pointOnLine, pointOnSteeredLine, probeFrame } from '../probe/probe';
import { COMPOUND, lookTheta } from '../ultrasound/compound';
import { IFACE_REACH_MM } from '../ultrasound/interfaceEcho';
import { glslFloat } from '../ultrasound/receiver';
import { COARSE_DEPTH } from '../ultrasound/renderer';
import {
  FRAG_LATERAL,
  FRAG_RAWFIELD,
  FRAG_RAWFIELD_STEERED,
  FRAG_TRANSMISSION,
  FRAG_TRANSMISSION_STEERED,
  FRAG_TRANS_HITS,
  FRAG_TRANS_PREFIX,
  FRAG_TRANS_PREFIX_STEERED,
} from '../ultrasound/shaders/passes.glsl';
import { alongLineMm, lookCoverage, steerBeta } from '../ultrasound/steering';
import { CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import {
  BONE_ENTRY_DB,
  BONE_STEP_RATIO,
  GAS_DB_PER_CM,
  MIRROR_BISECTION_STEPS,
  MIRROR_DB,
  STEERED_PREFIX_GLSL,
  TRANSMISSION_LERP_GLSL,
  mirrorCrossing,
  rayAttenuationDb,
  rayTransmission,
  transmissionLerp,
} from '../ultrasound/transmission';
import { lineHits, mirrorLookaheadRows, pathGasKind, prefixDb, steeredPrefixDb } from '../ultrasound/transmissionTwin';
import { AnatomyScene } from './support/legacyPerson/scene';
import { GRID_GEOMETRY, emptyGrid, gridLineAngle, segmentGridFromScene, setMirror } from './support/segmentGrid';
import { START_POINTS } from './support/legacyPerson/startPoints';

/** Regla de atenuación compartida por la puerta PW y la pasada A (GLSL). */
describe('Atenuación a lo largo del rayo', () => {
  const f = 2.5;
  it('el gel previo a la piel no atenúa; el tejido blando atenúa 2·α·paso', () => {
    const db = rayAttenuationDb([Tissue.Air, Tissue.Air, Tissue.Liver, Tissue.Liver], 2.5, f);
    expect(db).toBeCloseTo(2 * 2 * attenuationDbPerCm(Tissue.Liver, f) * 0.25, 9);
  });

  it('el hueso cobra la reflexión de entrada UNA sola vez, no en cada paso (antes 6 dB por paso en CPU)', () => {
    const one = rayAttenuationDb([Tissue.Bone], 2.5, f);
    const four = rayAttenuationDb([Tissue.Bone, Tissue.Bone, Tissue.Bone, Tissue.Bone], 2.5, f);
    const alphaStep = 2 * attenuationDbPerCm(Tissue.Bone, f) * 0.25;
    expect(one).toBeCloseTo(BONE_ENTRY_DB + alphaStep, 9);
    expect(four).toBeCloseTo(BONE_ENTRY_DB + 4 * alphaStep, 9);
    // una segunda costilla tras tejido blando no vuelve a cobrar la entrada (igual que la GPU)
    const two = rayAttenuationDb([Tissue.Bone, Tissue.Muscle, Tissue.Bone], 2.5, f);
    expect(two).toBeCloseTo(BONE_ENTRY_DB + 2 * alphaStep + 2 * attenuationDbPerCm(Tissue.Muscle, f) * 0.25, 9);
  });

  it('decisión 88: el hueso es opaco para la imagen: la cuerda más fina deja detrás lo más brillante (la pleura, +50 dB) bajo el ruido', () => {
    // la pleura parietal queda ~50 dB sobre el hígado y el negro de la imagen, ~30 dB bajo él: detrás de un hueso la
    // transmisión de ida y vuelta tiene que bajar de −80 dB con cualquier cuerda; antes, una cuerda de 1 mm dejaba −16 dB
    const pleuraOverLiverDb = 50;
    const blackUnderLiverDb = 30;
    for (const chordMm of [0.2, 1, 6.4]) {
      const steps = Math.max(1, Math.round(chordMm / 0.1));
      const db = rayAttenuationDb([Tissue.Muscle, ...Array<Tissue>(steps).fill(Tissue.Bone), Tissue.Fat], 0.1, f);
      expect(db, `${chordMm} mm`).toBeGreaterThan(pleuraOverLiverDb + blackUnderLiverDb);
    }
    // la vértebra es el mismo hueso
    expect(rayAttenuationDb([Tissue.Vertebra], 0.1, f)).toBeGreaterThan(pleuraOverLiverDb + blackUnderLiverDb);
    // la A2 de la GPU cobra la misma constante (antes un 6.0 escrito a mano) en la mirada 0 y en la dirigida
    for (const src of [FRAG_TRANS_PREFIX, FRAG_TRANS_PREFIX_STEERED])
      expect(src).toContain(
        `if (g.z > 0.5 && !boneEntered) { attenDb += ${BONE_ENTRY_DB.toFixed(1)}; boneDb += ${BONE_ENTRY_DB.toFixed(1)}; dopplerDb += ${BONE_ENTRY_DB.toFixed(1)}; boneEntered = true; }`,
      );
  });

  it('decisión 88: la pasada B interpola entre filas salvo a través de la entrada en un hueso', () => {
    const n = 160;
    const depth = 180;
    const step = depth / n;
    // tejido blando: la interpolación lineal de la textura, igual que antes
    const soft = (k: number) => Math.pow(10, -(0.3 * k) / 20);
    for (const r of [10.3, 50.7, 120.01])
      expect(transmissionLerp(soft, n, depth, r)).toBeCloseTo(
        soft(Math.floor(r / step - 0.5)) +
          (soft(Math.floor(r / step - 0.5) + 1) - soft(Math.floor(r / step - 0.5))) * (r / step - 0.5 - Math.floor(r / step - 0.5)),
        12,
      );
    // primera fila de hueso en k = 20: por encima de su centro (el tejido blando con la cara de la cortical, y el hueso
    // hasta ahí) conserva la transmisión de la fila 19; desde su centro, la del hueso
    const bone = (k: number) => (k < 20 ? soft(k) : soft(k) * Math.pow(10, -BONE_ENTRY_DB / 20));
    for (const frac of [0.01, 0.3, 0.7, 0.99]) expect(transmissionLerp(bone, n, depth, (19.5 + frac) * step)).toBe(soft(19));
    expect(transmissionLerp(bone, n, depth, 20.5 * step)).toBeCloseTo(bone(20), 20);
    // sin la regla, a mitad de camino la cortical perdía 6 dB y a 0,9 de la fila, 20 dB
    const plain = (x: number) => soft(19) * (1 - x) + bone(20) * x;
    expect(20 * Math.log10(plain(0.9) / soft(19))).toBeLessThan(-19);
    // el umbral no lo cruza el gas (6,75 dB por fila a 18 cm y 9 a 24 cm; la transmisión con apertura, hasta 7,9 y 10,5)
    // ni la penumbra; sí la entrada en el hueso de las líneas del borde de una costilla, que el cono rodea en parte
    // (20–35 dB en el gemelo de la apertura)
    for (const gasDb of [6.75, 9, 10.5]) expect(Math.pow(10, -gasDb / 20)).toBeGreaterThan(BONE_STEP_RATIO);
    expect(Math.pow(10, -19.7 / 20)).toBeLessThan(BONE_STEP_RATIO);
    // la GLSL es la misma cuenta, y la pasada B la usa en las dos miradas para la transmisión de la muestra
    expect(TRANSMISSION_LERP_GLSL).toContain(`return b < a * ${glslFloat(BONE_STEP_RATIO)} ? a : a + (b - a) * (x - float(k));`);
    expect(FRAG_RAWFIELD).toContain(TRANSMISSION_LERP_GLSL);
    expect(FRAG_RAWFIELD).toContain('float tAp = transLerp(uTrans0, 0, tc.x, rT);');
    expect(FRAG_RAWFIELD_STEERED).toContain('float tAp = transLerp(uTrans3, 0, tc.x, r);');
  });

  it('decisiones 88 y 91: los ecos especulares llevan la transmisión de sus pares en la apertura; el moteado, la de la apertura', () => {
    // bajo una costilla el cono de la apertura rellena la sombra del moteado en profundidad (decisión 54), pero el camino
    // de vuelta de un eco especular es el espejo del de ida: junto al hueso, con uno de los dos cruzándolo, la pleura y las
    // fascias no vuelven (la línea de la pareja 6 del juez ciego, ronda 4); más hondo las facetas de la cara reparten lo
    // reflejado por toda la apertura (decisión 91: con el rayo central, la pared de la VCI se rompía 8 cm bajo la costilla).
    // A publica la de la mirada del cuadro en o2.w (`apertureEcho`); B la lee en las dos miradas
    for (const [src, ray, spec] of [
      [FRAG_RAWFIELD, 'transLerp(uTrans2, 0, tc.x, rT)', 'transLerp(uTrans2, 3, tc.x, rT)'],
      [FRAG_RAWFIELD_STEERED, 'transLerp(uTrans2, 1, tc.x, r)', 'transLerp(uTrans2, 3, tc.x, r)'],
    ] as const) {
      expect(src).toContain(`float tRay = ${ray};`);
      expect(src).toContain(`float tSpec = ${spec};`);
      expect(src).toContain('tissue = (tissue * T + vec2(spec * Ts, 0.0)) * coupling;');
    }
    // en las líneas de la cortina (decisión 61), la del rayo central en las dos miradas: su lámina es de la línea
    expect(FRAG_RAWFIELD).toContain('float Ts = curtain ? (under ? T : min(T, tRay)) : min(T, tSpec);');
    expect(FRAG_RAWFIELD_STEERED).toContain('Ts = min(tAp, curtain ? tRay : tSpec);');
    expect(FRAG_TRANSMISSION).toContain('o2 = vec4(single, 0.0, clamp(Tap / max(noBone, 1e-30), 0.0, 1.0), spec);');
    expect(FRAG_TRANSMISSION_STEERED).toContain('float TkAp = steeredApertureTransmission(line, k, s, singleK, specK);');
    expect(FRAG_TRANSMISSION_STEERED).toContain('o2.zw = vec2(clamp(TkAp / max(noBone, 1e-30), 0.0, 1.0), specK);');
    expect(FRAG_RAWFIELD).toContain('spec += pleuraEcho(r - mirrorHit, dir0, normalize(t1.xyz), r);');
    // la pleura parietal de la cortina, también: tD, a lo sumo la del rayo central
    expect(FRAG_RAWFIELD).toContain(
      'float tD = curtain ? min(texture(uTrans0, vec2(vUv.x, rCap / uDepth)).x, texture(uTrans2, vec2(vUv.x, rCap / uDepth)).x) : 0.0;',
    );
    expect(FRAG_RAWFIELD_STEERED).toContain('float tD = curtain ? steeredT(phiK, a, sCap, true) : 0.0;');
  });

  it('decisión 88: la pasada D apaga el pedestal de una línea tapada por un hueso con la fracción de su haz que sobrevive', () => {
    // A: la transmisión con apertura sobre la del rayo sin lo que cobra el hueso (A2 o1.z); 1 lejos de todo hueso
    expect(FRAG_TRANS_PREFIX).toContain('if (g.z > 0.5) boneDb += abs(g.x);');
    expect(FRAG_TRANS_PREFIX).toContain('o1 = vec4(step * psi, pa, boneDb, dopplerDb);');
    // (la de la apertura sin la refracción de las luces, que desvía la energía y no la quita; el rayo sin hueso en dB)
    for (const src of [FRAG_TRANSMISSION, FRAG_TRANSMISSION_STEERED]) {
      expect(src).toContain('float Tap = apertureTransmission(line, k, r, step, single, spec);');
      expect(src).toContain('float noBone = pow(10.0, -(c0.x - texelFetch(uPre1, ivec2(line, k), 0).z) / 20.0);');
      expect(src).toContain('o2 = vec4(single, 0.0, clamp(Tap / max(noBone, 1e-30), 0.0, 1.0), spec);');
    }
    // la de la mirada del cuadro en o2.z: la dirigida la escribe encima de la de la mirada 0 (decisión 91)
    expect(FRAG_TRANSMISSION_STEERED).toContain('o2.zw = vec2(clamp(TkAp / max(noBone, 1e-30), 0.0, 1.0), specK);');
    // D: el acoplamiento de la línea de destino por esa fracción, como una línea sin contacto (decisión 76)
    expect(FRAG_LATERAL).toContain(
      'float coupling = texture(uCoupling, vec2(vUv.x, 0.5)).r * transLerp(uShadow, 2, int(gl_FragCoord.x), r);',
    );
    expect(FRAG_LATERAL).not.toContain('uShadowCh');
  });

  it('el gas atenúa 60 dB/cm sin absorción añadida y la transmisión es 10^(−dB/20)', () => {
    expect(rayAttenuationDb([Tissue.BowelGas, Tissue.BowelGas], 5, f)).toBeCloseTo(GAS_DB_PER_CM, 9);
    expect(rayTransmission([Tissue.BowelGas, Tissue.BowelGas], 5, f)).toBeCloseTo(1e-3, 12);
    expect(rayTransmission([], 5, f)).toBe(1);
  });
});

/** Espejo diafragmático de la pasada A en el cruce exacto (decisión 57). */
describe('Espejo en el cruce exacto con el pulmón', () => {
  it('D lee el cruce de A por línea de origen, sin interpolar con la marca de ausencia', () => {
    expect(FRAG_TRANSMISSION).toContain('o0 = vec4(T, c0.yzw);');
    expect(FRAG_TRANSMISSION_STEERED).toContain('o3 = vec4(Tk, ps.y, px.x + 4.0 * (px.y + 1.0), ps.w);');
    expect(FRAG_LATERAL).toContain('int mirrorRow = int(vUv.y * float(textureSize(uTrans, 0).y));');
    expect(FRAG_LATERAL).toContain('texelFetch(uTrans, ivec2(clamp(int(gl_FragCoord.x) + k, 0, int(uLinesF) - 1), mirrorRow), 0).w');
  });

  it('la bisección de A0 deja el espejo a ≤ paso/2⁷ de la pleura, esté donde esté dentro del segmento', () => {
    for (const depth of [120, 180, 240]) {
      const step = depth / COARSE_DEPTH;
      for (let j = 0; j < 200; j++) {
        const pleura = 60 + (j / 200) * 7 * step;
        // A0: el primer centro de segmento que ya es pulmón
        const isLung = (r: number) => r >= pleura;
        const s = Math.ceil(pleura / step - 0.5);
        const rLung = (s + 0.5) * step;
        expect(isLung(rLung) && !isLung(rLung - step)).toBe(true);
        const r = mirrorCrossing(isLung, rLung, step);
        expect(Math.abs(r - pleura), `${depth} mm, pleura a ${pleura.toFixed(3)}`).toBeLessThanOrEqual(
          step / 2 ** (MIRROR_BISECTION_STEPS + 1) + 1e-12,
        );
        // antes: el centro del primer segmento, hasta un paso dentro del pulmón
        expect(rLung - pleura).toBeLessThanOrEqual(step);
      }
    }
    // 6 pasos: ≤ 0,009 mm a 18 cm, bajo la puerta de 0,05 mm del banco
    expect(180 / COARSE_DEPTH / 2 ** (MIRROR_BISECTION_STEPS + 1)).toBeLessThan(0.01);
  });

  it('A0 hace la bisección con el número de pasos de TS y A2 publica el espejo exacto desde su alcance', () => {
    expect(FRAG_TRANS_HITS).toContain(`for (int it = 0; it < ${MIRROR_BISECTION_STEPS}; it++)`);
    expect(FRAG_TRANS_HITS).toContain('mirrorSeg = float(s); hitR = 0.5 * (lo + hi);');
    // la pasada B necesita el espejo desde r_m − alcance del eco pleural, y lo refleja solo tras r_m
    expect(FRAG_TRANS_PREFIX).toContain(`h1.w < (kf + 1.0) * step + ${IFACE_REACH_MM.toFixed(4)} ? h1.w : -1.0`);
    expect(FRAG_TRANS_PREFIX).toContain('(h0.y == h0.x ? h1.w : (h0.y + 0.5) * step)');
    expect(FRAG_RAWFIELD).toContain('if (mirrorHit >= 0.0 && r > mirrorHit)');
    expect(FRAG_RAWFIELD).toContain('pleuraEcho(r - mirrorHit, dir0, normalize(t1.xyz), r)');
  });
});

/**
 * Prefijo dirigido de A2 (decisión 58, T5): la atenuación a lo largo del camino de una mirada dirigida,
 * sumada sobre los segmentos radiales de la mirada 0 sin clasificación nueva.
 */
describe('Prefijo dirigido de A2 (decisión 58)', () => {
  const G = GRID_GEOMETRY;
  const R = G.curvatureRadius;
  const F = CONVEX_C35_PROFILE.bEffectiveMHz;
  const TH = lookTheta(1, COMPOUND);
  const dPhi = (2 * G.halfSector) / G.lines;

  it('con θ = 0 es el gemelo de A2 de la mirada 0, bit a bit, con gel, hueso, gas y espejo', () => {
    // gel hasta 3 mm, costilla, gas intestinal en unas líneas y pulmón (espejo) en otras
    const g = segmentGridFromScene(
      (x, z) =>
        z < 3
          ? Tissue.Air
          : Math.abs(x + 20) < 5 && z > 15 && z < 22
            ? Tissue.Bone
            : Math.abs(x - 25) < 4 && z > 60 && z < 64
              ? Tissue.BowelGas
              : Tissue.Liver,
      F,
    );
    for (let l = 120; l < 170; l++) {
      const m = 70 + ((l * 7) % 5);
      setMirror(g, l, m, (m + 0.3) * g.stepMm);
      for (let s = m + 1; s < g.rows; s++) g.db[l * g.rows + s] = 0.37 + 0.001 * l;
    }
    // hasta la última fila: el adelanto del camino no lee más allá de la rejilla (decisión 573)
    for (let l = 0; l < G.lines; l += 3)
      for (let k = 0; k < G.rows; k += k < G.rows - 6 ? 2 : 1) {
        const a = prefixDb(g, l, k);
        const b = steeredPrefixDb(g, G, 0, l, k);
        expect(b.db, `línea ${l}, fila ${k}`).toBe(a.db);
        expect(b.sGas).toBe(a.gasHit);
        expect(b.sBone).toBe(a.boneHit);
        expect(b.sMirror).toBe(a.mirrorHit);
        expect(b.gasKind).toBe(a.gasKind);
        expect(b.element).toBeCloseTo(gridLineAngle(l), 12);
      }
    // la regla del espejo con el alcance del eco pleural: publicado desde la fila anterior si cabe
    const l = 160; // sin gas intestinal delante del espejo
    const m = g.mirrorSeg[l];
    expect(prefixDb(g, l, m - 1).mirrorHit).toBe(g.mirrorR[l] < m * g.stepMm + IFACE_REACH_MM ? g.mirrorR[l] : -1);
    expect(prefixDb(g, l, m - 3).mirrorHit).toBe(-1);
    expect(prefixDb(g, l, m).gasHit).toBe(g.mirrorR[l]);
    expect(prefixDb(g, l, m).gasKind).toBe(1);
  });

  it('en hígado homogéneo es la atenuación del rayo de la CPU sobre el camino dirigido (≤ 0,05 dB)', () => {
    const g = segmentGridFromScene(() => Tissue.Liver, F);
    const sp = START_POINTS.find((p) => p.id === 'subxiphoid')!;
    const fr = probeFrame(
      { phi: sp.phi, z: sp.z, lift: 0, yaw: sp.yaw, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0 },
      new AnatomyScene(NORMAL_ADULT).torso,
      CONVEX_C35,
    );
    const c = fr.curvatureCenter;
    const dist = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    let worst = 0;
    for (const th of [TH, -TH])
      for (const l of [40, 96, 150])
        for (const k of [5, 40, 90, 159]) {
          // el camino dirigido que llega a la muestra (línea l, fila k) sale del elemento φ_k y pasa por ella
          const alpha = gridLineAngle(l);
          const rk = (k + 0.5) * g.stepMm;
          const phi = alpha - th + steerBeta(R + rk, th, R);
          const sample = pointOnSteeredLine(fr, CONVEX_C35, phi, th, alongLineMm(R + rk, th, R));
          expect(dist(sample, pointOnLine(fr, CONVEX_C35, alpha, rk))).toBeLessThan(1e-9);
          // el prefijo incluye la fila k entera: el rayo de la CPU recorre el camino hasta ρ = R + (k + 1)·paso
          const sEnd = alongLineMm(R + (k + 1) * g.stepMm, th, R);
          expect(dist(pointOnSteeredLine(fr, CONVEX_C35, phi, th, sEnd), c)).toBeCloseTo(R + (k + 1) * g.stepMm, 9);
          const n = Math.ceil(sEnd / 0.01);
          const cpu = rayAttenuationDb(
            Array.from({ length: n }, () => Tissue.Liver),
            sEnd / n,
            F,
          );
          worst = Math.max(worst, Math.abs(steeredPrefixDb(g, G, th, l, k).db - cpu));
        }
    expect(worst).toBeLessThanOrEqual(0.05);
    // y es más largo que el radial: el camino cruza cada corona en oblicuo (ds/dρ ≤ 1,007)
    const radial = prefixDb(g, 96, 159).db;
    const steered = steeredPrefixDb(g, G, TH, 96, 159).db;
    expect(steered / radial).toBeGreaterThan(1);
    expect(steered / radial).toBeLessThan(1 / Math.cos(TH));
  });

  it('espejo congelado: el camino dirigido sigue el reflejado de la línea cuyo espejo cruza', () => {
    const g = emptyGrid(G);
    const d0 = 0.2;
    g.db.fill(d0);
    // pleura inclinada: el espejo baja una fila cada 6 líneas
    const mOf = (l: number) => 60 + Math.floor(l / 6);
    for (let l = 0; l < G.lines; l++) {
      setMirror(g, l, mOf(l), (mOf(l) + 0.2) * g.stepMm);
      // tras el espejo, los segmentos del camino reflejado de cada línea llevan su propia firma
      for (let s = mOf(l) + 1; s < G.rows; s++) g.db[l * G.rows + s] = 1 + l / 1000;
    }
    const a = R * Math.sin(TH);
    for (const [j, k] of [
      [100, 120],
      [60, 90],
      [150, 159],
    ]) {
      const betaK = steerBeta(R + (k + 0.5) * g.stepMm, TH, R);
      // referencia independiente: la primera fila cuya línea atravesada ya pasó su espejo
      let expected = 0;
      let crossLine = -1;
      let crossRow = -1;
      for (let s = 0; s <= k; s++) {
        const rho = R + (s + 0.5) * g.stepMm;
        const l = Math.floor(j + (betaK - steerBeta(rho, TH, R)) / dPhi + 0.5);
        if (s >= mOf(l)) {
          crossLine = l;
          crossRow = s;
          break;
        }
        expected += d0 * (rho / Math.sqrt(rho * rho - a * a));
      }
      expect(crossLine).toBeGreaterThanOrEqual(0);
      expected += MIRROR_DB;
      for (let s = crossRow + 1; s <= k; s++) expected += 1 + crossLine / 1000;
      const p = steeredPrefixDb(g, G, TH, j, k);
      expect(p.mirrorLine).toBe(crossLine);
      expect(p.db).toBeCloseTo(expected, 10);
      expect(p.sMirror).toBeCloseTo(alongLineMm(R + g.mirrorR[crossLine], TH, R), 12);
      expect(p.sGas).toBe(p.sMirror);
      expect(p.gasKind).toBe(1);
    }
    // antes del espejo: se publica solo si el cruce queda al alcance del eco pleural desde la fila k
    const j = 100;
    const pre = steeredPrefixDb(g, G, TH, j, 60);
    expect(pre.sGas).toBe(-1);
    const ahead = mirrorLookaheadRows(g.stepMm);
    expect(ahead).toBe(Math.ceil(IFACE_REACH_MM / g.stepMm + 0.5));
    for (let k = 60; k < 90; k++) {
      const q = steeredPrefixDb(g, G, TH, j, k);
      if (q.sGas >= 0) break;
      // sin gas en el prefijo, el espejo se publica solo si su cruce está a menos del alcance del final de la fila k
      if (q.sMirror >= 0) expect(g.mirrorR[q.mirrorLine]).toBeLessThan((k + 1) * g.stepMm + IFACE_REACH_MM);
    }
  });

  it('un camino que saldría de fuera del arreglo tiene cobertura 0', () => {
    const g = segmentGridFromScene(() => Tissue.Liver, F);
    const k = 150;
    // +θ hacia el borde negativo: el elemento del camino que llega a la línea 0 está fuera del arreglo
    const out = steeredPrefixDb(g, G, TH, 0, k);
    expect(out.element).toBeLessThan(-G.halfSector);
    expect(lookCoverage(out.element, G.halfSector, G.lines, COMPOUND.taperLines)).toBe(0);
    expect(Number.isFinite(out.db)).toBe(true);
    // −θ en el mismo sitio sí sale del arreglo
    const inside = steeredPrefixDb(g, G, -TH, 0, k);
    expect(lookCoverage(inside.element, G.halfSector, G.lines, COMPOUND.taperLines)).toBe(1);
    // la banda sin cobertura a ±7° mide lo que la costura: (θ − β(ρ))/dφ líneas
    const band = Array.from({ length: 40 }, (_, l) =>
      lookCoverage(steeredPrefixDb(g, G, TH, l, k).element, G.halfSector, G.lines, 1),
    ).filter((c) => c === 0).length;
    expect(Math.abs(band - (TH - steerBeta(R + (k + 0.5) * g.stepMm, TH, R)) / dPhi)).toBeLessThanOrEqual(1);
  });

  it('el GLSL dirigido de A2 interpola sus constantes de TS', () => {
    expect(STEERED_PREFIX_GLSL).toContain(`int ahead = int(ceil(${IFACE_REACH_MM.toFixed(4)} / step + 0.5));`);
    expect(STEERED_PREFIX_GLSL).toContain(`db += ${BONE_ENTRY_DB.toFixed(1)}; boneEntered = true;`);
    expect(STEERED_PREFIX_GLSL).toContain('} else scale = rho / sqrt(rho * rho - a * a);');
    expect(STEERED_PREFIX_GLSL).toContain('sMirror = alongLineMm(uCurvR + mr, a, rc);');
    expect(STEERED_PREFIX_GLSL.replace(/\/\/.*$/gm, '')).not.toMatch(/\bIFACE_REACH_MM\b|\bBONE_ENTRY_DB\b|\bMIRROR_DB\b/);
  });
});

describe('El gas sin espejo se publica desde el alcance de su eco (decisión 573)', () => {
  const G = GRID_GEOMETRY;
  const F = CONVEX_C35_PROFILE.bEffectiveMHz;
  const TH = lookTheta(1, COMPOUND);
  // gas intestinal de techo plano a 60 mm y, en otras líneas, pulmón que hace espejo
  const g = segmentGridFromScene((x, z) => (z < 3 ? Tissue.Air : Math.abs(x) < 30 && z > 60 && z < 70 ? Tissue.BowelGas : Tissue.Liver), F);
  for (let l = 170; l < 180; l++) setMirror(g, l, 80, 80.3 * g.stepMm);
  // la misma escena con la rejilla de la profundidad de arranque (90 mm): el alcance del eco son dos filas, no una
  const G90 = { ...G, depthMm: 90 };
  const depth = (x: number, z: number): number => Math.hypot(x, z + G.curvatureRadius) - G.curvatureRadius;
  // gas a profundidad constante en todas las líneas: cada camino dirigido lo encuentra en la misma fila
  const band = (geometry: typeof G) =>
    segmentGridFromScene(
      (x, z) => (depth(x, z) < 3 ? Tissue.Air : depth(x, z) > 40 && depth(x, z) < 50 ? Tissue.BowelGas : Tissue.Liver),
      F,
      geometry,
    );

  it('la mirada 0 lo publica desde las filas a las que llega el pulso de su cara; el espejo conserva su regla', () => {
    for (const [grid, ahead] of [
      [g, 1],
      [
        segmentGridFromScene(
          (x, z) => (z < 3 ? Tissue.Air : Math.abs(x) < 30 && z > 60 && z < 70 ? Tissue.BowelGas : Tissue.Liver),
          F,
          G90,
        ),
        2,
      ],
    ] as const) {
      expect(mirrorLookaheadRows(grid.stepMm)).toBe(ahead);
      const l = 96;
      const { gasSeg, gasKind } = lineHits(grid, l);
      expect(gasKind).toBe(2);
      const hit = (gasSeg + 0.5) * grid.stepMm;
      expect(prefixDb(grid, l, gasSeg).gasHit).toBe(hit);
      // Sin esto la pasada B dibujaba solo la parte del pulso que cae en la fila del gas: la línea salía a grumos.
      expect(prefixDb(grid, l, gasSeg - ahead).gasHit).toBe(hit);
      expect(prefixDb(grid, l, gasSeg - ahead).gasKind).toBe(2);
      expect(prefixDb(grid, l, gasSeg - ahead - 1).gasHit).toBe(-1);
      // lo de delante no pierde nada: el gas todavía no atenúa en las filas anteriores
      expect(prefixDb(grid, l, gasSeg - 1).db - prefixDb(grid, l, gasSeg - ahead - 1).db).toBeLessThan(1);
      expect(prefixDb(grid, l, gasSeg).db - prefixDb(grid, l, gasSeg - 1).db).toBeGreaterThan(2.5);
    }
    // el espejo conserva su regla (su eco se centra en el cruce exacto, con su alcance)
    const m = g.mirrorSeg[175];
    expect(prefixDb(g, 175, m - 1).gasHit).toBe(-1);
    expect(prefixDb(g, 175, m).gasHit).toBe(g.mirrorR[175]);
    const anchor = `h0.y <= kf + (h0.y == h0.x ? 0.0 : ceil(${IFACE_REACH_MM.toFixed(4)} / step + 0.5)) ?`;
    expect(FRAG_TRANS_PREFIX).toContain(anchor);
    expect(FRAG_TRANS_PREFIX_STEERED).toContain(anchor);
  });

  it('el camino dirigido lo publica desde las mismas filas, antes de cruzarlo, y con θ = 0 es la mirada 0', () => {
    let checked = 0;
    for (const geometry of [G, G90]) {
      const grid = band(geometry);
      const ahead = mirrorLookaheadRows(grid.stepMm);
      for (const theta of [TH, -TH])
        for (let line = 40; line < 150; line += 11) {
          const q = (k: number) => steeredPrefixDb(grid, geometry, theta, line, k);
          const first = Array.from({ length: geometry.rows }, (_, k) => q(k)).findIndex((x) => x.sGas >= 0);
          expect(first).toBeGreaterThan(ahead);
          const tag = `${geometry.depthMm} mm, θ ${theta.toFixed(2)}, línea ${line}`;
          // La primera fila que lo publica aún no lo ha cruzado: hasta ella solo atenúa el tejido de delante…
          expect(q(first).db - q(first - 1).db, tag).toBeLessThan(1);
          expect(q(first).gasKind, tag).toBe(2);
          // …y el camino entra en el gas justo al final del alcance, ni antes ni después
          expect(q(first + ahead - 1).db - q(first).db, tag).toBeLessThan(1);
          expect(q(first + ahead).db - q(first + ahead - 1).db, tag).toBeGreaterThan(2.5);
          expect(Math.abs(q(first).sGas - q(first + ahead).sGas), tag).toBeLessThan(grid.stepMm);
          checked++;
        }
      // con θ = 0, la mirada 0 en todas las filas, también las últimas (no lee más allá de la rejilla)
      for (let l = 1; l < geometry.lines; l += 7)
        for (let k = 0; k < geometry.rows; k++) {
          const a = prefixDb(grid, l, k);
          const b = steeredPrefixDb(grid, geometry, 0, l, k);
          expect(b.sGas, `${geometry.depthMm} mm, línea ${l}, fila ${k}`).toBe(a.gasHit);
          expect(b.gasKind).toBe(a.gasKind);
        }
    }
    expect(checked).toBe(40);
    // sin gas, el camino a la última fila no encuentra ninguno: la fila siguiente no existe (en el gemelo sería el gel de la línea vecina)
    const clear = segmentGridFromScene((x, z) => (z < 3 ? Tissue.Air : Tissue.Liver), F);
    for (const theta of [0, TH, -TH])
      for (let l = 0; l < G.lines; l += 5) expect(steeredPrefixDb(clear, G, theta, l, G.rows - 1).sGas).toBe(-1);
    expect(STEERED_PREFIX_GLSL).toContain('if (s > k + ahead || float(s) >= uCoarseN) break;');
    expect(STEERED_PREFIX_GLSL).toMatch(
      /if \(s > k\) \{\s*if \(frozen >= 0\) break;[^}]*if \(gas > 0\.5 && gas < [0-9.]+ && sGas < 0\.0 && \(entered \|\| g\.x >= 0\.0\)\) \{\s*sGas = alongLineMm\(uCurvR \+ \(float\(s\) \+ 0\.5\) \* step, a, rc\);/,
    );
  });

  it('el pulmón que la línea dejó como gas sin espejo lo es también en el camino dirigido, solo en su fila', () => {
    // Con la marca del segmento (pulmón, 1) las miradas dirigidas no dibujaban la cara lisa y el compuesto la dejaba a un tercio.
    expect(pathGasKind(1, { gasSeg: 30, gasKind: 2 }, 30)).toBe(2);
    // más adentro no: saldría una segunda pleura (558)
    expect(pathGasKind(1, { gasSeg: 30, gasKind: 2 }, 31)).toBe(1);
    // el pulmón que hace espejo y el gas intestinal no cambian
    expect(pathGasKind(1, { gasSeg: 30, gasKind: 1 }, 30)).toBe(1);
    expect(pathGasKind(1, { gasSeg: 30, gasKind: 1.5 }, 30)).toBe(1);
    expect(pathGasKind(2, { gasSeg: 30, gasKind: 2 }, 31)).toBe(2);
    // En el gemelo, con los impactos de A0 leídos de la GPU: pulmón sin espejo (marca 1 de A1, tipo 2 de A0) desde 100 mm.
    const lung = segmentGridFromScene((x, z) => (depth(x, z) < 3 ? Tissue.Air : depth(x, z) > 100 ? Tissue.Lung : Tissue.Liver), F);
    const row = lineHits(lung, 96).gasSeg;
    expect(lineHits(lung, 96).gasKind).toBe(1);
    const withHits = { ...lung, hitGasSeg: new Int32Array(G.lines).fill(row), hitGasKind: new Float32Array(G.lines).fill(2) };
    for (const theta of [TH, -TH])
      for (let line = 40; line < 150; line += 11) {
        // en su fila y en la que lo publica por adelantado, la cara lisa; sin los impactos de A0, la marca del segmento
        expect(steeredPrefixDb(withHits, G, theta, line, row).gasKind, `línea ${line}`).toBe(2);
        expect(steeredPrefixDb(withHits, G, theta, line, row - 1).gasKind, `línea ${line}`).toBe(2);
        expect(steeredPrefixDb(lung, G, theta, line, row).gasKind).toBe(1);
        // un pulmón con espejo según A0 (tipo 1) no cambia
        expect(steeredPrefixDb({ ...withHits, hitGasKind: new Float32Array(G.lines).fill(1) }, G, theta, line, row).gasKind).toBe(1);
      }
    expect(STEERED_PREFIX_GLSL).toContain('return gas == 1.0 && h.w == 2.0 && float(s) == h.y ? 2.0 : gas;');
    expect(STEERED_PREFIX_GLSL.split('gasKind = pathGasKind(gas, lineHit, s);')).toHaveLength(3);
    expect(STEERED_PREFIX_GLSL).toContain('lineHit = texelFetch(uHits0, ivec2(l, 0), 0);');
  });

  it('la cara y la cola del gas se evalúan en el punto del gas, no en el reflejado por un espejo más hondo', () => {
    // Tras un espejo, p y dir son los del camino reflejado: p − dir·(r − gasHit) caía fuera del pulmón y la cola volvía a ser la del intestino.
    expect(FRAG_RAWFIELD).toContain('bowelGas(pointOnLine(dir0, gasHit), ');
    expect(FRAG_RAWFIELD_STEERED).toContain('bowelGas(elem + dirK * sGas, ');
    for (const source of [FRAG_RAWFIELD, FRAG_RAWFIELD_STEERED]) expect(source).not.toMatch(/bowelGas\(p - dir/);
  });
});
