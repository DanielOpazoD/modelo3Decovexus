import type { MutantManifest } from '../manifest';

/** Gemelo GLSL de la pared s0028 (P2). Sólo mutantes que detectan pruebas CPU o estáticas. */
export const s0028WallGlsl: MutantManifest = {
  module: 'src/anatomy/gpu/s0028Wall.glsl.ts',
  mutants: [
    {
      name: 'busqueda-GPU-en-bucle',
      origin: 'P2 r2b-U (decisión 320)',
      breaks: 'Un bucle GLSL en la lectura de la rampa (crecimiento que el JIT de SwiftShader no soporta) y una rampa distinta de la CPU.',
      from: 'vec2 s28Ramp(float row){\n',
      to: 'vec2 s28Ramp(float row){\n  for(int k=-8;k<=8;k++){vec4 o,i,e;vec2 f;vec4 b=s28WallSurface(vec2(0.0,row+float(k)),o,i,e,f);if(b.w>=0.0)return b.zz;}\n',
      tests: ['src/validation/s0028WallGpu.test.ts', 'src/validation/shaderLimits.test.ts'],
    },
    {
      name: 'rampa-U-nula-GPU',
      origin: 'P2 r2b-U (decisión 320)',
      breaks: 'La GPU pesa la celda U con 0 en vez de su rampa: el gemelo GLSL deja de coincidir con la CPU.',
      from: 'else{vec2 r=s28Ramp(rc.y);w=smoothstep(r.x,r.y,-depth);}',
      to: 'else{w=0.0;}',
      tests: ['src/validation/s0028WallGpu.test.ts', 'src/validation/shaderLimits.test.ts'],
    },
    {
      name: 'pleura-a-trozos',
      origin: 'decisión 547',
      breaks: 'La cara del pulmón vuelve a dibujarse como gas intestinal: el diafragma se corta antes de la pared posterior.',
      from: 'if(lungGapMm<1.0){',
      to: 'if(lungGapMm<-99.0){',
      tests: ['src/validation/s0028WallGpu.test.ts'],
    },
    {
      name: 'pleura-medial-saturada',
      origin: 'pulso completo de la decisión 573 tras la cava',
      breaks: 'La base medial vuelve a tener la ganancia intercostal y la línea se ensancha por recorte.',
      from: 'const PLEURA_GAIN = [2.2, 8] as const;',
      to: 'const PLEURA_GAIN = [8, 8] as const;',
      tests: ['src/validation/s0028WallGpu.test.ts'],
    },
    {
      name: 'hueso-con-la-normal-del-rinon',
      origin: 'decisión 549',
      breaks:
        'En la grasa perirrenal, el peritoneo y el hueso reflejan con la normal del riñón: una vértebra rozada sale como una mancha blanca.',
      from: "T_PERIRENAL/g, '')",
      to: "T_PERIRENAL/g, '$&')",
      tests: ['src/validation/s0028WallGpu.test.ts'],
    },
    {
      name: 'musculo-de-la-pared-claro',
      origin: 'decisión 390',
      breaks: 'El músculo de s0028 vuelve al fondo de la decisión 366: tan claro como la grasa, sin que destaquen sus estrías.',
      from: 'export const S0028_MUSCLE_BACKSCATTER = 0.06;',
      to: 'export const S0028_MUSCLE_BACKSCATTER = 0.24;',
      tests: ['src/validation/s0028TissueLook.test.ts'],
    },
  ],
};
