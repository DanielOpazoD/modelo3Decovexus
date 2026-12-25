/** Ventanas predeterminadas antes/después en el mismo runner. Solo QA; no es una calibración clínica. */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { captureBMode } from './captureBMode';
import { comparisonState } from './comparisonState';

const root = process.cwd(),
  sha = process.env.BASE_SHA;
if (!sha || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('BASE_SHA debe ser un commit exacto de 40 caracteres');
const views = ['portal', 'intercostal', 'subcostal', 'subxiphoid'] as const;
const selectedView = process.env.COMPARISON_VIEW;
if (selectedView && !views.some((id) => id === selectedView)) throw new Error('COMPARISON_VIEW no pertenece al protocolo');
const out = resolve(process.env.PORTAL_OUT ?? join(tmpdir(), 'vexus-portal-evidence'));
mkdirSync(out, { recursive: true });
const base = join(mkdtempSync(join(tmpdir(), 'vexus-portal-base-')), 'repo');
execFileSync('git', ['fetch', '--no-tags', 'origin', sha], { cwd: root, stdio: 'inherit' });
execFileSync('git', ['worktree', 'add', '--detach', base, sha], { cwd: root, stdio: 'inherit' });
// El minificador verifica rutas reales: compartir node_modules con un symlink invalida su mapa.
execFileSync('npm', ['ci', '--prefer-offline'], { cwd: base, stdio: 'inherit' });
const viteOf = (cwd: string) => join(cwd, 'node_modules/vite/bin/vite.js');
execFileSync(process.execPath, [viteOf(base), 'build'], { cwd: base, env: { ...process.env, GITHUB_SHA: sha }, stdio: 'inherit' });
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const results: Array<{
  version: string;
  sha: string;
  mode: string;
  settings: unknown;
}> = [];
try {
  for (const [version, cwd, port, commit] of [
    ['after', root, 6612, process.env.HEAD_SHA ?? 'working-tree'],
    ['before', base, 6611, sha],
  ] as const) {
    const server = spawn(process.execPath, [viteOf(cwd), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      cwd,
      stdio: 'inherit',
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      let ready = false;
      for (let i = 0; i < 100; i++) {
        try {
          ready = (await fetch(`http://127.0.0.1:${port}`)).ok;
        } catch (e) {
          if (i === 99) throw e;
        }
        if (ready) break;
        await delay(200);
      }
      if (!ready) throw new Error('Servidor de comparación no responde');
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => {
        errors.push(e.message);
        console.error(version, e.message);
      });
      page.on('console', (m) => {
        if (m.type() === 'error') {
          errors.push(m.text());
          console.error(version, m.text());
        }
      });
      for (const id of views.filter((view) => !selectedView || view === selectedView)) {
        await page.goto(`http://127.0.0.1:${port}/?e2e=app&apnea&abdomen=s0028`);
        await page.waitForFunction(() => (window.__vexusTest?.framesRendered() ?? 0) >= 2, undefined, { timeout: 180_000 });
        if ((await page.evaluate(() => window.__vexusTest!.sim().scene.identity.person)) !== 's0028')
          throw new Error('La persona cargada no es s0028');
        // Congela antes de esperar a otra acción del navegador, con la maniobra fijada desde el mismo instante.
        const prepared = await page.evaluate(comparisonState, { phase: 'prepare' as const, targetSeconds: 5 });
        const acquisition = await page.evaluate(comparisonState, {
          phase: 'capture' as const,
          targetSeconds: 30,
          view: id,
          frames: 6,
          historyStartFrame: 33,
        });
        const settings = { ...acquisition, preparationTime: prepared.time };
        if (settings.caseId !== 'normal-adult' || settings.time !== 30 || !settings.frozen) throw new Error('Invalid comparison state');
        if (Math.abs(settings.displacementMm) > 1e-6) throw new Error('Unexpected respiratory displacement');
        await captureBMode(page, join(out, `${version}-${id}.png`));
        results.push({ version, sha: commit, mode: id, settings });
        writeFileSync(join(out, 'partial.json'), JSON.stringify({ results }, null, 2));
        console.log(JSON.stringify({ version, id, settings }));
      }
      if (errors.length) throw new Error(errors.join('\n'));
    } finally {
      await context.close();
      server.kill('SIGTERM');
    }
  }
  writeFileSync(
    join(out, 'comparison.json'),
    JSON.stringify(
      {
        results,
        notes:
          'PNG original del framebuffer, sin HUD ni retoques. Mismo runner, ventanas y ajustes predeterminados; siete cuadros adquiridos (33–39: uno de calentamiento y seis medidos), con relleno por render ordinario sin avanzar fisiología. Orden después/antes. La CI reparte las cuatro ventanas, con las dos versiones en cada trabajo. Comparación de ingeniería, no validación clínica.',
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
  execFileSync('git', ['worktree', 'remove', '--force', base], { cwd: root, stdio: 'inherit' });
}
