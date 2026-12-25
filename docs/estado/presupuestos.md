# Estado vigente: presupuestos

Actualizado: 2026-12-25 sobre main `9c26eefc`. Todos los techos que hoy aplica el código, con la decisión que los fijó y
su valor actual. Los techos no se suben para obtener verde (decisión 322); subir uno es una decisión propia, declarada en
la PR y en `docs/DECISIONS.md`.

## Cómo se mantiene

- La tabla la genera `tools/docs/estado.ts` tras `vite build`: lee cada techo de la fuente que lo aplica
  (`tools/ci/bundleBudgets.ts`, `tools/ci/personBundles.ts`, `src/anatomy/people/s0028/runtime.ts`, `src/anatomy/people/s0028/surfaces.ts`, `.github/workflows/ci.yml`, los
  ocho techos de `src/validation/shaderLimits.test.ts` a través de `tools/anatomy/s0028-shader-metrics.ts`) y mide el
  valor actual con las mismas funciones que lo comprueban. Las cifras quedan en `docs/estado/medidas.json`.
- `src/validation/estado.test.ts` exige que cada techo de la tabla sea el del código, que la tabla sea la de
  `medidas.json` y que las medidas de los programas y de las texturas coincidan con las vivas mientras su GLSL y sus
  descriptores no cambien. Regenera con `node --import tsx tools/docs/estado.ts --write` al subir un techo o al cerrar una
  fase.
- Lo que no mide una herramienta local queda fuera de la tabla: la duración real de los trabajos de la CI (el recibo de
  cada PR) y el pico de memoria en Metal, criterio de trabajo de ≤ 2,0 GB para toda la aplicación (decisión 318; medido
  1,68–1,77 GB con s0028 en P2, decisión 320).

## Techos

<!-- tabla generada por tools/docs/estado.ts -->

Medido en el candidato basado en main `9c26eefc` el 2026-12-25 con `tools/docs/estado.ts`. No se copian a mano.

| Techo                                               |      Límite |      Actual |     Margen | Unidad   | Decisión | Fuente                                 |
| --------------------------------------------------- | ----------: | ----------: | ---------: | -------- | -------- | -------------------------------------- |
| `abdominal-atlas.gzip.bin`                          |   6.291.456 |   6.140.705 |    150.751 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `abdominal-body.bin`                                |        3640 |        3640 |          0 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `abdominal-direct.gzip.bin`                         |   9.048.961 |   8.901.441 |    147.520 | B        | 317      | `tools/ci/bundleBudgets.ts`            |
| `abdominal-surface.gzip.bin`                        |   6.291.456 |   6.014.991 |    276.465 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `anatomy.glsl.js`                                   |     122.880 |      22.518 |    100.362 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `anatomyScene.js`                                   |     122.880 |      17.140 |    105.740 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `annotation-capacity.gzip.bin`                      |     856.999 |     329.489 |    527.510 | B        | 320      | `tools/ci/bundleBudgets.ts`            |
| `bootstrap.js`                                      |     343.040 |     286.831 |     56.209 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `candidate-manifest.bin`                            |      38.617 |      38.381 |        236 | B        | 321      | `tools/ci/bundleBudgets.ts`            |
| `canvasText.js`                                     |     122.880 |         348 |    122.532 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `cpu.js`                                            |     122.880 |      68.336 |     54.544 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `cpu.js`                                            |     122.880 |      14.410 |    108.470 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `cutMapView.js`                                     |     122.880 |      17.253 |    105.627 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `cutMapWorker.js`                                   |     122.880 |        3975 |    118.905 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `deformation.js`                                    |     122.880 |        1559 |    121.321 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `doppler-worklet.js`                                |     122.880 |        2829 |    120.051 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `gatePlacement.js`                                  |     122.880 |        1200 |    121.680 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `gateTransmission.js`                               |     122.880 |      28.222 |     94.658 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `highPass.js`                                       |     122.880 |         229 |    122.651 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `index.css`                                         |      21.760 |      21.742 |         18 | B        | 505      | `tools/ci/bundleBudgets.ts`            |
| `index.js`                                          |     343.040 |        2946 |    340.094 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `loadPinnedAsset.js`                                |     122.880 |        1081 |    121.799 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `navigator3d.js`                                    |     122.880 |      33.461 |     89.419 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `personAssets.js`                                   |     122.880 |        4287 |    118.593 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `preload-helper.js`                                 |     122.880 |        1417 |    121.463 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `pwMeasurements.js`                                 |     122.880 |      20.972 |    101.908 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `query.js`                                          |     122.880 |        3751 |    119.129 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `reference-body.bin`                                |        2080 |        2080 |          0 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `renalStasis.js`                                    |     122.880 |        5238 |    117.642 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `retroperitoneum.js`                                |     122.880 |        5248 |    117.632 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `runtime.js`                                        |     122.880 |        1631 |    121.249 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `runtime.js`                                        |     122.880 |      36.167 |     86.713 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `series.js`                                         |     122.880 |         532 |    122.348 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `skin-polar.gzip.bin`                               |     947.509 |     862.940 |     84.569 | B        | 317      | `tools/ci/bundleBudgets.ts`            |
| `sourceVolume.js`                                   |     122.880 |        2158 |    120.722 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `spectralEditor.js`                                 |     122.880 |        6797 |    116.083 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `startPoints.js`                                    |     122.880 |      11.659 |    111.221 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `structureIdentity.js`                              |     122.880 |        1775 |    121.105 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `surfaces.gzip.bin`                                 |   9.672.026 |   3.203.498 |  6.468.528 | B        | 318      | `tools/ci/bundleBudgets.ts`            |
| `surfaces.js`                                       |     122.880 |        3699 |    119.181 | B        | 318      | `tools/ci/bundleBudgets.ts`            |
| `surfaces.js`                                       |     122.880 |         485 |    122.395 | B        | 318      | `tools/ci/bundleBudgets.ts`            |
| `teacherTab.js`                                     |     122.880 |      47.868 |     75.012 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `testHooks.js`                                      |     122.880 |      68.879 |     54.001 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `thoracic-atlas.gzip.bin`                           |   6.291.456 |   4.444.037 |  1.847.419 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `thoracic-direct.gzip.bin`                          |   6.020.187 |   6.020.187 |          0 | B        | 317      | `tools/ci/bundleBudgets.ts`            |
| `thoracic-surface.gzip.bin`                         |   6.291.456 |   3.341.604 |  2.949.852 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `thoracicSurfaceData.js`                            |     122.880 |        3124 |    119.756 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `three.js`                                          |     385.024 |     366.937 |     18.087 | B        | 307      | `tools/ci/bundleBudgets.ts`            |
| `units.js`                                          |     122.880 |         400 |    122.480 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `vesselTree.js`                                     |     122.880 |     110.237 |     12.643 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| JS clausura default (Workers y ganchos incluidos)   |   1.097.728 |   1.097.397 |        331 | B        | 515      | `tools/ci/personBundles.ts`            |
| JS clausura s0028 (Workers y ganchos incluidos)     |   1.189.120 |   1.189.073 |         47 | B        | 515      | `tools/ci/personBundles.ts`            |
| Descarga del paquete s0028 (gzip)                   |  25.000.000 |  19.359.576 |  5.640.424 | B        | 318      | `src/anatomy/people/s0028/surfaces.ts` |
| Cada `.gzip` fijado del paquete s0028 (por archivo) |  19.510.002 |   8.901.441 | 10.608.561 | B        | 317      | `src/anatomy/people/s0028/runtime.ts`  |
| Textura abdominal s0028 en memoria (RAW)            | 139.921.010 | 139.917.101 |       3909 | B        | 317      | `src/anatomy/people/s0028/runtime.ts`  |
| Textura torácica s0028 en memoria (RAW)             |  60.413.664 |  60.413.664 |          0 | B        | 317      | `src/anatomy/people/s0028/runtime.ts`  |
| Samplers por programa (las dos personas)            |          16 |          16 |          0 | samplers | 317      | `tools/ci/shaderBudgets.ts`            |
| Ranuras vec4 de uniforms por programa               |         179 |         138 |         41 | ranuras  | 317      | `tools/ci/shaderBudgets.ts`            |
| Trabajo «check» de la CI                            |          40 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «matrix-validation» de la CI                |          25 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «triplex-early» de la CI                    |          10 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «e2e» de la CI                              |          55 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |

Programas especializados (`shaderLimits.test.ts`, decisiones 309 y 320): tokens y ramas expandidos de `main`, por persona.

| Programa                  |  Tokens default / s0028 / techo |    Uso | Ramas default / s0028 / techo |    Uso | Ranuras | Samplers |
| ------------------------- | ------------------------------: | -----: | ----------------------------: | -----: | ------: | -------: |
| `FRAG_RAWFIELD`           | 1.273.505 / 464.174 / 1.385.000 | 91,9 % |        10.193 / 3226 / 11.060 | 92,2 % |     136 |       10 |
| `FRAG_RAWFIELD_ECHO`      |     530.466 / 202.560 / 577.000 | 91,9 % |            4261 / 1368 / 4640 | 91,8 % |     137 |       16 |
| `FRAG_RAWFIELD_CLASS`     |     420.308 / 161.335 / 455.000 | 92,4 % |            3541 / 1073 / 3830 | 92,5 % |     136 |       10 |
| `FRAG_RAWFIELD_ELEVATION` |     419.099 / 160.126 / 455.000 | 92,1 % |            3526 / 1058 / 3830 | 92,1 % |     137 |       15 |
| `FRAG_RAWFIELD_GRADIENT`  |     321.856 / 125.397 / 351.000 | 91,7 % |             2508 / 744 / 2760 | 90,9 % |     138 |       15 |
| `FRAG_TRANS_HITS`         |     470.815 / 190.146 / 513.000 | 91,8 % |            4132 / 1438 / 4470 | 92,4 % |     101 |        6 |
| `FRAG_TRANS_HITS_GRID`    |      231.423 / 88.444 / 252.000 | 91,8 % |             2044 / 696 / 2210 | 92,5 % |     102 |       11 |
| `FRAG_COLOR`              |      228.141 / 81.092 / 248.000 | 92,0 % |             2002 / 633 / 2160 | 92,7 % |     111 |        7 |

<!-- fin de la tabla generada -->

## Lectura

- Cada persona tiene su clausura JS, con Workers, worklet y ganchos incluidos (decisión 322, punto 3). Todos los archivos
  de `dist` pertenecen a una o ambas rutas; el total de su unión es informativo. El techo de default es 1.088.512 B y el de
  s0028, 1.165.312 B (decisión 493). Son 75 KiB más (`tools/ci/personBundles.ts`): 1 por el Worker, 28 por el rótulo del interior renal (decisión
  341), 4 de margen (decisión 342), 8 por los vasos y marcos de la persona (decisión 350), 4 por su árbol portal (decisión 357),
  16 por su GLSL (decisión 364), 8 por su red interlobar (decisión 402), 4 por su tríada portal (decisión 409) y 2 por la base automática de PW (decisión 487).
- Los activos s0028 están fijados uno a uno (decisiones 317–321); la descarga del paquete completo tiene su propio techo
  de 25.000.000 B (decisión 318). Las texturas RAW se comprueban al cargar, con la misma cuenta que la tabla.
- Los programas tienen techo de tokens y ramas expandidos (decisión 309) porque el JIT de SwiftShader de la CI muere por
  tamaño mucho antes que Metal; las dos personas comparten los mismos techos (decisión 320). Samplers y ranuras de uniforms
  son los de WebGL2 en el peor equipo de referencia (decisión 317).
