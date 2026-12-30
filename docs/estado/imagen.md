# Estado vigente: imagen

Actualizado: 2026-12-27 sobre main `23d0aa52`. Cómo se forma hoy la imagen en la GPU, qué programas la componen y qué
techos los limitan. La explicación de cada pasada está en `docs/ARCHITECTURE.md`; las decisiones, en `docs/DECISIONS.md`.

## Pasadas por cuadro

La tabla `FRAME_PASSES` de `src/ultrasound/passGraph.ts` es la fuente: declara qué lee y escribe cada pasada, y
`passGraph.test.ts` la valida. Orden actual:

| Pasada  | Qué hace                                                                                                        | Decisiones            |
| ------- | --------------------------------------------------------------------------------------------------------------- | --------------------- |
| A0      | marcha de cada línea: primer impacto, espejo y cruce de la pleura                                               | 54, 61                |
| A1      | segmentos de tejido de cada línea (camino de más en las luces)                                                  | 54, 86                |
| A2      | prefijo de atenuación por línea, mirada 0 y dirigida, y Ψ̃ de la refracción                                      | 54, 58, 86            |
| A       | transmisión con apertura por trayecto directo o reflejado (s0028), refracción y especulares                     | 54, 88, 91, 508       |
| B       | campo complejo: clasificación, moteado anclado por tejido, ecos de interfaz, pleura y texturas                  | 55–57, 61, 62         |
| C, D    | PSF axial con el ruido del receptor y lateral con lóbulos y reverberación, por mirada                           | 38, 76, 84, 89        |
| K       | composición de las miradas válidas                                                                              | 58                    |
| F, F1   | Color: autocorrelación emulada, movimiento radial, retrodispersión por material y soporte local de potencia     | 39, 70, 496–497       |
| R       | reducción de moteado de la presentación                                                                         | 313                   |
| G, P, S | conversión de barrido con la TGC (`TGC_BANDS` = 8) y los grises, persistencia de la misma rodaja y presentación | 10, 80, 432, 438, 481 |

El cine y la línea M guardan y devuelven cuadros sin lecturas GPU → CPU (decisión 80). El cine guarda la envolvente en R16F y el color en RG32F (decisión 254). A0 y A1 se reutilizan mientras sus entradas no cambien (decisión 256).

El modo B descarta ecos previos al cambiar el apoyo más de dos muestras axiales (600), al bascular más de una línea al fondo del sector (601) o al deslizarse lateralmente más de una línea en el foco (602). Cuando el sector alcanza la unión cavoauricular, también se descartan si el movimiento estimado entre tomas por respiración y latido supera una línea a esa profundidad (604). El primer cuadro usa solo la adquisición central. Al estabilizar la sonda, se recuperan las tres miradas. El cine respeta el corte entre posiciones.

B y A0 se ejecutan en etapas en cualquier GPU (B: clasificación, elevación, gradiente y eco; decisión 406): el JIT de la CI
compila cada una y la GPU nativa tarda menos que con el programa único. El índice vascular es una rejilla de 8 mm (decisión 397).

La pasada B añade un eco tenue junto a la pared venosa cuando los tres planos del haz solo recogen sangre (596).
En la cava subxifoidea del adulto sano, la media de gris en x = 447–453, y = 294 pasó de 5 a 18 en las capturas
de 700 × 623 del candidato inicial. El centro siguió oscuro. El eco se desactiva en Color y M.

La prioridad B promedia nueve ecos separados por 1 mm sobre el arco y 0,5 mm en profundidad (608). Al convertir el Color a pantalla, G calcula la opacidad en cuatro puntos del píxel y conserva la fase de su centro (598). En ocho capturas reservadas de riñón, porta y suprahepática, el error medio absoluto de rojo menos azul frente a una integración de 16 × 16 puntos bajó de 7,56 a 1,32 niveles en 11.875 píxeles de borde. El campo complejo de Color y el canal de gris B coincidieron byte a byte. [Detalle renal](../evidence/ola3-color/Color-renal.png).

## Programas

`src/ultrasound/shaders/passes.glsl.ts` exporta los programas de la imagen (`FRAG_*` y `VERT_*`). La anatomía GLSL es una sola fuente
que incluyen todos los que clasifican; la persona s0028 especializa los programas antes de compilarlos (`personShader`,
decisiones 318, 320 y 321). El build quita comentarios, renombra y compacta el GLSL (`tools/build/glslMinify.ts`).

Los ocho programas con techo de coste (techos de tokens y ramas: decisiones 309 y 320;
samplers y ranuras de uniforms: decisión 317):

<!-- programas: generado por tools/docs/estado.ts -->

Medido en el candidato basado en main `23d0aa52` el 2026-12-27 con `tools/docs/estado.ts`.

| Programa                  | Samplers | Ranuras | Uso de tokens | Uso de ramas |
| ------------------------- | -------: | ------: | ------------: | -----------: |
| `FRAG_RAWFIELD`           |       10 |     136 |          34 % |         29 % |
| `FRAG_RAWFIELD_ECHO`      |       16 |     137 |          35 % |         30 % |
| `FRAG_RAWFIELD_CLASS`     |       10 |     136 |          35 % |         28 % |
| `FRAG_RAWFIELD_ELEVATION` |       15 |     137 |          35 % |         28 % |
| `FRAG_RAWFIELD_GRADIENT`  |       15 |     138 |          36 % |         28 % |
| `FRAG_TRANS_HITS`         |        6 |     101 |          37 % |         32 % |
| `FRAG_TRANS_HITS_GRID`    |       11 |     102 |          35 % |         31 % |
| `FRAG_COLOR`              |        7 |     111 |          32 % |         29 % |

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

G conserva la recepción y la interpolación lateral de RM. Mezcla amplitudes en profundidad para corregir el oscurecimiento axial espurio. La textura sigue alargada.
Pasaron siete E2E de RM en Metal. La no regresión estricta falló en seis de ocho estados (máximos de +0,4325 % de mediana y +0,5577 % de p95).
El usuario aceptó ese coste condicionado a check y CI del commit final. La decisión 334 conserva la evidencia de la puerta original.

## Ventanas

En la subcostal y la subxifoidea se distingue mejor el contorno pericárdico bajo la aurícula derecha (decisión 595).
En el caso sano, con apnea espiratoria y fase cardíaca 0,05, la mediana de gris en un recuadro de 5 × 3 píxeles
del borde subxifoideo pasó de 100 a 157 (centro en x = 155, y = 329 sobre 700 × 623).

La hepatorrenal de s0028 despeja ambos polos (466–467) y conserva el contacto pared–hígado y el arco renal al abanicar (473–474, 477). Las columnas separan las 17 pirámides de cada riñón (564; [las anteriores, 521](../fidelity/evidence/s0028-piramides-medulares.webp)). Dos pares interlobares derechos siguen las columnas corticales en [Color y PW (522)](../fidelity/evidence/s0028-interlobares-columnas.webp). El retorno de la grasa del TAC permite seguir el seno durante el [barrido hepatorrenal (520)](../fidelity/evidence/s0028-seno-renal.webp). En la renal, el apoyo de partida despeja el hilio de la sombra de la 11.ª costilla (516). En vivo, el aviso de apoyo indica el lado de la pantalla según las líneas adquiridas (501). La esplenorrenal enseña el riñón entero sin costilla (542) y permite adquirir el par izquierdo en Color y PW (486). La arteria que comparte la puerta no abre una pausa en la vena renal (566). Al inspirar y volver al mismo plano, el apoyo lumbar mantiene la sombra de cada cuerpo vertebral en su cortical (518). [Modo B y TAC en el mismo plano](../fidelity/evidence/s0028-sombra-lumbar.webp). El contacto con la grasa perirrenal conserva el eco basal de la cápsula hepática (519). [Comparación de curvatura y brillo](../fidelity/evidence/s0028-contacto-perirrenal.webp)
Las tarjetas ajustan profundidad y foco en s0028 (488). Las poses subcostal e intercostal siguen la suprahepática media en espiración y la derecha al inspirar tranquilo (469–470). El ensayo intercostal conserva la sombra costal al apoyar y reapoyar, y verifica el aviso al perder contacto (503). El pulmón aireado bloquea su Doppler directo (483). En la cava, el eco de la luz depende del salto pared–sangre (484). El pulso corto de M reduce el halo y «Medir» abre los calibres sobre la franja (494, 534). La vena suprahepática se sigue hasta su división en la subcostal y la intercostal (530). Los discos cierran casi toda la sombra de la columna (531), el corazón muestra sus dos ventrículos sin anillo (532) con el contorno liso (537) y el hígado acaba en cuña (560). Los planos de la pared, la cápsula del hígado, las costillas y los demás órganos se ven lisos y casan a los dos lados de cada costilla (559–564). [Antes y después](../fidelity/evidence/s0028-anatomia-ideal.webp). Al inspirar, detrás del pulmón hay sombra sucia y no barras (565). La porta va a lo largo del haz y sigue a la vista al inspirar (542). La costilla enseña su cortical también desde el músculo de la pared (543).
En la portal subcostal se ve un antro poco distendido (478), la porta continua al recuperar su plano (480–481) y una arteria propia distinta del colédoco (479) que acelera tras la eyección (485). [Hepatorrenal](../evidence/INDEX.md#image-visible-65-paired) · [Ocho tarjetas](../evidence/INDEX.md#image-views-66-paired) El selector permite restaurar la pose y tiene su propia fila en móvil (500). La toma PW distingue latidos adquiridos de utilizables. En modo alumno la interpretación se abre al revisar el intento (492). El cine recupera la puerta PW y la línea M del cuadro. Pulsar el ECG congelado selecciona el cuadro más cercano (499).

PW estima la calidad por latido y amplía el espectro con su botón (504–505, 511). El espectro y la imagen conservan su tamaño al congelar y medir (534, corrige la 528). «Medir» pide la apnea si el paciente respira (544), guarda la toma válida y no congela la que no lo es (540). La franja renal abre alta para ver la arteria y la vena de la misma puerta. Base y autoescala consideran ambas bandas, con mandos manuales independientes (523). La autoescala amplía el rango en cualquiera de las tres venas y, en el tope, el aviso pide reducir la profundidad (551). «Marcar mi plano» recupera la pose por caso y ventana (504). Barrer con B + PW, sin Color, bajó la mediana de respuesta al barrer el riñón de 190 a 108 ms en Metal/M5 Max (513). [Espectro en el mismo latido](../fidelity/evidence/s0028-pw-renal-doble.webp)
Color y PW llevan su escala junto a su señal; el sector rotula la puerta (506). El directo y el cine persisten el gris B y muestran el Color adquirido (507). El Color integra la sección del haz Doppler según foco y profundidad. [Barrido interlobar sin guías](../fidelity/evidence/s0028-haz-color-renal.webp). El PW renal conserva el rango al perder una banda. Si la vena sale de la puerta, la consola pide recolocarla. El RVSI señala las pausas corroboradas (512, 514, 524–526). «Revisar intento» recupera hasta 48 cuadros originales por territorio PW con sus trazados y ajustes (515). En los cinco planos hepáticos, Color mantiene ±40 cm/s al abrir PW salvo ajuste manual o límite físico (607). En el riñón conserva ±20 cm/s al abrir PW a ±40 cm/s. Una puerta de 4 mm centrada entre la arteria y la vena adquiere ambos espectros. En el barrido hepatorrenal normal se distinguieron ambos sentidos en 18 de 25 cuadros (527). [Color y PW en el mismo latido](../fidelity/evidence/s0028-par-interlobar-color-pw.webp)

## Dispersión del par interlobar (616)

Color y PW comparten el [perfil pulsátil arterial](../APPROXIMATIONS.md#perfil-pulsátil-interlobar-616).
En A sin reflujo se comparó la desviación típica de la banda positiva ponderada por potencia por encima de 2,5 cm/s,
restando el ruido del receptor. Se eligieron las columnas con velocidad media arterial entre el 55 y el 80 % del máximo
y aceleración relativa superior a 2 s⁻¹ en valor absoluto. Con s0028 en apnea espiratoria se adquirieron 7 s tras 30 s
de estabilización, con puerta de 4 mm, foco de 90 mm, escala ±40 cm/s y filtro de 20 Hz. Media de cuatro semillas
(desplazamientos 0, 701, 490 y 47), con velocidades medias de 15,39 y 15,41 cm/s en las dos fases.

| Centro de la puerta  | Al acelerar, antes → después | Al frenar, antes → después |
| -------------------- | ---------------------------- | -------------------------- |
| Arteria interlobar 2 | 4,49 → 4,21 cm/s             | 4,45 → 4,67 cm/s           |
| Vena interlobar 2    | 6,15 → 5,88 cm/s             | 6,26 → 6,24 cm/s           |

En el centro arterial las cuatro adquisiciones se rechazan para medir la vena. En el centro venoso el cambio de la banda
arterial es más variable, incluso de signo según la semilla. El patrón venoso se conservó en A–H con la semilla de base.
Las capturas de [A](../evidence/ola3-perfil/despues-renal-A-ampliado-1280x720.png) y
[D](../evidence/ola3-perfil/despues-renal-D-ampliado-1280x720.png) ilustran la toma en la consola.
En D el reflujo también puede contribuir al semiplano positivo.

## Escala vertical del espectro PW

La consola y la revisión PW usan el brillo de las dos frecuencias contiguas del mismo instante para evitar franjas al ampliar. Si una está a negro, se mantiene la lectura de la más cercana. El promedio de potencia (557), el filtrado, los datos de medida y el audio siguen iguales. Esta interpolación de pantalla no aumenta la resolución espectral.

En cuatro señales sintéticas a cinco alturas (144 a 360 filas), la comparación con una transformada directa evaluada en el centro de cada fila dio un error medio de brillo de 10,75 a 5,80 sobre 255. Hubo 374 filas con señal visible en la referencia o la consola. En las 20 combinaciones se mantuvo el conjunto de filas negras.

**Modo M (decisión 599).** La consola interpola el brillo en profundidad dentro de cada pulso de 512 muestras. Conserva el grano y los huecos. En A y G los bordes de la cava quedaron más cerca de la referencia a 1280 × 720 y 1440 × 900. En G a 176 filas empeoraron el borde y el ancho de la luz, y a 256 filas empeoró el ancho.

## Cadencia al mover la sonda (decisión 342)

Con la sonda quieta el bucle va a 60 fps; al girarla o deslizarla, a 37–49 (Apple M4, Metal; antes 19–21; con carga ajena, 32–38
frente a 17–19). La ecografía tarda 7–9 ms de GPU por cuadro. Lo que queda por debajo de 60 al mover es CPU del hilo principal:
resolver el contacto de la sonda cuesta unos 5 ms por pose (`bodyDepth`) y, si el cuadro termina tarde, la siguiente RAF llega antes
que la valla o que la reserva de turno.

## Cadencia y apertura B

El banco del 16-11-2026 dio 58–62 fps con sonda quieta y 26–37 fps en movimiento (M4, Metal, con carga ajena).
B por etapas y el nuevo ritmo del bucle redujeron el coste de GPU a 5–7 ms por cuadro (decisiones 405 y 406).
La rejilla de tubos se rehace 4–6 veces por respiración tranquila y 8–10 en profunda (421 y 445). El banco de 450 dio 60 fps en 288 lecturas en el M5 Max.
En el M5 Max, el PW renal grave a ±80 cm/s pasó de 112 a 42 ms (455) y el primer B con descarga 3D retrasada 2 s pasó de 3,18–3,20 a 0,84–0,85 s (458).

El [ajuste DTU](../fidelity/independent-psf.md#recepción-profunda-en-fundamental-con-un-segundo-foco) usa F# mínimo 3,3, cuerda máxima de 30 mm en fundamental y 27 mm en armónica (decisiones 461 y 463).
En el M5 Max con Metal, el bucle B armónico y compuesto dio 60 fps en las 360 lecturas de cada versión con sonda quieta en 30 estados.
El temporizador de GPU dio una mediana de 4,43 → 4,35 ms por cuadro y p95 de 5,53 → 5,31 ms. Cuatro repeticiones por versión del abanico hepatorrenal dieron 59,86–60,02 → 59,85–59,92 fps y 72 lecturas del HUD a 60 por versión.
En fundamental (463), hubo 60 fps en 288 lecturas quietas y 144 en movimiento por versión. Las medianas GPU fueron 4,40 → 4,20 y 4,97 → 5,02 ms.
En modo M, 96 lecturas a 60 fps por versión en respiración profunda y abanico. Medianas GPU de 6,47 → 6,23 y 3,65 → 3,48 ms (494).
