import { expect, test } from '@playwright/test';
import { FRAG_SCANCONVERT } from '../src/ultrasound/shaders/passes.glsl';
import { budget } from './support';

test('la prioridad B protege tejido brillante aun con clutter potente y conserva flujo oscuro', async ({ page }, info) => {
  budget(120_000, 0);
  const uniform = [0.2, 0.8].flatMap((grey) =>
    [0.01, 0.2, 1, 1000].flatMap((power) => [-1, 1].map((sign) => ({ grey, around: grey, power, sign }))),
  );
  // Un grano de moteado suelto no decide (decisión 557): el brillante dentro del vaso se colorea y el oscuro dentro del tejido no
  // Entrada gradual hacia fuera (decisión 592): a media banda de potencia (0,0875 con umbral 0,1) o de gris (0,5625 con
  // prioridad 0,5) el color cubre la mitad; lo que pasaba el corte duro sigue opaco y el tejido brillante, intacto.
  const graded = [
    { grey: 0.2, around: 0.2, power: 0.0875, sign: 1, opacity: 0.5 },
    { grey: 0.2, around: 0.2, power: 0.075, sign: 1, opacity: 0 },
    { grey: 0.2, around: 0.2, power: 0.1, sign: -1, opacity: 1 },
    { grey: 0.5625, around: 0.5625, power: 1, sign: -1, opacity: 0.5 },
    { grey: 0.49, around: 0.49, power: 1, sign: 1, opacity: 1 },
    { grey: 0.625, around: 0.625, power: 1, sign: 1, opacity: 0 },
  ];
  const samples: {
    grey: number;
    around: number;
    power: number;
    sign: number;
    opacity?: number;
    ramp?: [number, number];
    band?: 'axial' | 'lateral';
    depth?: number;
  }[] = [
    ...uniform,
    { grey: 0.8, around: 0.2, power: 1, sign: 1 },
    { grey: 0.2, around: 0.8, power: 1, sign: 1 },
    ...graded,
    // Dos filas separadas 1 px. El umbral medio (0,0875) corta la rampa a 1/4 o 3/4 del píxel.
    // La banda smoothstep es simétrica, así que su integral deja 3/4 o 1/4 del mapa.
    { grey: 0.2, around: 0.2, power: 0, sign: 1, ramp: [0, 0.35], opacity: 0.75 },
    { grey: 0.2, around: 0.2, power: 0, sign: -1, ramp: [0, 0.35 / 3], opacity: 0.25 },
    { grey: 0.8, around: 0.8, power: 0, sign: 1, ramp: [0.35, 0], opacity: 0 },
    { grey: 0.2, around: 0.2, power: 0, sign: 1, ramp: [-0.35, 0.35], opacity: 0 },
  ];
  // Una franja continua sí decide (608). El mismo eco a 6 y 10 cm de profundidad,
  // con pared brillante entre dos luces o luz oscura entre dos paredes.
  for (const depth of [60, 100]) {
    for (const band of ['axial', 'lateral'] as const) {
      samples.push(
        { grey: 0.8, around: 0.2, power: 1, sign: 1, opacity: 0, band, depth },
        { grey: 0.2, around: 0.8, power: 1, sign: -1, opacity: 1, band, depth },
      );
    }
  }
  const result = await page.evaluate(
    ({ shader, samples }) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const gl = canvas.getContext('webgl2', { antialias: false })!;
      if (!gl.getExtension('OES_texture_float_linear')) throw Error('El ensayo necesita interpolación de texturas de coma flotante');
      const compile = (kind: number, source: string) => {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)!);
        return s;
      };
      const vertex = compile(
        gl.VERTEX_SHADER,
        '#version 300 es\nout vec2 vUv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);vUv=p;gl_Position=vec4(p*2.-1.,0.,1.);}',
      );
      const fragment = compile(gl.FRAGMENT_SHADER, shader);
      const program = gl.createProgram();
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program)!);
      gl.useProgram(program);
      gl.disable(gl.DITHER);
      gl.viewport(0, 0, 1, 1);
      const u = (name: string) => gl.getUniformLocation(program, name);
      for (const [name, value] of Object.entries({
        uScale: 1,
        uCurvR: 60, // A 1,5 mm de profundidad la curvatura dentro del píxel es < 0,003 mm.
        uPrf: 1000,
        uColorThreshold: 0.1,
        uColorPriority: 0.5,
        uGainDb: 0,
        uRefDb: 0,
        uNominalTgcDbPerCm: 0,
        uTgcCapDb: 0,
        uDynRange: 60,
        uGreyCurve: 1,
      }))
        gl.uniform1f(u(name), value);
      gl.uniform1fv(u('uTgc[0]'), new Float32Array(8));
      gl.uniform2f(u('uCanvas'), 1, 1);
      gl.uniform1i(u('uColorOn'), 1);
      gl.uniform1i(u('uColorInvert'), 0);
      const textures = [0, 1].map((unit) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        const filter = unit === 1 ? gl.LINEAR : gl.NEAREST;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        return t;
      });
      gl.uniform1i(u('uEnv'), 0);
      gl.uniform1i(u('uColor'), 1);
      const pixels = samples.map((s) => {
        // Inversa analítica del mapa gris configurado: 2^((20log10(env)+60)/60)-1.
        const env = (grey: number) => 10 ** ((Math.log2(1 + grey) * 60 - 60) / 20);
        // Sin franja, solo el téxel de uv = (0,5; 0,15) lleva el gris propio.
        const N = 255;
        const depth = s.depth ?? 1.5,
          halfSector = s.band ? 0.6 : 1;
        gl.uniform1f(u('uDepth'), s.band ? 2 * depth : 10);
        gl.uniform1f(u('uHalfSector'), halfSector);
        gl.uniform2f(u('uApex'), 0.5, 0.5 - 60 - depth);
        gl.uniform4f(u('uBox'), -halfSector, halfSector, depth - 1, depth + 1);
        // En el sector de 1,2 rad el centro de la franja está en (0,5; 0,5).
        // Semianchos en mm entre el paso propuesto y el anterior, incluso al redondear al téxel.
        const inside = (i: number) => {
          if (!s.depth) return i === 38 * N + 127;
          if (s.band === 'axial') return (Math.abs(Math.floor(i / N) - 127) * 2 * s.depth) / N <= 0.8;
          return (Math.abs((i % N) - 127) * 1.2 * (60 + s.depth)) / N <= 1.2;
        };
        const texels = Array.from({ length: N * N }, (_, i) => [env(inside(i) ? s.grey : s.around), 0, 0, 1]).flat();
        for (const [unit, size, data] of [
          [0, N, texels],
          [1, 1, (s.ramp ?? [s.power]).flatMap((v) => [0, s.sign * v, 0, 0])],
        ] as const) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, size, data.length / (size * 4), 0, gl.RGBA, gl.FLOAT, new Float32Array(data));
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return [...px];
      });
      const error = gl.getError();
      textures.forEach((t) => gl.deleteTexture(t));
      gl.deleteProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return { pixels, error };
    },
    { shader: FRAG_SCANCONVERT, samples },
  );
  await info.attach('prioridad-scanconvert.json', { body: JSON.stringify({ samples, ...result }), contentType: 'application/json' });
  expect(result.error).toBe(0);
  for (const [i, s] of samples.entries()) {
    const px = result.pixels[i];
    expect(Math.abs(px[3] - Math.round(s.grey * 255)), JSON.stringify(s)).toBeLessThanOrEqual(1);
    if (s.opacity !== undefined) {
      if (s.opacity > 0) expect(s.sign * (px[0] - px[2]), JSON.stringify(s)).toBeGreaterThan(0);
      else expect(px[0], JSON.stringify(s)).toEqual(px[2]);
      // El canal dominante del mapa a media escala (rojo 1, azul 1; raíz de 0,5) mezclado con el gris del píxel.
      const full = Math.sqrt(0.5) * 255,
        grey = s.grey * 255;
      expect(Math.abs(px[s.sign > 0 ? 0 : 2] - (grey + s.opacity * (full - grey))), JSON.stringify(s)).toBeLessThanOrEqual(3);
    } else if (s.around >= 0.5 || s.power <= 0.1)
      for (const c of px.slice(0, 3)) expect(Math.abs(c - Math.round(s.grey * 255)), JSON.stringify(s)).toBeLessThanOrEqual(1);
    else {
      expect(Math.max(...px.slice(0, 3)) - Math.min(...px.slice(0, 3))).toBeGreaterThan(50);
      expect(s.sign > 0 ? px[0] > px[2] : px[2] > px[0]).toBe(true);
    }
  }
});
