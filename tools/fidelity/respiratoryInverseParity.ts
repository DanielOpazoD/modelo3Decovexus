/**
 * Inversa respiratoria de s0028: la GLSL de la aplicación (`toMaterial`, `anatomyWarpAt`) frente a la CPU, con puntos materiales
 * conocidos y con y sin compresión de la sonda. Corre en el contexto del renderer, con sus texturas y sus uniforms; requiere `dist`.
 * SwiftShader por defecto; `VEXUS_GPU=metal` usa la GPU del equipo.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
import { warpBound, warpNormal } from '../../src/anatomy/compression';
import { RESPIRATORY_INVERSE_STEPS, RespiratoryDeformation } from '../../src/anatomy/deformation';
import { ANATOMY_GLSL } from '../../src/anatomy/gpu/anatomy.glsl';
import { personShader } from '../../src/anatomy/gpu/personShader';
import { S0028_BUNDLE } from '../../src/anatomy/people/s0028/descriptor';
import { anatomyWarpAt, respiratoryWeightGradient } from '../../src/anatomy/respiratoryNormals';
import { startPointsFor } from '../../src/app/startPoints';
import type { Vec3 } from '../../src/core/vec3';
import { probeContact } from '../../src/probe/contact';
import { clampPose, CONVEX_C35 } from '../../src/probe/probe';
import type { GLProgram } from '../../src/ultrasound/gl';
import type { FrameInputs } from '../../src/ultrasound/renderer';
import { specializeAbdominalShader } from '../../src/ultrasound/sceneShader';
import { VERT } from '../../src/ultrasound/shaders/passes.glsl';
import { loadS0028 } from '../anatomy/s0028Windows';
import { readSources } from '../build/glslMinify';
import { bindingNames, compactBindings } from '../build/glslUniformNames';
import { personBindingAbi } from '../build/personShaderAbi';

const PORT = 6613;
/** Cierre material → mundo → material (mm), en cada motor y entre ellos: medido 0,00097 en SwiftShader y 0,00082 en Metal. */
const CLOSURE_MM = 0.002;
/**
 * El campo de s0028 se pliega junto a la pared (el peso salta entre celdas vecinas de la carta): ahí un punto del mundo tiene varios
 * materiales y la inversa devuelve otro que el de partida. Un punto con determinante negativo está plegado aunque la inversa dé con
 * él: entre motores solo se le pide que elijan el mismo. Trinquete de la fracción de puntos plegados por desplazamiento (mm):
 * medido 1,13 % a 10 mm y 5,15 % a 30 mm, el más hondo a 24,1 mm de la cara interna de la pared.
 */
const FOLDED_MAX: Record<number, number> = { 0: 0, 10: 0.015, 30: 0.06 };
const FOLDED_DEPTH_MM = 30;
const metal = process.env.VEXUS_GPU === 'metal';
/** En un punto plegado los dos motores tienen que elegir el mismo material (mm): medido 0,0005 en SwiftShader y 0,038 en Metal. */
const FOLDED_PARITY_MM = metal ? 0.1 : 0.01;
/**
 * Normal y cota de la deformación, relativas a la cota, que crece como 1/jacobiano: medido 0,0008 en SwiftShader y 0,0009 en Metal.
 */
const NORMAL_TOLERANCE = 0.002;
/** Redondeo del determinante en la GPU (float de 32 bits, ocho ulp de 1). La cota es su inverso, así que lo amplifica por su valor. */
const DETERMINANT_ROUNDING = 2 ** -20;

const out = process.env.RESP_INVERSE_OUT ?? '/tmp/vexus-respiratory-inverse';
mkdirSync(out, { recursive: true });

const { scene, sample } = loadS0028();
const deformation = new RespiratoryDeformation(scene);
const materials: Vec3[] = [
  [80, 35, -85],
  [-60, 55, -60],
  [0, 0, 0],
];
for (let x = -130; x <= 130; x += 10)
  for (let y = -80; y <= 90; y += 10)
    for (let z = -140; z <= 80; z += 10) if (scene.insideWallMm([x, y, z]) >= 0) materials.push([x, y, z]);
const sp = startPointsFor(scene.torso, { person: 's0028' }).find((x) => x.id === 'subcostal')!;
const contact = probeContact(
  clampPose({ phi: sp.phi, z: sp.z, yaw: sp.yaw, rock: sp.rock ?? 0, tilt: sp.tilt ?? 0, lift: -4 }),
  CONVEX_C35,
  scene.torso,
);
const NORMALS: Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0.3, -0.7, 1.8],
];

/** La GLSL de s0028 con los nombres compactos del build, y un `main` por consulta. */
function fragments(): Record<'inverse' | 'normals', string> {
  const code = readSources('src')
    .map((source) => source.code)
    .join('\n');
  const names = personBindingAbi(bindingNames(code), code);
  const person = { specializeFragment: (source: string) => personShader(source, { person: 's0028', bundle: S0028_BUNDLE }), uploads: [] };
  const build = (main: string): string =>
    compactBindings(
      specializeAbdominalShader(
        `#version 300 es
precision highp float;precision highp int;
${ANATOMY_GLSL}
uniform highp sampler2D uInverseWorld,uInverseMaterial;
layout(location=0) out vec4 result;
void main(){ivec2 uv=ivec2(gl_FragCoord.xy);vec3 p=texelFetch(uInverseWorld,uv,0).xyz;${main}}`,
        true,
        person,
      ),
      names,
    );
  return {
    inverse: build('result=vec4(toMaterial(p),1.0);'),
    normals: build(
      `int j=uv.x%4;vec3 n=j==0?vec3(1,0,0):j==1?vec3(0,1,0):j==2?vec3(0,0,1):vec3(.3,-.7,1.8);
Warp w=anatomyWarpAt(p,texelFetch(uInverseMaterial,uv,0).xyz);result=vec4(warpNormal(w,n),warpBound(w));`,
    ),
  };
}

const distance = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const reports: object[] = [];
const server = await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true } });
const browser = await chromium.launch({
  args: metal
    ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  // tsx nombra las funciones con `__name`, que no existe en la página. Sin cuadros de animación la aplicación arranca con sus
  // texturas pero no dibuja: así SwiftShader solo compila las dos consultas, no la imagen entera.
  await page.addInitScript('globalThis.__name = (f) => f; window.requestAnimationFrame = () => 0;');
  await page.goto(`http://127.0.0.1:${PORT}/?e2e=1&abdomen=s0028`);
  await page.waitForFunction(() => !!window.__vexusTest, undefined, { timeout: 180_000, polling: 100 });
  for (const compressed of [false, true])
    for (const mm of [0, 10, 30]) {
      deformation.compression = compressed ? contact : null;
      const resp = { ...sample.resp, diaphragmCaudalMm: mm };
      const toWorld = (m: Vec3): Vec3 => deformation.toWorld(m, resp).map(Math.fround) as Vec3;
      const determinantAt = (m: Vec3): number =>
        1 + mm * respiratoryWeightGradient(scene, m).reduce((sum, value, j) => sum + value * RespiratoryDeformation.direction[j], 0);
      const world = materials.map(toWorld);
      const cpu = world.map((p) => deformation.toMaterial(p, resp));
      const normalMaterials = materials.map((m) => m.map((x, j) => Math.fround(x + [0.371, 0.217, 0.113][j])) as Vec3);
      const normalWorld = normalMaterials.map(toWorld);
      let minimumRespiratoryDeterminant = Infinity;
      const cpuNormals = normalMaterials.map((m, i) => {
        minimumRespiratoryDeterminant = Math.min(minimumRespiratoryDeterminant, determinantAt(m));
        const w = anatomyWarpAt(scene, normalWorld[i], m, mm, deformation.compression);
        return { value: warpNormal(w, NORMALS[i % 4]), bound: warpBound(w) };
      });
      const gpu = await page.evaluate(
        ({ vert, fragments, world, normalMaterials, normalWorld, mm, contact }) => {
          const sim = window.__vexusTest!.sim();
          const renderer = sim.renderer;
          const gl = renderer.gl;
          const programs = (Reflect.get(renderer, 'pRaw') as { look0: GLProgram }).look0.constructor as unknown as {
            link(gl: WebGL2RenderingContext, vert: string, frag: string, name: string): GLProgram;
          };
          const setSceneUniforms = Reflect.get(renderer, 'setSceneUniforms') as (p: GLProgram, inputs: FrameInputs) => void;
          const linked = ((window as unknown as { respiratoryInverse?: Record<string, GLProgram> }).respiratoryInverse ??= {});
          const inputs = {
            sample: { ...sim.sample, resp: { ...sim.sample.resp, diaphragmCaudalMm: mm } },
            frame: sim.frame,
            pose: sim.pose,
            compression: contact,
            transducer: sim.transducer,
            caliber: sim.anatomy.caliberFor(sim.sample),
            probeVelocity: [0, 0, 0],
            bmode: sim.bmode,
            color: sim.color,
            updateColor: false,
            seed: sim.patient.seed,
          } as unknown as FrameInputs;
          // El renderer siempre lleva un contacto: sin él, su tabla no se sube y los uniforms valen la identidad.
          if (!contact) Reflect.set(renderer, 'sceneValuesCompression', null);
          const width = 256;
          const height = Math.ceil(world.length / width);
          const texture = (points: readonly (readonly number[])[] = []): WebGLTexture => {
            const data = new Float32Array(width * height * 4);
            points.forEach((p, i) => data.set(p, i * 4));
            const t = gl.createTexture();
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data);
            return t;
          };
          const target = texture();
          const framebuffer = gl.createFramebuffer();
          const draw = (
            name: 'inverse' | 'normals',
            points: readonly (readonly number[])[],
            materials?: readonly (readonly number[])[],
          ) => {
            const start = performance.now();
            const program = (linked[name] ??= programs.link(gl, vert, fragments[name], name));
            const inputWorld = texture(points);
            const inputMaterial = texture(materials);
            program.use();
            setSceneUniforms.call(renderer, program, inputs);
            program.tex('uInverseWorld', 12, inputWorld);
            program.tex('uInverseMaterial', 13, inputMaterial);
            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
            gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Incomplete framebuffer');
            gl.viewport(0, 0, width, height);
            gl.disable(gl.BLEND);
            gl.disable(gl.SCISSOR_TEST);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            const pixels = new Float32Array(width * height * 4);
            gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
            gl.deleteTexture(inputWorld);
            gl.deleteTexture(inputMaterial);
            return { values: Array.from(pixels.subarray(0, points.length * 4)), ms: performance.now() - start };
          };
          const inverse = draw('inverse', world);
          const normals = draw('normals', normalWorld, normalMaterials);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.deleteFramebuffer(framebuffer);
          gl.deleteTexture(target);
          const error = gl.getError();
          if (error !== gl.NO_ERROR) throw new Error(`WebGL error ${error}`);
          const debug = gl.getExtension('WEBGL_debug_renderer_info');
          return {
            inverse: inverse.values,
            normals: normals.values,
            ms: { inverse: inverse.ms, normals: normals.ms },
            renderer: String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
          };
        },
        { vert: VERT, fragments: fragments(), world, normalMaterials, normalWorld, mm, contact: compressed ? contact : null },
      );
      if (!gpu.renderer.includes(metal ? 'Metal' : 'SwiftShader')) throw new Error(`Renderer inesperado: ${gpu.renderer}`);

      const witnesses: object[] = [];
      const witness = (w: object): void => void (witnesses.length < 20 && witnesses.push(w));
      let cpuError = 0,
        gpuError = 0,
        parityError = 0,
        failed = 0,
        folded = 0,
        foldedParityError = 0,
        foldedDepthMm = 0;
      materials.forEach((m, i) => {
        const actual = gpu.inverse.slice(i * 4, i * 4 + 3);
        const a = distance(cpu[i], m),
          b = distance(actual, m),
          c = distance(actual, cpu[i]);
        let ok = [a, b, c].every(Number.isFinite);
        if (a >= CLOSURE_MM || determinantAt(m) < 0) {
          const depth = scene.insideWallMm(m);
          folded++;
          foldedDepthMm = Math.max(foldedDepthMm, depth);
          foldedParityError = Math.max(foldedParityError, c);
          ok &&= depth < FOLDED_DEPTH_MM && c < FOLDED_PARITY_MM;
        } else {
          cpuError = Math.max(cpuError, a);
          gpuError = Math.max(gpuError, b);
          parityError = Math.max(parityError, c);
          ok &&= b < CLOSURE_MM && c < CLOSURE_MM;
        }
        if (!ok) {
          failed++;
          witness({ i, material: m, world: world[i], cpu: cpu[i], gpu: actual, a, b, c });
        }
      });
      let normalError = 0,
        boundError = 0,
        normalFailed = 0;
      cpuNormals.forEach((expected, i) => {
        const actual = gpu.normals.slice(i * 4, i * 4 + 3);
        const bound = gpu.normals[i * 4 + 3];
        const scale = Math.max(1, expected.bound);
        const err = distance(actual, expected.value) / scale;
        const be = Math.abs(bound - expected.bound) / scale;
        normalError = Math.max(normalError, err);
        boundError = Math.max(boundError, be);
        if (
          ![err, be].every(Number.isFinite) ||
          err > NORMAL_TOLERANCE ||
          be > NORMAL_TOLERANCE + DETERMINANT_ROUNDING * expected.bound ||
          Math.hypot(...actual) > bound * Math.hypot(...NORMALS[i % 4]) * (1 + 1e-6) + 0.0001
        ) {
          normalFailed++;
          witness({ normal: true, i, material: normalMaterials[i], actual, bound, cpu: expected, err, be });
        }
      });
      const foldedFraction = folded / materials.length;
      reports.push({
        compressed,
        mm,
        points: materials.length,
        minimumRespiratoryDeterminant,
        cpuError,
        gpuError,
        parityError,
        failed,
        folded,
        foldedFraction,
        foldedDepthMm,
        foldedParityError,
        normalError,
        boundError,
        normalFailed,
        witnesses,
        queryIncludingReadbackMs: gpu.ms,
        renderer: gpu.renderer,
      });
      writeFileSync(
        `${out}/report.json`,
        JSON.stringify(
          {
            candidateSha: process.env.CANDIDATE_SHA ?? null,
            person: 's0028',
            steps: RESPIRATORY_INVERSE_STEPS,
            thresholdMm: CLOSURE_MM,
            foldedMax: FOLDED_MAX,
            foldedDepthMm: FOLDED_DEPTH_MM,
            foldedParityMm: FOLDED_PARITY_MM,
            normalTolerance: NORMAL_TOLERANCE,
            reports,
          },
          null,
          2,
        ) + '\n',
      );
      console.log(JSON.stringify(reports.at(-1)));
      if (failed || normalFailed) throw new Error(`${failed} inverse queries and ${normalFailed} normal queries failed`);
      if (foldedFraction > FOLDED_MAX[mm]) throw new Error(`Folded respiratory field: ${folded} of ${materials.length} points at ${mm} mm`);
    }
} catch (error) {
  writeFileSync(`${out}/failure.json`, JSON.stringify({ error: String(error) }, null, 2) + '\n');
  throw error;
} finally {
  await browser.close();
  await server.close();
}
