# Estado vigente: anatomía

Actualizado: 2026-12-27 sobre main `23d0aa52`. Qué anatomía hay hoy, dónde se calcula y qué falta. El historial completo
está en `docs/DECISIONS.md`; la migración paso a paso, en `docs/anatomia/migracion-s0028.md`; la aceptación anatómica,
en `docs/anatomia/relaciones-tac.md`.

## La persona

La fidelidad se mide contra un humano real, no contra un promedio (decisión 311). El programa tiene una sola anatomía:
`s0028`, un TAC real (decisiones 340, 401 y 567). La lista de relaciones con su TAC se cumple en sus 21 filas
(`docs/anatomia/relaciones-tac.md`). Los tres biotipos de pared comparten ese TAC y varían sólo el panículo en −4, 0 o +4 mm (631).

Las anatomías anteriores (`default`, con los atlas de BodyParts3D, y `legacy`) se retiraron en la decisión 567. Un enlace
antiguo con `?abdomen=` o `?reference=` abre el simulador normal: el parámetro no se lee. La escena procedural sigue solo como
apoyo de las pruebas del motor (`src/validation/support/legacyPerson`, decisión 399): no entra en el build.

## Fases s0028

| Fase     | Qué entra                                                                                              | Decisión                | Estado en main                                   |
| -------- | ------------------------------------------------------------------------------------------------------ | ----------------------- | ------------------------------------------------ |
| P0       | fuente, lector directo B, piel y profundidad, presupuestos                                             | 317                     | fusionada                                        |
| P1       | lector especializado por persona y mallas exactas precalculadas, compactadas sin pérdida               | 318, 319                | fusionada                                        |
| P2       | pared continua: regla directa, contacto por la piel y respiración sobre U                              | 320                     | fusionada                                        |
| P3 r1–r3 | sólidos y compartimento posterior en CPU, Worker y GPU                                                 | 321 (en revisión)       | fusionada                                        |
| P3 r4    | interior renal desde el propio TAC, offline (se instala en r5)                                         | 321 (en revisión)       | fusionada                                        |
| P3 r5    | interior renal instalado en CPU, Worker y GPU, con el seno del hilio                                   | 341                     | fusionada                                        |
| —        | grasa compatible D en todo el abdomen superior, a 3 mm                                                 | 343                     | fusionada                                        |
| P5       | aorta, porta y esplénica (345); cava y suprahepáticas (349); vasos renales en el marco del riñón (350) | 345, 349, 350           | fusionada                                        |
| P8 (1)   | seis ventanas de inicio propias, por búsqueda sobre su anatomía                                        | 346                     | fusionada                                        |
| P4       | digestivo y gas: máscaras fuente y reconstrucción local del antro poco distendido                      | 321, 363, 478           | fusionada                                        |
| P6       | árbol portal, tributarias suprahepáticas y tríada del hilio                                            | 357, 358, 365, 479–480  | fusionada                                        |
| P7       | tórax del caso: diafragma, corazón con la cava en la aurícula, pulmón apartado de la cava              | 348, 375, 380, 509, 545 | fusionada                                        |
| P8 (2)   | ocho ventanas con pose propia; lista de relaciones medida sobre s0028 (21 de 21 filas)                 | 359, 381                | medida; falta la revisión del responsable        |
| Corte    | s0028 como única anatomía; `default` y `legacy` retiradas (`docs/anatomia/corte-s0028.md`)             | 340, 401, 567           | producto hecho; falta el GLSL de la otra persona |

## Dónde se calcula

Tres implementaciones de la misma anatomía: TS en la página (medición, PW), TS en el Worker del corte y GLSL (imagen,
color). La regla «anatomía TS = GLSL» (`CLAUDE.md`, invariante 1) se comprueba con e2e que comparan la GPU con la CPU.

| Bloque                    | Cómo                                                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clasificación de un punto | página, Worker y GLSL con los dueños de P3 (decisión 321)                                                                                          |
| Campos de los órganos     | lector directo B en las tres; GLSL especializado para s0028 (decisión 318)                                                                         |
| Pared                     | regla directa (320); músculo oscuro y estriado, Scarpa tenue (390)                                                                                 |
| Superficies 3D            | mallas exactas precalculadas (decisiones 318 y 319)                                                                                                |
| Paridad en la CI          | `s0028Equivalence.spec.ts`, `s0028WallGpu.spec.ts`, `s0028SolidsGpu.spec.ts`, `diaphragmAxis.spec.ts` (decisión 491). CPU = Worker bit a bit (321) |

## Qué es U en s0028

U es «desconocido»: el modelo no inventa tejido donde la fuente no lo dice.

- La carta v2 cubre el 90,98 % con D o E (320). La piel idealizada reduce la mediana subcutánea de 28 a 21 mm (489). Metal y CPU interpolan los mismos nodos (465).
  El flanco derecho conserva la rampa respiratoria y el apoyo oblicuo (473–474, 476). Piel, fascia y cara interna son láminas lisas en todo el contorno salvo la espalda; donde el TAC no las midió, son una estimación rotulada (559). Las costillas son elipses regulares y la parrilla baja como un plano bajo la sonda (561); la compresión se reparte entre líneas vecinas (562).
- Dos dueños independientes en un punto son conflicto: U, conservados en `solids`, sin precedencia (decisión 321). El
  solape hígado/pared de unos 11 mm³ sigue declarado como conflicto.
- El arco renal derecho acompaña la inspiración (467, 477). Lleva borde D, interior del TAC (341), 16 pares interlobares (402) y 17 pirámides estimadas en cada riñón (564). Dos pares secundarios derechos discurren por las columnas vecinas (522). Un par izquierdo conecta una columna cortical con el hilio (486).
  Seno graso y colector D, con vasos e interfaces E. La boca del hilio y lo que queda sin rotular siguen U.
- La cava lleva el radio de la fisiología del hilio a la suprahepática derecha y el pedículo portal pasa 6,5 mm por delante del TAC: las dos luces no se funden al dilatarse (529). Las suprahepáticas media y derecha siguen el plano de su ventana (530) y las uniones de la porta son curvas (568), los discos intervertebrales son cartílago estimado (531), el diafragma ya no rodea el corazón (532), el contorno de su saco está alisado (537) y el hígado tiene un contorno ideal, con el borde inferior en cuña y el lóbulo izquierdo unos 45 mm más corto que en el TAC (560). Los demás órganos van alisados (564). El perfil retrohepático reaparece entre los sitios de medida (464). El corazón es el promedio de 19 adultos sanos llevado a las cámaras de esta persona, con valvas, papilares y un latido propio (545): se ve entero en la ventana «Corazón». La entrada de la cava sigue la aurícula derecha del latido (509) y el tabique interauricular la separa de la izquierda. Sin flujo dentro de las cámaras.
- Las ramas portales del TAC nacen a menos de 1 mm del eje que las alimenta (606). Tres proceden de otras ramas. Se conserva el trayecto a partir del segundo nodo.
- Las suprahepáticas principales se abren progresivamente hasta los 4 mm de radio basal en la desembocadura (605). La izquierda conserva sus siete nodos y pasa por delante y por encima de la rama portal lateral. Con los calibres máximos de cada caso quedan al menos 0,908 mm entre ambas luces en el muestreo de 21 s.
- En la unión cavoauricular se solapan los extremos abdominal y torácico (603). En [eje largo al inspirar](../evidence/ola3-union/detalle-A.png), el borde posterior de A retrocede 1,15 mm frente a 2,44 mm en el plano del modelo. Se mantienen los dos sitios de medida y los calibres regionales independientes.
- La silueta del navegador continúa la piel abdominal hacia los hombros registrados y una base de cuello idealizada. La sonda se apoya en el tramo compartido con el campo acústico (510).
- Gerota, cuadrado lumbar y diafragma posterior: U en P3; la grasa entra solo como «grasa compatible» D (decisión 321).
  Desde la decisión 343 esa grasa llega a todo el abdomen superior: a 1,5 mm hasta 30 mm del riñón y a 3 mm en el resto. Las ventanas portal e intercostal altas con pulmón se difieren a P7–P8.

## Presupuestos de s0028

Todos los techos de la aplicación, con su fuente, están en `docs/estado/presupuestos.md`. Los de s0028:

<!-- presupuestos s0028: generado por tools/docs/estado.ts -->

Medido en el candidato basado en main `23d0aa52` el 2026-12-27 con `tools/docs/estado.ts`.

| Techo                                               |  Límite (B) |  Actual (B) | Margen (B) | Decisión |
| --------------------------------------------------- | ----------: | ----------: | ---------: | -------- |
| Descarga del paquete s0028 (gzip)                   |  25.000.000 |  17.370.427 |  7.629.573 | 318      |
| Cada `.gzip` fijado del paquete s0028 (por archivo) |  19.510.002 |   8.143.193 | 11.366.809 | 317      |
| Textura abdominal s0028 en memoria (RAW)            | 139.921.010 | 139.917.101 |       3909 | 317      |
| Textura torácica s0028 en memoria (RAW)             |  60.413.664 |  60.413.664 |          0 | 317      |
| `abdominal-direct.gzip.bin`                         |   9.048.961 |   8.143.193 |    905.768 | 317      |
| `annotation-capacity.gzip.bin`                      |     856.999 |     456.560 |    400.439 | 320      |
| `candidate-manifest.bin`                            |      38.617 |      38.381 |        236 | 321      |
| `skin-polar.gzip.bin`                               |     947.509 |     862.940 |     84.569 | 317      |
| `surfaces.gzip.bin`                                 |   9.672.026 |   3.352.694 |  6.319.332 | 318      |
| `thoracic-direct.gzip.bin`                          |   6.020.187 |   4.513.019 |  1.507.168 | 317      |

<!-- fin de presupuestos s0028 -->

Memoria: el criterio de trabajo es ≤ 2,0 GB de pico en Metal para toda la aplicación (decisión 318); con s0028 se midió
1,68–1,77 GB en P2 (decisión 320). P3 r3 lee la grasa de plazas ya reservadas del atlas (decisión 321).
