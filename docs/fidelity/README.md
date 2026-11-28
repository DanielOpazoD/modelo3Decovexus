# Banco de fidelidad del modo B

Mide, con números reproducibles, cuánto se parece la imagen del simulador a la física y a una
ecografía real (decisión 52). Nació de la evaluación ciega de la tanda 1.5: un juez de contexto
limpio distinguió las 21 imágenes simuladas de las reales, casi siempre en menos de un segundo
(nota global 2/7). La lámina de la ventana guía la aceptación visual. Las métricas ayudan a identificar
la causa y detectar retrocesos.

## Cómo se corre

```bash
npm run dev          # servidor de desarrollo en el puerto 6600
npm run fidelity     # 2 casos × 4 puntos de partida con GPU real → docs/fidelity/baseline.json
```

`npm run fidelity -- --url <servidor> --out <archivo>` cambia el destino. `npm run fidelity -- --sweep`
mide además cada vista con la sonda basculada ±6° e inclinada ±6° y agrega el banco de interfaces
de las cinco poses (`sweep` en el JSON, con `summarizeFaces`). No llena todos los tramos: las
suprahepáticas y el diafragma a 0–20° quedan casi vacíos (ver «Qué llena el barrido»), así que los
ecos de interfaz (decisión 57) solo vigilan los que se llenan en alguna vista (`GATED_FACE_BINS`) y cada
escena lista en `escasos` los que en ella no llegan a 10 registros o no tienen rosario. Necesita GPU:
con SwiftShader los cuadros por segundo no significan nada, así que no corre en CI. En este Mac,
espera a que no esté corriendo el runner de EchoTwin (`pgrep -f /Users/daniel/builds/`).

`npm run fidelity -- --abdomen s0028 --loop-fps --out <archivo>` mide la cadencia del HUD con la
sonda quieta en apnea espiratoria, respiración profunda y apnea inspiratoria. Tras asentar cada
maniobra, recoge lecturas cada 500 ms durante al menos un ciclo respiratorio y publica las muestras,
la mediana, el mínimo y el máximo de cada estado. Para la aceptación de rendimiento, sirve el build
del commit evaluado, indica su URL con `--url` y confirma en el JSON que el renderer es Apple M5 Max
con Metal. El campo `fps` de cada estado es la mediana que se compara con los 60 fps de
[REGLAS.md](../REGLAS.md). El JSON también registra la versión de Chromium.

La composición espacial (decisión 58) está encendida por defecto, como en la aplicación:
`npm run fidelity -- --compound false` mide la imagen de una mirada (la de las líneas base de abajo), y el
JSON dice con cuál se midió (`compuesto`). La armónica tisular (decisión 77) también:
`npm run fidelity -- --harmonic false` mide en fundamental, como todas las líneas base anteriores a la decisión 77
(el JSON lo dice en `armonica`).

El gancho `window.__vexusTest.fidelity({ compound, startPoint, display, pose, samples })` da las mismas
métricas desde la consola o una e2e; `compound` es obligatorio: con `true` llena el anillo de miradas,
asienta la persistencia con él lleno y mide la envolvente compuesta; sin `display` solo mide la
envolvente (sirve con SwiftShader). `pose`
(`{ rockDeg, tiltDeg }`) mueve la sonda respecto a la pose de partida y `samples` devuelve un registro
por línea y pared (`faceSamples`). Clasifica en CPU una rejilla de líneas × 0,5 mm (~1–3 s).

## Dos niveles

Una textura puede fallar por la física del moteado o por la cadena del equipo que la muestra. Por
eso se mide en los dos niveles.

| Nivel           | Qué se mide                                                                                                               | Dónde                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Envolvente      | Física del moteado antes de comprimir: SNR, tamaño y forma del grano, periodicidad y topología de los ceros.              | `envelopeTexture` (`src/app/fidelity.ts`)       |
| Imagen mostrada | Cadena del equipo (TGC, rango dinámico, curva de grises, persistencia): gris del hígado, perfil en profundidad y paredes. | `displayStats`, `depthProfile`, `fidelityStats` |

Las funciones puras se prueban con campos sintéticos en `src/validation/fidelity.test.ts`.

## Métricas y referencias

Etiquetas: **[MEDIDO]** en la suite o en las imágenes de referencia; **[LITERATURA]** valor
publicado; **[ESTIMADO]** juicio del panel.

La textura se mide en **hígado despejado**, sobre una rejilla de clasificación de líneas × 0,5 mm:

- a ≥ 6 mm de cualquier tejido que no sea hígado en el plano (≥ 3 mm en la imagen mostrada), vasos
  incluidos (la `boundaryDistance` del hígado no cuenta los tubos); lo que queda fuera del sector o del
  campo no se conoce y cuenta como otro tejido (en la réplica en CPU deja fuera 5 de los 29 parches de
  la subxifoidea del sano; con moteado ideal, la SNR se mueve 0,01 por muestreo). La guarda de
  Rayleigh de la e2e (`speckleStats`) exige además, en cada muestra, ≥ 6 mm del borde del hígado en 3D
  (`boundaryDistance`): la rejilla no ve una frontera fuera del plano;
- en líneas con acoplamiento ≥ 0,95;
- antes del primer tejido que hace sombra (gas o hueso, como la pasada A) en esa línea y en sus dos
  vecinas, con 2 mm de margen;
- fuera de la penumbra de la apertura: la transmisión con apertura de la pasada A no queda más de
  0,5 dB por debajo de la de un solo rayo (decisión 54). Junto a una costilla el cono queda tapado en
  parte aunque la línea no lo esté; sin esto, el hígado del flanco «bajaba» a 76 de gris con
  desviación 23;
- con todas las muestras del parche dentro, no solo unas de control.

Sin esa máscara, las sombras costales y el mal contacto entran en los parches y se miden como grietas
(índice 0,6 en la ventana intercostal frente a 0,08 despejada). El gris y el perfil en profundidad
usan además **hígado puro**: sin más de 0,5 dB de atenuación distinta de la del hígado en el camino.
El refuerzo tras un vaso es física correcta, no un defecto de la TGC, y antes se medía como pendiente
(0,46 dB/cm en la subxifoidea con congestión).

### Envolvente (parches de 48 muestras × 16 líneas, comprobadas línea a línea)

| Métrica               | Definición                                                           | Moteado ideal                                                                         |
| --------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| SNR                   | Media / desviación de la envolvente por parche.                      | 1,91 (Rayleigh) [LITERATURA]; 1,92–1,96 con este parche [MEDIDO]                      |
| Grano axial y lateral | FWHM de la autocovarianza, promediada entre parches, en mm.          | ≈ FWHM de la PSF de amplitud, ±12 % [MEDIDO]; 0,4–0,9 mm axial a 3,5 MHz [LITERATURA] |
| Lóbulo secundario     | Máximo de la autocovarianza tras su primer mínimo.                   | < 0,05 sintético, ≤ 0,06 con la GPU [MEDIDO]; una retícula da > 0,3                   |
| Fracción oscura       | Muestras < 0,3 × la media del parche.                                | 0,068 (1 − e^(−0,09·π/4)) [LITERATURA]                                                |
| Índice de grietas     | Fracción de lo oscuro en componentes conexos de ≥ 2 granos de largo. | 0,045–0,10 según el tamaño de la PSF [MEDIDO]; \|campo real\| da 0,30–0,39            |

La columna de la derecha es la referencia del moteado difuso (los gemelos de `fidelity.test.ts`). Desde la decisión 89
el hígado no lo es: sus dispersores fuertes y la densidad de dispersores a escala de milímetros desplazan estas métricas
como predice el gemelo de la composición (`parenchymaTextureTwin.test.ts`): SNR ×0,84–0,88 (1,69–1,75), fracción oscura
+0,01 (0,074–0,078), grietas 0,07–0,13 y un grano medido +11–13 % en profundidad y +6–15 % a lo ancho (el pedestal de
la densidad en la autocovarianza).

Por bandas de profundidad (20–60, 60–100, 100–140 y 140–180 mm), el grano lateral se compara con la
PSF de dos vías de la imagen B (`beamModel.ts` con `bmodeBeam`: la bajada de la frecuencia central y la emisión
apodizada de la decisión 84) a la profundidad media de la banda (`beamFwhmMm`). Si el grano no
cabe en el parche (la autocovarianza no baja de 0,5), grietas y lóbulos salen NaN, no 0.

Cada banda lleva además el grano de lo que ve el ojo (decisión 84): el de la envolvente en dB (`logGrain`, los mismos
parches sobre 20·log10: la compresión quita peso a los picos y lo estrecha un 15–25 %) y el de la imagen mostrada
(`liverBands[i].grain`, `displayGrain`: ventanas de 8 × 12 mm remuestreadas a lo largo del radio desde el vértice y de
su perpendicular, en el hígado despejado de la banda aunque no sea puro, que no llega a lo hondo). `npm run fidelity`
los escribe en una línea por escena («grano: …»). El hígado real del juez ciego (`scratchpad`, paneles de 600 × 450
con la escala del recorte simulado) da 1,1–1,9 mm axial y 1,4–4,0 mm lateral en la imagen, con el grano y el
contraste creciendo hacia lo hondo.

El banco de interfaces y el de la pared comparan ecos de distintas profundidades a la misma escala (`envelopeLine`):
sin la atenuación nominal del hígado y, desde la decisión 84, sin la ganancia focal de la emisión (la corrección de
difracción del método del maniquí de referencia). La imagen mostrada conserva la banda del foco.

### Imagen mostrada (hígado despejado y puro)

| Métrica                 | Definición                                                                                                                                                                                                                                                                                                                                                                                                   | Referencia real                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gris del hígado         | Media, desviación y percentiles 5/50/95 del gris 0–255.                                                                                                                                                                                                                                                                                                                                                      | Media 52–112; desviación 10–16 en equipos modernos (THI y composición espacial), 21–25 en moteado crudo [MEDIDO en las referencias de la tanda 1.5] |
| Huecos a la vista       | Píxeles por debajo de la mitad de la media.                                                                                                                                                                                                                                                                                                                                                                  | [ESTIMADO] se calibra con las referencias                                                                                                           |
| Perfil en profundidad   | Nivel mostrado (dB bajo el techo, invirtiendo la curva de grises) por bandas de 10 mm; pendiente.                                                                                                                                                                                                                                                                                                            | 0 ± 0,3 dB/cm con la TGC bien ajustada [ESTIMADO]; con la banda del foco (decisión 84) no es plano: culmina en el foco                              |
| Centro de la luz        | Mediana del gris de la sangre de VCI, suprahepáticas y porta a ≥ 1,5 mm de su pared en el plano y a ≥ 1,5 mm + σ elevacional en 3D (la rodaja entera es sangre), sin sombra delante (decisión 62; antes, toda la sangre a ≥ 1,5 mm en el plano: no comparable).                                                                                                                                              | Casi negro: 0,6–9,6 [MEDIDO en las referencias, mínimo en 7×7]                                                                                      |
| Diafragma saturado      | Fracción de los píxeles del diafragma en el blanco (≥ 250).                                                                                                                                                                                                                                                                                                                                                  | ≤ 2 % [ESTIMADO]                                                                                                                                    |
| Pared anterior / hígado | Pico de gris en [−1,5 mm del borde; +0,5 mm de la primera celda de sangre] de la VCI o una suprahepática frente a la mediana del hígado en [−10; −3] mm, por tramos de incidencia (0–20°, 20–40°, 40–60°) sobre la normal real de la pared (gradiente de `faceSdf`). Sin pared, el moteado solo da ~1,1.                                                                                                     | 1,36–2,1 [MEDIDO en las referencias, 3 perfiles de incidencia desconocida]                                                                          |
| Cuadros por segundo     | Lectura del HUD tras 3 s en tiempo real.                                                                                                                                                                                                                                                                                                                                                                     | ≥ 30 (guía)                                                                                                                                         |
| Coste del cuadro        | `msPerFrame`: tiempo de pared medio de 20 cuadros con la caja de color apagada. `msPerFrameColor`: con la caja encendida y la pasada de color en cada cuadro (`frameCostMs(20, { forceColor: true })`; sin forzarla, la cadencia del color salta el cuadro y el gancho se niega a medir). Las dos, en la pose de partida de la vista (`startPoint`), aunque `--sweep` haya movido la sonda entre una y otra. | Solo entre versiones, en la misma máquina y con la misma carga                                                                                      |

### Banco de interfaces (PR 5a)

Cada línea que pasa de ≥ 3 mm de tejido previo a una interfaz da un registro, con la incidencia
sobre la normal de la cara: el gradiente (diferencias centrales de 0,02 mm) de `faceSdf`, la misma
distancia que decide la clasificación (`AnatomyScene.faceSdf`: luz del tubo, superficie hepática,
cúpula, contorno renal y luz vesicular). Los registros se agrupan por tramos de incidencia (0–20,
20–40, 40–60 y, solo informado, 60–80°; a ≥ 80° no entran) y se enlazan en paredes (líneas vecinas con
el borde a ≤ 3 mm) para los huecos y el rosario.

| Interfaz                    | Paso en la línea                                                                           | Referencia (hígado)     | Normal         |
| --------------------------- | ------------------------------------------------------------------------------------------ | ----------------------- | -------------- |
| VCI, suprahepáticas y porta | hígado → (pared) → sangre de ese sistema, ≤ 4 celdas                                       | [−10; −3] mm del borde  | `tube`         |
| Cápsula hepática            | músculo o grasa → cápsula, ≤ 4 celdas                                                      | 3–10 mm bajo la cápsula | `liverSurface` |
| Diafragma                   | hígado o cápsula → diafragma → pulmón, ≤ 10 celdas; la pleura es el primer gas de la línea | [−10; −3] mm del borde  | `dome`         |
| Morison                     | hígado o cápsula → grasa perirrenal → cápsula renal, ≤ 12 celdas                           | [−10; −3] mm del borde  | `kidneyOuter`  |

`walls` sigue siendo la tabla histórica (VCI y suprahepáticas juntas); `wallSystems` las separa y
añade la porta. Las métricas de envolvente (pico, anchura, línea pleural y costura) usan la envolvente
con la compensación nominal de la pasada de escaneo, 2·α_hígado·r (`envelopeLine`, sin la TGC del
usuario ni su techo): la envolvente de la GPU lleva la atenuación de ida y vuelta (~3 dB/cm) y la
referencia está a 3–10 mm de la cara. Sin compensarla, el mismo eco medía ~4 dB distinto con la
referencia encima (pared) o debajo (cápsula), la línea pleural ~3 dB de menos y un diafragma sin
costura daba 0,02–0,03 de costura. En cada tramo:

| Métrica       | Definición                                                                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cociente y dB | Pico de gris en [−1,5 mm del borde; +0,5 mm del objetivo] frente a la mediana del hígado de referencia.                                                                                                                           |
| Huecos        | Fracción de líneas con el pico a < 6 dB (nivel mostrado) sobre el hígado.                                                                                                                                                         |
| Tramo         | Hueco más largo a lo largo de una pared: líneas de hueco consecutivas × paso de línea en el borde (mm).                                                                                                                           |
| Rosario       | CV del pico de envolvente de cada línea dividido por la mediana de sus vecinas a ±3 líneas de la misma pared.                                                                                                                     |
| FWHM del eco  | Anchura a −6 dB alrededor del pico de la envolvente, en pasos de 0,05 mm.                                                                                                                                                         |
| Pico          | Pico de la envolvente compensada sobre la mediana del hígado de referencia (dB).                                                                                                                                                  |
| Diafragma     | Línea pleural (pico a ±1,5 mm del cruce exacto, bisección de 20 pasos en la CPU), desviación de su posición, costura (racha ≥ 0,3 mm de envolvente < hígado − 15 dB en [pleura; +2,5 mm]) y p95 del desfase del espejo de la GPU. |
| Suelo espejo  | `mirrorFloorMm`: p95 del desfase que da la colocación de la pasada A (marcha gruesa y bisección, emuladas en la CPU), el suelo del anterior.                                                                                      |
| Cara saturada | Píxeles ≥ 250 a ≤ 1 mm de la cúpula, del contorno renal y de la vesícula.                                                                                                                                                         |

El desfase del espejo tiene un suelo que no es de geometría: el de la colocación de la pasada A. Hasta
el PR 5b el espejo quedaba en el centro del primer segmento grueso de pulmón (paso = profundidad/160,
1,125 mm a 18 cm), así que |espejo − pleura| caía en [0; paso) y su p95 rondaba 1 mm aunque la cúpula
estuviera en su sitio (0,002–1,10 mm, p95 1,02, en las 33 líneas de la subxifoidea del sano). Con la
decisión 57, A0 lleva ese segmento al cruce con una bisección de 6 pasos (`mirrorCrossing`) y el suelo
baja a ≤ 0,009 mm. `mirrorOffsetMm` ≈ `mirrorFloorMm` dice que la GPU coloca el espejo como la CPU
emula; la puerta de 5b es p95 ≤ 0,05 mm.

Las líneas pintadas de `src/validation/fidelity.test.ts` fijan cada métrica (una pared continua no
tiene huecos ni rosario; una línea de cada tres apagada da un tercio de huecos de un paso; ±6 dB al
azar dan rosario > 0,3; un eco gaussiano mide 2,355·σ; una costura de 0,5 mm cuenta en todas las
líneas; con 3 dB/cm de atenuación, el eco compensado mide lo mismo con la referencia encima o debajo).
La e2e de normales compara la normal de la GPU (`queryPoints` con `normals`) con el
gradiente de `faceSdf` a 0,02–0,4 mm de cada cara, en los tejidos que la dibujan, con una fila por
cara y otras por subconjunto (`FACE_NORMAL_SUBSETS`: la VCI, su cuerpo y el riñón con y sin
escotadura, muestreados aparte). La normal que se compara es la que usa el eco de interfaz
(`faceGradient`), y también su norma (p95 del error relativo ≤ 0,01), con la que el eco pasa `ifd` a
distancia por la normal. En 5a, emulando la GLSL en TS (sano en apnea), cúpula y vesícula daban |n·∇| ≥ 0,99 en
p01 y el tubo, mezclando todos los vasos, ≥ 0,99 en p05, pero tres normales no eran el gradiente; el
PR 5b (decisión 57) las corrige:

- tubo: la VCI (`tubeIvc`) no coincidía en todo su cuerpo, no solo en la tapa. Su sección es elíptica
  y la normal de la GPU (`tubeQuery`, d/dist) escalaba la componente anteroposterior una vez, mientras el
  gradiente la escala dos: en el cuerpo (`tubeIvcBody`, 0 < s < 1 en su segmento) |n·∇| iba de 0,991 a
  0,996 (p01–p50) con `ivcApScale` 0,777 (6–8°) y bajaba a 0,984 (10°) con 0,70. Ahora la normal es el
  gradiente de la sección, con el afilamiento del radio; portada a TS da p01 ≥ 0,9999 en el cuerpo
  (`faceNormals.test.ts`) y la e2e exige p05 ≥ 0,99 en la VCI y p01 ≥ 0,98 en su cuerpo;
- riñón: junto a la escotadura hiliar (`kidneyOuterNotch`, solo en la ventana renal) la normal era la
  del elipsoide sin escotadura (la fila entera daba 0,61 en p01);
- cápsula hepática: `liverSdf` elegía la normal de una de las superficies que funde con `smoothMax`
  (p05 de 0,45 a 0,98 según la vista, por la impresión renal y la unión de los lóbulos).

En el riñón, la cápsula, el diafragma y la vesícula la GPU usa ahora el gradiente numérico de la misma
distancia que decide la clasificación, con el paso del banco (0,02 mm), solo en las muestras al alcance
de su cara. La e2e exige mediana ≥ 0,99 en todas las caras, p05 ≥ 0,98 en el tubo y p01 ≥ 0,98 en la
cúpula, la vesícula, la cápsula hepática, el riñón entero (con y sin escotadura) y el cuerpo de la VCI;
y en la norma, p95 del error relativo ≤ 0,01 (el gemelo TS da ≤ 5·10⁻⁵; una GPU que la dejara en 1
daría ≥ 0,1 en la VCI de la subxifoidea, donde |∇| = 1/apScale).

### Línea base de interfaces con GPU (PR 5a, antes de los ecos de interfaz)

`npm run fidelity -- --sweep true` en el M4, cinco poses por vista. Cociente pico/hígado a 0–20° (40–60°
en la segunda columna de VSH) con, entre paréntesis, registros; h = fracción de líneas con hueco
(pico < hígado + 6 dB); r = rosario. Referencias reales: pared 1,36–2,1; una pared continua tiene
h ≈ 0 y rosario < 0,26.

| Escena                  | VCI 0–20°                  | VSH 0–20°                | VSH 40–60°                 | Cápsula 0–20°              | Morison 0–20°             |
| ----------------------- | -------------------------- | ------------------------ | -------------------------- | -------------------------- | ------------------------- |
| Sano, subxifoidea       | 1,11 (17; h 0,77; r 0,29)  | —                        | 1,08 (21; h 0,95; r 0,25)  | 1,12 (313; h 0,78; r 0,36) | —                         |
| Sano, intercostal       | 1,14 (12; h 0,92; r 0,29)  | 1,04 (4; h 1,00; r —)    | 1,13 (100; h 0,78; r 0,31) | 1,02 (103; h 0,93; r 0,38) | 1,28 (10; h 0,20; r 0,23) |
| Sano, flanco            | 1,17 (69; h 0,83; r 0,24)  | 1,54 (1; h 0,00; r —)    | 1,14 (34; h 0,85; r 0,27)  | 1,16 (137; h 0,70; r 0,28) | —                         |
| Sano, renal             | 1,13 (13; h 0,85; r 0,23)  | —                        | —                          | —                          | —                         |
| Congestión, subxifoidea | 1,26 (10; h 0,30; r 0,32)  | —                        | 1,17 (35; h 0,74; r 0,27)  | 1,09 (390; h 0,81; r 0,34) | —                         |
| Congestión, intercostal | 1,07 (19; h 0,84; r 0,32)  | 1,07 (9; h 0,89; r 0,31) | 1,10 (177; h 0,79; r 0,32) | 1,11 (172; h 0,85; r 0,34) | 1,41 (55; h 0,04; r 0,30) |
| Congestión, flanco      | 1,22 (103; h 0,66; r 0,28) | —                        | 1,12 (55; h 0,87; r 0,28)  | 1,15 (141; h 0,77; r 0,26) | —                         |
| Congestión, renal       | 1,15 (26; h 0,65; r 0,35)  | —                        | —                          | —                          | —                         |

Lo que delata la imagen, medido: paredes y cápsula a 1,02–1,26 (lo que da el moteado solo) con huecos
en el 65–95 % de las líneas y rosario 0,23–0,38. La interfaz hepatorrenal ya destaca (1,28–1,41,
continua) porque la grasa perirrenal es ecogénica. Estas cifras son el «antes» del PR 5b.

### Qué llena el barrido (`--sweep`)

Registros por tramo de las cinco poses del barrido en apnea (réplica en CPU: la detección de las
caras y la incidencia son de la CPU; la GPU solo pone el gris y la envolvente, y el instante del ciclo
puede mover unos pocos registros). \* = sin rosario (ninguna pared con 5 líneas a ±3 en el tramo).

| Escena                  | VCI 0–20° | VSH 0–20° | VSH 40–60° | Porta 0–20 / 20–40 / 40–60° | Cápsula 0–20° | Diafragma 0–20 / 20–40 / 40–60° | Morison 0–20° |
| ----------------------- | --------- | --------- | ---------- | --------------------------- | ------------- | ------------------------------- | ------------- |
| Sano, subxifoidea       | 18        | 0         | 22         | 15\* / 39 / 30\*            | 313           | 0 / 2 / 54                      | 0             |
| Sano, intercostal       | 15        | 3         | 102        | 4 / 4 / 4                   | 103           | 0 / 0 / 0                       | 10            |
| Sano, flanco            | 74        | 1         | 33         | 0 / 0 / 0                   | 137           | 0 / 0 / 9                       | 0             |
| Sano, renal             | 14        | 0         | 0          | 0 / 0 / 0                   | 0             | 0 / 0 / 0                       | 0             |
| Congestión, subxifoidea | 9\*       | 0         | 31         | 16\* / 31 / 23\*            | 390           | 0 / 5 / 60                      | 0             |
| Congestión, intercostal | 19        | 9         | 166        | 2 / 3 / 3                   | 172           | 0 / 0 / 0                       | 55            |
| Congestión, flanco      | 103       | 0         | 55         | 0 / 0 / 0                   | 141           | 0 / 4 / 9                       | 0             |
| Congestión, renal       | 22        | 0         | 0          | 0 / 0 / 0                   | 0             | 0 / 0 / 0                       | 0             |

Lo que eso deja fuera de las puertas de 5b (solo cuentan los tramos con n ≥ 10; el banco lo repite en
`escasos` de cada escena):

- **Suprahepáticas a 0–20°: < 10 en las ocho escenas.** No se pueden evaluar «VSH ≥ 1,36 a 0–20°», su
  caída con la incidencia ni su continuidad a 0–20°. Hay que medirlas a 20–40° (8–111 registros fuera de
  la ventana renal) o añadir una vista dirigida (subcostal oblicua hacia la confluencia).
- **Diafragma a 0–20°: 0 en todas.** La cúpula solo se ve a 20–60° (a 40–60° en la subxifoidea: 54–60
  registros de 16 paredes); la línea pleural, su posición, la costura, el espejo y el rosario ≤ 0,22 se
  evalúan a 40–60° o sobre todos los tramos, o hace falta una vista con la cúpula como primer gas a poca
  incidencia.
- **Porta:** a 0–20° y 40–60° nunca da rosario (15–30 registros repartidos en 8–12 paredes) y fuera de
  la subxifoidea no llega a 10 en ningún tramo.
- VCI a 0–20°: ≥ 10 salvo la subxifoidea con congestión (9). Cápsula a 0–20°: ≥ 103 salvo la ventana
  renal (0). Morison a 0–20°: solo la intercostal (10 y 55).

Más poses no lo arreglan: una búsqueda de ±24° de basculación e inclinación en pasos de 8° (49 poses
por vista y caso) da VSH 0–20° ≥ 10 en 3 (sano) y 8 (congestión) de 196 poses, siempre con 1–3
paredes, y el diafragma a 0–20° no pasa de 11 registros de una pared. Por eso el barrido sigue siendo
de ±6° y los ecos de interfaz solo vigilan los tramos que se llenan (`GATED_FACE_BINS`): VCI 0–20°,
VSH 20–40° y 40–60°, porta 20–40°, cápsula 0–20°, diafragma 40–60° y Morison 0–20°.

Desde la decisión 62 la cápsula bajo la pared tiene siempre encima la grasa preperitoneal y el peritoneo
parietal, dentro de la ventana de su pico: esos registros son la línea de los dos (`peritoneum`, con la
ventana desde el alcance del eco del peritoneo, sin la transversalis) y la puerta «cápsula 0–20°» pasa a ella
(«peritoneo 0–20°»); `capsule` queda para la cápsula sin la pared encima, que las vistas de partida no tienen.
La vista intercostal de partida va ahora a lo largo del 8.º espacio y no llega al riñón: Morison lo da el
flanco inclinado 20° hacia atrás (pose extra del barrido, `EXTRA_SWEEP_POSES`).

### Ecos de interfaz (PR 5b, decisión 57): predicción del gemelo y puertas con GPU

El gemelo B→C→D en CPU (`src/validation/interfaceTwin.test.ts`, escenas planas con las funciones de
producción, K = 55 dB) predice, en cociente pico/hígado a 0–20° (antes → después): VSH 1,14 → 1,51
(1,50, 1,49 y 1,40 a 40, 120 y 150 mm), VCI 1,16 → 1,62, porta 1,42 → 1,62 (1,45 a 20–40° y 1,40 a
40–60°), cápsula 1,17 → 1,78, diafragma 1,29 → 2,16 sin costura (antes en el 66 % de las líneas) y
Morison 1,42 → 2,17; huecos a 0–20° ≤ 0,08 y rosario 0,16–0,21. La VSH vuelve a lo que da el moteado
solo fuera de ±20° (3,5 dB a 20–60°) y la porta no (10–11 dB). Sin la curvatura del riñón
(`interface-curvature-tubes-only`) Morison daba 2,23 con la s de la cápsula renal del plan (0,21); su
pico es la cara grasa/cápsula renal, 4 dB sobre la de hígado/grasa, y con s 0,25 queda en 2,17 (la s de
la grasa no lo mueve: 0,30 → 0,35 deja 2,23). La VCI de 1,62 es circular (r 10 mm); la de la escena es
elíptica y el eco usa la curvatura local de su sección: en apnea (apScale 0,777) la pared AP (subxifoidea)
da 1,67 y la lateral (flanco) 1,52. El eco se evalúa en la distancia por la normal, ifd/|∇| (decisión
57): sin |∇| la pared AP de la VCI perdía 2,2 dB en apnea y 6 dB a apScale 0,5.

Los objetivos se fijaron antes de medir con GPU (lo medido va después de la lista), solo en los
tramos con ≥ 10 registros:

- **Deben pasar (hoy fallan):** VCI 0–20° ≥ 1,40 y ≤ 2,1 (flanco, paredes laterales: el gemelo da 1,52
  en apnea; subxifoidea e intercostal del sano, paredes AP: 1,67),
  con huecos ≤ 0,15, tramo ≤ 1 mm y rosario ≤ 0,26; VSH 40–60° ≤ 1,20 y porta − VSH ≥ 5 dB a 20–40°
  (subxifoidea): la caída de la VSH con la incidencia, que a 0–20° no se puede medir; cápsula 0–20° ≥ 1,40
  con huecos ≤ 0,15 y rosario ≤ 0,22 (subxifoidea, intercostal y flanco); Morison 0–20° en [1,6; 2,2]
  con rosario ≤ 0,22 (intercostal); diafragma 40–60° (subxifoidea) con costura ≤ 0,02 y desfase del
  espejo p95 ≤ 0,05 mm. La línea pleural (≥ +18 dB) y su posición (≤ 0,15 mm) dependen de la incidencia
  y solo se exigirían a 0–20°, que no se llena.
- **Guardas (no deben empeorar):** porta 20–40° ≥ 1,40 (subxifoidea); moteado a ± 0,01 de la línea base
  (SNR 1,90–1,97, oscuros 0,065–0,071, grietas 0,055–0,083); hígado p50 99–103 y desviación ≤ 19; luz
  p50 < 30; caras sin saturar (≤ 0,02 en diafragma, Morison y vesícula); msPerFrame ≤ línea base +
  0,3 ms y, con el temporizador de GPU, rawField ≤ +0,15 ms y transmissionHits ≤ +0,05 ms.
- **Calibración de K:** si la VCI a 0–20° queda fuera de [1,45; 1,9], K se mueve en pasos de 1 dB
  dentro de [53; 57] (`IFACE_K_DB`); si hiciera falta salir de ese rango, es un error de modelo y se
  para. Morison sube con K (gemelo: 2,06 / 2,17 / 2,30 a 53 / 55 / 57 dB). Si pasa de 2,2 con K
  calibrado, la palanca es la cara que da su pico, la de la cápsula renal: su s (0,25 → 0,30 da 2,10 a
  55 dB) o su σz, no R; la s de la grasa perirrenal no lo mueve y la curvatura del riñón no está en el
  modelo (C solo en los tubos).

**Medido con GPU (M4, 24-09-2026, `--sweep`, K = 55 dB).** La cápsula a 0–20° pasa de 1,02–1,16 con
70–93 % de huecos a 1,64–1,89 sin huecos (rosario 0,15–0,20) y Morison da 1,97 / 2,18 sin huecos: los dos
como el gemelo, así que K no se mueve (Morison saldría de 2,2 con K 57). La VCI a 0–20° da 1,54–1,73 en la
congestión (flanco 1,57, intercostal 1,73, subxifoidea 1,57, renal 1,54; huecos ≤ 0,08) y 1,23–1,51 en el
sano (flanco 1,31, intercostal 1,51, subxifoidea 1,23, renal 1,27; huecos 0,15–0,54), frente a 1,07–1,26
antes. Queda bajo el objetivo en el sano porque la VCI está honda (125 mm en el flanco) y la coherencia de
curvatura C cae con la profundidad; el pico sobre el moteado, a < 15°, lo confirma: ~6 dB en la VCI y 8–10
dB en la porta frente a 19 dB en la cápsula y 22–24 dB en la cápsula renal. La palanca que queda es σe o
la retrodifusión de la pared delgada, no K. Las suprahepáticas a 40–60°: 1,08–1,14. Diafragma: desfase
del espejo 0,01 mm y costura ≤ 0,04 en casi todas las escenas; en la subxifoidea del sano a 40–60° el
banco marca 8,59 mm, igual a su `mirrorFloorMm` (la emulación en CPU de la GPU): a incidencia rasante la
referencia toma otro cruce y la GPU sigue al modelo (costura del render 0,017); a 20–40° la costura 1,00
sale de 2 registros. Cuadro: 4,0–5,5 ms. La e2e exige ahora, en lugar de pared/hígado ≥ 1,30, que la
mediana del pico de las caras de tubo a < 15° sea ≥ 5 dB con ≥ 5 muestras (la GPU sigue al modelo y el
cociente de pared en SwiftShader no llena los tramos), y la equivalencia tolera 0,02 mm en la distancia a
la cara (SwiftShader llega a 0,014 mm en la del diafragma; la GPU real, 7·10⁻⁶).

### Composición espacial (PR 4a, decisión 58): predicción del gemelo y puertas con GPU

El gemelo B→C→D de tres planos (`src/validation/compoundSpeckle.test.ts`, subxifoidea, ±7°, 8
realizaciones; funciones de producción) predice a 20 / 45 / 90 / 150 mm: SNR 1,99 → 3,10 / 2,01 → 2,81 /
2,02 → 2,45 / 1,99 → 2,91; ρ(0,±) 0,23 / 0,42 / 0,65 / 0,35 frente a la ley con la σ medida 0,32 / 0,53 /
0,72 / 0,41 (la mezcla de magnitudes de los tres planos, no lineal y antes de la PSF, decorrela 0,05–0,11
más que la ley y sube N_eff un 4–12 %: un artefacto del modelo, no física del compuesto; con un plano, a
≤ 0,025); ρ(−,+) −0,003 / 0,014 / 0,27 / −0,035; N_eff 2,31 / 1,91 / 1,47 / 2,08; grano
compuesto/mirada 0 lateral 1,05 / 1,01 / 0,92 / 1,01 y axial 1,00–1,01; fracción oscura 0,06 → 0,003 /
0,005 / 0,012 / 0,003. Con ±6° N_eff 2,06 / 1,71 / 1,37 / 1,84 (grano a 90 mm 0,94) y con ±8° 2,55 /
2,10 / 1,57 / 2,31 (0,90). La umbra de una costilla de 12 mm a 18 mm acaba 2,8 mm antes (≈ 4,5 a ±8°) y
el refuerzo tras un vaso de 12 mm se ensancha +14 / +40 / +67 % a 80 / 110 / 150 mm. Ninguna de estas
cifras se ha medido con GPU: la GPU da una SNR de la mirada 0 0,05–0,1 más baja que el gemelo.

Métricas nuevas del banco con el compuesto (`fidelityStats` con las miradas del anillo): el hígado puro
es el de las tres miradas (cada dirigida con su peso entero y su transmisión con apertura a ≤ 0,5 dB del
rayo de la mirada 0: el AND de las penumbras); `compound.bands` (SNR de la mirada 0 y del compuesto,
ρ_I entre miradas con la compensación nominal en parches de 48 × 16, la ley con la σ del grano medido,
N_eff, oscuros, grietas, grano y la estadística de cada mirada), `compound.seam` (SNR con dos miradas / con
tres en parches de 8 × 48: con los 6 mm de margen al borde del sector solo caben en las bandas hondas),
`display.liverBands` (gris por banda) y `display.shadow.umbraShiftMm` (fin de la umbra a −40 dB respecto al
hígado en la transmisión de la pasada A, sin ruido, mediana de las líneas del núcleo cada 1 mm; mirada 0
menos compuesto; NaN si la mirada 0 no sale de −40 dB antes de 40 mm).

Objetivos con GPU (compuesto encendido, apnea, por banda de `DEPTH_BANDS_MM`; hoy fallan porque el
compuesto no existía; los fija este documento antes de medir y los verifica quien corre el banco):

| #   | Métrica                                                                         | Umbral                                                                                                                                                                                                                                                        | Hoy (una mirada) | Predicción                                                                                      |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------- |
| G1  | SNR de la envolvente compuesta (bandas con ≥ 5 parches)                         | 1,7–3,0 en 20–60 y 140–180 mm; 1,6–3,0 en 60–140 mm (con la textura del hígado, decisión 89; antes 2,1 y 2,0); SNRc/SNR0 a ± 10 % de √N_eff medido                                                                                                            | 1,87–1,97        | 2,4–3,1 (a 20 mm, 3,10 por el artefacto de la mezcla de planos; con el N_eff de la ley, ≈ 2,95) |
| G2  | Fracción oscura                                                                 | ≤ 0,035                                                                                                                                                                                                                                                       | 0,063–0,071      | 0,003–0,012                                                                                     |
| G3  | Índice de grietas                                                               | ≤ 0,2 (decisión 89; antes ≤ 0,04)                                                                                                                                                                                                                             | 0,055–0,094      | 0,00–0,02                                                                                       |
| G4  | Desviación del gris del hígado puro por banda (≥ 1000 px)                       | 12,5–17,5 con la textura del hígado (decisión 89; antes 10,5–14,0); mediana del gris 90–110; θ se calibró en 6–8° para una mediana de 12–13 con el moteado difuso (absorbe el exceso de N_eff de la mezcla de planos: el θ calibrado no es una medida física) | 15,1–16,7        | 11–12,7                                                                                         |
| G5  | ρ(0,±) frente a la ley con la σ medida; N_eff                                   | ρ − ley en [−0,13; −0,03] (la predicción del gemelo de tres planos, −0,05 a −0,11, ± 0,02: la GPU hace la misma mezcla); N_eff entre la ley y +15 %                                                                                                           | —                | ρ 0,23 / 0,42 / 0,65 / 0,35; N_eff +4–12 % sobre la ley                                         |
| G6  | Costura: SNR con 2 miradas / con 3 en la misma banda (parches 8 × 48)           | 0,80–0,95; NaN con < 5 parches; al menos una vista finita                                                                                                                                                                                                     | 1,0              | 0,86–0,92 (diseño)                                                                              |
| G7  | Acortamiento de la umbra costal, compuesto frente a mirada 0 (flanco y renal)   | 1,5–8 mm                                                                                                                                                                                                                                                      | 0                | ≈ 2,8 mm (≈ 4,5 a ±8°)                                                                          |
| G8  | Paridad de A2/A dirigidos con `steeredPrefixDb` y `steeredApertureTransmission` | ≤ 0,01 dB (`transmissionParity({ compound: true, look })`, sin las muestras en empate de redondeo: ±10⁻⁴ líneas, ≤ 1 %)                                                                                                                                       | —                | empates 0,04–0,31 % (rejillas de CPU)                                                           |

Deben seguir pasando:

| #   | Condición                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | Grano lateral ÷ PSF 0,8–1,4 por banda con ≥ 5 parches con el compuesto (decisión 89: el pedestal de la densidad de dispersores agranda el grano medido, 1,19–1,22 con GPU; antes 1,25); y grano compuesto/mirada 0 0,9–1,15 (antes 1,1; lateral y axial): separa la composición de un suavizado, que agranda el grano (el gemelo da 0,92 a 90 mm con ±7° y 0,90 con ±8°: cerca del suelo; con la textura, 1,03–1,10, y el suavizado 1,31–1,59). |
| K2  | Grano axial 0,5–1,0 mm (decisión 89; antes 0,9).                                                                                                                                                                                                                                                                                                                                                                                                |
| K3  | Lóbulos secundarios ≤ 0,15.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| K4  | Pendiente en profundidad 0 ± 0,3 dB/cm.                                                                                                                                                                                                                                                                                                                                                                                                         |
| K5  | Por mirada (`compound.bands[].perLook`): SNR 1,45–1,9 (decisión 89; antes 1,75–2,1) y media a ± 3 % de la mirada 0 (la e2e admite ± 5 %).                                                                                                                                                                                                                                                                                                       |
| K6  | Núcleo de la sombra costal ≥ 20 dB bajo el hígado con el compuesto (hoy 22,6–23,4).                                                                                                                                                                                                                                                                                                                                                             |
| K8  | Rayo único de la mirada 0 ≤ 0,01 dB frente a la CPU; \|color − PW\| < 1 dB en la puerta renal.                                                                                                                                                                                                                                                                                                                                                  |
| K9  | Color en la vista de la decisión 53: sangre ≥ 85 % e hígado ≤ 0,3 % (hoy 91 % y 0,07 %).                                                                                                                                                                                                                                                                                                                                                        |
| K10 | Guardas de una mirada con `compound: false` (SNR 1,5–2,1 y 1,45–1,9, oscuros 0,05–0,11 y grietas < 0,25 desde la decisión 89; antes 1,6–2,25, 1,75–2,1, 0,05–0,09 y < 0,12; `speckleCrossfade` ± 15 %, `speckleMotion` ≥ 0,8 / ≥ 0,7 / < 0,3 / ≥ 0,9); la mirada 0 sigue el código de hoy (θ = 0) y K la pasa bit a bit.                                                                                                                        |
| K11 | `msPerFrame` ≤ 13,5 ms en las 8 escenas, con el color apagado y encendido, 3 corridas con el runner inactivo; ≥ 30 cps a densidad 2.                                                                                                                                                                                                                                                                                                            |
| K12 | Gemelos de las decisiones 55 y 56 sin cambios.                                                                                                                                                                                                                                                                                                                                                                                                  |

El criterio histórico K7 de la decisión 58 pedía correlación ≥ 0,97 entre cuadros consecutivos y modulación de
periodo 3 ≤ 0,2 dB en escena quieta. Su gancho se retiró del banco en la decisión 453.

Notas de K11 (coste): se mide también por pasada, con `frameCostMs(30, { repeatPass, repeatCount: 2 })`
intercalando `main` y la rama bajo la misma carga, con el compuesto apagado y encendido. La primera versión
de la decisión 58 (la rama dirigida compilada en el programa de la mirada 0 de A2, A y B, detrás de
`uSteer.x != 0`) hacía costar a B 4,5–4,9 ms por repetición frente a 2,6–2,9 en `main` aun con el
compuesto apagado (M4, carga ≈ 22; el cuadro, 10,5–10,7 ms frente a 8,8–9,3). Ahora la mirada 0 usa el
programa de `main` byte a byte y las dirigidas el suyo: con el compuesto apagado, A2, A y B deben costar
lo de `main` dentro del ruido de la medida (las corridas de `main` ya se separan 0,3 ms) y el cuadro solo
suma K; con él encendido, el coste de B es la media de su programa de la mirada 0 (un cuadro de cada tres)
y el dirigido (dos de cada tres).

Informativas: borde de la sombra 10–90 % en ±20 líneas, refuerzo tras los vasos, ρ(−,+) (aliasing de línea,
`speckle-line-aliasing`), rosario del banco de interfaces (se espera × 0,65–0,85) y luz vascular (no se
puntúa aquí). La e2e «composición espacial» comprueba con SwiftShader G1–G4, K1, K5, la razón de grano, G8
y que `readEnvelope()` lanza si la mirada 0 no es la del último cuadro.

### Contorno de la cápsula (PR 0 de las decisiones 60 y 64): métricas solo informadas

La crítica visual del 24-09 señaló tres defectos del contorno del hígado: (a) la cápsula se corta (a
mitad del hígado en la subxifoidea, a los dos lados en el flanco) y es invisible a más de ~35°; (b) la
línea es uniforme, «dibujada»; (c) pliegues y muescas. Las métricas que lo miden llegan antes que los
cambios de imagen (decisión 60: contacto suave del hígado con la pared y la cúpula; 64: lámina difusa de
la cápsula) y **no son puertas**: se informan en el bloque `contour` de cada escena del banco (la pose de
partida, la de las capturas) y en `contourSweep` con `--sweep` (`contourStats`).

| Métrica                                     | Definición                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contraste (`contrastGrey`)                  | Por tramo, mediana de (gris de la cresta − gris mediano del hígado de referencia) de cada línea. Depende de la curva de grises: con la pendiente gris/dB a ±10 % varía ±10 %.                                                                                                                                                                                                                                                  |
| CVc                                         | DE de (cresta − mediana de las crestas a ±3 líneas de la misma pared) / contraste. Numerador y denominador escalan igual con la pendiente gris/dB: la métrica para comparar con referencias de curva desconocida (en la curva del simulador, < 3 % con el rango a ±10 %). NaN con < 10 desviaciones (`cvcLines`).                                                                                                              |
| σ_L (`sigmaLDb`)                            | DE de [mediana del pico de envolvente en 7 líneas − mediana en 41], en las líneas con sus 41 vecinas en el tramo (≥ 10): la variación a escala de centímetros, lo «dibujado». Frágil entre semillas: se promedia sobre ≥ 8 realizaciones (gemelo) o poses.                                                                                                                                                                     |
| Extremos bruscos (`capsuleEnds`)            | Veces que la mediana de 3 líneas de una pared de la cápsula cae ≥ 10 dB (nivel mostrado) en ≤ 1 mm de pared (paso lateral) desde ≥ +6 dB, en los dos sentidos, **con los cambios de dueño incluidos** (la cara pasa al diafragma o a la grasa y la cápsula deja de dibujarla). La caída que arranca a ≤ 1 mm de donde aterrizó otra es el mismo corte (la escalera de la PSF). NaN sin medianas evaluadas (`capsuleEndLines`). |
| Salto de incidencia (`incidenceJumpMaxDeg`) | Máximo (y p99, `incidenceJumpP99Deg`) de \|Δincidencia\| entre líneas contiguas de una misma pared de la cápsula. Es geometría de la CPU (la normal de `faceSdf`): una arista del SDF lo dispara. Con > 100 pares, una arista sola queda por encima del p99: la puerta es el máximo.                                                                                                                                           |

`GATED_FACE_BINS` no cambia: la 64 añadirá la cápsula a 20–40° y a 40–60° (esta, solo en las vistas con
≥ 10 registros). El plan de la 60 convierte en puertas `capsuleEnds` = 0 en las cuatro vistas de las
capturas y el salto de incidencia ≤ 3° (el máximo), pero `capsuleEnds` y el p99 del salto, tal como están
definidos, ven poco hoy:

- **`capsuleEnds` con 1 mm casi no ve un corte.** En el gemelo (8 semillas por escena, `bench` del gemelo
  con la misma regla) un pliegue de 10° a 50° da 0 extremos de 8, uno de 32° a 58°, 1 de 8: la PSF lateral
  (FWHM ~1,5–2 mm a 45 mm) reparte el corte en 3–4 líneas y ninguna mediana de 3 cae 10 dB en 1 mm. Con 2
  mm los ve (7 y 5 de 8), pero la espiral de 30° sin pliegue da 4 de 8 y la de 45°, 1: la fluctuación de
  Rice de una cápsula a ~8 dB cae lo mismo. En la imagen no separa el corte del moteado; los extremos se
  miden en el contorno en CPU (`liverContour.test.ts`, abajo), con el nivel previsto del eco.
- **El p99 del salto no ve una arista sola** con más de 100 pares: la subxifoidea de la congestión da p99
  2,5° con un salto de 29,4°, y la del sano, con dos aristas (29,8° y 24,4°) en 115 pares, da de p99 la
  segunda: si la 60 quitara solo una, bajaría a 1,0°. El máximo las ve.

**Registros de la cápsula por tramo** (réplica en CPU del barrido de cinco poses; `design-contour`,
diffuse-first `run5`). El tramo de 40–60° solo llega a 10 registros en cinco escenas y el de 60–80° en
ninguna:

| Escena                  | 0–20° | 20–40° | 40–60° | 60–80° |
| ----------------------- | ----- | ------ | ------ | ------ |
| Sano, subxifoidea       | 313   | 238    | 17     | 8      |
| Sano, intercostal       | 103   | 151    | 9      | 0      |
| Sano, flanco            | 137   | 161    | 6      | 0      |
| Sano, renal             | 0     | 0      | 0      | 0      |
| Congestión, subxifoidea | 390   | 271    | 12     | 8      |
| Congestión, intercostal | 172   | 171    | 15     | 0      |
| Congestión, flanco      | 141   | 208    | 11     | 0      |
| Congestión, renal       | 0     | 6      | 10     | 0      |

**Hoy, medido en CPU (árbol de `eabd2aa`):**

- Salto de incidencia de la cápsula (pose de partida, p99 / máximo): sano, subxifoidea 24,4° / 29,8°
  (la arista pared|unión de los lóbulos: de ~33° a ~58° entre dos líneas); intercostal 20,5° / 20,5°;
  flanco 0,7° / 0,7°; congestión, subxifoidea 2,5° / 29,4° (136 pares: el salto único queda por encima del
  p99). `fidelityScene.test.ts` exige el máximo ≤ 3° en la subxifoidea con `it.fails`.
- Contorno del hígado en el plano (`src/validation/support/liverContour.ts`: marching squares de
  `faceSdf('liverSurface')` a 0,25 mm, normales de `faceGradient`, nivel previsto con el lóbulo de la 57):
  11 aristas 3D en las cuatro vistas de las capturas (4, 1, 3 y 3), todas del min duro (un lado es la
  pared o la cúpula); 9 extremos de la cápsula visible, 3 bruscos, más 5 cambios de dueño; fundido de 15 a
  6 dB de 0, 3, 4, 5,5, 12, 18, 20,5, 25 y 52 mm; cápsula visible el 44 % de 998 mm. En 56 poses (2 casos
  × 4 vistas × 7 desvíos): 102 aristas fuera de la fisura (y 17 de la fisura), 48 de 117 extremos bruscos
  y 67 cambios de dueño. Tramos rectos, solo informados: 601 mm con flecha ≤ 0,25 mm (1 px de la rejilla)
  y 833 mm con ≤ 0,5 mm; con 0,1 mm (0,4 px) la recta mide ruido de la isolínea y no se usa.
- Gemelo B→C→D de la cápsula (`capsuleTwin.test.ts`, 8 semillas): con la espiral de incidencia
  constante, cociente / huecos / huecos de la traza entre líneas a 0° 1,86 / 0,00 / 0,00; 40° 1,19 / 0,62
  / 0,70; 50° 1,17 / 0,69 / 0,79; 60° 1,16 / 0,71 / 0,81; 70° 1,17 / 0,69 / 0,82; el nivel cae 14,3 dB de
  0° a 50°. En la escena del repositorio: 0–20° 1,81 sin huecos, rosario 0,200 (sin compuesto), σ_L 1,30 dB
  (0,90–1,54 por semilla); 20–40° 1,38 / 0,24; 40–60° 1,19 / 0,66. Pliegue de 10° a 50°: el lado de 50° se
  ve en el 34 % de las líneas, con huecos en el 75 % de la traza. Morison con la banda de cápsula hepática
  junto a la grasa: 2,17 a 0–20° con `T_CAPSULE` 1,3 y con 1,0 (la banda no mueve su pico).

El banco con GPU de la línea base de estas métricas (contraste, CVc, σ_L, extremos bruscos) está
pendiente de una corrida con la máquina libre.

**Referencias reales, solo informadas.** Medidas a mano por roughness-first (`design-contour`, `run6` y
`run7`) con la misma métrica en los dos lados: contraste en gris frente al hígado a 3–8 mm (el banco,
3–10 mm) y CVc con las crestas vecinas a ±3 muestras cada ~0,7 mm (el paso de línea del banco a 30–60
mm).

| Referencia                                                              | 0–20°           | 20–40°          | 40–60°         | 60–80°         |
| ----------------------------------------------------------------------- | --------------- | --------------- | -------------- | -------------- |
| Morison, Siemens 3,5C40H con armónica, 13 cm (Wikimedia)                | 95 / 0,08 (15)  | 95 / 0,14 (31)  | 78 / 0,20 (16) | —              |
| Hígado y riñón, Toshiba Aplio 500 (6C1), 70 dB, reducción y composición | 137 / 0,03 (43) | 110 / 0,10 (16) | 72 / 0,19 (31) | 65 / 0,21 (19) |

Contraste en grises / CVc (registros). Salvedades: son la interfaz hepatorrenal (Morison), no la
cápsula de Glisson bajo la pared; las imágenes están procesadas (armónica, composición, reducción de
moteado) y la curva de grises del equipo es desconocida; la cresta se trazó a mano y la incidencia sale
de un ápice estimado (±5–10°). Por eso no son puertas; el CVc no tiene techo (premiaría suavizar la
línea, antipatrón §23 de la guía), y el rosario no se compara con ellas: el de la referencia necesita un
rango dinámico supuesto (dominios distintos). Falta una referencia de la cápsula de Glisson (3–5
capturas); la modulación de R_ef (decisión 65) se hizo sin ella, con la física de dos escalas y las de Morison.

### Modulación de R_ef de las caras (decisión 65): facetas, χ(0) y componente difusa

La especular de cada cara que sale de `classify` es la de una faceta de normal inclinada por un campo anclado
(σ_t = max(tan 5°, 0,5·s), célula de 3 mm) con su lóbulo propio y la rugosidad fina de frente, χ(0); en media por
muestra es el lóbulo del conjunto de la decisión 57. Se suma la componente difusa (Lambert, sobre el fasor del
moteado), y la cara interna de la pared con grasa detrás baja a una fascia. El gemelo 2D (`interfaceTwin.test.ts`, sin
compuesto, con la PSF de la decisión 84) da a 0–20° VSH 1,54, VCI 1,60–1,71 y Morison 2,0–2,1 (M1–M3 sin cambios) y
fija lo que cambia: con cuatro semillas la cápsula cae 10,5 dB de 0–20° a 20–40° y se rompe (huecos 0,34), frente a
9,4 dB y 0,25 con el eco de la 57 y la misma tabla, y en la cápsula en espiral el CV de la traza entre líneas es
0,16 / 0,27 / 0,48 a 0° / 10° / 20° (con el eco de la 57, 0,09 / 0,12 / 0,22). El gemelo de la pared
(`wallTwin.test.ts`) mantiene sus metas con la difusa (líneas a +4,6–8,4 dB, cortical +17,8 dB, sin picos saturados)
y, en la ventana renal, la cara interna de la pared con grasa detrás deja de ser una línea (−0,4 → −6,4 dB sobre el
tejido de alrededor, 91 líneas) mientras la de contra el hígado sigue (2,7 → 2,1 dB, 65 líneas).

Banco con GPU (M4, armónica y compuesto, `--sweep`, 26-09-2026), antes (`main` d1f3600, con la PSF de la decisión 84)
→ después; cociente (registros), huecos h y rosario r:

| Escena                  | VCI 0–20°                                     | Peritoneo 0–20°           | Peritoneo 20–40° | Morison 0–20°             | Morison 20–40° | Morison CVc 0–20° / 20–40° |
| ----------------------- | --------------------------------------------- | ------------------------- | ---------------- | ------------------------- | -------------- | -------------------------- |
| Sano, subxifoidea       | 1,39 (107) h 0,04 r 0,15 → 1,30 h 0,38 r 0,27 | 1,85 r 0,12 → 1,95 r 0,12 | —                | —                         | —              | —                          |
| Sano, intercostal       | —                                             | 1,79 r 0,13 → 1,83 r 0,16 | 1,84 → 1,49      | —                         | —              | —                          |
| Sano, flanco            | 1,40 (51) h 0,20 r 0,15 → 1,36 h 0,36 r 0,18  | 1,84 → 1,89               | 1,69 → 1,50      | 2,28 r 0,14 → 2,08 r 0,23 | 1,89 → 1,62    | 0,01 / 0,04 → 0,09 / 0,13  |
| Sano, renal             | 1,41 (9) h 0,11 r 0,20 → 1,52 h 0 r 0,28      | —                         | 1,53 → 1,33      | 2,32 r 0,11 → 2,13 r 0,14 | 2,02 → 1,45    | 0,01 / 0,03 → 0,04 / 0,16  |
| Congestión, subxifoidea | 1,57 r 0,12 → 1,58 h 0,04 r 0,14              | 1,82 → 1,91               | —                | —                         | —              | —                          |
| Congestión, intercostal | 1,72 r 0,10 → 1,75 r 0,14                     | 1,81 → 1,88               | 1,84 → 1,59      | —                         | —              | —                          |
| Congestión, flanco      | 1,57 h 0,11 r 0,16 → 1,54 h 0,17 r 0,22       | 1,84 → 1,88               | 1,63 → 1,51      | 2,19 r 0,11 → 2,01 r 0,35 | 1,96 → 1,64    | 0,01 / 0,06 → 0,14 / 0,12  |
| Congestión, renal       | 1,54 h 0,03 r 0,23 → 1,48 h 0,17 r 0,25       | 1,73 → 1,81               | 1,55 → 1,39      | 2,25 r 0,14 → 2,09 r 0,16 | 1,99 → 1,54    | 0,01 / 0,04 → 0,03 / 0,16  |

Referencias reales: pared 1,36–2,1, rosario 0,23–0,38, Morison en [1,6; 2,2] y CVc 0,03–0,08 (0–20°) y 0,10–0,14
(20–40°). Morison vuelve a su banda (con la PSF de la 84 estaba en 2,19–2,32). El peritoneo a 20–40° de la renal es el
de las líneas contra el hígado (la métrica pide la cápsula debajo; las de grasa con grasa no entran). La VCI del sano
en la subxifoidea queda bajo 1,36 y la del flanco en el borde: su mediana cuenta ahora los tramos sin eco entre los
brillantes (36–38 % de huecos), como en las VCI reales del juez, y la PSF suma las facetas en amplitud (la imagen sigue
su amplitud media, 0,4–1,6 dB bajo el lóbulo a 10–20° si las promediara del todo). Sin cambios: VSH a 40–60°
1,06–1,15, porta a 20–40° 1,26–1,35, el hígado (gris 86–95, desviación 9–14, SNR) y las líneas de la pared (5–6 dentro,
sin picos saturados; la renal, +13,4–13,6 → +10,7–11,3 dB). El contraste de Morison a 40–60° frente al de 0–20° sube
de 0,23–0,27 a 0,31–0,35 (referencias 0,53–0,82: allí manda su banda de grasa).

### Pleura parietal y cortina pulmonar (decisión 61): métricas informadas y referencias

El banco añade el bloque `pleura` en las vistas intercostal y flanco (`pleuraStats`, `curtainEdgeFit` y
`slidingCorrelation` de `src/app/fidelity.ts`; gancho `pleura`): se mide en apnea espiratoria y en apnea
inspiratoria (la cortina baja 30 mm) y se imprime en las líneas «cortina esp» y «cortina insp». Las líneas de
la cortina son las de `curtainLines` (el gemelo de A0 h2 y de la fracción de aire f de la pasada B); las de
«cortina entera» tienen f ≥ 0,99 y ninguna costilla antes de la pleura. Las métricas se **informan**: no hay
puerta en el banco; el responsable las compara con la especificación y con las capturas antes de integrar.
El juicio visual frente a las referencias (Lee 2017, J Med Ultrasound 25:101, figs. 1B y 5; PMC10132878
fig. 2A) es del dueño.

| Métrica                                              | Definición                                                                                                                                                                                                   | Objetivo (especificación §4)                              | Gemelo B → C → D (`pleuraTwin.test.ts`)                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `pleuraSaturatedMm`, `pleuraPeakGrey`                | Línea pleural en las líneas de cortina entera a ≤ 15° de incidencia: ancho con gris ≥ 250 en D ± 3 mm (mediana) y gris pico.                                                                                 | Saturada ≥ 0,8 mm a 0–15°                                 | 1,26–1,34 mm (1,24–1,30 antes de la decisión 62); pico +49,6 dB (0°), +43 (15°), +21 (30°) |
| `hazeGrey`, `hazeRatio`, `hazeGreyDeep`              | Mediana del gris en [D + 2, 2D − 2] (cortina entera, ≤ 25°), cociente con la mediana del hígado puro fuera de la cortina (`liverP50`), y la del intervalo [2D + 2, 3D − 2].                                  | 0,35–0,9 × el hígado (hoy ≈ 0), más oscura en profundidad | 65 de gris (0,65); 37 en el intervalo siguiente (68 y 38 antes de la decisión 62)          |
| `aLine2ProminenceDb`, `aLine2PeakDb`, `aLine3PeakDb` | Envolvente con la compensación nominal: pico en 2D − 1,5…2D + 1 frente a la mediana de la neblina a ±(0,15–0,4)·D; picos de las réplicas 2 y 3.                                                              | k = 2 ≥ +3 dB sobre la neblina; k = 3 más débil que k = 2 | +44,7 dB; picos +29 y +9 dB sobre el hígado (+43,8, +28 y +8)                              |
| `hazeAnisotropy` (`haze`)                            | FWHM lateral / axial de la autocovarianza de la envolvente en [D + 2, 2D − 2], parches del banco (48 × 16).                                                                                                  | ≥ 2,5                                                     | 2,61 / 0,74 mm = 3,52 (2,57 antes de la decisión 62)                                       |
| `edge.width1090Mm`, `edge.width1090ImageMm`          | Φ ajustada al nivel medio de [2D + 3, 2D + 20] frente a la z del cruce de la pleura (y a lo largo de la pleura en la imagen), entre las mesetas f < 0,02 y f > 0,98.                                         | 5–15 mm                                                   | 10,5 mm (σ analítico de la intercostal 4,05 mm: 10,4 mm)                                   |
| `edgeMotionMm`                                       | Distancia entre los centros del borde (z) en fin de espiración y fin de inspiración.                                                                                                                         | ≥ 10 mm                                                   | 30 mm con las apneas (10 mm con la respiración tranquila)                                  |
| `sliding.subPleural`, `sliding.wall`                 | Correlación de Pearson entre dos cuadros de una mirada (el pulmón baja `SLIDING_MM` = 2 mm con la respiración tranquila) de la banda de 2–6 mm bajo la pleura y de la de 2–6 mm sobre ella (cortina entera). | Bajo la pleura < 0,8; la pared ≥ 0,9                      | 0,70 con 2 mm (0,61 antes de la decisión 62 y con el deslizamiento solo); la pared 1,000   |
| `msPerFrame`, `msPerFrameInspiration`                | Coste del cuadro en la pose de partida en apnea espiratoria y en apnea inspiratoria (la cortina tapa buena parte del sector).                                                                                | ≤ +0,5 ms frente a la base (misma máquina y carga)        | —                                                                                          |

Con el compuesto encendido, bajo la pleura de la cortina entera la imagen es la de la mirada 0 (K pesa las
dirigidas 1 − fAir: `compound-off-under-curtain`); con SwiftShader el bloque `pleura` da allí las mismas
cifras con y sin compuesto (neblina 61, línea A 2 +43,1 dB, anisotropía 2,87; antes, línea A 3 a +2,5 dB en
lugar de +8,7). Además deben seguir igual fuera de la cortina el banco del hígado (± 0,01), el de interfaces y el Doppler
(decisiones 52–58). El hígado puro del banco y la guarda de Rayleigh dejan fuera, bajo la pleura, las líneas
con f ≥ 0,01 (`CURTAIN_LIVER_MAX_AIR`): en la intercostal en espiración la guarda pasa de 276 a 105
parches en la CPU (antes medía también el «hígado» de detrás de la cortina, que la imagen no mostraba). Qué
mirar en las capturas (intercostal y una pose de cortina en fin de inspiración y de espiración): la línea
pleural continua y la más brillante, la neblina gris con bandas (las capas de la pared en espejo) y líneas A
que siguen la curvatura de la sonda y se apagan, el borde oblicuo y blando de ~1 cm con el hígado a medias, y
el centelleo de la neblina con la respiración con la pared quieta. Palancas dentro de sus rangos: R_t 0,2–0,5
(líneas A y copias directas), σz de la pleura 0,04–0,07 mm (línea pleural y cada rebote), el nivel del
deslizamiento −8 a −12 dB y su caída 10–20 mm, y σ_taper 3–5 mm (anchura del borde).

**Con la pared de la decisión 62.** Las copias de la pared que suma la serie llevan sus capas (la textura de
septos y estrías y el eco de cara plana de sus caras, `wallFaceEchoFlat`, por `WALL_COPY_FACE_GAIN` 0,35
[0,25–0,5]): la neblina tiene las bandas horizontales tenues de las referencias (Lee 2017, fig. 5B), +2–4 dB
sobre la de entre ellas. Con las caras a pleno (1) la imagen bajo la pleura era un peine de arcos brillantes y
el deslizamiento se perdía (la banda de 2–6 mm correlacionaba 0,89; en el rango de la ganancia, 0,66–0,75). El
gemelo (`pleuraTwin.ts`, con las capas planas y sus caras, sin la textura) da las cifras de la tabla. La vista
intercostal de partida va a lo largo del 8.º espacio en la línea axilar media, sin costillas en el sector
(decisión 62): la cortina entra por el lado craneal (en espiración, su borde blando desde la línea ~88 de 192 y
media cortina desde la ~157), y en inspiración profunda la cortina entera ocupa 84 líneas (27 casi normales a la
pleura): el ajuste del borde sale en inspiración y `edgeMotionMm` se mide en el flanco. Enmienda de la 61: el
pulmón del receso que una línea alcanza a más de un segmento grueso de su pleura registrada (una línea que roza
el borde de la cortina) es el espejo del diafragma, no la cortina.

### Pared torácica y abdominal (decisión 62): métricas, predicción del gemelo y metas con GPU

`fidelityStats` añade `display.wall` (`WallStats`, `app/fidelity.ts`), que `npm run fidelity` escribe por
escena y resume en una línea «pared: …»:

- **Perfil y líneas brillantes.** En las líneas cuya incidencia sobre la piel es < 25° (`WALL_NORMAL_DEG`) se
  toman las 17 más normales (`WALL_PROFILE_LINES`); el perfil es la mediana entre ellas de la envolvente
  compensada con la atenuación nominal del hígado (la de `envelopeLine`), en dB sobre su mediana en el hígado
  despejado, cada 0,1 mm de profundidad bajo la piel (d = −`torsoDepth`, así una capa está a la misma d en
  líneas oblicuas). `brightLines` cuenta los tramos ≥ 6 dB sobre la mediana del perfil en ±4 mm, fundidos si
  los separan < 1 mm: `lines` (piel → peritoneo + 1 mm) y `linesInside` (0,5 mm → peritoneo − 1 mm, sin la
  piel con el transitorio ni la cápsula de debajo). Un moteado de Rayleigh supera 6 dB sobre su mediana en el
  6 % de las muestras: por eso el perfil es una mediana lateral, y una línea es continua a lo ancho.
- **Capas** (en las líneas a < 15° de la normal a la piel, `WALL_LAYER_DEG`, y solo con las muestras a ≥ 1 mm
  de toda cara de la pared, `WALL_INTERIOR_MM`): `fatGray` y `muscleGray`, el gris mediano del interior de
  los lóbulos (grasa subcutánea con peso de septo < 0,05, `fatSeptum`) y del músculo entre estrías
  (`muscleStriation` < 0,05), y su cociente con el gris mediano del hígado; `septumDb` y `striationDb`, la
  mediana de la envolvente en los septos y las estrías de frente (peso > 0,7 y brillo de orientación > 0,7)
  sobre la mediana de su capa. Lejos de las caras también los septos y las estrías: con la falda axial de
  los ecos de las fascias, el gemelo sin textura daba 2,1–2,8 dB de «septos» y hasta 4,7 dB de «estrías»; a
  ≥ 1 mm, ≤ +1 dB (`wallTwin.test.ts`). La geometría de la textura sale de su gemelo de CPU
  (`wallTexture.ts`): los septos y las estrías están en el mismo sitio del material en la GPU.
- **Cortical costal.** En cada línea con hueso en los primeros peritoneo + 8 mm, el pico de la envolvente
  compensada en [hueso − 1,5; hueso + 0,5] mm sobre el hígado (dB); `ribPeakDb` es la mediana de las
  líneas (`ribLines`).
- **Nivel de las líneas** (capturas con GPU, 25-09-2026: con las caras de σz 0,05 las fascias y el peritoneo
  eran líneas blancas, uniformes y saturadas, tan brillantes como la pleura y la cortical). En cada línea de la
  pared hallada en el perfil (0,5 mm → peritoneo − 1 mm) y cada línea del haz a < 25° de la normal a la piel,
  el pico de la envolvente compensada a ±0,6 mm de esa capa (desde la decisión 88, de la cara de la pared más cercana a
  ±2,5 mm de su profundidad en el perfil: el relieve aparta las caras de la mediana; sin hueso delante):
  `lineLevelDb`, su mediana sobre el hígado; `lineSaturated`, la fracción de esos picos con gris ≥ 250 en la
  imagen; y `lineCv`, la mediana por línea de la pared del coeficiente de variación del pico (lineal) a lo
  largo de ella (con ≥ 5 líneas del haz).

El gemelo de la imagen (`src/validation/wallTwin.test.ts`: A → B → C → D de la mirada 0 sobre la anatomía
real con las funciones de producción) y el mismo código del banco sobre su envolvente en las poses de partida
(la imagen con la cadena de grises de la aplicación) dan, antes → después: subxifoidea 4 líneas dentro, grasa
0,57 del hígado, septos +5,0 dB, estrías +9,7; intercostal (a lo largo del 8.º espacio, sin costillas) 6, 0,47,
+10,4, +8,6; flanco 5, 0,53, +7,0, +4,4 y cortical +19,3 dB (67 líneas; la pose inclina la sonda 11°); renal 7
líneas dentro, sin líneas a < 15° para las capas (antes: 0–1 líneas, grasa 0,80–0,86, septos y estrías ≈ 0,
cortical −3 dB). Las líneas, +8–36 dB sobre la mediana local de su capa; a incidencia normal su pico queda a
+8,1 / +9,2 / +6,4 / +13,7 dB del hígado (subxifoidea, intercostal, flanco, renal), con 0 / 0 / 0 / 0,2 % de
picos saturados y un CV a lo largo de 63 / 64 / 73 / 55 % (con σz 0,05, +15–29 dB). Sin textura, septos y
estrías del banco quedan en −2,5/+1,0 dB. La línea del peritoneo y la cápsula (`peritoneum`, 0–20°): 1,82–1,83
(la cápsula sola ≥ 1,4, como antes; sin las dos caras, < 1,3). SwiftShader (mirada 0, apnea espiratoria): las
líneas a +6,6 dB en el flanco, +8,1–11,3 en la subxifoidea, sin picos saturados, CV 75–87 % en el flanco; septos
+7,6–8,9 y la cortical +18,4 dB en el flanco.

Metas con GPU (mirada 0, apnea, las vistas de partida; hoy fallan porque la pared no tenía caras ni
textura; las fija este documento antes de medir y las verifica quien corre el banco):

| #   | Métrica                                                                     | Meta                                                                                             | Hoy (gemelo) | Predicción (banco sobre el gemelo)           |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------ | -------------------------------------------- |
| W1  | `linesInside` (subxifoidea, intercostal, flanco)                            | ≥ 3                                                                                              | 0–1          | 4–7                                          |
| W2  | `fatToLiver` (interior de los lóbulos; subxifoidea, intercostal, flanco)    | ≤ 0,72 (≤ 0,60 hasta la decisión 308)                                                            | 0,80–0,86    | 0,47–0,57                                    |
| W3  | `septumDb` y `striationDb` (las mismas vistas)                              | ≥ 3,5 dB (1,5×)                                                                                  | ≈ 0          | +5,0–10,4 y +4,4–9,7                         |
| W4  | `ribPeakDb` (flanco, renal si hay hueso)                                    | ≥ +15 dB                                                                                         | −3           | +19,3 (flanco)                               |
| W7  | `lineLevelDb`, `lineSaturated`, `lineCv` (las cuatro vistas)                | +6 a +14 dB sobre el hígado, ≤ 3,5 % saturadas (decisión 308), CV ≥ 0,3; ≥ 6 dB bajo `ribPeakDb` | —            | +6,4–13,7 dB, 0–0,2 %, 55–73 %               |
| W5  | Guardas: hígado p50, SNR y bancos de las decisiones 52–58 lejos de la pared | p50 99–103 (+0,1–0,6 dB por la grasa preperitoneal), SNR ± 0,01, interfaces sin cambios          | —            | sin cambios bajo la pared (gemelo bit a bit) |
| W6  | `msPerFrame`                                                                | ≤ línea base + 0,6 ms                                                                            | —            | +0,3–0,5 ms estimados                        |

Palancas de calibración si W1–W4 o W7 fallan con GPU: el nivel de las líneas es la rugosidad efectiva σz de las
caras de la pared (0,075 mm; de 0,05 a 0,10, de +15–29 dB al nivel del hígado) y su s; su variación a lo largo,
la amplitud y la escala de `wallFaceGain` (`WALL_TEXTURE.faceVariation`, 4 mm); el gris de los lóbulos, la
retrodispersión de la grasa (0,08) y la de los septos (1,6; baja también su contraste); las estrías, su
retrodispersión (3,0). La línea del peritoneo y la cápsula del banco de interfaces (`peritoneum` 0–20°) debe
quedar en el rango de la cápsula de la decisión 57 (1,3–2,1; e2e ≥ 1,4 y ≤ 2,4); su palanca es la σz y la s
del peritoneo (0,08 y 0,4). Qué mirar en las capturas: las líneas de la pared gris-blancas con tramos, más
tenues que la pleura y la cortical; cada costilla, un arco anterior con su sombra (sin anillo: la cara
posterior no da eco); los cartílagos del reborde en la subxifoidea, óvalos hipoecoicos con un borde tenue.
La e2e «pared (decisión 62)» comprueba con SwiftShader W1–W4 y W7 con margen (≥ 3 líneas dentro, grasa < 0,75,
septos y estrías > 2 dB, líneas ≤ 16 dB y ≤ 2 % saturadas, cortical ≥ 12 dB en el flanco) y que las caras de la pared y de las costillas tienen
en la GPU la misma cara, normal (p05 de |n·∇| > 0,98) y norma del gradiente (p95 del error < 1 %) que en TS
(`wallNormals`). Juicio visual: el dueño, frente a las referencias de la decisión 62.

### Compresión de la sonda (decisión 63): qué cambia en el banco

El tejido bajo la huella está comprimido (`anatomy/compression.ts`) y la sonda, hundida a lo largo de su eje lo que
haga falta para que apoye toda la cara (con un tope de presión): el marco del simulador es el efectivo, así que las
escenas de las poses de partida ven lo hondo 15–20 mm menos profundo que antes (la VCI del flanco, de 127 a 112,5 mm
por la línea central). El banco de la pared mide la incidencia «sobre la piel» (`WALL_NORMAL_DEG`, `WALL_LAYER_DEG`)
y la de la pleura de la cortina con la normal del MUNDO (la material por la jacobiana, `warpNormal`), así que bajo
las líneas que apoyan casi todas cuentan como normales y las capas están a su profundidad de siempre bajo la cara;
la orientación de los septos y las estrías, igual. Las líneas acopladas (`MIN_COUPLING`) son las del contacto
conseguido (`probe/contact.ts`): toda la cara en el flanco y el renal, ±21,5° en la intercostal (122 de 192) y
−34…+18° en la subxifoidea basculada (148). Gemelo (CPU, `compression.test.ts`), bajo las líneas acopladas: la cara
interna de la pared a 28,55–29,00 mm en el flanco, 28,30–29,05 en el renal, 28,00–29,00 en la intercostal y
27,40–29,15 en la subxifoidea (tronco rígido bajo las mismas líneas: 28,6–46,8, 28,3–51,5, 28,1–50,0 y 21,5–53,4); la
normal de las capas a ≤ 3–8° de la línea. Qué mirar con GPU (sin metas nuevas del banco): la piel, las fascias y la
pleura como arcos paralelos a la cara bajo las líneas acopladas en las cuatro vistas; los bordes de la intercostal y
la punta de la subxifoidea, oscuros (sin acoplar) con una transición de unas 12 líneas, sin capas dobladas en las que
se ven; el talón de la subxifoidea, empujado 24 mm, sin cuña.

### Artefactos del líquido (decisión 86): refuerzo, sombras de borde, relleno de las luces y sombras costales

Medido con GPU (M4, Metal, armónica y compuesto, apnea espiratoria; `main` 88346eb → la rama; las costillas y las luces pequeñas, frente a e37f5d2) sobre la rejilla del plano
(línea × 0,5 mm: el tejido y el vaso de la GPU, la envolvente compuesta, el gris mostrado y las transmisiones de la
pasada A): el refuerzo bajo cada luz con hígado detrás frente al hígado a 8–20 mm de su borde y a la misma profundidad (la
TGC y la ganancia focal se cancelan), a 10–40 mm bajo la luz; la sombra de borde, la refracción de A (la transmisión con
apertura sobre la del rayo único, sin hueso ni gas cerca) en las líneas del borde lateral; el relleno del 40 % central de
la luz frente al hígado vecino; y las sombras costales del flanco por su perfil lateral. Las referencias reales son los
recortes de la prueba ciega (mismo gris del panel; la escala en dB de un equipo real no se conoce).

| Medida                                                                              | `main`                     | Rama                         | Referencia real                                                     |
| ----------------------------------------------------------------------------------- | -------------------------- | ---------------------------- | ------------------------------------------------------------------- |
| Refuerzo tras la suprahepática de 12 mm (intercostal): rayo único / imagen, dB      | +2,4 / +2,4                | +2,4 / +2,4                  | —                                                                   |
| Ídem, envolvente dB / gris                                                          | +1,3 / +4,3                | +1,3 / +4,3                  | —                                                                   |
| Refuerzo tras la de 19 mm (congestión grave): imagen dB / gris                      | +3,5 / +4,0                | +3,5 / +4,9                  | `img13`: +28,6 grises bajo una vena ancha (29 → 58)                 |
| Sombra de borde (refracción mínima a 10–40 mm): venas de 12 / 19 / 22 mm (oblicua)  | 0 / 0 / 0                  | −0,1 / −0,2 / −0,6 dB        | sin sombras de borde visibles tras las venas (`img11`, `img13`)     |
| Vesícula (subcostal, 20–40 mm bajo la bilis): refracción en el borde / en el centro | 0 / 0                      | −4,2 (mínimo −9,2) / −0,9 dB | sin vesícula entre las referencias                                  |
| Ídem: envolvente del centro sobre el borde; gris del borde / del centro             | 2,1 dB; 105 / 113          | 4,8 dB; 91 / 110             | —                                                                   |
| Luces de 2–4 / 5–7 mm / grandes, bajo el hígado                                     | −2/−15; −7/−38; −31/−38 dB | igual                        | ~3 mm −14 grises; 4–5 mm 8 frente a 46; VCI 5 frente a 41 (`img09`) |
| Costilla del flanco (13,7 mm a 22 mm): núcleo a 62 / 82 / 142 mm bajo el hígado     | 19,9 / 17,1 / 8,8 dB       | 32,7 / 27,4 / 15,8 dB        | sin costillas entre las referencias                                 |
| Ídem: anchura a −12 dB / −20 dB a 82 mm (el abanico: 23,7 mm)                       | 13,2 / 0 mm                | 22,8 / 12,3 mm               | —                                                                   |

En fundamental las mismas cifras a ±0,5 dB. La refracción es la del eco del haz enfocado, contrastada con un banco de
ondas 2D con este haz (`tools/fidelity/refraction-wave.ts`): tras la vesícula da −8,4 / −8,9 dB en el borde a 20 / 40 mm y
−0,6 / −2,0 dB en el centro, y el gemelo en la misma geometría −6,1 / −6,7 y −2,2 / −3,5; tras los vasos, −0,2 a −0,5 dB
(gemelo: −0,1 a −0,8). La primera versión de la rama (energía de una onda plana) daba en la vesícula −8,5 / +2,2 dB con
GPU y −23 / −27 dB en el borde del gemelo, y sombras de −1,6 a −3,8 dB tras las venas. El refuerzo no cambia de modelo:
es el de la atenuación (1,92 dB por cm de sangre). Bajo la VCI de la subxifoidea en eje largo hay hígado y la transmisión compensada sube +2,3 dB (sano) y +4,2 dB
(congestión grave) de delante a detrás, pero la banda del foco, que la TGC nominal no compensa, le quita 1,8–2,2 dB entre
87–93 y 120–124 mm: el gris sube 2 y 9 niveles. En el flanco la VCI apoya en la grasa retroperitoneal y por encima de la
cúpula, en el pulmón.

### Costillas y relieve de la pared (decisión 88): oclusión, sombras y qué cambia en el banco

Medido con GPU (M4, Metal, armónica y compuesto, apnea espiratoria; `main` 281945d → la rama sobre 281945d, antes de la decisión 90) sobre la rejilla
del plano (línea × 0,18 mm: el tejido y la cara de la CPU en el marco y el contacto de la captura, la envolvente compuesta
y el gris mostrado, `scratchpad/rib/occl.mts`, `shadow.mts` y `faces.mts`). La escena de la pareja 6 de la ronda 4 es el
flanco con la sonda 12 mm más craneal; la real de esa pareja no tiene costillas, así que su recorte solo sirve para la
pared.

| Medida                                                                                | `main`                             | Rama                           |
| ------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------ |
| Bajo cada costilla (de su cara posterior a 4 mm más abajo), mediana, dB del hígado    | −26,7 / −25,4 / −7,4 (gris 5/7/47) | −42,8 / −44,8 / −43,7 (gris 0) |
| Ídem, máximo en las líneas a ≥ 1,1 mm del borde de la costilla                        | +7,1 / −0,2 / +28,0 dB             | −9,2 / −9,1 / +11,4 dB         |
| Dentro del hueso, desde 1 mm bajo su cara anterior (el «disco»)                       | −9/−12 dB, gris 27–36              | −36/−45 dB, gris 0             |
| Cortical (1,5 mm sobre la cara anterior), mediana por costilla                        | +28,6–35,4 dB                      | +31,3–37,7 dB                  |
| Sombra negra (gris ≤ 12) de la costilla central a 28 / 40 mm (hueso a 24 mm)          | 11,4 / 11,1 mm (14,0)              | 10,9 / 9,9 mm (13,0)           |
| Ídem, la derecha a 28 / 40 / 52 mm, y dónde se cierra                                 | 10,3 / 8,0 / 6,2 mm, ~62 (14,0)    | 8,7 / 6,8 / 3,5 mm, ~54 (11,4) |
| σ de la profundidad de la fascia profunda / del plano oblicuo en las líneas sin hueso | 0,25 / 0,36 mm                     | 0,90 / 0,97 mm                 |
| CV de la separación entre caras vecinas (flanco con dz +12 / intercostal)             | 0,02–0,09 / 0,08–0,24              | 0,05–0,21 / 0,10–0,26          |

El banco de ondas 2D de una costilla opaca (`scratchpad/rib/ribwave.mts`, la emisión y la recepción del modo B) da bajo
ella un núcleo a < −20 dB de ±3,5–4 mm a 29–40 mm y de ±2,5 mm a 60–100 mm, y −14 dB a 1 mm dentro del borde, 1,2 mm bajo
la costilla: la sombra más estrecha que la costilla y cada vez más, y la línea de la pleura que entra 1–2 mm por su borde,
son físicas. En la rama, +34 dB en la línea del borde y 25 → 11 → −7 → −28 dB a 0,5 / 1,1 / 1,6 / 2,2 mm de él: el cono de
la apertura con el tope especular del rayo central apaga el borde algo más deprisa que la onda.

Banco (`npm run fidelity`, las ocho escenas; `main` 281945d → rama):

- **W7** mide ahora el pico de cada línea de la pared en la cara de la pared más cercana a ±2,5 mm de la profundidad del
  perfil (`WALL_FACE_SEARCH_MM`), a ±0,6 mm de ella: con la ventana sobre la profundidad de la mediana, el relieve (y ya
  las ondas de antes, ±1,2 mm) dejaba la ventana en el moteado de al lado. Con la definición nueva `main` da +9,0–13,1 dB
  y la rama +8,3–13,0, sin picos saturados (CV 0,61–1,00); con la de antes, `main` da 0,9 dB en la intercostal de la
  congestión grave y 4,4 en su flanco.
- **W1**: 5 / 5 / 5 / 6 / 5 / 7 / 6 / 6 → 3 / 5 / 5 / 5 / 3 / 7 / 6 / 4 líneas dentro (sano: subxifoidea, intercostal,
  flanco, renal; después la congestión grave). La meta (≥ 3) se cumple; la subxifoidea queda en el borde: la mediana
  lateral de 17 líneas emborrona las caras que ondulan (que W7 encuentra a +8,3–13,0 dB).
- **W4**: la cortical del flanco +23,3 → +23,6 dB (76 → 70 líneas) y +21,6 → +24,0 en la congestión grave.
- **G7** (1,5–8 mm): 0,85 / 0,59 → 7,49 / 7,40 mm en los flancos. La umbra de la mirada 0 acaba a 28,8 mm tras la cara
  del hueso (antes 24,8: la cuerda fina del borde la rellenaba) y la del compuesto a 21,3 (antes 24,0).
- **W5**: hígado p50 igual (±1 gris); SNR de la envolvente ±0,004 salvo la subxifoidea (1,980 → 2,017, el relieve) y el
  flanco (1,984 → 1,944: las secciones nuevas de las costillas cambian qué parches son hígado puro).
- **Músculo de la intercostal**: 62 → 52 de gris (−3,6 dB; 65 → 55 en la congestión grave): los planos de elevación del
  haz entran en el borde de las costillas 8.ª y 9.ª, que ya no dan moteado, y la 8.ª es 0,4 mm más alta (con la sección
  de antes y el hueso a 0,9, 59; medido sobre `main` d49aa52).
- **W6** (sobre `main` d49aa52, con `scratchpad/gb/cost.mts`: `main` y la rama alternadas, 4–6 rondas, mediana; el
  `msPerFrame` del banco varía ±2 ms entre corridas con la máquina cargada): la pasada B +0,7 ms en la intercostal y +0,3
  en el flanco; el cuadro de la mirada 0, +0,5 y +0,3 ms; con el compuesto, +1,1 y +0,4 ms. La meta (≤ +0,6 ms) se
  cumple salvo con el compuesto en la intercostal, donde la pared ocupa todo el campo cercano. Casi todo es el relieve:
  con sus funciones a cero, la pasada B queda 0,1–0,3 ms bajo `main`.

### Textura del parénquima y ruido del receptor (decisión 89): estadística frente a la literatura y a los paneles reales

Métricas de las rondas 3 y 4 del juez ciego (moteado «empedrado», luces con pinceladas, estiramiento en lo hondo), medidas
con GPU (M4, Metal, armónica y compuesto, apnea espiratoria; `main` d49aa52 → la rama) en siete escenas (sano:
subxifoidea, intercostal y flanco; congestión grave: subxifoidea, intercostal, flanco y subcostal) con los scripts de
`scratchpad/tex` (`gpu.mts`, `cmp.mts`, `quant.mts`, `scales.mts`), y en los paneles del juez con la normalización de la ronda
4 (el recorte, 600 × 450, gris, JPEG 90) frente a las siete reales. **Se informan; no son puertas.** La referencia física de
la envolvente es la literatura: la mediana del m de Nakagami del hígado humano sano en ventanas de tres pulsos es 0,81
(0,76–0,88) a 3,5 MHz y ~1 en maniquíes de dispersores difusos con el mismo estimador (Wan et al. 2017, PLoS One
12:e0181789). Aquí se divide el m medido por el del mismo estimador sobre un moteado de Rayleigh sintético con el grano
medido (el estimador en ventanas pequeñas sobrestima m: 1,4–1,8 en un moteado difuso).

| Métrica (hígado despejado)                                         | Antes              | Después          | Referencia                    |
| ------------------------------------------------------------------ | ------------------ | ---------------- | ----------------------------- |
| m en ventanas de 2,7 mm ÷ el de Rayleigh, mirada 0                 | 0,99 (0,91–1,14)   | 0,86 (0,72–0,93) | 0,81 (0,76–0,88) [LITERATURA] |
| SNR de la envolvente en parches de 8 × 15 mm, mirada 0 / compuesto | 1,79 / 2,32        | 1,61 / 1,94      | 1,91 Rayleigh                 |
| Envolvente > 3 × la media del parche, mirada 0                     | 0,57 %             | 1,16 %           | 0,085 % Rayleigh              |
| Asimetría del gris mostrado (recuadros de 8 mm sin su plano)       | −0,01 (−0,11–0,14) | 0,17 (0,07–0,32) | 0,46–0,67 en los paneles      |
| Píxeles con z robusta > 3 / destellos por cm²                      | 0,33 % / 0,61      | 0,48 % / 1,16    | 1,3–2,1 % / 1,4–2,6 paneles   |
| Textura sobre la textura (bloques de 4 mm)                         | 0,30               | 0,41             | —                             |
| Gris medio del hígado (recuadros)                                  | 94                 | 94               | media escala (decisión 53)    |
| Luz: correlación de la envolvente con la línea vecina / a 0,5 mm   | 0,37 / 0,25        | 0,04 / 0,26      | —                             |
| Luz en la imagen: autocovarianza a lo ancho × en profundidad (mm)  | 1,58 × 0,72        | 1,27 × 0,74      | 1,11 × 0,75 en los paneles    |

En los paneles del juez (hígado: parejas 1, 4, 5 y 7), la heterogeneidad a 3 mm pasa de 0,41–0,51 a 0,50–0,62 (reales
0,46–0,55) y la luz de 1,72 × 0,71 mm y 0,39 a 1 mm a lo ancho a 1,43 × 0,79 y 0,24 (reales 1,11 × 0,75 y 0,14), con el
gris medio del panel igual (82–103). La cola brillante del parénquima apenas se mueve en ellos (asimetría 0,04–0,22 →
0,09–0,20): allí la ponen estructuras de milímetros (trazos cortos casi perpendiculares al haz: septos y paredes de los
espacios porta) que el recorte a la resolución nativa conserva, no los dispersores por debajo de la resolución, y las
tríadas, ahora de brillo variable, bajan de media. Una población de septos especulares en las fronteras de la densidad
iguala esas colas (asimetría 0,69, z > 3 en el 2,2 %, q99 3,94 frente a 3,84 real) con ×25, pero dibuja un rayado
regular de trazos por todo el hígado: se descartó (las métricas de cola se pueden igualar con una textura falsa).

El estiramiento en lo hondo es la PSF lateral: el eje mayor de la autocovarianza del grano mostrado queda a 1–6° de la
dirección lateral local (también fuera del eje, |θ| ≥ 15°) y su alargamiento sigue a la PSF (2,0–2,2 a 20–60 mm, 3,7–4,8 a
140–180). Con el foco a 130 mm el grano a 140–180 mm apenas cambia (3,23 → 3,16 mm): lo fija la apertura de recepción de 26
mm de la decisión 84. El grano lateral de los paneles reales a esas profundidades, 1,9–2,2 mm frente a 2,6–3,4 mm, queda
como pendiente del haz (con la salvedad de que la profundidad de los recortes reales no se conoce).

Las métricas del moteado del banco se definieron para un moteado difuso; con la textura se desplazan como predice el
gemelo de la composición (`parenchymaTextureTwin.test.ts`), y con ellas las bandas de las guardas de la e2e y los
objetivos G1, G3, G4, K1, K2, K5 y K10 de la composición (arriba; el detalle y las cifras, en la decisión 89). En el
banco con GPU (2 casos × 4 vistas, `main` d49aa52 → la rama): SNR de la envolvente compuesta por banda 2,09–2,55 →
1,86–2,15 y de la mirada 0 1,74–1,96 → 1,58–1,77, fracción oscura de la mirada 0 0,061–0,079 → 0,067–0,097 y del
compuesto 0,003–0,012 → 0,008–0,025, grano lateral del compuesto ÷ PSF 0,88–1,22 → 1,19–1,23 en las bandas con ≥ 5
parches (1,02–1,41 con menos) y desviación del gris del hígado puro por banda 11,3–14,5 → 13,7–16,8 (reales: 10–16 en
las referencias y 10,9–17,0 en los paneles del juez). Con el nivel de los nodos que conserva la mediana de la envolvente
(decisión 89, (a)), la mediana del gris del hígado queda en 92–94 (antes 93–95; la renal del sano, 86 → 83, con 400
píxeles de hígado), y el peritoneo (1,76–1,98 → 1,74–2,07 a 0–20°), la pared anterior de la VCI (1,25–1,76 → 1,18–1,82),
la cápsula renal, las líneas de la pared (−0,5 a +0,9 dB) y la luz no cambian fuera del ruido de la medida.

## Línea base (23-09-2026, árbol `src/` 4de3821, tras el preajuste abdominal; M4 con Metal, densidad 2)

| Escena                  | SNR  | Oscuros | Grietas | Grano axial / lateral ÷ PSF | Hígado p05/p50/p95 | Desviación | Luz | dB/cm | Pared 0–20° | Pared 20–40° | cps | ms sin / con color |
| ----------------------- | ---- | ------- | ------- | --------------------------- | ------------------ | ---------- | --- | ----- | ----------- | ------------ | --- | ------------------ |
| Sano, subxifoidea       | 1,93 | 0,065   | 0,083   | 0,69 mm / 0,94–0,99         | 73 / 100 / 124     | 15,7       | 9   | −0,01 | 1,26 (1)    | 1,10 (90)    | 48  | 7,5 / 6,9          |
| Sano, intercostal       | 1,93 | 0,068   | 0,071   | 0,70 mm / 0,82–1,10         | 71 / 99 / 124      | 16,1       | 20  | −0,13 | —           | 1,16 (24)    | 60  | 5,8 / 5,1          |
| Sano, flanco            | —    | —       | —       | —                           | 74 / 102 / 126     | 15,8       | 24  | 0,04  | 1,15 (25)   | 1,05 (10)    | 49  | 6,2 / 6,7          |
| Sano, renal             | —    | —       | —       | —                           | 74 / 102 / 126     | 16,0       | 21  | 0,30  | —           | —            | 56  | 6,0 / 6,5          |
| Congestión, subxifoidea | 1,90 | 0,067   | 0,064   | 0,70 mm / 0,93–1,07         | 73 / 101 / 126     | 16,0       | 10  | −0,01 | 1,24 (2)    | 1,08 (37)    | 53  | 7,0 / 6,7          |
| Congestión, intercostal | 1,93 | 0,069   | 0,055   | 0,68 mm / 0,91–1,02         | 73 / 101 / 124     | 15,8       | 8   | 0,07  | —           | 1,10 (37)    | 56  | 6,3 / 6,5          |
| Congestión, flanco      | 1,97 | 0,071   | 0,061   | 0,66 mm / 0,89              | 75 / 103 / 127     | 15,9       | 23  | 0,07  | 1,14 (34)   | 1,01 (6)     | 52  | 6,0 / 6,5          |
| Congestión, renal       | —    | —       | —       | —                           | 72 / 100 / 123     | 15,5       | 14  | —     | —           | 1,02 (9)     | 56  | 6,7 / 6,8          |

- **La envolvente es la de un moteado ideal** donde hay hígado despejado: SNR 1,90–1,97, fracción
  oscura 0,065–0,071, grietas 0,055–0,083, lóbulos ≤ 0,06 y grano lateral 0,82–1,10 × la PSF.
- **El preajuste abdominal (decisión 53) llevó el hígado a media escala:** mediana 141–147 → 99–103 y
  desviación 22–23 → 15–16, ya en el rango de los equipos modernos. La luz bajó de 14–37 a 8–24;
  sigue algo gris donde el vaso es pequeño (sangre a −31 dB del hígado).
- **La TGC está bien** una vez excluido el refuerzo posterior: −0,13 a +0,30 dB/cm.
- **No hay pared especular:** a cualquier incidencia la pared da lo que el moteado solo (1,0–1,3).
- En el flanco del sano y en las ventanas renales no queda hígado despejado para la textura.
- Las columnas de pared se midieron antes del banco de interfaces, con la ventana [−1,5; +1] mm y la
  normal del gradiente de `vesselHit.d` a 0,3 mm. La línea base del banco (por sistema, cápsula,
  diafragma y Morison) se re-mide con `npm run fidelity -- --sweep`: es el «antes» de los ecos de
  interfaz.

- **Coste del cuadro sin y con color:** el banco lo mide desde que `frameCostMs` puede forzar el cuadro
  con color (antes, con la caja abierta, la medida apenas dibujaba cuadros). La columna «ms sin / con
  color» es la mediana de 3 corridas del 24-09-2026 (árbol del PR que añadió la medida, M4, runner de
  EchoTwin parado pero con otra carga en la máquina, media de carga ≈ 5): la pasada de color cuesta
  ≤ 0,7 ms por cuadro, dentro del ruido entre corridas. El resto de columnas es de la línea base del
  23-09; `baseline.json` recibe `msPerFrameColor` la próxima vez que se regenere con `--sweep`. Con
  la misma carga, el árbol anterior daba 5,7–9,5 ms y este 5,3–8,0 (el transitorio ya no se evalúa
  bajo el ruido). Para atribuir el coste a una pasada: `frameCostMs(30, { repeatPass, repeatCount })`
  con 1 y 4 repeticiones; en el M4, B escala (≈ 2,3 ms por repetición con carga) y A cuesta ≈ 0,1 ms.

El detalle está en `baseline.json`. El árbol de `src/` identifica el código medido y sobrevive al
squash-merge (`git rev-parse <commit>:src`).

## Criterios de la tanda 1.5

Cada PR de imagen corre el banco antes y después y cita el cambio en su descripción. Orden revisado
con la línea base (primero la cadena de presentación, que es lo que delata la textura):

| PR  | Cambio                                                     | Aceptación medible                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0   | Este banco                                                 | Métricas reproducibles (± 0,01 entre corridas: el ruido del receptor cambia en cada cuadro); línea base en `baseline.json`.                                                                                                                                                                                                                                                                                                                                                    |
| 1   | Preajuste abdominal (hecho)                                | Hígado puro 99–103 de gris (objetivo 90–110) y desviación 15–16 (≤ 19); pendiente −0,13 a +0,30 dB/cm; diafragma nunca saturado; color en el hígado 0,07 % (antes 0,45 %). Luz 8–24: el ≤ 10 solo se cumple en 3 de 8 escenas y pasa al PR 2 (sangre con su propia población).                                                                                                                                                                                                 |
| 2   | Fase de insonación y moteado por tejido                    | Envolvente igual de ideal; correlación del moteado a través de una pared < 0,1; decorrelación con 8° de dirección < 0,3 [ESTIMADO].                                                                                                                                                                                                                                                                                                                                            |
| 3   | Transmisión O(N) con subrayos y hueso (hecho, decisión 54) | Pasada A ≥ 2× más rápida: el cuadro entero pasa de 12,9–16,3 a 4,6–7,3 ms (misma máquina y carga). Penumbra coherente con la apertura: el borde de la sombra del flanco es una rampa de −42 a −49 dB en 9 líneas (antes, un escalón de −31 a −50 en 4). Núcleo de la sombra costal 23–24 dB bajo el hígado, gris 30–35 (antes 20–24 dB, gris 32–41). **Parcial:** no llega al suelo de ruido + 3 dB, porque 10–40 mm detrás de la costilla el cono ya está destapado en parte. |
| 4a  | Composición espacial (decisión 58)                         | Objetivos con GPU (sección «Composición espacial», G1–G8 y K1–K12): SNR del compuesto 2,0–3,0 y ×√N_eff ± 10 %, fracción oscura ≤ 0,035, grietas ≤ 0,04, desviación del gris del hígado puro 10,5–14,0 por banda (θ se calibra en 6–8° para una mediana de 12–13), grano igual al de la mirada 0 (0,9–1,1), costura 0,80–0,95, umbra costal 1,5–8 mm más corta, paridad dirigida ≤ 0,01 dB, ≤ 13,5 ms y ≥ 30 cps a densidad 2. Después, punto de control A (prueba ciega).     |
| 4b  | Armónica (THI, decisión 77; la 59 del plan)                | Hecha con otro diseño: 1,75/3,5 MHz (no 2,0/4,0), así que el grano lateral a 140–180 mm cambia ×0,98–0,99, no ×0,80–0,93; el transitorio baja 20 dB y la reverberación de la pared 12 dB por orden. Encendida por defecto sin el punto de control A: las referencias del banco y del juez son de equipos con THI, y la ronda 3 del juez ciego, que ya captura en THI (`fidelity:blind -- --harmonic`), hace de punto de control.                                               |
| 5a  | Banco de interfaces (hecho)                                | Banco por sistema y cara con huecos, rosario, anchura del eco, línea pleural, costura y desfase del espejo; normales de la GPU comprobadas; línea base con GPU (arriba). Sin cambio de imagen.                                                                                                                                                                                                                                                                                 |
| 5b  | Ecos de interfaz (decisión 57)                             | Pared/hígado 1,3–2,1 a 0–20° y caída con la incidencia en las suprahepáticas; sin huecos > 1 mm a lo largo de la pared. Medido con GPU: cápsula 1,64–1,89 sin huecos (antes 1,02–1,16 con 70–93 % de huecos), Morison 1,97/2,18, VCI 1,54–1,73 en la congestión y 1,23–1,51 en el sano; e2e: pico de las caras de tubo a < 15° con mediana ≥ 5 dB, cápsula ≥ 1,40 con ≥ 10 registros, costura ≤ 0,02 y espejo ≤ 0,05 mm.                                                       |

Los PR 6–10 (campo cercano, pulmón, microestructura, vasos y bordes orgánicos) añaden sus propias
métricas al banco cuando llegan; al final, punto de control B.

## Prueba ciega

`npm run fidelity:blind -- --out <carpeta>` monta las parejas simulada/real con la normalización del
informe y deja las claves aparte. Luego se lanzan los dos jueces de [juez-ciego.md](juez-ciego.md),
que solo pueden abrir las imágenes. Normalización idéntica para ambos lados:

- escala de grises;
- recorte rectangular dentro del sector, sin reglas, textos ni bordes del abanico (se comprueba que
  ninguna esquina sea negra);
- la misma resolución nativa en cada pareja y una escala física parecida;
- la misma recompresión JPEG;
- orden A/B sorteado con 3–4 reales en A.

Trampas que invalidan la prueba (aprendidas en la primera ronda): una regla o un borde del sector en
el recorte simulado, la misma imagen real en dos parejas y medir la luz vascular por su media en vez
de por su centro.

### Referencias reales (Wikimedia Commons)

| Imagen                                                                | Autor y licencia           |
| --------------------------------------------------------------------- | -------------------------- |
| `Ultrasonography_of_a_normal_liver.jpg`                               | Mikael Häggström, CC0      |
| `Ultrasound_liver_right_lobe_and_right_kidney.jpg`                    | Ptrump16, CC BY-SA 4.0     |
| `MorisonNoText.png`                                                   | Drahreg01, CC BY-SA 3.0    |
| `Ultrasound_image_IVC_110321140522_1406460.jpg` y otras 3 de la serie | Nevit Dilmen, CC BY-SA 3.0 |

Los recortes en grises son obras derivadas y conservan la licencia de su original; no se versionan
en el repositorio.
