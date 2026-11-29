# Adquisición del tronco portal: bifurcación y signo Doppler

## Pregunta y mecanismo

Una banda al otro lado de la línea de base no demuestra por sí sola inversión
hepatófuga. El signo del desplazamiento Doppler depende de la proyección del
vector de velocidad sobre el haz. Dos ramas hepatópetas con direcciones
distintas pueden aportar signos opuestos dentro de una puerta que cubre su
bifurcación. También intervienen ruido, aliasing y transitorios.

La investigación local mantuvo fisiología, semilla, longitud de puerta de 6 mm,
filtro de 15 Hz y la misma cadena IQ. Comparó posiciones anatómicas con distinta
distancia al extremo del tronco. Las escalas más altas no eliminaron por sí solas
la energía contralateral: no bastaba atribuir todo a aliasing.

## Ensayo exploratorio, no calibración clínica

Dos cuerpos, sano y congestión grave, apnea espiratoria, adquisición de 6,5 s
tras 30 s del modelo, Nyquist ±50 cm/s. Pesos de identidad del volumen de muestra
no equivalen a potencia espectral: se informan por separado.

| Escenario       | Distancia mínima probada | Fracción del tronco | Vmáx/Vmín observadas, cm/s |      PF |
| --------------- | -----------------------: | ------------------: | -------------------------: | ------: |
| Legacy sano     |                     0 mm |               100 % |                16,89/14,54 | 14,98 % |
| Legacy grave    |                     0 mm |              66,7 % |                 24,91/6,43 | 74,19 % |
| Legacy grave    |                     5 mm |              ≈100 % |                 19,65/5,35 | 72,80 % |
| Referencia sano |                     0 mm |              67,0 % |                22,18/17,61 | 20,28 % |
| Referencia sano |                    10 mm |               100 % |                17,34/14,54 | 15,45 % |

Cifras de una realización determinista, no medias poblacionales humanas.
Vmáx, Vmín y PF son resúmenes por latido: la PF agregada no se recalcula a
partir de los dos extremos agregados.
El barrido geométrico inicial solo estima mezcla espacial instantánea; la IQ
incluye advección y población histórica. Integrar todo un semiplano suma ruido
y exagera la aparente inversión: al exigir 6 dB sobre el suelo y restar ese
suelo, el exceso negativo/positivo del grave legacy cambió de −10,8 a −17,3 dB
al usar el margen de 5 mm. Esto apoya una contribución de las ramas; no demuestra
que toda señal contralateral sea suya ni que el ruido restante deba borrarse.

## Cambio propuesto y límites

El visor automático exige al centro portal una distancia material de al menos
una longitud de puerta (6 mm) respecto al extremo de bifurcación (desde la decisión 294, ≥ 20 mm con un ángulo de hasta 60° en toda selección automática). Es una guarda
geométrica experimental, no un umbral clínico publicado. Mantiene calibre,
flujo, retrodispersión, ganancia, escala y longitud de muestra. No recorta bins
negativos ni impide inversión fisiológica. No cambia cómo el alumno coloca
manualmente la puerta ni los criterios de aceptación de sus capturas.

El selector de puertas admite una restricción opcional y devuelve null si
ningún candidato la cumple; no escoge arbitrariamente un candidato rechazado
con puntuación cero. La disponibilidad se prueba en apnea en todos los casos
y ambos cuerpos; cuatro cadenas IQ comprueban predominio del tronco y patrón
conservado en sano/congestión. No acredita todas las fases respiratorias.

## Fuentes de técnica

- Polish Ultrasound Society, 2015, DOI 10.15557/JoU.2015.0018:
  https://pmc.ncbi.nlm.nih.gov/articles/PMC4579749/
  Recomienda examinar trayecto y ramas, optimizar el ángulo y controlar la
  respiración. No aporta el margen de 6 mm de esta implementación.
- University of Washington, protocolo portal, revisión julio de 2024:
  https://depts.washington.edu/usrad/wordpress/wp-content/uploads/2024/07/PVT-Abdominal-Doppler-Protocol-7.24-3.pdf
  Documenta por separado tronco y ramas y exige corrección angular al medir
  velocidades clínicas. Las cifras del simulador anteriores son axiales,
  sin esa corrección; no deben compararse directamente con sus referencias.

## Maniobra pareada de s0028 y ventana PW a baja PRF

En la ventana subcostal del adulto sano se capturaron diez instantes de un
ciclo tranquilo de 4,29 s, con abanico de ±5°, profundidad de 15 cm y la misma
pose, semilla y mandos en ambas versiones. Los cuadros Color se adquirieron a
petición en esos instantes para registrar el mismo plano. Cada píxel del sector
se llevó al marco material del
[TAC original de s0028](https://zenodo.org/records/22688904); los contornos
se calcularon con las máscaras de hígado, cava y porta/esplénica del conjunto.
El tronco se alarga en plano al principio y cerca del pico inspiratorio.
Cerca de +5°, ya en espiración, el corte pierde el tronco y Color aún muestra
otros vasos. Los mapas de tejido y vaso fueron idénticos antes y después.
Las diez parejas B difirieron hasta 2/255 y las diez Color hasta 4/255 por canal.

La [ventana subcostal en un voluntario de DTU](https://courses.healthtech.dtu.dk/22485/ultrasound_data/convex_in_vivo_liver.html)
muestra un lumen alargado con paredes brillantes y un vaso redondo más profundo.
En el simulador el lumen se ve más negro y las paredes más continuas. Las
[figuras 21 y 25 de Assavapokee et al.](https://link.springer.com/article/10.1186/s13089-024-00396-z)
sirven como referencias de desarrollo para ubicar la puerta con Color y
reconocer el acercamiento a la línea de base en PW grave.

Para aislar la resolución temporal, se comparó exactamente la misma IQ
sintética a ±8 cm/s con ventanas de 246 y 62 ms. De 108 señales con valle en
cero, 76 frente a 3 se aceptaron como exactas con un error superior a 15 puntos
de PF. Con la nueva ventana hubo 18 cotas inferiores, 87 capturas sin medida
y 3 exactas todavía subestimadas, todas con PF de rango grave. Otros 216 controles
con velocidades mínimas de 0,5 o 0,7 veces el pico produjeron 205 lecturas dentro de
15 puntos y 11 rechazos. La ventana reduce el promedio temporal a costa de
aumentar el paso de 0,125 a 0,5 cm/s al usar 2,5 MHz.

El TAC registra geometría. Los [perfiles del fantoma de hilos](independent-psf.md#piloto-con-un-fantoma-físico)
aportan una referencia física para el modo B.
Los clips ya consultados se usan en desarrollo; el lote independiente para
[evaluación ciega](human-validation.md), los participantes y la calibración de
velocidades absolutas siguen pendientes.

## Recuperación de cotas en la porta lenta

En el M5 Max se pasaron las mismas columnas PW a ambos estimadores. Se repitieron
las 324 señales IQ del ensayo de resolución con escala ±8 cm/s y ventana de 62 ms
en los dos candidatos. La cota está por debajo de la PF de referencia de cada
latido y no asigna una Vmín. La calidad previa, el signo y el filtro adquirido
siguen condicionando la lectura.

| 108 capturas con valle en cero | Ventana adaptativa | Con recuperación |
| ------------------------------ | -----------------: | ---------------: |
| Cota inferior                  |                 18 |               31 |
| Sin medida                     |                 87 |               74 |
| Exacta con error >15 puntos    |                  3 |                3 |

Los tres errores corresponden a las mismas capturas. Los 216 controles retienen
205 lecturas dentro de 15 puntos y 11 sin medida. Una variante que aceptaba
la banda lenta por sí sola confundía un reflector con sangre al perder la puerta.
Por eso `spectralMeasure` exige una banda direccional que supere su fondo del
mismo latido y observe flujo intermedio al entrar y salir del valle.
En los 1.380 pares totales se incluyeron cambios de frecuencia, ruido, anchura
del valle, pérdidas de puerta y movimiento tisular. No aparecieron nuevas
lecturas exactas fuera de 15 puntos ni cotas que excedieran la PF de referencia.

Un segundo recorrido aplicó la ruta de Capturar con los cuatro últimos
latidos y el mismo espectro, sin usar el registro geométrico de la puerta.
En las 108 señales con valle en cero también recuperó 13 respecto a su base
(19 a 32 cotas, 82 a 69 sin medida y las mismas siete lecturas erróneas).
Tampoco aparecieron nuevos errores en el resto de ese recorrido.
