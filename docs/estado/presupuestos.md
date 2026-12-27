# Estado vigente: presupuestos

Actualizado: 2026-12-27 sobre main `abbed38f`. Todos los techos que hoy aplica el código, con la decisión que los fijó y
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

Medido en el candidato basado en main `abbed38f` el 2026-12-27 con `tools/docs/estado.ts`. No se copian a mano.

| Techo                                               |      Límite |      Actual |     Margen | Unidad   | Decisión | Fuente                                 |
| --------------------------------------------------- | ----------: | ----------: | ---------: | -------- | -------- | -------------------------------------- |
| `abdominal-body.bin`                                |        3640 |        3640 |          0 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `abdominal-direct.gzip.bin`                         |   9.048.961 |   8.144.542 |    904.419 | B        | 317      | `tools/ci/bundleBudgets.ts`            |
| `anatomy.glsl.js`                                   |     122.880 |      25.622 |     97.258 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `anatomyScene.js`                                   |     122.880 |      17.156 |    105.724 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `annotation-capacity.gzip.bin`                      |     856.999 |     456.560 |    400.439 | B        | 320      | `tools/ci/bundleBudgets.ts`            |
| `bootstrap.js`                                      |     343.040 |     285.178 |     57.862 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `candidate-manifest.bin`                            |      38.617 |      38.381 |        236 | B        | 321      | `tools/ci/bundleBudgets.ts`            |
| `canvasText.js`                                     |     122.880 |         348 |    122.532 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `cpu.js`                                            |     122.880 |      75.887 |     46.993 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `cutMapView.js`                                     |     122.880 |      17.254 |    105.626 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `cutMapWorker.js`                                   |     122.880 |        3622 |    119.258 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `deformation.js`                                    |     122.880 |     107.123 |     15.757 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `doppler-worklet.js`                                |     122.880 |        2829 |    120.051 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `gatePlacement.js`                                  |     122.880 |        1201 |    121.679 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `gateTransmission.js`                               |     122.880 |      32.230 |     90.650 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `highPass.js`                                       |     122.880 |         229 |    122.651 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `index.css`                                         |      21.760 |      21.759 |          1 | B        | 505      | `tools/ci/bundleBudgets.ts`            |
| `index.js`                                          |     343.040 |        2146 |    340.894 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `navigator3d.js`                                    |     122.880 |      23.834 |     99.046 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `preload-helper.js`                                 |     122.880 |        1417 |    121.463 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `pwMeasurements.js`                                 |     122.880 |      21.099 |    101.781 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `query.js`                                          |     122.880 |        3713 |    119.167 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `renalStasis.js`                                    |     122.880 |        5260 |    117.620 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `runtime.js`                                        |     122.880 |      37.995 |     84.885 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `series.js`                                         |     122.880 |         532 |    122.348 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `skin-polar.gzip.bin`                               |     947.509 |     862.940 |     84.569 | B        | 317      | `tools/ci/bundleBudgets.ts`            |
| `sourceVolume.js`                                   |     122.880 |        2159 |    120.721 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `spectralEditor.js`                                 |     122.880 |        6797 |    116.083 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `startPoints.js`                                    |     122.880 |        3406 |    119.474 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `structureIdentity.js`                              |     122.880 |        1774 |    121.106 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `surfaces.gzip.bin`                                 |   9.672.026 |   3.353.810 |  6.318.216 | B        | 318      | `tools/ci/bundleBudgets.ts`            |
| `surfaces.js`                                       |     122.880 |        3694 |    119.186 | B        | 318      | `tools/ci/bundleBudgets.ts`            |
| `teacherTab.js`                                     |     122.880 |      47.236 |     75.644 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `testHooks.js`                                      |     122.880 |      66.565 |     56.315 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| `thoracic-direct.gzip.bin`                          |   6.020.187 |   4.513.019 |  1.507.168 | B        | 317      | `tools/ci/bundleBudgets.ts`            |
| `three.js`                                          |     385.024 |     365.553 |     19.471 | B        | 307      | `tools/ci/bundleBudgets.ts`            |
| `units.js`                                          |     122.880 |         400 |    122.480 | B        | —        | `tools/ci/bundleBudgets.ts`            |
| JS clausura s0028 (Workers y ganchos incluidos)     |   1.165.568 |   1.162.259 |       3309 | B        | 567      | `tools/ci/personBundles.ts`            |
| Descarga del paquete s0028 (gzip)                   |  25.000.000 |  17.372.892 |  7.627.108 | B        | 318      | `src/anatomy/people/s0028/surfaces.ts` |
| Cada `.gzip` fijado del paquete s0028 (por archivo) |  19.510.002 |   8.144.542 | 11.365.460 | B        | 317      | `src/anatomy/people/s0028/runtime.ts`  |
| Textura abdominal s0028 en memoria (RAW)            | 139.921.010 | 139.917.101 |       3909 | B        | 317      | `src/anatomy/people/s0028/runtime.ts`  |
| Textura torácica s0028 en memoria (RAW)             |  60.413.664 |  60.413.664 |          0 | B        | 317      | `src/anatomy/people/s0028/runtime.ts`  |
| Samplers por programa                               |          16 |          16 |          0 | samplers | 317      | `tools/ci/shaderBudgets.ts`            |
| Ranuras vec4 de uniforms por programa               |         179 |         138 |         41 | ranuras  | 317      | `tools/ci/shaderBudgets.ts`            |
| Trabajo «check» de la CI                            |          15 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «core» de la CI                             |          25 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «coverage» de la CI                         |          10 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «matrix-validation» de la CI                |          25 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «triplex-early» de la CI                    |          10 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |
| Trabajo «e2e» de la CI                              |          55 |           — |          — | min      | —        | `.github/workflows/ci.yml`             |

Programas especializados (`shaderLimits.test.ts`, decisiones 309 y 320): tokens y ramas expandidos de `main`.

| Programa                  |      Tokens / techo |    Uso | Ramas / techo |    Uso | Ranuras | Samplers |
| ------------------------- | ------------------: | -----: | ------------: | -----: | ------: | -------: |
| `FRAG_RAWFIELD`           | 461.799 / 1.385.000 | 33,3 % | 3209 / 11.060 | 29,0 % |     136 |       10 |
| `FRAG_RAWFIELD_ECHO`      |   202.199 / 577.000 | 35,0 % |   1365 / 4640 | 29,4 % |     137 |       16 |
| `FRAG_RAWFIELD_CLASS`     |   160.663 / 455.000 | 35,3 % |   1068 / 3830 | 27,9 % |     136 |       10 |
| `FRAG_RAWFIELD_ELEVATION` |   159.454 / 455.000 | 35,0 % |   1053 / 3830 | 27,5 % |     137 |       15 |
| `FRAG_RAWFIELD_GRADIENT`  |   125.931 / 351.000 | 35,9 % |    746 / 2760 | 27,0 % |     138 |       15 |
| `FRAG_TRANS_HITS`         |   188.294 / 513.000 | 36,7 % |   1425 / 4470 | 31,9 % |     101 |        6 |
| `FRAG_TRANS_HITS_GRID`    |    87.436 / 252.000 | 34,7 % |    689 / 2210 | 31,2 % |     102 |       11 |
| `FRAG_COLOR`              |    80.021 / 248.000 | 32,3 % |    626 / 2160 | 29,0 % |     111 |        7 |

<!-- fin de la tabla generada -->

## Lectura

- El JS del programa se mide como una clausura con Workers, worklet y ganchos incluidos (decisión 322, punto 3), y todos los
  archivos de `dist` pertenecen a ella. Su techo es 1.165.568 B (`tools/ci/personBundles.ts`): se bajó 23 KiB al
  retirar las otras anatomías (decisión 567).
- Los activos s0028 están fijados uno a uno (decisiones 317–321); la descarga del paquete completo tiene su propio techo
  de 25.000.000 B (decisión 318). Las texturas RAW se comprueban al cargar, con la misma cuenta que la tabla.
- Los programas tienen techo de tokens y ramas expandidos (decisión 309) porque el JIT de SwiftShader de la CI muere por
  tamaño mucho antes que Metal. Samplers y ranuras de uniforms son los de WebGL2 en el peor equipo de referencia (decisión 317).
