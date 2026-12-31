import { TISSUE_COUNT } from '../../anatomy/tissues';
import { COLOR_MAP_GLSL } from '../colorMap';
import { COLOR_MIXTURE_GLSL } from '../colorMixture';
import { SEGMENT_TAG_STRIDE } from '../segmentTag';
import { C_RECONSTRUCTION_MM_S } from '../../core/units';
import { ANATOMY_GLSL, APERTURE_PATH_POLICY_GLSL, anatomyGlsl } from '../../anatomy/gpu/anatomy.glsl';
import { APERTURE_GLSL, REFRACTION_GLSL, STEERED_APERTURE_GLSL } from '../aperture';
import { COMPOUND, COMPOUND_GLSL } from '../compound';
import { IFACE_REACH_MM, interfaceEchoGlsl } from '../interfaceEcho';
import {
  BONE_ENTRY_DB,
  LUNG_DOPPLER_ENTRY_DB,
  GAS_DB_PER_CM,
  MIRROR_BISECTION_STEPS,
  MIRROR_DB,
  MIRROR_DIRECTION_GLSL,
  STEERED_PREFIX_GLSL,
  TRANSMISSION_LERP_GLSL,
  lumenExcessGlsl,
} from '../transmission';
import {
  CURTAIN_AIR_GLSL,
  TUBE_GAP_GLSL,
  CURTAIN_CONTIGUOUS_SEGMENTS,
  CURTAIN_GAS_KIND,
  CURTAIN_RECORD_MM,
  ELEV_BD_MAX_MM,
  ELEV_BD_SCALE_MM,
  ELEV_RAYLEIGH_MM,
  ELEV_SIGMA0_MM,
  pleuraGlsl,
  mediumFieldGlsl,
  wallFieldBodyGlsl,
  PLEURA_STEER_GUESS_MM,
  PLEURA_STEER_ITERATIONS,
} from '../pleura';
import { SPECKLE_LOOK_GLSL, SPECKLE_TISSUE_GLSL } from '../speckleField';
import { BOWEL_GAS_GLSL, GAS_FACE } from '../gasFace';
import { WALL_FACE_ECHO_GLSL, WALL_TEXTURE_GLSL } from '../wallTexture';
import { REST_TEXTURE_GLSL } from '../restTexture';
import { PORTAL_TRIADS_GLSL } from '../portalTriads';
import { RETRO_TEXTURE_GLSL } from '../retroTexture';
import { CLUTTER, SIDELOBE_PHASE_GLSL } from '../clutter';
import { RECEIVER_GLSL, RECEIVER_NOISE_GLSL, glslFloat } from '../receiver';
import { HARMONIC_GLSL } from '../harmonic';
import { STEERING_GLSL } from '../steering';
import { M_COLUMNS, M_PULSE_GRAIN_DB, M_SAMPLES } from '../mmode';
import { DOPPLER_LATERAL_FACTOR } from '../beamModel';
import { TGC_BANDS } from '../tgcBands';

// Every program retains the same version and default float precision.
const SHADER_HEADER_GLSL = /* glsl */ `#version 300 es
precision highp float;
`;

const INTEGER_SHADER_HEADER_GLSL = /* glsl */ `${SHADER_HEADER_GLSL}
precision highp int;
`;

export const VERT = /* glsl */ `${SHADER_HEADER_GLSL}
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = 0.5 * (pos + 1.0);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

/** Geometría del haz común a las pasadas de formación de imagen. */
/** Ejes de la sonda y dirección de una línea de la mirada 0: los comparten las pasadas con geometría del haz y K. @twin geometria-sector */
const LINE_DIR_GLSL = /* glsl */ `
uniform vec3 uAxial;
uniform vec3 uLateral;
uniform vec3 uElev;
vec3 lineDir(float theta) { return normalize(uAxial * cos(theta) + uLateral * sin(theta)); }
`;

const BEAM_GEOMETRY_GLSL = /* glsl */ `
uniform vec3 uFace;${LINE_DIR_GLSL}uniform vec3 uCurvC;
uniform float uCurvR;
uniform float uHalfSector;
uniform float uDepth;      // mm
uniform float uLinesF;
uniform sampler2D uCoupling; // 1D: acoplamiento por línea

float lineTheta(float u) { return -uHalfSector + 2.0 * uHalfSector * u; }
vec3 pointOnLine(vec3 dir, float r) { return uCurvC + dir * (uCurvR + r); }
`;

/**
 * σ elevacional de una vía de la lente (mm) a la distancia r: la usan B y, por la cortina (decisión 61), K. En
 * armónica (decisión 77, `harmonic.ts`) la emisión va a λ1 = 2λ (cintura y rango de Rayleigh ×2) con la fuente
 * ∝ p1² (÷√2) y la recepción a λ: la σ equivalente de una vía es √2 × la de dos vías de ese par. Gemelo:
 * `elevSigmaMm` de `pleura.ts`.
 * @twin haz-psf
 */
const ELEV_SIGMA_GLSL = /* glsl */ `
uniform float uElevSigma0;  // σ elevacional en el foco de la lente (mm)
uniform vec2 uElevFocus;    // mm: foco de la lente y alcance máximo del eco venoso residual en B
uniform float uElevHarmonic; // 1: armónica (decisión 77)
float elevSigma(float r) {
  float zr = 45.0;
  float x = (r - uElevFocus.x) / zr;
  float s = uElevSigma0 * sqrt(1.0 + x * x);
  if (uElevHarmonic < 0.5) return s;
  float sT = 1.41421356 * uElevSigma0 * sqrt(1.0 + 0.25 * x * x);
  return 1.41421356 * s * sT * inversesqrt(s * s + sT * sT);
}
`;

/**
 * vec4 de una tabla por tejido empaquetada de 4 en 4 (patrón de `uTissueClump4`): una ranura de uniforms
 * por cada 4 tejidos y no una por tejido. El renderer sube `4·TISSUE_VEC4` floats (los de relleno, a 0).
 */
export const TISSUE_VEC4 = Math.ceil(TISSUE_COUNT / 4);

/** Retrodispersión por tejido: la única tabla por tejido que lee la pasada B. */
const TISSUE_BACK_GLSL = /* glsl */ `
uniform vec4 uTissueBack4[${TISSUE_VEC4}]; // amplitud de retrodispersión, de 4 en 4
float tissueBack(int t) { return uTissueBack4[t / 4][t % 4]; }
`;

/**
 * Geometría del haz y tablas por tejido (tamaño desde TISSUE_COUNT, nunca a mano; de 4 en 4 por vec4:
 * 21 ranuras en lugar de 81). La pasada B no declara atenuación ni banderas (no las lee).
 */
const BEAM_GLSL = /* glsl */ `${BEAM_GEOMETRY_GLSL}
uniform vec4 uTissueAlpha4[${TISSUE_VEC4}]; // dB/cm a la frecuencia B, de 4 en 4
uniform vec4 uTissueFlag4[${TISSUE_VEC4}];  // 1 gas, 2 hueso, de 4 en 4
float tissueAlpha(int t) { return uTissueAlpha4[t / 4][t % 4]; }
float tissueFlag(int t) { return uTissueFlag4[t / 4][t % 4]; }
${TISSUE_BACK_GLSL}`;

/**
 * Mirada del cuadro (composición espacial, decisión 58): la adquisición intercalada forma una mirada por
 * cuadro. A2, A y B tienen dos programas cada una, de una sola fuente (`transPrefixShader`,
 * `transmissionShader`, `rawFieldShader`): el de la mirada 0 (θ = 0: la mirada 0 o el compuesto apagado),
 * que es byte a byte el de antes de la composición y no lleva nada de la dirigida, y el de las miradas ±θ,
 * el único que declara uSteer. El renderizador elige uno por cuadro. Compilar la rama dirigida dentro del
 * programa de la mirada 0, detrás de un `if (uSteer.x != 0.0)` que con θ = 0 no se tomaba, le costaba a B
 * ~2 ms por cuadro en el M4 aun con el compuesto apagado (registros y tamaño del programa): se descartó.
 */
const STEER_GLSL = /* glsl */ `
uniform vec4 uSteer; // (θ en el elemento, R·sin θ, R·cos θ, k2 = 4π/λ): compound.ts y steering.ts
`;

/** Programa de la mirada 0 o de las miradas dirigidas de una pasada con miradas (decisión 58). */
type Look = 'look0' | 'steered';

/**
 * Hueco de una fuente con miradas: el texto solo va en el programa dirigido; en el de la mirada 0 no queda
 * nada (ni una línea en blanco), así que ese programa es el de antes de la composición byte a byte.
 */
const steeredOnly = (look: Look, glsl: string): string => (look === 'steered' ? glsl : '');

/**
 * PSF lateral de dos vías por número F (`ultrasound/beamModel.ts`: misma fórmula). La comparten la
 * pasada D (su anchura) y la B (la coherencia de curvatura del eco de interfaz, decisión 57). La emisión lleva
 * su λ y su escala (`uBeamTx`): las de recepción y 1 en fundamental; 2λ y 1/√2 en armónica (decisión 77). Las
 * dos λ crecen con la profundidad por la bajada de la frecuencia central (decisión 84): λ(r) = λ·(1 + κ·r), con la κ
 * de emisión y la del eco en `uBeamTx.zw` (el Doppler, 0).
 */
export const LATERAL_PSF_GLSL = /* glsl */ `
uniform vec4 uFocus;       // foco (mm) y, del foco del preajuste, FWHM_tx (mm), n − ½ y √(FWHM_tx² + FWHM_rx²) (mm)
uniform vec4 uBeam;        // λ·k de recepción (mm), c·D_tx (cono de emisión, mm), D_rx,max (mm), F#_rx,min
uniform vec4 uBeamTx;      // λ·k_tx·c de emisión (mm), escala del haz de emisión, κ de emisión y del eco (1/mm)
// FWHM de los haces de emisión y de recepción de una vía (beamFwhmMm)
vec2 beamFwhm(float r) {
  float rr = max(1.0, r);
  float F = max(10.0, uFocus.x);
  float tx = uBeamTx.y * length(vec2(uBeamTx.x * (1.0 + uBeamTx.z * rr) * F / uBeam.y, uBeam.y * abs(rr - F) / F));
  float dRx = min(uBeam.z, rr / uBeam.w);
  return vec2(tx, uBeam.x * (1.0 + uBeamTx.w * rr) * rr / max(1.0, dRx));
}
float lateralSigmaMm(float r) {
  vec2 w = beamFwhm(r);
  return inversesqrt(1.0 / (w.x * w.x) + 1.0 / (w.y * w.y)) / 2.3548;
}
// Ganancia focal (focalGain): el eco difuso de haces gaussianos de potencia fija, (FWHM_tx² + FWHM_rx²)^(−¼), por
// FWHM_tx^(½ − n) (n ½ en fundamental y 1 en armónica), relativo al del foco del preajuste (solo la pasada B, sobre el eco)
float focalGain(float r) {
  vec2 w = beamFwhm(r);
  return pow(uFocus.y / w.x, uFocus.z) * sqrt(uFocus.w / length(w));
}
// f(r)/f0 del eco: la bajada de la frecuencia central (frequencyRatio)
float echoFrequency(float r) { return 1.0 / (1.0 + uBeamTx.w * max(r, 0.0)); }
`;

/**
 * Pasada A en cuatro etapas (decisión 54). Antes cada celda (línea × profundidad gruesa) marchaba
 * su rayo desde la piel: O(N²), ~2,5 millones de clasificaciones por cuadro. Ahora:
 *   A0 impactos: una marcha por línea (primer pulmón del tórax con su reflexión especular —el espejo, en
 *      el cruce exacto por bisección (decisión 57)—, primer gas, primer hueso) y, aparte, la pleura
 *      parietal (decisión 61): el cruce exacto de la cara interna de la pared en el receso, su distancia al
 *      borde de la cortina y la pérdida que el pulmón de la cortina añade frente al tejido de detrás; el
 *      pulmón de la cortina no es espejo ni impacto de gas (el camino sigue recto);
 *   A1 segmentos: cada segmento grueso se clasifica una vez, sobre el camino (reflejado o no) de A0;
 *   A2 suma: la atenuación ida y vuelta acumulada hasta cada profundidad, con las mismas reglas que
 *      `ultrasound/transmission.ts` (gel previo a la piel sin pérdidas, gas 60 dB/cm, hueso 6 dB al
 *      entrar + absorción, espejo 0,5 dB);
 *   A  apertura: la transmisión de ida es la media sobre el cono del haz, no la de un solo rayo: un
 *      obstáculo que tapa parte de la apertura deja penumbra y la sombra se rellena en profundidad.
 * Salida de A: 0 = (transmisión ida y vuelta con apertura, gasHit, boneHit, mirrorHit),
 * 1 = (dirección reflejada, tipo de gas: 1 pulmón, 2 intestinal), 2 = (transmisión de un solo rayo:
 * la que usan el color y el PW, que así comparten modelo; decisión 50), 3 = la mirada dirigida del
 * cuadro (decisión 58): (transmisión con apertura, primer gas, tipo de gas + 4·(línea del espejo + 1),
 * espejo), con las distancias a lo largo de su camino. A2 y A la suman sobre los segmentos de A1, sin
 * clasificación ni pasada nuevas (`steeredPrefixDb`, `steeredApertureTransmission`), en sus programas
 * dirigidos: en un cuadro de la mirada 0 nadie escribe ni lee la salida 3 de A ni la 2 y la 3 de A2.
 * @twin transmision-a0
 * @twin rejilla-segmentos
 */
const TRANS_HITS_SOURCE = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
${BEAM_GLSL}
${MIRROR_DIRECTION_GLSL}
uniform float uCoarseN;
#ifdef A0_CACHED
uniform sampler2D uA0Grid;
#endif
in vec2 vUv;
layout(location = 0) out vec4 h0; // (segmento del espejo, del primer gas, del primer hueso, tipo de gas)
layout(location = 1) out vec4 h1; // (dirección reflejada, r del espejo)
layout(location = 2) out vec4 h2; // pleura parietal (decisión 61): (D, dz, ΔL dB, 3 + 4·(último seg. de la cortina + 1))
// dB ida y vuelta del segmento con la regla de A1
float segmentDb(int t, float step) {
  float flag = tissueFlag(t);
  return flag > 0.5 && flag < 1.5 ? ${glslFloat(GAS_DB_PER_CM)} * step / 10.0 : 2.0 * tissueAlpha(t) * (step / 10.0);
}
void main() {
  vec3 dir0 = lineDir(lineTheta(vUv.x));
  float step = uDepth / uCoarseN;
  int n = int(uCoarseN);
  vec3 origin = pointOnLine(dir0, 0.0);
  vec3 dir = dir0;
  vec3 hitPoint = origin;
  float hitR = 0.0;
  float mirrorSeg = -1.0, gasSeg = -1.0, boneSeg = -1.0, gasKind = 0.0;
  float pleuraD = -1.0, pleuraDz = 0.0, curtainDb = 0.0, prevInside = -1.0, curtainLast = -1.0;
  bool entered = false;
  bool curtainRun = false;
  bool crossed = false;
  // Una sola clasificación por vuelta (classifyWith inlineado una vez, como classify antes de la decisión 61):
  // tras una muestra de la lámina de la cortina, la vuelta siguiente (behind) clasifica la misma muestra sin la
  // cortina, lo de detrás de la lámina, y suma su ΔL. Hasta 2·512 vueltas para 512 muestras.
  bool behind = false;
  float lungDb = 0.0;
  int s = -1;
  for (int it = 0; it < 1024; it++) {
    if (!behind) s++;
    if (s >= n) break;
    float r = (float(s) + 0.5) * step;
    vec3 p = mirrorSeg >= 0.0 ? hitPoint + dir * (r - hitR) : origin + dir * r;
    vec3 m = toMaterial(p);
#ifdef A0_CACHED
    Cls c;
    if(mirrorSeg<0.0){
      vec4 cached=texelFetch(uA0Grid,ivec2(int(gl_FragCoord.x),s+(behind?n:0)),0);
      c.tissue=int(cached.x); c.n=cached.yzw;
    }else c=classifyWith(m,!behind);
#else
    Cls c = classifyWith(m, !behind);
#endif
    if (behind) {
      // ΔL: lo que el gas de la cortina cuesta de más frente al tejido de detrás
      curtainDb += lungDb - segmentDb(c.tissue, step);
      behind = false;
      continue;
    }
    // Pleura parietal: primer cruce exacto de la cara interna de la pared, si cae en el receso cerca del borde
    if (mirrorSeg < 0.0 && !crossed) {
      float inside = insideWallMm(m);
      if (inside >= 0.0 && prevInside < 0.0) {
        crossed = true;
        float lo = max(r - step, 0.0);
        float hi = r;
        for (int it = 0; it < ${MIRROR_BISECTION_STEPS}; it++) {
          float mid = 0.5 * (lo + hi);
          if (insideWallMm(toMaterial(origin + dir0 * mid)) >= 0.0) hi = mid; else lo = mid;
        }
        float rp = 0.5 * (lo + hi);
        float dz = lungCurtainEdgeMm(toMaterial(origin + dir0 * rp));
        if (dz > -${glslFloat(CURTAIN_RECORD_MM)}) { pleuraD = rp; pleuraDz = dz; }
      }
      prevInside = inside;
    }
    // Hueco entre la cara convexa y la piel: gel de acoplamiento (el acoplamiento va aparte).
    if (c.tissue == T_AIR && !entered) continue;
    entered = true;
    float flag = tissueFlag(c.tissue);
    // pulmón que toca la pared en el receso (la cortina o el tórax) y el que le sigue pegado (aire con aire),
    // solo si su pleura está registrada y el pulmón empieza pegado a ella (si el cruce cae fuera de la huella, o
    // la línea roza el borde y llega al pulmón del receso mucho más hondo, el modelo de antes: el espejo)
    curtainRun = c.tissue == T_LUNG && mirrorSeg < 0.0 && (curtainRun || (pleuraD >= 0.0 && float(s) * step <= pleuraD + ${glslFloat(CURTAIN_CONTIGUOUS_SEGMENTS)} * step && inLungRecess(m, insideWallMm(m))));
    if (flag > 0.5 && flag < 1.5) {
      if (curtainRun) {
        // ni espejo ni impacto de gas; en la lámina, la vuelta siguiente clasifica lo de detrás (ΔL). Fuera de ella
        // (el pulmón del tórax que le sigue pegado) classifyWith sin la cortina da el mismo pulmón: ΔL 0, sin vuelta
        lungDb = segmentDb(c.tissue, step);
        curtainLast = float(s);
        behind = lungCurtainDistance(m, insideWallMm(m)) >= 0.0;
        continue;
      }
      if (c.tissue == T_LUNG && mirrorSeg < 0.0) {
        // Cruce exacto con la pleura (decisión 57): bisección entre la muestra gruesa anterior (que no es
        // pulmón) y esta. Antes el espejo quedaba en el centro de la primera celda de pulmón (0–1,1 mm
        // dentro) y dejaba una costura negra entre el diafragma y su imagen especular.
        float lo = max(r - step, 0.0);
        float hi = r;
        vec3 nn = c.n;
        for (int it = 0; it < ${MIRROR_BISECTION_STEPS}; it++) {
          float mid = 0.5 * (lo + hi);
          Cls cm = classify(toMaterial(origin + dir * mid));
          if (cm.tissue == T_LUNG) { hi = mid; nn = cm.n; } else lo = mid;
        }
        mirrorSeg = float(s); hitR = 0.5 * (lo + hi); hitPoint = origin + dir * hitR;
        dir = mirrorDirection(dir, nn, anatomyWarpAt(hitPoint, toMaterial(hitPoint)));
        if (gasSeg < 0.0) { gasSeg = float(s); gasKind = 1.0; }
        continue;
      }
      if (gasSeg < 0.0) { gasSeg = float(s); gasKind = 2.0; }
      continue;
    }
    if (flag > 1.5 && boneSeg < 0.0) boneSeg = float(s);
  }
  h0 = vec4(mirrorSeg, gasSeg, boneSeg, gasKind);
  h1 = vec4(dir, hitR);
  h2 = pleuraD >= 0.0 ? vec4(pleuraD, pleuraDz, curtainDb, ${glslFloat(CURTAIN_GAS_KIND)} + 4.0 * (curtainLast + 1.0)) : vec4(-1.0, 0.0, 0.0, 0.0);
}
`;

// Select before compilation so the original/legacy program has no grid sampler or dead branch.
const hitSource = (cached: boolean): string =>
  TRANS_HITS_SOURCE.replace(
    /#ifdef A0_CACHED\n([\s\S]*?)(?:#else\n([\s\S]*?))?#endif/g,
    (_match, grid: string, direct: string | undefined) => (cached ? grid : (direct ?? '')),
  );
/** @twin transmision-a0
 * @twin rejilla-segmentos
 */
export const FRAG_TRANS_HITS = hitSource(false);
export const FRAG_TRANS_HITS_CACHED = hitSource(true);

const A0_STAGED_COMMON = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
${BEAM_GLSL}
${MIRROR_DIRECTION_GLSL}
uniform float uCoarseN;
uniform sampler2D uA0Initial0;
uniform sampler2D uA0Initial1;
uniform sampler2D uA0Initial2;
uniform sampler2D uA0Refine0;
uniform sampler2D uA0Refine1;
in vec2 vUv;
// Every value remains in the original highp/RGBA32F domain.
vec4 a0Reflected(vec3 origin, vec3 dir0, int line) {
  vec4 h = texelFetch(uA0Initial0, ivec2(line,0),0);
  if (h.x < 0.0) return vec4(dir0,0.0);
  vec4 normalLo = texelFetch(uA0Refine0,ivec2(line,0),0);
  float hi = texelFetch(uA0Refine1,ivec2(line,0),0).x;
  float hitR = 0.5 * (normalLo.w + hi);
  vec3 hitPoint = origin + dir0 * hitR;
  return vec4(mirrorDirection(dir0,normalLo.xyz,anatomyWarpAt(hitPoint,toMaterial(hitPoint))),hitR);
}
`;

export const FRAG_TRANS_HITS_GRID = /* glsl */ `${A0_STAGED_COMMON}
uniform int uA0ReflectedGrid;
out vec4 oGrid;
void main() {
  int line = int(gl_FragCoord.x), n = int(uCoarseN), row = int(gl_FragCoord.y);
  bool behind = row >= n;
  int s = behind ? row - n : row;
  vec3 dir0 = lineDir(lineTheta(vUv.x));
  vec3 origin = pointOnLine(dir0,0.0);
  float r = (float(s)+0.5) * (uDepth/uCoarseN);
  vec3 p = origin + dir0*r;
  if (uA0ReflectedGrid != 0) {
    vec4 h = texelFetch(uA0Initial0,ivec2(line,0),0);
    if (h.x >= 0.0 && float(s) > h.x) {
      vec4 reflected = a0Reflected(origin,dir0,line);
      p = origin + dir0*reflected.w + reflected.xyz*(r-reflected.w);
    }
  }
  Cls c = classifyWith(toMaterial(p),!behind);
  oGrid = vec4(float(c.tissue),c.n);
}
`;

export const FRAG_TRANS_HITS_REFINE = /* glsl */ `${A0_STAGED_COMMON}
uniform int uA0Refinement;
layout(location=0) out vec4 oNormalLo;
layout(location=1) out vec4 oHi;
void main() {
  int line=int(gl_FragCoord.x);
  vec4 h=texelFetch(uA0Initial0,ivec2(line,0),0);
  vec4 original=texelFetch(uA0Initial1,ivec2(line,0),0);
  float step=uDepth/uCoarseN;
  float lo=max(original.w-step,0.0),hi=original.w;
  vec3 nn=original.xyz;
  if(uA0Refinement!=0) {
    vec4 previous=texelFetch(uA0Refine0,ivec2(line,0),0);
    nn=previous.xyz;lo=previous.w;hi=texelFetch(uA0Refine1,ivec2(line,0),0).x;
  }
  if(h.x>=0.0) {
    vec3 dir0=lineDir(lineTheta(vUv.x)),origin=pointOnLine(dir0,0.0);
    float mid=0.5*(lo+hi);
    Cls c=classify(toMaterial(origin+dir0*mid));
    if(c.tissue==T_LUNG){hi=mid;nn=c.n;}else lo=mid;
  }
  oNormalLo=vec4(nn,lo);oHi=vec4(hi,0.0,0.0,0.0);
}
`;

export const FRAG_TRANS_HITS_FINISH = /* glsl */ `${A0_STAGED_COMMON}
uniform sampler2D uA0Grid;
layout(location=0) out vec4 h0;
layout(location=1) out vec4 h1;
layout(location=2) out vec4 h2;
void main() {
  int line=int(gl_FragCoord.x),n=int(uCoarseN);
  h0=texelFetch(uA0Initial0,ivec2(line,0),0);
  h2=texelFetch(uA0Initial2,ivec2(line,0),0);
  vec3 dir0=lineDir(lineTheta(vUv.x)),origin=pointOnLine(dir0,0.0);
  h1=a0Reflected(origin,dir0,line);
  if(h0.x<0.0)return;
  for(int s=0;s<512;s++){
    if(s>=n)break;
    if(float(s)<=h0.x)continue;
    int tissue=int(texelFetch(uA0Grid,ivec2(line,s),0).x);
    float flag=tissueFlag(tissue);
    if(flag>0.5&&flag<1.5){if(h0.y<0.0){h0.y=float(s);h0.w=2.0;}}
    else if(flag>1.5&&h0.z<0.0)h0.z=float(s);
  }
}
`;

export const FRAG_TRANS_HITS_INITIAL = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
${BEAM_GLSL}
${MIRROR_DIRECTION_GLSL}
uniform sampler2D uA0Grid;
uniform float uCoarseN;
in vec2 vUv;
layout(location = 0) out vec4 h0; // (segmento del espejo, del primer gas, del primer hueso, tipo de gas)
layout(location = 1) out vec4 h1; // (dirección reflejada, r del espejo)
layout(location = 2) out vec4 h2; // pleura parietal (decisión 61): (D, dz, ΔL dB, 3 + 4·(último seg. de la cortina + 1))
// dB ida y vuelta del segmento con la regla de A1
float segmentDb(int t, float step) {
  float flag = tissueFlag(t);
  return flag > 0.5 && flag < 1.5 ? ${glslFloat(GAS_DB_PER_CM)} * step / 10.0 : 2.0 * tissueAlpha(t) * (step / 10.0);
}
void main() {
  vec3 dir0 = lineDir(lineTheta(vUv.x));
  float step = uDepth / uCoarseN;
  int n = int(uCoarseN);
  vec3 origin = pointOnLine(dir0, 0.0);
  vec3 dir = dir0;
  vec3 hitPoint = origin;
  float hitR = 0.0;
  float mirrorSeg = -1.0, gasSeg = -1.0, boneSeg = -1.0, gasKind = 0.0;
  float pleuraD = -1.0, pleuraDz = 0.0, curtainDb = 0.0, prevInside = -1.0, curtainLast = -1.0;
  bool entered = false;
  bool curtainRun = false;
  bool crossed = false;
  // Una sola clasificación por vuelta (classifyWith inlineado una vez, como classify antes de la decisión 61):
  // tras una muestra de la lámina de la cortina, la vuelta siguiente (behind) clasifica la misma muestra sin la
  // cortina, lo de detrás de la lámina, y suma su ΔL. Hasta 2·512 vueltas para 512 muestras.
  bool behind = false;
  float lungDb = 0.0;
  int s = -1;
  for (int it = 0; it < 1024; it++) {
    if (!behind) s++;
    if (s >= n) break;
    float r = (float(s) + 0.5) * step;
    vec3 p = mirrorSeg >= 0.0 ? hitPoint + dir * (r - hitR) : origin + dir * r;
    vec3 m = toMaterial(p);
    vec4 cached = texelFetch(uA0Grid, ivec2(int(gl_FragCoord.x), s + (behind ? n : 0)), 0);
    Cls c; c.tissue = int(cached.x); c.n = cached.yzw;
    if (behind) {
      // ΔL: lo que el gas de la cortina cuesta de más frente al tejido de detrás
      curtainDb += lungDb - segmentDb(c.tissue, step);
      behind = false;
      continue;
    }
    // Pleura parietal: primer cruce exacto de la cara interna de la pared, si cae en el receso cerca del borde
    if (mirrorSeg < 0.0 && !crossed) {
      float inside = insideWallMm(m);
      if (inside >= 0.0 && prevInside < 0.0) {
        crossed = true;
        float lo = max(r - step, 0.0);
        float hi = r;
        for (int it = 0; it < ${MIRROR_BISECTION_STEPS}; it++) {
          float mid = 0.5 * (lo + hi);
          if (insideWallMm(toMaterial(origin + dir0 * mid)) >= 0.0) hi = mid; else lo = mid;
        }
        float rp = 0.5 * (lo + hi);
        float dz = lungCurtainEdgeMm(toMaterial(origin + dir0 * rp));
        if (dz > -${glslFloat(CURTAIN_RECORD_MM)}) { pleuraD = rp; pleuraDz = dz; }
      }
      prevInside = inside;
    }
    // Hueco entre la cara convexa y la piel: gel de acoplamiento (el acoplamiento va aparte).
    if (c.tissue == T_AIR && !entered) continue;
    entered = true;
    float flag = tissueFlag(c.tissue);
    // pulmón que toca la pared en el receso (la cortina o el tórax) y el que le sigue pegado (aire con aire),
    // solo si su pleura está registrada y el pulmón empieza pegado a ella (si el cruce cae fuera de la huella, o
    // la línea roza el borde y llega al pulmón del receso mucho más hondo, el modelo de antes: el espejo)
    curtainRun = c.tissue == T_LUNG && mirrorSeg < 0.0 && (curtainRun || (pleuraD >= 0.0 && float(s) * step <= pleuraD + ${glslFloat(CURTAIN_CONTIGUOUS_SEGMENTS)} * step && inLungRecess(m, insideWallMm(m))));
    if (flag > 0.5 && flag < 1.5) {
      if (curtainRun) {
        // ni espejo ni impacto de gas; en la lámina, la vuelta siguiente clasifica lo de detrás (ΔL). Fuera de ella
        // (el pulmón del tórax que le sigue pegado) classifyWith sin la cortina da el mismo pulmón: ΔL 0, sin vuelta
        lungDb = segmentDb(c.tissue, step);
        curtainLast = float(s);
        behind = lungCurtainDistance(m, insideWallMm(m)) >= 0.0;
        continue;
      }
      if (c.tissue == T_LUNG && mirrorSeg < 0.0) {
        // Cruce exacto con la pleura (decisión 57): bisección entre la muestra gruesa anterior (que no es
        // pulmón) y esta. Antes el espejo quedaba en el centro de la primera celda de pulmón (0–1,1 mm
        // dentro) y dejaba una costura negra entre el diafragma y su imagen especular.
        mirrorSeg = float(s); hitR = r; dir = c.n;
        if (gasSeg < 0.0) { gasSeg = float(s); gasKind = 1.0; }
        break;
      }
      if (gasSeg < 0.0) { gasSeg = float(s); gasKind = 2.0; }
      continue;
    }
    if (flag > 1.5 && boneSeg < 0.0) boneSeg = float(s);
  }
  h0 = vec4(mirrorSeg, gasSeg, boneSeg, gasKind);
  h1 = vec4(dir, hitR);
  h2 = pleuraD >= 0.0 ? vec4(pleuraD, pleuraDz, curtainDb, ${glslFloat(CURTAIN_GAS_KIND)} + 4.0 * (curtainLast + 1.0)) : vec4(-1.0, 0.0, 0.0, 0.0);
}
`;

export const FRAG_TRANS_SEGMENTS = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
${BEAM_GLSL}
uniform float uCoarseN;
uniform sampler2D uHits0;
uniform sampler2D uHits1;
uniform sampler2D uHits2;
in vec2 vUv;
// (dB ida y vuelta del segmento, negativo en el aire; camino de más en una luz líquida, decisión 86; es hueso; tipo de
// etiqueta: gas (0 no, 1 pulmón, 2 otro, 3 cortina) + 4·tejido)
out vec4 oSeg;
// pérdida del espejo; una persona puede cambiarla donde su pulmón no toca el diafragma (personShader.ts)
float mirrorDb(vec3 m) { return ${glslFloat(MIRROR_DB)}; }
void main() {
  int line = int(gl_FragCoord.x);
  int s = int(gl_FragCoord.y);
  vec4 h0 = texelFetch(uHits0, ivec2(line, 0), 0);
  vec4 h1 = texelFetch(uHits1, ivec2(line, 0), 0);
  vec4 h2 = texelFetch(uHits2, ivec2(line, 0), 0);
  // último segmento del pulmón de la cortina (A0, decisión 61)
  float curtainLast = floor(h2.w / 4.0) - 1.0;
  vec3 dir0 = lineDir(lineTheta(vUv.x));
  float step = uDepth / uCoarseN;
  float r = (float(s) + 0.5) * step;
  vec3 origin = pointOnLine(dir0, 0.0);
  // tras el espejo, el camino sigue la dirección reflejada desde el punto de impacto
  bool reflected = h0.x >= 0.0 && float(s) > h0.x;
  vec3 p = reflected ? origin + dir0 * h1.w + h1.xyz * (r - h1.w) : origin + dir0 * r;
  Cls c = classify(toMaterial(p));
  float flag = tissueFlag(c.tissue);
  float db;
  if (float(s) == h0.x) db = mirrorDb(toMaterial(p));              // el espejo, y sigue
  else if (flag > 0.5 && flag < 1.5) db = 60.0 * step / 10.0;      // gas (o aire tras la piel)
  else db = 2.0 * tissueAlpha(c.tissue) * (step / 10.0);
  // .w: marca de gas para el prefijo dirigido (decisión 58), como A0: 1 pulmón, 2 otro gas, 3 cortina (61)
  float lung = !reflected && float(s) <= curtainLast ? ${glslFloat(CURTAIN_GAS_KIND)} : 1.0;
  float gas = flag > 0.5 && flag < 1.5 ? (c.tissue == T_LUNG ? lung : 2.0) : 0.0;
  oSeg = vec4(c.tissue == T_AIR ? -db : db, ${lumenExcessGlsl('c.tissue')} * step, flag > 1.5 ? 1.0 : 0.0, gas + ${SEGMENT_TAG_STRIDE}.0 * float(c.tissue));
}
`;

/**
 * A2 de una mirada (decisión 58). La mirada 0 es la suma de siempre; el programa dirigido calcula además, en
 * `o2`/`o3`, el prefijo de la mirada del cuadro a lo largo de su camino (`steeredPrefix`). La mirada 0 se
 * calcula en todos los cuadros: el programa dirigido de B lee la dirección reflejada del espejo de A o1 y
 * `readTransmission` lee la mirada 0 tras cualquier cuadro.
 */
function transPrefixShader(look: Look): string {
  return /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${BEAM_GLSL}
uniform float uCoarseN;
uniform sampler2D uSeg;
uniform vec4 uTissueDopplerRatio4[${TISSUE_VEC4}];
float tissueDopplerRatio(int t) { return uTissueDopplerRatio4[t / 4][t % 4]; }
uniform sampler2D uHits0;
uniform sampler2D uHits1;
in vec2 vUv;
layout(location = 0) out vec4 o0; // (dB ida y vuelta de un rayo, gasHit, boneHit, mirrorHit)
layout(location = 1) out vec4 o1; // (Ψ̃ de la refracción en las luces y su pendiente, decisión 86; dB del hueso, pérdida Doppler total)
${steeredOnly(look, STEERED_PREFIX_DECL_GLSL)}void main() {
  int line = int(gl_FragCoord.x);
  int k = int(gl_FragCoord.y);
  float step = uDepth / uCoarseN;
  float attenDb = 0.0, psi = 0.0, pa = 0.0, boneDb = 0.0, dopplerDb = 0.0;
  vec4 h0 = texelFetch(uHits0, ivec2(line, 0), 0);
  bool throughLung = h0.x >= 0.0 && h0.x <= float(k);
  bool entered = false;
  bool boneEntered = false;
  for (int s = 0; s < 512; s++) {
    if (s > k) break;
    vec4 g = texelFetch(uSeg, ivec2(line, s), 0);
    if (g.x < 0.0 && !entered) continue;
    entered = true;
    if (g.z > 0.5 && !boneEntered) { attenDb += ${glslFloat(BONE_ENTRY_DB)}; boneDb += ${glslFloat(BONE_ENTRY_DB)}; dopplerDb += ${glslFloat(BONE_ENTRY_DB)}; boneEntered = true; }
    attenDb += abs(g.x);
    float gas = mod(g.w, ${SEGMENT_TAG_STRIDE}.0);
    throughLung = throughLung || gas == 1.0 || gas > 2.5; // pulmón de paso o de la cortina
    int tissue = int(floor(g.w / ${SEGMENT_TAG_STRIDE}.0));
    bool fixedLoss = gas > 0.5 || float(s) == h0.x;
    dopplerDb += abs(g.x) * (fixedLoss ? 1.0 : tissueDopplerRatio(tissue));
    // lo que cuesta el hueso (decisión 88): la pasada A saca de él la parte del haz que una costilla tapa
    if (g.z > 0.5) boneDb += abs(g.x);
    // Ψ̃ de la refracción en las luces y su pendiente (decisión 86, refractionPsi): Σe·(k − s)/(R + r) y Σ_{s<k} e/(R + r),
    // términos ≥ 0 sin cancelación
    float e = g.y / (uCurvR + (float(s) + 0.5) * step);
    psi += e * float(k - s);
    if (s < k) pa += e;
  }
  vec4 h1 = texelFetch(uHits1, ivec2(line, 0), 0);
  float kf = float(k);
  // Espejo desde la fila que contiene su r exacta menos el alcance del eco pleural: la pasada B refleja
  // solo r > mirrorHit y centra ahí el eco (decisión 57). Las A-lines, a múltiplos de la pleura exacta.
  float mirrorHit = h0.x >= 0.0 && h1.w < (kf + 1.0) * step + ${IFACE_REACH_MM.toFixed(4)} ? h1.w : -1.0;
  // El gas sin espejo, desde las filas al alcance de su eco, como el espejo (decisión 573): la pasada B dibuja su cara desde antes;
  // publicado solo desde su fila, el pulso salía cortado en el borde de la fila
  float gasHit = h0.y >= 0.0 && h0.y <= kf + (h0.y == h0.x ? 0.0 : ceil(${IFACE_REACH_MM.toFixed(4)} / step + 0.5)) ? (h0.y == h0.x ? h1.w : (h0.y + 0.5) * step) : -1.0;
  float boneHit = h0.z >= 0.0 && h0.z <= kf ? (h0.z + 0.5) * step : -1.0;
  o0 = vec4(attenDb, gasHit, boneHit, mirrorHit);
  // la dirección (la reflejada tras el espejo) y el tipo de gas los pone la pasada A desde A0 (decisión 86)
  if (throughLung) dopplerDb += ${glslFloat(LUNG_DOPPLER_ENTRY_DB)};
  o1 = vec4(step * psi, pa, boneDb, dopplerDb);
${steeredOnly(look, STEERED_PREFIX_MAIN_GLSL)}}
`;
}

/** Declaraciones que A2 añade en su programa dirigido (decisión 58). */
const STEERED_PREFIX_DECL_GLSL = /* glsl */ `${STEER_GLSL}
// Mirada dirigida del cuadro (decisión 58), a lo largo de su camino: (dB, sGas, sBone, sMirror) y
// (tipo de gas, línea del espejo, Ψ̃ del camino y su pendiente: decisión 86); −1 sin impacto
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
${STEERING_GLSL}
${STEERED_PREFIX_GLSL}
`;

/** Final del main de A2 en su programa dirigido: el prefijo de la mirada del cuadro. */
const STEERED_PREFIX_MAIN_GLSL = /* glsl */ `  vec4 extra;
  o2 = steeredPrefix(line, k, extra);
  o3 = extra;
`;

/** A2 de la mirada 0: el de antes de la composición, sin nada de la dirigida (decisión 58). @twin prefijo-a2 */
export const FRAG_TRANS_PREFIX = transPrefixShader('look0');
/** A2 de las miradas ±θ: la mirada 0 y, en `o2`/`o3`, el prefijo de la mirada del cuadro. */
export const FRAG_TRANS_PREFIX_STEERED = transPrefixShader('steered');

/**
 * A de una mirada (decisión 58). La mirada 0 es la penumbra de siempre (`o0`–`o2`); el programa dirigido
 * calcula además, en `o3`, la de la mirada del cuadro sobre los caminos dirigidos vecinos
 * (`steeredApertureTransmission`, con las distancias a lo largo del camino), con el primer gas, y el tipo
 * de gas y la línea del espejo juntos en .z (enteros pequeños, exactos en float32: la pasada B los separa).
 */
function transmissionShader(look: Look): string {
  return /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${BEAM_GLSL}
uniform float uCoarseN;
uniform sampler2D uPre0;
uniform sampler2D uPre1;
uniform sampler2D uHits0;
uniform sampler2D uHits1;
uniform vec4 uAperture; // D de emisión (mm), D de recepción máxima (mm), F# de recepción mínimo, cRx de la refracción
uniform vec4 uRefr;     // refracción (decisión 86): foco (mm), escala de la emisión, cTx, difracción
uniform vec2 uRefrK;    // bajada de la frecuencia de la emisión y de la recepción (1/mm)
in vec2 vUv;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
${APERTURE_GLSL}${REFRACTION_GLSL}
${steeredOnly(look, STEERED_TRANSMISSION_DECL_GLSL)}void main() {
  int line = int(gl_FragCoord.x);
  int k = int(gl_FragCoord.y);
  vec4 c0 = texelFetch(uPre0, ivec2(line, k), 0);
  float step = uDepth / uCoarseN;
  float r = (float(k) + 0.5) * step;
  float single = pow(10.0, -c0.x / 20.0);
  // la penumbra de la apertura (decisión 54) y la refracción en las luces (decisión 86): del haz de la imagen, no del
  // rayo único del color y del PW
  float spec;
  float Tap = apertureTransmission(line, k, r, step, single, spec);
  float T = Tap * refractionGain(uPre1, 0, 1, line, k, r);
  o0 = vec4(T, c0.yzw);
  // la dirección de la línea, la reflejada desde la fila que publica el espejo (A2 o0.w), y el tipo de gas de A0
  vec3 dir = c0.w >= 0.0 ? texelFetch(uHits1, ivec2(line, 0), 0).xyz : lineDir(lineTheta(vUv.x));
  o1 = vec4(dir, c0.y >= 0.0 ? texelFetch(uHits0, ivec2(line, 0), 0).w : 0.0);
  // la fracción del haz que llega a r pese a los huesos (decisión 88): la transmisión con apertura (sin la refracción de
  // las luces, que desvía la energía y no la quita) frente a la del rayo sin lo que cobra el hueso (A2 o1.z), en dB (tras
  // el gas el rayo baja de 1e-38); 1 lejos de todo hueso. La pasada D apaga con ella los lóbulos laterales de una línea
  // que una costilla tapa, como los de una línea sin contacto (decisión 76). En .w, la transmisión de los ecos especulares
  // de la mirada (la de sus pares en la apertura, decisión 91); en .x, el rayo único del color y del PW
  float noBone = pow(10.0, -(c0.x - texelFetch(uPre1, ivec2(line, k), 0).z) / 20.0);
  o2 = vec4(single, 0.0, clamp(Tap / max(noBone, 1e-30), 0.0, 1.0), spec);
${steeredOnly(look, STEERED_TRANSMISSION_MAIN_GLSL)}}
`;
}

/** Declaraciones que A añade en su programa dirigido (van detrás de `APERTURE_GLSL`: usan AP_SEARCH, `apCones` y `apEcho`). */
const STEERED_TRANSMISSION_DECL_GLSL = /* glsl */ `uniform sampler2D uPreSteer;  // A2 o2: prefijo de la mirada dirigida del cuadro (decisión 58)
uniform sampler2D uPreSteerX; // A2 o3: (tipo de gas, línea del espejo, Ψ̃, pendiente de Ψ̃) de esa mirada
${STEER_GLSL}
layout(location = 3) out vec4 o3;
${STEERING_GLSL}
${STEERED_APERTURE_GLSL}
`;

/** Final del main de A en su programa dirigido: la penumbra de la mirada del cuadro. */
const STEERED_TRANSMISSION_MAIN_GLSL = /* glsl */ `  vec4 ps = texelFetch(uPreSteer, ivec2(line, k), 0);
  vec4 px = texelFetch(uPreSteerX, ivec2(line, k), 0);
  float s = alongLineMm(uCurvR + r, uSteer.y, uSteer.z);
  float singleK = pow(10.0, -ps.x / 20.0);
  float specK;
  float TkAp = steeredApertureTransmission(line, k, s, singleK, specK);
  float Tk = TkAp * refractionGain(uPreSteerX, 2, 3, line, k, r);
  // el rayo único de la mirada: la pasada B acota con él la transmisión sin la lámina de la cortina (decisión 61); y,
  // como en la mirada 0, la fracción de su haz que sobrevive a los huesos, frente al rayo de la mirada 0 sin ellos (el
  // camino dirigido cruza los mismos tejidos blandos, decisión 88), y la de sus especulares (decisión 91): D y B leen las
  // de la mirada del cuadro en o2.z y o2.w
  o2.y = singleK;
  o2.zw = vec2(clamp(TkAp / max(noBone, 1e-30), 0.0, 1.0), specK);
  o3 = vec4(Tk, ps.y, px.x + 4.0 * (px.y + 1.0), ps.w);
`;

/** A de la mirada 0: el de antes de la composición, sin nada de la dirigida (decisión 58). */
export const FRAG_TRANSMISSION = transmissionShader('look0');
/** A de las miradas ±θ: la mirada 0 y, en `o3`, la penumbra de la mirada del cuadro. */
export const FRAG_TRANSMISSION_STEERED = transmissionShader('steered');

/**
 * Rama dirigida de la pasada B (composición espacial, decisión 58): la muestra P (línea j, fila r) de la
 * rejilla común, formada por la línea dirigida que pasa por ella, la del elemento φ_k = α − θ + β(ρ)
 * (`steering.ts`). Lo que cambia respecto a la mirada 0:
 *  - el moteado: los mismos dispersores con la fase de la mirada por nodo (`speckleFieldPh`), así que se
 *    decorrela de la mirada 0 según la ley de la PSF, sin ningún filtro (§23); grumos y heterogeneidad son
 *    del material y comunes a todas las miradas;
 *  - la transmisión: la del camino dirigido con su penumbra (A o3) y el acoplamiento del elemento φ_k;
 *  - el eco de interfaz, con la incidencia de esta mirada (dirección φ_k + θ = α + β);
 *  - la reverberación, a múltiplos del primer gas de la mirada a lo largo de su camino, y la cola sucia y
 *    el transitorio, anclados a (línea dirigida, distancia del camino) con la sal de la mirada: cada
 *    mirada es otro disparo y no comparte artefactos;
 *  - tras el espejo diafragmático: el camino sigue su propio reflejado en la normal de la pleura de la línea
 *    cuyo espejo cruza (decisión 91), desde su propio cruce, con la fase del potencial directo (aproximaciones
 *    declaradas); la pleura dibuja su eco con el coseno de esta mirada;
 *  - la pleura parietal y la cortina (decisión 61), con el mismo modelo que la mirada 0 a lo largo del camino
 *    dirigido: su cruce sD es el de la línea que el camino corta a la profundidad de la pleura (punto fijo
 *    sobre A0 h2), la serie remuestrea la pared en el propio camino con la fase de la mirada y el
 *    deslizamiento lleva la sal de la mirada.
 * Fuera del arreglo la mirada no existe (K la pesa 0), pero se forma hasta el alcance del núcleo lateral de
 * D (±2,5σ, el mismo cálculo): si no, D mezclaría ceros en las muestras con peso junto al borde.
 * Va solo en el programa dirigido de B (`FRAG_RAWFIELD_STEERED`), cuyo main es `steeredField()`; el de la
 * mirada 0 no la lleva. Gemelo de la geometría (punto, dirección, pleura, reverberación, anclas, alcance,
 * cortina): `steeredSample` (`steering.ts`); `steeredSample.test.ts` fija estas líneas.
 * @twin miradas-direccion
 */
// Generate both look variants from one compactable source body.
function fieldForGlsl(phased = false): string {
  const base = phased ? 'fieldForPhBase' : 'fieldForBase';
  const field = phased ? 'fieldForPh' : 'fieldFor';
  const speckle = phased ? 'speckleFieldPh' : 'speckleField';
  const parameters = phased ? 'float ph0, vec3 g, vec3 b0, ' : 'vec3 dir, ';
  const arguments_ = phased ? 'ph0, g, b0, ' : 'dir, ';
  const phase = phased ? 'ph0, g, ' : '';
  const direction = phased ? 'normalize(b0 + g / lookK2)' : 'dir';
  return /* glsl */ `vec2 ${base}(vec3 m, float se, int tissue, ${parameters}Warp w) {
  vec2 f = ${speckle}(m, uLattice, se, float(tissue) * TISSUE_SALT_STEP, ${phase}strongScatter(tissue));
  float het = 1.0;
  // Heterogeneidad lenta y continua del parénquima (desviación 1,15 dB a ~1,6 ciclos/cm) [EXTRAPOLACIÓN PROPIA]
  if (tissue == T_LIVER || tissue == T_MUSCLE || tissue == T_BOWEL || tissue == T_RENAL_CORTEX || tissue == T_PSOAS || tissue == T_QUADRATUS) het = hetGain(m);
  // Textura de la pared (decisión 62, wallTexture.ts): septos de la grasa y estrías del músculo, anclados al
  // material; dir, la dirección del haz de la mirada 0 en el punto del mundo (la radial desde el centro de
  // curvatura) y w, la jacobiana de la compresión de la sonda (decisión 63) que lleva la lámina al mundo
  if (tissue == T_FAT || tissue == T_MUSCLE) het *= wallTexture(m, tissue, ${direction}, w);
  // el resto del abdomen: asas y grasa mesentérica (decisión 74, restTexture.ts)
  if (tissue == T_BOWEL) het *= restTexture(m);
  // tríadas portales finas del hígado (decisión 78, portalTriads.ts), con el brillo de su vaina según la incidencia del
  // haz (decisión 89: en parte especular)
  if (tissue == T_LIVER && uAbdominalAtlasEnabled == 0) het *= portalTriad(m, ${direction});
  return f * tissueBack(tissue) * het;
}
// Con los septos de los fascículos del psoas y del cuadrado lumbar (decisión 81, retroTexture.ts): la muestra del medio
// y sus planos de elevación. La pared que copia la serie de la pleura (wallField, en un bucle) usa ${base}: allí no
// hay músculos retroperitoneales y el JIT de SwiftShader se dispara con código pesado en un bucle
vec2 ${field}(vec3 m, float se, int tissue, ${parameters}Warp w) {
  // el corazón segmentado lleva el grano pegado a la pared que se mueve, con sus fibras (decisión 545): m pasa a su reposo
  float gain = heartLook(m, tissue, ${direction});
  if (tissue == T_GASTRIC_CONTENTS) gain *= gastricSuspension(m, uLattice);
  return ${base}(m, se, tissue, ${arguments_}w) * retroTexture(m, tissue, ${direction}, w) * gain;
}`;
}

function steeredFieldGlsl(mediumBody?: string, cached = false): string {
  return /* glsl */ `
${SPECKLE_LOOK_GLSL}
${STEERING_GLSL}
const int PLEURA_STEER_ITERATIONS = ${PLEURA_STEER_ITERATIONS};
const float PLEURA_STEER_GUESS_MM = ${glslFloat(PLEURA_STEER_GUESS_MM)};
// Número de onda de ida y vuelta con que steeredField forma la fase de la mirada de la muestra (k2 a la frecuencia del
// eco, decisión 84): g = lookK2·(b_k − b_0), así que la dirección de la mirada es b_0 + g/lookK2
float lookK2;
// Campo de los planos con la fase de la mirada por nodo (speckleField.ts, variantes …Ph); b0, la dirección de la
// mirada 0 en el punto del mundo (la radial desde el centro de curvatura); w, la jacobiana de la compresión
${fieldForGlsl(true)}
// h2 de A0 de la línea cuyo cruce de la pleura está en el camino de φ_k (punto fijo) y sD, su distancia en él
vec4 steeredPleura(float phiK, float a, int line0, out float sD) {
  vec4 h = texelFetch(uHits2, ivec2(line0, 0), 0);
  float dg = h.x >= 0.0 ? h.x : PLEURA_STEER_GUESS_MM;
  for (int it = 0; it < PLEURA_STEER_ITERATIONS; it++) {
    float al = phiK + uSteer.x - steerBeta(uCurvR + dg, a);
    int l = clamp(int(floor((al + uHalfSector) / (2.0 * uHalfSector) * uLinesF)), 0, int(uLinesF) - 1);
    h = texelFetch(uHits2, ivec2(l, 0), 0);
    if (h.x >= 0.0) dg = h.x;
  }
  sD = h.x >= 0.0 ? alongLineMm(uCurvR + h.x, a, uSteer.z) : -1.0;
  return h;
}
// A o3 (sin acoplamiento) en el punto del camino a la distancia x y, con ray, a lo sumo la del rayo central del camino
// (A o2.y: la de la pleura de la cortina y sus especulares, decisiones 61 y 88)
float steeredT(float phiK, float a, float x, bool ray) {
  float rho = sqrt(uCurvR * uCurvR + x * x + 2.0 * x * uSteer.z);
  float al = phiK + uSteer.x - steerBeta(rho, a);
  vec2 uv = vec2((al + uHalfSector) / (2.0 * uHalfSector), (rho - uCurvR) / uDepth);
  float t = texture(uTrans3, uv).x;
  return ray ? min(t, texture(uTrans2, uv).y) : t;
}
// mediumField y wallField con la fase de la mirada por nodo
vec2 mediumFieldPh(vec3 p, vec3 dir, float r, float se, bool withCurtain, float ph0, vec3 g, out float spec) {
${mediumBody ?? mediumFieldGlsl(cached, true)}
}
vec2 wallFieldPh(vec3 p, vec3 dir, float se, float ph0, vec3 g, Warp w) {
${wallFieldBodyGlsl(true)}
}
vec2 steeredField() {
  float alpha = lineTheta(vUv.x);
  float r = vUv.y * uDepth;
  float rho = uCurvR + r;
  float a = uSteer.y;
  float phiK = steeredElement(alpha, rho, uSteer.x, a);
  float lineSpacing = rho * (2.0 * uHalfSector / (uLinesF - 1.0));
  float reach = ceil(2.5 * max(0.35, lateralSigmaMm(r) / lineSpacing));
  if ((abs(phiK) - uHalfSector) / (2.0 * uHalfSector / uLinesF) > 0.5 + reach) return vec2(0.0);
  float s = alongLineMm(rho, a, uSteer.z);          // distancia a lo largo del camino dirigido
  float k2 = uSteer.w * echoFrequency(r);           // la fase de la mirada a la frecuencia del eco (decisión 84)
  lookK2 = k2;
  float uK = (phiK + uHalfSector) / (2.0 * uHalfSector);
  vec3 dirK = lineDir(alpha + steerBeta(rho, a));   // = lineDir(φ_k + θ): el camino es recto
  ivec2 ts = textureSize(uTrans3, 0);
  ivec2 tc = ivec2(min(floor(vUv * vec2(ts)), vec2(ts) - 1.0));
  vec4 t3 = texelFetch(uTrans3, tc, 0);
  float coupling = texture(uCoupling, vec2(uK, 0.5)).r;
  float sGas = t3.y;
  float sMirror = t3.w;
  float code = floor(t3.z / 4.0);                   // línea del espejo + 1
  float gasKind = t3.z - 4.0 * code;
  vec3 dir = dirK;
  vec3 dRefl = dirK;
  vec3 dMirror = dirK;
  if (sMirror >= 0.0) {
    int ml = clamp(int(code) - 1, 0, ts.x - 1);
    // dirección reflejada de la línea del espejo: A2 la publica en todas las filas desde su alcance
    dRefl = normalize(texelFetch(uTrans1, ivec2(ml, ts.y - 1), 0).xyz);
    dMirror = lineDir(lineTheta((float(ml) + 0.5) / uLinesF));
  }
  // la del propio camino: dirK reflejada en la normal de la pleura, que sale de la de la línea del espejo (dR − d0 ∥ n).
  // Con la de esa línea para todos los caminos que la cruzan, el giro del haz de una línea a otra no llegaba a lo
  // reflejado y el mapa de la imagen al tejido se degeneraba en una dirección: el peine (decisión 91)
  vec3 dn = dRefl - dMirror;
  float ln = length(dn);
  vec3 dReflK = ln > 1e-6 ? reflect(dirK, dn / ln) : dirK;
  vec3 p;
  if (sMirror >= 0.0 && s > sMirror) {
    dir = dReflK;
    p = uCurvC + uCurvR * lineDir(phiK) + dirK * sMirror + dir * (s - sMirror);
  } else {
    p = pointOnLine(lineDir(alpha), r);
  }
  // Pleura parietal y cortina (decisión 61) a lo largo del camino dirigido, con su propio cruce sD
  vec3 elem = uCurvC + uCurvR * lineDir(phiK);
  float sD;
  vec4 h2 = steeredPleura(phiK, a, tc.x, sD);
  float fAir = sD > 0.0 ? curtainAirFraction(h2.y, h2.x, dirK) : 0.0;
  bool curtain = fAir >= CURTAIN_MIN_AIR;
  bool under = curtain && s > sD;
  float sCap = alongLineMm(uCurvR + pleuraCapMm(max(h2.x, 0.0), uDepth / float(ts.y)), a, uSteer.z);
  float tD = curtain ? steeredT(phiK, a, sCap, true) : 0.0;
  vec3 pD = elem + dirK * max(sD, 0.0);
  // la incidencia de la pleura en el mundo: su normal material por la jacobiana de la compresión (decisión 63)
  Warp wD = noWarp();
  if (curtain) wD = warpAt(pD);
  float cosI = curtain ? abs(dot(normalize(warpNormal(wD, torsoNormal(toMaterial(pD)))), dirK)) : 1.0;
  float chi = pleuraCoherence(cosI);
  float G = pleuraRoundTrip(tD, chi);
  vec3 ser = under ? pleuraSeriesDepths(s, sD) : vec3(0.0);
  float gn = seriesPow(G, ser.x);
  bool series = under && gn * tD * PLEURA_WALL_FIELD_BOUND * coupling > PLEURA_SERIES_FLOOR;
  float wTissue = under ? 1.0 - fAir : 1.0;
  // El tejido de la imagen fuera de bucles y la pared de las series en un bucle barato, como la mirada 0, cada
  // muestra con la fase de la mirada en su punto (σe de la rejilla común: s − r ≤ 0,5 mm)
  vec2 tissue = vec2(0.0);
  float spec = 0.0;
  if (wTissue >= CURTAIN_MIN_AIR) {
    vec2 gr = lookPhaseGrad(rho, alpha, a, k2);
    tissue = mediumFieldPh(p, dir, s, elevSigma(r), !under, lookPhase(rho, alpha, a, k2), gr.x * uLateral + gr.y * uAxial, spec);
  }
  vec2 air = vec2(0.0);
  int nWall = series ? 2 : 0;
  for (int j = 1; j <= nWall; j++) {
    float d = j == 1 ? ser.y : ser.z;
    float rhoJ = sqrt(uCurvR * uCurvR + d * d + 2.0 * d * uSteer.z);
    float alJ = phiK + uSteer.x - steerBeta(rhoJ, a);
    vec2 gr = lookPhaseGrad(rhoJ, alJ, a, k2);
    vec2 f = wallFieldPh(elem + dirK * d, dirK, elevSigma(rhoJ - uCurvR), lookPhase(rhoJ, alJ, a, k2), gr.x * uLateral + gr.y * uAxial, wD);
    float td = steeredT(phiK, a, min(d, sCap), false);
    air += f * (j == 1 ? (ser.x + 1.0) * PLEURA_RP * PLEURA_RP * chi * chi * tD * tD / max(td, 1e-6) * gn : (ser.x + 2.0) * td * G * gn);
  }
  vec2 out2 = vec2(0.0);
  if (wTissue >= CURTAIN_MIN_AIR) {
    if (sMirror >= 0.0) spec += pleuraEcho(s - sMirror, dirK, dReflK, s);
    float dr = uDepth / 1024.0;
    float gain = pow(10.0, h2.z / 20.0);
    // la transmisión de la mirada 0 (arriba): el moteado y la difusa con la de la apertura; los especulares, a lo sumo
    // la de sus pares en la apertura del camino (decisiones 88 y 91); la cortina, con el rayo central del camino
    float tAp = transLerp(uTrans3, 0, tc.x, r);
    float tRay = transLerp(uTrans2, 1, tc.x, r);
    float tSpec = transLerp(uTrans2, 3, tc.x, r);
    float T, Ts;
    if (curtain && under) {
      T = min(min(tAp, tRay) * gain, tD);
      Ts = T;
    } else if (curtain && s > sCap) {
      // pasado el tope de la pleura (decisión 61), la del tope del camino
      T = steeredT(phiK, a, sCap, false);
      Ts = steeredT(phiK, a, sCap, true);
    } else {
      T = tAp;
      Ts = min(tAp, curtain ? tRay : tSpec);
    }
    // la cara del gas intestinal a lo largo del camino (decisión 325), como en la mirada 0
    bool bowel = sGas > 0.0 && gasKind > 1.5 && s > sGas - 2.0 * uDepth / float(ts.y);
    // (en el punto del gas del camino: tras un espejo más hondo, p y dir ya son los reflejados — decisión 573)
    vec3 g = bowel ? bowelGas(elem + dirK * sGas, uDepth / float(ts.y)) : vec3(0.0);
    if (bowel) spec += g.y * interfaceProfileEcho(IF_PLEURA, 1.0, 1.0, s - sGas + g.x);
    tissue = (tissue * T + vec2(spec * Ts, 0.0)) * coupling;
    if (sGas > 0.0 && s > sGas) {
      // transmisión del camino hasta su gas: la de la mirada en el punto de la rejilla por el que pasa
      float sg = max(sGas - dr, 0.0);
      float rhoG = sqrt(uCurvR * uCurvR + sg * sg + 2.0 * sg * uSteer.z);
      float alphaG = phiK + uSteer.x - steerBeta(rhoG, a);
      float Tg = texture(uTrans3, vec2((alphaG + uHalfSector) / (2.0 * uHalfSector), (rhoG - uCurvR) / uDepth)).x * coupling;
      vec2 uvG = vec2((alphaG + uHalfSector) / (2.0 * uHalfSector), (rhoG - uCurvR) / uDepth);
      if (curtain && sGas > sD) Tg = min(min(Tg, texture(uTrans2, uvG).y * coupling) * gain, tD * coupling);
      float amp = 0.0;
      for (int k = 2; k <= 4; k++) {
        // La dispersión en D se multiplica por k. Conservar el área de la amplitud coherente antes de C (628).
        float widthMm = g.z < 0.0 ? float(k) * IFACE_SIGMA_H : 1.2;
        float z = (s - float(k) * (sGas - (g.z < 0.0 ? g.x : 0.0))) / widthMm;
        amp += pow(0.5, float(k - 1)) * pow(Tg, float(k)) * exp(-0.5 * z * z) * (1.2 / widthMm);
      }
      tissue += vec2(amp * 0.9, 0.0);
      if (gasKind > 1.5)
        tissue += scattererField(g.z < 0.0 ? pleuralGrain(elem + dirK * (sGas - g.x), dirK, s - sGas + g.x) : vec3(uK * 190.0, s * 0.9, 0.0), g.z < 0.0 ? 1.0 : 0.6, uSeed + 3.0 + uLookSalt) * bowelGasTail(g.z, s - sGas, sGas) * Tg * exp(-(s - sGas) / ${glslFloat(GAS_FACE.tailEfoldMm)});
    }
    out2 = tissue * wTissue;
  }
  if (curtain) {
    // el pulmón con la incidencia de esta mirada; el deslizamiento con su sal (cada mirada, otro disparo)
    float k = aLineOrder(s, sD);
    air += vec2(seriesPow(G, k - 1.0) * tD * interfaceProfileEcho(IF_PLEURA_WALL, cosI, 1.0, k * sD - s), 0.0);
    if (under && slidingAmplitude(s - sD) * tD * coupling > PLEURA_SERIES_FLOOR) air += slidingField(pD, s - sD, uLookSalt) * tD;
    out2 += air * (fAir * coupling);
  }
  // la acumulación del armónico (decisión 77) y la ganancia focal (decisión 84) son del eco del tejido, no del
  // transitorio (el ruido del receptor lo suma la pasada D tras la PSF lateral: decisión 89)
  out2 *= harmonicNearGain(s) * focalGain(s);
  if (s < TRANSIENT_SKIP_MM)
    out2 += scattererField(vec3(uK * 190.0, s * 3.0, 1.0), 0.8, uSeed + 7.0 + uLookSalt) * TRANSIENT_AMPLITUDE * uTransientGain * exp(-s / TRANSIENT_DECAY_MM) * coupling;
  return out2;
}
`;
}
/** Lado GLSL de un par TS/GLSL (`tools/twins/registry.ts`). @twin miradas-direccion */
export const STEERED_FIELD_GLSL = steeredFieldGlsl();

/**
 * Pasada B: campo complejo crudo por muestra de haz — dispersores persistentes
 * en coordenadas materiales integrados en elevación, eco de interfaz coherente en
 * el cruce exacto (decisión 57), reverberación/A-lines tras gas, cola sucia del gas
 * intestinal y, bajo la pleura parietal de la cortina, la línea pleural, la serie de reverberaciones de
 * la pared, el deslizamiento y el borde blando (decisión 61, `pleura.ts`). Dos programas de la misma fuente (decisión 58): el de la mirada 0 (`FRAG_RAWFIELD`, el de
 * siempre) y el de las miradas ±θ (`FRAG_RAWFIELD_STEERED`: la muestra de la rejilla común formada por la
 * línea dirigida que pasa por ella, `steeredField`). Comparten todo salvo sus entradas y su `main`.
 */
// Staged Atlas B reuses the same main/beam geometry in every pass. Only the medium body
// and outputs vary; the driver removes the unused oField work in class/echo passes.
// Each look retains three classifier source copies in total: center, capsule exterior, elevation.
const RAW_CLASS_CACHE_GLSL = /* glsl */ `
uniform sampler2D uRawClass0;
uniform sampler2D uRawClass1;
uniform sampler2D uRawClass2;
uniform sampler2D uRawEcho;
uniform sampler2D uRawElevation;
uniform float uElevationSide;
// Cada lado guarda su tejido y, en la fracción, la distancia de ese plano al borde de su tejido (decisión 415).
ivec2 rawElevation(out vec2 bd) {
  ivec2 q=ivec2(gl_FragCoord.xy), d=ivec2(textureSize(uRawClass0,0).x,0);
  vec2 v=vec2(texelFetch(uRawElevation,q,0).r,texelFetch(uRawElevation,q+d,0).r);
  bd=fract(v)*${glslFloat(ELEV_BD_SCALE_MM)};
  return ivec2(v);
}
Cls rawClass() {
  ivec2 q=ivec2(gl_FragCoord.xy);
  q.x %= textureSize(uRawClass0,0).x;
  vec4 a=texelFetch(uRawClass0,q,0),b=texelFetch(uRawClass1,q,0),d=texelFetch(uRawClass2,q,0);
  Cls c;
  c.tissue=int(a.x);c.bd=a.y;c.iface=int(a.z);c.ifd=a.w;c.n=b.xyz;c.kc=b.w;c.tangent=d.xyz;
  // Flow-only fields are not consumed by the medium or interface echo.
  c.vessel=-1;c.rho=0.0;c.uRef=0.0;c.rRef=0.0;c.profN=0.0;c.tgap=1e3;c.shell=1e3;
  return c;
}`;
const ELEVATION_TISSUES_GLSL = /* glsl */ `
// Plano lateral en elevación: si el plano central está lejos de toda interfaz
// (bd > desplazamiento), el tejido es el mismo y se ahorra la clasificación. Bajo la pleura de la
// cortina (decisión 61) el tejido es el de detrás de la lámina de pulmón (withCurtain = false). Una sola
// copia del clasificador para los dos planos; el campo se evalúa después, fuera del bucle.
// Clasificar los dos planos en un bucle pequeño comparte una copia del clasificador.
// El campo, sus texturas, warpAt y el eco siguen fuera de bucles (guarda de compilación).
// Con cada tejido lateral va la distancia de ese plano al borde de su tejido (decisión 415), con el mismo empaquetado que la
// pasada de elevación por etapas (tejido + distancia en la fracción): los dos caminos dan el mismo número.
ivec2 elevationTissues(vec3 plus, vec3 minus, float se, Cls center, bool withCurtain, out vec2 sideBd) {
  sideBd = vec2(0.0);
  if (center.bd > se + 0.5) return ivec2(center.tissue);
  ivec2 tissues;
  for (int i = 0; i < 2; i++) {
    vec3 m = i == 0 ? plus : minus;
    Cls s = classifyWith(m, withCurtain);
    float v = float(s.tissue) + min(max(s.bd, 0.0), ${glslFloat(ELEV_BD_MAX_MM)}) / ${glslFloat(ELEV_BD_SCALE_MM)};
    tissues[i] = int(v);
    sideBd[i] = fract(v) * ${glslFloat(ELEV_BD_SCALE_MM)};
  }
  return tissues;
}
`;
type RawFieldStage = 'direct' | 'class' | 'elevation' | 'gradient' | 'echo' | 'cached';
/** Programas de la pasada B; el campo de dispersores de su rebanada tiene su lado TS en `speckleField.ts`. @twin moteado-campo */
function rawFieldShader(look: Look, stage: RawFieldStage = 'direct'): string {
  const mediumBody =
    stage === 'class'
      ? /* glsl */ `
    vec3 m = toMaterial(p);
    Cls c = classifyWith(m, withCurtain);
    // la distancia al borde que deciden los planos laterales cuenta también el tubo vecino (decisión 418)
    countTubes(c, m, se);
    oClass0 = vec4(float(c.tissue), c.bd, float(c.iface), c.ifd);
    oClass1 = vec4(c.n, c.kc);
    oClass2 = vec4(c.tangent, 0.0);
    spec = 0.0;
    return vec2(0.0);`
      : stage === 'elevation'
        ? /* glsl */ `
    Cls c = rawClass();
    vec3 side = uElevationSide > 0.0 ? p + uElev * se : p - uElev * se;
    oElevation = float(c.tissue);
    if (c.bd <= se + 0.5) {
      Cls s = classifyWith(toMaterial(side), withCurtain);
      oElevation = float(s.tissue) + min(max(s.bd, 0.0), ${glslFloat(ELEV_BD_MAX_MM)}) / ${glslFloat(ELEV_BD_SCALE_MM)};
    }
    spec = 0.0;
    return vec2(0.0);`
        : stage === 'gradient'
          ? /* glsl */ `
    Cls c = rawClass();
    // Only split differences consume tiles 1/2; complete gradients use tile 0.
    // Keep faceGradient's branch priority, including the renal faces before diaphragm.
    bool split = c.iface == IF_VERTEBRAL_CORTEX || c.tissue == T_CAPSULE ||
      (c.tissue == T_DIAPHRAGM && c.iface != IF_PERIRENAL &&
       c.iface != IF_RENAL_FASCIA && c.iface != IF_RENAL_CAPSULE);
    oGradient = vec4(0.0);
    spec = 0.0;
    if (uGradientAxis != 0 && !split) return vec2(0.0);
    oGradient = faceGradient(c, toMaterial(p));
    return vec2(0.0);`
          : stage === 'echo'
            ? /* glsl */ `
    vec3 m = toMaterial(p);
    oEcho = interfaceEcho(rawClass(), m, dir, r, se, anatomyWarpAt(p, m), withCurtain);
    spec = 0.0;
    return vec2(0.0);`
            : undefined;
  const output =
    stage === 'class'
      ? `vec2 oField;
layout(location=0) out vec4 oClass0;
layout(location=1) out vec4 oClass1;
layout(location=2) out vec4 oClass2;`
      : stage === 'elevation'
        ? 'vec2 oField; out float oElevation;'
        : stage === 'gradient'
          ? 'vec2 oField; out vec4 oGradient;'
          : stage === 'echo'
            ? 'vec2 oField; out vec2 oEcho;'
            : 'out vec2 oField;';
  const init =
    stage === 'class'
      ? 'oClass0=vec4(0.0);oClass1=vec4(0.0);oClass2=vec4(0.0);'
      : stage === 'elevation'
        ? 'oElevation=0.0;'
        : stage === 'gradient'
          ? 'oGradient=vec4(0.0);'
          : stage === 'echo'
            ? 'oEcho=vec2(0.0);'
            : '';

  return /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${stage === 'gradient' ? anatomyGlsl(true) : ANATOMY_GLSL}
${BEAM_GEOMETRY_GLSL}
${TISSUE_BACK_GLSL}
${look === 'steered' ? STEERED_RAW_INPUTS_GLSL : LOOK0_RAW_INPUTS_GLSL}${TRANSMISSION_LERP_GLSL}
uniform float uSeed;
uniform float uLattice;     // paso de retícula (mm)
// Ancla del medio de dispersores (speckleField.ts): vigente (0) y anterior (1), peso del fundido
uniform vec3 uAnchorE0;
uniform vec3 uAnchorP0;
uniform vec3 uAnchorE1;
uniform vec3 uAnchorP1;
uniform vec2 uAnchorSalt;
uniform float uAnchorW;
// Grumos de dispersores por tejido (decisión 56), de 4 en 4 para no gastar una ranura por tejido
uniform vec4 uTissueClump4[${TISSUE_VEC4}];
${RECEIVER_GLSL}${HARMONIC_GLSL}
in vec2 vUv;
${output}
${stage === 'elevation' || stage === 'gradient' || stage === 'echo' || stage === 'cached' ? RAW_CLASS_CACHE_GLSL : ''}
${ELEV_SIGMA_GLSL}${LATERAL_PSF_GLSL}
${SPECKLE_TISSUE_GLSL}
${WALL_TEXTURE_GLSL}
${REST_TEXTURE_GLSL}
${PORTAL_TRIADS_GLSL}
${RETRO_TEXTURE_GLSL}
${interfaceEchoGlsl(stage === 'echo')}
${WALL_FACE_ECHO_GLSL}
${BOWEL_GAS_GLSL}

// Campo de dispersores con la célula ELEVACIONAL igual al grosor de corte: la
// coordenada material a lo largo del eje del ancla se comprime para que la
// textura se decorrele al inclinar la sonda un grosor de corte, no una célula
// de 0,4 mm (decisión 19, idea tomada de EchoTwin; Chen/Fowlkes/Carson/Rubin 1997).
// El eje y el pivote son un ancla fija, no la normal actual ni el origen del
// mundo: el medio no cambia al girar la sonda (decisión 55, speckleField.ts).
vec2 scattererFieldSlice(vec3 m, float h, float sliceHalfMm, float salt, vec3 e, vec3 pivot, vec3 s) {
  float across = dot(m - pivot, e);
  vec3 q = m - e * (across * (1.0 - h / max(h, 2.0 * sliceHalfMm)));
  return scattererFieldS(q, h, salt, s);
}

// Medio anclado: fuera del fundido, una sola ancla; durante el fundido,
// √w·A + √(1−w)·B con semillas distintas (sigue siendo gaussiano). s: los dispersores fuertes del tejido (decisión 89),
// nodos de la misma retícula, así que se anclan y se funden con ella.
vec2 speckleField(vec3 m, float h, float se, float salt, vec3 s) {
  vec2 fa = scattererFieldSlice(m, h, se, uSeed + salt + uAnchorSalt.x, uAnchorE0, uAnchorP0, s);
  if (uAnchorW >= 1.0) return fa;
  vec2 fb = scattererFieldSlice(m, h, se, uSeed + salt + uAnchorSalt.y, uAnchorE1, uAnchorP1, s);
  return sqrt(uAnchorW) * fa + sqrt(1.0 - uAnchorW) * fb;
}


// Campo de dispersores de un punto material con clasificación conocida. Cada tejido es otra
// población: su propia semilla (el moteado no continúa a través de un borde).
${fieldForGlsl()}

${stage === 'direct' || stage === 'class' ? TUBE_GAP_GLSL : ''}
${stage === 'direct' ? ELEVATION_TISSUES_GLSL : ''}
${pleuraGlsl(mediumBody, stage === 'cached')}
${look === 'steered' ? steeredRawMainGlsl(mediumBody, stage === 'cached', init) : look0RawMainGlsl(init)}`;
}

/** Entradas de B en la mirada 0: A o0 (transmisión e impactos) y A o1 (dirección reflejada, tipo de gas). */
const LOOK0_RAW_INPUTS_GLSL = /* glsl */ `uniform sampler2D uTrans0;
uniform sampler2D uTrans1;`;

/**
 * Entradas de B en una mirada dirigida (decisión 58): A o3 (la transmisión y los impactos del camino
 * dirigido), A o1 (la dirección reflejada de la línea del espejo) y la mirada; no lee A o0.
 */
const STEERED_RAW_INPUTS_GLSL = /* glsl */ `uniform sampler2D uTrans1;
uniform sampler2D uTrans3;  // A o3: la mirada dirigida del cuadro (decisión 58)
${STEER_GLSL}
uniform float uLookSalt;    // sal del transitorio y de la cola de la mirada (compound.ts)`;

/**
 * main de B en la mirada 0: el de antes de la composición salvo en las líneas de la cortina (decisión 61),
 * donde la fracción del haz que da en el pulmón (fAir) dibuja la línea pleural, sus réplicas, la serie de
 * reverberaciones de la pared y el deslizamiento, y el resto ve el tejido de detrás de la lámina de pulmón.
 */
function look0RawMainGlsl(init: string): string {
  return /* glsl */ `
void main() {
${init ? `  ${init}\n` : ''}  float theta = lineTheta(vUv.x);
  vec3 dir0 = lineDir(theta);
  float r = vUv.y * uDepth;
  // Transmisión interpolada en profundidad (transLerp: sin mezclar a través de la entrada en un hueso, decisión 88);
  // impactos y dirección sin interpolar (texelFetch): mezclar entre líneas una profundidad de impacto con «sin
  // impacto» (−1) inventaba impactos a media profundidad.
  ivec2 ts = textureSize(uTrans0, 0);
  ivec2 tc = ivec2(min(floor(vUv * vec2(ts)), vec2(ts) - 1.0));
  vec4 t0 = texelFetch(uTrans0, tc, 0);
  vec4 t1 = texelFetch(uTrans1, tc, 0);
  float coupling = texture(uCoupling, vec2(vUv.x, 0.5)).r;
  float mirrorHit = t0.w;
  vec3 dir = dir0;
  vec3 p;
  if (mirrorHit >= 0.0 && r > mirrorHit) {
    vec3 hp = pointOnLine(dir0, mirrorHit);
    dir = normalize(t1.xyz);
    p = hp + dir * (r - mirrorHit);
  } else {
    p = pointOnLine(dir0, r);
  }
  // Pleura parietal y cortina (decisión 61): cruce D (A0), fracción de aire del haz, transmisión hasta la
  // pleura sin el gas de su fila y, bajo ella, la serie (orden, distancias de la pared copiada)
  vec4 h2 = texelFetch(uHits2, ivec2(tc.x, 0), 0);
  float D = h2.x;
  float fAir = D > 0.0 ? curtainAirFraction(h2.y, D, dir0) : 0.0;
  bool curtain = fAir >= CURTAIN_MIN_AIR;
  bool under = curtain && r > D;
  float rCap = pleuraCapMm(max(D, 0.0), uDepth / float(ts.y));
  // la pleura es especular: a lo sumo la transmisión del rayo central (A o2), que un hueso delante apaga (decisión 88)
  float tD = curtain ? min(texture(uTrans0, vec2(vUv.x, rCap / uDepth)).x, texture(uTrans2, vec2(vUv.x, rCap / uDepth)).x) : 0.0;
  vec3 pD = pointOnLine(dir0, max(D, 0.0));
  // la incidencia de la pleura en el mundo: su normal material por la jacobiana de la compresión (decisión 63)
  Warp wD = noWarp();
  if (curtain) wD = warpAt(pD);
  float cosI = curtain ? abs(dot(normalize(warpNormal(wD, torsoNormal(toMaterial(pD)))), dir0)) : 1.0;
  float chi = pleuraCoherence(cosI);
  float G = pleuraRoundTrip(tD, chi);
  vec3 ser = under ? pleuraSeriesDepths(r, D) : vec3(0.0);
  float gn = seriesPow(G, ser.x);
  bool series = under && gn * tD * PLEURA_WALL_FIELD_BOUND * coupling > PLEURA_SERIES_FLOOR;
  // El tejido: todo sobre la pleura; bajo ella, el de detrás de la cortina con peso 1 − fAir
  float wTissue = under ? 1.0 - fAir : 1.0;
  // El tejido de la imagen, fuera de bucles como antes de la decisión 61 (bajo la pleura, el de detrás de la
  // cortina con peso 1 − fAir); la pared que copian las series espejo y directa, a lo sumo dos muestras baratas
  // en un bucle (wallField: el JIT de SwiftShader se dispara con código pesado dentro de un bucle)
  float spec = 0.0;
  vec2 tissue = wTissue >= CURTAIN_MIN_AIR ? mediumField(p, dir, r, elevSigma(r), !under, spec) : vec2(0.0);
  vec2 air = vec2(0.0);
  int nWall = series ? 2 : 0;
  for (int j = 1; j <= nWall; j++) {
    float d = j == 1 ? ser.y : ser.z;
    vec2 f = wallField(pointOnLine(dir0, d), dir0, elevSigma(d), wD);
    float td = texture(uTrans0, vec2(vUv.x, min(d, rCap) / uDepth)).x;
    air += f * (j == 1 ? (ser.x + 1.0) * PLEURA_RP * PLEURA_RP * chi * chi * tD * tD / max(td, 1e-6) * gn : (ser.x + 2.0) * td * G * gn);
  }
  vec2 out2 = vec2(0.0);
  if (wTissue >= CURTAIN_MIN_AIR) {
    // la pleura del diafragma, desde el cruce exacto del espejo
    if (mirrorHit >= 0.0) spec += pleuraEcho(r - mirrorHit, dir0, normalize(t1.xyz), r);
    float dr = uDepth / 1024.0;
    // cortina: sobre la pleura, sin el gas de su fila; bajo ella, sin el de la lámina (ΔL de la línea), con el
    // rayo único de la línea por tope (el cono de la apertura mezcla líneas con otra lámina) y ≤ la de la pleura.
    // El moteado y la difusa llevan la de la apertura (su penumbra rellena la sombra de una costilla en profundidad);
    // los ecos especulares, a lo sumo la de sus pares en la apertura (A o2.w): el camino de vuelta es el espejo del de ida
    // y, bajo un hueso, uno de los dos lo cruza junto a él (decisión 88); más hondo las facetas de la cara reparten lo
    // reflejado por toda la apertura (decisión 91). En las líneas de la cortina, la del rayo central, con su lámina (61)
    float gain = pow(10.0, h2.z / 20.0);
    float rT = curtain && !under ? min(r, rCap) : r;
    float tAp = transLerp(uTrans0, 0, tc.x, rT);
    float tRay = transLerp(uTrans2, 0, tc.x, rT);
    float tSpec = transLerp(uTrans2, 3, tc.x, rT);
    // (bajo la cortina, el tope ya lleva el rayo central, compensado de la lámina de gas como el de la apertura)
    float T = curtain && under ? min(min(tAp, tRay) * gain, tD) : tAp;
    float Ts = curtain ? (under ? T : min(T, tRay)) : min(T, tSpec);
    // La cara del gas intestinal (decisión 325): irregular, con la R de la pleura, en el segmento de A0 donde empieza
    float gasHit = t0.y;
    bool bowel = gasHit > 0.0 && t1.w > 1.5 && r > gasHit - 2.0 * uDepth / float(ts.y);
    // (en el punto del gas de la línea: tras un espejo más hondo, p y dir ya son los reflejados — decisión 573)
    vec3 g = bowel ? bowelGas(pointOnLine(dir0, gasHit), uDepth / float(ts.y)) : vec3(0.0);
    if (bowel) spec += g.y * interfaceProfileEcho(IF_PLEURA, 1.0, 1.0, r - gasHit + g.x);
    tissue = (tissue * T + vec2(spec * Ts, 0.0)) * coupling;
    // Reverberación tras gas: A-lines a múltiplos de la profundidad del reflector.
    if (gasHit > 0.0 && r > gasHit) {
      // Transmisión de ida y vuelta hasta el reflector: cada eco múltiple la paga k veces
      // y la cola sucia una vez. Sin este factor la TGC los amplificaba hasta el blanco.
      // Las réplicas siguen el brillo y la profundidad exacta de la cara de su línea (g.y, g.x: decisión 575).
      vec2 uvG = vec2(vUv.x, max(gasHit - dr, 0.0) / uDepth);
      float tg = texture(uTrans0, uvG).x;
      float Tg = (curtain && gasHit > D ? min(min(tg, texture(uTrans2, uvG).x) * gain, tD) : tg) * coupling;
      float a = 0.0;
      for (int k = 2; k <= 4; k++) {
        // La dispersión en D se multiplica por k. Conservar el área de la amplitud coherente antes de C (628).
        float widthMm = g.z < 0.0 ? float(k) * IFACE_SIGMA_H : 1.2;
        float z = (r - float(k) * (gasHit - g.x)) / widthMm;
        a += pow(0.5, float(k - 1)) * pow(Tg, float(k)) * exp(-0.5 * z * z) * (1.2 / widthMm);
      }
      tissue += vec2(a * (0.9 + ${glslFloat(GAS_FACE.replicaGain)} * g.y), 0.0);
      if (t1.w > 1.5) {
        // Sombra sucia: anclada al pulmón en la cara sin espejo (630), a línea y profundidad en el resto,
        // con nivel según la cara y su profundidad, apagándose con GAS_FACE.tailEfoldMm (decisión 575) [EXTRAPOLACIÓN PROPIA]
        // con las estrías (colas de cometa) de las líneas que las llevan (decisión 325)
        vec2 tail = scattererField(g.z < 0.0 ? pleuralGrain(pointOnLine(dir0, gasHit - g.x), dir0, r - gasHit + g.x) : vec3(vUv.x * 190.0, r * 0.9, 0.0), g.z < 0.0 ? 1.0 : 0.6, uSeed + 3.0) * bowelGasTail(g.z, r - gasHit, gasHit) * Tg * exp(-(r - gasHit) / ${glslFloat(GAS_FACE.tailEfoldMm)});
        tissue += tail;
      }
    }
    out2 = tissue * wTissue;
  }
  if (curtain) {
    // El pulmón, con peso fAir: línea pleural y réplicas (líneas A), la serie (arriba) y el deslizamiento
    float k = aLineOrder(r, D);
    air += vec2(seriesPow(G, k - 1.0) * tD * interfaceProfileEcho(IF_PLEURA_WALL, cosI, 1.0, k * D - r), 0.0);
    if (under && slidingAmplitude(r - D) * tD * coupling > PLEURA_SERIES_FLOOR) air += slidingField(pD, r - D, 0.0) * tD;
    out2 += air * (fAir * coupling);
  }
  // Campo cercano: transitorio del transductor, anclado a la sonda (línea, r), no al tejido. Desde
  // TRANSIENT_SKIP_MM (receiver.ts) su escala es ≤ ruido/10 aquí, antes de la PSF (tras C y D, ≈ ruido/7
  // con 60 mm de profundidad), y no se calcula: un campo de dispersores menos por muestra en casi toda la
  // profundidad. La acumulación del armónico (decisión 77) y la ganancia focal de la emisión (decisión 84) son del eco
  // del tejido: antes del transitorio (el ruido del receptor lo suman C y D, decisión 89).
  out2 *= harmonicNearGain(r) * focalGain(r);
  if (r < TRANSIENT_SKIP_MM)
    out2 += scattererField(vec3(vUv.x * 190.0, r * 3.0, 1.0), 0.8, uSeed + 7.0) * TRANSIENT_AMPLITUDE * uTransientGain * exp(-r / TRANSIENT_DECAY_MM) * coupling;
  // El ruido del receptor no va aquí: nace en los canales, detrás del haz, y lo suman C y D por línea (decisión 89)
  oField = out2;
}
`;
}

/** main de B en una mirada dirigida: solo la rama dirigida (decisión 58). */
function steeredRawMainGlsl(mediumBody: string | undefined, cached: boolean, init: string): string {
  return /* glsl */ `${steeredFieldGlsl(mediumBody, cached)}
void main() {
${init ? `  ${init}\n` : ''}  oField = steeredField();
}
`;
}

/**
 * Pasada B de la mirada 0: la de antes de la composición, sin nada de la dirigida (decisión 58).
 * @twin gemelo-interfaz
 * @twin gemelo-pleura
 * @twin gemelo-pared
 */
export const FRAG_RAWFIELD = rawFieldShader('look0');
/** Pasada B de las miradas ±θ: la rama dirigida sobre el mismo preludio. @twin gemelo-compuesto */
export const FRAG_RAWFIELD_STEERED = rawFieldShader('steered');
export const FRAG_RAWFIELD_ELEVATION = rawFieldShader('look0', 'elevation');
export const FRAG_RAWFIELD_ELEVATION_STEERED = rawFieldShader('steered', 'elevation');
export const FRAG_RAWFIELD_CLASS = rawFieldShader('look0', 'class');
export const FRAG_RAWFIELD_CLASS_STEERED = rawFieldShader('steered', 'class');
export const FRAG_RAWFIELD_GRADIENT = rawFieldShader('look0', 'gradient');
export const FRAG_RAWFIELD_GRADIENT_STEERED = rawFieldShader('steered', 'gradient');
export const FRAG_RAWFIELD_ECHO = rawFieldShader('look0', 'echo');
export const FRAG_RAWFIELD_ECHO_STEERED = rawFieldShader('steered', 'echo');
export const FRAG_RAWFIELD_CACHED = rawFieldShader('look0', 'cached');
export const FRAG_RAWFIELD_CACHED_STEERED = rawFieldShader('steered', 'cached');

/**
 * Pasada C: convolución axial gaussiana (pulso) sobre el campo complejo, más las réplicas de reverberación de la
 * pared (decisión 76, `clutter.ts`: `reverbGains`, `reverbGateWeight`): el mismo campo convolucionado, tomado W y 2W
 * texeles enteros más arriba (la réplica aparece más honda), solo de los ecos fuertes y con las ganancias de
 * `uReverb` por la transmisión de ida y vuelta de la línea hasta la pared (`uTrans`, una vez por orden). El pulso se
 * alarga con la profundidad (decisión 84, `axialSigmaMm`): σ = max(0,6; uSigmaTexels.x + uSigmaTexels.y·fila).
 * En su segunda salida, el ruido del receptor de la línea (decisión 89, `receiver.ts`): blanco por muestra y cuadro,
 * filtrado con el mismo núcleo (el filtro de recepción), sin pasar por la PSF lateral: la pasada D lo suma en su línea.
 */
export const FRAG_AXIAL = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uField;
uniform sampler2D uTrans; // transmisión de ida y vuelta de la mirada (A o0; o3 en las dirigidas), .x
uniform vec2 uSigmaTexels; // σ axial (texeles) en la fila 0 y su aumento por fila (bajada de la frecuencia, decisión 84)
uniform vec2 uTexel;
uniform vec4 uReverb; // desplazamiento W en texeles (entero), ganancias de las réplicas a W y a 2W, fila más honda de sus fuentes
${RECEIVER_NOISE_GLSL}
in vec2 vUv;
layout(location = 0) out vec2 oField;
layout(location = 1) out vec2 oNoise; // ruido del receptor de la línea, limitado en banda axial (decisión 89)
void main() {
  vec2 acc = vec2(0.0);
  vec2 acc1 = vec2(0.0);
  vec2 acc2 = vec2(0.0);
  vec2 accN = vec2(0.0);
  vec2 cell = floor(gl_FragCoord.xy);
  float wsum = 0.0;
  float row = vUv.y / uTexel.y - 0.5;
  float sT = max(0.6, uSigmaTexels.x + uSigmaTexels.y * row);
  int R = int(ceil(sT * 2.5));
  // solo reverbera la pared: la fuente (W o 2W filas más arriba) no pasa de su cara interna (uReverb.w)
  bool rep1 = uReverb.y > 0.0 && uReverb.x > 0.0 && row >= uReverb.x && row - uReverb.x <= uReverb.w;
  bool rep2 = uReverb.z > 0.0 && uReverb.x > 0.0 && row >= 2.0 * uReverb.x && row - 2.0 * uReverb.x <= uReverb.w;
  vec2 d1 = vec2(0.0, uReverb.x * uTexel.y);
  // Núcleo de energía unitaria (Σw² = 1): el nivel incoherente no depende de la
  // anchura del pulso; los ecos coherentes se ensanchan y ganan con ella.
  for (int k = -12; k <= 12; k++) {
    if (k < -R || k > R) continue;
    float w = exp(-0.5 * pow(float(k) / sT, 2.0));
    vec2 uv = vUv + vec2(0.0, float(k) * uTexel.y);
    acc += w * texture(uField, uv).rg;
    // solo reverberan los ecos fuertes (caras especulares): umbral suave sobre el módulo del campo en bruto
    if (rep1) { vec2 f1 = texture(uField, uv - d1).rg; acc1 += w * f1 * smoothstep(${CLUTTER.reverbGate[0].toFixed(3)}, ${CLUTTER.reverbGate[1].toFixed(3)}, length(f1)); }
    if (rep2) { vec2 f2 = texture(uField, uv - 2.0 * d1).rg; acc2 += w * f2 * smoothstep(${CLUTTER.reverbGate[0].toFixed(3)}, ${CLUTTER.reverbGate[1].toFixed(3)}, length(f2)); }
    accN += w * receiverNoise(cell + vec2(0.0, float(k)));
    wsum += w * w;
  }
  // cada orden paga su viaje extra por la pared: tras una costilla o un gas no hay réplica en la sombra
  float tW = rep1 || rep2 ? texture(uTrans, vec2(vUv.x, uReverb.x * uTexel.y)).x : 0.0;
  oField = (acc + uReverb.y * tW * acc1 + uReverb.z * tW * tW * acc2) / sqrt(wsum);
  oNoise = accN * (uNoise / sqrt(wsum));
}
`;

/**
 * Pasada D: convolución lateral con anchura dependiente de profundidad y foco, ruido del receptor de la línea
 * (la segunda salida de C, ya limitado en banda axial; decisión 89) y detección de envolvente.
 * @twin clutter-cd
 */
export const FRAG_LATERAL = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uField;
uniform sampler2D uRxNoise; // ruido del receptor de cada línea (C, decisión 89): no pasa por la PSF lateral
uniform sampler2D uTrans; // A o0 u o3 de esta mirada: cruce del espejo en .w, −1 sin cruce
uniform vec2 uTexel;
uniform float uDepth;
uniform float uCurvR;
uniform float uHalfSector;
uniform float uLinesF;
uniform vec2 uSidelobe; // energía del pedestal de lóbulos laterales (ISLR, lineal) y su anchura (× σ del principal); decisión 76
uniform sampler2D uCoupling; // 1D: acoplamiento por línea (una línea sin contacto no recibe lóbulos laterales)
// A o2.z (decisión 88): la fracción del haz de la línea de la mirada del cuadro que llega a cada profundidad pese a los
// huesos: una línea tapada por una costilla no recibe lóbulos laterales bajo ella
uniform sampler2D uShadow;
in vec2 vUv;
out float oEnv;
${LATERAL_PSF_GLSL}${TRANSMISSION_LERP_GLSL}${APERTURE_PATH_POLICY_GLSL}
// pantalla de fase del pedestal (clutter.ts: SIDELOBE_PHASES), indexada por k + ${CLUTTER.lateralMaxLines}
${SIDELOBE_PHASE_GLSL}
void main() {
  float r = vUv.y * uDepth;
  float sigmaMm = lateralSigmaMm(r);
  float lineSpacing = (uCurvR + r) * (2.0 * uHalfSector / (uLinesF - 1.0));
  float sigmaTex = max(0.35, sigmaMm / lineSpacing);
  float sigmaPed = sigmaTex * uSidelobe.y;
  // el pedestal es de la línea de destino: sin contacto, o bajo una costilla que tapa su haz, no lo hay (decisiones 76 y 88)
  float coupling = texture(uCoupling, vec2(vUv.x, 0.5)).r * transLerp(uShadow, 2, int(gl_FragCoord.x), r);
  bool pedOn = uSidelobe.x > 0.0 && coupling > 0.0;
  int R = min(${CLUTTER.lateralMaxLines}, int(ceil(max(sigmaTex * 2.5, pedOn ? sigmaPed * 2.5 : 0.0))));
  // Principal y pedestal por separado. Tras el espejo parte del principal lleva la fase del pedestal.
  int mirrorRow = int(vUv.y * float(textureSize(uTrans, 0).y));
  float mirrorSlope = ${CLUTTER.mirrorSlope.toFixed(5)} * sqrt(coupling) / (sigmaTex * lineSpacing);
  vec2 accM = vec2(0.0);
  vec2 accP = vec2(0.0);
  float sm = 0.0;
  float sp = 0.0;
  float cx = 0.0;
  for (int k = -${CLUTTER.lateralMaxLines}; k <= ${CLUTTER.lateralMaxLines}; k++) {
    if (k < -R || k > R) continue;
    float kf = float(k);
    float gm = exp(-0.5 * pow(kf / sigmaTex, 2.0));
    float gp = pedOn ? exp(-0.5 * pow(kf / sigmaPed, 2.0)) : 0.0;
    vec2 ph = PED_PHASE[k + ${CLUTTER.lateralMaxLines}];
    vec2 f = texture(uField, vUv + vec2(kf * uTexel.x, 0.0)).rg;
    // Mismo origen que f. No interpolar el centinela −1 con la distancia de la línea vecina.
    float mirrorSource = texelFetch(uTrans, ivec2(clamp(int(gl_FragCoord.x) + k, 0, int(uLinesF) - 1), mirrorRow), 0).w;
    float mirrorHalo = 0.0;
    if (AP_SEPARATE_PATHS && pedOn && mirrorSource >= 0.0 && r > mirrorSource + ${CLUTTER.mirrorGuardMm.toFixed(1)}) {
      float mirrorSpread = mirrorSlope * (r - mirrorSource - ${CLUTTER.mirrorGuardMm.toFixed(1)});
      float mirrorCore = inversesqrt(1.0 + mirrorSpread * mirrorSpread);
      gm *= mirrorCore;
      mirrorHalo = gp * gp * mirrorSpread * mirrorCore * inversesqrt(uSidelobe.y / ${Math.SQRT2.toFixed(7)});
    }
    vec2 pedField = vec2(ph.x * f.x - ph.y * f.y, ph.x * f.y + ph.y * f.x);
    accM += gm * f + mirrorHalo * pedField;
    accP += gp * pedField;
    sm += gm * gm + mirrorHalo * (mirrorHalo + 2.0 * gm * ph.x);
    sp += gp * gp;
    cx += gm * gp * ph.x + mirrorHalo * gp;
  }
  float amp = pedOn ? coupling * sqrt(uSidelobe.x * sm / sp) : 0.0;
  vec2 f = (accM + amp * accP) * inversesqrt(sm + amp * amp * sp + 2.0 * amp * cx);
  // Ruido del receptor (decisión 89): el de ESTA línea, tras la PSF lateral y antes de la detección. Nace en los
  // canales, detrás del transductor, y cada línea es otro disparo: no se correlaciona entre líneas. Su texel exacto (D
  // escribe la rejilla de C, LINES × FINE_DEPTH): sin filtrado ni interpolación
  f += texelFetch(uRxNoise, ivec2(gl_FragCoord.xy), 0).rg;
  // Envolvente calibrada: E|z| de una gaussiana compleja unitaria es √π/2, así
  // que ×2/√π deja mean(envolvente) = amplitud de retrodispersión.
  oEnv = length(f) * 1.1283792;
}
`;

/** Miradas del anillo: una ranura (una textura) por mirada del orden de adquisición. */
const LOOKS = COMPOUND.order.length;

/**
 * Pasada K (composición espacial, decisión 58): en cada celda, la media lineal de las envolventes válidas
 * del anillo (una mirada por cuadro, la última de cada ángulo) ponderada por su cobertura (`lookWeight`:
 * 1 la mirada 0; la rampa del borde del arreglo las dirigidas), en la misma celda y sin remuestreo. Con
 * solo la mirada 0 válida (compuesto apagado, o el cuadro tras un reinicio) da env·1/1: la envolvente de D
 * bit a bit. Gemelo: `compoundEnvelope`. La celda sale de gl_FragCoord (centro exacto del texel), como el
 * gemelo. Una textura por mirada: en GLSL ES 3.00 un array de samplers solo se indexa con constantes.
 * Bajo la pleura de la cortina (decisión 61) las dirigidas pesan además 1 − fAir de la mirada 0
 * (`curtainSteerWeight`, con la pleura de A0 y la fracción de aire de B): cada mirada reverbera a múltiplos de
 * su propio camino y la media partía cada línea A en tres arcos; los equipos no componen en pulmón.
 * @twin composicion-k
 */
export const FRAG_COMPOUND = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${COMPOUND.order.map((_, i) => `uniform sampler2D uLook${i};`).join('\n')}
uniform float uLookSteer[${LOOKS}]; // θ de la mirada de cada ranura (rad)
uniform float uLookValid[${LOOKS}]; // 1 si la ranura tiene una mirada del anillo vigente
uniform float uCurvR;
uniform float uHalfSector;
uniform float uLinesF;
uniform float uDepth;
out float oEnv;
${STEERING_GLSL}
${COMPOUND_GLSL}${LINE_DIR_GLSL}${ELEV_SIGMA_GLSL}${LATERAL_PSF_GLSL}${CURTAIN_AIR_GLSL}
float lookEnvelope(int i, ivec2 c) {
${COMPOUND.order.map((_, i) => `  if (i == ${i}) return texelFetch(uLook${i}, c, 0).r;`).join('\n')}
  return 0.0;
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float alpha = -uHalfSector + gl_FragCoord.x * (2.0 * uHalfSector / uLinesF);
  float rho = uCurvR + gl_FragCoord.y * (uDepth / float(textureSize(uLook0, 0).y));
  // bajo la pleura de la cortina (decisión 61), la mirada 0 sola: las dirigidas pesan 1 − fAir de la mirada 0
  vec4 h2 = texelFetch(uHits2, ivec2(c.x, 0), 0);
  float fAir = h2.x > 0.0 ? curtainAirFraction(h2.y, h2.x, lineDir(alpha)) : 0.0;
  float steerKeep = curtainSteerWeight(rho - uCurvR, h2.x, fAir);
  float sum = 0.0;
  float wsum = 0.0;
  for (int i = 0; i < COMPOUND_LOOKS; i++) {
    if (uLookValid[i] < 0.5) continue;
    float w = lookWeight(alpha, rho, uLookSteer[i], uCurvR, uHalfSector, uLinesF);
    if (uLookSteer[i] != 0.0) w *= steerKeep;
    if (w <= 0.0) continue;
    sum += w * lookEnvelope(i, c);
    wsum += w;
  }
  oEnv = wsum > 0.0 ? sum / wsum : 0.0;
}
`;

/**
 * Pasada F: Doppler color — emulación del estimador de autocorrelación sobre la
 * mezcla sangre/clutter/ruido en cada celda del cuadro de color.
 * Salida: (Re R1, Im R1, fracción de sangre, soporte local de potencia). La fase se decodifica tras filtrar e interpolar.
 */
export const FRAG_COLOR = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
${BEAM_GLSL}
uniform sampler2D uTransDoppler; // A2 auxiliary .w: total loss at Doppler frequency
uniform vec4 uBox;        // theta0, theta1, r0, r1
uniform vec2 uCells;      // líneas de color × paquetes axiales dentro de la caja
uniform vec4 uDopplerFocus; // foco, cintura de emisión, pendiente del cono y foco de la lente
uniform vec3 uDopplerRx;    // apertura máxima, número F mínimo y k·λ de recepción
uniform float uPrf;
uniform float uF0;
uniform float uWallHz;
uniform float uColorGain;
uniform float uEnsemble;
uniform vec3 uProbeVel;   // mm/s
uniform float uFrame;
in vec2 vUv;
out vec4 oColor;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
const int COLOR_SAMPLES = 9;
${COLOR_MIXTURE_GLSL}
// Normales en los nodos de la retícula de resolución del color (una línea de color × un paquete axial), dos por nodo
vec2 colorGaussAt(vec2 q, float seed) {
  float a = hash12(q * 0.917 + vec2(seed * 1.37, seed * 0.61) + 0.5);
  float b = hash12(q * 1.713 + vec2(seed * 2.11, seed * 1.29) + 7.3);
  float rad = sqrt(-2.0 * log(max(1e-6, a)));
  return rad * vec2(cos(6.2831853 * b), sin(6.2831853 * b));
}
// Campo gaussiano correlado a la escala de la celda de resolución (decisión 70): normales en los nodos interpolados con
// suavizado y renormalizados a varianza 1. El grano del color (manchas de ~2 líneas × ~2 mm, 1,5–4 mm) sale de aquí; con
// ruido independiente por celda se veía el mosaico de la rejilla, y por téxel sería nieve de pantalla.
vec2 colorGauss(vec2 g, float seed) {
  vec2 i = floor(g);
  vec2 f = fract(g);
  vec2 w = f * f * (3.0 - 2.0 * f);
  vec2 n = mix(mix(colorGaussAt(i, seed), colorGaussAt(i + vec2(1.0, 0.0), seed), w.x),
               mix(colorGaussAt(i + vec2(0.0, 1.0), seed), colorGaussAt(i + vec2(1.0, 1.0), seed), w.x), w.y);
  vec2 v = 1.0 - w;
  return n / sqrt((v.x * v.x + w.x * w.x) * (v.y * v.y + w.y * w.y));
}
void main() {
  // Estimación continua en cada téxel (decisión 70): la resolución la ponen el volumen de muestra (las submuestras
  // lateral y elevacional) y el grano correlado del ruido y del moteado de la sangre, no una rejilla de celdas
  // constantes (antes, «floor(vUv·uCells)»: bloques de 3–4 × 2–3 téxeles que la prueba ciega reconocía).
  float theta = mix(uBox.x, uBox.y, vUv.x);
  float r = mix(uBox.z, uBox.w, vUv.y);
  // posición en la retícula de resolución (líneas de color × paquetes axiales) y semilla del cuadro de color
  vec2 grid = vUv * uCells;
  vec3 dir = lineDir(theta);
  vec3 bhat = -dir;
  vec3 p = pointOnLine(dir, r);
  // Transmisión (pasada A, a la frecuencia B) convertida a la frecuencia Doppler del perfil: la misma
  // que usa la puerta PW. Antes el exponente era 0,714 fijo (B a 3,5 MHz) con el perfil a 2,5 y 2,5.
  float u = (theta + uHalfSector) / (2.0 * uHalfSector);
  float dopplerDb = texture(uTransDoppler, vec2(u, r / uDepth)).w;
  float T = pow(10.0, -dopplerDb / 20.0);
  // Sin contacto no hay eco: el acoplamiento de la línea multiplica la transmisión como en modo B.
  T *= texture(uCoupling, vec2(u, 0.5)).r;
  float bf = 0.0;
  float frequency[COLOR_SAMPLES];
  float backscatter[COLOR_SAMPLES];
  bool blood[COLOR_SAMPLES];
  vec3 drift = vec3(0.0);
  vec3 lat = normalize(cross(uElev, dir));
  // El color suma potencias incoherentes. En una retícula 3×3 de igual peso,
  // 2·d²/3 = σ²/2, la varianza de potencia de una gaussiana de amplitud PW σ.
  float rr = max(1.0, r);
  float dRx = min(uDopplerRx.x, rr / uDopplerRx.y);
  float rx = uDopplerRx.z * rr / max(1.0, dRx);
  float tx = length(vec2(uDopplerFocus.y, (rr - uDopplerFocus.x) * uDopplerFocus.z));
  float latSigma = tx * rx / (2.3548 * length(vec2(tx, rx)));
  vec3 dl = lat * (sqrt(0.75) * ${glslFloat(DOPPLER_LATERAL_FACTOR)} * latSigma);
  float z = (r - uDopplerFocus.w) / ${glslFloat(ELEV_RAYLEIGH_MM)};
  vec3 de = uElev * (sqrt(0.75) * ${glslFloat(ELEV_SIGMA0_MM)} * sqrt(1.0 + z * z));
  // Giro de π/8 en coordenadas normalizadas: conserva ambos segundos momentos
  // y evita que tres nodos coincidan a la misma distancia de una pared axial.
  vec3 col = 0.92387953 * dl + 0.38268343 * de;
  vec3 row = 0.92387953 * de - 0.38268343 * dl;
  for (int i = 0; i < COLOR_SAMPLES; i++) {
    vec3 m = toMaterial(p + float(i % 3 - 1) * col + float(i / 3 - 1) * row);
    Cls c = classify(m);
    backscatter[i] = tissueBack(c.tissue);
    vec3 vtis = tissueVelocity(m) - uProbeVel;
    drift += vtis;
    blood[i] = c.tissue == T_BLOOD && c.vessel >= 0;
    if (blood[i]) {
      bf += 1.0;
      vtis += bloodVelocity(c);
    }
    frequency[i] = 2.0 * uF0 * dot(vtis, bhat) / ${C_RECONSTRUCTION_MM_S}.0;
  }
  // Filtro de pared adaptado al movimiento del tejido (decisión 550): el equipo estima esa velocidad con el eco que domina la celda y
  // centra el corte a mitad de camino. La señal se desplaza, se filtra y recupera su fase; el destello queda para los movimientos bruscos.
  float shift = uF0 * dot(drift, bhat) / (float(COLOR_SAMPLES) * ${C_RECONSTRUCTION_MM_S}.0);
  for (int i = 0; i < COLOR_SAMPLES; i++) frequency[i] -= shift;
  bf /= float(COLOR_SAMPLES);
  // Ensanchamiento espectral de la sangre en la celda: dispersión angular de la
  // apertura (σθ = D_rx/4r, como en el PW), tiempo de tránsito y gradiente del
  // perfil de velocidades (mayor en las celdas que tocan la pared, bf < 1).
  float apSig = dRx / (4.0 * max(10.0, r));
  float width = 2.0 * apSig + 0.12 + (bf < 1.0 ? 0.25 : 0.0);
  // Potencias en unidades de sangre (amplitud de sangre = 1 a transmisión 1).
  float Ac = 0.9 / 0.008; // clutter de referencia en hígado ≈ +41 dB respecto a sangre
  // Moteado de la sangre (decisión 70): potencia exponencial de media 1 (dispersores de Rayleigh), correlada a la celda
  // de resolución y renovada en cada cuadro (la sangre avanza); da el relleno moteado y los huecos del color real
  vec2 sp = colorGauss(grid, uFrame + 17.0);
  float speckle = 0.5 * dot(sp, sp);
  vec2 tissueR1;
  vec4 mixture = colorMixture(frequency, blood, backscatter, T * T, Ac * Ac * T * T, width, uWallHz, uPrf, tissueR1);
  vec2 bloodR1 = speckle * mixture.xy;
  float Pb = speckle * mixture.z;
  float Pc = mixture.w;
  // Coherence of the mixed blood correlation; opposing phases may cancel, not average to zero velocity.
  float coherentBlood = length(bloodR1);
  float rho = clamp(coherentBlood / max(1e-9, Pb), 0.0, 1.0);
  float Pn = 3.2e-4; // suelo de ruido Doppler ≈ −35 dB re sangre a T=1 ([EXTRAPOLACIÓN PROPIA])
  vec2 R1 = bloodR1 + tissueR1;
  float P0 = Pb + Pc + Pn;
  // Ruido del estimador: ∝ sqrt(P_total·P_n / ensemble), complejo gaussiano correlado a la celda de resolución
  float sigma = sqrt(P0 * Pn / uEnsemble);
  R1 += sigma * colorGauss(grid, uFrame + 3.0);
  // Varianza de fase de Kasai con N pares: σφ² ≈ (1 − ρ²) / (2·N·ρ²), ponderada por
  // la fracción de sangre (el clutter residual es coherente). Es el moteado de
  // velocidad dentro del vaso y el mosaico en el borde del aliasing.
  float wB = coherentBlood / max(1e-9, coherentBlood + Pc);
  float sigPh = wB * sqrt((1.0 - rho * rho) / (2.0 * uEnsemble * max(1e-3, rho * rho)));
  float g = colorGauss(grid, uFrame + 29.0).x;
  float ph = atan(R1.y, R1.x) + sigPh * g + 6.2831853 * shift / uPrf;
  float power = length(R1) * uColorGain;
  // A low speckle draw can borrow support up to the cell's mean filtered blood power.
  oColor = vec4(power * vec2(cos(ph), sin(ph)), bf, (max(Pb, mixture.z) + Pc + Pn) * uColorGain);
}
`;

/**
 * Mapa de grises de la presentación (una sola fuente para la pasada G y la línea M, decisión 80): envolvente →
 * gris mostrado (0–1) a la profundidad r (mm).
 * @twin ganancia-campo-cercano
 */
const DISPLAY_GREY_GLSL = /* glsl */ `
uniform float uDepth;
uniform float uGainDb;
uniform float uRefDb;
uniform float uNominalTgcDbPerCm; // compensación nominal del equipo (tejido de referencia)
uniform float uTgcCapDb;          // techo de compensación nominal + TGC
uniform float uDynRange;
uniform float uGreyCurve;
uniform float uTgc[${TGC_BANDS}];
float tgcAt(float r) {
  float x = clamp(r / uDepth, 0.0, 0.9999) * ${TGC_BANDS - 1}.0;
  int i = int(floor(x));
  float f = x - float(i);
  return mix(uTgc[i], uTgc[i + 1], f);
}
float displayDb(float envDb, float r) {
  // TGC nominal, con su campo cercano (nearFieldTgcDb), + TGC del usuario: amplifican ecos y ruido por igual (E.2/E.4).
  float comp = min(uTgcCapDb, tgcAt(r) + uNominalTgcDbPerCm * (r / 10.0) + 8.0 * max(0.0, 1.0 - r / 60.0));
  float db = envDb + uGainDb + comp + uRefDb;
  float y = clamp((db + uDynRange) / uDynRange, 0.0, 1.0);
  // Mapa «clínico»: expansión exponencial del extremo brillante (la desviación
  // del gris crece con el nivel en imágenes reales; EchoTwin decisión 90).
  return (exp(y * log(1.0 + uGreyCurve)) - 1.0) / uGreyCurve;
}
float displayGrey(float env, float r) { return displayDb(20.0 * (log(max(env, 1e-7)) / 2.302585093), r); }
`;

/**
 * Pasada R (decisión 313): reducción de moteado del equipo. Bilateral lateral en dB, sobre la rejilla polar y en mm: no depende del lienzo y no mira
 * el eje axial, que el pulso ya resuelve. La barrera `b` (el mayor salto desde el centro, de dentro afuera) impide promediar a través de una línea
 * brillante o de un borde. Escribe un recurso propio: no toca la envolvente que leen la física, las medidas ni el Doppler.
 */
export const FRAG_SPECKLE = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uEnv;
uniform float uDepth;
uniform float uCurvR;
uniform float uHalfSector;
uniform vec3 uSpeckle; // paso (mm), sigma de rango (dB), mezcla
out vec4 oColor;
float tapDb(float line, int row, ivec2 size) {
  float x = clamp(line, 0.0, float(size.x - 1));
  int i = int(floor(x));
  float a = texelFetch(uEnv, ivec2(i, row), 0).r;
  float b = texelFetch(uEnv, ivec2(min(i + 1, size.x - 1), row), 0).r;
  return mix(20.0 * log(max(a, 1e-7)), 20.0 * log(max(b, 1e-7)), fract(x)) / 2.302585093;
}
void main() {
  ivec2 size = textureSize(uEnv, 0);
  ivec2 ij = ivec2(gl_FragCoord.xy);
  float center = tapDb(float(ij.x), ij.y, size);
  float r = (float(ij.y) + 0.5) * uDepth / float(size.y);
  float stepLine = uSpeckle.x * float(size.x) / (2.0 * uHalfSector * (uCurvR + r));
  float total = center, weight = 1.0;
  for (int side = -1; side <= 1; side += 2) {
    float b = 0.0;
    for (int k = 1; k <= 4; k++) {
      float v = tapDb(float(ij.x) + float(side * k) * stepLine, ij.y, size);
      b = max(b, abs(v - center));
      float w = exp(-0.125 * float(k * k) - 0.5 * (b * b) / (uSpeckle.y * uSpeckle.y));
      total += w * v;
      weight += w;
    }
  }
  oColor = vec4(mix(center, total / weight, uSpeckle.z), 0.0, 0.0, 1.0);
}
`;

/** Pasada G: RGB del cuadro adquirido y gris B sin superposición en el canal alfa. */
export const FRAG_SCANCONVERT = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uEnv;
uniform sampler2D uBLog;
uniform int uSpeckleOn;
uniform highp sampler2D uColor;
uniform vec2 uCanvas;      // px
uniform vec2 uApex;        // px: centro de curvatura en pantalla
uniform float uScale;      // px por mm
uniform float uCurvR;
uniform float uHalfSector;
uniform int uColorOn;
uniform vec4 uBox;         // theta0, theta1, r0, r1
uniform float uPrf;
uniform float uColorThreshold;
uniform float uColorPriority;
uniform int uColorInvert;
in vec2 vUv;
out vec4 oColor;
${DISPLAY_GREY_GLSL}
${COLOR_MAP_GLSL}
void main() {
  vec2 px = vUv * uCanvas;
  vec2 d = (px - uApex) / uScale;  // mm, y hacia abajo
  float rho = length(d);
  float theta = -atan(d.x, d.y);   // marcador a la izquierda ↔ +θ
  float r = rho - uCurvR;
  if (r < 0.0 || r > uDepth || abs(theta) > uHalfSector) { oColor = vec4(0.0); return; }
  vec2 uv = vec2((theta + uHalfSector) / (2.0 * uHalfSector), r / uDepth);
  // Con Color la rama R no se calcula: la prioridad del color sigue mirando el gris de la envolvente
  float env;
  if (uSpeckleOn == 1) {
    // R filtra sólo lateralmente. Conservar su interpolación lateral en dB,
    // pero reconstruir amplitudes antes de interpolar profundidad (decisión 334).
    float h = float(textureSize(uBLog, 0).y);
    float y = uv.y * h - 0.5;
    float v = (floor(y) + 0.5) / h;
    float a = texture(uBLog, vec2(uv.x, v)).r;
    float b = texture(uBLog, vec2(uv.x, v + 1.0 / h)).r;
    env = mix(exp(a * 0.11512925465), exp(b * 0.11512925465), fract(y));
  } else env = texture(uEnv, uv).r;
  float g = displayGrey(env, r);
  vec3 col = vec3(g);
  if (uColorOn == 1 && theta >= uBox.x && theta <= uBox.y && r >= uBox.z && r <= uBox.w) {
    vec2 span = uBox.yw - uBox.xz;
    vec2 pos = (vec2(theta, r) - uBox.xz) / span;
    vec2 c = texture(uColor, pos).xy;
    // Si las fases se cancelan en el centro no hay dirección que presentar.
    if (dot(c, c) == 0.0) { oColor = vec4(col, g); return; }
    float f = atan(c.y, c.x) * uPrf / 6.2831853;
    if (uColorInvert == 1) f = -f;
    float mag = min(abs(f) / (0.5 * uPrf), 1.0);
    // Prioridad B (608): un grano aislado no decide. Mantener 1 mm sobre el arco y 0,5 mm en
    // profundidad entre muestras para no promediar la pared con ambas luces al alejar el vaso.
    vec2 spacing = vec2(0.5 / (rho * uHalfSector), 0.5 / uDepth);
    float q = 0.0;
    for (int i = 0; i < 9; i++) q += displayGrey(texture(uEnv, uv + (vec2(i % 3, i / 3) - 1.0) * spacing).r, r);
    // Cobertura de un píxel (598). Proyectar ±(1,3)/8 y ±(3,-1)/8 al sector con la tangente y el radio locales.
    // Se promedia solo la opacidad (592). La fase central conserva el signo, incluso junto al aliasing.
    vec2 radial = d / rho;
    vec2 tangent = vec2(-radial.y, radial.x);
    vec2 unit = 0.125 / (uScale * vec2(rho, 1.0) * span);
    vec2 a = unit * vec2(dot(tangent, vec2(1, 3)), dot(radial, vec2(1, 3)));
    vec2 b = unit * vec2(dot(tangent, vec2(3, -1)), dot(radial, vec2(3, -1)));
    vec4 power = vec4(length(texture(uColor, pos + a).xy), length(texture(uColor, pos - a).xy),
                      length(texture(uColor, pos + b).xy), length(texture(uColor, pos - b).xy));
    float coverage = dot(vec4(0.25), smoothstep(0.75 * uColorThreshold, uColorThreshold, power));
    col = mix(col, colorVelocityMap(f, mag), coverage * (1.0 - smoothstep(uColorPriority, 1.25 * uColorPriority, q / 9.0)));
  }
  oColor = vec4(col, g);
}
`;

/** Solo el gris B acumula historia. El RGB conserva la adquisición actual. */
export const FRAG_PERSIST = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uCur;
uniform sampler2D uPrev;
uniform float uPersist;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec4 c = texture(uCur, vUv);
  vec4 p = texture(uPrev, vUv);
  oColor = vec4(c.rgb, mix(c.a, p.a, uPersist));
}
`;

export const FRAG_BLIT = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uTex;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec4 c = texture(uTex, vec2(vUv.x, 1.0 - vUv.y));
  oColor = vec4(c.r == c.b ? vec3(c.a) : c.rgb, 1.0);
}
`;

/**
 * Línea M (decisión 80): la columna de la envolvente mostrada (la que convierte G) en la línea θ, con su mapa de
 * grises, en M_SAMPLES filas de la cara (fila 0) al fondo del sector: una columna del anillo de la franja.
 */
export const FRAG_MLINE = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uEnv;
uniform float uU; // coordenada u de la línea M (mLineU)
uniform float uPulseColumn; // columna del anillo: cada una es un pulso propio
out vec4 oColor;
${DISPLAY_GREY_GLSL}
void main() {
  float v = gl_FragCoord.y / ${M_SAMPLES}.0;
  // Cada columna es un pulso nuevo: su envolvente fluctua en amplitud, con filas vecinas correladas como la longitud del pulso.
  // Aproximacion: no simula el cambio de fase del moteado (decision 593)
  vec2 pulseRow = vec2(gl_FragCoord.y, uPulseColumn);
  float pulseGrain = fract(sin(dot(pulseRow, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(pulseRow + vec2(1.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453) - 1.0;
  float g = displayGrey(texture(uEnv, vec2(uU, v)).r * exp(${(0.11512925465 * M_PULSE_GRAIN_DB).toFixed(4)} * pulseGrain), v * uDepth);
  oColor = vec4(g, g, g, 1.0);
}
`;

/**
 * Franja del modo M (decisión 80) en pantalla: cada píxel toma la columna del anillo que cubre su instante (uSlots,
 * −1 sin columna: negro) y la fila de su profundidad, con la cara arriba.
 */
export const FRAG_MSTRIP = /* glsl */ `${SHADER_HEADER_GLSL}
uniform sampler2D uStrip; // anillo de columnas (ranura × fila)
uniform sampler2D uSlots; // ranura por píxel de la franja
uniform float uH;         // alto de la franja (px)
out vec4 oColor;
void main() {
  float s = texelFetch(uSlots, ivec2(gl_FragCoord.x, 0), 0).r;
  // En el centro exacto de la columna, LINEAR interpola solo en profundidad, sin mezclar pulsos.
  vec2 uv = vec2((s + 0.5) / ${M_COLUMNS}.0, 1.0 - gl_FragCoord.y / uH);
  float g = s < 0.0 ? 0.0 : texture(uStrip, uv).r;
  oColor = vec4(g, g, g, 1.0);
}
`;

/**
 * Pasada H (docente): mapa de tejidos del plano de imagen — clase de tejido y
 * vaso por muestra de haz, a baja resolución, para dibujar el «corte ecográfico»
 * con rótulos. Usa la MISMA clasificación que la imagen.
 */
export const FRAG_TISSUEMAP = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
${BEAM_GLSL}
in vec2 vUv;
out vec4 oMap;
void main() {
  float theta = lineTheta(vUv.x);
  vec3 dir = lineDir(theta);
  float r = vUv.y * uDepth;
  vec3 p = pointOnLine(dir, r);
  Cls c = classify(toMaterial(p));
  oMap = vec4(float(c.tissue) / 255.0, float(c.vessel + 1) / 255.0, c.bd / 50.0, 1.0);
}
`;

/**
 * Consulta puntual de la anatomía GLSL (pruebas y gate de equivalencia): cada texel de
 * `uPoints` es un punto del MUNDO; se clasifica con la misma `classify` que la imagen
 * y se devuelve tejido, índice de tubo (−1 sin vaso), distancia a la interfaz, la cara de
 * interfaz que dibuja y su distancia (`iface`, `ifd`: decisión 57), la velocidad de la sangre
 * en el marco material (la misma que usa el color) y el gradiente de la cara que usa el eco de
 * interfaz (`faceGradient`, marco material: xyz su dirección unitaria, w su norma; la e2e los
 * compara con el gradiente de `faceSdf` de TS). La tercera salida solo se lee si se pide
 * (`queryPoints(…, { normals })`).
 */
function queryShader(staged: boolean): string {
  return /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
${BEAM_GLSL}
uniform sampler2D uPoints;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
void main() {
  vec4 p = texelFetch(uPoints, ivec2(gl_FragCoord.xy), 0);
  vec3 m = toMaterial(p.xyz);
  Cls c = classify(m);
  vec3 v = c.tissue == T_BLOOD ? bloodVelocity(c) : vec3(0.0);
  o0 = vec4(float(c.tissue), float(c.vessel), c.bd, c.ifd);
  o1 = vec4(v, float(c.iface));
  o2 = ${staged ? 'vec4(c.n, 0.0)' : 'faceGradient(c, m)'};
}
`;
}
export const FRAG_QUERY = queryShader(false);
export const FRAG_QUERY_CLASS = queryShader(true);

/** Consulta del mismo gradiente por eje; la clasificación ya está adquirida. */
export const FRAG_QUERY_GRADIENT = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${anatomyGlsl(true)}
uniform sampler2D uPoints;
uniform sampler2D uRawClass0;
uniform sampler2D uRawClass1;
uniform sampler2D uRawClass2;
out vec4 oGradient;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  Cls c;
  c.tissue = int(texelFetch(uRawClass0, q, 0).x);
  c.iface = int(texelFetch(uRawClass1, q, 0).w);
  c.n = texelFetch(uRawClass2, q, 0).xyz;
  vec3 m = toMaterial(texelFetch(uPoints, q, 0).xyz);
  oGradient = faceGradient(c, m);
}
`;

/**
 * Consulta del peso respiratorio (solo pruebas, r2b-U): `respWeight` y `respWeightGradient` en puntos MATERIALES de
 * `uPoints`, con el GLSL especializado de la persona. La e2e los compara con el gemelo CPU en celdas D/E y U.
 * @twin deformacion
 * @twin s0028-pared
 */
export const FRAG_RESP_QUERY = /* glsl */ `${INTEGER_SHADER_HEADER_GLSL}
${ANATOMY_GLSL}
uniform sampler2D uPoints;
out vec4 o0;
void main() {
  vec3 m = texelFetch(uPoints, ivec2(gl_FragCoord.xy), 0).xyz;
  o0 = vec4(respWeight(m), respWeightGradient(m));
}
`;
