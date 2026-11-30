# Referencia puntual independiente del convexo genérico

Primera entrega del bloque 1 de [la ronda de quince](NEXT15.md). La referencia es
**sintética y de desarrollo**, calculada con PyMUST 0.1.9 fuera del navegador. No es
calibración de un ecógrafo ni validación clínica. No cambia la imagen del simulador.
La teoría y alcance de SIMUS se describen en [el artículo original](https://doi.org/10.1016/j.cmpb.2022.106726);
[PyMUST](https://github.com/creatis-ULTIM/PyMUST) es la implementación Python independiente.

## Qué se adquiere

Medio homogéneo, convexo genérico de 3,5 MHz, cuerda activa de 26 mm, 65 elementos,
radio 60 mm, emisión Hann, recepción uniforme, banda pulso-eco 45 % y atenuación
0,601 dB/cm/MHz. Discretización de elementos y pulso son estimados. La fuente
tiene y=0. **PyMUST 0.1.9 selecciona entonces su campo 2D**, aunque se suministren
altura de 13 mm y foco elevacional de 80 mm: esos dos parámetros no se aplican.
Esta referencia no mide foco en elevación ni espesor del corte. La descripción
anterior que atribuía desenfoque elevacional a otras profundidades era incorrecta
(decisión 288); las adquisiciones originales se conservan sin recalcularlas.

La referencia lateral v2 desplaza un blanco a través de un haz fijo y recibe
siempre en el punto nominal. Conserva RF por desplazamiento y los perfiles
complejos, de modo que varían **emisión y recepción**. El control de recepción
completa reutiliza exactamente la misma RF/IQ. La referencia axial reconstruye
la respuesta al blanco central. FWHM significa mitad de amplitud de envolvente
lineal (−6,02 dB), no mitad de potencia.

El piloto v1 emitía una vez y desplazaba solo la reconstrucción DAS. Se conserva
como negativo: su perfil lateral no era comparable con la sensibilidad dos vías
del modelo. No se atribuye su discrepancia al simulador.

PyMUST aplica F# respecto de las normales de los elementos convexos; el modelo
reducido utiliza una apertura limitada por profundidad y un ancho RX equivalente
k=1,3. Son políticas diferentes. A 90 mm, F#2,5 en PyMUST selecciona 35 elementos
y una cuerda de 13,8917 mm, frente al máximo de 26 mm del modelo. Por eso el informe
conserva también la recepción completa. No se ajusta F# para fabricar concordancia.

## Resultado observado y límites

Adquisición v2 de cinco casos, 81 desplazamientos laterales. Anchuras en mm:

| Blanco / foco | Axial PyMUST | Axial modelo | Lateral PyMUST F#2,5 | Lateral recepción completa | Lateral modelo |
| ------------- | ------------ | ------------ | -------------------- | -------------------------- | -------------- |
| 60 / 90       | 0,5760       | 0,6772       | 2,4674               | 1,3562                     | 1,5199         |
| 90 / 90       | 0,5999       | 0,7097       | 2,6374               | 1,8559                     | 1,9244         |
| 150 / 90      | 0,6910       | 0,7747       | 4,6497               | 3,3973                     | 3,8216         |
| 90 / 75       | 0,6050       | 0,7097       | 2,6993               | 1,8815                     | 1,9815         |
| 90 / 120      | 0,6075       | 0,7097       | 3,7948               | 2,1399                     | 2,1302         |

En el focal, duplicar la densidad de perfiles cambia el ancho lateral F# de
2,63740 a 2,63463 mm, el de recepción completa de 1,85595 a 1,85504 mm y el axial
de 0,599944 a 0,599936 mm. Es convergencia de muestreo de ese caso, no de todo el
solucionador ni de todas las condiciones.

Las diferencias incluyen política de apertura, pulso y procesamiento. No hay
un umbral de fidelidad ajustado a estas salidas. Estos datos orientan el bloque 4;
no acreditan todavía capas heterogéneas, quistes, flujo, moteado o imagen clínica.
Todos los casos observados son desarrollo; ninguno se reclasifica como reservado.

El cambio de rama se comprobó durante B5: con Y=0 el motor registró
`ElevationFocusing=false` y reprodujo RF/IQ originales exactamente. Una adaptación
aislada que conserva 3D para Y=0 coincidió exactamente con el límite Y=1e-8 m
del motor intacto. Esa adaptación es una referencia distinta; no convierte esta
adquisición v2 en 3D. El generador v2 comprueba la huella de `pfield.py` y declara
el modelo 2D; el comparador lo infiere para originales antiguos y rechaza una
declaración 3D bajo el mismo protocolo. Datos en
`../fidelity-next15-evidence/speckle/material-rf-17-zero-elevation-b/VERIFIED.json`.

## Piloto con un fantoma físico

En el [fantoma de hilos de DTU](https://courses.healthtech.dtu.dk/22485/ultrasound_data/convex_matrix_meas.html)
se reconstruyeron las emisiones B 59–72 de `duplex/B_mode/seq_0001` con los
retardos y posiciones de `parameters.mat`. El BK 8820e nominal de 3,5 MHz usa
excitación digital de 3,0 MHz, foco de 42,24 mm y RF a 17,5 MHz, con c = 1491 m/s.
Se restó la mediana por canal, se obtuvo la señal analítica y se aplicó retardo
y suma en el rayo central de cada emisión. Para el hilo a 44,5 mm, las anchuras
a media amplitud fueron 0,62 mm axial y 2,41 mm lateral con recepción Hann a F/2.
La recepción uniforme a F/2 dio 0,61 y 1,49 mm en la misma RF. El paso lateral
de adquisición fue 0,57 mm. Son perfiles de un hilo físico reconstruidos en
desarrollo, con apertura y compresión diferentes de las de la aplicación.

El convexo genérico en fundamental, con esa profundidad y foco, da 0,66 mm
axial y 1,30 mm lateral en su ley de haz. El cambio de 0,92 mm lateral entre las
dos reconstrucciones físicas muestra la sensibilidad a la apertura. Antes de
ajustar el modelo conviene igualar recepción y medir más hilos y planos. Quedan
pendientes la caracterización elevacional y un fantoma de flujo pulsátil lento.

### Banco por sector y profundidad

La comparación espacial de la respuesta del haz viene de la figura 1 de
[Haidour et al., Nature Communications, 2025](https://doi.org/10.1038/s41467-025-64911-z).
Del [estudio de angiografía 4D, Nature Methods, 2026](https://doi.org/10.1038/s41592-026-03314-4)
se toma la comparación del tiempo de vuelo según el medio y el cálculo de energía en una
ventana de eco. El banco usa el medio homogéneo que documenta DTU y su cuadrícula
de hilos a 10 mm. El resultado se usa para desarrollar el convexo genérico.

En las 129 emisiones de `duplex/B_mode/seq_0001`, los mismos canales de RF y
retardos programados producen dos reconstrucciones con Hann a F/2. Una usa
1540 m/s y la otra los 1490,9536 m/s registrados para el fantoma. Una tercera
usa 1490,9536 m/s con recepción uniforme a F/2, para separar el efecto de la
apodización. Para cada línea se usa el tiempo de emisión de su eje y se hace
retardo y suma compleja sobre todos los canales incluidos en recepción.

El registro usa siete hilos para fijar traslación y giro, con la escala fija.
El cálculo de separaciones excluye esos hilos y compara los mismos vecinos
consecutivos en las dos reconstrucciones Hann. Los picos se localizan en
ventanas con centro geométrico y se dejan sin medida si caen en el borde de
la ventana o su amplitud no duplica la mediana local. Las anchuras se miden a
media amplitud de la envolvente. La energía relativa integra su cuadrado en
±1,1 mm respecto al pico y utiliza el mismo hilo central como referencia.

| Separación de referencia de 10 mm | Pares | Error absoluto mediano a 1540 m/s | Error absoluto mediano a 1491 m/s |
| --------------------------------- | ----: | --------------------------------: | --------------------------------: |
| Axial                             |    73 |                           0,36 mm |                           0,06 mm |
| Lateral                           |    67 |                           0,47 mm |                           0,22 mm |

En M5 Max, la reconstrucción a 1491 m/s con Hann localizó 104 de 111 posiciones
evaluadas. Reducir el paso radial de 0,05 a 0,025 mm cambió los cuatro errores
medianos en menos de 0,004 mm. En los 99 hilos con anchuras completas en las dos
aperturas, la anchura lateral mediana fue de 2,60 mm con Hann y de 1,84 mm con
recepción uniforme. El modelo nominal del simulador da 2,44 mm para esas
profundidades, con una curva distinta por profundidad. Su mediana axial es
0,72 mm, frente a 0,43 mm en ambas aperturas del fantoma. El contraste utiliza
un único equipo, foco y sector de ±20,17°, con un pulso de excitación de 3 MHz.
Las diferencias incluyen procesamiento y equipo. La energía es relativa
al eco de referencia y recoge también la ganancia de la adquisición.

Con el ZIP original de DTU y Python con NumPy y SciPy, desde el checkout:

```sh
python tools/fidelity/dtuWirePhantom.py --archive /ruta/phantom_matrix_files.zip --out /ruta/banco-nuevo
node --import tsx tools/fidelity/dtuWireModel.ts /ruta/banco-nuevo/report.json > /ruta/banco-nuevo/model.json
python tools/fidelity/dtuWirePhantom_test.py
```

`report.json` incluye la cobertura, coordenadas y mediciones por hilo.
`envelopes.npz` conserva las tres envolventes lineales sobre la misma rejilla.
`model.json` agrupa las mediciones por profundidad y ángulo con las leyes
del haz B fundamental del checkout, para comparar candidatos contra la misma RF.

### Ajuste de la apertura de recepción en B

La decisión 461 abrió la recepción B hasta `min(27 mm, r/3,3)`. La ley anterior
usaba `min(26 mm, r/2,5)`. El número F mínimo mayor limita el cono somero y
ensancha su respuesta lateral. La cuerda máxima de 27 mm recupera algo de
resolución a partir de unos 90 mm. Es la misma apertura en la PSF, la penumbra y
la refracción de las luces; la emisión y el paso axial se calculan con sus propias leyes.
El Doppler usa su perfil de banda estrecha. La elección de número F y apertura
efectiva sigue el modelo de recepción dinámica de
[Perrot et al.](https://doi.org/10.1016/j.ultras.2020.106309).

Se buscaron cuerdas de 26 a 27,8 mm y números F de 2,50 a 3,80 con las filas pares, minimizando el error lateral
por banda de profundidad hacia el centro geométrico de las dos respuestas DTU
y penalizando el exceso fuera de ellas. Se conservó el factor de ponderación
equivalente del modelo y las guardas de PSF y cobertura de la apertura.
Quedan 66 de los 99 anchos del modelo entre las dos reconstrucciones
físicas del mismo hilo, frente a 40 antes. En las 51 mediciones de filas impares
excluidas del ajuste la cifra pasa de 19 a 30. Entre 20 y 60 mm se pasa de 3 a 20
de 21. Entre 120 y 140 mm se pasa de 1 a 3 de 22.

| Profundidad radial | Hilos | DTU uniforme | Antes | Ajustado | DTU Hann |
| ------------------ | ----: | -----------: | ----: | -------: | -------: |
| 20–40 mm           |     9 |         1,50 |  1,34 |     1,63 |     2,21 |
| 40–60 mm           |    12 |         1,48 |  1,39 |     1,72 |     2,29 |
| 60–80 mm           |    15 |         1,56 |  1,72 |     2,02 |     2,39 |
| 80–100 mm          |    16 |         1,78 |  2,24 |     2,16 |     2,53 |
| 100–120 mm         |    21 |         2,08 |  2,84 |     2,73 |     2,76 |
| 120–140 mm         |    22 |         2,28 |  3,49 |     3,37 |     2,93 |
| 140–160 mm         |     4 |         2,66 |  3,85 |     3,71 |     3,46 |

Medianas de anchura lateral a media amplitud, en mm, con el foco DTU a 42,24 mm.
En las bandas más profundas el modelo sigue por encima de la mediana Hann.
DTU mide un solo transductor en fundamental. La aplicación en armónica utiliza
la misma geometría y sus propias frecuencias. El contrafactual visual es un
barrido hepatorrenal de s0028 a 140 mm y foco a 90 mm, con diez pares por modo de
frecuencia, un ciclo tranquilo y dos abanicos de ±5°.

### Recepción profunda en fundamental con un segundo foco

El ZIP de [DTU](https://courses.healthtech.dtu.dk/22485/ultrasound_data/convex_matrix_meas.html)
incluye 129 RF distintas en el bloque `duplex/duplex_flow/seq_0001`, con la misma sonda
convexa BK 8820e y el mismo fantoma. Los metadatos registran una transmisión fija sobre
el eje a 105,60 mm, con excitación a 3 MHz. El barrido B completo tiene un foco a 42,24 mm.

Se usan las posiciones de los hilos registradas con el barrido B. Para cada hilo, el tiempo
de transmisión se mantiene fijo y se desplaza la recepción con los retardos de los
192 canales registrados. Se mide la anchura a media amplitud con Hann y peso uniforme
sobre la misma apertura de recepción dinámica F/2 del banco anterior. Las dos mitades
intercaladas del bloque concuerdan dentro de 0,001 mm en estos hilos de un fantoma estático.
El bloque de foco fijo caracteriza la recepción en una dirección. La PSF de ida y vuelta
se contrasta con el barrido de 42,24 mm.

| Hilo radial | Rx Hann 105,60 | Rx modelo antes → después | B Hann 42,24 | B modelo antes → después |
| ----------: | -------------: | ------------------------: | -----------: | -----------------------: |
|   124,78 mm |           2,35 |               3,23 → 2,90 |         2,81 |              3,17 → 2,86 |
|   134,78 mm |           2,41 |               3,54 → 3,18 |         2,93 |              3,48 → 3,14 |

La decisión 463 abre la recepción fundamental hasta `min(30 mm, r/3,3)`. Ambas leyes
coinciden hasta 89,1 mm. En el barrido completo, la mediana de 120–140 mm pasa de
3,37 a 3,04 mm, con Hann a 2,93 mm. Las anchuras comprendidas entre las dos reconstrucciones
pasan de 3 a 9 de 22 en esa banda y de 66 a 84 de 99 en todo el conjunto. En armónica
se usan 27 mm, la cuerda de la decisión 461. La adquisición física se hizo en fundamental.
La integral de penumbra y la búsqueda de obstáculos comparten un alcance de 43 líneas
en TypeScript y GLSL. La mirada a 8° requiere 41 con la apertura nueva y la prueba
conserva dos líneas de margen.

La antigua comparación espectral usaba la apertura de recepción Doppler como referencia.
La prueba exige el margen del 5 % a 90, 120 y 150 mm con la misma apertura de recepción
en los dos términos, para aislar la bajada espectral y la apodización de emisión.
Las cotas absolutas y el crecimiento de la anchura se verifican por separado.

El barrido pareado hepatorrenal de s0028 usa B fundamental compuesto, 160 mm de profundidad,
foco 120 mm, un ciclo tranquilo y dos abanicos de ±5°. En el bucle real del M5 Max con Metal
se alternó el orden de versiones y se invirtió en la segunda tanda. Los 12 estados con sonda
quieta dieron 288 de 288 lecturas a 60 fps por versión. La mediana GPU fue de 4,40 → 4,20 ms
por cuadro y el p95, de 5,55 → 5,81 ms. Ocho pares con abanico en vivo dieron 144 de 144 lecturas
a 60 fps por versión, una mediana GPU de 4,97 → 5,02 ms y un p95 de 5,60 → 5,88 ms.
La mediana del cambio por par fue −2,36 % con sonda quieta y +0,44 % en movimiento. En movimiento
fue −3,66 % en una tanda y +2,71 % en la otra.

Para reproducir la medida de recepción con el informe B del banco anterior:

```sh
python tools/fidelity/dtuWireSecondFocus.py /ruta/phantom_matrix_files.zip /ruta/report.json /ruta/foco105.json
```

### Pulso axial para M

El ensayo previo de un pulso de σ 0,23 mm para B fundamental acercó la anchura del impulso a la de los hilos.
En SwiftShader, el banco de textura hepática dio desviación 12,4926 frente a su cota de 12,5. Esa propuesta no
entró en el B ordinario. La decisión 494 usa el pulso corto solo en modo M, tanto en la franja como en su imagen guía.
La banda del eco de la armónica se transporta con la misma fórmula del filtro de recepción.
[Fantoma DTU](https://courses.healthtech.dtu.dk/22485/ultrasound_data/convex_matrix_meas.html)

A 114 mm y 87° en la cava de s0028, el eco de la pared posterior aparece en su sitio en B antes de convolucionar.
A 0,9 mm dentro de la luz, el campo crudo es de alrededor de 0,0003 y crece a cerca de 0,004 tras el pulso.
También se ensayaron una sola mirada, fundamental y varios focos. El eco persiste con una sola mirada en apnea.

Con la misma línea, semilla, fase y pose a 190 mm y foco a 85 mm, se adquirieron dos franjas armónicas compuestas
de 572 columnas por versión. Las cuerdas geométricas coincidieron en cada instante analizado. Entre 0,4 y 1,5 mm
dentro de la pared posterior, el gris mediano pasó de 63 a 56,5 con respiración profunda, y de 51,5 a 45 con un
abanico de ±2,5° en apnea. En el primero, la discrepancia mediana del diámetro leído en la franja pasó de 1,59
a 1,50 mm. Sigue habiendo resolución finita. En tres pares por maniobra en el bucle real con Metal, las
96 lecturas de cada versión dieron 60 fps. Las medianas GPU fueron 6,47 → 6,23 ms y 3,65 → 3,48 ms.
La figura 1 de Finnerty et al. sirvió como referencia visual del mismo par de modos de adquisición.
[Ecografías de participantes sanos](https://escholarship.org/content/qt1638r0nf/qt1638r0nf_noSplash_fbfaa1480d9ae92af701be22d131114e.pdf)

## Ejecución y evidencia

El entorno Python es opcional y separado de la aplicación. Sus versiones y
wheels quedan fijados en `tools/fidelity/independentPsf.requirements.txt` y
`independentPsf.runtime.json`; conservar los wheels originales bajo `wheels/`
junto al manifiesto. La referencia registrada usa Python 3.13 en macOS arm64.
Otro sistema requiere registrar su propio entorno, no fingir identidad binaria.
El LICENSE distribuido y el repositorio de PyMUST indican LGPL-2.1; METADATA del
wheel indica LGPL v3. Se conservan ambas observaciones y las licencias originales;
esta herramienta no incorpora ni redistribuye ese código dentro de la aplicación.

Preparación opcional en el sistema registrado, sin instalar paquetes en la aplicación:

```sh
python3.13 -m venv /ruta/runtime/venv
/ruta/runtime/venv/bin/python -m pip download --only-binary=:all: --require-hashes \
  -r tools/fidelity/independentPsf.requirements.txt --dest /ruta/runtime/wheels
/ruta/runtime/venv/bin/python -m pip install --no-index --require-hashes \
  --find-links /ruta/runtime/wheels -r tools/fidelity/independentPsf.requirements.txt
cp tools/fidelity/independentPsf.runtime.json /ruta/runtime/independentPsf.runtime.json
```

Con ese entorno preparado y una carpeta de evidencia fuera del checkout:

```sh
/ruta/venv/bin/python tools/fidelity/independentPsf.py \
  --runtime-manifest /ruta/runtime/independentPsf.runtime.json \
  --out /ruta/evidencia/nueva --cases all
/ruta/venv/bin/python tools/fidelity/independentPsfVerify.py \
  /ruta/evidencia/nueva/reference.json > /ruta/evidencia/nueva/raw-verification.json
tools/workspace/run.sh npm run fidelity:psf -- \
  --input /ruta/evidencia/nueva/reference.json \
  --verification /ruta/evidencia/nueva/raw-verification.json \
  --out /ruta/evidencia/nueva/comparison.json
```

`--spacing-scale 0.5` adquiere un control con doble densidad de perfiles. El
generador no sobrescribe una carpeta; el comparador tampoco sobrescribe un
informe. El verificador enlaza posiciones y envolventes JSON con arrays NPZ,
además de los hashes. Cambiar un perfil manteniendo intacto el NPZ debe fallar.
El recibo comprueba consistencia de archivos, no autentica su origen físico.

Los originales, licencias, wheels, fuentes ejecutadas, comparaciones y negativos
de esta entrega están en `../fidelity-next15-evidence/`, carpetas
`reference-runtime`, `psf-pymust-v2-five-01` y `psf-pymust-v2-convergence-01`.
El fixture compacto versionado procede del focal real y prueba la extracción
sin instalar PyMUST en cada CI. Un fixture aprobado no equivale a ejecutar otra
adquisición independiente.
