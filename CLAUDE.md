# Guía para agentes y colaboradores

Simulador VExUS: cadena causal fisiología → anatomía → sonda → imagen → Doppler → medición →
grado. Lee primero `docs/MISION.md` (misión, objetivos y criterios para decidir: todo cambio sirve a un objetivo),
después `README.md`, `docs/ARCHITECTURE.md`, `docs/GLOSSARY.md` y `docs/TESTING.md`.

Las reglas vigentes de rumbo, alcance, aceptación y coste caben en una página: `docs/REGLAS.md`. Si este archivo u otro la
contradicen, manda ella.

## Continuidad y trabajo

Lee `AGENTS.md` y `docs/estado/` para el alcance vigente; `docs/CONTINUIDAD.md` es archivo. El procedimiento único de
instalación, aceptación y fusión está en `CONTRIBUTING.md`; los comandos locales y perfiles,
en `docs/engineering/workspace.md`. No uses un prompt histórico como estado actual.

- La CI del último commit del PR en verde es obligatoria antes de integrar; el `npm run check` local completo, solo si no hay CI.
- Decisión nueva → `docs/DECISIONS.md` con la plantilla de `CONTRIBUTING.md`, diez líneas como máximo, y `npm run docs:index`.
- Aproximación o limitación nueva → `docs/APPROXIMATIONS.md` / `docs/LIMITATIONS.md`
  (las limitaciones con id en `src/validation/limitations.ts`).

## Fidelidad anatómica

El modelo debe mantener las relaciones habituales de un humano real (decisión 311) con bordes y formas idealizados y pedagógicos:
donde un modelo promedio admite regularidad, se regulariza sin quitar la apariencia real (decisión 361, `docs/REGLAS.md`). Uno o
dos TAC bastan: sin paneles ni percentiles. Antes de ajustar imagen o anatomía, compara el mismo plano en el modelo y en el TAC, y
mira las láminas; una tabla no recoge lo que ahí se ve. La aceptación es la lista de `docs/anatomia/relaciones-tac.md`.

## Invariantes que se rompen fácil

1. **Anatomía TS = GLSL.** Todo cambio en `src/anatomy/*.ts` que afecte a `classify` va también a
   `src/anatomy/gpu/anatomy.glsl.ts` (misma fórmula), con sus uniforms en `anatomy/gpu/sceneUniforms.ts`.
   Antes de tocar GLSL o datos de la persona, recorre `docs/engineering/cambio-glsl.md` (huellas, gemelos, ABI).
   Los órganos nuevos van como módulo en `src/anatomy/organs/` (TS y GLSL juntos, mismo nombre).
   La e2e `s0028Equivalence.spec.ts` exige acuerdo exacto en 120 000 puntos; en la app, pestaña Docente.
2. **Marco levógiro**: x = izquierda del paciente. El navegador 3D lo espeja con `scale.x = −1`.
3. **Ramas procedurales** (`flowFactor` definido) comparten id con su vaso madre: exclúyelas de
   `vesselById`/`vesselAreas` o las velocidades se multiplican.
4. **Tamaños GLSL** salen de constantes (`TISSUE_COUNT`, `MAX_TUBES`, `MAX_TUBE_SEGMENTS`); no
   escribas literales. `shaderLimits.test.ts` exige margen.
5. **Velocidad uniforme por vaso** (decisión 6) en CPU y GPU; nunca Q = cte en tubos afilados.
6. **Ningún fallo silencioso**: todo `catch` informa a `errorLog` con su origen.
7. **Nada de lecturas GPU→CPU por cuadro** (bloquean 50–90 ms): solo PBO asíncrono o pruebas.
8. Al editar coordenadas con expresiones regulares, no toques la z por accidente.
9. Tras `prettier --write`, relee las líneas largas que editaste a mano (el reflujo puede mover
   guardas).

## Flujo de trabajo

Sigue `CONTRIBUTING.md`: rama corta, Conventional Commits en español, PR y comentario con la
CI completa del head publicado. No omitas hooks, no amplíes plazos ni reduzcas aserciones,
resolución o física para obtener verde. La aprobación de CI no sustituye la autorización del usuario.
