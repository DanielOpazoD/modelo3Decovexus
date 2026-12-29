import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { feedbackGitEnvironment } from '../../tools/workspace/feedbackPlan';

const dir = resolve(import.meta.dirname, '../../.github/workflows');
const workflows = readdirSync(dir)
  .filter((file) => file.endsWith('.yml'))
  .map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8') }));

/** Cabecera del flujo y texto de cada job (claves con dos espacios bajo `jobs:`), sin parser YAML. */
function jobsOf(text: string): { header: string; jobs: Record<string, string> } {
  const [header, body = ''] = text.split(/^jobs:\s*$/m);
  const jobs: Record<string, string> = {};
  for (const chunk of body.split(/^(?= {2}[\w-]+:\s*$)/m)) {
    const name = /^ {2}([\w-]+):/.exec(chunk)?.[1];
    if (name) jobs[name] = chunk;
  }
  return { header, jobs };
}
const WRITES = /^\s+[\w-]+:\s*write\s*$|write-all/m;

describe('Permisos y credenciales de los flujos de GitHub', () => {
  it('ningún checkout deja el token en la configuración de git', () => {
    let checkouts = 0;
    for (const { file, text } of workflows)
      for (const step of text.split(/uses: actions\/checkout@\S+/).slice(1)) {
        checkouts++;
        expect(step.split(/^\s+- /m)[0], file).toMatch(/^\s+persist-credentials: false\s*$/m);
      }
    expect(checkouts).toBeGreaterThan(0);
  });

  it('solo el job `publish` de release.yml escribe, y no ejecuta código del repositorio ni de npm', () => {
    const writers: string[] = [];
    for (const { file, text } of workflows) {
      const { header, jobs } = jobsOf(text);
      expect(header, file).not.toMatch(WRITES);
      for (const [name, job] of Object.entries(jobs))
        if (WRITES.test(job)) {
          writers.push(file + ' ' + name);
          expect(job, file + ' ' + name).not.toMatch(/actions\/checkout|setup-node|\bnpm\b|\bnpx\b|\bnode\b|\btsx\b/);
        }
    }
    expect(writers).toEqual(['release.yml publish']);
  });
});

const release = jobsOf(readFileSync(join(dir, 'release.yml'), 'utf8'));
const GUARD = 'El tag apunta a la historia principal de main con su CI completa en verde';

/** El bloque `run: |` del paso `name`, sin su sangría. */
function script(job: string, name: string): string {
  const lines = (job.split('name: ' + name)[1] ?? '').split('\n');
  const start = lines.findIndex((line) => /^\s+run: \|\s*$/.test(line));
  expect(start, name).toBeGreaterThan(0);
  const indent = /^ */.exec(lines[start + 1])![0].length;
  const end = lines.findIndex((line, i) => i > start && line.trim() !== '' && line.search(/\S/) < indent);
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .map((line) => line.slice(indent))
    .join('\n');
}

describe('Release: solo un commit de main con su batería completa en verde', () => {
  it('build comprueba main y la CI antes de instalar nada; la release la crea otro job sin crear el tag', () => {
    expect(Object.keys(release.jobs)).toEqual(['build', 'publish']);
    const { build, publish } = release.jobs;
    expect(release.header).toMatch(/^\s+actions: read\s*$/m);
    expect(build).toMatch(/^\s+fetch-depth: 0\s*$/m);
    const guard = build.indexOf('name: ' + GUARD);
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(build.indexOf('run: npm ci'));
    expect(build.indexOf('run: npm ci')).toBeLessThan(build.indexOf('run: npm run build'));
    expect(build).not.toContain('gh release create');
    expect(publish).toMatch(/^\s+needs: build\s*$/m);
    expect(publish).toContain('gh release create "${GITHUB_REF_NAME}"');
    expect(publish).toContain('--verify-tag');
  });

  it('la guarda rechaza la punta de una rama fusionada con merge commit y un commit de main sin su CI en verde', () => {
    const root = mkdtempSync(join(tmpdir(), 'vexus-release-'));
    const repo = join(root, 'repo');
    const env = feedbackGitEnvironment();
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();
    // `gh` simulado: guarda sus argumentos y responde cuántas baterías completas de ci.yml hay en verde.
    writeFileSync(join(root, 'gh'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$GH_ARGS"\necho "$GREEN_RUNS"\n');
    chmodSync(join(root, 'gh'), 0o755);
    const guard = (sha: string, greenRuns: number) => {
      git('switch', '-q', '--detach', sha);
      return spawnSync('bash', ['-e', '-c', script(release.jobs.build, GUARD)], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...env,
          PATH: root + ':' + process.env.PATH,
          GITHUB_REF_NAME: 'v9.9.9',
          GH_ARGS: join(root, 'args'),
          GREEN_RUNS: String(greenRuns),
        },
      });
    };
    try {
      mkdirSync(repo);
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'Release fixture');
      git('config', 'user.email', 'fixture@example.invalid');
      git('commit', '-q', '--allow-empty', '-m', 'base');
      git('switch', '-q', '-c', 'chore/release');
      git('commit', '-q', '--allow-empty', '-m', 'chore(release): 9.9.9');
      const tip = git('rev-parse', 'HEAD');
      git('switch', '-q', 'main');
      git('commit', '-q', '--allow-empty', '-m', 'PR fusionada después de separar la rama de release');
      git('merge', '-q', '--no-ff', '-m', 'Merge pull request', tip);
      const merge = git('rev-parse', 'HEAD');
      git('update-ref', 'refs/remotes/origin/main', merge);
      // Control negativo: la punta es ancestro de main, así que `merge-base --is-ancestor` la dejaría pasar.
      expect(spawnSync('git', ['merge-base', '--is-ancestor', tip, merge], { cwd: repo, env }).status).toBe(0);
      const branchTip = guard(tip, 1);
      expect(branchTip.status).not.toBe(0);
      expect(branchTip.stdout).toContain('v9.9.9 no está en la historia principal de main');
      const red = guard(merge, 0);
      expect(red.status).not.toBe(0);
      expect(red.stdout).toContain('la batería completa de ci.yml no está en verde en ' + merge);
      const green = guard(merge, 1);
      expect(green.status, green.stderr).toBe(0);
      // Un PR y un push corren la grada esencial: solo cuenta la batería completa, nocturna o lanzada a mano (decisión 591).
      expect(readFileSync(join(root, 'args'), 'utf8').trim().split('\n')).toEqual([
        'run',
        'list',
        '--workflow',
        'ci.yml',
        '--commit',
        merge,
        '--status',
        'success',
        '--json',
        'event',
        '--jq',
        '[.[] | select(.event == "schedule" or .event == "workflow_dispatch")] | length',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Recalibrar el reparto E2E: solo ejecuciones de CI autenticadas por su recibo', () => {
  const STEP = 'Autenticar tres ejecuciones de CI y descargar sus tiempos';
  const { header, jobs } = jobsOf(readFileSync(join(dir, 'recalibrar-e2e.yml'), 'utf8'));

  it('valida todos los ID antes de tocar la red, autentica cada ejecución antes de descargarla y no escribe en el repositorio', () => {
    expect(header).toMatch(/^\s+contents: read\s*$/m);
    expect(Object.keys(jobs)).toEqual(['recalibrar']);
    expect(jobs.recalibrar).not.toMatch(/git (?:push|commit)|gh pr /);
    const root = mkdtempSync(join(tmpdir(), 'vexus-recalibrar-'));
    // `gh`, `npm` y `node` simulados: anotan su nombre y sus argumentos. `gh run view` responde la cabeza de esa ejecución.
    for (const tool of ['gh', 'npm', 'node']) {
      const answer = tool === 'gh' ? 'if [ "$2" = view ]; then echo "head-of-$3"; fi\n' : '';
      writeFileSync(join(root, tool), `#!/bin/sh\necho "${tool} $*" >> "$CALLS"\n${answer}`);
      chmodSync(join(root, tool), 0o755);
    }
    const calls = join(root, 'calls');
    const run = (runs: string) => {
      writeFileSync(calls, '');
      const result = spawnSync('bash', ['-c', script(jobs.recalibrar, STEP)], {
        cwd: root,
        encoding: 'utf8',
        env: { PATH: root + ':' + process.env.PATH, GITHUB_REPOSITORY: 'o/r', RUNS: runs, CALLS: calls },
      });
      return { ...result, calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) };
    };
    try {
      const invalid = run('12 x; echo 3');
      expect(invalid.status).not.toBe(0);
      expect(invalid.stdout).toContain('ID de ejecución inválido: x;');
      expect(invalid.calls).toEqual([]);
      const ok = run('7 8 9');
      expect(ok.status, ok.stderr).toBe(0);
      expect(ok.calls).toEqual([
        ...[7, 8, 9].flatMap((id) => [
          `gh run view ${id} --repo o/r --json headSha --jq .headSha`,
          `npm run --silent workspace:ci -- --run ${id} --head head-of-${id} --out recibos/${id}`,
          `gh run download ${id} --repo o/r --pattern e2e-tiempos-* --dir evidencia/${id}`,
        ]),
        'node --import tsx tools/ci/recalibration-manifest.ts recibos evidencia manifiesto.json 7 8 9',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const ci = jobsOf(readFileSync(join(dir, 'ci.yml'), 'utf8'));
const INHERIT = 'Buscar el veredicto que aprobó este mismo árbol';
const MEASURED = 'check, cobertura, E2E y la matriz IQ de su grada en verde';
const bash = (text: string, env: Record<string, string>, cwd?: string) =>
  spawnSync('bash', ['-e', '-c', text], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', ...env } });

describe('CI en dos gradas: esencial en cada PR y push, completa cada noche y a mano (decisión 591)', () => {
  it('solo el navegador usa un checkout parcial y recibe el simulador, las pruebas y la planificación', () => {
    const { e2e, ...rest } = ci.jobs;
    const directories = e2e.match(/^ +sparse-checkout: \|\n((?: {12}\S+\n)+)/m)?.[1];
    expect(directories?.trim().split(/\s+/)).toEqual(['.github', '.githooks', 'e2e', 'public', 'src', 'tools']);
    expect(e2e).not.toMatch(/^ +(filter|sparse-checkout-cone-mode):/m);
    expect(e2e).toContain('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"');
    for (const [name, job] of Object.entries(rest)) expect(job, name).not.toContain('sparse-checkout:');
  });

  it('la grada sale del evento, y solo la nocturna y el lanzamiento a mano miden la batería completa', () => {
    expect(ci.header).toMatch(/^ {2}schedule:\n {4}- cron: '\d+ \d+ \* \* \*'$/m);
    expect(ci.header).toMatch(/^ {2}workflow_dispatch:$/m);
    // La nocturna y un push a main comparten ref: grupos distintos, o se cancelarían entre sí.
    expect(ci.header).toContain('group: ci-${{ github.event_name }}-${{ github.ref }}');
    const root = mkdtempSync(join(tmpdir(), 'vexus-ci-grada-'));
    try {
      const grade = (event: string) => {
        const output = join(root, 'output');
        writeFileSync(output, '');
        const result = bash(script(ci.jobs.procedencia, 'Grada de esta ejecución'), { GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: output });
        expect(result.status, result.stderr).toBe(0);
        return readFileSync(output, 'utf8').trim();
      };
      for (const event of ['schedule', 'workflow_dispatch']) expect(grade(event), event).toBe('grada=completa');
      for (const event of ['pull_request', 'push', 'merge_group', '']) expect(grade(event), event).toBe('grada=esencial');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
    expect(ci.jobs.procedencia).toContain('grada: ${{ steps.grada.outputs.grada }}');
    // Los trabajos que miden reciben la grada: las herramientas (tools/ci/grada.ts) rechazan una vacía o desconocida.
    for (const name of ['core', 'coverage', 'e2e', 'veredicto'])
      expect(ci.jobs[name], name).toMatch(/^ {4}env:\n {6}GRADA: \$\{\{ needs\.procedencia\.outputs\.grada \}\}$/m);
    // La matriz IQ, solo en la completa; nada más depende de la grada para correr.
    expect(ci.jobs['matrix-validation']).toContain(
      "if: ${{ !cancelled() && needs.procedencia.outputs.heredado == '' && needs.procedencia.outputs.grada == 'completa' }}",
    );
    for (const name of ['check', 'core', 'e2e']) expect(ci.jobs[name], name).not.toContain('outputs.grada ==');
    expect(Object.keys(ci.jobs)).toEqual(['procedencia', 'check', 'core', 'coverage', 'matrix-validation', 'e2e', 'veredicto']);
  });

  it('el veredicto medido exige de cada grada lo suyo: la matriz en verde en la completa y sin correr en la esencial', () => {
    const verdict = (grada: string, results: Record<string, string> = {}) => {
      const all = {
        procedencia: 'success',
        check: 'success',
        coverage: 'success',
        'matrix-validation': 'skipped',
        e2e: 'success',
        ...results,
      };
      const text = script(ci.jobs.veredicto, MEASURED).replace(
        /\$\{\{ needs\.([\w-]+)\.result \}\}/g,
        (_, job: keyof typeof all) => all[job],
      );
      expect(text).not.toContain('${{');
      return bash(text, { GRADA: grada }).status;
    };
    expect(verdict('esencial')).toBe(0);
    expect(verdict('completa', { 'matrix-validation': 'success' })).toBe(0);
    // La completa sin su matriz, la esencial con una matriz que no debía correr, o una grada que no llegó: rojo.
    expect(verdict('completa')).not.toBe(0);
    expect(verdict('esencial', { 'matrix-validation': 'success' })).not.toBe(0);
    for (const grada of ['', 'todo']) expect(verdict(grada), grada).not.toBe(0);
    for (const job of ['procedencia', 'check', 'coverage', 'e2e'])
      for (const result of ['failure', 'cancelled', 'skipped']) {
        expect(verdict('esencial', { [job]: result }), job + ' ' + result).not.toBe(0);
        expect(verdict('completa', { 'matrix-validation': 'success', [job]: result }), job + ' ' + result).not.toBe(0);
      }
    for (const result of ['failure', 'cancelled']) expect(verdict('completa', { 'matrix-validation': result }), result).not.toBe(0);
  });

  it('lo que no es del veredicto corre de noche o a mano, y los flujos duplicados ya no existen', () => {
    const names = workflows.map((w) => w.file);
    for (const gone of ['hepatorenal-visual.yml', 'venous-viewer.yml']) expect(names).not.toContain(gone);
    for (const nightly of ['mutants.yml', 'pw-capture-stability.yml', 'respiration-stability.yml', 'respiratory-inverse.yml']) {
      const { header } = jobsOf(workflows.find((w) => w.file === nightly)!.text);
      // Una ejecución a mano no cancela la nocturna de la misma rama.
      expect(header, nightly).toContain('-${{ github.event_name }}-${{ github.ref }}');
      expect(header, nightly).toMatch(/^ {2}schedule:\n {4}- cron: '\d+ \d+ \* \* \*'$/m);
      expect(header, nightly).toMatch(/^ {2}workflow_dispatch:$/m);
      expect(header, nightly).not.toContain('pull_request');
    }
  });
});

describe('CI: hereda el veredicto solo de un árbol idéntico ya aprobado (decisión 590)', () => {
  it('la búsqueda solo corre en push y en la nocturna, con lectura; sin herencia se mide y el veredicto lo exige', () => {
    const { procedencia, veredicto, coverage } = ci.jobs;
    // El trabajo corre siempre (omitido, `workspace:ci` rechazaría el run); el checkout y la búsqueda, solo donde se hereda.
    expect(procedencia).not.toMatch(/^ {4}if:/m);
    expect(procedencia.match(/^ {8}if: github\.event_name == 'push' \|\| github\.event_name == 'schedule'$/gm)).toHaveLength(2);
    expect(procedencia.split(/^ {6}- /m).slice(1)).toHaveLength(3);
    expect(procedencia).toMatch(/^ {6}actions: read$/m);
    expect(procedencia).not.toMatch(WRITES);
    expect(procedencia).toMatch(/^ {10}fetch-depth: 2$/m);
    expect(procedencia).toContain('heredado: ${{ steps.buscar.outputs.run }}');
    // Los trabajos que miden corren salvo herencia, también si la búsqueda falló.
    for (const name of ['check', 'core', 'e2e']) {
      expect(ci.jobs[name], name).toMatch(/^ {4}needs: procedencia$/m);
      expect(ci.jobs[name], name).toContain("if: ${{ !cancelled() && needs.procedencia.outputs.heredado == '' }}");
    }
    expect(coverage).toContain("if: ${{ !cancelled() && needs.core.result == 'success' }}");
    // El veredicto heredado exige que nada haya corrido a medias; el medido conserva sus exigencias y su recibo.
    const [inherited, measured] = veredicto.split('- name: ' + MEASURED);
    expect(inherited).toContain("if: env.HEREDADO != ''");
    expect(inherited).toContain('test "${{ needs.procedencia.result }}" = success');
    for (const name of ['check', 'coverage', 'matrix-validation', 'e2e'])
      expect(inherited).toContain('test "${{ needs.' + name + '.result }}" = skipped');
    // Todos los pasos del veredicto medido llevan su condición: ninguno corre sobre un árbol heredado.
    const steps = measured.split(/^ {6}- /m).slice(1);
    expect(steps).toHaveLength(9);
    for (const step of steps) expect(step).toMatch(/^ {8}if: (success\(\) && )?env\.HEREDADO == ''$/m);
    expect(measured.split(/^ {6}- /m)[0]).toMatch(/^\s+if: env\.HEREDADO == ''$/m);
    expect(readFileSync(resolve(dir, '../../tools/workspace/ci.ts'), 'utf8')).toContain(
      "jobs.jobs.some((j) => j.status !== 'completed' || j.conclusion !== 'success')",
    );
  });

  it('hereda con el recibo protegido que nombra este árbol y ese run; en cualquier otro caso, se mide', () => {
    const root = mkdtempSync(join(tmpdir(), 'vexus-ci-procedencia-'));
    const repo = join(root, 'repo'),
      receipts = join(root, 'receipts'),
      log = join(root, 'gh.log'),
      output = join(root, 'output');
    const env = feedbackGitEnvironment();
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();
    // `gh` simulado: lista los runs de $RUNS y descarga el recibo de cada uno si existe.
    writeFileSync(
      join(root, 'gh'),
      [
        '#!/bin/sh',
        'printf "%s\\n" "$*" >> "$GH_LOG"',
        'if [ "$1 $2" = "run list" ]; then [ -z "$LIST_FAILS" ] || exit 1; printf "%s\\n" $RUNS; exit 0; fi',
        'if [ "$1 $2" = "run download" ]; then [ -f "$RECEIPTS/$3.json" ] || exit 1; mkdir -p recibo; cp "$RECEIPTS/$3.json" recibo/acceptance-receipt.json; exit 0; fi',
        'exit 1',
        '',
      ].join('\n'),
    );
    chmodSync(join(root, 'gh'), 0o755);
    const search = (runs: string, extra: Record<string, string> = {}) => {
      rmSync(log, { force: true });
      writeFileSync(output, '');
      const result = spawnSync('bash', ['-e', '-c', script(ci.jobs.procedencia, INHERIT)], {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...env,
          PATH: root + ':' + process.env.PATH,
          GITHUB_EVENT_NAME: 'push',
          GITHUB_OUTPUT: output,
          GH_LOG: log,
          RECEIPTS: receipts,
          RUNS: runs,
          ...extra,
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const calls = readFileSync(log, { encoding: 'utf8', flag: 'a+' }).trim();
      return { inherited: readFileSync(output, 'utf8').trim(), stdout: result.stdout, calls: calls ? calls.split('\n') : [] };
    };
    try {
      mkdirSync(repo);
      mkdirSync(receipts);
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'CI fixture');
      git('config', 'user.email', 'fixture@example.invalid');
      git('commit', '-q', '--allow-empty', '-m', 'base');
      const base = git('rev-parse', 'HEAD');
      git('switch', '-q', '-c', 'feat/cambio');
      writeFileSync(join(repo, 'cambio.txt'), 'cambio\n');
      git('add', 'cambio.txt');
      git('commit', '-q', '-m', 'feat: cambio');
      const head = git('rev-parse', 'HEAD');
      git('switch', '-q', 'main');
      git('merge', '-q', '--no-ff', '-m', 'Merge pull request', head);
      const merge = git('rev-parse', 'HEAD'),
        tree = git('rev-parse', 'HEAD^{tree}');
      const receipt = (run: number, patch: Record<string, unknown> = {}) =>
        writeFileSync(
          join(receipts, run + '.json'),
          JSON.stringify({ scope: 'protected-ci', treeSha: tree, ci: { repository: 'o/r', runId: run, attempt: 1 }, ...patch }),
        );
      const measured = 'Ningún veredicto anterior aprobó el árbol ' + tree + ': se mide';
      // Push: el veredicto del PR fusionado, de la grada esencial (y los recibos anteriores a las gradas, sin ella).
      receipt(11, { grada: 'esencial' });
      receipt(18);
      const ok = search('11');
      expect(ok.inherited).toBe('run=11');
      expect(ok.stdout).toContain('::notice::El veredicto del run 11 aprobó el árbol ' + tree);
      expect(search('18').inherited).toBe('run=18');
      // Solo cuentan los runs de pull_request en verde cuya cabeza es el segundo padre de la fusión.
      expect(ok.calls[0]).toBe(
        'run list --workflow ci.yml --commit ' + head + ' --status success --event pull_request --json databaseId --jq .[].databaseId',
      );
      expect(ok.calls[1]).toBe('run download 11 --name acceptance-receipt --dir recibo');
      // Otro árbol (main avanzó entre la prueba y la fusión), un recibo local, o el recibo de otro run: no se hereda.
      receipt(12, { treeSha: git('rev-parse', base + '^{tree}') });
      receipt(13, { scope: 'local-reconciliation' });
      receipt(14, { ci: { repository: 'o/r', runId: 99, attempt: 1 } });
      receipt(15, { ci: null });
      writeFileSync(join(receipts, '16.json'), 'no es JSON');
      for (const run of ['12', '13', '14', '15', '16', '17', '', 'x1']) {
        const none = search(run);
        expect(none.inherited, run).toBe('');
        expect(none.stdout, run).toContain(measured);
      }
      // Entre varios, el primero que aprobó este árbol.
      expect(search('12 17 11 13').inherited).toBe('run=11');
      // Si GitHub no responde, se mide, sin fallar.
      expect(search('11', { LIST_FAILS: '1' }).inherited).toBe('');
      // Nocturna: solo otra batería completa de este mismo commit. Ni la esencial de su PR ni un recibo sin grada.
      const night = { GITHUB_EVENT_NAME: 'schedule' };
      receipt(21, { grada: 'completa', sourceSha: merge });
      // Una completa de otro commit, aunque nombre este árbol, o sin commit de origen: no.
      receipt(22, { grada: 'completa', sourceSha: head });
      receipt(23, { grada: 'completa' });
      const again = search('21', night);
      expect(again.inherited).toBe('run=21');
      expect(again.calls[0]).toBe(
        'run list --workflow ci.yml --commit ' +
          merge +
          ' --status success --json databaseId,event --jq .[] | select(.event == "schedule" or .event == "workflow_dispatch") | .databaseId',
      );
      for (const run of ['11', '18', '12', '17', '22', '23']) {
        const none = search(run, night);
        expect(none.inherited, run).toBe('');
        expect(none.stdout, run).toContain(measured);
      }
      expect(search('11 22 21', night).inherited).toBe('run=21');
      // Un commit directo, sin segundo padre, no es la fusión de un PR: en push ni siquiera se consulta.
      git('switch', '-q', '--detach', head);
      const direct = search('11');
      expect(direct.inherited).toBe('');
      expect(direct.stdout).toContain('No es la fusión de un PR: se mide');
      expect(direct.calls).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
