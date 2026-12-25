import { beforeAll, expect, it } from 'vitest';
import { gpuPlan } from '../anatomy/people/s0028/gpu';
import type { InstalledPerson } from '../anatomy/person';
import { AnatomyScene } from '../anatomy/scene';
import { Simulator } from '../app/simulator';
import { NORMAL_ADULT } from '../cases';
import { clonePatient } from '../physiology/patientState';
import { UltrasoundRenderer } from '../ultrasound/renderer';
import { CONVEX_C35_PROFILE } from '../ultrasound/transducerProfile';
import { loadS0028Fixture } from './support/legacyPerson/loadS0028Fixture';
import { fixturePerson } from './support/legacyPerson/state';
import { recordingGl } from './support/recordingGl';

let person: InstalledPerson;
beforeAll(() => {
  loadS0028Fixture();
  const cpu = fixturePerson();
  person = { ...cpu, gpu: gpuPlan(cpu), loadSurfaces: () => Promise.resolve({}) };
}, 60_000);

/** WebGL falso que dice ser `backend` (WEBGL_debug_renderer_info): el renderer elige los programas de ese equipo. */
function backendGl(backend: string) {
  const rec = recordingGl({ width: 320, height: 240 });
  const gl = rec.canvas.getContext('webgl2')!;
  const extension = gl.getExtension.bind(gl),
    parameter = gl.getParameter.bind(gl);
  gl.getExtension = ((name: string) =>
    name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 999999 } : (extension(name) as unknown)) as typeof gl.getExtension;
  gl.getParameter = (key: number) => (key === 999999 ? backend : (parameter(key) as unknown));
  return rec;
}
it('s0028 va por etapas también en la GPU nativa (decisión 406)', () => {
  const scene = new AnatomyScene(NORMAL_ADULT, undefined, person);
  expect(scene.kidneyRight.sinusRadii).toEqual([30, 12, 6.5]);
  for (const backend of ['Metal', 'SwiftShader']) {
    const rec = backendGl(backend);
    const renderer = new UltrasoundRenderer(rec.canvas, scene, CONVEX_C35_PROFILE, person.gpu);
    expect(renderer.transmissionHitsPipeline).toBe('staged-atlas');
    expect(!!Reflect.get(renderer, 'rawStages'), backend).toBe(true);
    renderer.dispose();
    expect(rec.misuse).toEqual([]);
  }
});

// Una repetición de medida (`frameCostMs`) emite solo el último dibujo de la pasada: con B o A0 por etapas mediría una
// fracción de su coste sin decirlo, así que lanza antes de dibujar nada.
it('repetir B o A0 por etapas lanza antes de dibujar; sin etapas, se repite', () => {
  for (const backend of ['Metal', 'SwiftShader']) {
    const rec = backendGl(backend);
    const sim = new Simulator(clonePatient(NORMAL_ADULT), rec.canvas, undefined, undefined, person);
    for (const pass of ['transmissionHits', 'rawField'] as const) {
      rec.draws.length = 0;
      expect(() => sim.render({ repeat: { pass, times: 3 } }), `${backend} ${pass}`).toThrow(/por etapas/);
      expect(rec.draws).toHaveLength(0);
    }
    const drawsWith = (times: number) => {
      rec.draws.length = 0;
      sim.render({ repeat: { pass: 'axial', times } });
      return rec.draws.length;
    };
    drawsWith(0);
    expect(drawsWith(3) - drawsWith(0), backend).toBe(3);
    sim.dispose();
    expect(rec.misuse).toEqual([]);
  }
});
