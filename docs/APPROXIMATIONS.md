# Aproximaciones y parámetros pendientes de calibración

Todo lo listado aquí está etiquetado en el código como `[EXTRAPOLACIÓN PROPIA]` o
`NEEDS_CALIBRATION`. La regla de la guía (§1) es: no inventar valores clínicos; usar un valor
razonable, etiquetarlo y documentar cómo corregirlo. La base de conocimiento (secciones y tablas
citadas) es la referencia.

## Fisiología (`src/physiology`)

| Elemento                                 | Aproximación                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Por qué                                                                                                    | Cómo calibrar                                                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Presión de AD                            | Media de lazo cerrado (decisión 79) + forma de onda prescrita: gaussianas a/c/x/v/y centradas por latido con su área sobre el RR nominal y transiciones que empiezan en cada R (el RR propio no se conoce hasta la R siguiente, que cierra la tricúspide y apaga el descenso y en 30 ms; decisión 442) + onda sistólica por IT, con la carga del lazo congelada por latido, + modulación pleural. Sin intervenciones la media es la del caso.                                                                                                                                    | El lazo en la media conserva los casos calibrados; el contorno permite variar cada mecanismo por separado. | Sustituir por cámara activa + tricúspide con conductancia regurgitante; ajustar amplitudes contra registros de presión con ECG. |
| Lazo cerrado (`circulation.ts`)          | Cruce de RV = (Pmsf − PAD)/R_RV con GC = f_A·GCmáx·(1 − e^(−Ptm/k)). Pmsf₀ = Σ C·P / Σ C de los compartimentos de la red (+ arteria de 1,5 mL/mmHg), R_RV = (Pmsf₀ − PAD₀)/GC₀; Starling por el punto del caso con pendiente 61 mL·FC·fVD·(1 − 0,7·IT)/(Ptm + 2); poscarga de la PEEP 1,5 %/cmH₂O con Ees/Ea = 2·fVD; la PAM de la red sigue al gasto con la resistencia constante.                                                                                                                                                                                              | Sano en la pendiente (+18 % de gasto con 500 mL), grave en la meseta (+3 %); PEEP 10: −19 % en el sano.    | Pmsf por pausas inspiratorias o por el brazo; respuesta a la elevación de piernas; presión arterial con y sin barorreflejo.     |
| IT funcional y rigidez auricular         | Siguen al llenado por volumen (la PAD con la PEEP del caso): IT = IT₀·(f + (1 − f)·(Ptm_V/Ptm₀)³) (recortada a 1), con f la parte orgánica del caso (0; 0,8 en el refractario y 0,9 en la IT grave, decisión 571); rigidez 1 + 0,04·(PAD_V − 5). La PEEP no las cambia.                                                                                                                                                                                                                                                                                                          | −500 mL llevan la grave de S invertida a S < D (IT 0,70 → 0,37).                                           | Orificio regurgitante efectivo antes y después de diuréticos o ultrafiltración; respuesta de la onda v a la carga.              |
| Intervenciones                           | Líquidos: primer orden con τ 10 s (bolo) y 40 s (diurético) en tiempo docente ×30, un acumulador por τ; el volumen entra en los compartimentos de la red (sube su presión con la Pmsf); PAD ≥ 2 mmHg con PEEP 0 y llenado ≤ 30, dentro de −1000/+1500 mL, con la holgura en el peor caso. PEEP: τ 3 s, 0–20 cmH₂O.                                                                                                                                                                                                                                                               | Efecto visible en 1–2 min de simulación.                                                                   | Curvas reales de PAD y gasto tras un bolo o un diurético; la redistribución al intersticio.                                     |
| Amplitudes a/x/v/y/IT (`rightAtrium.ts`) | a 3,4, x 5,2·VD·(1−0,65·IT), v 1,8, y 2,4, IT 9·IT² mmHg, escaladas por 1/complianza y 1+0,04·(PAD de llenado−5).                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Reproducen S/D ≈ 1,4 y A −4 cm/s en el sano y S invertida con IT 0,7 + VD 0,3.                             | Digitalizar trazados de AD y suprahepática simultáneos (D.10) y ajustar por mínimos cuadrados.                                  |
| Tiempos mecánicos (`rhythm.ts`)          | A en P+120 ms; x en R+0,16·s; v en R+0,35·s; y en R+0,46·s; fin de T en R+0,4·s, con s=√(RR previo/0,8) (`Beat.systoleScale`, decisión 420): la sístole sigue al ciclo que la precede y la R siguiente solo acorta la diástole: tras una pausa recorta la D y apaga el descenso y (442). En FA el RR siguiente es ≥ max(0,3 s; 0,4·s + 0,05 s), sin R sobre T [EXTRAPOLACIÓN PROPIA]. La eyección y el llenado ventricular siguen el RR previo; solo la patada auricular termina en la R siguiente. Las colas gaussianas de las ondas de un latido asoman ≈ 0,1 s antes de su R. | Tabla ilustrativa D.3 de la base.                                                                          | Onoda 2025 y registros propios; ley de duración sistólica por frecuencia.                                                       |
| Red venosa (`venousNetwork.ts`)          | R_pv 0,2; C_sp 40; C_h 12·exp(−(P−1)/12); R_hv 0,06, L_hv 0,004; R_lb 0,08, C_lb 60; nodo cavoauricular R 0,01; VCI R 0,03, L 0,0015.                                                                                                                                                                                                                                                                                                                                                                                                                                            | Caudales 1,0 L/min portal, 0,3 arterial hepático; suprahepáticas casi a presión auricular (B.2).           | Modelos eléctricos hepáticos (Debbaut) y medidas de flujo/presión; comprobar orden de magnitud de τ.                            |
| Rigidización sinusoidal                  | dV/dP = C₀·exp(−(P−P_ref)/k) con k 12 mmHg.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | La transmisión portal aumenta en congestión sin ajustar por caso (D.7).                                    | Elastografía/presiones en hepatopatía congestiva.                                                                               |
| Ley de tubo de la VCI                    | D = 30·σ(Ptm/3) + 0,1·Ptm⁺ mm; sección elíptica con aplanamiento 0,2·(1−σ((Ptm−4)/3)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Sano 18,7/11,3 mm con colapso 39 %; congestión 31,4/27,5 mm.                                               | Cine de VCI en eje corto con presión (B.2, B.4).                                                                                |
| Arteria hepática                         | Caudal = (P_art−P_h)/R·(1+1,1·p)/(1+1,1·p̄), con p̄ la media móvil causal del pulso (τ 3 s, desde la media a la FC nominal): media 1 a cualquier FC, el IR no cambia y el pico no sigue a la pausa que viene (decisiones 420 y 442). La presión que entra en el esplácnico y el cuerpo inferior es P̄ + 18·(p − p̄); la aorta conserva el pulso crudo (313/314).                                                                                                                                                                                                                     | IR ≈ 0,65.                                                                                                 | Registros propios.                                                                                                              |
| Lecho renal                              | R_art 3,75 (20 mL/s totales), factor de pulso 0,8 en la red (IR 0,53, igual en los tres casos) y 1 en el Doppler arterial (IR 0,60, 297), los dos normalizados por la media móvil causal del pulso, (1+g·p)/(1+g·p̄) (442): el Doppler conserva la media de la red a cualquier FC (420), C_k 4,5 mL/mmHg, vena renal R 0,1 / L 0,002 a la VCI, más resistencia de alto flujo (610); 5 % del caudal de un riñón por interlobar representada (decisión 127; territorio/área provisional, no fracción anatómica humana medida).                                                      | Sano continuo (mín/máx ≈ 0,4), congestión monofásica, sin reglas.                                          | Registros de vena interlobar con presión venosa central (D.9).                                                                  |
| Respiración                              | Inspiración 40 %, espiración 50 %, pausa 10 %; pleural −5 cmH₂O + −3 cmH₂O·v; abdominal +1 mmHg·v; PEEP transmitida 40 % a la pleura en los dos modos (con respiración espontánea es una CPAP); lo que sube la PAD y baja el gasto lo da el lazo cerrado (decisión 79); excursión 10 mm (tranquila) / 30 mm (profunda). Al cambiar de maniobra suelta antes el aire por una cúbica, en ≤ 0,4 ciclos (decisión 536).                                                                                                                                                              | B.4, B.6, D.6.                                                                                             | Registrar presión esofágica/abdominal y ecografía seguida.                                                                      |
| Sección de la VCI observada              | Diámetro AP del compartimento abdominal (no del segmento a 2 cm de la confluencia).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | El compartimento es único.                                                                                 | Compartimento retrohepático separado con su propia ley.                                                                         |
| Aorta                                    | Caudal ilustrativo 80+190·pulso mL/s, conservado al dilatar la luz: v=Q/(Aref·sAo²). Decisión 313: ΔD nominal 1,6 mm sobre Ddiastólico 20 mm (8 %), referencia fija del contorno arterial real; 2,0 mm falla PSV vigente (82,43 < 83,5 cm/s); 1,6 y 1,2 pasan. EXTRAPOLACIÓN PROPIA / NEEDS_CALIBRATION, sin ajuste por caso/edad ni normalización futura. Ramas fijas; velocidad radial de pared excluida de Doppler. Ley de distensión pulsátil relativa a diástole: no modela dilatación por el componente medio de PA ni almacenamiento arterial.                            | No forma parte de VExUS.                                                                                   | —                                                                                                                               |
| Casos trampa (`src/cases`)               | Cada trampa es un caso de referencia con solo el confusor (decisión 82): PIA 16 y PAD 14; IT 0,9, PAD 8,8 y VD 0,7; presión positiva con PEEP 12, FR 16 y PAD 8,4; resistencia intrahepática ×5 y distensibilidad 0,6. La cirrosis del modelo es esa resistencia (≥ 2 en `cases.test.ts`).                                                                                                                                                                                                                                                                                       | Discordancia robusta en respiración tranquila y en apnea; controles sin el confusor.                       | Casos publicados con PAD medida (PIA, IT, PEEP, gradiente portal).                                                              |
| Porta invertida (`src/cases`)            | La congestión grave con IT 1,0 y PAD 22 (decisión 394): la onda v gigante invierte la porta en sístole (−15 a +27 cm/s, PF 130–155 %).                                                                                                                                                                                                                                                                                                                                                                                                                                           | Los tres territorios graves y la VCI dilatada salen del motor; control: el caso grave no la invierte.      | Casos publicados con PAD, IT y Doppler portal medidos en el mismo paciente.                                                     |

### Presión y amplitud Doppler (612)

En D, la insuficiencia tricuspídea y la presión auricular cambian el pulso que llega al riñón y la inversión portal.
La [comparación tras 610](evidence/ola3-presion/despues-presion-1280x720.png) muestra oscilaciones del motor.
La fracción renal de volumen retrógrado sobre anterógrado sigue alrededor del 40 %. Es un resultado pendiente de calibración humana.
El RVSI mide la fracción de tiempo sin drenaje venoso y puede diferir de ese cociente de volúmenes.

En el banco PW, con la misma puerta y cinco tomas solapadas en apnea, se pliegan a ±40 cm/s la porta de D y la suprahepática de E.
A ±64 cm/s en el banco de señal, sin el límite de tiempo del tríplex, se midieron 37,1–38,1 cm/s en la porta y 43–44 cm/s de D diastólica en E.
La primera excede los 16–33 cm/s de diez pacientes con presión derecha elevada de [Shih y cols.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4611553/).
La segunda supera los 23,1 ± 6,0 cm/s de voluntarios sanos de [Sudhamshu y cols.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4100667/).
La IT masiva con inversión portal y la hipertensión abdominal con fallo derecho requieren comparadores propios. Las diferencias de ángulo,
respiración y población limitan la comparación. Se conserva la incertidumbre sobre ambos extremos sin imponer máximos diagnósticos.

Cuando el campo impide ampliar la escala PW, el aviso de plegado propone dejar al menos 15 mm tras el extremo de la puerta y
redondear hacia arriba al centímetro (613). Es un margen docente para conservar algo de contexto. El cambio manual de campo puede
recortar la caja de Color o modificar el foco. La nueva señal se evalúa de nuevo, sin prometer que esa profundidad evite el plegado.

### Dispersión en las suprahepáticas y la porta (618)

[EXTRAPOLACIÓN PROPIA] En [voluntarios sanos](https://pubmed.ncbi.nlm.nih.gov/1395374/) el Doppler de las suprahepáticas
es pulsátil y refleja el ciclo cardíaco. En la porta, [un estudio de 46 voluntarios y 69 pacientes con cirrosis](https://pubmed.ncbi.nlm.nih.gov/11180179/)
distingue la distribución transversal y la evolución temporal del caudal. Estos trabajos no calibran la ley temporal propuesta aquí.

Para representar la inercia, el perfil radial normalizado de 616 usa aquí n = n₀ + (u − m)/(u + m).
La rapidez u es el valor absoluto de Q/A en la suprahepática derecha (n₀ = 3) o en el tronco portal (n₀ = 4).
Cada territorio tiene su propia media exponencial m hasta el instante actual. El reparto fijo y la escala común
de las ramas permiten compartir el cambio relativo dentro de cada territorio. Al arrancar se iguala m a u. Si ambas son cero se usa el perfil basal.

La escala de tiempo R²/(24ν) toma el coeficiente de la corrección central de 616 como referencia dimensional, con
el radio equivalente del área actual del vaso de referencia y los mismos supuestos de viscosidad. Son 0,34 s a 5,6 mm.
La normalización acota n entre 2 y 4 en suprahepáticas y entre 3 y 5 en la porta. Se supone el mismo retardo para todas las ramas. La velocidad se aplana
cuando u supera su media reciente. El campo sigue el signo de Q y se anula con él. No se representa contraflujo
cerca de la pared ni una solución completa de flujo pulsátil. La anchura de la banda adquirida depende también
del ángulo, del haz y de la posición de la puerta. Pendiente de calibración con registros humanos.

En el banco de señal de s0028 se tomaron 7 s en apnea tras 30 s, puerta de 4 mm, filtro de 20 Hz y escala de ±40 cm/s
(±64 en la suprahepática de E y la porta de D). En A, el cociente entre desviación espacial y rapidez media pasó
de 0,500 fijo a 0,474–0,577 en la suprahepática derecha, y de 0,447 fijo a 0,446–0,449 en el tronco portal.
En las columnas PW entre el 65 y el 83 % del máximo de la rapidez media suprahepática, la desviación ponderada por potencia
del ascenso y descenso pasó de 4,21 y 4,64 a 3,98 y 4,22 cm/s (restando ruido de recepción y omitiendo |v| < 2,5 cm/s).
Es una comparación interna separada de las capturas de consola. No demuestra mayor exactitud de la medición.

Con la semilla basal se mantuvieron los patrones de A–H. En C (fibrilación auricular), con semillas 0, 701, 490 y 47,
las pulsatilidades portales fueron 33,07 / 34,16 / 28,18 / 27,73 % antes y 31,16 / 34,29 / 32,54 / 25,33 % después.
La referencia interna fue 35,75 / 31,46 / 31,15 / 32,82 %. La última toma sigue por debajo del umbral del 30 %.
La variabilidad de una adquisición corta en FA limita la interpretación cerca del corte.

### Variabilidad de la pulsatilidad portal (620)

La PF de la consola es la mediana de 100 × (Vmáx − Vmín) / Vmáx por latido. El rango muestra el mínimo y el máximo
de esas PF, sin extrapolar a otros latidos. En las cotas por filtro de pared se muestran los extremos de las cotas.
Antes de revisar el intento no se indican cortes ni clases. La fila de revisión pide repetir cuando los latidos cruzan un corte (634).

[Banco de señal](evidence/ola4-fa/pulsatilidad-portal.csv) sobre s0028. Se estabilizó 30 s en apnea espiratoria y se
adquirieron 7 s con foco a 100 mm, puerta de 4 mm, filtro de 20 Hz, ±40 cm/s y sin corrección angular. Para los
mismos cuatro ciclos completos de cada toma se compararon la envolvente PW y los extremos por latido del tronco
portal en el eje (618) y en la velocidad media de sección Q/A. Todas las tomas fueron aceptadas. Los errores
absolutos medios (EAM) están en puntos porcentuales. El desplazamiento se aplica a la semilla del caso.

| Caso y plano                | Desplazamientos | EAM eje | EAM Q/A | Distinta clase que Q/A al 30 % | Rango cruza 30 % |
| --------------------------- | --------------- | ------: | ------: | -----------------------------: | ---------------: |
| C, intrahepático a 94,79 mm | 1801–1824       |    2,30 |    3,46 |                           4/24 |            21/24 |
| C, misma puerta             | 3101–3116       |    2,22 |    3,37 |                           4/16 |            11/16 |
| C, 0,5 mm más profunda      | 3101–3116       |    2,18 |    3,28 |                           4/16 |            11/16 |
| C, subcostal a 90 mm        | 4101–4116       |    1,77 |    2,41 |                           4/16 |            11/16 |
| A, intrahepático a 94,79 mm | 4101–4110       |    1,42 |    0,93 |                           0/10 |             0/10 |

Los 16 desacuerdos de C están entre los 54 registros cuyo rango cruza el 30 %. Cruzar el corte no demuestra error.
Son repeticiones de dos casos sintéticos, algunas con las mismas semillas. Falta contraste con trazados humanos.
Se descartó limitar los 60 ms de suavizado al 7,5 % del RR más corto. En la segunda fila bajó el EAM frente a Q/A
a 2,58 puntos, pero en subcostal el EAM frente al eje pasó de 1,77 a 1,81 y en un control sintético de flujo constante
la PF espuria media subió de 5,57 a 6,08 puntos (24 semillas, banda de 15 dB, RR de 400, 650, 420 y 550 ms).

**Revisión por latido (634).** [EXTRAPOLACIÓN PROPIA] Comparación interna en C con FA, apnea espiratoria y plano
portal intrahepático. A los 18 s se adquirieron 20 s a ±40 cm/s, filtro de 20 Hz, foco de 100 mm y puerta de 4 mm
a 95,05 mm de profundidad. Se usaron doce desplazamientos de semilla (0–11) y cuatro posiciones a 0–3 mm en el arco
desde −0,083864 rad. Por serie se hicieron trece lecturas cada segundo desde los 26 s, con redondeo al cuadro de 32 ms.
Son ventanas solapadas de un mismo caso. Se compara la mediana de PF con la del tronco portal del motor en esos
mismos ciclos, sin usar esta última en la interfaz.

De 624 lecturas, 546 superaron el control de calidad. El error absoluto medio fue 2,47 puntos. El rango cruzó un corte
en 342, incluidas 99 de las 103 discordancias de categoría. En las semillas 10 y 11, 60 de 84 aceptadas cruzaron un
corte, incluidas 18 de las 19 discordancias. La diferencia también puede deberse a variación real o a la proyección.
Calcular PF a partir de las medianas de velocidades cambiaría la clase medida en 35 de 546. Se conserva la mediana
de las PF individuales. Repetir no garantiza concordancia. Se mantiene la medición original hasta una nueva captura.

### Perfil pulsátil interlobar (616)

[EXTRAPOLACIÓN PROPIA] La velocidad media U sigue siendo Q/A. En la arteria interlobar se aplana el perfil al acelerar
y aumenta la dispersión al frenar. La dirección del efecto procede del análisis de flujo pulsátil en la arteria braquial
de [Leguy y cols.](https://doi.org/10.1007/s11517-009-0473-9). Se toman de allí la viscosidad de 4 mPa·s y la densidad
de 1050 kg/m³, que dan ν ≈ 3,81 mm²/s. Falta una medición equivalente del perfil interlobar humano.

Con radio relativo ρ, la velocidad local es U (1 + 2/n) (1 − ρⁿ). En sección circular su media es U y su desviación típica
es |U|/√(n + 1). Para estimar cuánto cambiar n, usamos el primer término transitorio del flujo laminar en un tubo rígido
de radio R. Con media prescrita, la corrección al perfil parabólico es (R²/24ν) (dU/dt) (1 − ρ²) (3ρ² − 1).
Su media es cero. En el eje, la derivada de 1 + 2/n en n = 4 vale −1/8. Igualar solo el cambio central da
Δn = (R²/3ν) (dU/dt)/U sobre el perfil basal de 297. Se usa el radio de referencia del vaso y la diferencia hacia atrás
entre dos muestras pulsátiles anterógradas. Las cuatro ramas comparten la misma aceleración relativa por el reparto fijo.

Se limita Δn a ±1 por prudencia numérica. El perfil de la vena sigue en n = 3. Esta aproximación de baja frecuencia
omite desfases de armónicos altos, separación y recirculación. La anchura observada depende también de la puerta,
el haz, el ángulo, los dispersores y el procesado. La dispersión de la sección completa y el ancho espectral
no son intercambiables. Los datos de [Gao y cols.](https://pmc.ncbi.nlm.nih.gov/articles/PMC3108792/) del polo medio
con ángulo corregido solo sirven para contrastar velocidades arteriales.

#### Dispersión del par interlobar (616)

Color y PW comparten el [perfil pulsátil arterial](#perfil-pulsátil-interlobar-616).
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
Las capturas de [A](evidence/ola3-perfil/despues-renal-A-ampliado-1280x720.png) y
[D](evidence/ola3-perfil/despues-renal-D-ampliado-1280x720.png) ilustran la toma en la consola.
En D el reflujo también puede contribuir al semiplano positivo.

### Continuidad del contorno venoso renal (617)

Cuando dos bandas coexisten en el mismo semiplano, la lenta puede concentrar más potencia y atraer el contorno.
Si la velocidad detectada cae a menos de la mitad de la de ambos flancos durante una ventana FFT como máximo
(con tope de 50 ms), se busca otra banda en la misma columna. Los flancos deben compartir la misma rejilla de
frecuencias, pertenecer a una adquisición continua y diferir en menos de dos intervalos de frecuencia más el 23 %
de la menor velocidad. Se aplica la tolerancia de 566 a la banda candidata, con el umbral completo de detección
y el rechazo habitual del espejo. Si no hay potencia suficiente, se mantiene la lectura original.

Estas cotas son heurísticas del detector. Otra señal unilateral de velocidad parecida a la de los flancos puede
inducir una atribución incorrecta. La ventana FFT limita la resolución temporal de las pausas. El trazado se calcula
sobre la potencia adquirida, sin generar columnas, interpolar velocidades ni conceder nuevos latidos válidos.

### Contraste del espectro interlobar (614)

El registro simultáneo de arteria y vena tiene como referencia cualitativa la [figura 1 de Husain-Syed y cols.](https://pmc.ncbi.nlm.nih.gov/articles/PMC6898799/).
El origen de cada banda depende de la puerta. En la toma de A se comprueba que no hay reflujo. En D el semiplano positivo
puede contener también retorno venoso invertido. La consola aplica la misma curva a ambos lados en todas las ventanas,
tanto en vivo como al congelar. El visor comparado conserva sus ajustes independientes.

La curva se expresa en niveles de gris de 0 a 255 una vez normalizada la longitud de la FFT. A ganancia PW de 0 dB,
el ruido medio por frecuencia del receptor (unos −48 dB) da un nivel. La pendiente sube de 1 a 12 niveles por dB cerca
de −45 dB y baja a 4 cerca de −32 dB, hasta el blanco a −7 dB. Es una elección de presentación del simulador.
Puede ocultar señal muy atenuada o destacar ruido si el usuario aumenta la ganancia. Las medidas utilizan la potencia adquirida.
No hay calibración fotométrica con un ecógrafo ni evaluación perceptiva clínica.

### Ley transmural de las suprahepáticas (451)

El área relativa es 1 a 2 mmHg transmurales, con área residual del 25 %. Crece 0,16 por mmHg con dos tramos de menor
distensibilidad: 0,04 entre −1 y 1,7 mmHg por el sostén del parénquima y 0,09 por encima de 10 mmHg por distensión de la pared.
El factor radial alimenta la anatomía, la velocidad Q/A y la resistencia de salida. La PIA aproxima la presión del
tejido alrededor de la vena. El estrechamiento de la suprahepática media de 6,0 a 3,8 mm durante Valsalva respalda la
dirección del efecto. La relación presión-área es una extrapolación. [Bang et al., 2015](https://doi.org/10.14366/usg.14029)

## Anatomía (`src/anatomy`)

La tabla describe la escena procedural, que desde la decisión 567 solo usan las pruebas del motor. s0028 conserva de ella la
forma y las ramas estimadas de los vasos, la vía biliar como cadenas de tubos y el campo de deformación; sus órganos, paredes,
costillas y corazón son los de las secciones «s0028: …» del final.

| Elemento         | Aproximación                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Cómo mejorar                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tronco           | Cilindro elíptico 160×105 mm; pared en capas (decisión 62, `organs/wall`): piel 2, grasa subcutánea del hábito (14 en el sano) con la fascia de Scarpa al 40 %, músculo (el del hábito menos la grasa preperitoneal) con dos planos intermusculares en la pared lateral que se funden con las vainas hacia el recto (\|u\| 50–80 mm), y grasa preperitoneal (15 % de la subcutánea, 1,5–4 mm) entre la transversalis y el peritoneo. Relieve de las caras (decisión 88, armónicos del perímetro): tres senos oblicuos de 6,5–25 mm por cara (±0,35 mm los planos, ±0,5 Scarpa y la fascia, la transversalis ±0,25·(grasa preperitoneal − 1 mm)) y dos lentos de 24–52 mm que cambian el espesor de la grasa (±11 %), la fracción de Scarpa (±0,06) y el reparto del músculo entre sus vientres (±0,06; dos planos a < 1 mm se funden); inclinación sobre la piel de 6–9° de mediana, ≤ 15–23° en el 1 % más inclinado [ESTIMADO]; piel y peritoneo no ondulan: el espesor total no cambia. El mismo modelo de tres músculos en tórax, flanco y espalda.                                                                                                                                                 | Superficie de un adulto real (TotalSegmentator/Visible Human con licencia compatible, B.5); espesores de capa medidos por región (recto, oblicuos, intercostales, paravertebrales) y con el hábito. |
| Hígado           | Elipsoide derecho grande + lóbulo izquierdo afilado, recortados por pared, cúpula y plano visceral z = −62 − 0,35·y (borde agudo), menos riñón + 4 mm (impresión renal) y menos vesícula (fosa); fisura umbilical (x 15, 8 × 14 mm, tercio inferior) rellena de ligamento redondo ecogénico; cápsula 0,8 mm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Malla segmentada; segmentos de Couinaud como metadatos; fisura del ligamento venoso; ligamento falciforme como lámina.                                                                              |
| Riñones          | Judía orientada 108 × 54 × 46 mm con escotadura hiliar (polo superior medial y posterior), cápsula fibrosa 0,6 mm ecogénica que no cruza la boca del hilio, seno 60 × 24 × 16 mm con canal del hilio y doce dedos entre las papilas, en lóbulos anclados de 1,5 mm (textura de la pasada B, decisión 220; escala de apariencia estimada, NEEDS_CALIBRATION), pelvis colapsada (lámina de 2,4 mm), 14 pirámides en cono redondeado de tamaños distintos (bases de 5,6–10,9 mm de radio, papila a 2 mm del seno) bajo 7 mm de corteza separadas por columnas de Bertin de ≥ 2 mm (las compuestas de los polos se funden con la última lateral), con los arcuatos como un anillo de pared arterial en el borde de su base, grasa perirrenal de 1 mm (anterolateral) a 9 mm (detrás y en los polos) hasta la impresión hepática, que la solapa 1 mm (decisiones 68 y 87).                                                                                                                                                                                                                                                                                                                                   | Segmentación real; cálices y pelvis; variación del número y forma de las pirámides.                                                                                                                 |
| Retroperitoneo   | Decisión 81 (`organs/retroperitoneum`): psoas como cuatro conos redondeados por \|x\| (radio 5 → 12 → 16 → 18 → 15 mm de T12 a S1: por lado 1,8 cm² en L1, 8,1 en L3, 10,2 en L4) junto a los cuerpos vertebrales; cuadrado lumbar como lámina de 8–14 mm contra la cara interna de la pared posterior entre \|x\| 41 y 72–94 mm (z −45 a −190), que cede su sitio a la grasa perirrenal; grasa retroperitoneal detrás de y = −4 mm (por delante de los grandes vasos y del riñón), −45 en el flanco (\|x\| 132) y −30 bajo los riñones; septos de los fascículos: Voronoi de 4 mm en la sección, σ 0,2 mm, retrodispersión 3 [ESTIMADO] Con el atlas (decisión 328): masa paravertebral de                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | x                                                                                                                                                                                                   | 1 a 50 mm, de y −62 a −110 y de z 0 a −260, cerrada contra la pared, la grasa perirrenal y el psoas, a 1,5 mm del cuadrado; mismo tejido y textura que el cuadrado [ESTIMADO]. | TC seccional; pilares del diafragma, ilíaco y suprarrenales; las fascias como caras. |
| Vía biliar       | Colédoco r 2,4–2,8 mm anterolateral a la porta, hepáticos r 1,1–1,6, cístico r 1,3; pared 0,6–0,7 mm ecogénica; luz anecoica.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Calibres y trayectos de TC/CPRE; contenido (barro, litiasis) como confusores.                                                                                                                       |
| Diafragma/pulmón | Dos hemicúpulas; lámina de 2,5 mm; por encima, corazón y mediastino (decisión 85) y el resto pulmón (gas); cortina pulmonar: lámina de 3 mm bajo la pared en el receso costofrénico derecho cuyo borde caudal (z 18 − descenso diafragmático) baja con la inspiración y tapa la parte alta del hígado (signo de la cortina). Su cara superior es la pleura parietal (decisión 61); la clasificación sigue binaria (el borde blando es de la imagen) y `classify(m, calibre, false)` da lo que hay detrás de la lámina.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Seno costofrénico real.                                                                                                                                                                             |
| Corazón          | Decisión 85 (`organs/heart`): cuatro elipsoides (VI 37 × 21 × 21 mm con el eje largo 45° a la izquierda y 29° hacia abajo; VD en media luna, su elipsoide menos 9 mm alrededor del VI; AD 22 × 21 × 30 mm inclinada 25°; AI 24 × 14 × 23 mm apoyada en la base del VI), paredes de 8 / 4 / 2 / 2,5 mm y tabiques de 9 / 4 / 6 mm, recortados sobre la cúpula (su pendiente limitada a 2); pericardio = 1,5 mm del tejido del mediastino con su cara (suelo 0,15, σz 0,06, s 0,2); mediastino = 5 mm de grasa alrededor del saco (+15 junto a la cúpula alrededor de los ventrículos) unida a una columna elíptica posterior. Orificios auriculoventriculares abiertos (la mitral, de 14–20 mm), sin valvas ni grandes vasos; estático.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Malla segmentada de una TC; valvas y grandes vasos; tamaño de la AD por caso.                                                                                                                       |
| Vasos            | Cadenas de cápsulas con radio interpolado; 3 suprahepáticas con 4 tributarias y tronco común media–izquierda, porta con 6 ramas (pared periportal proporcional al calibre: 1,3 mm en el tronco, 0,5 mm en la periferia), arteria hepática, VCI (elíptica), aorta, arterias y venas renales, 3 pares interlobares derechos (afilados hacia la unión corticomedular). Los extremos periféricos sin hijas, de las ramas procedurales y de las madres, se afilan hasta 0,3 mm en lugar de acabar en tapa (decisión 87). Las suprahepáticas y la porta (salvo los vasos de las puertas PW del protocolo) tienen sección elíptica (métrica fija en el marco material, cociente de ejes 0,73–0,95 que se redondea con la dilatación; área conservada salvo ≤ 4 % en los segmentos que se apartan de la cuerda del vaso) y un radio que ondula ±5–6 % con 1–3 cm de correlación, anclados por un hash de cada tubo; la VCI se curva también en el plano coronal y se estrecha un 7 % por debajo de la VCI que se mide (de z −14 a 35, radio de referencia), con el radio smoothstep entre nodos (decisión 90). Ángulos y longitudes elegidos por plausibilidad, **no** datos anatómicos.                        | Líneas centrales de un TC con licencia (B.5). Variantes (sin tronco común, vena inferior derecha accesoria) como casos explícitos.                                                                  |
| Costillas        | Seis arcos derechos en la elipse escalada 0,85, inclinación creciente 60→90 mm (5.ª→10.ª), con una sección elíptica por costilla (decisión 88: semialtura 6,8 / 7,3 / 6,9 / 6,2 / 5,5 / 4,8 mm y semiespesor 3,0 / 3,2 / 3,5 / 3,3 / 3,0 / 2,7 mm de la 5.ª a la 10.ª [ESTIMADO]); hueso sin retrodispersión propia (lo que entra en él no vuelve a formar imagen, decisión 88); cortical especular (Fresnel 0,59) dibujada por el tejido blando de fuera con la coherencia de curvatura de su sección elíptica; cortical con σz 0,045 (bajo la pleura parietal, la cara más brillante), solo en la cara que mira a la sonda (la posterior, a la sombra del hueso, sin eco); cartílago hipoecoico (0,15) con pericondrio (suelo 0,025, σz 0,06, s 0,3) solo en el arco anterior (\|φ − 90°\| < 45°, hasta la línea medioclavicular, y los últimos 25 mm de las que acaban en el reborde; decisión 62): lateral a él, hueso con cortical y sombra. Las 5.ª–7.ª llegan al esternón; las 8.ª–10.ª acaban en el reborde costal, una recta desde el xifoides (x ≤ 15 + 1,53·z anterior). La vista intercostal de partida va a lo largo del 8.º espacio en la línea axilar media, sin costillas en el sector. | Costillas reales, con la unión costocondral de cada una (no un ángulo común) y sus espacios intercostales medidos.                                                                                  |
| Gas y vesícula   | Gas intraluminal estático en un segmento intestinal estimado (decisión 101), con transmisión y reverberación; sin contenido dinámico; vesícula en pera (elipsoide orientado con afilamiento: fondo r ≈ 16 mm anteroinferolateral bajo el reborde, cuello r ≈ 6 mm hacia el hilio), pared ecogénica de 1,5 mm, luz anecoica, fosa de 2 mm en el hígado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Contenido intestinal procedural; estados de ayuno/pared (edema, barro, litiasis) como confusores.                                                                                                   |
| Deformación      | Campo único caudal (+15 % anterior) ponderado por profundidad en la cavidad; vasos y dispersores lo comparten. Sin movimiento cardíaco transmitido ni rotación renal.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Campos por órgano con continuidad en hilios (B.4).                                                                                                                                                  |

## Adquisición e imagen (`src/probe`, `src/ultrasound`)

| Elemento             | Aproximación                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Cómo mejorar                                                                                                                                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Acoplamiento         | Contacto conseguido por nodo de la cara (decisión 63, `probe/contact.ts`), con la sonda hundida lo que haga falta para que toda la cara apoye con la pared paralela a ella, hasta un tope de presión de 13 + 20·blandura mm (la blandura de la decisión 43: 0,15 sobre costillas … 0,65 en el epigastrio; lift < 0 lo aumenta) [ESTIMADO: un convexo de ±34° necesita hundirse su sagita, 10,3 mm, para apoyar entero en un abdomen plano]: el gel salva 2 mm (se apaga en 2,5 más) y la pared debe quedar a ≤ W + 1 mm de la cara (rampa de 1,5, erosionada un nodo y filtrada [1 2 1]/4). El acoplamiento de la línea es el contacto de su elemento.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Calibrar el tope de presión con capturas reales (bordes perdidos en la intercostal y el epigastrio basculado) y una medida de la fuerza de la sonda.                                                                                                                                                       |
| Acoplamiento         | Decisión 63 (`anatomy/compression.ts`): solo empuja. Mapa radial a lo largo de la normal de cada elemento con la sonda hundida δ a lo largo de su eje: la piel hundida llega a la cara, la cara interna de la pared queda a W + 1 mm (o la pared se traslada entera) si el empuje alcanza y debajo el empuje se apaga en max(2L, 6·\|s_D\|), L = 16 mm [ESTIMADO 12–25; Boussinesq/Flamant, de memoria]; a lo largo de la línea solo comprime (dr/dd ≥ 1); plano en elevación (±6,5 mm, cola de 10) y cola lateral de Δσ 0,09; 64 nodos. Las normales van al mundo con la jacobiana (J^T, sin la respiración).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Un modelo elástico por capas (grasa, músculo, costillas, hígado) con cizalla y deslizamiento lateral (el hígado se aparta de lado en vez de comprimirse); la deformación en elevación; la velocidad del tejido al mover la sonda.                                                                          |
| Transmisión          | Pasada A en cuatro etapas (decisión 54): primeros impactos por línea (espejo en el cruce exacto con el primer pulmón del tórax, decisión 57; la pleura parietal de la cortina aparte, decisión 61; primer gas, primer hueso), un segmento de 1,125 mm por celda sobre el camino (reflejado o no) y suma acumulada, con atenuación α(f)=α₁·f^b por tejido (IT'IS V5.0; hueso 20 dB/cm/MHz efectivos, tablas clínicas 13–26) a una frecuencia efectiva de 2,5 MHz, 100 dB de entrada en hueso [ESTIMADO] (decisión 88: el hueso es opaco para la imagen; antes 6 dB, y el borde de una costilla dejaba pasar −16/−26 dB) y 60 dB/cm en gas. La pasada B interpola la transmisión en profundidad entre los centros de fila salvo a través de la entrada en un hueso (una caída de más de 15 dB entre filas), donde lo de delante conserva la de su fila. Los ecos especulares de las caras llevan a lo sumo la de sus pares en la apertura (el rayo de emisión por u vuelve por −u), mezclada con la de la apertura en ρ = min(1, 3·s·r/D) con la s de la cara más lisa de la tabla (decisión 91: el lóbulo de las facetas reparte lo reflejado; antes, la del rayo central, decisión 88, que rompía la pared de la VCI bajo una costilla; dentro del borde de una costilla, donde los pares no vuelven, queda ρ·T_apertura, la penumbra de la especular); en las líneas de la cortina, a lo sumo la del rayo central; el moteado y la difusa, la de la apertura. Modo B: transmisión de ida media sobre el cono de la apertura (emisión con Hann y apertura según el foco; recepción dinámica F# 3,3 hasta 30 mm en fundamental y 27 mm en armónica, decisiones 461 y 463; la integral exacta de cada ventana sobre las líneas, decisión 91) cuando un gas o hueso por encima corta parte de él: penumbra y sombra que se rellena en profundidad; y la refracción de las luces líquidas (decisión 86): pantalla de fase de la sangre y la bilis frente a la c del hígado, lente delgada paraxial y el eco de moteado del haz enfocado (∫I_tx·I_rx) con 7 tramos de la emisión y de la recepción cuyos rayos desvía la luz, manchas gaussianas del modelo del haz y la difracción de lo refractado σ² += 0,07·λ·D [AJUSTADO a un banco de ondas 2D, error medio 0,5 dB]. Color y PW: un solo rayo (la misma transmisión, decisión 50). Sin velocidad variable en la reconstrucción (c=1540).                                                                                                                                                                                                                                                                                                                   | Trazado de rayos con la refracción de todos los tejidos (grasa, riñón) y en elevación; aberración de la pared; frecuencia efectiva dependiente de la profundidad; la media por líneas supone el obstáculo concentrado a una profundidad; la apodización real de emisión y recepción del equipo.            |
| Espejo diafragmático | Reflexión especular del rayo en el primer pulmón del tórax de la línea (la cortina y el pulmón del tórax pegado a ella no reflejan: decisión 61), colocada en el cruce exacto (bisección de 6 pasos en A0, ≤ 0,009 mm; decisión 57); el rayo sigue por el hígado reflejado desde ese punto y la pleura dibuja allí su eco (su parte coherente, σz 0,09 mm), una vez por línea, con el coseno de la reflexión.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Reflectividad angular completa de la pleura; parte difusa del pulmón.                                                                                                                                                                                                                                      |
| Pleura y cortina     | Decisión 61: eco de la pleura parietal en el cruce exacto de la cara interna de la pared (A0; Fresnel músculo/gas, s 0,15, σz 0,05 mm [ESTIMADO], de un lado) y, bajo ella, la serie de reverberaciones de la pared (copia espejo E·(R_p·χ)²·(T(D)/T(d))² a 2D − d y directa 2·E·G a D + d, G = R_p·χ·R_t·T(D), cada orden n más ×Gⁿ con n + 1 y n + 2 caminos del mismo retardo, R_t 0,3 [ESTIMADO 0,2–0,5]; líneas A = réplicas del eco pleural, G^(k−1)), con la pared remuestreada en el mismo camino (a lo sumo dos muestras, hasta la décima del ruido; desde la decisión 62, con sus capas, su textura y el eco de cara plana de sus caras, normal y norma de la profundidad radial, por 0,35 [ESTIMADO 0,25–0,5]: la imagen coherente de una cara se degrada en el camino de la reverberación); cada rebote en la pleura con su reflexión coherente R_p·χ (Ament), no con el Fresnel a secas; deslizamiento incoherente anclado al pulmón (grano 3 × 0,5 mm, −8 dB mostrados junto a la pleura, e-fold 15 mm [ESTIMADO]; su campo va 8,9 dB por debajo por la ganancia coherente de C y D [MEDIDO en el gemelo]); borde blando f = Φ(dz/σ), σ² = (σe·e_z)² + (σl·l_z)² + (4 mm)² [ESTIMADO 3–5], con el tejido de detrás (clasificación sin la cortina) en la fracción 1 − f y la transmisión min(min(T, T₁)·10^(ΔL/20), T(D)) (T₁ el rayo único; desde la decisión 88, T(D) de la pleura, especular, es a lo sumo la de T₁). La serie usa la misma línea, no la dirección reflejada, con el lóbulo de Kirchhoff una vez, y sin colas de cometa; el tejido de detrás se muestrea en el rayo central; la lámina no es obstáculo de la penumbra; fuera de la huella del receso, o a más de un segmento grueso de la pleura registrada (decisión 62), el pulmón bajo la pared es el espejo de antes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Calibrar R_t, σz, el nivel y la caída del deslizamiento y σ_taper con el banco de GPU y las referencias (Lee 2017; PMC10132878); caminos con la dirección reflejada y colas de cometa (líneas Z) si la comparación visual lo pide.                                                                         |
| Dispersores          | Retícula material de 0,42 mm con valores complejos gaussianos (hash), trilineal con fundido `smoothstep`; 3 muestras elevacionales.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Densidad y estadística por tejido calibradas (E.3), anisotropía renal.                                                                                                                                                                                                                                     |
| PSF                  | Gaussiana separable de energía unitaria (Σw² = 1). Axial: σ 0,26 mm en la cara en fundamental (0,30 en armónica, su banda del 35 % frente al 45 %) que se alarga con la bajada de la frecuencia central. Lateral = PSF de dos vías del `beamModel` con la imagen B (`bmodeBeam`, decisión 84): foco de emisión único con apodización de Hann (k_tx 2,0 y cono de medio ancho) y apertura min(26 mm, F/2,5); recepción con enfoque dinámico F# ≥ 3,3, D ≤ 30 mm en fundamental y 27 mm en armónica, k 1,3 (decisiones 461 y 463); las dos λ crecen con la profundidad por la bajada de la frecuencia central del eco en el hígado, f(r) = f0/(1 + κr) (κ 1,8·10⁻³ /mm en fundamental, 1,1·10⁻³ en armónica): con foco a 9 cm la FWHM lateral es de 1,9–2,1 mm a 6–10 cm y de 3,3–4,7 mm a 15–18 cm. Ganancia focal en el eco de la pasada B, la de haces gaussianos de potencia fija: (FWHM_tx² + FWHM_rx²)^(−¼) en fundamental y ×FWHM_tx^(−½) en armónica (la fuente p1²), relativa a la del foco del preajuste (−4,1 dB a 2 cm en fundamental, −5,0 en armónica); la penumbra de la pasada A con las aperturas de emisión y recepción de B. Elevacional σ₀ 1,6 mm, foco 80 mm; envolvente ×2/√π. Lóbulos laterales: pedestal de la decisión 76. En armónica (decisión 77, `harmonic.ts`): emisión a λ1 = 2λ ÷√2 y recepción a λ, en lateral y en elevación.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Aperturas, apodización y F# medidos sobre la PSF de un equipo (E.7); lóbulos laterales y de rejilla; la PSF del tejido real del camino (`psf-nominal-tissue`); el foco de la lente de elevación y el desplazamiento focal en la ganancia focal.                                                            |
| Composición espacial | Tres miradas (0 y ±7° en el elemento) intercaladas, una por cuadro, formadas en la rejilla común de la mirada 0 con la línea dirigida que pasa por cada muestra y promediadas en lineal con la cobertura como peso (decisión 58). La mezcla incoherente de magnitudes de los tres planos elevacionales de B (½\|f₀\| + ¼(\|f₁\| + \|f₂\|), por muestra y antes de la PSF) decorrela las miradas 0,05–0,11 más que la ley de la PSF (N_eff +4–12 %; con un plano coherente, a ≤ 0,025 de la ley): es un artefacto del modelo, no física del compuesto, y calibrar θ con la desviación del gris (G4) lo absorbe, así que el θ calibrado no es una medida física del equipo. Se ignora la inclinación de la PSF de las miradas dirigidas (≤ β; ≤ 0,03 en grano ÷ PSF); la fase de mirada por nodo va en forma lineal alrededor de la muestra (≤ 1·10⁻² rad frente a la exacta); el prefijo dirigido suma los segmentos radiales de la mirada 0 (la línea más cercana al cruce, ×ds/dρ exacto; las líneas fuera del arreglo se recortan); tras el espejo diafragmático el camino sigue su propio reflejado en la normal de la pleura de la línea que cruza (decisión 91), con la transmisión del camino reflejado de esa línea, y la fase es la del potencial directo; el obstáculo de la penumbra dirigida es el cruce exacto del espejo (la mirada 0 usa el centro de su segmento: ≤ ½ segmento de diferencia bajo el borde pulmonar); directividad del elemento ignorada (−0,35 dB ida y vuelta a 8°); rampa de cobertura de 1 línea [EXTRAPOLACIÓN PROPIA]; fuera del arreglo la mirada solo se forma hasta el alcance del núcleo lateral de D; un único θ global; apagada con el color.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Calibrar θ en 6–8° con el banco de GPU (mediana de la desviación del gris del hígado 12–13); suma coherente de los planos en elevación (quita el exceso de decorrelación); más miradas o θ por profundidad; composición con color con una métrica de estela; prefiltro contra el aliasing de línea (PR 3). |
| Eco de interfaz      | Reflexión determinista de una cara lisa sumada en la pasada B de forma coherente al moteado, antes de la transmisión (decisión 57): amplitud β·10^(K/20)·R_ef·s_ref/s con R_ef = max(Fresnel, suelo), lóbulo de Kirchhoff (óptica geométrica) en amplitud, coherencia de rugosidad fina (Ament), coherencia de curvatura de un haz gaussiano (tubos y costillas, con la curvatura local de su sección) y un perfil de integral unidad de σh 0,14 mm en el cruce exacto, evaluado en la distancia por la normal a primer orden (el valor de la distancia de la cara dividido por la norma de su gradiente). Fase demodulada común a toda la cara (no la de ida y vuelta, que las líneas submuestrean); lóbulo de óptica geométrica en lugar del de espejo de ~λ/D; una cara por estructura y sin signo; la cara de un solo lado desplazada 0,35 mm dentro de su dueño; suelos por capas de colágeno sub-resolución [ESTIMADO]; K derivado de un plano liso (± 6 dB) y calibrado con GPU a ± 2 dB; la pleura solo con su parte coherente; la tendencia con la profundidad se aparta de la de haces gaussianos coherentes hasta 2,3 dB a 180 mm. Caras de la pared (decisión 62): una por capa, cada muestra con la más cercana, con una rugosidad efectiva a la escala del haz (σz 0,09 mm, s 0,3; el peritoneo 0,08 y 0,4) que deja sus líneas a +6–14 dB sobre el hígado a incidencia normal, sin saturar, y una variación anclada de la reflectividad a lo largo de la cara (exp(a·(n − 0,5)), 8 mm, ±12 dB, tope de +12 dB). La cortical costal solo da eco por la cara que mira a la sonda, y su difusa sigue la transmisión de energía de la onda longitudinal en la cara, T_E(θ)/T_E(0) (−2 dB a 20°), y se apaga desde el ángulo crítico (26,9°, decisión 88) [EXTRAPOLACIÓN PROPIA]. Donde el hígado toca la pared, el eco del peritoneo y el de la cápsula (0,7 mm) se funden en una línea, calibrada en el rango de la cápsula de la decisión 57. Decisión 65 (modelo de dos escalas): la especular es la de una faceta de normal inclinada por un campo anclado (tres ruidos de valor de célula 3 mm, σ_t = max(tan 5°, 0,5·s) por componente) con su lóbulo propio s_f = √(s² − σ_t²) y la amplitud que conserva la energía (en media, el lóbulo del conjunto) y la rugosidad fina de frente, χ(0); la difusa, κ_d·R_ef·√(1 − χ(0)²)·cosθ sobre el fasor unidad del moteado de la muestra, en el perfil de la cara (κ_d 24 [ESTIMADO]); la cara interna de la pared con grasa detrás (en el compartimento retroperitoneal, sin hígado, cúpula ni cuadrado lumbar contra ella), con R_ef de fascia (0,03). La pleura y las copias de la pared de su serie conservan el eco del conjunto con χ(θ). | Curvatura de riñón, vesícula y cúpula; gas intestinal (PR 7); rugosidad medida por cara en lugar del ruido; grosor de la línea por la inclinación en elevación (la rodaja); difusa de volumen en los septos.                                                                                               |
| Ecos parásitos       | Decisión 76 (`ultrasound/clutter.ts`). Lóbulos laterales: pedestal gaussiano de σ ×7 en el núcleo lateral con una pantalla de fase fija antisimétrica (un reflector continuo no cambia, ≤ 0,5 %) y energía ISLR −24 dB exacta en el núcleo discreto, escalada por el acoplamiento de la línea y, desde la decisión 88, por la fracción de su haz que sobrevive a los huesos (transmisión con apertura, sin la refracción de las luces, sobre la del rayo sin hueso de la pasada A, ≤ 1; lleva también la penumbra del gas): bajo una costilla sus lóbulos laterales se apagan como el principal; no el diagrama de la apertura ni lóbulos de rejilla. Reverberación: réplicas del campo de las caras fuertes de la pared (fuente hasta W + 3 mm, compuerta por módulo) a W y 2W más abajo, −50 y −62 dB sobre su fuente con la transmisión de ida y vuelta hasta W por orden (sin réplica tras una costilla o un gas). Bajo la pleura de la cortina suman unos −40 dB a la serie de reverberaciones de la pared de la decisión 61, que ya copia la pared: doble cuenta despreciable. Niveles [ESTIMADO]                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Speckle              | Retícula material 0,42 mm; célula elevacional = grosor de corte, comprimida sobre un eje y un pivote ANCLADOS que no siguen a la sonda (decisión 55: se renuevan pasados 6° con un fundido de 8/60 s de simulación [EXTRAPOLACIÓN PROPIA], independiente de los renders durante esa transición (decisión 100)); semilla propia por tejido; heterogeneidad continua (ruido de valor, desviación 1,15 dB) a 1,6 ciclos/cm en hígado/músculo/intestino/corteza; grumos log-uniformes en la grasa y el seno renal (σ 0,4 en el seno, decisión 577). Textura de la pared (decisión 62, `wallTexture.ts`): factor de amplitud anclado en la grasa (lóbulos: columnas de Voronoi de 7 mm con estratos de 2,4 mm; septos de σ 0,15 mm a 3 sobre 0,16) y en el músculo (estrías cada 2,2 mm, σ 0,15 mm, 3,6 sobre 0,42, ±10–15°, tramos de 10–30 mm), con brillo 0,2 + 0,8·\|cosθ\|⁴, en cada plano de elevación. Hígado (decisión 89): el 1,2 % de los nodos de la retícula son dispersores fuertes por debajo de la resolución (×4,5 sobre los demás, elegidos y con la fase repartida por el hash de fase del nodo), con todos los nodos a −0,48 dB para que la mediana de la envolvente sea la del moteado difuso, y la densidad de dispersores varía con un ruido de valor anclado de 4 mm y 2,2 dB de DE (mediana 1, del plano central) [EXTRAPOLACIÓN PROPIA, calibradas con el m de Nakagami del hígado sano de Wan et al. 2017 y con los paneles reales del juez]; las tríadas tienen brillo de cola ([3, 10] con el cuadrado de su número) y en parte especular (ε 0,35 + 0,65·(1 − (d·b)²)² del exceso, con la dirección radial del haz).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | cosθ\|⁴, en cada plano de elevación.                                                                                                                                                                                                                                                                       | Medir célula (ACF a 0,5), SNR local y asimetría contra clips reales y fijar líneas base en anchuras de cuartil (EchoTwin `clinicalImage.test.ts`). |
| Ruido del receptor   | Gaussiano complejo ≈ −72 dB re eco hepático sin atenuar, electrónico: desde la decisión 89 lo genera la pasada C por muestra (línea, fila) y cuadro, con componentes uniformes de varianza 1 que su núcleo axial de energía unidad (el filtro de recepción) suma en una casi gaussiana (curtosis en exceso −1,2·Σw⁴ por componente: −0,09 a −0,42 según la profundidad seleccionada, −0,24 a −0,31 con 18 cm; la mediana de la envolvente del ruido queda 1,5–4,5 % sobre la de Rayleigh con la misma potencia, el suelo de ruido hasta +0,4 dB), y la pasada D lo suma en su línea tras la PSF lateral y antes de la detección: blanco entre líneas (cada línea es otro disparo; sin la correlación de la recepción en paralelo de varias líneas), limitado en banda a lo largo de ella. TGC nominal 2·α_hígado(2,5 MHz)·r, con techo nominal + TGC de 50 dB (`TGC_CAP_DB`). Su escala (`RECEIVER_NOISE`, `ultrasound/receiver.ts`) es una sola para el renderer y para el corte del transitorio. En armónica sube 3 dB respecto al eco (la pérdida de conversión, `HARMONIC.noiseDb` [ESTIMADO]) y el eco del tejido lleva la acumulación del armónico en los primeros 4 mm (el ruido no).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Nivel de ruido, ganancia máxima y curva TGC del equipo de referencia.                                                                                                                                                                                                                                      |
| Transitorio          | Campo de dispersores anclado a la sonda (línea, r), no al tejido, de escala 0,35·e^(−r/4 mm)·acoplamiento [EXTRAPOLACIÓN PROPIA]. Se omite desde 38,2 mm (`TRANSIENT_SKIP_MM` = 4·ln(0,35·10/ruido), calculado en TS), donde su escala vale ruido/10 (−20 dB) comparada con el rms por componente del ruido (el mismo en B, C y D: los núcleos de energía unidad no lo cambian). Las pasadas C y D conservan la potencia del ruido (blanco) pero dan ganancia coherente al transitorio (correlacionado): en la imagen lo omitido llega a ≈ ruido/7 (−17 dB) con 60 mm de profundidad, ruido/8 con 90 mm y ruido/14 con 240 mm, un escalón ≤ 0,1 dB en el suelo de ruido que el ruido, nuevo en cada cuadro, tapa. En armónica baja 20 dB (`uTransientGain`: es de banda fundamental y la inversión de pulso lo rechaza); el corte sigue en 38,2 mm.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Medir la resonancia residual y el campo cercano del transductor de referencia.                                                                                                                                                                                                                             |
| Gas                  | Pulmón e intestino. En la mirada 0 las réplicas a 2–4× la profundidad exacta de la cara tienen amplitud (0,9 + 5·cara)·R^(k−1)·T_gas^k. La ganancia frontal de la pleura lisa vale 2,2 medial y 8 lateral, la intestinal 0,15–1. R = 0,5 o R_t = 0,3 en s0028. En las dirigidas la amplitud es 0,9·R^(k−1)·T_gas^k a k veces la profundidad de la fila. Con el compuesto las líneas A quedan a un tercio y sin él o recién reiniciado, enteras. La cola incoherente se multiplica por T_gas y cae con 15 mm (0,58 dB/mm frente a 0,30 de TGC, decisión 575). La base del intestino y del espejo es 0,3. En la pleura lisa sin espejo, sin estrías, vale 0,75 (+8 dB) hasta 45 mm de trayecto sonda–pleura y vuelve suavemente a 0,3 a los 90 mm para conservar el fondo tras la cava [ESTIMADO]. La cortina procedural tiene su propia serie (fila «Pleura y cortina»).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Medir reverberación y sombra sucia en clips reales.                                                                                                                                                                                                                                                        |
| Mapa de grises       | Exponencial en dB, C = 3,5 («clínico», `ultrasound/greyMap.ts`); referencia −33 dB y 70 dB por defecto: el hígado a media escala (decisión 53); prioridad del color 0,434, el gris de 6 dB sobre la referencia. La prioridad promedia el gris en nueve puntos a pasos de 1 mm sobre el arco y 0,5 mm en profundidad [EXTRAPOLACIÓN PROPIA] (608). Puede atenuar flujo cercano a la pared. El color entra gradualmente hacia fuera [ESTIMADO] (decisión 592): opaco desde el umbral de potencia y bajo la prioridad, y desvanecido de 0,75 veces el umbral al umbral y de la prioridad a 1,25 veces.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Elegir C con `levelStdSlope`, `residualSkew` y `brightGreyP99` sobre clips reales.                                                                                                                                                                                                                         |
| Color                | Estimador de autocorrelación emulado por celda (una línea de color por 1° × paquete axial de 1 mm) sobre la mezcla sangre/clutter/ruido en 5 submuestras; respuesta estacionaria de potencia de los dos biquads digitales PW (234); coherencia ρ = exp(−2(π·σf/PRF)²) con σf por dispersión angular de la apertura, tránsito y gradiente del perfil; varianza de fase de Kasai (1−ρ²)/(2Nρ²) → moteado de velocidad; ruido ∝ √(P·P_n/ensemble); calendario de intervalos completos B/Color/PW con periodos efectivos compartidos (269); tiempo de vuelo ideal, overhead cero, sin calibración comercial. No procesa IQ real por píxel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Ensembles IQ por celda con la misma síntesis que el PW; densidad de líneas y ensemble adaptativos como en un equipo.                                                                                                                                                                                       |

En modo M, la guía B y la franja usan σ fundamental de 0,23 mm en la cara (494). Cada columna de la franja lleva una fluctuación de amplitud propia (σ 1,7 dB, filas vecinas correladas) [ESTIMADO]: da el grano de pulso a pulso sin simular el cambio de fase del moteado (593).
La respuesta armónica se deriva por la banda del eco. La estimación acerca el pulso fundamental al del fantoma de hilos.
El banco externo no midió el modo M ni la armónica. [Referencia del pulso](fidelity/independent-psf.md#pulso-axial-para-m).

### Cambio de apoyo y ecos previos (decisión 600)

[EXTRAPOLACIÓN PROPIA] Para descartar ecos de otra compresión se usa la variación del mando de apoyo desde el inicio de la historia. Se reutiliza la tolerancia de dos muestras axiales de la decisión 481. Es un criterio de registro de imagen. La deformación real depende del tejido, de la profundidad y del contacto. En movimiento sostenido puede haber menos promediado que en reposo. Falta contrastarlo en secuencias de exploración con ecografistas.

### Basculación y registro lateral (decisión 601)

[EXTRAPOLACIÓN PROPIA] Al bascular se estima el desplazamiento por giro del eje desde el inicio de la historia. Se multiplica la distancia entre los vectores axiales unitarios por la profundidad. Se tolera un paso lateral al fondo del sector, igual al radio desde el centro de curvatura por el intervalo angular entre líneas. A 18 cm son 1,49 mm (aproximadamente 0,47° de giro). Se supone un pivote fijo en la cara de la sonda y se aplica un único corte a toda la imagen. El desplazamiento local depende de la profundidad y del contacto. Durante un giro continuo puede apreciarse más grano.

### Deslizamiento de la sonda en el plano (decisión 602)

[EXTRAPOLACIÓN PROPIA] La traslación lateral alcanza también los puntos cercanos al transductor. Se estima por la proyección del desplazamiento de la cara sobre el eje lateral de la primera adquisición de la serie. Se tolera un paso entre líneas en el foco, donde interesa distinguir los bordes del vaso. Con el convexo de 192 líneas son 0,90 mm a 85 mm de foco y 1,09 mm a 115 mm. Elegir otra profundidad de foco cambia esta tolerancia. El criterio es común a toda la imagen. No compensa la deformación local ni el movimiento respiratorio. La traslación y el giro se comprueban por separado y pueden sumarse por debajo de ambos umbrales.

## Doppler pulsado y audio (`src/doppler`, `src/audio`)

| Elemento                                                 | Aproximación                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Cómo mejorar                                                                                                             |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Volumen de muestra                                       | 320 dispersores; si un tubo con ≥ 2 % del peso geométrico tiene radio máximo ≤ 2σ lateral, su sangre lleva cuatro veces más (de 3·320 siembras extra, las que caen en ella) con amplitud ½; ruido intacto (decisiones 128 y 403). Distribuidos en una caja (longitud de puerta + 2,5σ pulso) × 2,5σ lateral × 2,5σ elevacional, con σ lateral = 1,2 × la PSF de la imagen a esa profundidad; ventana axial erf; sangre advectada con perfil ((n+2)/n)(1−ρⁿ); reentrada por línea de corriente. Ensanchamiento espectral intrínseco: cada dispersor ve el haz con un ángulo gaussiano σθ = D_rx/4r.                                                                                                                                                                                                                                                                                                                                                                                                       | Perfiles en bifurcaciones/curvas (CFD fuera de línea); más dispersores; ensanchamiento por tiempo de tránsito explícito. |
| Ruido                                                    | σ 0,0004 por muestra (≈ −55 dB re sangre a transmisión 1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Medir SNR Doppler del equipo.                                                                                            |
| Filtro de pared                                          | Dos biquads Butterworth (4.º orden).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Filtros de regresión/polinómicos del equipo.                                                                             |
| Espectro                                                 | STFT Hann 128, salto 16; brillo (dB+52)/45 con γ 1,4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Compresión y persistencia del equipo.                                                                                    |
| Audio                                                    | Hilbert FIR 63 taps → z⁺/z⁻; remuestreo cúbico en el worklet; tanh(6·x) como limitador.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Ecualización real del canal de audio.                                                                                    |
| Medición observada                                       | Espectro promediado 3 × 3; envolvente = percentil 92 de la banda contigua a la línea de base (bins > suelo + 6 dB, corte tras 3 bins vacíos); mediana temporal de 5 columnas; extremos por ventana al cuantil 0,97; «anterógrado» del signo de D (suprahepática) o del signo dominante (porta); vena interlobar leída en su lado (el arterial es el de mayor S/D).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Trazado automático como el equipo; identificación del vaso por el alumno.                                                |
| PF portal con el valle en el filtro de pared (419)       | El suelo de la traza es el mayor de `firstFlowBin` (máx(filtro + 37,5 Hz; 2·PRF/N) en la rejilla de la FFT) y 1,5 × filtro, más 1 bin. Con el valle en ese suelo (Vmín en él, o un hueco de ≥ 40 ms con los dos bordes a ≤ suelo + 1 bin; con calidad limpia y Vmín > 0, hasta suelo + 1 bin + 0,1·Vmáx, porque la traza suavizada de una banda débil no llega al primer bin, decisión 433), Vmín se sobreestima y la PF medida es una cota inferior (también si un solo borde queda en esa banda en más de la mitad de los latidos, cuando el valle sale de golpe; Vmín cuenta como suelo solo estrictamente por debajo de suelo + 1 bin; decisión 443): con calidad limpia y todo latido ≥ PF grave + 10 se acepta como «PF ≥ X %» (grave); si no, «no medible». El mensaje solo pide bajar el filtro si eso baja el suelo. El margen de 10 puntos es la tolerancia de la decisión 94 [EXTRAPOLACIÓN PROPIA]; medido: cotas de 79–84 % con verdad 100–104 % (grave tras +150 mL, filtro a 10 y 20 Hz). | Cota inferior honesta en lugar de un rechazo que el alumno no puede resolver.                                            |
| Resolución de la medición renal (446, 447, 566, 569–571) | En la ventana diastólica se excusan los tramos sin sangre más breves que la ventana de análisis (fftSize/PRF: 39 ms a ±50 cm/s), como mucho una por latido y con la vena en ≥ 50 % de su ventana. Una S leída en el suelo de la envolvente + 1 bin cabe en [0, suelo + ½ bin]: si 0,3·D cae en ese intervalo el patrón es «fases no resolubles». Más arriba, S y D se comparan sin medio bin, parte de lo que añade el espectro (569). Un valle bajo el suelo solo es una pausa si el suelo queda por debajo de 0,3 del pico (570). Un valle leído hasta el suelo + 1 bin también lo es si el suelo + ½ bin no pasa de 75 Hz, el del ajuste de partida; la verdad compara 2,2 cm/s con lo que leería la envolvente, 1,475 veces la media seccional (571). Con la arteria en la puerta, un hueco de hasta 50 ms se rellena si el lado de la vena sigue a 12 dB del ruido y a la velocidad de sus flancos (566). [EXTRAPOLACIÓN PROPIA]                                                                    | Ni intermitencia por el moteado ni una bifásica falsa por el suelo de la banda.                                          |

## Vacíos que la iteración 1 no cubre

- Riñones, vasos interlobares y componente renal del score (iteración 3).
- Arritmias, bloqueos, extrasístoles (la arquitectura del generador de latidos lo admite).
- Ventilación con presión positiva ya tiene presiones, pero sin mecánica pulmonar.
- Cirrosis: solo resistencia/complianza sinusoidal; sin nodularidad ni colaterales.
- Movimiento cardíaco transmitido a hígado/cava; modo M.
- Validación perceptual ciega (H, 11.2).

## Color, preajustes y cava superior

Doppler color: conserva y filtra R1 complejo con [1 2 1]²/16 antes de estimar fase/potencia. Kernel espacial ESTIMADO, no ensembles IQ adquiridos ni calibración contra equipo clínico. La interpolación explícita mantiene continuidad de fase cerca de Nyquist.

La cobertura de Color al presentar un píxel se aproxima con cuatro muestras de opacidad en la tangente local del sector (598). La dirección se toma en el centro. Una cancelación exacta en el centro deja el gris de fondo. La cobertura parcial de un borde no aporta resolución acústica ni sirve para medir el calibre.

Porta intrahepática: ajuste estimado al seleccionar la tarjeta: B 185 mm/foco 100 mm/−2 dB/RD65 (597); caja 55–115 mm y -0,28 a 0,12 rad (542); color ±40 cm/s (607), +6 dB de potencia, filtro 60 Hz. El tronco (B 180 mm/foco 130 mm, caja 110–155 mm y ±0,2 rad) y la porta subcostal (B 190 mm/foco 100 mm, caja 60–130 mm y ±0,3 rad) tienen su propio encuadre (`src/app/windowPreset.ts` y `src/app/portalPreset.ts`). La ganancia conserva exactamente la potencia lineal del preset histórico rotulado +12 con conversión /20 (247); no es un nuevo ajuste empírico. No deriva de máquina clínica; permanece editable y no se reaplica al mover sonda manualmente. La paleta positiva es roja y la negativa azul; el signo procede del haz, no del nombre del vaso.

[EXTRAPOLACIÓN PROPIA] Color empieza a ±40 cm/s en los tres planos portales y los dos suprahepáticos (607). El tono de los flujos lentos puede oscurecerse con respecto a las escalas anteriores. Abrir PW conserva la escala inicial con la sonda y profundidad de partida. La cadencia efectiva, la profundidad y la escala manual siguen sujetas al reloj de adquisición.

Renal (274, 276, 281, 284, 527). Color ±20 cm/s (filtro 50 Hz) y PW ±40 cm/s (filtro 20 Hz). La puerta inicial de 4 mm permite incluir el par interlobar en un plano favorable. El equipo calcula las escalas efectivas a partir de los pulsos disponibles. El operador puede mover la puerta y ajustar cada escala. El foco inicial es de 90 mm. En s0028, el giro cambia −0,006 rad, el balanceo +0,001 rad y el abanico +0,003 rad para exponer el par interlobar (611). La simultaneidad depende del plano, la colocación y la semilla. El preajuste renal usa 180 mm de profundidad (597), una caja 58–120 mm y -0,42 a 0,22 rad y un plano coronal desde la línea axilar media (395, 542). Las ventanas hepatorrenal y esplenorrenal usan 185 y 180 mm (597). La congestión severa puede exigir ampliar la escala. Son ajustes del simulador.

Cava superior (172): ley regional D=28·sigmoid((P_unión−P_pleural−4)/6) mm, residual 3 mm y área de pared con τ=0,2 s. ESTIMADA para el adulto sintético; requiere validación independiente de diámetros/velocidades y registro de la transición por el hiato. El volumen abdominal y las ondas de la red permanecen iguales.

- Decisiones 173 y 234: Color aplica la respuesta estacionaria de potencia de los dos biquads digitales PW, con frecuencia plegada y corte limitado al 45 % de la PRF. Conserva −6,02 dB en el corte y ganancia unidad en Nyquist. El corte cero es identidad. El corte se centra a mitad de camino de la velocidad media del tejido en la celda (550), con movimiento uniforme durante el paquete. Esta coincidencia interna no equivale a filtrar un ensemble IQ temporal real ni a calibrar un filtro comercial; su orden/corte siguen siendo estimados.

## Vísceras del abdomen (178, 312 y 332)

Son estimados las propiedades acústicas de páncreas y bazo, las cápsulas de 0,35 mm, la pared vesical de 2,5 mm y los cinco
estratos digestivos (2 mm intestino delgado, 2,5 mm colon y cinco capas en 4–6 mm en el estómago, decisión 312). El contenido
gástrico combina un fondo tenue con partículas fijas. El gas no tiene distribución calibrada ni peristalsis. Los repartos de
flujo de las ramas y conectores no segmentados son extrapolaciones, no un árbol hemodinámico calibrado.

## Contacto continuo sobre el perfil corporal registrado (184)

El plano de apoyo de la sonda se estima con cuerdas de la misma piel a ±6,5 mm
para el espesor elevacional del convexo actual. La escala de distancia usada
por la presión se estima con diferencias finitas de semiancho 1 mm. Son
parámetros de discretización/contacto [EXTRAPOLACIÓN PROPIA], no datos de
biomecánica humana. No alteran los ceros de piel ni los gradientes acústicos
compartidos CPU/GLSL. El solver conserva su tolerancia numérica de 0,05 mm.
Los controles de continuidad y sus límites están en
[aceptación por ventana](anatomy/vexus-window-acceptance.md).

## Concentración continua de dispersores (decisión 186)

Los tejidos con `speckleClump > 0` interpolan potencia positiva de ocho nodos
con smoothstep y recuperan amplitud. La media de conjunto permanece uno y
el contraste baja respecto de celdas constantes, sin borrar heterogeneidad.
Paso de 1,2 mm, agrupación por tejido y kernel: [EXTRAPOLACIÓN PROPIA] /
NEEDS_CALIBRATION. No son lobulillos medidos ni cambia la geometría de órganos.
El [contrato](fidelity/continuous-clumps-contract.md) exige imágenes comparables,
movimientos y controles; continuidad matemática no certifica fidelidad clínica.

En el seno renal se superponen la agrupación (σ 0,4) y los lóbulos de 1,5 mm (desviación 1,6 dB, potencia media 1).
En s0028 el rótulo de grasa del seno multiplica la amplitud por 1,5 y el resto sin subclasificar por 1,2.
El escalón de 1,94 dB entre ambos y los contrastes de las dos texturas son parámetros de apariencia [ESTIMADO].

## Reconstrucción del perfil corporal (216)

El perfil registrado conserva sus observaciones discretas; s0028 lo usa en el torso del navegador y como prolongación fuera de su TAC. La superficie entre ellas usa Hermite C1 con pendientes limitadas, derivadas mixtas nulas, 128 sectores y cuatro
subintervalos por fila original. Minmod se conserva en Z y en el perfil costal ajustado; los cortes fuente usan Superbee angular para preservar sus bandas costales. Es [EXTRAPOLACIÓN PROPIA] / NEEDS_CALIBRATION visual: regulariza
la representación, sin aportar segmentación humana nueva ni una precisión clínica submilimétrica.
La malla se aproxima al mismo campo a <0,5 mm en su banco numérico. Las capas pueden conservar
formas esquemáticas; continuidad y paridad no equivalen a fidelidad clínica externa.

### Lectura de interfaces óseas (223)

La interpolación precisa mantiene los ocho nodos originales de RG16F dentro de una celda de
la superficie ósea; no aumenta la resolución fuente de 1,5 mm. La distancia y su gradiente siguen
siendo aproximaciones de ese campo registrado.

## Correcciones de coherencia de textura y Color (243–252)

La orientación de las estrías musculares (248) y de los septos grasos (221)
se deriva del campo material existente. Sus anchos conservan las
aproximaciones anteriores: el muscular solo contempla la ondulación nominal
y omite la métrica corporal, la fascia y el jitter; el graso usa distancias
en coordenadas ideales u,z,d. Las correcciones 249 y 251 quedan aplazadas
tras fallar la aceptación conjunta; no se dan por resueltos esos espesores
normales. Estas correcciones no convierten las
escalas, ganancias o estadística estimadas en parámetros histológicos
calibrados. La textura periódica de pared elimina una costura de coordenadas
con un ajuste local dorsal; no modifica las capas anatómicas ni acredita
una distribución ecográfica humana.

Color suma las autocorrelaciones esperadas de sus cinco submuestras antes
de estimar fase, con la respuesta estacionaria del filtro. Sigue sin
adquirir ensembles IQ por píxel. El ancho espectral, el ruido y la varianza
de fase permanecen aproximados; en particular, la dependencia angular del
ensanchamiento de apertura requiere un contraste independiente. La fase y
la respuesta estacionaria del filtro usan una aproximación polinómica
explícita de seno, verificada contra IQ independiente en Metal y SwiftShader;
esto corrige precisión numérica entre drivers, sin añadir adquisición IQ ni
calibración física. La ganancia
aplica decibelios de potencia a R1; las cifras históricas del control con
exponente /20 no calibran este control corregido.

La potencia de los ecos difusos de Color toma el cuadrado de la amplitud de
retrodispersión estimada para cada material (497). El suavizado de fase conserva
el soporte local de potencia, con el suelo del receptor y la potencia esperada
de sangre tras el filtro si una realización del moteado queda por debajo de ella.

El cine Color conserva R1 en RG32F (254), con la precisión del campo vivo y
sin saturar el rango por almacenamiento. Esto añade 7,37 MB decimales al
anillo de 120 cuadros; no modifica la aproximación analítica del estimador,
su sensibilidad ni la calibración pendiente de ganancia y clutter. La
envolvente B del cine continúa cuantizada a R16F.

Calendario (269): la inversión de pulso THI reserva dos disparos por línea, sin adquirir aún dos
geometrías distintas. El calendario limita B+PW/Color/tríplex; la presentación B pura conserva su
cadencia anterior. Las referencias y controles de intervalos no acreditan un secuenciador de
hardware ni adquisición progresiva por línea. Véase la decisión 269.

Colectoras suprahepáticas (299): 25,3/15,4/11 % del caudal hepático de la red, no su totalidad, para leer la S publicada; el suelo de la S invertida sigue a esa escala. Tributarias suprahepáticas (281): su caudal de referencia escala con el área de la rama
y 0,85 de la velocidad media de la colectora. El territorio no representado completa
el caudal de cada colectora. Este factor evita que una fracción fija sobredimensione
la velocidad periférica; es provisional, **NEEDS_CALIBRATION**, y no representa una
medición humana ni una estenosis. Los cambios de dirección, proyección angular,
perfil radial y dilatación siguen actuando sobre Color y PW. Las ramas portales de segundo
orden siguen la misma regla con 0,84 a la derecha y 0,64 a la izquierda (296): razones de
máximos de un estudio piloto, aplicadas a velocidades medias, también **NEEDS_CALIBRATION**.

### Movimiento de la sonda (283, 496)

PW recibe la traslación media de la cara y Color la del centro de curvatura del convexo.
Ambas velocidades se estiman con el tiempo integrado de cada lote, cuantizado en pasos
de 4 ms. Para Color, una sola velocidad aproxima el movimiento de todos los pulsos del
paquete y la velocidad tisular conserva la aproximación de la decisión 295.

### Pared lateral y Color con filtro bajo (284)

El cierre parabólico no erosivo del perfil estimado usa el espesor parietal y un radio nominal de 120 mm. Puede aumentar la separación residual pared/víscera. No aporta segmentación ni biomecánica nueva; las comprobaciones de contención y continuidad son de poses muestreadas. Color renal inicia ±20 cm/s / 50 Hz / 6 dB; PW ±40 cm/s / 20 Hz independiente. Son ajustes estimados. La prioridad B ya no se anula por potencia elevada; permanecen flash hipoecoico, pérdida de flujo lento con filtro alto y aliasing con escala baja. La prueba empareja ruido sólo en el experimento, sin cambiar el producto.

### Continuidad de la compresión (285)

La compresión interpola sus controles con B-spline cúbica; conserva las restricciones radiales del modelo, pero no añade biomecánica ni movimiento por disparo. La vesícula lleva una pared estimada de 1,8 mm, sin ayuno ni distensión adaptados al caso. **[EXTRAPOLACIÓN PROPIA] / NEEDS_CALIBRATION**.

### Pared cava única: ensayo no promovido (316)

La producción conserva el filtro de área de 0,2 s de la decisión 73 y la separación
entre luz y almacenamiento. El ensayo implícito con un volumen supra explícito y
viscosidad de cava anterior ovina de Zócalo 2008 no conserva la respiración sana ni
todos los patrones renales. No se trasladan esos coeficientes a una VCI humana como
si estuvieran calibrados. La formulación, protocolo, negativos y frontera están en
[el informe del ensayo](fidelity/ivc-wall-frontier.md); no sustituye la decisión 73.

### VCI infrahepática del caso E (623)

Se varió solo la presión intraabdominal basal (PIA) en E. La diferencia es el máximo absoluto entre
diámetros equivalentes de la elipse visible y del volumen de la red dividido por la longitud.
El máximo anteroposterior (AP) se mide aparte. Ventana de 30 a 42 s tras el inicio, paso de 4 ms.

| Respiración       | PIA (mmHg) | Diferencia (mm) | Máximo AP (mm) |
| ----------------- | ---------: | --------------: | -------------: |
| Tranquila         |          6 |            1,88 |          29,84 |
| Tranquila         |         16 |            6,08 |          14,29 |
| Apnea espiratoria |          6 |            1,32 |          30,09 |
| Apnea espiratoria |         16 |            3,59 |          15,47 |

A los 34,152 s con PIA 16 y respiración tranquila, los diámetros equivalentes son 12,86 y 6,78 mm.
La prueba reconstruye el área de almacenamiento desde dos elipses consecutivas mediante
`A[n] + (A[n] − A[n−1]) / expm1(Δt / 0,2 s)`. El error máximo en diámetro queda por debajo de
10⁻⁸ mm. Es precisión numérica. El retardo explica la separación entre señales, mientras que el
cambio de PIA modifica también la red. La inversión solo sirve para auditar el modelo. No se aplica
al calibre del alumno. El tiempo de respuesta sigue sin calibración humana (316).

### s0028: paquete B, pared y sólidos (317–321)

P2 r2b (320) lleva la pared regional r1c a CPU, Worker del corte, 3D y GPU con una sola regla: proyección EDT
directa `p − τ·∇τ/|∇τ|²`, semilla polar y carta bilineal; la inversa S−dN sólo existe offline. La banda blanda
D/E no identifica músculo; piel E1,5 mm, fascias/peritoneo e identidad muscular U. Con celda D/E la consulta vale
a cualquier profundidad (más allá de la cara interna es interior del cuerpo); U sólo si algún soporte de la celda es
U o fuera de z. La proyección directa no es la inversa: en los testigos |Δ| ≤0,484 mm de frontera y ≤0,433 mm de
profundidad. Pliegues: el 0,35–5,88 % de los píxeles de banda por ventana cae en triángulos de orientación negativa
de la inversa, casi todos a más de 20 mm; en el interior sólo importa el signo de inside y sólo ≤86 píxeles
plegados por ventana tienen una celda vecina que lo invertiría. Normal de cara analítica −∇τ − P(∂B/∂c·∇c + ∂B/∂f·∇f),
sin curvatura de la proyección ni pendiente del centro de fila: frente a diferencias finitas de la propia consulta,
p50 8,3°/p90 25,5° en la fascia, mejor que la normal cutánea sola (21,4°/51,2°). La GPU lee carta y centros por
texelFetch e interpola como la CPU; sus normales coinciden (p05 = 1,0). Una celda U no tiene cara para la
clasificación (tejido no segmentado, sin interfaces), pero sí, como estimación rotulada, para la sonda y la respiración
(r2b-U): la sonda acopla donde toca piel; el nodo cuya entrada cae en U comprime contra la cara interna E del nodo
conocido más cercano a ≤12 mm (bloque derivado offline) y, sin él, sólo por la piel, sin resistencia de pared pero con el mismo apretón (554). El peso
respiratorio de una celda U es smoothstep(p10, p90, −τ) con la cara interna conocida de su fila, no la cara local: la
pared U puede moverse algo al respirar y, en la frontera con una celda D/E, el peso salta (|Δw| ≥ 0,5 en 70–398 pares
de píxeles por plano, sin costuras 0↔≥0,5 dentro de órganos). [ESTIMADO] La cúpula E/P7 se conserva
fuera de las máscaras fuente, sin recorte hepático. Es una política conservadora explícita, no una segmentación
completa. El perfil se prolonga como aproximado fuera del soporte EDT. No se relajan las cotas 1,5/3 mm ni se añaden
excepciones a la umbilical de 317; [migración](anatomia/migracion-s0028.md).

P3 r2 (321, pendiente; CPU y Worker): la clasificación s0028 reúne los dueños independientes antes de cualquier orden
y no elige material en un conflicto (U). La grasa compatible D es composición por vóxel (HU [−190, −30], ≤30 mm del
riñón, fuera de las 117 máscaras y de la envolvente renal) y se dibuja con el material genérico de grasa: no identifica
Gerota ni compartimento perirrenal/pararrenal. El riñón conserva su borde D e interior U (sin corteza, médula, seno,
cápsula ni vasos procedurales dentro) y el quiste izquierdo se trata como líquido de un quiste simple [ESTIMADO]. Los
vasos procedurales de la otra persona se evalúan antes del material de un único dueño: pueden entrar en hígado,
páncreas, grasa compatible D y puntos sin dueño. El conflicto U se resuelve antes y el riñón/quiste excluye esos tubos;
no existe una exclusión general de los vasos por los dueños P3. Las redes de la misma persona quedan para P5 y la
cúpula E para P7. [Migración](anatomia/migracion-s0028.md).

P3 r3 (321, pendiente; GPU, contorno y compresión): la GPU reproduce la política P3 sin bucles con los mismos campos y
páginas. El borde O de la máscara renal se trata como cara acústica de cápsula (`RenalCapsule`) a < 1,2 mm a ambos
lados, también en las superficies del seno que la máscara deja fuera [ESTIMADO]: no es una cápsula segmentada. Zonas
rígidas en la compresión (decisión 63): en cada uno de los 64 nodos se busca, en el material de apnea, el primer hueso
alcanzable (κ ≤ 3) y el tramo renal delante; entre nodos los parámetros se interpolan como la tabla, así que los bordes
laterales del riñón entre dos nodos aún se deforman (|∂s/∂r| ≤ 0,38). La pared no cambia y el tejido blando entre pared
y hueso absorbe la presión (deformación hasta 0,54 por ventana; main hasta 0,51). Costillas y cartílagos dentro de la
pared o bajo la cara siguen el contacto P2 (P8). La tabla no sigue a la respiración. [ESTIMADO]
[Migración](anatomia/migracion-s0028.md).

Una persona, registro rígido único, sin HU→brillo ni etiquetas exteriores→histología. La piel
se deriva del componente corporal mayor >−400 HU por corte, con huecos rellenos y brazos
conectados conservados. B almacena XY RG16F en 1.024 rayos cada 0,75 mm. Exactitud sólo bajo
el contrato muestreado 1,5/3 mm en D (Z −210…+60 mm, φ completo), con excepción local declarada
del ombligo: 3,140913 mm en LAS [−0,927874;111,974688;−164,613793]; diagnóstico fino 3,314219 mm
conservado. Pelvis/ingle aproximadas, sin restringir movimiento. No es Hausdorff continuo.

La profundidad auxiliar usa EDT R16F de 3 mm del mismo TAC, dentro del atlas abdominal, sin
sustituir los campos fuente de 1,5 mm. Su exactitud se exige donde hay referencia TAC; a ≥12 mm
fuera de piel, en aire sin consumidor y fuera de rejilla CT, es desconocida, no aprobada.
El clamp EDT más distancia a caja conserva continuidad, no acredita referencia exterior ni
exactitud de tejido sin TAC. Contacto, pared y cobertura de consumidores se revalidan en P1.
Gas conserva ocupación/etiqueta nearest, no SDF continuo. La capacidad de anotación vacía
(5.671.296 B RAW, ~7 KB gzip) es U: cada llenado mide descarga real de nuevo frente a 19.510.002 B.
P0 no tenía runtime/activos nuevos. El ensayo local P1 y su parada se describen a continuación. [Evidencia y puertas](anatomia/migracion-s0028.md).

P1 r4c (318) conserva el lector especializado y la anatomía paralela explícita. Las mallas
offline indexadas Float32 expanden exactamente los 19 campos fuente (cota 0 mm): orden,
orientación, normal plana e iluminación intactos, sin extracción al arrancar. El contrato fija
hashes/procedencia/marco y se reextraen las fuentes en una prueba lenta. Dos copias CPU
permanecen; el Worker sólo clasifica el corte. Poses/pared, clasificación mínima, categorías B
y gas nearest sin SDF continuo siguen provisionales P2–P8; psoas desconocido sin alias (los discos, estimados desde la 531).

Paridad muestreada CPU/GPU/Worker y consumidores de profundidad/contacto documentados en
[migración](anatomia/migracion-s0028.md). Siete etiquetas del lector real (+1 lung crudo)
difieren exactamente en empates nearest double/Float32; índices y perturbaciones ±0,001 mm
explican los casos, conservados como negativos. No se afirma igualdad exacta ni exactitud
anatómica fuera del TAC. Las diez láminas se abrieron con bundle/mallas visibles y rótulo
provisional; no acreditan ventanas P2–P8 aceptadas.

El propietario retiró antes de r4 el techo 1 GB/objetivo 800 MB: Metal exige Σ app ≤2 GB
y Swift arranque/contexto sin techo de memoria. Tres pares dan Σ1,447–1,460 GB actual y
1,710–1,772 GB B, incremento 0,250–0,325 GB; picos muestreados, no continuos. La dieta
global es posterior. Descarga **24.484.081 B**, sobre preferencia 19.510.002 B, dentro
de 25.000.000 B autorizados; margen **515.919 B**. JS deja **42.939 B**.
[Evidencia/negativos](evidence/s0028-p1/README.md); no es validación clínica.

Historial anterior a A17: el cuarto par Metal repitió por carga externa el segundo, conservado: actual 1,548 s/Σ1,461 GB,
B 1,279 s/Σ1,712 GB, incremento 0,252 GB; también cumple los límites. Las tres pasadas
principales anteriores no se sustituyen por esta repetición.

A17 evita el falso timeout del Worker durante los ticks de presentación mientras la GPU
está pendiente; no cambia sus 3 s por cuadros activos ni el control de Worker colgado.
El humo x64 fallido y la regresión roja se conservan; el escenario original pasa corregido.

## Cortical vertebral y gas intestinal (325)

Cortical vertebral con pendiente rms 0,3 [ESTIMADO] frente a 0,15 de la costal: lóbulo −1,4 dB a 20°, −7 a 35°, −31 a
50°. No se midió la rugosidad de una vértebra; el criterio es que el techo del cuerpo se vea como un arco brillante en
el rango de incidencias de las ventanas. La difusa sigue apagada desde el ángulo crítico (decisión 88). Gas intestinal:
cara con la R y el perfil de la pleura en incidencia normal, ganancia 0,15–1 y posición dentro del segmento de A0 (1,125
mm con 18 cm) dadas por ruidos de valor anclados al cuerpo (celdas de 2,5 y 3 mm); estrías de la cola sucia hasta 1,05
en bandas de 1,5 mm [EXTRAPOLACIÓN PROPIA]. Ni la forma del gas ni su movimiento cambian; la cara no tiene normal propia,
así que no se apaga con la incidencia. Pendiente: comparar con capturas reales de gas y de columna; reverberación
costilla–sonda.

### Lóbulo de la difusa de las capas de la pared (327)

La difusa de las caras de la pared sigue exp(−tan²θ/(4·0,25²)) sobre la ley de Lambert: [ESTIMADO] a partir de la anisotropía
de fascias y tendones, más ancho que el de un tendón porque las metas de la 62 (líneas ≥ 4 dB en las poses del banco, con
5–15° de inclinación) no admiten uno más estrecho. De frente el nivel es el de antes. Los septos de la grasa, las estrías, el
psoas y el cuadrado conservan |cosθ|⁴, y s0028 conserva Lambert. La sonda amolda la pared y la cápsula hepática a su cara (63),
así que en las ventanas de incidencia casi normal las capas siguen paralelas de borde a borde: el amoldamiento parcial de las
capas profundas queda pendiente. No es validación clínica.

### s0028: interior renal del propio TAC (341)

El riñón s0028 toma su interior del rótulo offline de `tools/anatomy/s0028-renal-interior.py`, por vóxel nearest de 1,5 mm y
sin distancias entre tejidos: los límites corteza–médula y del seno salen escalonados a esa resolución. Corteza y médula son una
hipótesis E (umbral de Otsu del HU suavizado; d′ nativo 1,4 y 1,3, bajo el 2,0 que pedía D). Seno graso y luz del colector son
D. Los vasos del hilio y sus interfaces, que el exportador deja U, se muestran como contenido del seno
(`s0028-renal-sinus-fill.py`): el compartimento es D, tratarlo como material ecogénico del seno es [EXTRAPOLACIÓN PROPIA]. La
boca hiliar a menos de 3 mm del exterior sigue U. El HU decide dónde está cada tejido, no su brillo. No es validación clínica.

### s0028: grasa del abdomen a 3 mm (343)

Fuera de las cajas renales de la grasa P3, la grasa compatible D sale de celdas de 3 mm: una celda es grasa si al menos 5 de
sus 8 vóxeles de 1,5 mm tienen HU en [−190, −30] y no pertenecen a ninguna máscara fuente. Es la misma regla a menor resolución:
los bordes de esa grasa salen escalonados a 3 mm y una lámina de grasa más fina que la celda puede perderse. Solo se aplica donde
ningún otro dueño reclama el punto, ni la pared, ni un vaso fuente, y nunca sobre la cúpula E del diafragma. Sin carta de pared,
el panículo también sale como grasa porque el TAC lo dice. El HU decide dónde hay grasa, no su brillo. No es validación clínica.

### s0028: troncos de la aorta y la porta desde sus máscaras (345)

La aorta, el tronco portal, las ramas portales derecha e izquierda y la vena esplénica de s0028 siguen el camino más central de
sus máscaras (`s0028-trunks.py`), ajustado a nueve nodos como mucho por tubo (se aparta 1,5 mm o menos del eje medido). El tubo es
circular, con el radio inscrito en la máscara: donde la máscara es más ancha (confluencia, porción umbilical) el vaso sale más
estrecho que el real. La confluencia con la esplénica es la mayor caída de radio del camino, no una marca anatómica segmentada. Los
vasos que nacían de esos troncos (ramas portales de segundo orden, mesentérica superior, tronco celíaco, renales, ilíacas) son
[EXTRAPOLACIÓN PROPIA]: conservan el trayecto de la otra persona con el origen arrastrado al tronco real. No es validación clínica.

### s0028: diafragma bajo la base del pulmón (348)

El diafragma de s0028 no está segmentado. Se dibuja como una lámina de espesor fijo pegada por debajo a la máscara de su pulmón,
solo donde ninguna otra máscara reclama el punto; donde el hígado toca el pulmón, la cara la dibuja la cápsula hepática. «Por
debajo» se decide con dos lecturas de la distancia al pulmón. Es [EXTRAPOLACIÓN PROPIA]: sin pilares, hiatos ni inserciones
costales, y en el mediastino puede rodear estructuras hiliares que el ultrasonido no alcanza. No es validación clínica.

### s0028: cava y suprahepáticas desde su TAC (349)

La cava infrahepática es un tubo elíptico (eje anteroposterior 0,8) con el área del corte de su máscara. Las suprahepáticas no tienen
máscara: su eje es el esqueleto que el candidato P5 r1 extrajo del TAC y su radio, el del área realzada en el corte perpendicular
(HU por encima de la mitad entre el eje y el parénquima), entre 1,5 y 6 mm. El nombre de cada vena es [EXTRAPOLACIÓN PROPIA] por
posición, y la unión de la media con la izquierda en un tronco común es un puente recto de 16 mm sobre un tramo que el candidato no
conecta. La tributaria de la izquierda y las ramas distales siguen estimadas. El HU dice dónde está la luz, no cómo se ve.

### s0028: vasos renales en el marco de su riñón (350)

El riñón de s0028 no tiene vasos segmentados. Sus venas y arterias renales e interlobares son las estimadas del modelo, colocadas
en el marco de cada máscara renal (centroide, eje principal, muesca hiliar): quedan dentro del riñón, pero su trayecto no sigue las
pirámides ni las columnas del rótulo del TAC. La arteria esplénica, sin máscara, acompaña a la vena esplénica de la persona a 5 mm.
Todo ello es [EXTRAPOLACIÓN PROPIA]. No es validación clínica.

Desde la decisión 564 la médula son pirámides regulares, 17 en cada riñón, repartidas entre los vasos interlobares y con el vértice
hacia el seno. Son una idealización: el TAC de partida no individualiza las pirámides. Ocupan el 17 % del parénquima, cerca de la mitad que en un
adulto (28–35 %, Liefke 2022 y Radiology 1983): con más, las columnas de corteza se estrechan y dos vecinas se leen como una banda oscura. Su brillo (0,24,
frente a 0,72 de la corteza) se eligió mirando la imagen, no midiéndola [ESTIMADO].

La decisión 486 coloca un par izquierdo en una columna de corteza y lo conecta a los extremos de la
arteria y la vena del hilio. Diámetros y caudales se escalan con las interlobares derechas y el modelo
reparte el lecho renal por igual entre ambos lados. Se conserva el plano de la ventana esplenorrenal.

### s0028: qué grasa es cada una (563)

Lo que ningún órgano reclama dentro de la cavidad es grasa, la rotule el TAC o no. Su aspecto lo decide el lugar: perirrenal a menos de
14 mm del riñón, hipoecoica junto a la pared y al corazón, y visceral en el resto. Entre la hipoecoica y la visceral se pasa grano a
grano, en 12 mm (24 donde la pared no está medida). «Dentro» es pasada la cara interna de la pared conocida; donde la carta no conoce la
celda, a más de 50 mm de la piel. Son espesores de adulto [EXTRAPOLACIÓN PROPIA], no una segmentación de compartimentos grasos.

### s0028: capas de la pared que el TAC no resuelve (352)

La carta de s0028 da el espesor del panículo y de la banda blanda de la pared. Lo demás es aspecto estimado: la banda se dibuja como
músculo estriado (no hay máscara de rectos ni oblicuos); la fascia superficial se pone al 45 % del espesor de la grasa; y la grasa
pegada por dentro a la pared se dibuja hipoecoica como preperitoneal: 33 mm por delante y unos 17 en el flanco (533 y 563). Son reglas
para que la pared se lea como en una ecografía [EXTRAPOLACIÓN PROPIA]; ninguna es una medida de esta persona.

En los flancos la fascia y la cara interna siguen la carta ideal (559), que se estima donde el TAC no las midió: su posición ahí es una
idealización docente.

### s0028: vasos sin máscara, trazados por relación anatómica (354)

La arteria mesentérica superior, la arteria renal derecha y las arterias hepática común y propia de s0028 no tienen máscara ni
realce suficiente en su TAC. Su trayecto es una tabla escrita a mano (`ROUTES` en `people/s0028/vessels.ts`) que respeta las
relaciones habituales: la mesentérica nace de la cara anterior de la aorta, pasa por delante de la vena renal izquierda y baja a la
izquierda de su vena; la renal derecha pasa por detrás de la cava; la hepática común sale por encima de la confluencia portal y
queda por delante de la porta. La vena mesentérica superior sí es la del TAC, salvo su entrada en el tronco (568). Los ejes de todos los troncos se dibujan como curvas
que pasan por los nodos medidos: entre nodos, la curva es una interpolación [EXTRAPOLACIÓN PROPIA], no una medida.

### s0028: brillo de la grasa y del contenido digestivo (355)

Los valores de `S0028_TISSUE_LOOK` (grasa perirrenal y visceral, contenido del estómago y del colon) son de aspecto: se eligieron
mirando las ventanas para que los órganos se separen como en una ecografía, no se midieron. El TAC dice que el estómago y el colon
de esta persona están llenos; no dice cómo suena ese contenido.

La luz gástrica conserva la agrupación leve (σ 0,5) y un 3 % de nodos a ×9 en la retícula de 0,42 mm (578).
Con la base 0,45 de s0028 y el factor común 0,3, el fondo queda a −17 dB y las partículas a +2 dB respecto al hígado nominal
antes de modular la concentración. En cada plano de elevación, un ruido de valor material de paso 3,5 mm centrado en cero (n)
desplaza la consulta del moteado en 0,42·n mm por eje y multiplica la amplitud por 0,678·exp(3,5·n). La potencia media del
factor es aproximadamente uno antes de mezclar los planos y filtrar. Es una suspensión fija y heterogénea [ESTIMADO],
sin sedimentación ni burbuja gástrica (363). El duodeno y el resto del delgado comparten el material (384).

### s0028: corazón sano (545)

La forma es la del corazón promedio de 19 adultos sanos de Rodero y otros (2021, [Zenodo 4593739](https://doi.org/10.5281/zenodo.4593739),
CC BY 4.0), deformada hasta las cámaras que TotalSegmentator v1 rotula en el TAC de esta persona
([Zenodo 6802614](https://doi.org/10.5281/zenodo.6802614), CC BY 4.0). La cavidad del VI gana 1,5 mm sobre la pared:
sin eso quedaba como un remodelado concéntrico. Lo que esa malla no trae es idealizado y no se midió en ella: papilares, trabéculas,
banda moderadora, fosa oval, tres centímetros de tronco pulmonar, valvas, cúspides y cuerdas (dos por papilar). Sus tamaños son los de
un adulto sano.

El latido es un solo desplazamiento, de telediástole a telesístole, recorrido según la curva de vaciado: el anillo mitral baja 12 mm y el
tricuspídeo 17, la pared pierde un 3 % de volumen y la punta se mueve 4 mm. Las valvas giran sobre su anillo con tiempos
fijos, no con las presiones. La torsión es de 8° en la punta y 3° en la base. El corazón no empuja al hígado ni al pulmón. **[EXTRAPOLACIÓN PROPIA]**

El corazón sano no cabe entero en la máscara del TAC: unos 50 ml quedan fuera de ella, en grasa y en la
lámina del diafragma, que por eso cambia algo con el latido: las raíces de los grandes vasos y hasta 3 mm de pared en telediástole; en telesístole,
hasta 9 mm en algunos puntos y algo de la aurícula derecha. Nunca entra en hígado, pulmón ni hueso.

En la desembocadura de la cava, el labio posterior sigue el contorno de la aurícula al llegar al inicio del tabique
(z = 22 mm en reposo). La transición usa los 4 mm de la unión de las luces a cada lado de esa altura y conserva el límite
septal. Si la cava dilatada asoma fuera del saco, ahí también se recorta la punta. **[ESTIMADO]**

El aspecto del miocardio (láminas, grano, manchas y caras a trozos) y la atenuación del espejo del pulmón junto al corazón se eligieron
mirando ecocardiogramas reales, no se midieron. Tras el pulmón pegado al corazón tampoco hay sombra sucia: el eco real
ahí es negro. Dentro del saco, lo que no es corazón se dibuja como grasa.

En s0028, el eco del pericardio usa una pendiente efectiva (`slopeRms`) de 0,70 y una ganancia de amplitud de 0,50
**[ESTIMADO]** (decisión 595). Se eligieron por comparación visual en las ventanas subcostal y subxifoidea.
La respuesta angular se ensancha sin cambiar la inclinación de las facetas. Frente a la tabla común (0,20 y 1),
el eco especular frontal baja 7,2 dB y el difuso sube 4,9 dB antes de formar la imagen. A incidencia rasante
el especular sigue apagándose.

### s0028: cuánto cede la pared bajo la sonda (360)

La pared cede el 40 % de lo que la cara hunde la piel, con tope de un tercio del espesor de su grasa. Son cifras estimadas: la
literatura dice que la grasa subcutánea es muy compresible y que el hígado cede un 12–15 % con presión ligera, pero no da el
reparto. El perfil es lineal en toda la pared, así que el músculo adelgaza en la misma proporción que la grasa. Donde la carta no
separa la grasa (celdas sin datos con cara estimada) se toma el 70 % de la pared.
Bajo la sonda la pared se dobla como una lámina (559). Las costillas no ceden ni giran: la hoja que las lleva baja como un plano, nivelado
hasta 11°, y el tejido de encima conserva alrededor del 55 % de su espesor o más (53 en el peor caso medido). Entre dos costillas queda
menos: en las poses de inicio, 55 % en el tronco portal y 52 en la intercostal apretando 4 mm; a pocos grados de la porta, hasta un 42 % y,
apretando, un 38 (antes, 62 y 57). En el corazón queda más que antes. Con la compresión casi nula, la línea del borde del tronco portal
puede saltar 2 mm al mover la sonda.
Los 11°, el 55 %, la curva de ± 6 mm con que la pared se dobla más allá de ellas y los demás umbrales de `ribCage.ts` son estimaciones,
no medidas [ESTIMADO]. Las ramas del hígado y del riñón cambian de sitio en la imagen unos milímetros respecto de la versión anterior, no
en el cuerpo. El riñón y el hueso no se comprimen, y su efecto se reparte entre líneas (562).

### s0028: hígado idealizado en su cara anterior (361)

El campo `liver` ya no es la máscara del TAC en su cara anterior: la boca de la fisura del ligamento falciforme está cerrada y la
superficie, alisada a 3 mm. Dentro queda la grasa de la fisura como un foco aislado. Entre la pared y el hígado, el volumen
superficial sin dueño prolonga la grasa preperitoneal estimada (473). El borde inferior y
las caras hacia el riñón, la vesícula, la cava y el hilio seguían siendo las del TAC hasta la decisión 372, que alisa a 3 mm toda
la superficie: desde ella ninguna cara del hígado es exactamente la de su máscara.
En el flanco derecho (473), el peso respiratorio sigue una rampa entre 40 y 92 mm bajo la piel. Su extensión lateral es
una idealización local para que las trayectorias sigan siendo invertibles a inspiración profunda.
En el contacto lateral se ajusta una superficie cuadrática al campo hepático y una transición suave a los tejidos vecinos (474).
Las capas de pared de ese tramo se estiman a partir de la misma carta con un suavizado local que admite puentes entre nodos de distinta profundidad.

### s0028: espejo pleural solo en la base del pulmón (362)

El umbral que separa la base (espejo) de las demás caras (sombra sucia) es de aspecto, con componente caudal de la normal media mayor
de 0,5. No modela la curvatura real de la pleura. Tras la cava se excluye el espejo (554). Para el pulso completo de la cara sin
espejo (573), la ganancia frontal pasa de 2,2 a 8 entre 15 y 25 mm de la línea media [ESTIMADO]: la línea tras la cava deja de
recortarse y se conserva la ganancia de las líneas A intercostales (575). La cara que hace espejo (diafragma con pulmón detrás)
lleva una ganancia de 0,42 [EXTRAPOLACIÓN PROPIA], la que compensa su pendiente ensanchada (0,21/0,5), como en la cortical de
la 583: sigue siendo la línea más brillante del corte, pero fina. El valor medial se eligió mirando la imagen.

Desde la 565 el espejo se apaga cuando al haz reflejado le faltan menos de 145 mm para salir por la piel, del todo a 100: con la base del
pulmón lisa repetía la pared en barras. Las dos distancias se eligieron mirando la imagen [EXTRAPOLACIÓN PROPIA].

En la portal, una línea alcanza la cava y la vecina devuelve hígado reflejado. Con los trayectos separados en A (508), D reparte
parte del eco reflejado en un halo lateral con la fase de los lóbulos. [EXTRAPOLACIÓN PROPIA] La desviación crece 0,21 mm por mm
recorrido tras los primeros 2 mm del espejo. Se usa el radio de imagen también en las miradas dirigidas. Es una aproximación a
la dispersión de las facetas, sin trazar rayos adicionales. Se conserva la energía del núcleo, pero en el borde cambia el contraste
de los ecos vecinos y dentro del espejo puede perderse detalle.

### s0028: estómago sin gas (363)

El gas del estómago que muestra su TAC no se dibuja: ese volumen es contenido gástrico. Es una idealización docente, no un dato
de la persona. El gas del colon y del intestino sí se conserva.

La decisión 478 aproxima las paredes del tramo antral que se ve en la ventana portal subcostal. Para que la luz se afine hacia
los extremos, el semiespesor objetivo del antro baja de 9,5 a 6 mm en 24 mm [ESTIMADO]. Se mantienen las capas y el espesor de la
pared gástrica. La geometría representa un estado fijo. El torso omite la malla del tubo digestivo (539).

### s0028: grasa visceral donde el TAC no rotula (364)

Dentro de la cavidad, un punto sin máscara ni grasa por densidad se dibuja como grasa (rotulado `grasa-estimada`), con el aspecto que
le toca por su lugar (563). El TAC no lo afirma: es la hipótesis más simple para que el fondo no muestre la rejilla de 3 mm.

### s0028: calibre idealizado de las suprahepáticas (365 y 605)

El calibre de las suprahepáticas crece de la punta a la cava según una curva idealizada y nunca disminuye: las tres principales llegan con
8 mm de diámetro y sus tributarias, con 5,8 como mucho (530). A medio trayecto quedan algo más finas que en su TAC (la derecha, 2,9–3,2 mm
de radio donde mide 3,4–3,6). La curva, los 8 mm y los 25 mm del tramo en que se abren son cifras de aspecto, no medidas.

[EXTRAPOLACIÓN PROPIA] Tras alisar los ejes, desde cada nodo de una vena principal se exige al menos el ensanchamiento
proporcional a la distancia recorrida hacia su boca. Así se evita un tramo cilíndrico seguido de una apertura brusca.
Esta regularización puede empezar antes de los últimos 25 mm. Ante el cruce de la izquierda con la rama portal lateral
se desplaza su eje hasta 3 mm hacia delante y 3 mm hacia arriba. La corrección se atenúa hasta anularse a 35 mm del centro del ajuste.
Es una estimación geométrica para mantener separadas las luces al dilatarse. Se conserva la velocidad media de referencia.
En una puerta fija pueden cambiar el ángulo Doppler, la fracción de sangre y el punto del perfil radial muestreado.

### Eco de las paredes vasculares de s0028

En B, la amplitud de retrodispersión del manguito periportal y de la pared arterial es 9 respecto al hígado [ESTIMADO].
La mezcla de tejidos por el haz puede aclarar la luz de ramas pequeñas. Color conserva 5,5 y 4,5, respectivamente.
En la VCI, a la reflexión de Fresnel de la decisión 484 se suma solo hacia la pared su perfil especular multiplicado por
(δ/σh)² [EXTRAPOLACIÓN PROPIA]. Se conserva la geometría. El pulso puede desplazar el borde aparente en B y M según el
nivel de gris usado para medir.

En modo B, si el centro del haz cae dentro de una vena y los tres planos de elevación solo muestrean sangre,
`venousWallTail` estima el eco difuso de la pared que se pierde entre planos (596). Conserva la fase local y usa una
gaussiana de dos vías según la distancia por la normal material [EXTRAPOLACIÓN PROPIA]. Omite la orientación de la pared
fuera del plano. La amplitud en el borde multiplica la reflectividad por 2,3 en la VCI y las venas de pared fina
(incluidas las suprahepáticas y renales) y por 1,4 en la porta, de manguito brillante [ESTIMADO].
El alcance a 1/e es el menor entre σ de elevación, 2 mm y el 40 % del radio local de curvatura [ESTIMADO].
Puede reducir el calibre aparente y el contraste de las ramas pequeñas. Se desactiva con Color y en modo M.

### s0028: calibre de la VCI donde se mide (464 y 529)

La VCI de s0028 lleva el radio basal de referencia de la fisiología (10 mm) en dos tramos de medida. Uno está debajo de la
suprahepática derecha y baja hasta el hilio; el otro está antes de la aurícula (z −95 a −36 y −6 a 5). Entre ambos recupera gradualmente el estrechamiento
y la apertura que se ven en el TAC. El modelo idealiza el calibre en los sitios de medida (decisión 361) y deforma todo el perfil
con la respiración.

### s0028: pedículo portal por delante de la cava (529)

El tronco portal, las arterias del hilio y la vía biliar van 6,5 mm por delante de donde los sitúa su TAC. En reposo la separación
del TAC basta, pero la cava dilatada de los casos congestivos invadía la porta. En una persona real la cava distendida desplaza a sus
vecinos; aquí el pedículo no se mueve con ella y el sano queda con 13 mm entre la cava y el tronco portal. El desplazamiento se apaga
hacia las ramas izquierdas.
La arteria renal derecha sigue pasando por detrás de la cava y su luz se pierde bajo ella cuando se dilata.

### s0028: suprahepáticas tendidas en su ventana (530)

La media y la derecha se acercan un 85 % al plano de su ventana, hasta 10 mm. Lo que está a más de 30 mm del plano y la confluencia no
se mueven, y la rama posterior derecha solo en su unión. Una persona real obliga a abanicar para seguirlas; aquí se ven en un solo corte.

### s0028: discos intervertebrales estimados (531)

El TAC no los rotula. Son cartílago donde había grasa a menos de 7 mm de las vértebras, dentro de una columna de 18 mm de radio (14 en el tórax) que
sigue la curva medida de los cuerpos, termina en su dorso y acaba bajo L5-S1. El disco es un único material.

[EXTRAPOLACIÓN PROPIA] El grosor del corte reúne el frente del anillo y el reborde de los platillos en un solo eco.
Por delante se usa la más próxima de las dos superficies para la distancia y para la normal media a 3 mm. Se conserva
la atenuación del cartílago y se omite la segunda cortical dentro del disco. El modelo no resuelve el núcleo ni el
ligamento longitudinal anterior.

### s0028: contorno del hígado idealizado (560)

El hígado llena la grasa que lo separaba del diafragma, el corazón y la pared, sus caras son lisas y su borde inferior es una cuña roma.
Frente al antro se redondea la unión de las caras hacia dentro con un alisado local de 12 mm [ESTIMADO]. El volumen pasa de
1.472 a 1.465 ml (1.458 con el relleno de la 539, 1.354 antes de él). El lóbulo izquierdo acaba en cuña unos 45 mm
antes que en el TAC, que lo prolongaba con un muñón de 7 cm² sobre el estómago. Es un hígado de adulto sano apoyado en sus vecinos, no el
de este TAC. No cambia ningún otro órgano ni ningún vaso.

### s0028: interlobares hacia el borde convexo (395)

Las tres raíces interlobares de s0028 (las de la otra persona en su marco renal) van del seno hacia el borde convexo, sin el giro
de −0,4π que en la otra persona las orienta hacia su ventana renal (decisión 309). Un riñón real las tiene alrededor de todo el
seno; el modelo solo dibuja esta fila, la que se interroga en VExUS. Es una regla de orientación, no una segmentación del TAC.

### s0028: área de flujo de las suprahepáticas (392) y de la porta derecha (551)

Las suprahepáticas de s0028 fluyen con el área de referencia del adulto (`vesselTree.ts`: radios 5,6 / 4,5 / 4,2 mm y 6 en el
tronco común, desembocadura de 8–10 mm, B.2), no con la de su TAC (3,4 / 2,8 / 2,7 y 2,8): la segmentación de una vena fina,
que además se estrechaba antes de la cava. La imagen conserva el calibre de la decisión 365 (8 mm en la desembocadura): la
velocidad es uniforme por vaso (decisión 6) y no se lee del calibre que se ve. La porta derecha hace lo mismo: en el TAC mide 3,9 mm
de radio, menos que la izquierda, y con esa área correría 1,4 veces más que el tronco.

### s0028: aspecto de la pared (366)

Las fascias de la pared se dibujan con reflectividad uniforme (sin la variación a lo largo de la cara de la otra persona) y el
músculo con retrodispersión 0,24. Son valores de aspecto, elegidos mirando las ventanas.

### s0028: cortical ósea (368)

La cortical de costillas y vértebras se dibuja con pendiente de rugosidad 0,5 y, en el cuerpo lumbar, como un cilindro de 22 mm
de radio. Son valores de aspecto para que se vea como un arco continuo; no salen de una medida.
La ganancia de amplitud que compensa el cambio de pendiente respecto a la tabla sería 0,15/0,50 = 0,30 [EXTRAPOLACIÓN PROPIA]:
con ella la especular conserva su dependencia inversa de la pendiente y la difusa su nivel de tabla. Se usa 0,45 (+3,5 dB)
[ESTIMADO, calibrado en GPU]: con 0,30 la columna vista a través del hígado no se leía hiperecogénica. La cima lumbar de frente
recorta menos de 3 dB y la línea sigue fina, con el mismo pulso axial y la misma sombra.

Esa pendiente ensancha el lóbulo del eco, no inclina las facetas: siguen siendo las de 5° de la tabla de la cara (572). Cuando la
cortical corre junto al haz, su eco especular se reparte hasta la línea vecina como el de la pleura (546). La cortical solo se dibuja
por fuera del hueso: la mitad del pulso repartido que caería dentro se dobla hacia fuera, así que el eco se conserva pero queda todo
por delante de la cara, no a sus dos lados. El perfil se apaga antes del borde de la banda de 1,3 mm en que la cortical existe; de
refilón eso deja el 96 % del eco a 130 mm y el 82 % a 240 mm.

Cada costilla es una elipse que recorre su propio eje (561): el eje y el alto salen del TAC, alisados, y el grosor es el 45 % del alto. La
parrilla ocupa 223 ml, frente a 268 en la máscara. La cabeza, el cuello y el ángulo, junto a la columna, conservan su forma.

### s0028: grasa de pared donde no hay carta (371)

Donde la carta de pared no conoce la celda, el tejido sin máscara se dibuja como grasa de pared (rotulado `grasa-estimada`). Es
una estimación de aspecto: ahí hay también músculo intercostal y posterior que el modelo no separa.

### s0028: pared abdominal ideal (559)

Piel, fascia y cara interna de la pared son láminas lisas ajustadas al TAC: siguen a esta persona en grande y no al milímetro. Se pierden
rasgos reales de pocos milímetros (una intersección tendinosa, un pliegue, el vientre de un músculo) y los escalones del reborde costal
quedan repartidos: ahí una cara se mueve hasta 17 mm, y en el flanco bajo, donde la grasa se adelgaza, hasta 21. En los flancos, donde la carta no medía la pared, es una estimación
rotulada; la espalda sigue sin pared. Los órganos no entran en ella. La respiración usa la misma rampa por profundidad que antes, pero la
cara de la que parte ha cambiado: con el diafragma 30 mm abajo, la punta de algunas ramas hepáticas baja distinto (`hvMiddle`, 9,6
mm en vez de 15,1, y sus ramas hasta 5,8 menos; `hvMiddleTributary`, 13,4 en vez de 17,8; `pvLeftLateral`, 22,0 en vez de 26,4; las demás se apartan 3,2 mm o menos). Las portas, la cava y las interlobares no
cambian.

Sin las jorobas del TAC, la sonda empujaba distinto y la cava medía hasta 1,2 mm más o menos. Para conservar su diámetro, la carta lleva
cinco correcciones de grasa y músculo de hasta 1,8 mm (`TRIMS`, en `tools/anatomy/s0028-wall-ideal.ts`) y el contacto da por apoyado un
borde al que le faltan hasta 1,3 mm (`EDGE_GIVE_MM`). Son ajustes a mano, no anatomía [ESTIMADO]. Aun así, en la renal, que corta la cava
de canto, su cuerda más larga crece 0,5 mm (0,7 apretando 4 mm). Fuera del menú cambia más: en el tronco portal la sonda se hunde 2,7 mm
más y esa cuerda baja 0,9 (2,2 apretando); en el flanco, el calibre sube hasta 2,2 apretando.

En el reborde costal el espesor crece a 0,4 mm por mm como mucho. De las costillas medidas, el 3 % queda suelto por dentro de la pared (el
12 en el TAC); donde la pared es estimada, el 34.

### s0028: contornos lisos de los demás órganos (564)

Riñones, bazo, páncreas, intestino, músculo posterior, vértebras y base del pulmón se alisan sin entrar en la pared ni en los vasos. El
borde se mueve medio milímetro de media y su volumen, menos del 5 %. Las capas del tubo digestivo se funden con la pared según se ven más de
canto: primero la serosa, luego la muscular y al final la submucosa [ESTIMADO]. Las mellas de 1–4 mm de la máscara se toman por ruido del TAC; si
alguna era un rasgo real de esta persona, se pierde.

### s0028: acoplamiento por contacto con la piel (374)

Un elemento acopla si toca la piel, aunque su línea recorra la pared de canto. La tabla de compresión interpola entre nodos y ahí
puede deformar algo la pared; antes esas líneas se apagaban para no mostrarlo.

### Historia de la entrada de la cava durante el latido (604)

[EXTRAPOLACIÓN PROPIA] Para estimar si dos adquisiciones siguen alineadas, se usa el centro de la primera sección torácica de
la cava y su radio lateral como margen de elevación. Se compara el mismo punto del mundo a través de las dos deformaciones
respiratorias y cardíacas, con el contacto actual. Es una estimación local. No sigue cada pared ni corrige desplazamientos
acumulados de varios cuadros. El reinicio afecta al sector entero y puede hacer más visible el grano.

### s0028 y el solape de los tramos de la cava (603)

Se conserva el eje abdominal del TAC. Los extremos de radio basal 8,5 y 7 mm y el inicio del tramo torácico 2 mm a la
izquierda y 1,5 mm por encima del último punto abdominal son [EXTRAPOLACIÓN PROPIA]. Se eligieron comparando el contorno,
la entrada auricular, el tabique y la pleura en la anatomía de s0028. Los dos tramos responden a sus presiones regionales.
En el solape se conserva la selección del vaso por distancia a la luz. El modelo no resuelve el flujo dentro de la aurícula.
Los cambios locales de calibre y dirección en esa unión no están calibrados para medir allí el diámetro ni la velocidad.

### s0028: pulmón retirado de la cava y diafragma por delante del pulmón (375)

El pulmón se retira de la cava más llena de los ocho casos (558; 17 ml menos que en el TAC), lo justo para la pared del vaso y una lámina
de diafragma de 2,5 mm. Esa lámina se dibuja también por delante del pulmón lejos de la piel, con espesor fijo: el pilar real es más
grueso y de grosor variable.

### s0028: cápsula hepática frente a grasa perirrenal (378)

La cápsula sube su eco donde el tejido de fuera es grasa perirrenal, con la misma ganancia que frente a la mesentérica (el salto
hígado–grasa). Frente a la grasa de la pared no sube; ahí el borde lo dibuja el peritoneo (379).

### s0028: peritoneo sobre el hígado bajo la grasa preperitoneal (379)

Donde entre la pared conocida y el hígado hay grasa del TAC, la línea del peritoneo se dibuja en la superficie hepática, con la
normal de la cara interna de la pared, que ahí es casi paralela. Donde la carta no conoce la pared no se dibuja.

[ESTIMADO] En este contacto, peritoneo en grasa de pared y cápsula frente a él comparten una ganancia de amplitud
de 0,3. Los dos pulsos quedan a unos 0,7 mm entre sí y se ven como una sola línea. A partir de los 20–22 dB
medidos sobre el parénquima en incidencia oblicua se estiman 10–12 dB con el fondo intacto; con 0,13 (3–4 dB) la línea
se perdía en el moteado. Es una calibración de imagen, sin cambios en impedancia, rugosidad, espesor o atenuación.

### s0028: diafragma bajo el pulmón y grasa epicárdica (380, corregida por la 532)

La lámina del diafragma (348, 375) se dibuja solo bajo el pulmón, con espesor fijo. Donde el corazón queda lejos de él no hay lámina ni
pericardio: la grasa epicárdica toca el hígado sin una línea entre ambos, que en una persona sí existe. La grasa del TAC y lo que el
TAC no rotula a menos de 15 mm del corazón (5 por debajo de z 20, en todo su contorno; decisión 558) se dibujan como grasa hipoecoica
(epicárdica y pericárdica juntas); son distancias fijas, no una medida.

### s0028: músculo de la pared y fascia de Scarpa (390)

El músculo de s0028 tiene un fondo de retrodispersión de 0,06 (la grasa de la pared, 0,16) y sus estrías conservan el brillo que
tenían con 0,24: es un músculo hipoecoico con perimisio ecogénico, no una medida. El músculo posterior, que no lleva estrías de pared,
usa el material del cuadrado lumbar (554): con el fondo del otro salía como una sombra. La cara de Scarpa sube con una ganancia de 0,35 (−9 dB) sobre su reflectividad común. Valores elegidos sobre
capturas con el criterio del responsable, sin referencia cuantitativa.

### s0028: riñón derecho de 110 mm (387)

El riñón derecho de s0028 no es el de su TAC: está estirado ×1,21 a lo largo de su eje largo, con el centro, el ancho y el
grosor fijos, hasta 110 mm de polo a polo. Su seno es el del TAC estirado igual, y sus polos se
aplanan contra hígado, intestino, psoas, vasos y pared donde los pisarían. Es un riñón de adulto promedio sobre la posición de
esta persona, no una medida.

### s0028: origen de las ramas portales (606)

[EXTRAPOLACIÓN PROPIA] Tras alisar los vasos, el eje portal previo más próximo aproxima la unión del esqueleto.
Se proyectan nueve orígenes desplazados más de 1 mm, hasta 5,39 mm en la rama que nace de otra corregida.
El radio se limita al de salida y al del eje receptor sin mover los puntos distales. Se conserva el modelo de
velocidad por vaso. La continuidad geométrica no garantiza señal Doppler en un corte oblicuo.

### s0028: uniones de la porta en curva (385 y 568)

La mesentérica entra en el tronco en la dirección de este, la porta derecha termina en el origen de su rama anterior y la continúa, y la
posterior se abre en curva. Los nodos medidos junto a cada unión ceden hasta 4 mm, y los orígenes de las ramas propias de la posterior
y de la suprahepática media, hasta 5. Salvo la decisión 606, los demás ceden menos de 0,5. La mesentérica pierde su ondulación (2 mm a la altura de z = −120) y ya
no pasa por el centro de la confluencia. El calibre decrece de forma lineal en el tronco (11,4 mm) y la derecha; las
demás ramas conservan el suyo con el límite de la decisión 606. La media llega recta al tronco común en sus últimos 25 mm y pasa 2 mm más cerca de una rama
portal medial izquierda: en la insuficiencia derecha refractaria solo las separa la pared.
Regularización pedagógica (decisión 361), no medida.

### s0028: contenido del intestino delgado y vía biliar (384)

El duodeno y el intestino delgado se dibujan con el mismo contenido que el estómago: en el TAC llevaban contraste oral y como
líquido anecoico se leían como vasos. No se distingue un asa colapsada de una con contenido. La vía biliar es la de referencia
recolocada: el colédoco se corta donde sale del duodeno (la papila no está en ninguna máscara) y el cístico es un tramo recto de
la vesícula al colédoco. No sale del TAC, que no la segmenta.

### s0028: vesícula en ayunas y tríada en eje largo (412, 413, 479)

La vesícula de s0028 no es la de su TAC (contraída, 4,7 ml) sino una pera de 21 ml en su fosa, con la forma del módulo de órgano:
fondo, cuerpo, infundíbulo, bolsa de Hartmann y cuello. Dentro de ella ceden el hígado y el ángulo hepático del colon (13 ml, bajo
el fondo); no hay compresión ni desplazamiento del colon fuera de la pera. El tamaño es el habitual en ayunas, no una medida de esta
persona. La tríada del hilio idealiza el eje largo en la subcostal portal: los tres ejes se ven apilados en un
tramo de 2–3 cm, con la arteria más fina que el colédoco y oblicua fuera de ese tramo. **[EXTRAPOLACIÓN PROPIA]**.
En la bifurcación portal, cinco radios circulares ajustados a los cortes del TAC recuperan parte de la sección no circular
de la luz (480). El radio de referencia del flujo se conserva.

La pendiente eficaz de la cara vesicular es 0,30 [ESTIMADO] para conservar un eco especular a incidencia oblicua.
La pared sigue midiendo 1,8 mm. El refuerzo posterior depende del trayecto por la bilis y de la atenuación del haz.

### s0028: excursión renal derecha (467)

El espacio retroperitoneal derecho sigue hasta el 80 % de la excursión diafragmática. Las rampas encajan en el TAC
estático por fuera de la proyección del hueso y aproximan el movimiento conjunto de los polos. El factor y la
extensión son estimaciones del simulador. **[EXTRAPOLACIÓN PROPIA]**.
[Observación del movimiento renal por RM](https://pubmed.ncbi.nlm.nih.gov/15943515/).

### Supervisión del calibre 2D de la VCI (632)

**[EXTRAPOLACIÓN PROPIA]** En el cuadro congelado se busca un cambio de luz a exterior a ±2 mm de cada cruz,
con punto medio en la mitad radial interna y hasta 30° de desviación de la perpendicular al eje. Es una ayuda
para descartar trazos dudosos, sensible a errores junto a las confluencias. Una sección excéntrica leve puede
pasar. El alumno sigue eligiendo el sitio, la fase y la distancia.

### Variación de la pulsatilidad portal con la puerta parcial (633)

**[EXTRAPOLACIÓN PROPIA]** Si la sangre portal ocupa menos del 75 % del peso del haz durante una ventana
espectral completa y la PF por latido cruza el 30 o el 50 %, el supervisor pide repetir. La ocupación procede del
volumen acústico del simulador. No equivale al porcentaje de luz visible en el sector. Una variación real puede
requerir repetición y un sesgo estable puede pasar este control. La PF de las tomas aceptadas sigue siendo la
mediana de los latidos medidos.

### Inversión en la revisión portal (635)

La PF de un latido supera el 100 % si su mínimo es negativo respecto al flujo dominante y su máximo es positivo.
Para mostrar «inversión transitoria» se exigen una toma aceptada sin cota, mediana de PF > 100 % y mediana de
mínimos negativa. Es una regla de presentación conservadora [EXTRAPOLACIÓN PROPIA]. Puede omitir episodios
aislados. Invertir la pantalla cambia la gráfica, sin alterar estas medidas. El sentido dominante no identifica la
dirección anatómica. Un aliasing reconocido impide la clasificación y uno inadvertido podría simular inversión.
La cifra no representa una escala lineal de gravedad.
