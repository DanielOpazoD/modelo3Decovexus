# Cómo contribuir

Las reglas vigentes de rumbo, alcance, aceptación y coste están en [`docs/REGLAS.md`](docs/REGLAS.md) y prevalecen sobre este
documento.

## Arquitectura git

```
main ──●──●──●──●──●──●──►   solo recibe merges de PR con CI en verde
        \      /   \    /
         ●──●──     ●──●      ramas cortas: feat/…, fix/…, docs/…, chore/…
```

- **`main`** es la única rama larga. Solo recibe PR cuyo último commit pasó `npm run check` y la e2e (CI en
  `.github/workflows/ci.yml`). Cada push a `main` vuelve a lanzar esa CI, pero un push posterior cancela la ejecución en
  curso (`concurrency`): un commit de `main` sin ejecución propia en verde no está acreditado, y la release la exige
  (decisión 428). No se empuja directamente a `main`.
- **Ramas de trabajo** cortas (uno o pocos días) con prefijo por intención: `feat/`, `fix/`,
  `docs/`, `chore/`, `perf/`, `test/`. Ejemplo: `feat/rinon-izquierdo-interlobares`.
- **Pull request** por cada rama, con la plantilla (`.github/pull_request_template.md`): qué
  cambia, número de decisión, cómo se verificó. Se integra con _squash_ o _merge_ normal, nunca
  con historia reescrita de `main`, y **solo con la CI en verde**: el check «CI verde (check + e2e)»
  (la grada esencial de `.github/workflows/ci.yml`: build, capa rápida con su suelo de cobertura y la E2E de `e2e/esencial.txt`; la batería completa corre cada noche sobre `main`, decisión 591). Una prueba que solo pasa al reintentarla
  hace fallar la ejecución (`failOnFlakyTests`): no es verde. Una corrida local no sustituye a la CI.
- **Comentario de verificación**: enlaza la ejecución real de la CI sobre el último commit del PR
  (`gh pr checks <n>` da el enlace de cada check) y dice qué más se miró (navegador, cifras). «Verde
  en local» o «la CI está rota» no bastan: si la CI falla, se arregla o se explica la causa antes de
  fusionar.
- **Etiquetas** `vN.N.N` en `main` al cerrar una iteración (`docs/DECISIONS.md` lleva el informe
  de cierre correspondiente; `CHANGELOG.md` lo resume).

## Mensajes de commit

[Conventional Commits](https://www.conventionalcommits.org/es/) en español, tiempo presente:

```
feat(anatomy): riñones implícitos con seno, pirámides e interlobares
fix(ultrasound): techo de 50 dB a la compensación nominal + TGC
docs: decisiones 23–26 e informe de cierre de la iteración 2
test(doppler): banda de señal frente a cola alta del ruido
chore(ci): workflow con npm run check
```

Ámbitos: `core`, `physiology`, `anatomy`, `probe`, `ultrasound`, `doppler`, `audio`, `vexus`,
`cases`, `app`, `ui`, `tools`, `ci`, `docs`.

## Preparar el entorno

Node 24, fijado en `.nvmrc`, es el entorno validado. Desde cualquier directorio puedes invocar
`/ruta/al/repo/tools/workspace/run.sh npm ci`; el wrapper entra en la raíz y selecciona el Node
instalado mediante nvm, sin instalar versiones ni cambiar tu configuración global.
Después: `npm run workspace:doctor`. Ver `docs/engineering/workspace.md`.

## Antes de abrir un PR

Durante la edición usa `npm run feedback` o tests explícitos: ver
[ciclo de iteración](docs/engineering/iteration.md). Ese diagnóstico no acredita aceptación.
La CI del PR ejecuta el check completo. Ejecútalo en local solo si no hay CI disponible o para adelantar un fallo:

```bash
npm run check
```

Ejecuta formato, lint, tipos, **todas** las pruebas (rápidas y lentas), cobertura, build y presupuesto
de bundle. Build y presupuesto preceden a las suites largas para detectar sus fallos pronto.
La duración depende de la carga y el backend; la CI de referencia de la decisión 219 tuvo un grupo
E2E de 33,89 minutos. Es una observación, no un plazo ni una garantía.
Usa una sola carga intensiva local a la vez y conserva el código de salida.
No se acepta `npm run check | grep …`: el código de salida es lo que cuenta. Si el cambio toca
la anatomía, también:

```bash
npm run calibrate
```

y se comprueba que los observables de referencia (S/D, PF, VCI, patrón renal, grado) siguen en
sus rangos; los nuevos valores van al informe de la decisión.

## Misión

`docs/MISION.md` fija la misión, los objetivos medibles y el orden de los criterios cuando chocan (causalidad y
honestidad antes que apariencia; seguridad del mensaje clínico; evidencia; las dos preguntas del experto). Cada PR dice
a qué objetivo sirve; un cambio que no sirve a ninguno no entra.

## Reglas del proyecto (resumen de `docs/DECISIONS.md`)

1. **Nada asigna un grado VExUS**: emerge de la señal adquirida. Un PR que «pinte» un patrón se
   rechaza.
2. **Un solo reloj** (`core/clock.ts`); todo lo temporal deriva de él.
3. **Anatomía compartida TS ↔ GLSL**: cualquier cambio en `anatomy/scene.ts` o
   `anatomy/primitives.ts` se replica en `anatomy/gpu/anatomy.glsl.ts` y se fija con un
   punto en `validation/anatomy.test.ts`.
4. **Valores clínicos**: no se inventan. Lo que no está en la base de conocimiento se etiqueta
   `[EXTRAPOLACIÓN PROPIA]` / `NEEDS_CALIBRATION` en el código y en `docs/APPROXIMATIONS.md`.
5. **Decisiones numeradas, nunca renumeradas** (`docs/DECISIONS.md`); una decisión superada se
   marca `[Estado: superada por N]` y `npm run docs:index` regenera el índice (CI lo comprueba).
6. **Limitaciones con id** (`src/validation/limitations.ts` ↔ `docs/LIMITATIONS.md`): se añade o
   se borra en ambos sitios en el mismo cambio.
7. **Capas**: `validation/layers.test.ts` fija las fronteras entre módulos; la lista de ciclos
   aceptados solo puede encoger.

## Pruebas

- Rápidas por defecto (`npm test`). Una prueba cuya primera línea es `// @tier slow` sale de la
  suite rápida y entra en `test:slow` / `test:all`.
- Sin WebGL ni DOM en los tests unitarios: todo lo físico se prueba en TypeScript puro. Lo que solo
  el navegador puede ver (arranque, render, cableado de la UI) va en `e2e/` (Playwright, `npm run
e2e`; CI lo ejecuta en paralelo con `check`, en los fragmentos definidos en `ci.yml`, de un trabajador cada uno con SwiftShader).
- En la e2e se espera en cuadros del bucle o en tiempo de simulación (`withinFrames`,
  `withinSimSeconds` y el gancho `framesRendered`, `e2e/support.ts`), nunca «n segundos de reloj»:
  con SwiftShader un cuadro tarda de décimas a varios segundos según el corredor. Los plazos en
  milisegundos son el del arranque (`BOOT_MS`, dominado por la compilación) y el de cada prueba
  (`budget`: arranques + trabajo medido en el corredor, con margen), que solo detectan un cuelgue.
- `?e2e=1` arranca con la pose por defecto, en fundamental y en apnea (la física calibrada de las pruebas);
  `?e2e=app`, como el usuario (subxifoidea, armónica, composición y el paciente respirando), también con los ganchos.
  Si lo que se mide depende de la fase respiratoria (posición de órganos, color, Doppler), `?e2e=app&apnea`.
- Los umbrales de una aserción se justifican en un comentario (qué observable, de dónde sale).

## Evolución de pruebas

Autorización del usuario del 24 de octubre de 2026: las pruebas sirven a la fidelidad física,
anatómica, perceptual y al uso eficiente del simulador. Una expectativa histórica no es una
verdad física. Puede modificarse, sustituirse o retirarse si fija una aproximación superada,
duplica otro contrato sin aportar detección o mide un indicador que no representa el producto.

El PR debe identificar el contrato anterior, su defecto y el contrato nuevo; conservar el
negativo; comprobar una regresión o contrafactual que el nuevo control detecte; y explicar la
cobertura que se conserva o cambia, sus referencias y el coste medido. No ajustar expectativas
a la salida del candidato ni borrar el caso que lo refuta. Un resultado externo adverso se
registra como brecha, no se convierte automáticamente en umbral aprobado.

La resolución y la causalidad se conservan. La aceptación completa del head final sigue siendo
obligatoria, con el inventario vigente reconciliado y sin omitir hooks. La validación numérica,
la percepción humana y la transferencia docente permanecen como evidencias distintas.

## Estilo

`.editorconfig` (2 espacios, LF, UTF-8), `eslint` estricto y `prettier` (`npm run format`).
Nombres de dominio en español (como la base de conocimiento), identificadores de código en inglés
cuando son términos técnicos de programación; comentarios en español.

## Publicar una versión

1. Mueve lo de «Sin publicar» del `CHANGELOG.md` a `## [X.Y.Z] — fecha — resumen` y sube `version`
   en `package.json` (PR `chore(release): X.Y.Z`).
2. Con `ci.yml` ya en verde en el commit que la PR dejó en `main` (no en la punta de la rama):
   `git fetch origin && git tag -a vX.Y.Z -m "…" <ese commit> && git push origin vX.Y.Z`. Si esa CI se canceló
   (concurrency), `gh workflow run ci.yml --ref vX.Y.Z` y, en verde, se vuelve a ejecutar Release.
3. `release.yml` exige que el commit etiquetado esté en la historia de primer padre de `main` con una ejecución propia de
   `ci.yml` en verde (la de la PR no cuenta), comprueba que el tag coincide con `package.json`, construye, adjunta el `dist`
   en zip y usa la sección del CHANGELOG como notas. Solo el job que crea la release puede escribir, y no ejecuta código
   del repositorio ni de npm. La app muestra `vX.Y.Z · commit`.

## Herramientas locales

- `npm ci` activa el hook `.githooks/pre-push`: `npm run feedback` antes de empujar (formato y lint de lo cambiado, tipos y
  pruebas en proporción: ninguna si sólo cambia documentación, las relacionadas si cambia código, toda la capa rápida si
  cambia configuración, herramientas o interfaz; qué corre dónde en `docs/TESTING.md`). Para correrla entera a mano:
  `npm run feedback -- --all-fast`.
- `npm run closure -- --evidence <carpeta>`: cierre serial de una ronda con etapas, reanudación (`--resume`), espera y
  muestreo de carga, logs y `closure.json` (decisión 322).
- Dependabot abre cada lunes una PR agrupada por ecosistema; entra si CI (check + e2e) está verde.
- ESLint usa las reglas con información de tipos (`recommendedTypeChecked`).

## Plantilla de decisión (desde la 45)

Cada decisión nueva de `docs/DECISIONS.md` sigue este esquema en diez líneas como máximo (las 1–44 son registro histórico):

```markdown
## N. Título en una línea

**Contexto.** Qué problema o evidencia la motiva (con cifras o la prueba que falló).
**Opciones.** Alternativas consideradas y por qué no.
**Decisión.** Qué se hace, con los nombres de código y archivos.
**Consecuencias.** Qué cambia para el alumno, el rendimiento y las pruebas; qué queda pendiente.
**Verificación.** Qué prueba lo protege (y, si es un gate, cómo se comprobó que falla sin el cambio).
```
