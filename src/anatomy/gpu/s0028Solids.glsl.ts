import { GALLBLADDER_NODES, GALLBLADDER_WALL_MM } from '../organs/gallbladder';
import { S0028_BUNDLE as B } from '../people/s0028/descriptor';
import { ATRIAL_SEPTUM_FROM_Z } from '../people/s0028/heartModel';
import {
  S0028_RENAL_FACE_MM,
  S0028_SINUS_FAT_GAIN,
  S0028_SINUS_OTHER_GAIN,
  S0028_CAVOATRIAL_BLEND_MM,
  S0028_LIVER_SEAM_GAIN,
  S0028_LIVER_SEAM_MM,
  S0028_SEAM_FADE,
  S0028_LUMBAR_BODY_RADIUS_MM,
  S0028_PERIRENAL_MM,
  S0028_PREPERITONEAL_MM,
  S0028_DIAPHRAGM_DEEP_MM,
  S0028_DISC,
  S0028_DISC_FATS,
  S0028_EPICARDIAL_LOW_MM,
  S0028_EPICARDIAL_MM,
  S0028_PREPERITONEAL_FADE_MM,
  S0028_PREPERITONEAL_START_MM,
  S0028_SUBCUTANEOUS_FADE_MM,
  S0028_LIVER_FAT_MM,
  S0028_FAT_GRAIN,
  S0028_GUT_LAYER_FADE,
  S0028_PREPERITONEAL_Y,
  S0028_EPICARDIAL_Z0,
  S0028_SUBCUTANEOUS_REACH_MM,
  s0028FatPages,
  s0028RenalPages,
  s0028WideFatPages,
} from '../people/s0028/solidsData';
import { s0028FieldMaskPages } from '../people/s0028/fieldMask';
import { S0028_ABDOMINAL_FIELDS, S0028_THORACIC_FIELDS } from '../people/s0028/fieldMaskFields';
import { S0028_FIELD_MASK as FM } from '../s0028FieldMaskData';
import { S0028_RENAL_INTERIOR as R } from '../s0028RenalInteriorData';
import { Tissue, TISSUE_GLSL_NAME } from '../tissues';
import { RIGID_BASE } from './anatomy.glsl';
import { BEHIND_HEART_GLSL, S0028_HEART_GLSL } from './s0028Heart.glsl';

/** Campos P3 de cada atlas, en el orden de los índices GLSL: los doce dueños abdominales y los tres vasos fuente (P5). */
const ABDOMINAL = S0028_ABDOMINAL_FIELDS;
const THORACIC = S0028_THORACIC_FIELDS;
/** Las constantes del disco (mm), escritas para GLSL. */
const DISC = Object.fromEntries(Object.entries(S0028_DISC).map(([k, v]) => [k, v.toFixed(2)])) as Record<keyof typeof S0028_DISC, string>;
const vec = (v: readonly number[]) => `vec3(${v.map((n) => n.toFixed(15)).join(',')})`;
const table = (prefix: string, names: readonly string[]) =>
  (['originMm', 'dimensions', 'offset'] as const)
    .map((key, i) => {
      const fields = names.map((name) => B.fields.find((f) => f.name === name)!);
      if (fields.some((f) => !f || f.pitchMm !== 1.5)) throw new Error('Campo P3 sin procedencia');
      return `const vec3 ${prefix}_${['LO', 'DIM', 'OFF'][i]}[${names.length}]=vec3[](${fields.map((f) => vec(f[key])).join(',')});`;
    })
    .join('\n');

/**
 * Lectores P1 de P3, par GLSL de `s0028SourceValue` (distancia y rótulo); también los usan la pared ligera y la pleura.
 * @twin s0028-lector
 * @twin s0028-diafragma
 * @twin s0028-mapa-campos
 * @twin clasificacion
 */
export const S0028_READER_GLSL = /* glsl */ `
#define S28_LIVER_SEAM_GAIN ${S0028_LIVER_SEAM_GAIN.toFixed(4)}
${table('S28A', ABDOMINAL)}
${table('S28T', THORACIC)}
// Mapa de ocupación de los campos (decisión 400): un bit por campo y celda de 6 mm, encendido donde el campo puede bajar de 16 mm
// (todos están recortados a 16 y la trilineal no sale del intervalo de sus nodos). s28POwn lo lee una vez para su punto y lo
// devuelve a todos los bits al terminar; con el bit apagado el campo vale 16 en toda la celda y no se lee.
int S28_NEAR=-1;
const vec3 S28M_LO=${vec(FM.originMm)};
const ivec3 S28M_DIM=ivec3(${FM.dimensions.join(',')});
const ivec3 S28M_PAGE[${FM.pages.length / 3}]=ivec3[](${s0028FieldMaskPages()
  .map((p) => `ivec3(${p.join(',')})`)
  .join(',')});
// Gemela: s0028FieldMaskCell; fuera de la rejilla no queda ningún campo cerca. Nombre antes de «p»: la ABI numera los nuevos por orden.
int nearS28(vec3 p){
  ivec3 v=ivec3(floor((p-S28M_LO)/${FM.cellMm.toFixed(1)})),n=S28M_DIM;
  if(any(lessThan(v,ivec3(0)))||any(greaterThanEqual(v,n)))return 0;
  int i=(v.z*n.y+v.y)*n.x+v.x;
  vec2 t=texelFetch(uAbdominalAtlas,S28M_PAGE[i>>10]+ivec3(i&31,(i>>5)&31,0),0).rg;
  return int(t.x)|(int(t.y)<<11);
}
// Distancia del campo (gemela de sourceDistance: 16 fuera de su caja, y 16 donde el mapa no lo tiene cerca).
// El filtro del hardware cuantiza la trilineal. En la banda exacta se interpolan los mismos ocho nodos que la CPU.
float s28P(highp sampler3D t,vec3 p,vec3 lo,vec3 dim,vec3 off,int bit,float exactUpTo){
  vec3 q=(p-lo)/1.5;
  if(((S28_NEAR>>bit)&1)==0||any(lessThan(q,vec3(0.0)))||any(greaterThan(q,dim-1.0)))return 16.0;
  float d=textureLod(t,(off+q+0.5)/vec3(textureSize(t,0)),0.0).r;
  return d>-1.5&&d<exactUpTo?sourceDistancePrecise(t,q,ivec3(dim),ivec3(off)):d;
}
float s28PA(vec3 p,int k){return s28P(uAbdominalAtlas,p,S28A_LO[k],S28A_DIM[k],S28A_OFF[k],k,1.5);}
float s28PT(vec3 p,int k){return s28P(uThoracicAtlas,p,S28T_LO[k],S28T_DIM[k],S28T_OFF[k],${ABDOMINAL.length}+k,1.5);}
// La lámina se mide en el lado positivo del campo torácico. Cubre todo su espesor y un vóxel de margen para la normal.
float diaDist(vec3 p,int k){return s28P(uThoracicAtlas,p,S28T_LO[k],S28T_DIM[k],S28T_OFF[k],${ABDOMINAL.length}+k,DIAPHRAGM_MM+1.5);}
// Diafragma de esta persona (decisión 348): lámina bajo la base de su pulmón y, lejos de la piel, por delante de él (375).
// El órgano torácico más cercano, pulmón o corazón: da la normal de la lámina (380). El nombre va antes de «p» en orden
// alfabético: la extensión de la ABI GLSL numera los símbolos nuevos por orden.
float chestSd(vec3 p){return min(diaDist(p,2),diaDist(p,3));}
// La regla de la lámina sobre el campo torácico k (2 pulmón, 3 corazón): mm a él o −1.
float diaOf(vec3 m,int k){float d=diaDist(m,k);if(!(d>=0.0&&d<DIAPHRAGM_MM))return -1.0;
  return diaDist(m+vec3(0.0,0.0,3.0),k)<d-1.0||(-torsoDepth(m)-uWall.w>${S0028_DIAPHRAGM_DEEP_MM.toFixed(1)}&&diaDist(m+vec3(0.0,-3.0,0.0),k)<d-1.0)?d:-1.0;}
// Solo bajo el pulmón (par de s0028Diaphragm).
float s28Dia(vec3 m){return diaOf(m,2);}
// Etiqueta nearest (gemela de sourceLabel): floor(q + 0,5) es Math.round para q ≥ 0.
float s28PLA(vec3 p,int k){return texelFetch(uAbdominalAtlas,ivec3(S28A_OFF[k]+floor((p-S28A_LO[k])/1.5+0.5)),0).g;}
float s28PLT(vec3 p,int k){return texelFetch(uThoracicAtlas,ivec3(S28T_OFF[k]+floor((p-S28T_LO[k])/1.5+0.5)),0).g;}
// Profundidad en el disco y distancia al frente común del anillo y el cuerpo (s0028DiscDepth).
vec2 s28DiscProfile(vec3 m,float cort,int tissue){
  if(cort>=${DISC.reachMm}||!(${S0028_DISC_FATS.map((t) => `tissue==${TISSUE_GLSL_NAME[t]}`).join('||')}||tissue==T_ARTERYWALL))return vec2(0.0,cort);
  float back=m.y-(${DISC.y})+${DISC.backwardMm}*smoothstep(${DISC.low},${DISC.high},m.z);
  float up=clamp((m.z-(${DISC.asideLow}))/(${DISC.asideHigh}-(${DISC.asideLow})),0.0,1.0),side=(m.x-${DISC.x}+${DISC.asideMm}*up)*(1.0+${DISC.slim}*up);
  float radial=length(vec2(side,back))-${DISC.radiusMm};
  float disc=min(min(-radial,${DISC.behindMm}-${DISC.narrow}*max(0.0,m.z-${DISC.narrowFrom})+back),m.z-(${DISC.floor}));
  return vec2(tissue==T_ARTERYWALL?0.0:disc,back>0.0&&m.z>${DISC.floor}?min(cort,radial):cort);
}
`;

// La pera vesicular de s0028 (decisión 413) va desenrollada en `s28GbPear`, un tramo por línea: la política P3 no lleva bucles y
// el build renombra las funciones GLSL, así que su nombre no puede salir de una cadena JS. Son los cuatro tramos de cinco nodos.
if (GALLBLADDER_NODES !== 5) throw new Error('La pera vesicular de s0028 desenrolla cuatro tramos: cambió GALLBLADDER_NODES');

/**
 * Política P3 en la GPU (decisión 321, r3), par GLSL de `s0028Owners` y de la rama s0028 de `scene.ts`. Sin bucles en
 * este código ni en lo que llama (las funciones `s28P*`): cada campo se lee por su caja y, a menos de un vóxel de su
 * frontera, con los mismos ocho nodos exactos de la CPU (`sourceDistancePrecise`). Dueños independientes antes de
 * cualquier orden; dos o más son conflicto y U; el riñón lleva el rótulo de su interior (46 páginas más, `s28PRen`) con su
 * borde O como cara acústica; la grasa compatible D sale de 77 páginas RG16F subidas a huecos del atlas abdominal (sin
 * textura ni sampler nuevos).
 * @twin s0028-duenos
 * @twin s0028-interior-renal
 * @twin s0028-grasa-amplia
 * @twin s0028-gradiente-renal
 * @twin organo-vesicula
 */
export const S0028_SOLIDS_GLSL = /* glsl */ `
const vec3 S28F_LO[2]=vec3[](${B.solids.boxes.map((b) => vec(b.originMm)).join(',')});
const vec3 S28F_DIM[2]=vec3[](${B.solids.boxes.map((b) => vec(b.dimensions)).join(',')});
const int S28F_AT[2]=int[](${B.solids.boxes.map((b) => b.byteOffset).join(',')});
const ivec3 S28F_PAGE[${s0028FatPages().length}]=ivec3[](${s0028FatPages()
  .map((p) => `ivec3(${p.join(',')})`)
  .join(',')});
// Bit de grasa compatible D del vóxel nearest de la caja b (gemelo: s0028CompatibleFat): un byte exacto por half en
// páginas 32×32 RG16F (2.048 por página), bits little-endian, z rápida.
bool s28PFat(vec3 p,int b){
  vec3 x=(p-S28F_LO[b])/1.5,dim=S28F_DIM[b];
  if(any(lessThan(x,vec3(0.0)))||any(greaterThan(x,dim-1.0)))return false;
  ivec3 v=ivec3(floor(x+0.5)),n=ivec3(dim);
  int bit=(v.x*n.y+v.y)*n.z+v.z,at=S28F_AT[b]+(bit>>3),h=at&2047;
  vec2 t=texelFetch(uAbdominalAtlas,S28F_PAGE[at>>11]+ivec3((h>>1)&31,h>>6,0),0).rg;
  return ((int((h&1)==0?t.x:t.y)>>(bit&7))&1)==1;
}
const vec3 S28N_LO[2]=vec3[](${R.boxes.map((b) => vec(b.originMm)).join(',')});
const vec3 S28N_DIM[2]=vec3[](${R.boxes.map((b) => vec(b.dimensions)).join(',')});
const ivec3 S28N_PAGE[${R.pageCount}]=ivec3[](${s0028RenalPages()
  .map((p) => `ivec3(${p.join(',')})`)
  .join(',')});
// Etiqueta del interior renal del vóxel nearest (gemelo: s0028RenalInterior): dos vóxeles por byte, el par en el nibble
// bajo; un byte exacto por half en páginas 32×32 RG16F, página nueva por caja. 0 es U, también fuera de la caja.
int s28PRen(vec3 p){
  int b=p.x<10.0?0:1;
  ivec3 v=ivec3(floor((p-S28N_LO[b])/1.5+0.5)),n=ivec3(S28N_DIM[b]);
  if(any(lessThan(v,ivec3(0)))||any(greaterThanEqual(v,n)))return 0;
  int i=(v.x*n.y+v.y)*n.z+v.z,at=${R.boxes[1].pageBase * 2048}*b+(i>>1),h=at&2047;
  vec2 t=texelFetch(uAbdominalAtlas,S28N_PAGE[at>>11]+ivec3((h>>1)&31,h>>6,0),0).rg;
  return (int((h&1)==0?t.x:t.y)>>((i&1)<<2))&7;
}
const vec3 S28W_LO=${vec(B.wideFat.originMm)};
const ivec3 S28W_DIM=ivec3(${B.wideFat.dimensions.join(',')});
const ivec3 S28W_PAGE[${s0028WideFatPages().length}]=ivec3[](${s0028WideFatPages()
  .map((p) => `ivec3(${p.join(',')})`)
  .join(',')});
// Grasa compatible D del abdomen en la celda de 3 mm que contiene p (gemelo: s0028WideFat): un byte exacto por half en
// páginas 32×32 RG16F, bits little-endian, z rápida. Fuera de su caja no hay grasa.
bool s28PWide(vec3 p){
  ivec3 v=ivec3(floor((p-S28W_LO)/3.0)),n=S28W_DIM;
  if(any(lessThan(v,ivec3(0)))||any(greaterThanEqual(v,n)))return false;
  int bit=(v.x*n.y+v.y)*n.z+v.z,at=bit>>3,h=at&2047;
  vec2 t=texelFetch(uAbdominalAtlas,S28W_PAGE[at>>11]+ivec3((h>>1)&31,h>>6,0),0).rg;
  return ((int((h&1)==0?t.x:t.y)>>(bit&7))&1)==1;
}
// ¿Evalúa la grasa P3 este punto? Dentro de la caja b, con la misma regla de dominio que s28PFat.
bool s28PFatIn(vec3 p,int b){
  vec3 x=(p-S28F_LO[b])/1.5;
  return !(any(lessThan(x,vec3(0.0)))||any(greaterThan(x,S28F_DIM[b]-1.0)));
}
void s28PAdd(inout int n,inout int k,inout float d,int id,float v){if(v<0.0){if(n==0){k=id;d=v;}n++;}}
// Vesícula en ayunas de esta persona (decisión 413): la pera de uGbNodes con su gradiente exacto, sin el canal del atlas, que
// en su TAC está contraída (gemelo: gallbladderPearSdf; las mismas operaciones que gallbladderSdf sin atlas). Sin bucles, como
// toda la política P3: un tramo por línea, en el orden de la CPU.
void s28GbJoin(vec3 m,vec4 a,vec4 b,inout float d,inout vec3 n){
  vec3 g;
  float di=gbSegment(m,a,b,g);
  float h=clamp(0.5+0.5*(di-d)/uGbExtra.x,0.0,1.0);
  n=mix(g,n,h);
  d=smoothMin(d,di,uGbExtra.x);
}
float s28GbPear(vec3 m,out vec3 n){
  float d=gbSegment(m,uGbNodes[0],uGbNodes[1],n);
  s28GbJoin(m,uGbNodes[1],uGbNodes[2],d,n);
  s28GbJoin(m,uGbNodes[2],uGbNodes[3],d,n);
  s28GbJoin(m,uGbNodes[3],uGbNodes[4],d,n);
  return d;
}
// Dueños independientes de un punto material (gemelo: s0028Owners): cuántos hay; k y d, el primero (con un solo dueño,
// el único; ids de la tabla CPU: 9 hueso, 16 banda P2, 17 grasa). b: hueso torácico, lumbosacro, sacro y cartílago;
// e: la luz de la vesícula (su pera, decisión 413) y el riñón más cercano (su borde O es la cara acústica). El dueño vesicular llega
// a la cara externa de su pared; dentro de él ceden el hígado, el bazo, el páncreas, la vejiga y el tubo digestivo.
int s28POwn(vec3 m,vec4 q,bool valid,out int k,out float d,out vec4 b,out vec2 e){
  int n=0;k=-1;d=16.0;S28_NEAR=nearS28(m);
  vec3 gn;e.x=s28GbPear(m,gn);
  float gb=e.x-${GALLBLADDER_WALL_MM.toFixed(3)};bool soft=gb>=0.0;
  if(soft)s28PAdd(n,k,d,0,s28PA(m,0));
  if(soft)s28PAdd(n,k,d,1,s28PA(m,1));
  if(soft)s28PAdd(n,k,d,2,s28PA(m,2));
  float kr=s28PA(m,3),kl=s28PA(m,4);
  s28PAdd(n,k,d,3,kr);
  s28PAdd(n,k,d,4,kl);
  e.y=min(kr,kl);
  s28PAdd(n,k,d,5,gb);
  if(soft)s28PAdd(n,k,d,6,s28PA(m,6));
  if(soft)s28PAdd(n,k,d,7,s28PA(m,7));
  s28PAdd(n,k,d,8,s28PA(m,8));
  b=vec4(s28PT(m,0),s28PA(m,9),s28PA(m,10),s28PT(m,1));
  // Vértebras, sacro, caderas y costillas: un solo dueño óseo, el primero de la tabla.
  s28PAdd(n,k,d,9,b.y<0.0?b.y:b.z<0.0?b.z:b.x);
  s28PAdd(n,k,d,12,b.w);
  s28PAdd(n,k,d,13,s28PA(m,11));
  s28PAdd(n,k,d,14,s28PT(m,2));
  s28PAdd(n,k,d,15,s28PT(m,3));
  // Banda P2 conocida; el hueso dentro de la pared es contenido del complejo, no un choque.
  // Una pared estimada (celda con alguna esquina interpolada en un hueco de la carta, decisión 376) no disputa un órgano medido.
  if(valid&&q.w<q.z&&b.x>=0.0&&b.y>=0.0&&b.z>=0.0&&b.w>=0.0&&(n==0||!estimatedCell)){if(n==0){k=16;d=-min(q.w-1.5,q.z-q.w);}n++;}
  // Grasa D sólo donde ninguna máscara reclama el punto, ni la lámina de los vasos fuente.
  if(n==(k==16?1:0)&&(s28PFat(m,0)||s28PFat(m,1))&&s28PA(m,12)>=0.0&&s28PA(m,13)>=0.0&&s28PA(m,14)>=0.0){if(n==0){k=17;d=0.0;}n++;}
  // Fuera de las cajas renales, la grasa del abdomen a 3 mm: sólo sin ningún dueño (tampoco pared) ni vaso fuente.
  if(n==0&&!s28PFatIn(m,0)&&!s28PFatIn(m,1)&&s28PWide(m)&&s28PA(m,12)>=0.0&&s28PA(m,13)>=0.0&&s28PA(m,14)>=0.0){k=17;d=0.0;n++;}
  S28_NEAR=-1;
  return n;
}
// Gradiente analítico de la trilineal del riñón cuya caja contiene p (gemelo: s0028KidneyGradient): los ocho nodos de
// su distancia, sin diferencias finitas.
vec3 s28PGrad(vec3 p){
  int k=p.x<10.0?3:4;
  vec3 dim=S28A_DIM[k],q=(p-S28A_LO[k])/1.5;
  if(any(lessThan(q,vec3(0.0)))||any(greaterThan(q,dim-1.0)))return vec3(0.0);
  ivec3 a=min(ivec3(floor(q)),ivec3(dim)-2),o=a+ivec3(S28A_OFF[k]);
  vec3 t=q-vec3(a);
  vec4 l=vec4(texelFetch(uAbdominalAtlas,o,0).r,texelFetch(uAbdominalAtlas,o+ivec3(1,0,0),0).r,texelFetch(uAbdominalAtlas,o+ivec3(0,1,0),0).r,texelFetch(uAbdominalAtlas,o+ivec3(1,1,0),0).r);
  vec4 h=vec4(texelFetch(uAbdominalAtlas,o+ivec3(0,0,1),0).r,texelFetch(uAbdominalAtlas,o+ivec3(1,0,1),0).r,texelFetch(uAbdominalAtlas,o+ivec3(0,1,1),0).r,texelFetch(uAbdominalAtlas,o+ivec3(1,1,1),0).r);
  return vec3(mix(mix(l.y-l.x,l.w-l.z,t.y),mix(h.y-h.x,h.w-h.z,t.y),t.z),mix(mix(l.z-l.x,l.w-l.y,t.x),mix(h.z-h.x,h.w-h.y,t.x),t.z),
    mix(mix(h.x-l.x,h.y-l.y,t.x),mix(h.z-l.z,h.w-l.w,t.x),t.y))/1.5;
}
`;

/**
 * El resto de la clasificación s0028 con los dueños P3 (par GLSL de `classify`/`classifyInside` de `scene.ts`). Un solo
 * dueño da su material actual; los tubos, el tórax E y la vesícula conservan su código; se retiran el riñón, la grasa
 * perirrenal/Gerota y el ligamento venoso analíticos de la otra persona.
 * @twin clasificacion
 */
const S0028_CLASSIFY_GLSL = (tubes: string) => /* glsl */ `
void classifyInside(vec3 m,int k,float od,vec3 e,inout Cls c){
  // La pleura refleja como un espejo: necesita la normal de la superficie del pulmón de la persona (gradiente de su distancia).
  // Con la normal fija el reflejo salía en una dirección sin relación con el diafragma: raya saturada y cuñas negras.
  // La normal es la media de la superficie a 4,5 mm (cuatro lecturas en tetraedro, como la cara renal): con la diferencia de un
  // vóxel el espejo cambiaba de dirección de vóxel en vóxel y la imagen reflejada salía en bloques (decisión 362).
  // Detrás del corazón la normal sale con longitud 2: la pasada de impactos la lee sin otra consulta dentro de su bucle (decisión 545).
  if(k==14){c.tissue=T_LUNG;c.bd=-od;vec2 t=vec2(4.5,-4.5);
    c.n=normalize(t.xyy*s28PT(m+t.xyy,2)+t.yyx*s28PT(m+t.yyx,2)+t.yxy*s28PT(m+t.yxy,2)+t.xxx*s28PT(m+t.xxx,2)+vec3(0.0,0.0,1e-4))*(1.0+step(0.5,${BEHIND_HEART_GLSL}));return;}
  bool renal=k==3||k==4||k==13;
  // El corazón de esta persona: dentro de su saco y, donde nadie reclama el punto, la pared que no cabe en él y la raíz de los grandes vasos (decisión 545).
  vec3 s28Q=m;
  vec2 s28H=vec2(16.0);
  bool s28HeartRegion=k==15||((k<0||k==17)&&nearGreatVessels(m));
  if(s28HeartRegion){s28Q=heartMaterial(m);s28H=heartRest(s28Q);}
  vec3 gn;float dGb=e.x;
  ${tubes}
  if((k==15||min(s28H.x,s28H.y)<0.0)&&heartAt(m,s28Q,s28H,k==15?od:1.0,c))return;
  if(dGb<0.0||dGb<uGbExtra.y)s28GbPear(m,gn);
  if(dGb<0.0){c.tissue=T_FLUID;c.bd=-dGb;c.n=gn;c.iface=IF_GALLBLADDER;c.ifd=-dGb;return;}
  if(dGb<uGbExtra.y){c.tissue=T_BILEWALL;c.bd=min(dGb,uGbExtra.y-dGb);c.n=gn;c.iface=IF_GALLBLADDER;c.ifd=dGb;return;}
  // Riñón (r5): pirámides regulares dentro de la máscara y corteza el resto (564); seno graso y colector D en el
  // hueco del hilio, fuera de ella. El quiste izquierdo, líquido E.
  int ren=s28PRen(m);
  if(renal){c.tissue=k==13?T_FLUID:ren==2||ren==4?T_RENAL_MEDULLA:T_RENAL_CORTEX;c.bd=-od;}
  else if(s28PAbdomen(m,k==2?0:k==7?1:k==6?2:k==1?3:-1,od,c)){
    // Hacia los lados las capas del tubo digestivo se funden en una pared uniforme (564).
    if(k==7&&abs(c.n.y)<(c.tissue==T_SOFT_CAPSULE?${S0028_GUT_LAYER_FADE[Tissue.SoftCapsule]}:c.tissue==T_GUT_SUBMUCOSA?${S0028_GUT_LAYER_FADE[Tissue.GutSubmucosa]}:c.tissue==T_GUT_MUSCULARIS?${S0028_GUT_LAYER_FADE[Tissue.GutMuscularis]}:0.0))c.tissue=T_BOWEL;
    return;
  }
  else if(k==0){
    c.n=abdominalAtlasGradient(m,4);c.bd=-od;
    if(-od<CAPSULE_MM){c.tissue=T_CAPSULE;if(dGb-uGbExtra.y>GALLBLADDER_CONTACT_MM-od){c.iface=IF_LIVER_CAPSULE;c.ifd=-od;}return;}
    c.tissue=T_LIVER;return;
  }
  else if(k==8&&s28PLA(m,8)>0.0){c.tissue=s28PLA(m,8)<=2.0?T_PSOAS:T_QUADRATUS;c.bd=-od;return;}
  else{
    float dome=k<0?s28Dia(m):-1.0;
    if(dome>=0.0){c.tissue=T_DIAPHRAGM;c.bd=min(min(dome,DIAPHRAGM_MM-dome),e.z);
      float cs=chestSd(m);c.n=normalize(vec3(chestSd(m+vec3(1.5,0.0,0.0))-cs,chestSd(m+vec3(0.0,1.5,0.0))-cs,chestSd(m+vec3(0.0,0.0,1.5))-cs)+vec3(0.0,0.0,-1e-4));
      if(dome>0.5*DIAPHRAGM_MM){c.iface=IF_DIAPHRAGM_LIVER;c.ifd=DIAPHRAGM_MM-dome;}}
    else{
      // Sin máscara que lo reclame es grasa, la rotule o no el TAC: dentro de la cavidad, visceral y ecogénica (351 y 364), perirrenal
      // en torno al riñón; pegada a la pared, al corazón o a menos de 50 mm de la piel, hipoecoica. Se pasa grano a grano (563).
      bool in28=e.z<999.0;float skin=in28?0.0:-torsoDepth(m)-${S0028_SUBCUTANEOUS_REACH_MM.toFixed(1)};
      // La grasa preperitoneal queda por fuera del peritoneo: su línea va sobre el hígado, también del lado de la grasa (379).
      float lv=ren<3&&e.z<${S0028_PREPERITONEAL_MM.toFixed(1)}?s28PA(m,0):1e3;
      if(lv<${S0028_LIVER_SEAM_MM.toFixed(1)}){c.iface=IF_PERITONEUM;c.ifd=max(lv,0.0);}
      c.tissue=ren==4?T_RENAL_PELVIS:ren>2?T_RENAL_SINUS:(in28||skin>0.0)&&e.y<${S0028_PERIRENAL_MM.toFixed(1)}?T_PERIRENAL:
        (in28?(e.z-mix(${S0028_PREPERITONEAL_START_MM.map((v) => v.toFixed(1)).join()},smoothstep(${S0028_PREPERITONEAL_Y.map((v) => v.toFixed(1)).join()},m.y)))/${S0028_PREPERITONEAL_FADE_MM.toFixed(1)}:skin/${S0028_SUBCUTANEOUS_FADE_MM.toFixed(1)}+0.5)<
        (lv<${S0028_LIVER_FAT_MM.toFixed(1)}?0.5:fract(dot(floor(m),${`vec3(${S0028_FAT_GRAIN.join()})`})))||s28PT(m,3)<clamp(m.z-${S0028_EPICARDIAL_Z0.toFixed(1)},${S0028_EPICARDIAL_LOW_MM.toFixed(1)},${S0028_EPICARDIAL_MM.toFixed(1)})?T_FAT:T_MESENTERIC_FAT;
      c.bd=0.0;
    }
  }
  // Contorno acústico renal: el borde O de la máscara, a ambos lados; no en el seno ni en la corteza que lo mira (564).
  if(ren<3&&abs(e.y)<${S0028_RENAL_FACE_MM.toFixed(1)}&&abs(e.y)<c.ifd){c.iface=IF_RENAL_CAPSULE;c.ifd=abs(e.y);}
}
Cls classifyWith(vec3 m,bool withCurtain){
  Cls c;
  c.tissue=T_AIR;c.bd=1e3;c.n=vec3(0,1,0);c.iface=IF_NONE;c.ifd=1e3;c.vessel=-1;
  c.rho=10.0;c.tangent=vec3(0,0,1);c.kc=0.0;c.uRef=0.0;c.rRef=1.0;c.profN=2.0;c.tgap=1e3;c.shell=1e3;
  float depth=torsoDepth(m);
  if(m.z<uTorso.z||m.z>uTorso.w||depth>0.0)return c;
  float d=-depth;
  if(d<1.5){c.tissue=T_SKIN;c.bd=min(d,1.5-d);c.iface=IF_SKIN_FAT;c.ifd=1.5-d;return c;}
  bool valid;vec4 q=s28WallAt(m,valid);
  int k;float od;vec4 b;vec2 e;
  // P3: dos o más dueños son conflicto, U sin material elegido.
  if(s28POwn(m,q,valid,k,od,b,e)>1){c.tissue=T_UNSEGMENTED;c.bd=0.0;return c;}
  // La grasa no pisa la cúpula E de P7: ahí el punto queda sin dueño (también junto al riñón, 563).
  if(k==17&&s28Dia(m)>=0.0)k=-1;
  if(k==9||k==12){
    if(b.x<0.0){c.tissue=thoracicMaterial(s28PLT(m,0))==2?T_VERTEBRA:T_BONE;c.bd=-b.x;}
    else if(b.y<0.0){c.tissue=s28PLA(m,9)<=5.0?T_VERTEBRA:T_BONE;c.bd=-b.y;}
    else if(b.z<0.0){c.tissue=T_BONE;c.bd=-b.z;}
    else{c.tissue=T_CARTILAGE;c.bd=-b.w;c.iface=IF_PERICHONDRIUM;c.ifd=-b.w;}
    return c;
  }
  if(k==16){
    s28WallLayer(q,c);
    // Pegada al hígado, la línea del peritoneo va en la superficie hepática, sobre su cápsula: una sola línea, no dos. La de la pared se
    // apaga poco a poco al acercarse a ella, como en classifyWall.
    if(c.iface==IF_PERITONEUM){float lv=s28PA(m,0);c.ifd=min(c.ifd+${S0028_SEAM_FADE.toFixed(2)}*max(0.0,${S0028_LIVER_SEAM_MM.toFixed(1)}+c.ifd-lv),max(lv,0.0));}
  }else classifyInside(m,k,od,vec3(e,valid?q.w-q.z:1e3),c);
  // Cortical ósea vista desde el tejido blando de al lado, también el músculo de la pared (decisión 543): costillas y, desde la decisión 368, también las vértebras torácicas y
  // lumbares (antes sin cara: tras la aorta su sombra se fundía con la luz y parecía una columna negra).
  float cort=min(b.x,b.y);
  if(cort<0.0||c.tissue==T_LUNG||c.tissue==T_FLUID||c.tissue==T_BLOOD)return c;
  // Una sola cara exterior. Dentro del disco no se vuelve a dibujar el platillo.
  vec2 disc=s28DiscProfile(m,cort,c.tissue);
  if(disc.x>0.0){c.tissue=T_CARTILAGE;c.bd=min(cort,disc.x);return c;}
  cort=disc.y;
  if(cort>=0.0&&cort<1.3&&cort<c.ifd){
    c.bd=min(c.bd,cort);c.iface=IF_RIB;c.ifd=cort;
    // El cuerpo lumbar refleja como un cilindro vertical de su radio: un arco continuo, no destellos sueltos.
    if(b.x<=b.y)thoracicFrame(m,c.tangent,c.kc);else{c.tangent=vec3(0.0,0.0,1.0);c.kc=${(1 / S0028_LUMBAR_BODY_RADIUS_MM).toFixed(5)};}}
  return c;
}`;

/**
 * Cara renal s0028: la normal media del contorno a 3 mm (cuatro lecturas en tetraedro, gemelo: `s0028KidneyFaceGradient`), como la
 * cápsula hepática del atlas (decisión 301). Con el gradiente local de la trilineal (`s28PGrad`) la normal seguía el escalón del
 * vóxel y la cápsula se partía en cuentas (decisión 352). Mezcla continua con el local: donde la media se anula o se da la vuelta
 * (un borde fino del hilio) manda el local, sin un salto que la CPU y la GPU puedan resolver distinto; junto al borde de la caja,
 * también.
 * @twin s0028-gradiente-renal
 */
const RENAL_FACE_GLSL = /* glsl */ `
vec3 renalAtlasFaceGradient(vec3 m,bool fat){
  int k=m.x<10.0?3:4;vec2 e=vec2(3.0,-3.0);
  vec3 g=s28PGrad(m),q=(m-S28A_LO[k])/1.5,r=S28A_DIM[k]-1.0-q;
  // Las cuatro lecturas caen dentro de la caja sólo a más de 3 mm de su borde: la media entra de 3 a 4,5 mm.
  float wb=smoothstep(3.0,4.5,1.5*min(min(min(q.x,q.y),q.z),min(min(r.x,r.y),r.z)));
  if(wb>0.0){
    vec3 v=(e.xyy*s28PA(m+e.xyy,k)+e.yyx*s28PA(m+e.yyx,k)+e.yxy*s28PA(m+e.yxy,k)+e.xxx*s28PA(m+e.xxx,k))/36.0;
    // Acuerdo entre la media y el local: su coseno; con el local degenerado (un nodo extremo de la trilineal, |g| → 0) vale 1.
    float lv=length(v),lg=length(g);
    float agree=dot(v,g)/max(lv*max(lg,0.25),1e-6)+1.0-min(1.0,lg/0.25);
    g=mix(g,v,wb*smoothstep(0.3,0.7,lv)*smoothstep(0.0,0.5,agree));
  }
  return (2.0*FACE_GRAD_EPS)*g;
}`;
// Zonas rígidas por dueño en la compresión (par GLSL de `rigidDepth` y `tableAt`): (κ, d₁, L) por nodo, interpolados
// como la CPU entre los dos nodos del tramo; la pared (d < D) no cambia; bajo ella
// σ = D + κ·(d − D − clamp(d − d₁, 0, L)).
// Orden requerido: compressionSpline escribe s28R para la línea actual antes de cada llamada al perfil. El perfil
// sólo lee esa global; no se puede adelantar ni intercalar una consulta de otra línea entre las dos llamadas.
// @twin s0028-compresion-rigida
const RIGID_FETCH = (i: string, t: string) =>
  /* glsl */ `s28R=mix(sceneTexel(${RIGID_BASE}+${i}).xyz,sceneTexel(${RIGID_BASE}+${i}+1).xyz,${t});`;
const RIGID_PROFILE = (f: string) => /* glsl */ `
float ${f}(float depth,vec3 v,out float gd,out vec3 gp){
  bool wall=depth<v.z;
  float g=${f}0(wall?depth:v.z+s28R.x*(depth-v.z-clamp(depth-s28R.y,0.0,s28R.z)),v,gd,gp);
  gd*=wall?1.0:depth>s28R.y&&depth<s28R.y+s28R.z?0.0:s28R.x;
  return g;
}`;

type Replace = (source: string, type: string, name: string, replacement: string) => string;
/** Sustituye en la fuente s0028 la clasificación interior y la de entrada por la política P3; el resto no cambia. */
export function s0028SolidsShader(source: string, replace: Replace): string {
  const start = source.search(/void\s+classifyInside\s*\(/);
  const body = source.slice(start);
  // Se conserva la búsqueda de tubos y se cambia solo el encuentro de la cava con el corazón.
  const best = body.match(/int\s+\w+\s*=\s*-1\s*;\s*float\s+(\w+)\s*=\s*1e9\s*;/),
    to = body.search(/if\s*\(\s*dDome\s*<\s*0\.0\s*\)/),
    k = S0028_CAVOATRIAL_BLEND_MM.toFixed(1);
  if (start < 0 || !best || to < best.index!) throw new Error('Falta la clasificación interior que P3 sustituye');
  const tubes = body
    .slice(best.index, to)
    .replace(/float\s+dDome\s*=\s*sdDome\(m,\s*dn\);/, 'dn=vec3(0.0,0.0,-0.5);float dDome=1000.0;')
    // Ostio y tabique en la misma fase que las cámaras. El nombre de la variable viene de la fuente, que el build acorta.
    // Fuera del saco se conserva el 1e3 inicial de ivc.x (sin unión) y solo se recorta el tubo.
    .replace(
      /(\w+)\s*=\s*\w+\(m,\s*dDome\s*\*\s*max\(1\.0,\s*-0\.5\s*\/\s*dn\.z\)\);/,
      /* glsl */ `{if(s28HeartRegion){
        float sep=beyondAtrialSeptum(s28Q),ra=s28H.x;
        float s28OstialBand=min(sep,${ATRIAL_SEPTUM_FROM_Z.toFixed(1)}-s28Q.z);
        if(k==15||s28OstialBand>-${k}||sep>=0.0){
          float s28OstialRim=max(sep,mix(smoothMin(ra,${best[1]},${k}),ra,smoothstep(-${k},0.0,s28OstialBand)));
          float ostium=k==15?max(ra-${k},s28OstialRim):1e3;
          $1=vec3(ostium,float(s28OstialRim>=0.0||(ostium>=0.0&&${best[1]}>=0.0)),-s28OstialRim);
        }
      }}`,
    );
  // El tramo lleva también la lista de candidatos de la rejilla de tubos y el hueco con los vecinos (decisión 418).
  if (!tubes.includes('dDome=1000.0')) throw new Error('Tubos s0028 sin cúpula');
  if (!tubes.includes('if(k==15||')) throw new Error('Tubos s0028 sin la cava en el corazón');
  // El material del páncreas, el bazo, el tubo digestivo y la vejiga sale del dueño P3: sin el bucle de cuatro campos.
  const loop =
    /for\s*\(\s*int\s+(\w+)\s*=\s*0\s*;\s*\1\s*<\s*4\s*;\s*\1\s*\+\+\s*\)\s*\{\s*vec2\s+(\w+)\s*=\s*abdominalAtlasValue\s*\(\s*\w+\s*,\s*\1\s*\)\s*;\s*if\s*\(\s*\2\.x\s*<\s*(\w+)\s*\)\s*\{\s*(\w+)\s*=\s*\1\s*;\s*\3\s*=\s*\2\.x\s*;\s*(\w+)\s*=\s*\2\.y\s*;\s*\}\s*\}/;
  // Su función: la última cabecera bool f(vec3, inout Cls) antes de la búsqueda (sin escribir su nombre, que el build acorta).
  const at = source.search(loop),
    abdomen = [...source.slice(0, at).matchAll(/bool\s+\w+\s*\(\s*vec3\s+(\w+)\s*,\s*inout\s+Cls\s+(\w+)\s*\)\s*\{/g)].pop();
  if (at < 0 || !abdomen) throw new Error('Falta la búsqueda de cuatro campos del abdomen');
  let open = source.indexOf('{', abdomen.index),
    end = open + 1;
  for (let depth = 1; depth; end++) depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0;
  const query = source.slice(open, end);
  if (!loop.test(query)) throw new Error('La búsqueda de cuatro campos no está en su función');
  const s28Abdomen =
    `bool s28PAbdomen(vec3 ${abdomen[1]},int s28f,float s28d,inout Cls ${abdomen[2]})` +
    query.replace(loop, `$4=s28f;$3=s28d;$5=s28f==1?mod(s28PLA(${abdomen[1]},7),128.0):0.0;`);
  open = source.search(/void\s+classifyInside\s*\(/);
  let changed = source.slice(0, open) + S0028_SOLIDS_GLSL + S0028_HEART_GLSL + s28Abdomen + '\n' + source.slice(open);
  changed = replace(changed, 'void', 'classifyInside', '');
  changed = replace(changed, 'Cls', 'classifyWith', S0028_CLASSIFY_GLSL(tubes));
  // La cara renal es el borde O de la máscara de esta persona: su gradiente analítico, no el del riñón de la otra.
  changed = replace(changed, 'vec3', 'renalAtlasFaceGradient', RENAL_FACE_GLSL);
  // Compresión rígida: la tabla del tramo de nodos con la B-spline y el perfil sobre σ(d), sin escribir sus nombres.
  const spline = changed.match(/vec4\s+\w+\s*\(\s*int\s+(\w+)\s*,\s*float\s+(\w+)\s*,\s*out\s+vec3\s+\w+\s*\)\s*\{/),
    profile = changed.match(/float\s+(\w+)\s*\(\s*float\s+\w+\s*,\s*vec3\s+\w+\s*,\s*out\s+float\s+\w+\s*,\s*out\s+vec3\s+\w+\s*\)\s*\{/);
  if (!spline || !profile) throw new Error('Falta el perfil de compresión que P3 hace rígido');
  changed = changed.replace(spline[0], 'vec3 s28R;\n' + spline[0] + RIGID_FETCH(spline[1], spline[2]));
  let close = changed.indexOf(profile[0]) + profile[0].length;
  for (let depth = 1; depth; close++) depth += changed[close] === '{' ? 1 : changed[close] === '}' ? -1 : 0;
  changed =
    changed.slice(0, close).replace(profile[0], profile[0].replace(profile[1], profile[1] + '0')) +
    RIGID_PROFILE(profile[1]) +
    changed.slice(close);
  // El material ya es seno. El rótulo 3 es grasa derivada del TAC; el 5 agrupa el contenido sin subclasificar.
  // Calibración visual de la amplitud en cada plano del haz (520). La sangre y el colector tienen su propio material.
  return changed.replace(
    /* glsl */ `return RT_S.w`,
    /* glsl */ `return (s28PRen(m) == 3 ? ${S0028_SINUS_FAT_GAIN} : ${S0028_SINUS_OTHER_GAIN}) * RT_S.w`,
  );
}
