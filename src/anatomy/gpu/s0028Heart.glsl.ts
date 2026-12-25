import type { Vec3 } from '../../core/vec3';
import { cross } from '../../core/vec3';
import {
  AORTIC,
  ATRIAL_AXIS,
  ATRIAL_SEPTUM,
  ATRIAL_SEPTUM_FROM_Z,
  ATRIAL_SEPTUM_MM,
  CHORDA_MM,
  CUSP_HALF_MM,
  HEART_BOUND,
  HEART_BOX,
  HEART_FACE_MM,
  HEART_FACE_SHIFT_MM,
  HEART_FIELDS,
  HEART_MOTION,
  HEART_NORMAL_MM,
  LEAFLET_ANGLES,
  LEAFLET_BODY,
  LEAFLET_HALF_MM,
  LV_AXIS,
  LV_BASE,
  LV_SEPTAL,
  MITRAL,
  MYOCARDIUM_LOOK as LOOK,
  PAPILLARY_TIPS,
  PULMONARY,
  TRICUSPID,
  type CuspValve,
} from '../people/s0028/heartModel';

const f = (x: number) => x.toFixed(5);
const vec = (v: readonly number[]) => `vec${v.length}(${v.map(f).join(',')})`;
const MITRAL_SIDE = cross(MITRAL.axis, MITRAL.major);
const [MOVE_XY, MOVE_Z] = HEART_MOTION;
const cusps = (v: CuspValve) => `${vec(v.axis)},${vec(v.major)},${vec(v.size)}`;
const outlet = (v: { axis: Vec3; radius: number }) => `${vec(v.axis)},${f(v.radius)}`;

/**
 * Corazón de s0028 en el shader (decisión 545): gemelo de `people/s0028/heart.ts`, con las mismas constantes. Las lecturas usan el
 * filtro del hardware: su peso de 8 bits yerra hasta 0,024 mm en Metal, y los ocho nodos de los demás campos doblaban aquí la compilación en
 * SwiftShader. Por lo mismo se llama una sola vez al gradiente y el punto del reposo llega calculado.
 * @twin s0028-corazon
 */
export const S0028_HEART_GLSL = /* glsl */ `
vec3 heartMaterial(vec3 m){
  vec3 lo=${vec(MOVE_XY.originMm)},q=clamp((m-lo)/${f(MOVE_XY.pitchMm)},vec3(0.0),${vec(MOVE_XY.dimensions.map((n) => n - 1))});
  vec3 s=vec3(textureSize(uThoracicAtlas,0));
  float e=mix(uMotion.z,uMotion.y,clamp(1.75-dot(m-${vec(LV_BASE)},${vec(LV_SEPTAL)})/20.0,0.0,1.0));
  return m+e*vec3(textureLod(uThoracicAtlas,(q+0.5+${vec(MOVE_XY.offset)})/s,0.0).rg,textureLod(uThoracicAtlas,(q+0.5+${vec(MOVE_Z.offset)})/s,0.0).r);
}
// (distancia a la sangre, distancia a la cara externa) en un punto del reposo
vec2 heartRest(vec3 p){
  vec3 q=(p.yzx-${vec(HEART_FIELDS.originMm)})/${f(HEART_FIELDS.pitchMm)};
  if(any(lessThan(q,vec3(0.0)))||any(greaterThan(q,${vec(HEART_FIELDS.dimensions.map((n) => n - 1))})))return vec2(16.0);
  return textureLod(uThoracicAtlas,(q+0.5+${vec(HEART_FIELDS.offset)})/vec3(textureSize(uThoracicAtlas,0)),0.0).rg;
}
vec3 heartGradient(vec3 m,vec2 pick){
  vec2 h=vec2(${f(HEART_NORMAL_MM)},-${f(HEART_NORMAL_MM)});
  vec4 v=vec4(dot(heartRest(heartMaterial(m+h.xyy)),pick),dot(heartRest(heartMaterial(m+h.yyx)),pick),
    dot(heartRest(heartMaterial(m+h.yxy)),pick),dot(heartRest(heartMaterial(m+h.xxx)),pick));
  return vec3(v.x-v.y-v.z+v.w,-v.x-v.y+v.z+v.w,-v.x+v.y-v.z+v.w)/${f(4 * HEART_NORMAL_MM)};
}
vec2 leafSegment(vec2 p,vec2 e){return p-e*clamp(dot(p,e)/dot(e,e),0.0,1.0);}
// Los dos tramos de una valva desde su bisagra: vector al punto más cercano
vec2 leaflet(vec2 p,float len,vec4 angles,float open){
  vec2 t=mix(angles.xy,angles.zw,open),k=${f(LEAFLET_BODY)}*len*vec2(cos(t.x),sin(t.x));
  vec2 a=leafSegment(p,k),b=leafSegment(p-k,${f(1 - LEAFLET_BODY)}*len*vec2(cos(t.y),sin(t.y)));
  return dot(a,a)<dot(b,b)?a:b;
}
void heartKeep(inout vec4 best,float d,vec3 n){if(d<best.w)best=vec4(n,d);}
void heartInlet(vec3 q,vec3 axis,vec3 major,vec4 size,float open,inout vec4 best){
  if(dot(q,q)>1100.0)return;
  float y=dot(q,cross(axis,major))/size.y;
  if(abs(y)>0.98)return;
  float w=sqrt(1.0-y*y);
  vec2 x=vec2(dot(q,major),dot(q,axis))/w;
  vec2 a=leaflet(vec2(size.x-x.x,x.y),size.z,${vec(LEAFLET_ANGLES.major)},open),b=leaflet(vec2(size.x+x.x,x.y),size.w,${vec(LEAFLET_ANGLES.minor)},open);
  heartKeep(best,w*length(a)-${f(LEAFLET_HALF_MM)},axis*a.y-major*a.x);
  heartKeep(best,w*length(b)-${f(LEAFLET_HALF_MM)},axis*b.y+major*b.x);
}
void heartOutlet(vec3 q,vec3 axis,float radius,float open,inout vec4 best){
  if(dot(q,q)>400.0)return;
  float h=dot(q,axis);
  vec3 r=q-axis*h;
  float rho=max(length(r),1e-3);
  vec2 a=leaflet(vec2(radius-rho,h),1.22*radius,${vec(LEAFLET_ANGLES.cusp)},open);
  heartKeep(best,length(a)-${f(CUSP_HALF_MM)},axis*a.y-r*(a.x/rho));
  if(open>0.3||rho>radius)return;
  vec3 u=normalize(cross(axis,${vec(LV_SEPTAL)}));
  float side=(fract((atan(dot(r,cross(axis,u)),dot(r,u))+3.14159265)/2.0943951)-0.5)*2.0943951;
  heartKeep(best,max(rho*abs(sin(side))-${f(CUSP_HALF_MM)},abs(h-5.5)-2.5),cross(axis,r));
}
void heartChorda(vec3 p,vec3 a,vec3 b,inout vec4 best){
  vec3 ab=b-a,g=p-a;
  g-=ab*clamp(dot(g,ab)/dot(ab,ab),0.0,1.0);
  heartKeep(best,length(g)-${f(CHORDA_MM)},g);
}
vec2 leafTip(vec4 angles,float len,float open){
  vec2 t=mix(angles.xy,angles.zw,open);
  return vec2(${f(MITRAL.size[0])}-len*(${f(LEAFLET_BODY)}*cos(t.x)+${f(1 - LEAFLET_BODY)}*cos(t.y)),len*(${f(LEAFLET_BODY)}*sin(t.x)+${f(1 - LEAFLET_BODY)}*sin(t.y)));
}
// xyz, la normal; w, la distancia a la valva, cúspide o cuerda más cercana
vec4 heartValves(vec3 p,float state){
  vec4 best=vec4(0.0,1.0,0.0,8.0);
  float filling=max(state,0.0),ejecting=max(-state,0.0);
  heartInlet(p-${vec(MITRAL.center)},${cusps(MITRAL)},filling,best);
  heartInlet(p-${vec(TRICUSPID.center)},${cusps(TRICUSPID)},filling,best);
  heartOutlet(p-${vec(AORTIC.center)},${outlet(AORTIC)},ejecting,best);
  heartOutlet(p-${vec(PULMONARY.center)},${outlet(PULMONARY)},ejecting,best);
  const vec3 t0=${vec(PAPILLARY_TIPS[0])},t1=${vec(PAPILLARY_TIPS[1])},major=${vec(MITRAL.major)},axis=${vec(MITRAL.axis)};
  if(dot(p-t0,p-t0)>900.0)return best;
  vec2 a=leafTip(${vec(LEAFLET_ANGLES.major)},${f(MITRAL.size[2])},filling),b=leafTip(${vec(LEAFLET_ANGLES.minor)},${f(MITRAL.size[3])},filling);
  vec3 side=${vec(MITRAL_SIDE.map((x) => x * 0.45 * MITRAL.size[1]))},c=${vec(MITRAL.center)};
  vec3 u=0.893*(major*a.x+axis*a.y),v=0.893*(axis*b.y-major*b.x);
  heartChorda(p,t0,c+side+u,best);
  heartChorda(p,t0,c+side+v,best);
  heartChorda(p,t1,c-side+u,best);
  heartChorda(p,t1,c-side+v,best);
  return best;
}
bool nearGreatVessels(vec3 m){return all(greaterThan(m,${vec(HEART_BOX.map(([lo]) => lo))}))&&all(lessThan(m,${vec(HEART_BOX.map(([, hi]) => hi))}));}
// Cuánto se ha pasado un punto del reposo del tabique interauricular hacia la AI
float beyondAtrialSeptum(vec3 p){return min(dot(p-${vec(ATRIAL_SEPTUM)},${vec(ATRIAL_AXIS)})+${f(ATRIAL_SEPTUM_MM)},p.z-${f(ATRIAL_SEPTUM_FROM_Z)});}
// Sangre, valva, pared o grasa del saco en m, con su punto del reposo p y sus distancias d (sac, al saco); falso si no hay corazón
bool heartAt(vec3 m,vec3 p,vec2 d,float sac,inout Cls c){
  float near=abs(d.x);
  vec2 wall=vec2(0.0);
  c.n=vec3(0.0,1.0,0.0);
  if(d.x<0.0){
    vec4 valve=heartValves(p,uMotion.w);
    c.tissue=valve.w<0.0?T_MYOCARDIUM:T_BLOOD;
    c.bd=${f(HEART_BOUND)}*min(near,abs(valve.w));
    if(abs(valve.w)<${f(HEART_FACE_MM)}){c.iface=IF_ARTERY;c.ifd=abs(valve.w);c.n=normalize(valve.xyz);return true;}
  }else if(d.y<0.0){
    c.tissue=T_MYOCARDIUM;c.bd=${f(HEART_BOUND)}*min(near,-d.y);
    if(-d.y<near&&-d.y<${f(HEART_FACE_MM)}){c.iface=IF_PERICARDIUM;c.ifd=-d.y;wall.y=1.0;}
  }else{
    if(sac>=0.0)return false;
    c.tissue=T_FAT;c.bd=min(${f(HEART_BOUND)}*d.y,-sac);
    return true;
  }
  if(wall.y==0.0&&near<${f(HEART_FACE_MM)}){c.iface=IF_VEIN;c.ifd=near;wall.x=1.0;}
  if(wall.x+wall.y>0.0)c.n=heartGradient(m,wall);
  return true;
}
`;

/**
 * Aspecto del miocardio en la pasada B: la hélice de las fibras (de +60° en el endocardio a −60°) da más eco cuando el haz les llega de
 * través; las láminas paralelas a la pared y dos escalas más de variación rompen el gris uniforme. `p` pasa al punto del reposo: el
 * grano viaja con la pared.
 */
export const S0028_MYOCARDIUM_GLSL = /* glsl */ `
float heartNoise(vec3 q, float salt) { return valueNoise(q, uSeed + salt) - 0.5; }
float heartLook(inout vec3 p,int tissue,vec3 beam){
  if(tissue!=T_MYOCARDIUM)return 1.0;
  p=heartMaterial(p);
  vec3 r=p-${vec(LV_BASE)};
  float low=dot(r,${vec(LV_AXIS)});
  r-=${vec(LV_AXIS)}*low;
  float depth=heartRest(p).x;
  float turn=${f(LOOK.helixStart)}-${f(LOOK.helixPerMm)}*clamp(depth,0.0,${f(LOOK.helixDepthMm)});
  float along=dot(beam,normalize(cross(${vec(LV_AXIS)},r))*cos(turn)+${vec(LV_AXIS)}*sin(turn));
  // normal aproximada de la pared: la de un elipsoide alrededor del eje del VI
  float across=dot(beam,normalize(${f(LOOK.wallAspect)}*r+${vec(LV_AXIS)}*(low-${f(LOOK.wallCenterMm)})));
  float slow = ${f(LOOK.laminaDb)} * heartNoise(p / ${f(LOOK.laminaMm[1])} + depth / ${f(LOOK.laminaMm[0])}, 53.0)
    + ${f(LOOK.grainDb)} * heartNoise(p / ${f(LOOK.grainMm)}, 59.0) + ${f(LOOK.patchDb)} * heartNoise(p / ${f(LOOK.patchMm)}, 61.0);
  float atrial=1.0-smoothstep(-6.0,4.0,low);
  float loss=${f(LOOK.depthDb)}*(1.0-smoothstep(0.0,${f(LOOK.depthMm)},depth))*(1.0-atrial)+${f(LOOK.atrialDb)}*atrial-${f(LOOK.fiberDb)}*along*along-${f(LOOK.sheetDb)}*(1.0-across*across);
  return pow(10.0,(slow+max(loss,${f(LOOK.lossDb)}))/20.0);
}
`;
/**
 * Brillo de las caras del corazón: el del endocardio y el de las valvas, menos que el de una vena o una arteria con la misma cara, y a
 * trozos, como en un ecocardiograma; las facetas viajan con la pared. Las demás caras no cambian. Va detrás de
 * `S0028_MYOCARDIUM_GLSL`, que declara `heartNoise`. Sus paredes corren a menudo junto al haz: el pulso llega hasta la línea vecina
 * (decisión 546) y, como cada cara se dibuja por sus dos lados, la suma conserva la energía. `at`: distancia a lo largo del rayo, coseno
 * y profundidad; `g`, el perfil que ya tenía la cara.
 */
export const S0028_HEART_FACE_GLSL = /* glsl */ `
float obliqueShape(float delta,float cosI,float r);
float heartFace(inout vec3 m,int face,vec3 at,float g){
  if(!(face==IF_VEIN||face==IF_ARTERY||face==IF_PERICARDIUM)||!nearGreatVessels(m))return g;
  float contact=smoothstep(-3.0,-1.0,s28PT(m,3));
  vec3 p=heartMaterial(m);
  vec2 d=heartRest(p);
  if(min(abs(d.x),abs(d.y))>2.0&&d.x>0.0)return g;
  m=p;
  float db=face==IF_VEIN?${f(LOOK.endocardiumDb)}:face==IF_ARTERY?${f(LOOK.valveDb)}:mix(${f(LOOK.epicardiumDb)},${f(LOOK.pericardiumDb)},contact);
  const float shift=${f(HEART_FACE_SHIFT_MM)};
  g=obliqueShape(at.x-shift,at.y,at.z)+obliqueShape(at.x+shift,at.y,at.z);
  return g * pow(10.0, (db + ${f(LOOK.facePatchDb)} * heartNoise(p / ${f(LOOK.facePatchMm)}, 67.0)) / 20.0);
}
`;
/** Cuánto está un punto m de la pleura detrás del corazón (0 a 1): cerca de su saco o en el pulmón izquierdo anterior, junto a la punta. */
export const BEHIND_HEART_GLSL = `max((1.0-smoothstep(${f(LOOK.lungGapMm[0])},${f(LOOK.lungGapMm[1])},s28PT(m,3)))*smoothstep(${f(LOOK.lungFromZ[0])},${f(LOOK.lungFromZ[1])},m.z),smoothstep(5.0,20.0,min(m.x,m.y)))`;
/**
 * Detrás del corazón, el pulmón casi no hace de espejo: su cara es curva, late y tiene grasa delante. El eco de detrás se apaga en vez
 * de repetir el tejido de delante, como bajo la cúpula del hígado. Hacia la línea media también se va apagando, de 40 a 20 mm, donde
 * la pleura deja de hacer espejo: bajo una misma línea la sombra pasaba a hígado reflejado en un corte recto (decisión 558). Ahí pierde
 * 14 dB y queda del gris de la sombra vecina; con la pérdida entera salía entre las dos una banda negra.
 *
 * Y se apaga donde el haz reflejado vuelve a la piel (decisión 565): al inspirar, el pulmón baja junto a la pared y la pleura mira a la
 * sonda; el espejo repetía músculo y fascia y luego, fuera del cuerpo, nada: bloques negros. `u` es la dirección reflejada, y lo que le
 * falta para salir, la profundidad entre su parte hacia la sonda (la piel, como un plano) [EXTRAPOLACIÓN PROPIA].
 */
export const S0028_MIRROR_GLSL = /* glsl */ `float mirrorDb(vec3 m,vec3 u){return mix(0.5,${f(LOOK.lungMirrorDb)},max(max(0.8-0.02*abs(m.x),1.0-smoothstep(${f(LOOK.lungMirrorSkinMm[0])},${f(LOOK.lungMirrorSkinMm[1])},gl_FragCoord.y/uCoarseN*uDepth/max(-dot(u,uAxial),0.01))),${BEHIND_HEART_GLSL}));}`;
/** Lo que A1 añade a la llamada: la dirección reflejada de la línea, que ya tiene leída. */
export const S0028_MIRROR_ARG_GLSL = /* glsl */ `,h1.xyz`;
