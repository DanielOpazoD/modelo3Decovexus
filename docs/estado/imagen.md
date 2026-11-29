# Estado vigente: imagen

Actualizado: 2026-11-28 sobre main `5e80869`. Cómo se forma hoy la imagen en la GPU, qué programas la componen y qué
techos los limitan. La explicación de cada pasada está en `docs/ARCHITECTURE.md`; las decisiones, en `docs/DECISIONS.md`.

## A0 nativa current (339)

A0 usa dos draws: clasificación directa de centros y bucle original de impactos/reflejos/pleura.
No cambia la pasada B nativa ni la resolución192×1024. Ocho imágenes idénticas al rediseño sin
optimización;24 estados A0 bit a bit. Banco MetalM4:−46,91% GPU agregado frente a adaf672,
mediana y p95 por cada una de ocho escenas≤base. No FPS ni garantía universal de hardware/poses.
SwiftShader conserva su reparto, que s0028 usa en cualquier GPU (decisión 406). Objetivos adicionales
1.004.544B nominales e índice vascular de 8 mm (también s0028, decisión 397), techo4MiB. No memoria total ni coste frío.
Ver decisión339 y evidencia original; aceptación completa/CI se acreditan por separado.

## Pasadas por cuadro

La tabla `FRAME_PASSES` de `src/ultrasound/passGraph.ts` es la fuente: declara qué lee y escribe cada pasada, y
`passGraph.test.ts` la valida. Orden actual:

| Pasada  | Qué hace                                                                                                           | Decisiones       |
| ------- | ------------------------------------------------------------------------------------------------------------------ | ---------------- |
| A0      | marcha de cada línea: primer impacto, espejo y cruce de la pleura                                                  | 54, 61           |
| A1      | segmentos de tejido de cada línea (camino de más en las luces)                                                     | 54, 86           |
| A2      | prefijo de atenuación por línea, mirada 0 y dirigida, y Ψ̃ de la refracción                                         | 54, 58, 86       |
| A       | transmisión con apertura (conos de emisión y recepción), refracción y especulares                                  | 54, 88, 91       |
| B       | campo complejo: clasificación, moteado anclado por tejido, ecos de interfaz, pleura y texturas                     | 55–57, 61, 62    |
| C, D    | PSF axial con el ruido del receptor y lateral con lóbulos y reverberación, por mirada                              | 38, 76, 84, 89   |
| K       | composición de las miradas válidas                                                                                 | 58               |
| F, F1   | color: emulación del estimador de autocorrelación y su filtro                                                      | 39, 70           |
| R       | reducción de moteado de la presentación                                                                            | 313              |
| G, P, S | conversión de barrido con la TGC (`TGC_BANDS` = 8) y los grises, persistencia de la misma geometría y presentación | 10, 80, 432, 438 |

Fuera del grafo: el cine y la línea M guardan y devuelven cuadros sin lecturas GPU → CPU (decisión 80); el cine guarda la
envolvente en R16F y el color en RG32F (decisión 254). A0 y A1 se reutilizan mientras sus entradas no cambien
(decisión 256).

Con atlas, B y A0 se ejecutan en etapas (B: clasificación, elevación, gradiente y eco) con SwiftShader o un renderer no
identificable, para que el JIT de la CI compile cada una, y con s0028 en cualquier GPU (decisión 406). Solo la otra persona
conserva en Metal B directa (`FRAG_RAWFIELD`); el oráculo compila allí también el gradiente por etapas (decisión 240).

## Programas

`src/ultrasound/shaders/passes.glsl.ts` exporta los programas de la imagen (`FRAG_*` y `VERT_*`). La anatomía GLSL es una sola fuente
que incluyen todos los que clasifican; la persona s0028 especializa los programas antes de compilarlos (`personShader`,
decisiones 318, 320 y 321). El build quita comentarios, renombra y compacta el GLSL (`tools/build/glslMinify.ts`).

Los ocho programas con techo de coste, medidos en las dos personas (techos de tokens y ramas: decisiones 309 y 320;
samplers y ranuras de uniforms: decisión 317):

<!-- programas: generado por tools/docs/estado.ts -->

Medido en el candidato basado en main `5e80869` el 2026-11-28 con `tools/docs/estado.ts`.

| Programa                  | Samplers default / s0028 | Ranuras default / s0028 | Uso de tokens (peor persona) | Uso de ramas |
| ------------------------- | -----------------------: | ----------------------: | ---------------------------: | -----------: |
| `FRAG_RAWFIELD`           |                  10 / 10 |               136 / 136 |                         92 % |         92 % |
| `FRAG_RAWFIELD_ECHO`      |                  16 / 16 |               137 / 137 |                         92 % |         92 % |
| `FRAG_RAWFIELD_CLASS`     |                  10 / 10 |               136 / 136 |                         92 % |         93 % |
| `FRAG_RAWFIELD_ELEVATION` |                  15 / 15 |               137 / 137 |                         92 % |         92 % |
| `FRAG_RAWFIELD_GRADIENT`  |                  15 / 15 |               138 / 138 |                         92 % |         91 % |
| `FRAG_TRANS_HITS`         |                    6 / 6 |               101 / 101 |                         92 % |         92 % |
| `FRAG_TRANS_HITS_GRID`    |                  11 / 11 |               102 / 102 |                         92 % |         92 % |
| `FRAG_COLOR`              |                    7 / 7 |               110 / 110 |                         92 % |         93 % |

<!-- fin de programas -->

## Límites que importan al cambiar la imagen

- Tokens y ramas expandidos, no el texto: el JIT de SwiftShader de la CI muere por tamaño de programa mucho antes que
  Metal, y un bucle con cota constante se desenrolla entero (decisiones 309 y 320). Sin `for` ni `while` en el GLSL
  especializado por persona.
- `FRAG_RAWFIELD_ECHO` está en 16 de 16 samplers: un sampler más no compila en el equipo de referencia.
- Nada de lecturas GPU → CPU por cuadro (`CLAUDE.md`, invariante 7): solo PBO asíncrono o pruebas.
- Un cambio de GLSL se mide en SwiftShader x64 (como la CI) antes de publicarlo; los techos no se suben para pasar.

Valores exactos y márgenes de todos los techos: `docs/estado/presupuestos.md`.

## Corrección manual de interpolación axial (334)

En la rama de trabajo, G conserva la interpolación lateral de RM y mezcla amplitudes en profundidad.
Corrige el oscurecimiento axial espurio; no cambia la recepción ni resuelve la textura alargada del tejido.
Las siete E2E Metal de RM pasan. La no-regresión estricta por estado no pasa en seis de ocho estados
(mayor mediana +0,4325 %, p95 +0,5577 %). El usuario acepta ese coste conocido para integrar
la corrección, condicionado a check y CI del commit final. La puerta original sigue fallida;
no se repite rendimiento ni se presenta como una mejora visible del aspecto general.

## Ventanas de la otra persona (decisiones 335 y 336)

La hepatorrenal entra entre costillas con hígado y riñón longitudinal juntos (335); tres poses nuevas y cinco conservadas en las ocho
tarjetas (336). Solo cambia la adquisición. Pares registrados en [image-visible-65](../evidence/INDEX.md#image-visible-65-paired) e
[image-views-66](../evidence/INDEX.md#image-views-66-paired).

## Rejilla vascular nativa (decisión338)

Metal conserva sus pasadas y ahora usa la misma selección conservadora de tubos que staged-atlas.
En ocho estados, la geometría/paredes337 produce ocho imágenes idénticas con y sin el índice.
Dos bancos pareados completos:−42,78%GPU frente a curvas sin optimizar y−45,54% frente a main98280b5;
mediana/p95 por estado mejoran. Resolución192×1024/PSF/semillas intactas. No se infieren FPS,
memoria total ni coste3D/Worker/compositor. Tablas observadas149.504–184.320B; techo existente4MiB.

## Cadencia al mover la sonda (decisión 342)

Con la sonda quieta el bucle va a 60 fps; al girarla o deslizarla, a 37–49 (Apple M4, Metal; antes 19–21; con carga ajena, 32–38
frente a 17–19). La ecografía tarda 7–9 ms de GPU por cuadro. Lo que queda por debajo de 60 al mover es CPU del hilo principal:
resolver el contacto de la sonda cuesta unos 5 ms por pose (`bodyDepth`) y, si el cuadro termina tarde, la siguiente RAF llega antes
que la valla o que la reserva de turno.

## Cadencia de s0028 (medida el 16-11-2026; condición del corte cumplida)

s0028 cumple la regla del coste (`docs/REGLAS.md`): en el banco (`npm run fidelity -- --abdomen s0028`), 58–62 fps quieta en los
ocho estados (M4, Metal, con carga ajena; antes 30–60). Dos causas, ninguna de la imagen: el programa único de B en la GPU nativa,
con tres copias del clasificador (12 ms; por etapas, 3,6, decisión 406), y el ritmo del bucle, que perdía una RAF cuando la valla
llegaba justo después del refresco (decisión 405). La ecografía cuesta 5–7 ms de GPU por cuadro (antes 15–19). Al mover la sonda,
26–37 fps: el límite pasa a ser el contacto en la CPU (10 ms por pose, PR 63) y la carga ajena de la máquina.

La rejilla de tubos se rehace 4–6 veces por respiración tranquila y 8–10 en profunda (421 y 445).
El banco `fidelity --loop-fps` (450) registró 60 fps en las 288 lecturas del HUD sobre `3d460e8`, en el M5 Max con Metal.
El análisis PW de s0028 pasó de 112 a 42 ms en la renal grave a ±80 cm/s (455, comparación pareada en Node y M5 Max).
Con la descarga 3D retrasada 2 s, la primera imagen B pasó de 3,18–3,20 s a 0,84–0,85 s en M5 Max (458).

## Apertura de recepción B (decisión 461)

El [ajuste DTU](../fidelity/independent-psf.md#ajuste-de-la-apertura-de-recepción-en-b) usa F# mínimo 3,3 y cuerda máxima
27 mm en la PSF lateral, la penumbra y la refracción. Los veinte pares hepatorrenales de s0028 usan el mismo reloj, pose,
ajustes y mapas de tejido y vasos. Se cubrió un ciclo tranquilo de 4,29 s con dos abanicos de ±5° en cada modo de frecuencia.

En el M5 Max con Chromium/Metal a 1440 × 900 y DPR 2, el bucle B armónico y compuesto dio 60 fps en las 360 lecturas
de cada versión (cinco ventanas, dos casos y tres maniobras respiratorias, sonda quieta). La mediana de las lecturas del
temporizador de GPU fue 4,43 → 4,35 ms por cuadro y su p95 5,53 → 5,31 ms. Se alternó el orden antes/después.
En cuatro repeticiones por versión del abanico hepatorrenal en vivo se confirmó la pose inicial en la sonda y el cuadro
presentado. La cadencia medida fue 59,86–60,02 → 59,85–59,92 fps, con las 72 lecturas del HUD a 60 por versión.
