import { expect, it } from 'vitest';
import { shaderCosts } from '../../tools/anatomy/s0028-shader-metrics';
import { minifyGlslBody } from '../../tools/build/glslMinify';
import { RIGID_BASE } from '../anatomy/gpu/anatomy.glsl';
import { BEHIND_HEART_GLSL } from '../anatomy/gpu/s0028Heart.glsl';
import { personShader } from '../anatomy/gpu/personShader';
import { s0028PleuraBounce, s0028PleuraGain, s0028PleuraReturn } from '../anatomy/gpu/s0028Wall.glsl';
import { Interface } from '../anatomy/interfaces';
import { S0028_INTERFACE_LOOK } from '../anatomy/people/s0028/gpu';
import { S0028_FLANK_SUPPORT, S0028_RENAL_SUPPORT } from '../anatomy/people/s0028/respiratorySupport';
import * as PASSES from '../ultrasound/shaders/passes.glsl';
import { S0028_BUNDLE as bundle } from './support/legacyPerson/anatomyBundle';

it('s0028 sustituye W global en todos los consumidores alcanzables y lee cuatro soportes geométricos', () => {
  const source = personShader(PASSES.FRAG_RAWFIELD_CLASS, { person: 's0028', bundle });
  expect(source).not.toMatch(/uWall\.x\s*\+\s*uWall\.y\s*\+\s*uWall\.z|skin\s*\+\s*uWall\.y\s*\+\s*uWall\.z/);
  expect(source).toContain('s28WallKnown');
  expect(source).toContain('s28WallAt');
  // Regla directa: sin Newton ni carta S−dN en GPU; la inversa queda offline.
  expect(source).not.toMatch(/s28Solve|s28Chart|S28_CHART_OFF/);
  // Negativo: un consumidor nuevo con W global no se especializa.
  const legacy = PASSES.FRAG_RAWFIELD_CLASS.replace(
    '\nvoid main() {',
    '\nfloat legacyWall(){return uWall.x + uWall.y + uWall.z;}\nvoid main() {',
  );
  expect(legacy).not.toBe(PASSES.FRAG_RAWFIELD_CLASS);
  expect(() => personShader(legacy, { person: 's0028', bundle })).toThrow(/W global/);
});

it('s0028 dibuja las fascias de la pared con reflectividad uniforme y solo refleja como espejo la base del pulmón (366, 362)', () => {
  const echo = personShader(PASSES.FRAG_RAWFIELD, { person: 's0028', bundle });
  // La ganancia por cara de la fuente común varía a lo largo de la fascia (exp de un ruido); la de s0028 es constante.
  expect(echo.match(/\(vec3 m,\s*int face\)\s*\{return 1\.0;\}/g)).toHaveLength(1);
  expect(PASSES.FRAG_RAWFIELD).toMatch(/\(vec3 m,\s*int face\)\s*\{\s*if \(face </);
  // El espejo pleural queda detrás de una guarda propia: una cara que no mira hacia los pies se trata como gas.
  const hits = personShader(PASSES.FRAG_TRANS_HITS, { person: 's0028', bundle });
  // y el pulmón pegado al corazón, cuyo espejo `mirrorDb` casi apaga: la sombra sucia dibujaba gris donde el eco real es negro (545)
  expect(hits).toContain('(gasSeg >= 0.0 || c.n.z > -0.5 || abs(m.x) < 20.0) && dot(c.n, c.n) < 2.0) { if (gasSeg < 0.0)');
  expect(hits).toContain('*(1.0+step(0.5,' + BEHIND_HEART_GLSL);
  expect(PASSES.FRAG_TRANS_HITS).not.toMatch(/c\.n\.z > -0\.5/);
});

it('la cara del pulmón que no hace espejo es una línea lisa, en las dos miradas y también compactada (547)', () => {
  // Antes de los tres ruidos del gas intestinal: donde empieza el pulmón, con ganancia según la incidencia y sin colas de cometa.
  // El signo negativo del peso de la estría le da su propia cola (`GAS_FACE.smoothFaceTail`, decisión 573).
  const pleura =
    /vec3\s+bowelGas\([^)]*\)\s*\{\s*vec3 hitMat=toMaterial\(p\);\s*float lungGapMm=s28PT\(hitMat,2\);\s*if\(lungGapMm<1\.0\)\{[^}]*smoothstep\(0\.35,0\.85,beamCos\),mix\(diffusePart,1\.0,max\(0\.0,2\.0\*pleuralCos\*pleuralCos-1\.0\)\)-2\.0\);\s*\}/;
  const sources = [PASSES.FRAG_RAWFIELD, PASSES.FRAG_RAWFIELD_STEERED];
  for (const source of sources) {
    expect(personShader(source, { person: 's0028', bundle })).toMatch(pleura);
    expect(personShader(minifyGlslBody([source], [], undefined, 'join'), { person: 's0028', bundle })).toMatch(pleura);
    // La fuente común no la lleva.
    expect(source).not.toMatch(/lungGapMm/);
  }
});

it('cada retorno especular pierde la proyección que no vuelve a la sonda (628)', () => {
  for (const deg of [0, 10, 25, 40, 45, 60, 90]) {
    const incidence = (deg * Math.PI) / 180;
    expect(s0028PleuraReturn(Math.cos(incidence))).toBeCloseTo(Math.max(0, Math.cos(2 * incidence)), 12);
  }
  expect(s0028PleuraReturn(-1)).toBe(0);
  expect(s0028PleuraReturn(1.1)).toBe(1);
});

it('el retorno varía con el parche material, se acumula por vuelta y conserva el máximo normal (629)', () => {
  for (const texture of [0, 0.2, 0.5, 0.8, 1]) {
    expect(s0028PleuraBounce(1, texture)).toBe(1);
    for (let angle = 0; angle <= 90; angle++) {
      const rad = (angle * Math.PI) / 180;
      const weight = s0028PleuraBounce(Math.cos(rad), texture);
      expect(weight).toBeGreaterThanOrEqual(0.35);
      expect(weight).toBeLessThanOrEqual(1);
      if (texture === 0.5) expect(weight).toBeCloseTo(0.5 + 0.5 * Math.max(0, Math.cos(2 * rad)), 12);
    }
  }
  const lo = s0028PleuraBounce(0.7, 0),
    hi = s0028PleuraBounce(0.7, 1);
  expect(hi ** 2 / lo ** 2).toBeGreaterThan(hi / lo);
  for (const source of [PASSES.FRAG_RAWFIELD_ECHO, PASSES.FRAG_RAWFIELD_ECHO_STEERED]) {
    const shader = personShader(source, { person: 's0028', bundle });
    expect(shader).toContain('vec3 patchMm=mix(hitMat,nearMat,0.5*backMm)');
    expect(shader).toContain('mix(0.35,0.65,smoothstep(0.2,0.8,valueNoise(patchMm/3.0,uSeed+37.0)))');
  }
});

it('s0028 conserva la ganancia pleural intercostal y quita el exceso medial en las tres miradas', () => {
  // [ESTIMADO] Calibrado mirando la GPU real (criterio del responsable): con la ganancia intercostal la línea tras la cava era
  // una banda blanca gruesa. El reparto medial queda entre −10 y −13 dB respecto al lateral.
  const medial = s0028PleuraGain(-8, 1);
  const cut = 20 * Math.log10(medial / 8);
  expect(cut).toBeLessThan(-10);
  expect(cut).toBeGreaterThan(-13);
  // La cara lisa usa la misma interfaz que el espejo: su ganancia de aspecto (587) también la alcanza. Nivel neto frente al de
  // antes (8, sin ganancia): la intercostal −7,5 dB, aún en el blanco; la medial −18,8 dB, una línea fina.
  const look = S0028_INTERFACE_LOOK[Interface.Pleura].gain;
  expect(20 * Math.log10(look)).toBeCloseTo(-7.54, 1);
  expect(cut + 20 * Math.log10(look)).toBeLessThan(-17.5);
  expect(cut + 20 * Math.log10(look)).toBeGreaterThan(-20);
  expect(s0028PleuraGain(15, 1)).toBe(medial);
  expect(s0028PleuraGain(-20, 1)).toBeCloseTo((medial + 8) / 2);
  for (const x of [-120, -25, 25, 120]) {
    expect(s0028PleuraGain(x, 1)).toBe(8);
    expect(s0028PleuraGain(x, 0.6)).toBeCloseTo(4);
    expect(s0028PleuraGain(x, 0.35)).toBe(0);
  }
  const { FRAG_RAWFIELD, FRAG_RAWFIELD_STEERED, FRAG_RAWFIELD_CACHED, FRAG_RAWFIELD_CACHED_STEERED } = PASSES;
  for (const source of [FRAG_RAWFIELD, FRAG_RAWFIELD_STEERED, FRAG_RAWFIELD_CACHED, FRAG_RAWFIELD_CACHED_STEERED]) {
    for (const variant of [source, minifyGlslBody([source], [], undefined, 'join')]) {
      expect(personShader(variant, { person: 's0028', bundle })).toContain(
        `mix(${medial},8.0,smoothstep(15.0,25.0,abs(p.x)))*smoothstep(0.35,0.85,beamCos),mix(diffusePart,1.0,max(0.0,2.0*pleuralCos*pleuralCos-1.0))-2.0)`,
      );
    }
  }
});

it('cada cara usa su propia normal en la grasa perirrenal: ni el hueso ni el peritoneo toman la del riñón (549)', () => {
  // El hueso va antes que las ramas por tejido, y la normal del riñón solo sirve a las caras del riñón.
  const boneFirst = /vec3 g;\s*if\(c\.iface==IF_RIB\)\{\s*vec2 t=vec2\(3\.0,0\.0\);/;
  const perirenalTissue = /c\.iface\s*==\s*IF_RENAL_CAPSULE\s*\|\|\s*c\.tissue\s*==\s*T_PERIRENAL/;
  for (const source of [PASSES.FRAG_RAWFIELD, PASSES.FRAG_RAWFIELD_STEERED, PASSES.FRAG_QUERY]) {
    // Control: la fuente común sí decide por el tejido.
    expect(source).toMatch(perirenalTissue);
    for (const variant of [source, minifyGlslBody([source], [], undefined, 'join')]) {
      const own = personShader(variant, { person: 's0028', bundle });
      expect(own).toMatch(boneFirst);
      expect(own).not.toMatch(perirenalTissue);
    }
  }
});

it('el disco y la cortical comparten la distancia y las seis muestras de la normal, también tras compactar', () => {
  for (const source of [PASSES.FRAG_RAWFIELD_CLASS, PASSES.FRAG_RAWFIELD, PASSES.FRAG_QUERY]) {
    for (const variant of [source, minifyGlslBody([source], [], undefined, 'join')]) {
      const own = personShader(variant, { person: 's0028', bundle });
      expect(own).toContain('vec2 disc=s28DiscProfile(m,cort,c.tissue);');
      expect(own).toContain('c.tissue=T_CARTILAGE;c.bd=min(cort,disc.x);return c;');
      expect(own).toContain('cort=disc.y;');
      expect(own).toContain('return s28DiscProfile(m,min(thoracicSdf(m),abdominalAtlasValue(m,8).x),k).y;');
      expect(own.match(/ribSd\(m[+-]t\.[xy]{3},c\.tissue\)/g)).toHaveLength(6);
    }
  }
});

it('rechaza el sampler 17 en ECHO usando el contrato real intacto', () => {
  const rows = shaderCosts((source) => {
    const changed = personShader(source, { person: 's0028', bundle });
    return source === PASSES.FRAG_RAWFIELD_ECHO ? changed + '\nuniform sampler2D uForbiddenWall;' : changed;
  });
  const echo = rows.find((row) => row.name === 'FRAG_RAWFIELD_ECHO');
  expect(echo?.specialized.samplers).toBe(17);
  expect(echo?.specialized.pass).toBe(false);
});

it('especializa los programas s0028 después de compactar GLSL para producción', () => {
  for (const name of [
    'FRAG_RAWFIELD',
    'FRAG_RAWFIELD_ECHO',
    'FRAG_RAWFIELD_CLASS',
    'FRAG_RAWFIELD_ELEVATION',
    'FRAG_RAWFIELD_GRADIENT',
    'FRAG_TRANS_HITS',
    'FRAG_TRANS_HITS_GRID',
    'FRAG_COLOR',
  ] as const) {
    const compact = minifyGlslBody([PASSES[name]], [], undefined, 'join');
    const specialized = personShader(compact, { person: 's0028', bundle });
    expect(specialized, name).toContain('s28WallAt');
    // P3 r3: dueños y material abdominal sin el bucle de cuatro campos, también compactado. Desde la decisión 350 los tubos ya no
    // se anulan dentro del riñón: sus vasos renales están en el marco de su máscara.
    expect(specialized, name).toContain('s28POwn(m,q,valid,k,od,b,e)');
    expect(specialized, name).not.toMatch(/tubeCandidates\(m\);if\(renal\)/);
    expect(specialized, name).toContain('bool s28PAbdomen(');
    expect(specialized, name).not.toMatch(/uWall\.x\s*\+\s*uWall\.y\s*\+\s*uWall\.z/);
  }
});

it('el corazón s0028 sale de sus propios campos y no del esquema ni de la cúpula de la otra persona (decisiones 356 y 545)', () => {
  const source = personShader(PASSES.FRAG_RAWFIELD_CLASS, { person: 's0028', bundle });
  // Las distancias se leen una vez, en el punto del reposo: deciden la cavidad, la pared y el ostio de la cava.
  expect(source).toContain('bool s28HeartRegion=k==15||((k<0||k==17)&&nearGreatVessels(m));');
  expect(source).toContain('if(s28HeartRegion){s28Q=heartMaterial(m);s28H=heartRest(s28Q);}');
  expect(source).toContain('if((k==15||min(s28H.x,s28H.y)<0.0)&&heartAt(m,s28Q,s28H,k==15?od:1.0,c))return;');
  expect(source).not.toMatch(/float dome=sdDome\(m,c\.n\)/);
  // El mismo borde frena la unión y el tubo. Fuera del saco solo puede recortar la cava, nunca prolongar la aurícula.
  expect(source).toContain('float sep=beyondAtrialSeptum(s28Q),ra=s28H.x;');
  expect(source).toContain('float s28OstialBand=min(sep,22.0-s28Q.z);');
  expect(source).toContain('if(k==15||s28OstialBand>-4.0||sep>=0.0){');
  expect(source).toContain('float s28OstialRim=max(sep,mix(smoothMin(ra,bestD,4.0),ra,smoothstep(-4.0,0.0,s28OstialBand)));');
  expect(source).toContain('float ostium=k==15?max(ra-4.0,s28OstialRim):1e3;');
  expect(source).toContain('ivc=vec3(ostium,float(s28OstialRim>=0.0||(ostium>=0.0&&bestD>=0.0)),-s28OstialRim);');
  // El grano, las caras y el espejo del corazón son solo de esta persona.
  expect(PASSES.FRAG_RAWFIELD_ECHO).toContain('float heartLook(inout vec3 m, int tissue, vec3 beam) { return 1.0; }');
  expect(personShader(PASSES.FRAG_RAWFIELD_ECHO, { person: 's0028', bundle })).toContain('p=heartMaterial(p);');
  expect(personShader(PASSES.FRAG_RAWFIELD_ECHO, { person: 'current' })).toContain(
    'float heartLook(inout vec3 m, int tissue, vec3 beam) { return 1.0; }',
  );
  // El espejo pierde también lo que vuelve a la piel, con la dirección reflejada que A1 ya leyó: ni una lectura de textura más (565).
  const segments = personShader(PASSES.FRAG_TRANS_SEGMENTS, { person: 's0028', bundle });
  expect(segments).toContain(
    'float mirrorDb(vec3 m,vec3 u){' +
      'return mix(0.5,35.00000,max(max(0.8-0.02*abs(m.x),1.0-smoothstep(100.00000,145.00000,' +
      'gl_FragCoord.y/uCoarseN*uDepth/max(-dot(u,uAxial),0.01))),' +
      BEHIND_HEART_GLSL,
  );
  expect(segments).toContain('db = mirrorDb(toMaterial(p),h1.xyz);');
  expect(personShader(PASSES.FRAG_TRANS_SEGMENTS, { person: 'current' })).toContain('db = mirrorDb(toMaterial(p));');
});

it('detrás de la pleura que hace espejo hay cola sucia, y las réplicas dependen de la incidencia (565)', () => {
  const at = (source: string, person: 's0028' | 'current') =>
    personShader(source, person === 's0028' ? { person, bundle } : { person }).replace(/\s+/g, '');
  const tail = 'gasSeg=float(s);gasKind=1.5;';
  // Sin espejo, la pleura proyecta parte de R_t en cada vuelta (628). El gas intestinal conserva R_t.
  const look0 = 'pow((mirrorHit<0.0?PLEURA_RT*clamp(2.0+g.z,0.0,1.0):PLEURA_RT*exp(-(0.5+0.5*dot(dir,dir0))/0.06)),float(';
  const steered = 'pow((sMirror<0.0?PLEURA_RT*clamp(2.0+g.z,0.0,1.0):PLEURA_RT*exp(-(0.5+0.5*dot(dir,dirK))/0.06)),float(';
  for (const source of [PASSES.FRAG_TRANS_HITS, PASSES.FRAG_TRANS_HITS_INITIAL]) {
    expect(at(source, 's0028').split(tail)).toHaveLength(2);
    expect(at(source, 'current')).not.toContain(tail);
  }
  expect(at(PASSES.FRAG_RAWFIELD_ECHO, 's0028')).toContain(look0);
  expect(at(PASSES.FRAG_RAWFIELD_ECHO, 's0028')).toContain('if(t1.w>1.0){');
  expect(at(PASSES.FRAG_RAWFIELD_ECHO, 's0028')).not.toContain('if(t1.w>1.5){');
  expect(at(PASSES.FRAG_RAWFIELD_STEERED, 's0028')).toContain(steered);
  // La otra persona conserva la serie fija.
  for (const source of [PASSES.FRAG_RAWFIELD_ECHO, PASSES.FRAG_RAWFIELD_STEERED]) {
    expect(at(source, 'current')).toContain('pow(0.5,float(');
    expect(at(source, 'current')).not.toContain('PLEURA_RT*exp(');
  }
});

it('sin cortina pulmonar procedural en s0028: A0 no toma la pared regional por pleura ni B pone aire bajo ella', () => {
  // Gemelo de lungEdgeMm (null) e inLungRecess (pulmón fuente) de la CPU desde r2a.
  for (const name of ['FRAG_TRANS_HITS', 'FRAG_TRANS_HITS_INITIAL', 'FRAG_RAWFIELD', 'FRAG_RAWFIELD_ECHO']) {
    const source = Object.entries(PASSES).find(([key]) => key === name)?.[1];
    if (typeof source !== 'string') throw new Error('Programa ausente');
    const specialized = personShader(source, { person: 's0028', bundle });
    if (/lungCurtainEdgeMm\s*\(/.test(source)) expect(specialized, name).toContain('float lungCurtainEdgeMm(vec3 m){return -1000.0;}');
    if (/bool\s+inLungRecess\s*\(/.test(source)) expect(specialized, name).toContain('return s28PT(m,2)<0.0;');
    expect(specialized, name).not.toMatch(/m\.z\s*-\s*min\(uCurtain\.x,\s*domeHeight/);
  }
});

it('la reverberación tras gas no eleva bases negativas, en el default ni en s0028: sin NaN detrás del pulmón o del gas', () => {
  // pow(x, 2) con x < 0 es indefinido en GLSL ES; Metal da NaN y B lo extendía desde el gas hasta el final de la línea. Desde la
  // decisión 325 la fuente compartida eleva con z·z; se vigila la forma, no un texto que ya no existe.
  const loop = /for\s*\(\s*int k\s*=\s*2;\s*k\s*<=\s*4;\s*k\+\+\s*\)/;
  const negative = /pow\(\s*\(\s*[rs]\s*-[^,;]*\)\s*\/\s*1\.2\s*,\s*2\.0\s*\)/;
  const names = Object.entries(PASSES)
    .filter(([, s]) => typeof s === 'string' && loop.test(s))
    .map(([n]) => n);
  // Con dientes: las réplicas de B y de la mirada dirigida se analizan siempre (13 programas el 26-11-2026).
  expect(names).toEqual(expect.arrayContaining(['FRAG_RAWFIELD', 'FRAG_RAWFIELD_STEERED', 'STEERED_FIELD_GLSL']));
  for (const name of names) {
    const source = PASSES[name as keyof typeof PASSES] as string;
    // El default es la fuente tal cual: la especialización solo toca s0028.
    expect(personShader(source, { person: 'current' }), name).toBe(source);
    for (const glsl of [source, personShader(source, { person: 's0028', bundle })]) {
      expect(glsl, name).not.toMatch(negative);
      expect(glsl, name).toMatch(/exp\(\s*-0\.5\s*\*\s*z\s*\*\s*z\s*\)/);
    }
  }
  // También en el GLSL compactado de producción.
  const compact = personShader(minifyGlslBody([PASSES.FRAG_RAWFIELD], [], undefined, 'join'), { person: 's0028', bundle });
  expect(compact).not.toMatch(negative);
  expect(compact).toContain('exp(-0.5*z*z)');
});

it('la GPU s0028 conserva las rampas de pared y las compone con el apoyo interno (gemelo de la CPU)', () => {
  // s0028RespiratoryWall / rampAt (s0028Wall.ts): celda D/E smoothstep(0, 25, −τ − cara interna); U o añadida (559) smoothstep(p10, p90, −τ)
  // con la fila de la proyección recortada a [0, 180] y una lectura filtrada en la columna derivada.
  const source = personShader(PASSES.FRAG_RAWFIELD, { person: 's0028', bundle });
  const [x, y, z] = bundle.wallDerived.ramps.placement;
  expect(source).toContain(
    `vec2 s28Ramp(float row){\n  return textureLod(uAbdominalAtlas,(vec3(${x}.0+row,${y}.0,${z}.0)+0.5)/vec3(textureSize(uAbdominalAtlas,0)),0.0).rg;\n}`,
  );
  expect(source).toMatch(
    /vec4 b=s28WallSurface\(rc,o,i,e,f\);\s*float w;\s*if\(s28Valid\(g,s,depth,b\)&&!addedCell\)w=smoothstep\(0\.0,25\.0,-depth-b\.z\);\s*else\{vec2 r=s28Ramp\(rc\.y\);w=smoothstep\(r\.x,r\.y,-depth\);\}/,
  );
  const flankDepth = S0028_FLANK_SUPPORT.depth.map((n) => n.toFixed(1)).join(',');
  expect(source).toContain(`if(a>=1.0)return smoothstep(${flankDepth},-depth);`);
  expect(source).toContain(`return a>0.0?mix(w,smoothstep(${flankDepth},-depth),a):w;`);
  expect(source).toContain(`if(flank>=1.0)return -g*smoothstepSlope(${flankDepth},-depth);`);
  expect(source).toContain(`float respWeight(vec3 m){
  float spine=smoothstep(uSpine.z+5.0,uSpine.z+35.0,length(s28SpineOffset(m)));
  return s28RespWall(m)*mix(spine,${S0028_RENAL_SUPPORT.follow},s28RenalSupport(m));
}`);
  expect(source).toMatch(
    /if\(s28Valid\(g,s,depth,b\)&&!addedCell\)gi=s28Grad\(e,f,g,xy\);\s*else\{ramp=s28Ramp\(rc\.y\);inside=-depth;gi=-g;\}/,
  );
  expect(personShader(PASSES.FRAG_RAWFIELD, { person: 'current' })).not.toContain('s28Ramp');
});

it('compresión rígida s0028 (r3): el perfil se evalúa sobre σ(d) con la tabla (κ, d₁, L) del tramo; el default no la lee', () => {
  for (const name of ['FRAG_RAWFIELD', 'FRAG_TRANS_HITS', 'FRAG_RAWFIELD_CLASS', 'FRAG_COLOR'] as const) {
    const source = personShader(PASSES[name], { person: 's0028', bundle });
    expect(source, name).toContain(`s28R=mix(sceneTexel(${RIGID_BASE}+i).xyz,sceneTexel(${RIGID_BASE}+i+1).xyz,t);`);
    expect(source, name).toContain(
      'float g=compressionProfile0(wall?depth:v.z+s28R.x*(depth-v.z-clamp(depth-s28R.y,0.0,s28R.z)),v,gd,gp);',
    );
    expect(source, name).toContain('gd*=wall?1.0:depth>s28R.y&&depth<s28R.y+s28R.z?0.0:s28R.x;');
    expect(PASSES[name], name).not.toContain('s28R');
  }
});
