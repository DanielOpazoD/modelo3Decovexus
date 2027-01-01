# Estado vigente: pruebas

Actualizado: 2026-12-27 sobre main `23d0aa52`. Qué capas de prueba hay, cuánto tardan y cómo se acepta un cambio. La
estrategia está en `docs/TESTING.md`; el procedimiento de aceptación y fusión, en `CONTRIBUTING.md`.

## Capas

<!-- capas: generado por tools/docs/estado.ts -->

Medido en el candidato basado en main `23d0aa52` el 2026-12-27 con `tools/docs/estado.ts`.

| Capa                                    |  Cuántas | Dónde                                   |
| --------------------------------------- | -------: | --------------------------------------- |
| Archivos vitest (rápidos + lentos)      |      361 | `src/**/*.test.ts`                      |
| De ellos, lentos (`// @tier slow`)      |       44 | `npm run test:slow`, `check`, CI        |
| Especificaciones e2e / llamadas `test(` | 73 / 150 | `e2e/*.spec.ts`, 16 fragmentos en la CI |
| Contratos Python                        |       14 | `tools/anatomy/*_test.py` (local)       |

<!-- fin de capas -->

| Capa               | Qué protege                                                                                                      | Cuándo corre                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Unitarias rápidas  | DSP, unidades, clasificador VExUS, anatomía por puntos, sonda, contratos estáticos (GLSL, docs, capas)           | `npm test`, gancho de push, `check` |
| Lentas             | fisiología emergente por caso, cadena Doppler y cadena completa del alumno (decisión 94)                         | `npm run test:slow`, `check`, CI    |
| Cobertura          | umbrales globales que solo suben y dos fases con sello por commit. Las escalas de s0028 van en matrices IQ (498) | `check`, CI                         |
| e2e                | arranque, casos, medición, contexto WebGL y equivalencia TS ↔ GLSL de s0028 con SwiftShader (decisiones 30, 57)  | CI en dieciséis fragmentos          |
| Contratos Python   | fuente y exportadores del TAC de la migración s0028                                                              | local, al tocar `tools/anatomy`     |
| Banco de fidelidad | textura e interfaces en GPU real                                                                                 | a mano en cada PR de imagen         |

`hepaticReversalScale.test.ts` reproduce en la capa rápida cómo las medianas independientes invierten la relación S/D al
variar los picos entre latidos (decisión 449). La matriz `examChain.test.ts` verifica la misma relación sobre la IQ de FA con
respiración tranquila.

`e2e/studentExam.spec.ts` mide la VCI y sitúa las tres puertas PW por clic en A y D en apnea. En D repite el calibre
sobre el mismo cuadro tras excluir del grado trazos en tejido y en plena luz que no miden entre paredes (619, 632). Comprueba el rechazo de una puerta sin flujo antes de recolocarla. El alumno revisa el grado
de sus tomas. Las posiciones se eligieron mirando la imagen a 1280 × 720. Si cambia el plano, hay que volver a mirarlo.
En D la revisión contrasta los tres cuadros, la puerta, la profundidad, la escala y las marcas del espectro con el territorio abierto a 1280 × 720 y 1440 × 900 (621). `spectralConsole.spec.ts` verifica el regreso a la exploración y la pérdida del cine al recuperar WebGL.

`s0028ExamChain.test.ts` aísla los tres Doppler usando el diámetro de referencia de la VCI. Reproduce el aliasing
de la D suprahepática a ±40 cm/s en el caso de PIA alta y verifica que
la S invertida se mide a ±80 cm/s (decisión 451). `examChain.test.ts` comprueba el examen completo con la escala suficiente.

`pwLowPrfPortal.test.ts` verifica cotas o rechazo en tres señales IQ lentas con valle conocido en cero, un control
de flujo continuo y el descarte del espectro previo al cambiar la escala (decisión 457).
También verifica la recuperación de una cota con banda observable y el rechazo de reflectores lentos con pérdida
de la puerta (decisión 459). El [banco pareado portal](../fidelity/PORTAL_ACQUISITION_AUDIT.md) resume 1.380 comparaciones.
La consola y el resumen comprueban mediana, rango y cotas sin adelantar la interpretación. El [banco de PF en FA](../APPROXIMATIONS.md#variabilidad-de-la-pulsatilidad-portal-620) compara 72 tomas del caso C y 10 del A (620).
En la revisión, `contextUi.test.ts` exige que la fila de PF cerrada avise al cruzar 30 o 50 % sin cambiar el grado ni anticipar la clase al alumno (634).
El [banco de hilos DTU](../fidelity/independent-psf.md#banco-por-sector-y-profundidad) compara 129 emisiones de RF de un
fantoma físico con la ley del haz B por profundidad y ángulo (decisión 460).
La e2e de recuperación renal del visor comparado congela el historial a 29,4 s y comprueba aliasing a ±20 y
recuperación a ±80 cm/s en los mismos latidos. La e2e de la consola verifica captura, calibradores y revisión ciega en s0028.
`renalStasis.test.ts` contrasta las pausas manuales y automáticas con el espectro, la resolución y la presencia de vena en la puerta (493, 512).
En D, `portalReversal.test.ts` compara el caudal venoso renal bilateral con B en apnea y respiración tranquila, manteniendo la inversión portal y la comprobación de grado (610). La resistencia adicional se estima en 0,002 × max(0, |Q| − 60) mmHg·s/mL con Q en mL/s. Sus parámetros son de simulación y carecen de validación clínica.

En `s0028PortalReversal.test.ts` se cruzan dos presiones auriculares y dos intensidades de insuficiencia tricuspídea en D.
En E se modifica solo la presión abdominal para distinguir velocidad de caudal (612). Se cuentan ciclos completos, sin duplicar la adquisición PW.
En `hepaticFlowBudget.test.ts` se comparan las dispersiones de ambos flancos de S y se evalúa el pico en el eje
con el perfil del instante (618), conservando los intervalos publicados. En `portalFlowBudget.test.ts` se comprueba
que la dispersión varía menos en la porta del sano y se conservan los límites de velocidad de las tres ramas.
En `arterialVelocities.test.ts` se integra la velocidad en 64 anillos de igual área al acelerar y frenar a una media similar (616).
Se comprueban la conservación de Q/A, la dispersión arterial y venosa y los extremos instantáneos en el eje.
En la focalizada del sano, `s0028ExamChain.test.ts` verifica el flujo venoso continuo y la presencia simultánea de las dos bandas en el centro venoso a 79,5 mm (611). El control sin reflujo evita atribuir toda señal positiva a la arteria en casos con inversión venosa.
En la misma adquisición, a ±40 cm/s, se comprueba que las dos bandas superen juntas un contraste de referencia frente al fondo (614).
En esa misma semilla se compara además la anchura de la banda positiva al acelerar y frenar, antes de aplicar el brillo (616).
`spectralPresentation.test.ts` controla el ruido nominal y el punto de saturación. `spectrogramScaleHistory.test.ts` exige conservar los bordes tenues y el interior negro de una pausa al ampliar e invertir.
En `renalGateIdentity.test.ts` el banco 615 cambia únicamente la proyección del haz durante los 200 ms posteriores a cuatro latidos completos.
Comprueba que se conserva la banda débil y que, si falta, la arteria no basta para aceptar la muestra. Se repite con INV.
El banco 617 enfrenta dos bandas simultáneas del lado de la vena. Comprueba el contorno con y sin inversión,
con ruido, espejo, una caída prolongada y un corte entre adquisiciones.
En caso de plegado, `spectralConsole.test.ts` contrasta el consejo con el calendario del equipo (613). Cubre las profundidades de las puertas de E y D, el ancho, el límite del mando y el encuadre sin espacio posterior.
La cadena s0028 comprueba la puerta excéntrica renal a ±21 cm/s y la consola comprueba el RVSI automático junto a los calibradores manuales (512).

## Tiempos

Medidos en el cierre serial de P3 r2 sobre este Mac (10 núcleos, carga ajena variable;
[cierre](../evidence/INDEX.md#migration-p3-r2-closure-json)):

| Etapa                      | Segundos |
| -------------------------- | -------: |
| `npm test` (un trabajador) |      194 |
| `npm run test:slow`        |    1.084 |
| `npm run check` completo   |    4.591 |

El `check` local tarda 70–85 min y el gancho de push corre los tipos y `npm test` (decisión 322: ambos son la causa de la
dieta de tiempo del punto 7). Con carga ajena alta los fallos locales son de plazo: se anota la carga y se repite, sin
ampliar plazos (decisión 322).

## CI y recibo

- En cada PR, `check` comprueba formato, lint, tipos, build, presupuesto y las listas nativas de Playwright de ambas gradas.
  Los cuatro fragmentos de `core` entregan la cobertura a `coverage`. La grada completa incluye además las pruebas lentas y la matriz IQ.
- Los 16 fragmentos e2e validan su propia lista y ejecutan las pruebas con un trabajador cada uno, sin reintentos.
  El veredicto vuelve a recoger la colección actual una vez y reconstruye el reparto. Contrasta el SHA, la grada, el índice
  y el reparto de cada informe con lo previsto. Cada prueba debe haber pasado exactamente una vez.
- El veredicto protegido exige todos los trabajos de la grada y comprueba también los informes de cobertura.
  Solo entonces se publica el recibo de aceptación. La reutilización de un veredicto exige un árbol idéntico según las reglas de la CI.

En E, `ivcWallPressure.test.ts` contrasta volumen, elipse, caudal y máximo AP a dos presiones abdominales (decisión 623).

El calibrador se contrasta con 54 mediciones de pares cartesianos en la C35 (decisión 624).

La C35 se comprueba con dos reflectores por profundidad en WebGL (decisión 625).

La FFT y la escala PW se contrastan con blancos móviles de velocidad conocida (decisión 626).

## Guardas estáticas recientes

- Registro de gemelos CPU/GLSL y CPU/Worker: cada par nombra su prueba de paridad (decisión 322, punto 5).
- Manifiestos de mutantes comprobados contra el código; ejecución en el workflow complementario, fuera del veredicto
  protegido (decisión 322, punto 8; `tools/mutants/`).
- Índice de la evidencia y prohibición de rutas absolutas en `docs/`
  ([índice](../evidence/INDEX.md), decisión 322, punto 9).
- Estas páginas de estado: `src/validation/estado.test.ts` exige que existan, que citen decisiones que existen y que
  sus cifras generadas sean las de `docs/estado/medidas.json`.
- Three conserva los programas de cada material del navegador y verifica el acceso directo a los registros (decisión 622).
- En Resultado, `contextUi.test.ts` comprueba la fila única de la porta sin VCI y distingue la inversión de una cota,
  un rechazo o un cambio de signo de pantalla. `studentExam.spec.ts` recorre el examen en A y D (635).
- En Adquirir, `windowSelector.spec.ts` comprueba las acciones del plano y `pleuralFace.spec.ts` accede al biotipo
  en Datos técnicos. `spectralConsole.spec.ts` comprueba los cinco mandos, las dos secciones y el foco en Doppler (636).
- En PW, `renalInterruption.test.ts` comprueba por latido las marcas S y D, incluida una toma con una S sin resolver.
  `studentExam.spec.ts` distingue máximos renales de picos hepáticos y `spectralConsole.test.ts` separa recuento y validez (637).
