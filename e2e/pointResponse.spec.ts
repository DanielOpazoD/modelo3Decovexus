import { expect, test } from '@playwright/test';
import { axialSigmaMm, lateralFwhmMm, txApertureMm } from '../src/ultrasound/beamModel';
import { FRAG_AXIAL, FRAG_LATERAL, VERT } from '../src/ultrasound/shaders/passes.glsl';
import { bmodeBeam, CONVEX_C35_PROFILE } from '../src/ultrasound/transducerProfile';
import { envelopeFwhm } from '../tools/fidelity/independentPsf';

test('C35: anchuras y contraste de dos reflectores en las pasadas axial y lateral', async ({ page }, info) => {
  const b = bmodeBeam(CONVEX_C35_PROFILE, { harmonic: false });
  const tr = CONVEX_C35_PROFILE.geometry;
  const width = tr.lines,
    height = 1024,
    depth = 180,
    focus = 90,
    dz = depth / height;
  const rows = [256, 512, 768];
  const first = axialSigmaMm(dz / 2, b) / dz;
  // Campo complejo antes de C. La entrada no incluye propagación ni ruido.
  const profiles = await page.evaluate(
    ({ width, height, rows, vertex, axial, lateral, first, slope, depth, focus, tr, b, cone }) => {
      const context = document.createElement('canvas').getContext('webgl2');
      if (!context) throw Error('El fantoma C35 necesita WebGL 2');
      const gl = context;
      if (!gl.getExtension('EXT_color_buffer_float') || !gl.getExtension('OES_texture_float_linear'))
        throw Error('Se requiere soporte de texturas flotantes');
      gl.viewport(0, 0, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
      function pass(source: string) {
        const program = gl.createProgram();
        for (const [type, code] of [
          [gl.VERTEX_SHADER, vertex],
          [gl.FRAGMENT_SHADER, source],
        ] as const) {
          const shader = gl.createShader(type)!;
          gl.shaderSource(shader, code);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader)!);
          gl.attachShader(program, shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program)!);
        gl.useProgram(program);
        const u = (name: string) => gl.getUniformLocation(program, name);
        gl.uniform2f(u('uTexel'), 1 / width, 1 / height);
        return u;
      }
      function texture(data: Float32Array<ArrayBuffer> | null, scalar = false) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, scalar ? gl.R32F : gl.RG32F, width, height, 0, scalar ? gl.RED : gl.RG, gl.FLOAT, data);
        return tex;
      }
      function draw(target: WebGLTexture) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('Destino incompleto');
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (gl.getError() !== gl.NO_ERROR) throw Error('Error en la pasada del fantoma');
      }
      const raw = new Float32Array(width * height * 2);
      for (const y of rows) {
        raw[2 * (width * y + 48)] = 1;
        raw[2 * (width * y + 144)] = 0.25;
      }
      const field = texture(null),
        env = texture(null, true);
      texture(raw);
      const a = pass(axial);
      gl.uniform2f(a('uSigmaTexels'), first, slope);
      draw(field);
      gl.bindTexture(gl.TEXTURE_2D, field);
      gl.activeTexture(gl.TEXTURE1);
      texture(null); // Sin ruido, pedestal, sombras ni réplicas.
      const u = pass(lateral);
      for (const name of ['uRxNoise', 'uShadow', 'uCoupling', 'uTrans']) gl.uniform1i(u(name), 1);
      gl.uniform1f(u('uDepth'), depth);
      gl.uniform1f(u('uCurvR'), tr.curvatureRadius);
      gl.uniform1f(u('uHalfSector'), tr.halfSector);
      gl.uniform1f(u('uLinesF'), width);
      gl.uniform4f(u('uFocus'), focus, 0, 0, 0);
      gl.uniform4f(u('uBeam'), b.k * b.lambdaMm, cone, b.apertureRxMaxMm, b.fNumberRxMin);
      gl.uniform4f(u('uBeamTx'), b.kTx * b.lambdaTxMm * b.txConeFraction, b.txScale, b.downshiftTxPerMm, b.downshiftRxPerMm);
      draw(env);
      const pixels = new Float32Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Lectura fallida del fantoma');
      const at = (x: number, y: number) => pixels[4 * (width * y + x)];
      return rows.map((y) => ({
        y,
        axial: Array.from({ length: 25 }, (_, i) => at(48, y + i - 12)),
        lateral: Array.from({ length: 29 }, (_, i) => at(48 + i - 14, y)),
        db: 20 * Math.log10(at(48, y) / at(144, y)),
      }));
    },
    {
      width,
      height,
      rows,
      vertex: VERT,
      axial: FRAG_AXIAL,
      lateral: FRAG_LATERAL,
      first,
      slope: axialSigmaMm(1.5 * dz, b) / dz - first,
      depth,
      focus,
      tr,
      b,
      cone: b.txConeFraction * txApertureMm(focus, b),
    },
  );
  const results = profiles.map(({ y, axial, lateral, db }) => {
    const r = (y + 0.5) * dz;
    const pitch = ((tr.curvatureRadius + r) * 2 * tr.halfSector) / (width - 1);
    function measure(profile: number[], step: number, nominal: number) {
      const { widthMm, peakPositionMm } = envelopeFwhm(
        profile.map((_, i) => (i - (profile.length - 1) / 2) * step),
        profile,
      );
      expect(peakPositionMm).toBe(0);
      expect(Math.abs(widthMm - nominal)).toBeLessThan(step);
      return { widthMm, nominal, step };
    }
    expect(Math.abs(db - 20 * Math.log10(4))).toBeLessThan(0.01);
    return {
      r,
      db,
      axial: measure(axial, dz, Math.sqrt(8 * Math.log(2)) * axialSigmaMm(r, b)),
      lateral: measure(lateral, pitch, lateralFwhmMm(r, focus, b)),
    };
  });
  await info.attach('respuesta C35', { body: JSON.stringify(results), contentType: 'application/json' });
});
