import { mix, smoothstep } from '../../core/vec3';
import { S0028_BUNDLE as B } from '../people/s0028/descriptor';
import { LUMBAR_AXIS, S0028_FLANK_SUPPORT, S0028_RENAL_SUPPORT } from '../people/s0028/respiratorySupport';
import { S0028_SCARPA_FRACTION } from '../people/s0028/solidsData';
import { S0028_TUBE_SEGMENTS } from '../people/s0028/vessels';
import { s0028SolidsShader } from './s0028Solids.glsl';

const offsets = (rows: readonly (readonly number[])[]) => rows.map((v) => `ivec3(${v.join(',')})`).join(',');

/**
 * Regla directa P2 (par GLSL de `s0028Wall.ts`, @twin s0028-pared): proyección EDT `p − τ·∇τ/|∇τ|²`, semilla polar y carta bilineal en la
 * reserva P1; identidad nearest independiente de la geometría D/E. La carta y los centros se leen con texelFetch y se
 * interpolan aquí, en el orden de la CPU: los huecos U son NaN y el filtro del hardware mezcla el corte z vecino (otra
 * tesela) aun con peso 0 (NaN·0 = NaN). Consulta: 7 EDT en cuartetos XY + 2 centros + 8 esquinas = 17 lecturas; el gradiente analítico
 * usa las mismas esquinas. Sin bucles: el Newton S−dN queda offline. El peso respiratorio de una celda U lee además la
 * rampa de su fila (bloque derivado E, una lectura filtrada: 18); el mapa E del contacto sólo vive en la CPU.
 */
const R = B.wallDerived.ramps.placement;
const glslFloat = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const renalEdges = S0028_RENAL_SUPPORT.lateral.map((x, i) =>
  [x, S0028_RENAL_SUPPORT.transverse[i], S0028_RENAL_SUPPORT.axial[i]].map(glslFloat).join(','),
);
const lumbarAxis = [LUMBAR_AXIS.anterior, LUMBAR_AXIS.caudal].map(glslFloat).join(',');
const renalFollow = glslFloat(S0028_RENAL_SUPPORT.follow);
const flankX = S0028_FLANK_SUPPORT.lateral.map(glslFloat);
const flankT = S0028_FLANK_SUPPORT.transverse.map(glslFloat);
const flankDepth = S0028_FLANK_SUPPORT.depth.map(glslFloat).join(',');

export const S0028_WALL_GLSL = /* glsl */ `
// Los ejes de s0028 son curvas repartidas en más tramos que los de la otra persona (decisión 354): su techo por tubo.
#undef MAX_TUBE_SEGMENTS
#define MAX_TUBE_SEGMENTS ${S0028_TUBE_SEGMENTS}
const ivec3 S28_WALL_OFF[16]=ivec3[](${offsets(B.wall.placements)});
vec2 s28Project(vec3 p,out float depth,out vec3 g,out vec3 s,out vec2 xy){
  depth=s28DepthAndGradient(p,g);
  s=p-depth*g/max(dot(g,g),0.000001);
  float row=clamp((s.z+210.0)/1.5,0.0,180.0),t=row-floor(row);
  int lo=int(floor(row)),hi=min(180,lo+1);
  float c0=texelFetch(uAbdominalAtlas,ivec3(${B.wall.centerOffset[0]},lo,${B.wall.centerOffset[2]}),0).g;
  float c1=texelFetch(uAbdominalAtlas,ivec3(${B.wall.centerOffset[0]},hi,${B.wall.centerOffset[2]}),0).g;
  xy=vec2(s.x,s.y-(c0*(1.0-t)+c1*t));
  return vec2(mod(atan(xy.y,xy.x),6.283185307179586)*81.48733086305042,row);
}
bool s28WallKnown(vec4 codes){
  return all(greaterThan(mod(floor(codes/8.0),4.0),vec4(0.0)))&&
    all(greaterThan(mod(floor(codes/32.0),4.0),vec4(0.0)))&&
    all(greaterThan(mod(floor(codes/128.0),4.0),vec4(0.0)));
}
// Esquinas 00,10,01,11 de la celda: la misma interpolación y la misma pendiente que chartCell (CPU).
float s28Mix(vec4 v,vec2 f){float a=v.x+f.x*(v.y-v.x),b=v.z+f.x*(v.w-v.z);return a+f.y*(b-a);}
vec2 s28Slope(vec4 v,vec2 f){float a=v.x+f.x*(v.y-v.x),b=v.z+f.x*(v.w-v.z);return vec2(v.y-v.x+f.y*((v.w-v.z)-(v.y-v.x)),b-a);}
// La última celda leída por s28WallSurface tiene alguna esquina estimada: lo consulta el reparto de dueños tras s28WallAt.
// El nombre va antes de «p» en orden alfabético: la extensión de la ABI GLSL numera los símbolos nuevos por orden y uno posterior
// movería los nombres de una extensión privada (personShaders.test.ts).
bool estimatedCell;
// Alguna esquina con el código 2040 (nodo añadido en 559): su pared se dibuja, pero el peso respiratorio sigue la rampa, como en U.
bool addedCell;
// xyz=fronteras, w=código nearest; U: w=-1 y fronteras NaN, sin fabricar una superficie.
vec4 s28WallSurface(vec2 rc,out vec4 outer,out vec4 inner,out vec4 iface,out vec2 f){
  float nan=uintBitsToFloat(0x7fc00000u);
  outer=vec4(nan);inner=vec4(nan);iface=vec4(nan);
  rc.x=mod(rc.x,512.0);rc.y=clamp(rc.y,0.0,180.0);
  ivec2 ij=ivec2(floor(rc));ij.y=min(179,ij.y);
  f=rc-vec2(ij);int band=ij.y/90;
  ivec3 at=S28_WALL_OFF[band*8+ij.x/64]+ivec3(ij.x%64,ij.y-band*90,0);
  vec4 e0=texelFetch(uAbdominalAtlas,at+ivec3(0,0,1),0),e1=texelFetch(uAbdominalAtlas,at+ivec3(1,0,1),0);
  vec4 e2=texelFetch(uAbdominalAtlas,at+ivec3(0,1,1),0),e3=texelFetch(uAbdominalAtlas,at+ivec3(1,1,1),0);
  vec4 codes=vec4(e0.g,e1.g,e2.g,e3.g);
  // Código E, E, E (bits 3–8 a uno) en alguna esquina: la celda es una estimación (par de estimated en la CPU).
  estimatedCell=any(equal(mod(floor(codes/8.0),64.0),vec4(63.0)));
  addedCell=any(greaterThan(codes,vec4(512.0)));
  if(!s28WallKnown(codes))return vec4(nan,nan,nan,-1.0);
  vec4 a=texelFetch(uAbdominalAtlas,at,0),b=texelFetch(uAbdominalAtlas,at+ivec3(1,0,0),0);
  vec4 c=texelFetch(uAbdominalAtlas,at+ivec3(0,1,0),0),d=texelFetch(uAbdominalAtlas,at+ivec3(1,1,0),0);
  outer=vec4(a.r,b.r,c.r,d.r);inner=vec4(a.g,b.g,c.g,d.g);iface=vec4(e0.r,e1.r,e2.r,e3.r);
  return vec4(s28Mix(outer,f),s28Mix(inner,f),s28Mix(iface,f),codes[(f.y>=0.5?2:0)+(f.x>=0.5?1:0)]);
}
bool s28Valid(vec3 g,vec3 s,float depth,vec4 b){return dot(g,g)>0.000001&&s.z>=-210.0&&s.z<=60.0&&depth<=6.0&&b.w>=0.0;}
// xyzw = outer/inner/interface/depth; con celda D/E vale a cualquier profundidad, nunca exige identidad muscular.
vec4 s28WallAt(vec3 p,out bool valid){
  float depth;vec3 g,s;vec2 xy,f;vec4 o,i,e;
  vec4 b=s28WallSurface(s28Project(p,depth,g,s,xy),o,i,e,f);
  valid=s28Valid(g,s,depth,b);
  return vec4(b.xyz,-depth)+uWall.w;
}
// Cara y distancia de una muestra de la pared conocida: piel, fascia superficial de la grasa (a S28_SCARPA de su espesor), vaina
// anterior (cara externa de la banda) y vaina posterior con el peritoneo (cara interna). La fascia se ve desde sus dos lados.
const float S28_SCARPA=${S0028_SCARPA_FRACTION.toFixed(2)};
void s28WallLayer(vec4 q,inout Cls c){
  if(q.w<q.x){
    c.tissue=T_FAT;c.bd=max(0.0,min(q.w-1.5,q.x-q.w));
    c.iface=IF_SKIN_FAT;c.ifd=q.w-1.5;
    float ds=abs(q.w-1.5-S28_SCARPA*(q.x-1.5)),df=q.x-q.w;
    if(ds<c.ifd){c.iface=IF_SCARPA;c.ifd=ds;}
    if(df<c.ifd){c.iface=IF_DEEP_FASCIA;c.ifd=df;}
    return;
  }
  float da=q.w-q.x,dp=q.y-q.w;
  c.tissue=T_MUSCLE;c.bd=max(0.0,min(da,dp));
  c.iface=da<dp?IF_DEEP_FASCIA:IF_PERITONEUM;c.ifd=abs(da<dp?da:dp);
}
float s28Inside(vec3 m){bool valid;vec4 q=s28WallAt(m,valid);return valid?q.w-q.z:-1000.0;}
// ∇(profundidad − frontera k), k: 0 externa, 1 interna, 2 interfaz: −∇τ − P(∂B/∂c·∇c + ∂B/∂f·∇f), P = I − ∇τ∇τᵀ/|∇τ|²;
// k=3, piel E a 1,5 mm: −∇τ. La pendiente bilineal sale de las mismas cuatro esquinas. Gemelo: s0028WallFaceGradient.
vec3 s28Grad(vec4 v,vec2 f,vec3 g,vec2 xy){
  vec2 slope=s28Slope(v,f);
  vec3 w=vec3(vec2(-xy.y,xy.x)*(81.48733086305042*slope.x/max(dot(xy,xy),0.000001)),slope.y/1.5);
  return -g-w+g*(dot(g,w)/dot(g,g));
}
vec3 s28FaceGradient(vec3 p,int k,out float sd,out bool valid){
  float depth;vec3 g,s;vec2 xy,f;vec4 o,i,e;
  vec2 rc=s28Project(p,depth,g,s,xy);
  if(k==3){sd=-depth+uWall.w-1.5;valid=true;return -g;}
  vec4 b=s28WallSurface(rc,o,i,e,f);
  valid=s28Valid(g,s,depth,b);sd=-1000.0;
  if(!valid)return vec3(0.0);
  vec4 v=k==0?o:k==1?i:e;sd=-depth-s28Mix(v,f);
  return s28Grad(v,f,g,xy);
}
// Rampa respiratoria de las celdas U (bloque derivado E): p10/p90 de la cara interna conocida de la fila, en la columna
// [${R.join(',')}] del atlas. El filtro lineal a lo largo de x interpola las filas lo/hi en una lectura; el halo es relleno
// finito (la tesela 15 acaba dos cortes antes). Gemelo: rampAt (s0028Wall.ts).
vec2 s28Ramp(float row){
  return textureLod(uAbdominalAtlas,(vec3(${R[0]}.0+row,${R[1]}.0,${R[2]}.0)+0.5)/vec3(textureSize(uAbdominalAtlas,0)),0.0).rg;
}
float s28FlankBlend(vec3 m){
  if(m.x>=${flankX[1]})return 0.0;
  float t=dot(m.yz,vec2(-uResp.w,uResp.z));
  return (1.0-smoothstep(${flankX[0]},${flankX[1]},m.x))*
    (smoothstep(${flankT[0]},${flankT[1]},t)-smoothstep(${flankT[2]},${flankT[3]},t));
}
// Peso respiratorio de la pared. En el contacto lateral, la profundidad sustituye la proyección sobre la carta.
float s28RespWall(vec3 m){
  float a=s28FlankBlend(m);
  float depth;vec3 g,s;vec2 xy,f;vec4 o,i,e;
  vec2 rc=s28Project(m,depth,g,s,xy);
  if(a>=1.0)return smoothstep(${flankDepth},-depth);
  vec4 b=s28WallSurface(rc,o,i,e,f);
  float w;
  if(s28Valid(g,s,depth,b)&&!addedCell)w=smoothstep(0.0,25.0,-depth-b.z);
  else{vec2 r=s28Ramp(rc.y);w=smoothstep(r.x,r.y,-depth);}
  return a>0.0?mix(w,smoothstep(${flankDepth},-depth),a):w;
}
// Gemelo del apoyo respiratorio renal de s0028. La coordenada transversal es ortogonal a uResp.yzw.
const vec3 s28OuterLo=vec3(${renalEdges[0]}),s28FlatLo=vec3(${renalEdges[1]}),
 s28FlatHi=vec3(${renalEdges[2]}),s28OuterHi=vec3(${renalEdges[3]});
vec3 s28RenalCoordinates(vec3 m){return vec3(m.x,dot(m.yz,vec2(-uResp.w,uResp.z)),dot(m.yz,uResp.zw));}
vec3 s28RenalBands(vec3 q){return smoothstep(s28OuterLo,s28FlatLo,q)-smoothstep(s28FlatHi,s28OuterHi,q);}
float s28RenalSupport(vec3 m){
  if(m.x<=s28OuterLo.x||m.x>=s28OuterHi.x)return 0.0;
  vec3 w=s28RenalBands(s28RenalCoordinates(m));
  return w.x*w.y*w.z;
}
`;

/**
 * Músculo de s0028 (decisión 390, criterio del responsable): fondo 12 dB más oscuro que el de la decisión 366 (0,24), 8,5 dB bajo
 * la grasa de la pared, y estrías con el mismo brillo absoluto que entonces: se ve más oscuro que la grasa y estriado. La ganancia
 * de la estría se calcula sobre la retrodispersión de la tabla común (`WT_STRIA_GAIN`), así que su peso sube en la proporción que
 * mantiene su pico: 1 + (G − 1)·k = 0,24·G / fondo. El músculo posterior, sin estrías, también se oscurece. [EXTRAPOLACIÓN PROPIA]
 */
export const S0028_MUSCLE_BACKSCATTER = 0.06;
/** Fondo de la decisión 366 cuyo brillo de estría se conserva. */
export const S0028_STRIATION_KEPT_BACKSCATTER = 0.24;
/** Fondo sobre el de la decisión 366: el GLSL de las estrías sube su peso a (razón·G − 1)/(G − 1), con G = `WT_STRIA_GAIN`. */
const KEPT_RATIO = (S0028_STRIATION_KEPT_BACKSCATTER / S0028_MUSCLE_BACKSCATTER).toFixed(4);

/**
 * Estrías del músculo de la pared de s0028 (decisión 352): las del perimisio de `muscleStriation`, apoyadas en la vaina anterior de
 * la carta de esta persona en lugar de en las capas procedurales, sin las ondas largas ni la pendiente de la fascia de la otra.
 * Fuera de la banda conocida no hay estría: el músculo posterior fuente sigue liso. La sal de la máscara (83,7) es la de la otra.
 * @twin textura-pared
 */
export const S0028_STRIATION_GLSL = /* glsl */ `
vec4 muscleStriation(vec3 m){
  bool valid;vec4 q=s28WallAt(m,valid);
  if(!valid||q.w<q.x||q.w>=q.y)return vec4(0.0,1.0,0.0,0.0);
  float u=wallArc(m),v=m.z;
  vec3 noise=striationNoise(vec2(u,v));
  float jitterGain=WT_STRIA_JITTER*WT_STRIA_SPACING;
  float s=(q.w-q.x+jitterGain*(noise.x-0.5))/WT_STRIA_SPACING;
  float mask=smoothstep(WT_STRIA_MASK0,WT_STRIA_MASK1,wallNoise(vec3(u/WT_STRIA_SEGMENT_MM,v/WT_STRIA_SEGMENT_MM,s*1.37),83.7));
  vec3 gradient=-torsoDepthGrad(m)+jitterGain*(noise.y*wallArcGradient(m)+vec3(0.0,0.0,noise.z));
  vec2 cell=floor(vec2(u,v)/WT_STRIA_CELL_MM+0.6*noise.x);
  float x=laminaDistance(s,cell.x,cell.y)*WT_STRIA_SPACING/WT_STRIA_SIGMA;
  return vec4(normalize(gradient),((${KEPT_RATIO}*WT_STRIA_GAIN-1.0)/(WT_STRIA_GAIN-1.0))*mask*exp(-0.5*x*x));
}
`;

/**
 * Pleura de s0028 (decisión 362): solo la base del pulmón, apoyada en el diafragma (su normal mira hacia los pies), refleja como
 * un espejo. Sus otras caras son pequeñas y convexas: tras ellas hay sombra sucia con reverberaciones, como tras cualquier gas, no
 * un duplicado nítido de lo que tienen delante (la cava junto al corazón salía repetida en negro detrás de la pleura). El pulmón pegado
 * al corazón, que `classifyInside` marca con una normal de longitud 2, va por la rama del espejo, que ahí pierde casi todo (`mirrorDb`,
 * decisión 545): tras la pared del VI el eco real es negro. Detrás de la cava, a menos de 20 mm de la línea media, la base tampoco
 * hace espejo (decisión 554): la devolvía en una caja negra al girar la sonda. En la cúpula sí: ahí el hígado reflejado es el signo
 * normal, y cortarlo dejaba un borde recto. Un rayo que ya encontró gas tampoco lo hace más adentro: salía una segunda pleura (558).
 */
const S0028_PLEURA_GLSL = /* glsl */ `
      if (c.tissue == T_LUNG && mirrorSeg < 0.0 && (gasSeg >= 0.0 || c.n.z > -0.5 || abs(m.x) < 20.0) && dot(c.n, c.n) < 2.0) { if (gasSeg < 0.0) { gasSeg = float(s); gasKind = 2.0; } continue; }
      `;

/**
 * Detrás de la pleura que hace espejo (decisión 565). Antes solo había dos cosas: el tejido reflejado y tres réplicas fijas a 2, 3 y
 * 4 veces la profundidad. Con el pulmón cerca de la pared, al inspirar, el camino reflejado sale por la piel y no trae nada: quedaban
 * barras claras de extremos cortados sobre negro. La base mellada lo tapaba, porque mezclaba líneas con espejo y sin él. Tres piezas:
 *  - tipo de gas 1,5 en A0: espejo que lleva además la cola sucia del pulmón (los umbrales de 1,5 siguen dando la cara lisa solo al
 *    tipo 2). El pulmón pegado al corazón sigue en 1, sin cola: su eco es negro (545);
 *  - cada ida y vuelta pleura–sonda vale R_t = 0,3 (la de la serie de la cortina, `PLEURA_RT`) por exp(−sen²α/0,06), con α la
 *    incidencia de esa mirada en la pleura del mundo: 0,7 a 8°, 0,1 a 20° y nada a 40°. [EXTRAPOLACIÓN PROPIA]
 *  - el espejo se apaga donde el haz reflejado vuelve a la piel (`mirrorDb`, `S0028_MIRROR_GLSL`).
 * Tras el gas sin espejo cada vuelta vale R_t (575), con mezcla local de retorno disperso y proyectado (629).
 */
const S0028_MIRROR_TAIL_GLSL = /* glsl */ ` if (dot(c.n, c.n) < 2.0) { gasSeg = float(s); gasKind = 1.5; }`;
const S0028_REPLICA_GLSL = /* glsl */ `(mirrorHit < 0.0 ? PLEURA_RT * clamp(2.0 + g.z, 0.0, 1.0) : PLEURA_RT * exp(-(0.5 + 0.5 * dot(dir, dir0)) / 0.06))`;
const S0028_REPLICA_STEERED_GLSL = /* glsl */ `(sMirror < 0.0 ? PLEURA_RT * clamp(2.0 + g.z, 0.0, 1.0) : PLEURA_RT * exp(-(0.5 + 0.5 * dot(dir, dirK)) / 0.06))`;

// [ESTIMADO] El pulso entero en las tres miradas (573) excedía el blanco tras la cava: una banda gruesa en vez de una línea.
// −11 dB en la base medial, calibrado en GPU real junto con la ganancia 0,42 de la interfaz (587): −18,8 dB netos. Se conserva
// el refuerzo lateral de la 547, del que dependen las líneas A (575); con la 587 queda 7,5 dB más bajo y sigue en el blanco.
const PLEURA_GAIN = [2.2, 8] as const;
// [ESTIMADO] Fundido de ±5 mm alrededor del límite medial de 20 mm del espejo (554).
const PLEURA_BLEND_MM = [15, 25] as const;

/** Fracción especular proyectada sobre el transductor por vuelta (628). @twin gas-intestinal */
export function s0028PleuraReturn(beamCos: number): number {
  return Math.max(0, 2 * Math.min(1, Math.max(0, beamCos)) ** 2 - 1);
}

/** [ESTIMADO] Variación en parches de 3 mm. En incidencia normal ambas componentes vuelven a la sonda. @twin gas-intestinal */
export function s0028PleuraBounce(beamCos: number, texture: number): number {
  return mix(mix(0.35, 0.65, smoothstep(0.2, 0.8, texture)), 1, s0028PleuraReturn(beamCos));
}

/** Abscisa del punto de gas en el mundo, en mm. @twin gas-intestinal */
export function s0028PleuraGain(xMm: number, beamCos: number): number {
  const lateral = smoothstep(...PLEURA_BLEND_MM, Math.abs(xMm));
  return mix(...PLEURA_GAIN, lateral) * smoothstep(0.35, 0.85, beamCos);
}

/**
 * Cara del pulmón que no hace espejo (decisión 547): línea lisa a la profundidad en que empieza el pulmón, con el brillo de la cara
 * hepática del diafragma que continúa. Con la cara a tramos del gas intestinal, 9 veces más débil, el diafragma de la esplenorrenal
 * desaparecía 16 mm antes de la pared posterior. Se apaga cuando el haz la roza: ahí daba un escalón por línea. [EXTRAPOLACIÓN PROPIA]
 * En .z va retorno − 2 ∈ [−2, −1]: sin estría y con la cola sucia propia de esta cara (`GAS_FACE.smoothFaceTail`, decisión 573).
 */
const pleuraFace = (point: string, step: string): string => /* glsl */ `vec3 hitMat=toMaterial(${point});
  float lungGapMm=s28PT(hitMat,2);
  if(lungGapMm<1.0){
    vec3 nearMat=toMaterial(${point}-2.0*normalize(${point}-uCurvC));
    float beamCos=0.5*(s28PT(nearMat,2)-lungGapMm);
    float pleuralCos=clamp(beamCos,0.0,1.0);
    float backMm=clamp(-lungGapMm/max(beamCos,0.3),0.0,${step});
    vec3 patchMm=mix(hitMat,nearMat,0.5*backMm);
    float diffusePart=mix(0.35,0.65,smoothstep(0.2,0.8,valueNoise(patchMm/3.0,uSeed+37.0)));
    return vec3(backMm,
      mix(${PLEURA_GAIN.map(glslFloat).join(',')},smoothstep(${PLEURA_BLEND_MM.map(glslFloat).join(',')},abs(${point}.x)))*smoothstep(0.35,0.85,beamCos),mix(diffusePart,1.0,max(0.0,2.0*pleuralCos*pleuralCos-1.0))-2.0);
  }`;

/**
 * Normal de la cortical ósea de s0028 (decisión 368): la media de la superficie a 3 mm, no la del vóxel. Con la local, la cortical
 * de una vértebra reflejaba en destellos sueltos, uno por faceta de la distancia; con la media, como un arco continuo. Escalada
 * para que la norma que deduce `faceGradient` sea la de la diferencia a 3 mm. En la CPU, `numericGradient` con h = 3 (`scene.ts`).
 */
const S0028_CORTEX_GLSL = /* glsl */ `vec2 t=vec2(3.0,0.0);
    g=vec3(ribSd(m+t.xyy,c.tissue)-ribSd(m-t.xyy,c.tissue),ribSd(m+t.yxy,c.tissue)-ribSd(m-t.yxy,c.tissue),ribSd(m+t.yyx,c.tissue)-ribSd(m-t.yyx,c.tissue))*(FACE_GRAD_EPS/3.0);
  `;

type Replace = (source: string, type: string, name: string, replacement: string) => string;
/**
 * Especializa la fuente por defecto para s0028: pared P2 (regla directa, rampas U), su clasificación ligera, la cortina
 * pulmonar retirada, la pleura y el hígado sobre los lectores P1, y los sólidos P3 (`s0028SolidsShader`, r3).
 * @twin clasificacion
 * @twin pared-interna
 * @twin deformacion
 * @twin organo-pared
 * @twin organo-cortina
 * @twin organo-higado
 * @twin s0028-pared
 * @twin textura-pared
 */
export function s0028WallShader(source: string, replace: Replace): string {
  let changed = replace(
    source,
    'float',
    'respWeight',
    S0028_WALL_GLSL +
      `
vec3 s28SpineOffset(vec3 m){
 vec2 xy=m.xy-uSpine.xy,q=vec2(xy.y,m.z-(${glslFloat(LUMBAR_AXIS.upperZ)}));
 const vec2 axis=vec2(${lumbarAxis});
 vec2 d=q-axis*clamp(dot(q,axis)/dot(axis,axis),0.0,1.0);
 vec3 v=vec3(xy.x-${glslFloat(LUMBAR_AXIS.left)},d);
 return dot(v,v)<dot(xy,xy)?v:vec3(xy,0.0);
}
float respWeight(vec3 m){
  float spine=smoothstep(uSpine.z+5.0,uSpine.z+35.0,length(s28SpineOffset(m)));
  return s28RespWall(m)*mix(spine,${renalFollow},s28RenalSupport(m));
}`,
  );
  changed = replace(changed, 'float', 'insideWallMm', 'float insideWallMm(vec3 m){return s28Inside(m);}');
  changed = replace(
    changed,
    'vec3',
    'respWeightGradient',
    `
vec3 s28BandSlope(vec3 a,vec3 b,vec3 q){
 vec3 t=clamp((q-a)/(b-a),0.0,1.0);
 return 6.0*t*(1.0-t)/(b-a);
}
vec3 s28RenalSupportGradient(vec3 m){
 vec3 q=s28RenalCoordinates(m),w=s28RenalBands(q);
 vec3 g=(s28BandSlope(s28OuterLo,s28FlatLo,q)-s28BandSlope(s28FlatHi,s28OuterHi,q))*w.yzx*w.zxy;
 return vec3(g.x,-uResp.w*g.y+uResp.z*g.z,uResp.z*g.y+uResp.w*g.z);
}
vec3 respWeightGradient(vec3 m){
 float depth;vec3 g,s;vec2 xy,f;vec4 o,i,e;
 vec2 rc=s28Project(m,depth,g,s,xy);
 float flank=s28FlankBlend(m);
 if(flank>=1.0)return -g*smoothstepSlope(${flankDepth},-depth);
 vec4 b=s28WallSurface(rc,o,i,e,f);
 // Celda D/E: la cara interna regional (gradiente analítico); U: la rampa por profundidad de su fila y −∇τ.
 vec2 ramp=vec2(0.0,25.0);float inside=-depth-b.z;vec3 gi;
 if(s28Valid(g,s,depth,b)&&!addedCell)gi=s28Grad(e,f,g,xy);
 else{ramp=s28Ramp(rc.y);inside=-depth;gi=-g;}
 vec3 delta=s28SpineOffset(m);float r=length(delta);
 float spine=smoothstep(uSpine.z+5.0,uSpine.z+35.0,r);
 float release=s28RenalSupport(m);
 float a=mix(spine,${renalFollow},release)*smoothstepSlope(ramp.x,ramp.y,inside);
 float wall=smoothstep(ramp.x,ramp.y,inside);
 float w=wall*(1.0-release)*smoothstepSlope(uSpine.z+5.0,uSpine.z+35.0,r)/max(r,1e-9);
 vec3 renal=release>0.0&&release<1.0?s28RenalSupportGradient(m):vec3(0.0);
 vec3 baseGrad=a*gi+w*delta+wall*(${renalFollow}-spine)*renal;
 if(flank<=0.0)return baseGrad;
 vec2 flankAxis=vec2(-uResp.w,uResp.z);
 float t=dot(m.yz,flankAxis);
 float bx=1.0-smoothstep(${flankX[0]},${flankX[1]},m.x);
 float bt=smoothstep(${flankT[0]},${flankT[1]},t)-smoothstep(${flankT[2]},${flankT[3]},t);
 float slope=bx*(smoothstepSlope(${flankT[0]},${flankT[1]},t)-smoothstepSlope(${flankT[2]},${flankT[3]},t));
 vec3 blendGrad=vec3(-smoothstepSlope(${flankX[0]},${flankX[1]},m.x)*bt,flankAxis*slope);
 return mix(baseGrad,-g*smoothstepSlope(${flankDepth},-depth),flank)+(smoothstep(${flankDepth},-depth)-wall)*blendGrad;
}`,
  );
  changed = replace(
    changed,
    'float',
    'wallFaceSd',
    `
float wallFaceSd(vec3 m,int face){
 if(face==IF_SKIN_FAT)return -torsoDepth(m)-1.5;
 bool valid;vec4 q=s28WallAt(m,valid);
 float nan=uintBitsToFloat(0x7fc00000u);
 if(!valid)return nan;
 return q.w-(face==IF_SCARPA?1.5+S28_SCARPA*(q.x-1.5):face==IF_DEEP_FASCIA?q.x:face==IF_TRANSVERSALIS?q.y:face==IF_PERITONEUM?q.z:nan);
}`,
  );
  changed = replace(
    changed,
    'vec3',
    'wallFaceGradient',
    `
vec3 wallFaceGradient(vec3 m,int face){
 int k=face==IF_SKIN_FAT||face==IF_SCARPA?3:face==IF_DEEP_FASCIA?0:face==IF_TRANSVERSALIS?1:face==IF_PERITONEUM?2:-1;
 float sd;bool valid;vec3 g=s28FaceGradient(m,max(k,0),sd,valid);
 return valid&&k>=0?g:vec3(uintBitsToFloat(0x7fc00000u));
}`,
  );
  changed = replace(
    changed,
    'bool',
    'classifyWall',
    `
bool classifyWall(vec3 m,out Cls c,out float depth,out vec3 tn){
 c.tissue=T_AIR;c.bd=1e3;c.n=vec3(0,1,0);c.iface=IF_NONE;c.ifd=1e3;c.vessel=-1;
 c.rho=10.0;c.tangent=vec3(0,0,1);c.kc=0.0;c.uRef=0.0;c.rRef=1.0;c.profN=2.0;c.tgap=1e3;c.shell=1e3;
 depth=torsoDepth(m);tn=vec3(0,1,0);
 if(m.z<uTorso.z||m.z>uTorso.w||depth>0.0)return true;
 float d=-depth;
 if(d<1.5){c.tissue=T_SKIN;c.bd=min(d,1.5-d);c.iface=IF_SKIN_FAT;c.ifd=1.5-d;return true;}
 vec2 bone=thoracicValue(m);
 if(bone.x<0.0){c.tissue=thoracicMaterial(bone.y)==2?T_VERTEBRA:T_BONE;c.bd=-bone.x;return true;}
 bone=abdominalAtlasValue(m,8);
 if(bone.x<0.0){c.tissue=bone.y<=5.0?T_VERTEBRA:T_BONE;c.bd=-bone.x;return true;}
 float s=s28PA(m,10);if(s<0.0){c.tissue=T_BONE;c.bd=-s;return true;}
 s=s28PT(m,1);
 if(s<0.0){c.tissue=T_CARTILAGE;c.bd=-s;c.iface=IF_PERICHONDRIUM;c.ifd=-s;return true;}
 bool valid;vec4 q=s28WallAt(m,valid);
 if(!valid||q.w>=q.z)return false;
 s28WallLayer(q,c);return true;
}`,
  );
  // P3 (decisión 321, r3): dueños independientes, conflicto U, riñón U con su contorno O, grasa D y tubos; sin cortina
  // ni tórax/cúpula procedurales (dDome = 1000) y sin segunda consulta de pared.
  changed = s0028SolidsShader(changed, replace);
  changed = replace(changed, 'float', 'liverInner', 'float liverInner(vec3 m){return -abdominalAtlasSdf(m,4);}');
  changed = replace(changed, 'vec3', 'visceralHeight', 'vec3 visceralHeight(vec2 p){return vec3(0.0);}');
  changed = replace(
    changed,
    'float',
    'wallFaceDepth',
    'float wallFaceDepth(float u,float z,int face){return uintBitsToFloat(0x7fc00000u);}',
  );
  // Sin capas procedurales en s0028: ningún consumidor encuentra una frontera. Antes NaN: la estriación del músculo
  // posterior lo llevaba al eco del paso B y los filtros de la imagen apagaban bloques enteros (láminas r2b).
  changed = replace(changed, 'vec4', 'wallDepths', 'vec4 wallDepths(float u,float z){return vec4(1000.0);}');
  // Como la CPU s0028 (r2a, @twin organo-cortina): sin cortina pulmonar procedural. lungEdgeMm es null y el receso es el
  // pulmón fuente; con el modelo por defecto A0 tomaba el cruce de la pared regional por pleura y B ponía aire bajo
  // ella (láminas r2b).
  if (/float\s+lungCurtainEdgeMm\s*\(/.test(changed))
    changed = replace(changed, 'float', 'lungCurtainEdgeMm', 'float lungCurtainEdgeMm(vec3 m){return -1000.0;}');
  if (/bool\s+inLungRecess\s*\(/.test(changed))
    changed = replace(changed, 'bool', 'inLungRecess', 'bool inLungRecess(vec3 m,float insideWall){return s28PT(m,2)<0.0;}');
  changed = changed.replace(
    /if\s*\(\s*c\.tissue\s*==\s*T_LUNG\s*&&\s*\w+\s*<\s*0\.0\s*\)\s*\{/g,
    (guard) => S0028_PLEURA_GLSL + guard + S0028_MIRROR_TAIL_GLSL,
  );
  // Pasada B (565): cola sucia también detrás del espejo y réplicas según la incidencia. La sentencia se reconoce por su forma.
  const replica = /uSteer/.test(changed) ? S0028_REPLICA_STEERED_GLSL : S0028_REPLICA_GLSL;
  changed = changed
    .replace(/if(\s*\(\s*\w+\.w\s*>\s*)1\.5(\s*\)\s*\{)/g, (_, open: string, close: string) => `if${open}1.0${close}`)
    .replace(/pow\(\s*0\.5(?=\s*,\s*float\(\s*\w+\s*-\s*1\s*\)\s*\))/g, 'pow(' + replica);
  // La pleura es lisa: su cara no lleva los tramos y huecos del gas intestinal ni sus colas de cometa, y cae en el borde del pulmón (547).
  // El nombre va en una cadena para que el build no lo renombre.
  changed = changed.replace(
    new RegExp('vec3\\s+' + 'bowelGas' + '\\s*\\(\\s*vec3\\s+(\\w+)\\s*,\\s*float\\s+(\\w+)\\s*\\)\\s*\\{'),
    (head, point: string, step: string) => head + pleuraFace(point, step),
  );
  // Fascias continuas (decisión 366): sin la variación de reflectividad a lo largo de la cara, que las dibujaba a trazos sueltos.
  // La función se localiza por su firma y su primera guarda, sin nombrarla (el build renombra el GLSL).
  changed = changed.replace(
    /(float\s+\w+\s*\(\s*vec3\s+m\s*,\s*int\s+face\s*\)\s*)\{\s*if\s*\(\s*face\s*<\s*\w+\s*\|\|\s*face\s*>\s*\w+\s*\)\s*return\s+1\.0;[^}]*\}/,
    '$1{return 1.0;}',
  );
  // La banda de la pared lleva las estrías sobre su propia carta; el músculo posterior fuente no tiene capas y queda liso.
  if (/vec4\s+muscleStriation\s*\(/.test(changed)) changed = replace(changed, 'vec4', 'muscleStriation', S0028_STRIATION_GLSL);
  changed = replace(
    changed,
    'float',
    'domeSd',
    'float domeSd(vec3 m){bool valid;vec4 q=s28WallAt(m,valid);float d=chestSd(m);return valid?max(d,q.z-q.w):d;}',
  );
  // La normal se calcula sobre la misma cara exterior que en la clasificación (368 y anillo anterior).
  changed = replace(
    changed,
    'float',
    'ribSd',
    /* glsl */ `float ribSd(vec3 m,int k){return s28DiscProfile(m,min(thoracicSdf(m),abdominalAtlasValue(m,8).x),k).y;}`,
  );
  // El pericondrio pertenece al campo de cartílago, no al SDF óseo.
  changed = changed.replace(
    /(IF_PERICHONDRIUM\)\s*\{)[^}]*/,
    `$1
    g=vec3(s28PT(m+h.xyy,1)-s28PT(m-h.xyy,1),s28PT(m+h.yxy,1)-s28PT(m-h.yxy,1),s28PT(m+h.yyx,1)-s28PT(m-h.yyx,1));
  `,
  );
  // Cada cara, con su propia normal (decisión 549): en la grasa perirrenal, el hueso y el peritoneo tomaban la del riñón.
  changed = changed
    .replace(/if\s*\(c\.iface\s*==\s*IF_VERTEBRAL_CORTEX\)/, `if(c.iface==IF_RIB){${S0028_CORTEX_GLSL}} else $&`)
    .replace(/\|\|\s*c\.tissue\s*==\s*T_PERIRENAL/g, '');
  changed = changed.replace(/float\s+lg\s*=\s*length\(g\);/, 'if(any(isnan(g)))return vec4(0.0);\n  float lg = length(g);');
  if (/uWall\.x\s*\+\s*uWall\.y\s*\+\s*uWall\.z|skin\s*\+\s*uWall\.y\s*\+\s*uWall\.z/.test(changed))
    throw new Error('Consumidor s0028 conserva W global');
  return changed;
}
