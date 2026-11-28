/** Reproduce un ciclo de exploración en el simulador y lee el modo B y el corte del mismo cuadro. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { chromium, type Browser } from '@playwright/test';
import { Tissue } from '../../src/anatomy/tissues';
import type { ProbePose, Transducer } from '../../src/probe/probe';
import { pixelToBeam, type SectorLayout } from '../../src/ultrasound/sectorGeometry';
import { encodeBMode, encodeRgba } from './captureBMode';

const renalTissues = new Set<number>([Tissue.RenalCortex, Tissue.RenalMedulla, Tissue.RenalSinus, Tissue.RenalPelvis]);

function readPose(file: string): ProbePose {
  const pose = JSON.parse(readFileSync(file, 'utf8')) as ProbePose;
  if (!pose || !(['phi', 'z', 'lift', 'yaw', 'rock', 'tilt'] as const).every((field) => Number.isFinite(pose[field])))
    throw new Error('Pose de sonda inválida');
  return pose;
}

function captureSweep({ center, build }: { center: ProbePose | null; build: string }) {
  const hooks = window.__vexusTest!;
  const sim = hooks.sim();
  const renderer = sim.renderer;
  const clock = sim.physiology.clock;
  if (!document.querySelector('#build-info')?.textContent?.includes(build.slice(0, 7))) throw new Error('Se abrió otra versión');
  const initialRespiration = sim.patient.respiratoryPattern;
  if (sim.scene.identity.person !== 's0028' || sim.patient.id !== 'normal-adult')
    throw new Error(`El barrido requiere s0028, adulto sano. Se obtuvo ${sim.scene.identity.person}, ${sim.patient.id}`);
  if (sim.frozen || sim.color.enabled || sim.pw.enabled || sim.mmode.enabled) throw new Error('Se requiere modo B en vivo');

  if (!center) hooks.goToStartPoint('hepatorenal');
  const pose = center ?? sim.pose;
  const cycle = 60 / sim.patient.respiratoryRateMin;
  const deep = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Profunda');
  if (!deep) throw new Error('Mando de respiración profunda ausente');
  for (const cycles of [2, 4]) {
    const target = Math.round((cycles * cycle) / clock.dt);
    if (clock.step > target) throw new Error('Se sobrepasó el inicio del barrido');
    while (clock.step < target) sim.physiology.step();
    if (cycles === 2) deep.click();
  }
  if (String(sim.patient.respiratoryPattern) !== 'deep') throw new Error('La maniobra no se activó');
  const stepPerFrame = 4;
  const frameTime = stepPerFrame * clock.dt;
  const count = Math.round(cycle / frameTime);
  const saved = new Set([0, 0.125, 0.25, 0.375, 0.4, 0.5, 0.625, 0.75, 0.875, 1].map((phase) => Math.round(count * phase)));
  const start = clock.step;
  const receiverStart = 96;
  const frames = [];
  sim.setPose(pose);
  if ((['phi', 'z', 'lift', 'yaw', 'rock', 'tilt'] as const).some((key) => Math.abs(sim.pose[key] - pose[key]) > 1e-8))
    throw new Error('La pose de referencia excede los límites del contacto');
  const padding = receiverStart - renderer.acquisitionSerial;
  if (padding < 0) throw new Error('Se sobrepasó la fase inicial del receptor');
  for (let i = 0; i < padding; i++) sim.render();
  if (renderer.acquisitionSerial !== receiverStart) throw new Error('El receptor no alcanzó su fase inicial');
  renderer.setScene(sim.scene);
  for (let frame = 0; frame <= count; frame++) {
    // Un ciclo respiratorio y dos abanicos suaves de ±5 grados alrededor de la pose de referencia.
    const rock = pose.rock + (5 * Math.PI * Math.sin((4 * Math.PI * frame) / count)) / 180;
    sim.setPose({ ...pose, rock });
    if (frame > 0) sim.advance(frameTime);
    if (clock.step !== start + frame * stepPerFrame) throw new Error('El reloj no reprodujo el paso solicitado');
    sim.render();
    if (!saved.has(frame)) continue;
    const shown = renderer.displayedFrame;
    if (
      !shown ||
      shown.n !== receiverStart + frame + 1 ||
      shown.anatomy.sample.t !== clock.t ||
      Math.abs(shown.anatomy.pose.rock - rock) > 1e-8
    )
      throw new Error('El cuadro presentado no corresponde a la maniobra');
    const { width, height, gray } = renderer.readDisplay();
    const layout = { ...renderer.display };
    if (width !== layout.width || height !== layout.height) throw new Error('El mapa y la imagen no comparten cuadro');
    if (!gray.some((value) => value > 0)) throw new Error('Cuadro ecográfico vacío');
    const { frame: probe, pose: acquiredPose, compression, sample, transducer } = shown.anatomy;
    const columns = 96,
      rows = 128;
    const points = new Float32Array(3 * columns * rows);
    for (let x = 0; x < columns; x++) {
      const theta = transducer.halfSector * (2 * ((x + 0.5) / columns) - 1);
      const c = Math.cos(theta),
        s = Math.sin(theta);
      // Misma línea radial que pointOnLine, en el marco efectivo de la sonda presentado.
      const direction = probe.axial.map((a, axis) => a * c + probe.lateral[axis] * s);
      const length = Math.hypot(...direction);
      for (let y = 0; y < rows; y++) {
        const distance = transducer.curvatureRadius + (shown.bmode.depthMm * (y + 0.5)) / rows;
        for (let axis = 0; axis < 3; axis++)
          points[3 * (y * columns + x) + axis] = probe.curvatureCenter[axis] + (direction[axis] * distance) / length;
      }
    }
    // Consulta síncrona en el mismo paso. El mapa asíncrono del visor puede devolver un cuadro anterior.
    const tissue = sim.gpuQuery(points, probe, false, { compression }).tissue;
    if (tissue.length !== columns * rows || !tissue.some((value) => value > 0) || tissue.some((value) => value < 0 || value > 255))
      throw new Error('Corte anatómico vacío o inválido');
    const [bModeBytes, tissueBytes] = [gray, Uint8Array.from(tissue)].map((bytes) => {
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(text);
    });
    frames.push({
      n: shown.n,
      step: clock.step,
      time: clock.t,
      rockDeg: ((acquiredPose.rock - pose.rock) * 180) / Math.PI,
      pose: acquiredPose,
      probe,
      resp: sample.resp,
      transducer,
      bmode: shown.bmode,
      layout,
      image: { width, height, bytes: bModeBytes },
      map: { width: columns, height: rows, bytes: tissueBytes },
    });
  }
  if (frames.length !== saved.size || hooks.loggedErrors().length) throw new Error('Barrido incompleto o con errores de adquisición');
  return { build, caseId: sim.patient.id, seed: sim.patient.seed, initialRespiration, pose, frameTime, frames };
}

function projectMap(layout: SectorLayout, tr: Transducer, depth: number, map: { width: number; height: number; bytes: string }) {
  const labels = Buffer.from(map.bytes, 'base64');
  if (labels.length !== map.width * map.height) throw new Error('Mapa anatómico incompleto');
  const image = new Uint8Array(layout.width * layout.height);
  let renalCells = 0;
  for (const label of labels) if (renalTissues.has(label)) renalCells++;
  for (let y = 0; y < layout.height; y++)
    for (let x = 0; x < layout.width; x++) {
      const beam = pixelToBeam(layout, tr, depth, x, y);
      if (!beam) continue;
      const column = Math.min(map.width - 1, Math.floor(((beam.theta + tr.halfSector) / (2 * tr.halfSector)) * map.width));
      const row = Math.min(map.height - 1, Math.floor((beam.r / depth) * map.height));
      image[y * layout.width + x] = labels[row * map.width + column];
    }
  return { image, renalCells };
}

type Episode = ReturnType<typeof captureSweep>;
type Frame = Episode['frames'][number];

async function acquire(browser: Browser, address: string, center: ProbePose | null): Promise<Episode> {
  const url = new URL(address);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('El barrido usa una preview local');
  const response = await fetch(new URL('/vexus-build.json', url), { redirect: 'error' });
  if (!response.ok) throw new Error('La preview no tiene información de compilación');
  const info = (await response.json()) as { source?: { commit?: string } };
  const build = info.source?.commit;
  if (!build || !/^[a-f0-9]{40}$/.test(build)) throw new Error('Identidad de la compilación inválida');
  url.searchParams.set('e2e', 'app');
  url.searchParams.set('abdomen', 's0028');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  try {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url.href);
    await page.waitForFunction(() => Boolean(window.__vexusTest?.sim().renderer.displayedFrame), undefined, { timeout: 90_000 });
    await page.locator('[data-window="hepatorenal"]').click();
    const episode = await page.evaluate(captureSweep, { build, center });
    if (errors.length) throw new Error(errors.join('\n'));
    return episode;
  } finally {
    await page.close();
  }
}

function saveEpisode(out: string, { frames, ...episode }: Episode) {
  const acquisitions = frames.map(({ image, map, ...state }, index) => {
    const stem = String(index).padStart(2, '0');
    const b = stem + '-b.png',
      anatomy = stem + '-anatomia.png';
    const projected = projectMap(state.layout, state.transducer, state.bmode.depthMm, map);
    writeFileSync(join(out, b), encodeBMode(image.width, image.height, Buffer.from(image.bytes, 'base64')));
    writeFileSync(join(out, anatomy), encodeBMode(image.width, image.height, projected.image));
    return { ...state, image: b, anatomy, renalCells: projected.renalCells };
  });
  writeFileSync(join(out, 'barrido.json'), JSON.stringify({ ...episode, acquisitions }, null, 2) + '\n');
  console.log(`${acquisitions.length} adquisiciones emparejadas de ${episode.build.slice(0, 7)} en ${out}`);
}

function matchEpisodes(base: Episode, candidate: Episode): void {
  if (base.caseId !== candidate.caseId || base.seed !== candidate.seed || base.initialRespiration !== candidate.initialRespiration)
    throw new Error('Los barridos parten de pacientes o condiciones distintas');
  if (base.frames.length !== candidate.frames.length) throw new Error('Los barridos duran distinto');
  // Se emparejan entradas. Un cambio del contacto o de la excursión puede cambiar el marco efectivo y el diafragma.
  const fields = ['n', 'step', 'time', 'pose', 'bmode', 'transducer', 'layout'] as const;
  for (const [i, a] of base.frames.entries()) {
    const b = candidate.frames[i];
    const field = fields.find((key) => !isDeepStrictEqual(a[key], b[key]));
    if (field) throw new Error(`No se pueden emparejar los cuadros ${i + 1}. Difiere ${field}`);
  }
}

const palette = new Map<number, [number, number, number]>([
  [Tissue.Liver, [76, 148, 116]],
  [Tissue.RenalCortex, [48, 153, 201]],
  [Tissue.RenalMedulla, [85, 114, 191]],
  [Tissue.RenalSinus, [126, 211, 220]],
  [Tissue.ColonicContents, [183, 122, 185]],
  [Tissue.Bone, [224, 176, 87]],
  [Tissue.Vertebra, [224, 176, 87]],
]);

function comparisonImage(frame: Frame, cut = false): string {
  const { layout, bmode, transducer, image } = frame;
  const bottom = Math.ceil(layout.apexY + layout.scale * (transducer.curvatureRadius + bmode.depthMm)) + 5;
  const height = Math.min(image.height, bottom);
  const gray = Buffer.from(image.bytes, 'base64').subarray(0, image.width * height);
  if (!cut) return encodeBMode(image.width, height, gray).toString('base64');
  const labels = projectMap(layout, transducer, bmode.depthMm, frame.map).image;
  const rgba = Buffer.alloc(gray.length * 4);
  for (let i = 0; i < gray.length; i++) {
    const color = palette.get(labels[i]);
    for (let c = 0; c < 3; c++) rgba[4 * i + c] = color ? 0.6 * color[c] + 0.4 * gray[i] : 0.45 * gray[i];
    rgba[4 * i + 3] = 255;
  }
  return encodeRgba(image.width, height, rgba).toString('base64');
}

async function saveComparison(browser: Browser, out: string, base: Episode, candidate: Episode) {
  const frames = candidate.frames;
  const excursion = (i: number) => Math.max(base.frames[i].resp.diaphragmCaudalMm, frames[i].resp.diaphragmCaudalMm);
  let peak = 1;
  for (let i = 2; i < frames.length - 1; i++) if (excursion(i) > excursion(peak)) peak = i;
  let opposite = Math.min(frames.length - 1, peak + 1);
  for (let i = opposite + 1; i < frames.length; i++) if (frames[i].rockDeg > frames[opposite].rockDeg) opposite = i;
  const selected = [0, peak, opposite];
  const number = (n: number, decimals: number) => n.toFixed(decimals).replace('.', ',').replace('-', '−');
  const captions = selected.map((i) => {
    const a = base.frames[i],
      b = frames[i];
    const d0 = number(a.resp.diaphragmCaudalMm, 1),
      d1 = number(b.resp.diaphragmCaudalMm, 1);
    return `<strong>${number(b.time - frames[0].time, 2)} s · abanico ${number(b.rockDeg, 1)}°</strong><small>Diafragma ${d0 === d1 ? d1 : `${d0} → ${d1}`} mm</small>`;
  });
  const rows = [
    { name: `Base · ${base.build.slice(0, 7)}`, frames: base.frames, cut: false },
    { name: `Candidata · ${candidate.build.slice(0, 7)}`, frames, cut: false },
    { name: 'Corte candidato', frames, cut: true },
  ];
  const contents = rows
    .map(({ name, frames, cut }) => [
      `<strong>${name}</strong>`,
      ...selected.map((i) => `<img alt="${name}, cuadro ${i + 1}" src="data:image/png;base64,${comparisonImage(frames[i], cut)}">`),
    ])
    .flat();
  const page = await browser.newPage({ viewport: { width: 1300, height: 1040 } });
  try {
    await page.setContent(`<!doctype html><html lang="es"><meta charset="utf-8"><style>
    body {margin:0;background:#edf1f3;color:#172830;font:16px system-ui,sans-serif}
    main {box-sizing:border-box;padding:24px;width:1300px}
    h1 {margin:0;font-size:30px} p {margin:6px 0 16px;color:#3d5562}
    .grid {display:grid;grid-template-columns:108px repeat(3,minmax(0,1fr));gap:12px;align-items:center}
    img {width:100%;display:block;background:#000} small {display:block;color:#3d5562}
    </style><main><h1>Barrido hepatorrenal de s0028</h1>
    <p>Modo B a ${frames[0].bmode.depthMm} mm · mismo reloj, pose y mandos</p>
    <div class="grid"><div></div>${captions.map((caption) => `<div>${caption}</div>`).join('')}${contents.join('')}</div>
    <p>Hígado en verde · corteza y médula en azul · seno en cian · hueso en amarillo · contenido colónico en violeta</p></main></html>`);
    await page.locator('img').evaluateAll((images) => Promise.all(images.map((img) => (img as HTMLImageElement).decode())));
    await page.locator('main').screenshot({ path: join(out, 'comparacion.png') });
  } finally {
    await page.close();
  }
  console.log(`Lámina de ${selected.length} momentos de ${frames.length} cuadros emparejados en ${out}`);
}

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:6600' },
    'base-url': { type: 'string' },
    out: { type: 'string' },
    pose: { type: 'string' },
  },
});
if (!values.out) throw new Error('Indica --out con un directorio nuevo');
const out = resolve(values.out);
const center = values.pose ? readPose(values.pose) : null;
const args = process.platform === 'darwin' ? ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] : ['--enable-gpu'];
const browser = await chromium.launch({ args });
try {
  const candidate = await acquire(browser, values.url, center);
  const base = values['base-url'] ? await acquire(browser, values['base-url'], center ?? candidate.pose) : null;
  if (base) matchEpisodes(base, candidate);
  mkdirSync(out);
  if (base) await saveComparison(browser, out, base, candidate);
  else saveEpisode(out, candidate);
} finally {
  await browser.close();
}
