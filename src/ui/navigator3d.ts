import * as THREE from 'three';
import type { PersonSurfaces } from '../anatomy/person';
import { torsoSkinPoint } from '../anatomy/primitives';
import { bodySection } from '../anatomy/referenceBody';
import type { AnatomyScene, VesselCaliber } from '../anatomy/scene';
import { errorLog } from '../app/errorLog';
import type { ProbeFrame, ProbePose, Transducer } from '../probe/probe';
import { translateProbe } from '../probe/translation';
import { buildAnatomyGroups } from './navigator3d/anatomyGroups';
import { CM, disposeObject } from './navigator3d/common';
import { buildFan, buildProbe, updateFan } from './navigator3d/probe';
import { bindRespiratoryMotion } from './navigator3d/respiratoryMotion';
import { REGISTERED_TRUNK_TOP } from './navigator3d/shoulders';

/**
 * Navegador 3D «Sonda y abdomen» (guía §8, §17): tronco con piel translúcida,
 * esqueleto (costillas de ambos lados, esternón, columna, crestas ilíacas),
 * diafragma, hígado (malla extraída del MISMO campo implícito que corta el
 * haz, por marching cubes), vesícula, vasos con radio variable, sonda
 * convexa con marcador y abanico del plano de imagen.
 *
 * Interacción (misma convención que EchoTwin):
 *   arrastrar piel = deslizar · arrastrar el marcador azul o rueda = rotar ·
 *   ⇧+arrastrar = bascular · ⌥+arrastrar = inclinar · botón derecho = orbitar ·
 *   ⌘/Ctrl+rueda = zoom. Nunca teletransporta a una vista.
 *
 * Unidades de la escena: cm (anatomía en mm / 10). Ejes del paciente: +x
 * izquierda, +y anterior, +z craneal. Sin activos externos: todo procedural.
 */
export interface Navigator3DOptions {
  getPose: () => ProbePose;
  setPose: (p: ProbePose) => void;
  getFrame: () => ProbeFrame;
  getDepthMm: () => number;
  getRespCaudalMm: () => number;
  /** Calibres del caso (escala de radio por vaso y sección de la VCI) en régimen. */
  getCaliber: () => VesselCaliber;
  onContextChange?: (state: 'lost' | 'restored') => void;
}

/** Campo de visión vertical de la cámara (grados) en un lienzo apaisado o cuadrado. */
const FOV_DEG = 35;
/** Fondo del lienzo 3D. */
const CLEAR_COLOR = 0x0f1319;

export interface NavigatorLayers {
  skin: boolean;
  skeleton: boolean;
  organs: boolean;
  vessels: boolean;
  windows: boolean;
}

/**
 * Destino de la escena estática. three.js solo aplica el mapeo de tono y la codificación sRGB al dibujar en pantalla o en
 * un destino marcado `isXRRenderTarget` (WebGLPrograms y WebGLRenderer de three 0.186): con esa marca y la textura en sRGB,
 * lo guardado tiene los mismos valores que tendría la pantalla y la mezcla del abanico translúcido no cambia.
 * `navigator3d.test.ts` comprueba que la versión instalada conserva ese comportamiento.
 */
export function buildStaticTarget(width: number, height: number, samples: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, {
    samples,
    depthBuffer: true,
    depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType),
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  // Mismo formato en la textura y en su búfer multimuestra: sin él three elige SRGB8_ALPHA8 para uno y RGBA8 para la otra,
  // y la resolución del antialiasing falla. Los valores guardados ya van codificados por el sombreador.
  target.texture.internalFormat = 'RGBA8';
  (target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  return target;
}

/** Un triángulo que cubre la pantalla y copia tal cual el color y la profundidad de la escena estática guardada. */
function buildComposite() {
  const material = new THREE.ShaderMaterial({
    uniforms: { tColor: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader:
      'uniform sampler2D tColor;uniform sampler2D tDepth;varying vec2 vUv;void main(){gl_FragColor=texture2D(tColor,vUv);gl_FragDepth=texture2D(tDepth,vUv).r;}',
    depthTest: true,
    depthFunc: THREE.AlwaysDepth,
    depthWrite: true,
    toneMapped: false,
    blending: THREE.NoBlending,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return {
    scene,
    camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    setSource(target: THREE.WebGLRenderTarget): void {
      material.uniforms.tColor.value = target.texture;
      material.uniforms.tDepth.value = target.depthTexture;
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
    },
  };
}

export class Navigator3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  /**
   * El marco anatómico del simulador es LEVÓGIRO (x = izquierda del paciente, y anterior,
   * z craneal; véase `anatomy/scene.ts`), y three.js es dextrógiro: sin corregirlo, el
   * avatar se ve en espejo (hígado a la izquierda del paciente). Todo lo anatómico cuelga
   * de este grupo con escala x = −1, de modo que el mundo three.js queda con la derecha del
   * paciente en +x; three.js invierte solo el sentido de las caras cuando el determinante
   * es negativo. Las intersecciones se devuelven al marco anatómico con `worldToLocal`.
   */
  private world = new THREE.Group();
  private camera: THREE.PerspectiveCamera;
  /** Vista por defecto: anterior oblicua desde la derecha del paciente, cabeza arriba (convención clínica: su derecha a la izquierda de pantalla). */
  private orbit = { azimuth: 0.6, elevation: 0.2, distance: 66, target: new THREE.Vector3(1.5, 0, -8) };
  private skin: THREE.Mesh;
  private skeleton: THREE.Group;
  private organs: THREE.Group;
  private vessels: THREE.Group;
  private windows: THREE.Group;
  private probe: THREE.Group;
  private marker: THREE.Group;
  private fan: THREE.Mesh;
  private fanEdges: THREE.LineSegments;
  private raycaster = new THREE.Raycaster();
  private dragging: 'slide' | 'rotate' | 'rock' | 'tilt' | 'orbit' | null = null;
  private lastX = 0;
  private lastY = 0;
  private slideScale = { phiPerPixel: 0, zPerPixel: 0 };
  /** Algo de la escena estática cambió (cámara, capas, anatomía, respiración, tamaño): hay que volver a dibujarla entera. */
  private dirty = true;
  /** Solo cambiaron la sonda o el abanico: basta recomponer la escena estática guardada y dibujarlos encima. */
  private poseDirty = true;
  /**
   * La escena estática ya dibujada con la cámara actual, color y profundidad. El cuerpo, los órganos y los vasos suman
   * unos tres millones de triángulos; al mover la sonda solo cambian ella y el abanico, así que no se redibujan.
   */
  private staticTarget: THREE.WebGLRenderTarget | null = null;
  private readonly composite = buildComposite();
  private renderSerial = 0;
  /** Cambia solo al enviar un dibujo real, también con cámara/capas en pausa. */
  get renderRevision(): number {
    return this.renderSerial;
  }
  /** La valla de ecografía no cubre el contexto WebGL separado de three.js. */
  get gpuContext(): WebGL2RenderingContext {
    return this.renderer.getContext() as WebGL2RenderingContext;
  }
  private lastResp = -1;
  private respiratoryMotion: ReturnType<typeof bindRespiratoryMotion> | null = null;
  private readonly respiratoryWeights = new WeakMap<object, Float32Array>();
  private lastPoseKey = '';
  private lastDepth = -1;
  layers: NavigatorLayers = { skin: true, skeleton: true, organs: true, vessels: true, windows: true };
  private disposed = false;
  /**
   * Grupos de la anatomía anterior, pendientes de liberar TRAS el primer render con la nueva: si
   * sus materiales se liberan antes, three.js borra los programas GLSL que ya no usa nadie y los
   * materiales nuevos (misma clave) los recompilan — 5 de 10 programas por cambio de caso, varios
   * segundos con SwiftShader (el HUD de la e2e llegó a quedarse 15 s sin cuadro nuevo).
   */
  private retired: THREE.Object3D[] = [];

  constructor(
    private readonly host: HTMLElement,
    private anatomy: AnatomyScene,
    private readonly transducer: Transducer,
    private readonly opts: Navigator3DOptions,
    private readonly surfaces: PersonSurfaces = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(CLEAR_COLOR);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.display = 'block';
    this.camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 1, 400);
    this.scene.add(new THREE.HemisphereLight(0xe8eef5, 0x1a1f28, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(-30, 40, 25);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xcfe4ff, 0.8);
    rim.position.set(20, 10, -30);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0x9fc0ff, 0.5);
    fill.position.set(30, -20, 10);
    this.scene.add(fill);

    ({
      skin: this.skin,
      skeleton: this.skeleton,
      organs: this.organs,
      vessels: this.vessels,
      windows: this.windows,
    } = buildAnatomyGroups(anatomy, opts.getCaliber(), surfaces));
    const p = buildProbe(transducer);
    this.probe = p.probe;
    this.marker = p.marker;
    const fan = buildFan();
    this.fan = fan.fan;
    this.fanEdges = fan.edges;
    this.world.scale.set(-1, 1, 1);
    this.world.add(this.skin, this.skeleton, this.organs, this.vessels, this.windows, this.probe, this.fan, this.fanEdges);
    this.scene.add(this.world);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    el.addEventListener('lostpointercapture', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointermove', this.onHover);
    // después de los de three: al restaurarse, su estado ya es el del contexto nuevo
    el.addEventListener('webglcontextlost', this.onContextLost);
    el.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  /**
   * Sustituye la anatomía (cambio de caso): el hábito cambia la pared, la piel y los
   * recortes del hígado, así que se reconstruyen los grupos anatómicos; los anteriores se
   * liberan después del siguiente render (`retired`). Sonda, abanico, cámara y gestos se conservan.
   */
  setAnatomy(anatomy: AnatomyScene): void {
    if (anatomy === this.anatomy) return;
    this.anatomy = anatomy;
    this.respiratoryMotion?.release();
    this.respiratoryMotion = null;
    for (const g of [this.skin, this.skeleton, this.organs, this.vessels, this.windows]) {
      this.world.remove(g);
      this.retired.push(g);
    }
    ({
      skin: this.skin,
      skeleton: this.skeleton,
      organs: this.organs,
      vessels: this.vessels,
      windows: this.windows,
    } = buildAnatomyGroups(anatomy, this.opts.getCaliber(), this.surfaces));
    this.world.add(this.skin, this.skeleton, this.organs, this.vessels, this.windows);
    this.setLayers({});
    this.dirty = true;
  }

  dispose(): void {
    this.disposed = true;
    this.releaseRetired();
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.respiratoryMotion?.release();
    this.respiratoryMotion = null;
    this.staticTarget?.depthTexture?.dispose();
    this.staticTarget?.dispose();
    this.composite.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Modo alumno: los vasos se ocultan aunque la capa esté marcada (el calibre delata el caso). */
  private studentMode = false;

  setStudentMode(on: boolean): void {
    this.studentMode = on;
    this.setLayers({});
  }

  /** Ventanas del paso activo: sus anillos son los que se ven. */
  private shownWindows: readonly string[] = [];

  /**
   * Al elegir una ventana se ven los anillos de su paso y la cámara pasa, si hace falta, al lado del cuerpo en que se apoya la sonda
   * (decisión 541): la esplenorrenal quedaba detrás del tronco.
   */
  showWindow({ phi }: Pick<ProbePose, 'phi'>, shown: readonly string[]): void {
    this.shownWindows = shown;
    const front = phi - Math.PI / 2;
    this.orbit.azimuth = THREE.MathUtils.clamp(0.6, front - 1, front + 1);
    this.setLayers({});
  }

  setLayers(l: Partial<NavigatorLayers>): void {
    this.layers = { ...this.layers, ...l };
    this.skin.visible = this.layers.skin;
    this.skeleton.visible = this.layers.skeleton;
    this.organs.visible = this.layers.organs;
    this.vessels.visible = this.layers.vessels && !this.studentMode;
    this.windows.visible = this.layers.windows;
    for (const ring of this.windows.children) ring.visible = !ring.name || this.shownWindows.includes(ring.name);
    (this.skin.material as THREE.MeshStandardMaterial).opacity =
      this.layers.organs || this.layers.vessels || this.layers.skeleton ? 0.34 : 0.85;
    this.dirty = true;
  }

  zoomBy(f: number): void {
    this.orbit.distance = THREE.MathUtils.clamp(this.orbit.distance * f, 22, 140);
    this.dirty = true;
  }

  /** Centra la cámara en la sonda. */
  centerOnProbe(): void {
    const fr = this.opts.getFrame();
    this.orbit.target.set(-fr.face[0] * CM, fr.face[1] * CM, fr.face[2] * CM);
    this.orbit.distance = 32;
    this.dirty = true;
  }

  // --- interacción ---------------------------------------------------------

  private ndc(e: PointerEvent): THREE.Vector2 {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private hitSkin(e: PointerEvent): { phi: number; z: number } | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const hits = this.raycaster.intersectObject(this.skin, false);
    if (!hits.length) return null;
    const p = this.world.worldToLocal(hits[0].point.clone()); // → marco anatómico
    const t = this.anatomy.torso;
    const z = p.z / CM;
    if (z > REGISTERED_TRUNK_TOP) return null;
    return { phi: Math.atan2(p.y / CM - bodySection(0, z, t.profile!)[3], p.x / CM), z };
  }

  private hitMarker(e: PointerEvent): boolean {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    return this.raycaster.intersectObject(this.marker, true).length > 0;
  }

  private onHover = (e: PointerEvent): void => {
    if (this.dragging) return;
    this.renderer.domElement.style.cursor = this.hitMarker(e) ? 'grab' : this.hitSkin(e) ? 'crosshair' : 'default';
  };

  private onDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (e.button === 2) this.dragging = 'orbit';
    else if (e.shiftKey) this.dragging = 'rock';
    else if (e.altKey) this.dragging = 'tilt';
    else if (this.hitMarker(e)) this.dragging = 'rotate';
    else {
      const hit = this.hitSkin(e);
      if (hit) {
        this.dragging = 'slide';
        const skin = torsoSkinPoint(hit.phi, hit.z, this.anatomy.torso);
        const point = this.world.localToWorld(new THREE.Vector3(...skin).multiplyScalar(CM));
        const height = this.renderer.domElement.getBoundingClientRect().height;
        const mmPerPixel =
          (2 * this.camera.position.distanceTo(point) * Math.tan((this.camera.fov * Math.PI) / 360)) / (Math.max(1, height) * CM);
        const cy = bodySection(0, hit.z, this.anatomy.torso.profile!)[3];
        // Relative cylindrical drag: the camera sets scale, not a second skin
        // hit. Capture keeps the gesture moving past the silhouette and around
        // the back, where ray picking otherwise pins the probe at the outline.
        this.slideScale = {
          // world mirrors anatomical x: a rightward gesture decreases phi.
          phiPerPixel: -mmPerPixel / Math.max(40, Math.hypot(skin[0], skin[1] - cy)),
          zPerPixel: mmPerPixel / Math.cos(this.orbit.elevation),
        };
      } else this.dragging = 'orbit';
    }
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    const p = this.opts.getPose();
    switch (this.dragging) {
      case 'slide': {
        this.opts.setPose(
          translateProbe(
            p,
            p.phi + dx * this.slideScale.phiPerPixel,
            p.z - dy * this.slideScale.zPerPixel,
            this.anatomy.torso,
            this.transducer,
          ),
        );
        break;
      }
      case 'rotate':
        this.opts.setPose({ ...p, yaw: p.yaw + dx * 0.01 });
        break;
      case 'rock':
        this.opts.setPose({ ...p, rock: p.rock + dx * 0.006 });
        break;
      case 'tilt':
        this.opts.setPose({ ...p, tilt: p.tilt + dy * 0.006 });
        break;
      case 'orbit':
        // como OrbitControls: arrastrar a la derecha gira el avatar hacia la derecha
        // (la cámara va hacia la izquierda de pantalla); arrastrar abajo sube la cámara
        this.orbit.azimuth -= dx * 0.008;
        this.orbit.elevation = THREE.MathUtils.clamp(this.orbit.elevation + dy * 0.008, -1.3, 1.3);
        this.dirty = true;
        break;
    }
  };

  private onUp = (): void => {
    this.dragging = null;
  };

  // --- contexto WebGL (three ya hace el preventDefault que permite restaurarlo) ---

  private onContextLost = (): void => {
    errorLog.report('navegador3d', 'contexto WebGL 3D perdido');
    this.renderer.domElement.hidden = true;
    this.opts.onContextChange?.('lost');
  };

  /** three rehace su estado (`initGLContext`): el fondo vuelve a negro y la escena estática no tiene recursos. */
  private onContextRestored = (): void => {
    this.renderer.setClearColor(CLEAR_COLOR);
    this.dirty = true;
    this.renderer.domElement.hidden = false;
    this.opts.onContextChange?.('restored');
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) {
      this.zoomBy(Math.exp(e.deltaY * 0.002));
      return;
    }
    const p = this.opts.getPose();
    this.opts.setPose({ ...p, yaw: p.yaw + Math.sign(e.deltaY) * (e.shiftKey ? 0.17 : 0.05) });
  };

  // --- dibujo ---------------------------------------------------------------

  private updateCamera(): void {
    const o = this.orbit;
    const ce = Math.cos(o.elevation);
    // Azimut 0 → cámara anterior (+y) mirando al abdomen; azimut positivo → hacia la
    // derecha del paciente (+x del mundo tras el espejo de `world`). Elevación positiva →
    // hacia la cabeza. Arriba = craneal (+z): la cabeza queda arriba y la derecha del
    // paciente a la izquierda de pantalla, como al mirarlo de frente.
    const dir = new THREE.Vector3(Math.sin(o.azimuth) * ce, Math.cos(o.azimuth) * ce, Math.sin(o.elevation));
    this.camera.position.copy(o.target).add(dir.multiplyScalar(o.distance));
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(o.target);
  }

  private fitSize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) {
      this.renderer.setSize(w, h, false);
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
      this.camera.aspect = w / h;
      // En un lienzo más alto que ancho (el corte plegado) se abre el campo vertical para conservar el ancho
      // visible de un lienzo cuadrado: el tronco no se recorta por los lados
      this.camera.fov = w >= h ? FOV_DEG : (2 * Math.atan(Math.tan((FOV_DEG * Math.PI) / 360) * (h / w)) * 180) / Math.PI;
      this.camera.updateProjectionMatrix();
      this.dirty = true;
    }
  }

  draw(): void {
    if (this.disposed) return;
    // sin contexto no se consume nada pendiente: la restauración lo redibuja todo (con el MSAA del contexto nuevo)
    if (this.renderer.getContext().isContextLost()) return;
    this.fitSize();
    const fr = this.opts.getFrame();
    // Un cine anterior cambia el plano adquirido aunque los controles permanezcan quietos.
    const key = [...fr.face, ...fr.axial, ...fr.lateral].map((v) => v.toFixed(4)).join('|');
    const resp = this.opts.getRespCaudalMm();
    const depth = this.opts.getDepthMm();
    if (key !== this.lastPoseKey || depth !== this.lastDepth) {
      this.lastPoseKey = key;
      this.lastDepth = depth;
      this.poseDirty = true;
    }
    // La respiración mueve órganos y vasos: eso sí cambia la escena estática. Las dos apneas
    // (0 y 30 mm), a las que se llega frenando, son exactas.
    if (Math.abs(resp - this.lastResp) > (resp % 30 && 0.3)) {
      this.lastResp = resp;
      this.dirty = true;
    }
    if (!this.dirty && !this.poseDirty) return;
    const redrawStatic = this.dirty || !this.staticTarget;
    this.dirty = false;
    this.poseDirty = false;
    if (redrawStatic) {
      // El mismo peso material que usa la anatomía: inserciones y región paravertebral quietas.
      // En apnea desde el arranque no se crean los buffers; al pedirla después se restauran las posiciones exactas.
      if (resp !== 0 && !this.respiratoryMotion)
        this.respiratoryMotion = bindRespiratoryMotion(
          [this.organs, this.vessels],
          (m) => this.anatomy.respiratoryWeight(m),
          this.respiratoryWeights,
        );
      this.respiratoryMotion?.apply(resp);
    }
    // sonda: base (lateral, elevación, axial) → (x, y, z) locales
    this.probe.position.set(fr.face[0] * CM, fr.face[1] * CM, fr.face[2] * CM);
    this.probe.setRotationFromMatrix(
      new THREE.Matrix4().makeBasis(new THREE.Vector3(...fr.lateral), new THREE.Vector3(...fr.elevation), new THREE.Vector3(...fr.axial)),
    );
    updateFan(this.fan, this.fanEdges, fr, this.transducer, depth);
    this.updateCamera();
    if (redrawStatic) this.renderStatic();
    this.renderMoving();
    this.renderSerial++;
    this.releaseRetired();
  }

  /** Lo que se mueve con la sonda; todo lo demás es la escena estática. */
  private get moving(): THREE.Object3D[] {
    return [this.probe, this.fan, this.fanEdges];
  }

  /** Dibuja la escena sin la sonda ni el abanico en el destino guardado, con el mismo tono y color que la pantalla. */
  private renderStatic(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.staticTarget || this.staticTarget.width !== size.x || this.staticTarget.height !== size.y) {
      this.staticTarget?.depthTexture?.dispose();
      this.staticTarget?.dispose();
      this.staticTarget = buildStaticTarget(
        size.x,
        size.y,
        this.renderer.getContext().getParameter(WebGL2RenderingContext.SAMPLES) as number,
      );
      this.composite.setSource(this.staticTarget);
    }
    const moving = this.moving;
    const shown = moving.map((o) => o.visible);
    for (const o of moving) o.visible = false;
    this.renderer.setRenderTarget(this.staticTarget);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    moving.forEach((o, i) => (o.visible = shown[i]));
  }

  /** Copia a la pantalla el color y la profundidad guardados y dibuja encima solo la sonda y el abanico. */
  private renderMoving(): void {
    const still = [this.skin, this.skeleton, this.organs, this.vessels, this.windows];
    const shown = still.map((o) => o.visible);
    for (const o of still) o.visible = false;
    this.renderer.autoClear = false;
    try {
      this.renderer.clear();
      this.renderer.render(this.composite.scene, this.composite.camera);
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.renderer.autoClear = true;
      still.forEach((o, i) => (o.visible = shown[i]));
    }
  }

  private releaseRetired(): void {
    for (const g of this.retired) disposeObject(g);
    this.retired = [];
  }
}
