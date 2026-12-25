# Limitaciones

Este documento existe para que nadie use el simulador más allá de lo que hace. Cada punto está
verificado en el código a 21-09-2026 y lleva el identificador que lo declara en
`src/validation/limitations.ts` (la suite exige que ambos coincidan).

El abdomen de referencia de la decisión 178 incorpora órganos y soporte posterior del atlas. Las medidas históricas del modelo procedural describen la cohorte `abdomen=legacy`; no validan el nuevo contorno. Sus limitaciones específicas se detallan al final y en [ABDOMINAL_ATLAS.md](anatomy/ABDOMINAL_ATLAS.md).

## Anatomía y fisiología

- **Red interlobar izquierda parcial** (`limited-left-interlobar-network`): s0028 incorpora un par adquirible
  por la esplenorrenal (decisión 486). Las demás ramas izquierdas y los cálices diferenciados quedan fuera del
  modelo. En las personas anteriores se conservan solo las interlobares derechas.
- **La pared abdominal queda en la mitad baja de lo real** (`near-field-partial-compensation`, decisiones 308 y 310): con +8 dB nominales y su textura, la franja de 3–25 mm queda en 0,92–1,03 veces el hígado, frente a 0,80–1,65 en seis ecografías reales. Dos metas de la decisión 62 quedan relajadas: `lineSaturated` ≤ 3,5 % (308, por el propietario) y `fatToLiver` ≤ 0,92 (0,72 en la 308, por el propietario; 0,92 en la 310, declarado para que pueda revertirlo). Las líneas siguen siendo más regulares que en una pared real, sobre todo cerca de la piel.
- **La frontera de clasificación del riñón no descuenta los tubos ni la compresión** (`kidney-boundary-ignores-tubes`, decisión 305): una interlobar o su pared pueden estar dentro de la distancia declarada a la frontera, y la guarda de la elevación puede reutilizar el tejido del centro junto a ellas; es anterior y vale para todos los órganos. Esa distancia se mide en material: con la compresión de la sonda, fuera del plano central, hay un testigo de seno a corteza a 0,90 × la frontera, que no activa la guarda. En material, entre las regiones del riñón, 0 cruces en 1,6 millones de ensayos; solo la pelvis tiene una cota demostrada, y el 0,75 sale de una medida. Dentro de la pelvis la frontera no pasa de 0,9 mm, así que las comprobaciones CPU/GPU que exigen ≥ 1 mm ya no miran ese tejido.
- **La médula es menor que la real** (`renal-medulla-atlas-thin`, decisiones 305 y 309): con el atlas, el 8–9 % del parénquima en volumen y el 12–13 % en el plano de la ventana, sin él el 8,6 %, frente al 28–35 % (Liefke 2022, Radiology 1983). En s0028, con pirámides ideales, el 17 % (564). En 45 mm de grosor, con 7 de corteza y un seno de 13, solo quedan unos 7 mm de médula: no se adelgaza más la corteza ni se engorda más el riñón para acercar el número.
- **El estómago tiene un solo estado** (`gastric-single-state`, decisiones 310, 312, 332 y 478): pared estratificada con pliegues y contenido con ecos puntuales fijos. En s0028 el antro superficial representa una sección poco distendida, con las otras regiones basadas en el TAC. La contracción es estática. El vaciamiento, la peristalsis y el nivel hidroaéreo quedan fuera del modelo. Los grosores, los pliegues y la población de ecos son extrapolaciones. El espesor del haz mezcla las capas en la epigástrica, donde el plano cruza la pared anterior a unos 45° en elevación.
- **El riñón del atlas está estirado y se aplana contra sus vecinos** (`kidney-atlas-stretched`, decisión 309): se consulta el campo de BodyParts3D con w × 0,8 y no se desplaza ningún órgano; a menos de 2 mm del tubo digestivo o del psoas, el riñón se recorta. La ventana renal corta el riñón por su grosor (42 mm), no por su anchura (60 mm): el corte coronal real pide un acceso por la axilar posterior, con la costilla delante en espiración.
- **Vasos arcuatos sin luz ni eco especular** (`arcuate-no-lumen`, decisión 87): los arcuatos son un anillo de pared
  arterial en el borde de la base de cada pirámide (1,2 × 2,5 mm de sección), un dispersor difuso: sin luz, sin Doppler,
  sin la reflexión de sus paredes de frente (que en un equipo los hace focos brillantes) y sin unirse a las interlobares.
  En la imagen quedan a +3–6 dB sobre la corteza, más tenues que en una ecografía real.
- **La forma de onda de la aurícula derecha es un contorno prescrito** (`prescribed-ra-contour`): ondas a/c/x/v/y +
  onda sistólica por insuficiencia tricuspídea, gaussianas centradas por latido sobre la media. La media sale del lazo
  cerrado (decisión 79) y la rigidez auricular y la IT siguen al llenado, pero las ondas no salen de una cámara con
  volumen y válvulas; las amplitudes (3,4 / 5,2·VD / 1,8 / 2,4 / 9·IT² mmHg) son de calibración, no medidas. Hallado por
  fast-check: con la aurícula muy rígida (compliancia 0,3) y PAD media ≈ 0 el contorno baja hasta ≈ −10 mmHg (por eso el
  dominio de `properties.test.ts` empieza en 0,6). La VCI suprahepática superaba entonces 2 m/s; con la sección regional de
  la VCI superior (decisión 172) se queda en 1,7 m/s, y `properties.test.ts` conserva esa cota como regresión normal, igual
  que para el primer contraejemplo, de hipovolemia, desde la pared viscoelástica de la decisión 73.
- **El lazo cerrado es solo de la media** (`mean-closed-loop`, decisión 79): la PAD media es el cruce de dos curvas en
  cada paso (casi estático), linealizadas en el punto del caso; no hay cámaras ni válvulas y las ondas no realimentan la
  media. La curva de Starling se aplana pero no desciende (sin interdependencia ventricular). La IT funcional dependiente
  de la carga (IT₀·(Ptm/Ptm₀)³) no está calibrada y responde con fuerza en los dos sentidos: con +250 mL la FA moderada
  queda en el umbral de la S invertida (grado 3 en 7 de 9 ventanas, 2 en las otras); el sano con +1500 mL pasa de 0,05 a
  0,44 (S < D) y la congestión grave con −1000 mL de 0,70 a 0,17 (grado 1, o 0 en apnea inspiratoria). Sobre latidos
  enteros el retorno venoso de la red sigue al gasto del lazo a ≤ 2 puntos, también en los transitorios; en ventanas fijas
  que no son un número entero de latidos oscila de una a otra (±8–17 % en la congestión grave, ya en main), por el
  aliasing de las ondas grandes.
- **Sin reflejos autónomos** (`no-autonomic-reflexes`): ni barorreflejo ni venoconstricción. La presión arterial de la
  red sigue al gasto con la resistencia constante (108 mmHg tras 500 mL en el sano, 67 con PEEP 15), la frecuencia no
  cambia y la PEEP no sube la presión abdominal ni la Pmsf, así que el gasto cae más que en la clínica (−19 % con PEEP
  10 en el sano) y la PAD sube menos; hipovolemia más PEEP alta lo hunde (el sano con −500 mL y PEEP 15: 2 L/min y PAM
  43 mmHg) y ese flujo bajo da Doppler de aspecto congestivo que un paciente con reflejos no tendría (con respiración
  tranquila, vena interlobar bifásica y PF 34 % con la VCI de 13 mm, grado 0). El bolo es volumen estresado íntegro, sin
  paso al intersticio.
- **Velocidad uniforme a lo largo de cada tubo** (`uniform-vessel-velocity`): el caudal local escala
  con el área. El tronco portal se reparte exactamente entre sus dos ramas principales en el presupuesto de áreas efectivas, y cada rama de segundo orden lleva una fracción de la suya (decisiones 296 y 299); en las luces nominales de origen esa velocidad representa el 87 % del caudal portal, y un tubo afilado no conserva caudal a lo largo. Las ramas principales quedan a 0,79 y 0,72 del tronco, frente a 0,82 y 0,72 en los máximos de 30 controles (Verma et al. 2023), con áreas de referencia efectivas, algo mayores que las de sus nodos de origen.
- **En la cohorte legacy el hígado es una forma procedural** (`procedural-liver-shape`): elipsoides recortados por pared,
  cúpula y una cara visceral en cuña ajustada a mano (decisión 72), con fosa vesicular, impresión renal, fisura
  umbilical y lámina del ligamento venoso; sin caudado propio ni grasa hiliar (la hepática y el colédoco del hilio van
  por el parénquima); los segmentos de Couinaud son una partición por planos de los vasos (metadatos
  del 3D, no una malla segmentada); los ángulos de las venas y conductos son plausibles, no medidos.
- **La forma de los vasos es procedural** (`procedural-vessel-shape`, decisión 90): las venas del hígado tienen una sección
  elíptica (que crece hasta un 4 % donde el vaso se aparta de su cuerda) y un radio que ondula ±5–6 % a lo largo del eje, de
  un hash anclado a cada tubo, no de una TC; las uniones son las de dos cadenas de cápsulas, sin fillets, y donde nace una
  rama la forma de la hija y la de la madre no coinciden (un escalón de ≤ 0,2 mm); la VCI lleva su recorrido y su calibre en
  6 segmentos (quiebros del eje de ≤ 5,3° en el tramo que se ve y ≤ 6,9° en su «S»), y su cintura queda por debajo de la VCI
  que se mide, así que en el flanco sigue cruzando el recorte de borde a borde; las arterias, las venas renales, las
  interlobares, los conductos y los dos vasos de las puertas PW de la cadena del alumno (la suprahepática derecha y el
  tronco portal) siguen siendo tubos circulares de radio lineal; y el modelo no tiene variantes como la vena hepática
  inferior derecha accesoria.
- **Lámina en el borde de la impresión renal** (`morison-rim-sliver`): el redondeo del borde de la impresión renal (8 mm)
  con la cara visceral en cuña (decisión 72) deja en algún punto, detrás del polo superior y junto a la pared posterior,
  una lámina de grasa retroperitoneal (antes de la decisión 81, «intestino») o de hígado de ~1 mm contra la grasa
  perirrenal gruesa, con dos líneas paralelas (2 de ~150
  pasos en los rayos desde el riñón; ninguno en las vistas renal y del flanco).
- **La viscosidad de la pared de la VCI no está en la red** (`ivc-wall-lag-not-in-network`): la luz que se ve y se
  mide sigue al volumen de la red con τ = 0,2 s (decisión 73), pero la red calcula presiones y caudales con su volumen
  elástico; los dos diámetros se separan hasta un 14 % en los colapsos rápidos del sano (5 % en la congestión grave),
  con la misma media.
  El ensayo de área única de la decisión 316 no se promueve: falla respiración sana
  y patrones renales. `ivcWallStorage.test.ts` conserva dos negativos rápidos de esta
  separación; no acredita una corrección. Véase [la frontera medida](fidelity/ivc-wall-frontier.md).
- **Segmento intestinal representativo y estático en legacy** (`bowel-segment-static`): eje estimado, no atlas ni reconstrucción
  de todo el tubo digestivo; sin duodeno o colon individualizados o mesenterio vascularizado; pliegues estimados, sin
  peristalsis o desplazamiento de gas/líquido. Contracción radial local estimada, sin aplanamiento anisótropo ni conservación de volumen. Pared y reflectividad por capas estimadas, pendientes de comparación
  clínica. El gas intraluminal participa en transmisión y reverberación; no se interpreta el muestreo como validación
  clínica. La malla 3D suaviza el eje y no representa su mucosa. El cuerpo de referencia se extrapola fuera de −160..120 mm.
- **Retroperitoneo simplificado** (`simplified-retroperitoneum`): el psoas (cuatro conos redondeados) y el cuadrado
  lumbar (una lámina contra la pared) son sólidos lisos y simétricos (decisión 81), sin los pilares del diafragma, el
  ilíaco ni las suprarrenales, y sus fascias no tienen cara (el borde lo da el contraste músculo/grasa). La pared
  posterior del modelo mide 28 mm y el riñón apoya en ella: el cuadrado le deja sitio en lugar de pasar entre ambos. El
  peritoneo parietal posterior es una superficie suave, sin recesos, y el duodeno y el colon ascendente no tienen todavía geometría individual. Los músculos se mueven con la respiración con el peso del campo de desplazamiento (en el psoas,
  de ~0,1 junto a la columna a 1 en su parte lateral e inferior; en el cuadrado, ≤ 0,6), en lugar de quedarse quietos
  bajo el riñón que se desliza. En la hepatomegalia de la congestión grave el hígado ocupa el origen del psoas en
  T12–L1 (hasta 12 mm) y el borde superior del cuadrado (hasta 7 mm): se clasifica antes. La textura de sus fascículos no
  tiene prueba de paridad numérica entre la GPU y su gemelo TS (sí la clasificación).
  En el atlas, el psoas usa su campo registrado. El cuadrado lumbar usa una sección oval estimada en el compartimento lumbar, anclada a la costilla 12 y cresta del adulto registrado (182); sus inserciones y espesor todavía no son una segmentación muscular. Sus extremos usan una transición interior (203), sin ampliar esos límites; el redondeo tampoco es una inserción tendinosa segmentada ni una dimensión poblacional.
  La decisión 181 cierra su dominio en la pared interna y elimina las protrusiones externas 3D; no valida todavía
  sus inserciones costales/ilíacas ni su tamaño individual.
- **Sin cascada torácica de la VCI** (`no-thoracic-waterfall`): la unión cavoauricular transmite
  cualquier caída de la PAD; no existe la meseta de Guyton por colapso de la VCI en la entrada
  torácica. Hallado por fast-check: con hipovolemia (volumen 0,6) y PAD media ≈ 0 la VCI se vacía
  hacia la aurícula a > 100 mL/s. La decisión 172 corrige el denominador regional del contraejemplo de velocidad y conserva su cota de 2 m/s como regresión normal, pero no introduce esa meseta de caudal.
  Sí existe el resistor de Starling por debajo de 8 mm y un lumen residual de 3 mm. El diurético del sano (decisión 79)
  llega a ella: con −500 mL (PAD 2,3) la VCI baja a 6 mm en la inspiración y pasa por ella a 2,8 m/s; por eso los
  líquidos no bajan el llenado de 2 mmHg.
- **Área regional de cava superior estimada** (`ivc-regional-area-estimated`, 172): la cava abdominal conserva un único compartimento de volumen; la unión/entrada auricular usa una sección propia, dependiente de presión de unión menos pleural y retrasada 0,2 s. Q/A, CPU, GPU y 3D comparten esa elipse. La ley regional y la transición gruesa por el hiato requieren calibración/registro independientes; no existe un volumen torácico adicional ni waterfall completo.
- **Sin movimiento cardíaco transmitido a hígado/cava** (`no-cardiac-tissue-motion`); la
  respiración es el único movimiento tisular. Desde la decisión 410 laten las cavidades del corazón (ventrículos y AD), pero su
  contorno no se mueve y no empuja al hígado ni a la cava. En s0028 se mueve el corazón entero (545), también sin empujar a sus vecinos.
- **Sin bazo en legacy** (`no-spleen`): el atlas añade un bazo estimado; no es una segmentación fuente.
- **Esqueleto torácico procedural estimado** (`thoracic-skeleton-estimated`, decisión 166; alternativa sin atlas): existen doce pares funcionales y esternón compartidos en CPU, GPU y 3D. Las costillas 11/12 terminan libremente; sus recorridos se ajustan al diseño LUS (errores máximos de ajuste 2,66 y 0,80 mm, no errores clínicos). Los arcos 5–10 y sus inserciones aproximadas se preservan. Falta registrar el conjunto con un mismo adulto, estrechamiento superior, asimetrías, articulaciones, clavículas/escápulas acústicas y región diafragmática completa. Las superficies costales no tienen tapas ni articulaciones detalladas. Manubrio/cuerpo son hueso y xifoides cartílago estimado; no representa variabilidad de osificación. Ninguna validación clínica independiente está cerrada.
- **Corazón de geometría aproximada** (`schematic-static-heart`, decisión 85). En s0028 es un corazón sano con válvulas y movimiento (545), con la misma
  forma en todos los casos, sin dilatarse: solo cambian cuánto se vacía el VD, según su función sistólica, y la contracción auricular, que falta en la
  fibrilación. Sin flujo en sus cámaras, sin seno coronario ni venas pulmonares que lleguen a la aurícula y sin más tronco pulmonar
  que sus primeros 3 cm. En las otras anatomías: cuatro cavidades con su miocardio, los
  tabiques y los orificios auriculoventriculares abiertos, sin valvas, sin grandes vasos de la base (vena cava superior,
  raíz aórtica, tronco pulmonar), sin seno coronario ni venas pulmonares; el pericardio es la capa de 1,5 mm del tejido del
  mediastino que dibuja su cara (no un tejido propio: el 33.º tejido costaría dos ranuras de uniforms de la pasada B), y el
  esófago y la ácigos son parte de ese tejido. Desde la decisión 410 laten los ventrículos y la AD: sus cavidades se encogen
  dentro de un contorno fijo (la pared se engruesa en sístole; la base no desciende), el VD según su función sistólica y la AD
  bajando su techo hacia el suelo, sin la AI; la curva de vaciado es [ESTIMADO] y no sale del lazo de presiones. Es el mismo en todos los
  casos: la AD no se dilata con la congestión ni con la insuficiencia tricuspídea grave (la fisiología no tiene volumen
  auricular del que sacarlo). Sus cavidades no tienen flujo en el color ni en el PW, salvo el chorro de la VCI que entra en la AD (la luz de su
  tubo). Con la VCI dilatada de la congestión (×1,57) el embudo que no cabe en la aurícula se recorta en su suelo (a 5 mm de
  la cúpula) y contra el tabique interauricular: un borde de 1–5 mm donde gana el corazón. El suelo del corazón es la
  distancia al plano tangente de la cúpula con su pendiente limitada a 2 (`heartFloor`): en el pliegue entre las hemicúpulas
  la pared inferior del VI queda hasta 2,2 mm más gruesa, y junto al borde de una hemicúpula (su altura sube con tangente
  vertical) el suelo no es una distancia. El tórax del modelo es poco profundo (106 mm de la cara anterior de la vértebra a
  la pared anterior): el VD toca la pared anterior y la AI, la aorta, sin grasa entre ellos; el VD basal y la AI quedan en el
  límite inferior de la ASE.
  Con atlas, la decisión 315 registra el conjunto 2 mm anterior y 25 mm caudal, curvando la cava con sus nodos
  existentes y conservando `heartFloor`. El apoyo y el acceso transhepático se comprueban en centro y cuatro poses
  vecinas sano/grave. En s0028 el corazón es otro, el de la decisión 545, y la cava se une a la aurícula del mismo
  latido (509); la forma del ostio es estimada. Sigue pendiente modelar la dilatación auricular por caso y el flujo
  dentro de las cavidades fuera de la luz tubular de la cava.
- **El espejo del pulmón junto al mediastino tiene una normal aproximada** (`mediastinal-mirror-normal-approx`, decisión 85):
  donde el haz llega al pulmón desde el mediastino (detrás de la aorta en la epigástrica abanicada, detrás de la AD en la
  subxifoidea) la pasada A refleja en el cruce exacto (decisión 57) con la normal del elipsoide de la cámara más cercana o de
  la columna del mediastino posterior (o la de su tapa), sin la unión suave de su frontera ni la pendiente de la grasa junto a
  la cúpula; con la normal de la cúpula de antes el camino reflejado se perdía y el pulmón salía como una zona negra entera.
  Quedan parches oscuros donde el camino reflejado, casi rasante, sigue hacia la columna o vuelve al pulmón. La norma de la
  normal del pericardio en la GPU es 1 (la de la distancia aproximada del elipsoide se aparta un 1,1 % en la mediana y un
  6,5 % en p95: ≤ 0,6 dB en su eco). El gemelo de la pasada A en TS (`transmissionHitsLine`, en las pruebas) sigue
  reflejando con la de la cúpula.
- **Columna segmentada con arco posterior provisional** (`vertebra-continuous-geometry`, identificador histórico; decisiones 103 y 108): los cuerpos tienen sección elíptica y segmentación craneocaudal con discos intervertebrales. La cortical de cuerpos y platillos depende de la incidencia y su normal deriva del mismo campo CPU/GLSL. El arco posterior sigue siendo una caja continua sin canal, pedículos ni apófisis anatómicas individualizadas; aporta oclusión pero no eco cortical propio. La separación retrohepática usa una envolvente continua para no transmitir los surcos discales al hígado. Dimensiones, rugosidad y respuesta acústica siguen estimadas; no están calibradas contra clips vertebrales. La sombra conserva el modelo óseo opaco previo (100 dB de entrada), sin corteza/esponjosa ni señales RF intravertebrales. No permite entrenamiento de punción neuraxial ni evaluación de densidad ósea.

- **La velocidad radial de pared aórtica no entra en Doppler** (`aorta-wall-velocity-not-in-doppler`, decisión 314): la luz pulsa en B/M y su área corrige la velocidad axial por Q/A, pero `tissueVelocity` conserva solo la respiración. No hay Doppler tisular radial ni clutter por esa expansión. Las ramas arteriales mantienen calibre fijo. La amplitud nominal de 1,6 mm sobre 20 mm es una extrapolación propia, no una calibración clínica. El navegador 3D tampoco late: es un mapa espacial.
- **La resistencia arterial regional es simplificada** (`fixed-arterial-resistive-index`): el IR renal
  sigue determinado por el pulso común (≈0,60 en Doppler y ≈0,53 en la red, decisión 297), que empieza a subir antes
  de la R. En s0028 la hepática acelera tras la apertura aórtica (decisión 485) y varía con el llenado previo,
  pero su lecho vascular y sus constantes de pulso no se ajustan individualmente. El IR simulado no representa
  un diagnóstico vascular.
- **En FA la amplitud de las ondas no depende del ciclo previo** (`af-waves-ignore-preceding-cycle`, decisiones 420 y 442): la
  sístole sigue al RR previo, la R siguiente recorta la D y apaga el descenso y, y el ventrículo expulsa menos tras un ciclo
  corto, pero las amplitudes de la AD y del pulso arterial común son las mismas tras una pausa que tras un ciclo corto. La
  excepción en s0028 es la entrada hepática, cuya amplitud escala con el RR previo (485). En apnea ningún grupo de cuatro latidos
  da S > D; la medición se compara con la verdad de sus propios latidos.
- **Presión perivascular hepática uniforme** (`hepatic-perivascular-pressure-proxy`, decisión 451): la PIA aproxima la presión
  exterior de todas las suprahepáticas. El área residual y la distensibilidad son extrapolaciones. Queda por medir la presión
  local y la forma de la sección bajo compresión en distintos tramos.
- **El pulso de la aorta y de las mesentéricas no está centrado** (`aortic-pulse-mean-rate-dependent`, decisiones 314 y 420):
  la red venosa recibe el pulso arterial centrado, pero el caudal aórtico ilustrativo (80 + 190·pulso), su calibre y la
  AMS/AMI en ayunas usan el pulso crudo, cuya media cambia con la FC (aorta ≈ 95 mL/s a 120 lpm, por encima del gasto;
  AMS +19 % de 70 a 120 lpm). No entran en el VExUS ni en la red.
- **Las suprahepáticas no agotan el caudal hepático** (`hepatic-doppler-flow-not-conserved`, decisión 299): con todo el caudal de la red en estas luces, la S del sano sería 43–51 cm/s, y los dos estudios abiertos comparables dan 21–23. Para leer lo publicado, las colectoras llevan el 51,7 % de ese caudal: S 24,0 cm/s en la derecha y 22,6 en la media (23,1 ± 6,0, Sudhamshu 2006; 21 ± 1,9 en otra fase, Teichgräber 1997). El resto no pasa por ningún tubo; el caudal completo sigue en la red y en la cava. No se encontraron cifras abiertas de ecocardiografía, más cerca de la cava, para contrastarlas. La verdad, que mide la vena derecha, no depende de esta escala (`S_REVERSAL_FLOOR_CMS`). La A en apnea (−3,2) queda por debajo de la de inspiración intermedia publicada (−8 ± 1,1); respirando, −6,2. Falta una calibración conjunta de caudal, área y presión auricular.
- **El suelo de la S invertida está referido a la vena derecha** (`hepatic-reversal-floor-right-vein`, decisión 299): 1,124 cm/s es el mismo caudal retrógrado que los 2 cm/s de antes en la derecha, la de la verdad. En la media y el tronco común equivale a 2,55 y 2,34 cm/s de antes, y la captura no sabe qué vena mide: cerca del umbral, una S levemente retrógrada de esas venas puede leerse positiva (grave tras diuresis de 350 mL, −2,48 → +1,93 cm/s en la media). En 24 adquisiciones completas de derecha y media tras diuresis, ninguna aceptada contradijo a la verdad.
- **A escala alta, la S renal junto al suelo de la banda no siempre resuelve el patrón** (`renal-high-scale-monophasic`,
  decisiones 309, 447 y 456): la envolvente lee en el suelo + 1 bin una S que está bajo el suelo, en él o hasta ½ bin más arriba;
  el patrón solo se decide si la frontera 0,3·D queda fuera de lo que esa lectura admite, y si no sale «fases no
  resolubles» y el grado queda incompleto. Con la congestión grave en apnea (filtro 20 Hz) ninguna captura aceptada sale
  bifásica de ±40 a ±80, pero quedan sin resolver 12 de 37 a ±40, 10 de 98 a ±50, 30 de 39 a ±60 y 7 de 64 a ±80; tras un
  diurético (bifásica de verdad) ninguna sale monofásica y a ±80 quedan sin resolver 45 de 48. A ±30 aún salen 2 de 39
  bifásicas falsas (antes 6). En la cirrosis de s0028 a ±92 cm/s, la D cae en dos bins adyacentes y el cociente medido
  (0,303) cruza el umbral, pese al 0,23 de la verdad. A ±40, la misma cadena mide 0,237 y recupera el patrón monofásico.
  En el banco PW aislado, con la puerta inicial optimizada, s0028 dio el patrón de referencia en 32/32 a ±60 y ±80.
  En el atlas alternativo, 15 de 26 capturas aceptadas quedaron sin resolver y tres del sano se leyeron bifásicas.
  Con un haz oblicuo (~58°) en s0028 y filtro a 20 Hz, quedaron sin resolver 9/10 del grave con y sin diuresis a ±80.
  Las diez dieron su patrón de referencia a ±60. En la aplicación, a ±60 con filtro a 95 Hz, la captura oblicua del grave
  queda sin resolver. Al volver a adquirir con el filtro a 20 Hz, se distingue el patrón monofásico.
- **La ventana renal pide apnea para la puerta** (`renal-window-apnea-gate`, decisiones 303 y 309): respirando, la búsqueda automática de puerta no encuentra la vena interlobar en el plano en una parte de las sesiones, y ninguna captura se acepta. Hay que afinar con el movimiento o pedir apnea.
- **Exclusión junto al borde de la banda** (`hepatic-edge-exclusion`, decisión 299): una onda suprahepática en el último 15 % de la banda se rechaza como `aliasing` aunque no se haya plegado; el alumno sube la escala (en su tope, reduce la profundidad) y la mide. No es una detección exhaustiva: en un testigo sintético de banda estrecha, una S anterógrada a +1,2–1,7 de Nyquist reaparece más adentro y pasa, también antes de este cambio. En la cadena del producto, sin capturas falsas aceptadas (paneles de la decisión).

### Confusores de los casos trampa (decisión 82)

- **La presión intraabdominal no comprime la vena renal ni el riñón** (`iah-no-renal-compression`): la PIA colapsa
  la VCI y, cuando la transmural hepática (P_h − PIA) baja de −3 mmHg, también la salida de las suprahepáticas, que hace
  cascada: la presión hepática sigue a la PIA (≈ PIA − 3,6), la esplácnica con ella y el caudal portal baja (−11 % con PIA 20
  y PAD 5; decisión 434). Ni la resistencia de la vena renal ni el parénquima cambian. En el caso de la PIA sin
  intervenciones la cascada no actúa (transmural mínima −2,3 mmHg): el Doppler intrarrenal sale continuo y la porta al
  25–27 %, sin calibrar frente al patrón real de la hipertensión intraabdominal.
  La decisión 172 retira `iah-collapsed-ivc-velocity`: el pico debido a dividir el flujo combinado por el área abdominal se reproduce como contrafactual, pero la velocidad superior usa su propia sección. No resuelve la cascada torácica ni todas las situaciones de PIA, y no se usa este cambio para validar los confusores clínicos restantes.

- **Captura suprahepática con PPV: protección parcial y baja utilidad con puerta fija**
  (`ppv-hepatic-capture-false-reversal`, identificador histórico): el contraejemplo original ya se rechaza cuando
  la puerta pierde sangre suprahepática durante una ventana FFT completa. La identidad media seguía siendo
  suprahepática: no se confirmó la explicación anterior de «otro vaso». En 20 semillas / 200 capturas con
  ventilación y respiración activa no hubo falsas capturas aceptadas, pero ninguna fue medible; esto protege el grado,
  no valida la adquisición bajo PPV. La regla usa composición geométrica privilegiada del simulador como supervisor,
  no una capacidad diagnóstica de un ecógrafo real. La técnica en apnea conserva los controles de utilidad existentes.
  Otros movimientos, casos y señales requieren validación independiente. Véase `physiology/HEPATIC_GATE_VISIBILITY.md`.
- **La VCI se dilata antes que en la tabla de la ASE** (`ivc-law-steep`): la ley de tubo de la VCI da al sano con PAD
  6/7/8 mmHg 20,1/22,2/24,0 mm con 27/23/20 % de colapso, que la tabla leería como una PAD intermedia (8) la primera y
  de 15 las otras dos. Por eso la trampa de la
  IT (PAD 8,8) y la de la ventilación (PAD 8,4) abren la puerta del VExUS con la PAD baja; en la clínica la VCI de una IT
  grave o de un ventilado también puede estar dilatada, pero con este modelo no hace falta.
- **La cirrosis no aplana la suprahepática** (`cirrhosis-hepatic-not-flattened`): la cirrosis del modelo es la
  resistencia intrahepática y la distensibilidad sinusoidal; las suprahepáticas no se estrechan ni pierden las ondas,
  así que en el caso trampa conservan la S invertida del fallo derecho (en el cirrótico pueden salir planas). Tampoco
  hay circulación hiperdinámica (gasto alto con resistencias bajas): el caso trampa tiene el gasto del corazón que
  falla (4,4 L/min).
- **Sin ascitis ni líquido libre** (`no-ascites`): el peritoneo no tiene líquido; las viñetas lo respetan (la PIA es
  posoperatoria y la ascitis del cirrótico está controlada).
- **Un hígado pequeño no encoge sus venas** (`small-liver-fixed-vessels`): las venas principales son las del avatar;
  con el hígado a 0,9 sus puntas quedan junto a la cápsula y el árbol procedural pierde un cuarto de sus ramas (30 de
  ≥ 40), así que la cirrosis del caso trampa tiene el tamaño normal.
- **Sin fisiología de deportista** (`no-athlete-physiology`): «Deportista» es solo contexto. La bradicardia sola (FC 45,
  PAD 4) no da la porta pulsátil del deportista (PF 27 %, S/D 2,0) ni el corazón grande.
- **Sin fisiología de ERC terminal** (`no-eskd-physiology`): «ERC avanzada o diálisis» es solo contexto. El riñón del
  modelo no tiene el parénquima que da un patrón intrarrenal alterado sin congestión (en la serie de hemodiálisis
  revisada, el Doppler renal no fue evaluable en un 37 % antes de la sesión) ni el volumen que se acumula entre
  sesiones.
- **Sin VCI remodelada** (`no-remodelled-ivc`): la VCI sigue siempre a la presión; la VCI crónicamente dilatada de la
  hipertensión pulmonar, que no baja al descongestionar, no existe.
- **Sin D invertida del VD rígido** (`no-stiff-rv-d-reversal`): una aurícula poco distensible (0,35) con el VD a 0,6 da
  una onda A de −21 cm/s y la porta al 59 %, no la D invertida de los latidos postinspiratorios; el contorno auricular es
  prescrito (`prescribed-ra-contour`).

## Marco de coordenadas

- **El marco anatómico es levógiro** (`left-handed-anatomy-frame`): x = izquierda del paciente,
  y anterior, z craneal. El navegador 3D lo corrige con un grupo espejo (decisión 22); cualquier
  vista nueva que dibuje la escena en un marco dextrógiro debe hacer lo mismo o verá el hígado a
  la izquierda.

## Imagen

- **PSF de un tejido de referencia** (`psf-nominal-tissue`, decisión 84): la bajada de la frecuencia central, la PSF
  lateral que se ensancha y el pulso que se alarga siguen la profundidad con la atenuación del hígado, como el filtro
  de seguimiento del equipo, no el camino real: bajo la vesícula, la VCI o el riñón la PSF es la del hígado a esa
  profundidad (el eco real, menos atenuado, tendría más frecuencia). La atenuación sigue a su frecuencia efectiva fija
  de 2,5 MHz (decisión 21), no a la central que baja. La ganancia focal es la de haces gaussianos de potencia fija en
  azimut (la emisión y la recepción): sin el foco de la lente de elevación (fijo, que se supone en el preajuste), sin el
  desplazamiento del foco de una apertura de número de Fresnel bajo, sin la aberración de la pared que ensancha el foco
  en el paciente y sin los varios focos de emisión de un equipo. Las líneas A del gas y la serie de la pleura la toman a
  la profundidad mostrada (la imagen de un reflector plano: la copia n es la emisión a n veces su profundidad) y las
  réplicas de la pared de la decisión 76, a la de su eco de origen (1,7 y 3,4 dB más oscuras a 2W y 3W con W 25 mm que
  con la otra regla); ninguna de las dos es la ley de un eco especular. La σ elevacional de la lente no lleva la bajada
  (la coherencia de curvatura de las caras usa el número de onda del eco con esa σ fija) y la rugosidad fina (Ament),
  el k0 nominal con que se ajustaron sus σz. La TGC nominal compensa la atenuación, no la banda del foco: con el foco por defecto el hígado a
  14–18 cm queda 4–5 dB bajo el del foco en fundamental y 4–7 dB en armónica, y los primeros 2 cm, 4–5 y 5–6,5 dB,
  como en un equipo sin tocar su TGC (el preajuste y el operador la corrigen en parte). El Doppler (color y PW) conserva el haz sin
  bajada ni apodización.
- **Solo refractan las luces líquidas** (`lumen-refraction-only`, decisión 86): la pantalla de fase de la refracción es la
  de la sangre y la bilis (la vesícula y los conductos) frente a la c del hígado que las rodea. La grasa (la de la pared,
  la perirrenal, la retroperitoneal y la del seno renal), el músculo, el miocardio y el mediastino (decisión 85), el riñón
  y la orina de la pelvis (rodeada de grasa de su misma c) no refractan, y la sangre de las cámaras del corazón refracta
  frente a la c del hígado aunque la rodeen el miocardio (1561 m/s) y la grasa del mediastino (1460): no hay sombras de borde en los polos del riñón por su grasa, ni aberración de la pared
  abdominal (el relieve de sus fascias, ±0,5 mm en 6,5–25 mm y ±1,5–2 mm en 2–5 cm desde la decisión 88, desenfocaría de
  verdad y cambiaría la calibración de toda la imagen),
  ni el desdoblamiento de los rectos. Las paredes de los vasos tienen la c del hígado: no refractan por sí mismas, así que
  las sombras de borde de los vasos son solo las de la sangre (≤ 0,5 dB: no se ven). Un vaso rodeado de grasa (la VCI
  retroperitoneal, la aorta, las renales: 1578 frente a 1450 m/s) sería de verdad una lente divergente del 8 %; aquí
  refracta como si lo rodeara hígado.
- **Refracción de lente delgada paraxial** (`refraction-paraxial`, decisión 86): la desviación de cada rayo es el gradiente
  lateral de su camino de más, acumulado en línea recta, en el plano de imagen (no en elevación); el eco no se desplaza
  (solo cambia su energía), no hay pérdida de Fresnel ni reflexión total a incidencia rasante y el color y el PW no la
  llevan (su rayo es el único). En los bordes de la vesícula la desviación (~40°) sale del dominio paraxial. El eco del
  haz enfocado es la suma incoherente de 7 tramos de cada apertura con manchas gaussianas (y una difracción de lo
  refractado ajustada al banco de ondas, que es de fundamental: la armónica no está contrastada): frente a él, el borde
  de la vesícula sale 1,1–2,4 dB menos hondo y con su mínimo 1–2 mm dentro de la luz, y su centro hasta 1,6 dB más oscuro,
  sobre todo por la escalera de A1 (la cuerda de la luz va en segmentos enteros de 1,125 mm y sus escalones se leen como
  bordes de lente; tras la vesícula ondulan la ganancia ±1 dB entre líneas). Todos los rayos cruzan la luz a la distancia
  D de la línea de la muestra (o de la vecina con luz más cercana: de una en una hasta ±8 líneas y de cuatro en cuatro
  hasta ±32; más lejos, 1 exacto), y con dos luces en la misma línea se suman sus caminos de más como si fueran una sola
  lente a la distancia de su centroide. La refracción y la penumbra se multiplican como si fueran independientes (un rayo
  que cruza una costilla o gas y se desvía cuenta con su energía entera). Tras el primer gas el gradiente de Ψ̃ suma luces
  que ya no reciben eco (sin efecto: ahí no hay transmisión); junto al borde del espejo del pulmón compara un camino
  reflejado con uno recto, y ese efecto no está medido.
- **La bilis y la orina, a 20 °C** (`fluid-sound-speed-20c`, decisión 293): TISSUES da 1482 m/s al líquido de la vesícula,
  de los conductos y de la vejiga y a la orina de la pelvis, el agua a 20 °C; a 37 °C el agua va a 1523,7 m/s (Marczak 1997) y los líquidos medidos a esa temperatura, algo más (amniótico 1541,1 y orina 1551,3 m/s; Verma, Humphrey y Duck
  2005). La bilis no tiene medida directa en esas fuentes. El desajuste con el hígado sale del 7,0 % en lugar del
  2,9–4,1 % y la cara de la luz de la vesícula refleja con R 0,075 en lugar de 0,055–0,061 (+1,8 a +2,6 dB). La sombra
  del borde, en cambio, no sale exagerada: el modelo paraxial de la decisión 86 la subestima a contraste bajo y, con la c
  de la tabla, cumple los criterios de esa decisión frente al banco de ondas con la bilis a 1524 y 1541 m/s, dos
  escenarios de sensibilidad (`refraction.test.ts`); con 1551 m/s el error medio sale 0,84 (límite 0,8). Su centro queda
  hasta 3,1 dB más oscuro que esos bancos. Corregir solo la c deja el borde hasta 3,1 dB menos hondo que el banco de su
  misma c y las pruebas lo rechazan: antes hace falta una refracción que cumpla a 37 °C por sí misma. La orina de la
  vejiga usa el mismo líquido y su cara refleja +2,9 dB frente a la orina a 1551 m/s, sin banco propio; la de la pelvis no
  refracta ni tiene cara de interfaz.
- **Lóbulos laterales simplificados, sin lóbulos de rejilla ni en elevación** (`no-sidelobes`): desde la decisión 76 el
  núcleo lateral lleva un pedestal gaussiano con una pantalla de fase fija (ISLR −24 dB en el paciente de referencia),
  no el diagrama real de la apertura; la reverberación de la pared es de primer y segundo orden y solo de los ecos
  fuertes (compuerta por módulo del campo, no por la cara que la produce). Desde la decisión 88 el pedestal de una línea
  se apaga con la fracción de su haz que sobrevive a los huesos (la de su transmisión con apertura frente a la de su
  rayo sin hueso, sin la refracción de las luces): bajo una costilla sus lóbulos laterales pierden lo mismo que el principal. Los lóbulos reales que
  pasan junto a la costilla seguirían trayendo algo de la pleura vecina; en las imágenes reales (el «signo del
  murciélago») la pleura no sigue bajo la costilla, y sin el apagado se veía a −10/−18 dB del hígado.
- **La transmisión de los ecos especulares, con una sola pendiente de facetas** (`specular-pair-single-slope`, decisión
  91): la de los pares de la apertura (el rayo de emisión por u vuelve por −u) se mezcla con la de la apertura en
  ρ = min(1, 3·s·r/D) con la pendiente de la cara más lisa de la tabla (s 0,14) para todas: una cara más rugosa llegaría
  antes a la de la apertura. Es la mezcla de los dos límites de la suma doble con el lóbulo gaussiano de las facetas, no
  la suma (0,6 dB rms, 5 dB en la línea del borde de una costilla junto a ella); los pares son los de incidencia normal (una
  cara oblicua devuelve los rayos desplazados, y su lóbulo ya cae con la incidencia) y el obstáculo se concentra a una
  profundidad, como en la penumbra.
- **Tras un espejo, el moteado sigue comprimido en la elevación de la sonda** (`mirror-slice-elevation-axis`, decisiones
  55, 57, 58 y 91): más allá del espejo, la muestra está en el camino reflejado, pero la retícula del moteado se comprime
  hasta el grosor de corte a lo largo del eje de elevación del ancla, no del corte reflejado. Con una pleura cuya normal sale
  del plano (el borde de la subcostal), el moteado reflejado se estira en las direcciones de la imagen que el espejo lleva
  hacia esa elevación: en el gemelo de la mirada dirigida, 0,35 mm de tejido fuera de la elevación por mm de imagen en la
  peor dirección (antes de la decisión 91, con la reflejada de la línea del espejo para todos los caminos, 0,031: el peine).
- **Ruido del receptor por línea, sin recepción en paralelo** (`receiver-noise-per-line`, decisión 89): el ruido es
  independiente entre líneas (cada línea, un disparo) y limitado en banda a lo largo de ella; muchos equipos forman 2–4
  líneas por disparo (recepción en paralelo), que comparten el ruido de los canales y lo correlacionan por grupos. Sin la
  cuantización del ADC ni el ruido de fase; componentes uniformes que el filtro de recepción deja casi gaussianas
  (curtosis en exceso −0,09 a −0,42 por componente según la profundidad seleccionada: la mediana de su envolvente queda
  1,5–4,5 % sobre la de Rayleigh de la misma potencia, el suelo de ruido hasta +0,4 dB con 24 cm); el índice del cuadro
  se repite cada 4096 cuadros (~68 s a 60 cps).
- **Armónica tisular simplificada** (`harmonic-simplified`, decisión 77):
  - la acumulación del armónico es una curva fija del campo cercano (1 − e^(−r/2 mm), compensada desde 4 mm), no la
    integral del haz con el foco (la ganancia focal de la decisión 84 sí lleva la fuente p1²: la intensidad de la
    emisión a f1 en el eje, no su raíz);
  - las líneas A y la cola sucia del gas no cambian con la armónica;
  - el pulso de la armónica es el de su banda (35 % frente al 45 % del fundamental, decisión 84), sin distinguir la
    inversión de pulso del filtrado;
  - la pérdida de conversión se modela como +3 dB de ruido del receptor;
  - no hay penumbra armónica: las sombras usan la penumbra del cono de la apertura de la decisión 54, como en
    fundamental, sin pesar el cono de emisión por p1².
- **Tienen eco de interfaz los vasos, la vesícula, la cápsula hepática, el diafragma, el riñón, la pleura
  parietal y la pared, pero no el gas intestinal** (`interface-echo-scope`, decisiones 57, 61 y 62): el gas
  intestinal no dibuja su cara (PR 7); se ve por su reverberación y su cola sucia. Las capas de la pared, la
  cortical costal y el pericondrio la dibujan desde la decisión 62; en las copias de la pared bajo la pleura
  (la serie de la decisión 61) las capas llevan un eco analítico de cara plana paralela a la piel, sin la cortical ni el
  pericondrio y sin el relieve de la decisión 88 (el eco de cada cruce queda a ≤ 1,3 dB del completo: con la pendiente
  de la capa el bucle de la serie subía ~3 s la compilación de B con SwiftShader).
- **El eco de interfaz es un modelo de dos escalas simplificado** (`interface-echo-two-scale`, decisiones 57 y 65):
  las facetas son un ruido de valor anclado (σ_t = max(tan 5°, 0,5·s), célula de 3 mm) y no una rugosidad medida, y
  se evalúan en el plano central de la rodaja (la rodaja de 3–5 mm promediaría parte de la fragmentación); su fase es
  la 0 común de la cara, así que la PSF suma las facetas vecinas en amplitud y la imagen sigue su amplitud media, que a
  10–20° queda hasta 1–4 dB bajo el lóbulo del conjunto (la media de la potencia por muestra sí lo conserva); el ruido
  de la GPU (float32) y el del gemelo (float64) coinciden en estadística, no punto a punto. La componente difusa es una
  capa fina sobre el fasor del moteado del tejido de la muestra (refuerza su grano en lugar de sumar uno independiente:
  hasta +2,8 dB de potencia cuando iguala al moteado) con la ley de Lambert y κ_d calibrado [ESTIMADO]; el grosor de la línea
  no depende de la inclinación de la cara en elevación (la rodaja la ensancharía). La cara interna de la pared baja a
  una fascia con grasa detrás; contra la columna no se descarta (desde las ventanas abdominales está en la sombra del
  hueso). La pleura del diafragma y la parietal, y las copias de la pared bajo la pleura, dan solo su parte
  coherente del conjunto (−28,7 dB a 0° la del diafragma, −8,9 dB la parietal), sin facetas ni difusa. Una cara por
  estructura y sin signo, sin la cara pared/hígado (misma impedancia) ni la de cápsula renal/corteza, y sin
  interferencia de capa fina. Su nivel sale de K = 55 dB, un valor derivado de un plano liso (± 6 dB) que se calibra
  con GPU dentro de [53; 57] dB. Los planos de elevación que entran en una costilla (en la intercostal, el borde de la
  8.ª y la 9.ª a ±2–3 mm del plano) no devuelven nada: el hueso no tiene retrodispersión propia (decisión 88) y la cara
  de la cortical sale del plano central; un equipo vería ahí el eco de volumen parcial de la cortical, y la sombra de esa
  parte del haz más abajo (la transmisión es la del plano central). El músculo de la intercostal queda 3,6 dB más oscuro
  que antes de la decisión 88, ~2,5 dB por esto.
- **Curvatura local cilíndrica, no todas las superficies** (`interface-curvature-tubes-only`;
  las costillas desde la decisión 62, con la curvatura de su sección elíptica): vesícula, riñón, cúpula y las
  capas de la pared son localmente planos para el eco. Sin la curvatura elevacional del riñón, Morison salía
  ~1,5 dB más brillante que en el diseño (gemelo: 2,23 frente a 2,08 sobre el hígado a 0–20°); la s de la
  cápsula renal, la cara que da su pico, pasa de 0,21 a 0,25 y lo deja en 2,17.
  La selección actual incluye también interfaces intestinales y cortical vertebral. El factor cilíndrico conserva
  su término mixto (267), contrastado con una integral gaussiana local a incidencia normal y sin deformación.
  Esto no valida la curvatura completa de esas estructuras, la incidencia oblicua ni la mezcla de tangente
  material y normal transformada bajo compresión. Se usa sólo el módulo: la fase de esa integral sigue sin propagarse.
- **La pared es genérica** (`wall-generic-layers`, decisión 62): un campo muscular genérico con dos
  planos intermusculares en tórax y flanco; hacia la espalda se reúnen con sus vainas de forma estimada (229) (sin intercostales, serrato ni paravertebrales
  propios), sin línea alba ni intersecciones tendinosas del recto, y un solo hábito de lóbulos y estrías cuyos
  tamaños, retrodispersiones y rugosidades efectivas son [ESTIMADO] (se calibran con GPU frente a las
  referencias). u es la longitud de arco de la piel: en la cara interna de la pared del flanco las estructuras
  quedan ~1,5× más largas. La textura tiene una costura en la línea media posterior, sobre la columna. El
  cartílago costal va de la línea media anterior a ±45° en todas las costillas (un ángulo común, no la unión
  costocondral de cada una), más los últimos 25 mm antes del extremo de las que acaban en el reborde costal, y
  el reborde es una recta desde el xifoides; las costillas 11.ª y 12.ª no existen. Cada costilla tiene su sección
  (decisión 88: de 9,6 × 5,4 a 14,6 × 6,4 mm [ESTIMADO]), pero constante a lo largo de su cuerpo, sin el surco
  costal ni la torsión. El relieve de las capas (decisión 88) es una suma de senos anclados (tres de 6,5–25 mm y dos
  lentos de 24–52 mm por cara) [ESTIMADO], no un mapa medido: sus caras se inclinan sobre la piel 6–9° de mediana,
  15–23° en el p99 y hasta 31–37°; con más de 20 mm de grasa, |∇| de la fascia y del plano oblicuo pasa de la cota de
  la salida barata del eco (1,5; 1,54 a 24 mm, 1,61 a 30), que corta entonces el perfil del eco a 3,3 σ (−47 dB).
  Las estrías del músculo siguen a la fascia, pero su
  normal no lleva la pendiente de ese relieve (a la mediana de 7° su ganancia cambia < 3 %; en el 1 % más inclinado,
  ~20 %). Con la sonda apretada (decisión 63) la pared se empuja como un bloque y conserva el relieve: la grasa real,
  más blanda, se aplanaría algo bajo la sonda.
- **La compresión de la sonda es cinemática, no elástica** (`probe-compression-kinematic`, decisión 63): no hay
  rigideces ni fuerza. La sonda se hunde a lo largo de su eje lo que haga falta para que apoye toda la cara, con un
  tope de presión [ESTIMADO] que depende solo de la blandura de la pared (no de la fuerza del usuario, salvo lift
  < 0); la pared entera (con las costillas y los cartílagos, que en realidad no ceden) se empuja como un bloque y el
  tejido de debajo absorbe el empuje en max(32 mm, 6×) con una caída [ESTIMADO]. Consecuencia: todo el campo cercano
  se acerca a la sonda (lo hondo aparece hasta 15–20 mm menos profundo que con el tronco rígido, como al apretar en
  un examen), y lo que queda dentro del alcance se acorta a lo largo de la línea, también una arteria que en realidad no
  cede: en la transversa epigástrica (decisión 83) la luz de la aorta mide 21 × 18 mm (21 de alto sin compresión) y la
  de la VCI 20 × 13 (16). Sin histéresis ni viscoelasticidad (la deformación sigue a la pose en el mismo cuadro) y sin
  velocidad del tejido por el movimiento de la sonda (el Doppler no ve el arrastre). Los gemelos de imagen de la pared,
  la pleura y el contorno del hígado (`wallTwin`, `pleuraTwin`, `liverContour`) siguen sobre el tronco rígido con el
  marco de la pose sin hundir.
- **Orientaciones amplias y contacto** (205): se retiró el límite artificial de ±0,7 rad (`probe-angle-40deg`). Las
  tres rotaciones son periódicas y el apoyo recorre toda la circunferencia y la altura del tronco modelado. Una
  traslación conserva la orientación en el paciente: al rodearlo puede dejar la cara hacia fuera y perder el
  acoplamiento; el operador debe reorientarla. Los elementos que emiten hacia fuera no consiguen contacto por
  encontrar piel detrás de la cara. La libertad de movimiento no acredita la imagen del «conejo» subxifoideo completo
  ni otras ventanas extremas: siguen pendientes de evaluación visual y anatómica con el contacto efectivo. La piel
  fuera de los cortes fuente conserva su extrapolación declarada; no se añade anatomía por ampliar el recorrido.
- **La compresión solo mueve el tejido a lo largo de las líneas de la cara** (`probe-compression-in-plane`,
  decisión 63): es radial en el plano de la cara (el tejido no se desliza ni se cizalla de lado: el hígado, casi
  incompresible, se comprime a lo largo de la línea hasta un 20 % bajo la pared y a lo ancho se abre hasta 1,4× en
  el flanco y 1,7× en el talón de la subxifoidea basculada), plana en elevación (la pared no se amolda a la
  inclinación fuera del plano: con la sonda abanicada las capas conservan esa inclinación) y lineal a tramos entre
  los 64 nodos de la cara (la pendiente de las capas oscila ≤ 8° con el periodo de un nodo). Como solo empuja, donde
  la cara no consigue la pared paralela con la presión máxima la línea no acopla: los bordes de la intercostal más
  allá de ±21° (el tórax lateral, de 69 mm de radio en la sección) y la punta de la subxifoidea basculada más allá de
  +18°. La dirección de la sangre no se gira con la jacobiana (los vasos se mueven poco; los superficiales no
  existen).
- **El grosor de corte rellena las luces con tres planos** (`lumen-fill-three-planes`, decisiones 86 y 415): la pasada B mezcla el
  moteado del plano central con el de dos planos a ±σe. Desde la decisión 415 el peso de un plano lateral que cae en otro tejido
  es la cola del haz de dos vías más allá del borde (con la distancia de ese plano a su borde), no un cuarto fijo: una luz de
  4,4 mm centrada rellena a −13 dB a 1,5 mm de su eje (antes −6 dB) y se ve oscura en 3,4 mm (antes 2,1). Sigue siendo un borde
  plano visto con tres muestras: no cuenta el tejido que queda más allá de un plano lateral que aún está en la luz (hasta un 8 %
  del haz) y los tejidos de máscara de vóxel, que no dan distancia, conservan el cuarto. Las cifras con GPU de la decisión 86
  (luces de 2–4 mm a −2/−15 dB del hígado) son anteriores a este reparto.
- **Los planos laterales de elevación y los vasos** (`side-plane-skips-tubes`, decisiones 24 y 418): lejos de toda interfaz los
  planos laterales heredan el tejido central sin clasificar. Desde la decisión 418 la distancia que lo decide cuenta también la
  pared del tubo más cercano (hasta 4,5 mm) y un vaso que pasa junto al plano rellena. Queda: un vaso más fino que σe que cae
  entero entre el plano central y uno lateral no toca ninguno de los tres y no se ve; con σe + 0,5 mm > 4,5 mm (en fundamental,
  por debajo de 18 cm) el alcance se queda corto; y desde la sangre de las cavidades cardíacas y de la unión de la cava con la
  aurícula la regla no pregunta por los tubos (4 de 56 429 píxeles de las ventanas tienen ahí un plano lateral en otro tejido).
  La misma herencia sigue en otros bordes cuya distancia tampoco entra en la bd de s0028 (medido el 17-11-2026, píxeles de cada
  ventana): corteza y médula renales (1,2–1,6 % en las renales), miocardio y cavidades (0,9 % en la subxifoidea), músculo, grasa y
  hueso de la pared (0,1–0,4 %) y el hígado junto a la vesícula en ayunas (0,4 % en la intrahepática).
- **Tríadas portales difusas** (`portal-triads-diffuse`, decisiones 78 y 89): las tríadas portales finas son dispersores
  brillantes anclados que multiplican el moteado del hígado. Desde la decisión 89 su brillo tiene cola y es en parte
  especular (más de través que a lo largo del haz, con la ley |cos θ|⁴ sobre el exceso de retrodispersión de la vaina),
  pero no dibujan un eco coherente de cara (la línea fina de una pared especular); la ley usa la dirección radial del
  haz, sin la jacobiana de la compresión de la sonda ni la dirección reflejada en el espejo del diafragma; sin Doppler y
  sin unirse al árbol de tubos; la misma densidad en todo el hígado (sin los cambios de la hepatitis o la fibrosis).
- **Dispersores fuertes puntuales y solo en el hígado** (`strong-scatterers-lattice`, decisión 89): los dispersores
  fuertes son nodos de la retícula del moteado de 0,42 mm: puntuales e isótropos, sin la forma alargada de los septos ni
  su especularidad, con dos niveles de amplitud (los fuertes ×4,5 sobre los corrientes, más la dispersión de Rayleigh de
  cada nodo) en lugar del espectro continuo de tamaños del árbol portal, y la misma fracción en todo el hígado (la
  esteatosis y la fibrosis, que cambian el m de Nakagami, no la mueven). La corteza renal, el músculo y el resto de los
  tejidos siguen siendo de Rayleigh. La densidad de dispersores a escala de milímetros es un ruido de valor, sin la
  arquitectura lobulillar. En los paneles del juez la cola brillante real la ponen trazos especulares de milímetros
  (septos y paredes) que el modelo no tiene: una población de septos en las fronteras de la densidad la igualaba, pero
  con un rayado regular, y se descartó.
- **Estadística de speckle calibrada solo en parte** (`speckle-statistics-uncalibrated`): la envolvente del hígado sigue
  el m de Nakagami del hígado sano en ventanas de tres pulsos (Wan et al. 2017; decisión 89) y la imagen mostrada se
  compara con los paneles reales del juez ciego, pero no con clips de RF de un equipo: la forma de la cola en pantalla
  depende del proceso del equipo (reducción de moteado, realce de bordes), que el simulador no tiene, y los paneles reales
  tienen la cola oscura más corta. La e2e exige que la envolvente del parénquima hepático de una mirada (compuesto apagado)
  quede en la banda de un moteado algo pre-Rayleigh, con la SNR de parche de 1,5–2,1: descarta defectos de detección
  (con la textura del hígado, la intensidad da 1,0, |Re f| 1,35–1,39 y un suavizado 2,9–3,2; las magnitudes sumadas antes
  del haz, ≈ 9), no calibra la textura frente a un equipo real.
- **El moteado se submuestrea en las líneas** (`speckle-line-aliasing`): 192 líneas quedan a 0,5–1,5 mm
  (de 20 a 180 mm) frente a un grano lateral de 1,5 mm hasta 6 cm, 1,9 mm en el foco y 3,5–4,9 mm a 15–18 cm (la PSF
  de la decisión 84), así que en el foco hay ~2 líneas por grano y la pasada D convoluciona un campo muestreado de
  menos. Mecer la sonda media línea cambia el moteado más que en un equipo (gemelo del
  diseño de la decisión 58: correlación 0,45–0,53 / 0,05–0,13 / −0,03 a −0,01 a 45 / 90 / 150 mm): el
  hígado «hierve» al deslizar la sonda. La composición espacial lo esquiva entre miradas (se forman en la
  rejilla común), pero el par (−,+) puede correlacionar de más, así que su ρ se informa sin puerta. El
  arreglo previsto (PR 3) es un prefiltro de 3 submuestras por línea, con la fase de la mirada 0 referida
  al ancla.
- **La estadística del medio anclado depende algo de la orientación del plano** (`speckle-anchor-orientation`,
  decisiones 55 y 62): el medio es una red de valores alineada con los ejes del mundo, comprimida a lo largo de
  la elevación del ancla, y un plano oblicuo a esos ejes la corta de otra manera. Justo antes de reanclar
  inclinando (5° de deriva), la SNR del moteado de un parche sube un 2 % en la vista intercostal de antes (casi
  craneocaudal) y un 12 % en la de la decisión 62 (a lo largo del 8.º espacio, yaw −1,15; una realización
  alineada en esa pose, un 5 %), cerca de la cota de 1,12 con la que la 55 eligió `REANCHOR_DEG`: sus pruebas se
  quedan en la pose de antes. Si se nota en la GPU, se baja `REANCHOR_DEG` o se gira la red con el ancla.
- **El moteado puede cambiar al regresar a la misma pose** (`speckle-path-dependent`, decisión 290):
  al superar el ángulo de reanclaje se reemplaza el campo de dispersores. Tras recorridos cerrados
  amplios, el ancla y la paridad finales dependen del recorrido y de la cadencia de actualización.
  `speckleReturn.test.ts` conserva tres contratos pendientes como fallos esperados y controles
  pequeños que sí recuperan exactamente el campo. Una comprobación GPU Metal a 192 × 1024 confirma
  el cambio de envolvente al volver (una mirada, fundamental, apnea espiratoria); no acredita
  evaluación perceptual humana ni mide aquí composición/armónica. Reiniciar la semilla al regresar
  ocultaría el síntoma sin construir un medio material coherente. La corrección sigue pendiente.
- **La serie bajo la pleura remuestrea la pared en la misma línea** (`pleura-series-same-line`, decisión
  61): las copias espejo y directa de la pared y las líneas A se forman con la pared del propio camino, no
  con la de la dirección reflejada por una pleura oblicua; no cambian con la incidencia salvo por la
  coherencia de la pleura (χ) y las líneas A llevan el lóbulo de Kirchhoff una sola vez (el del eco
  pleural), no una vez por rebote. Los caminos del mismo retardo sí se suman (n + 1 en la copia espejo de
  orden n, n + 2 en la directa). Las líneas A tienen la anchura de la línea pleural (en las referencias son
  algo más anchas y tenues).
- **Sin colas de cometa ni líneas B** (`no-lung-comet-tails`, decisión 61): el pulmón bajo la pleura es la
  serie de la pared y el deslizamiento incoherente; no hay líneas Z ni B (ni pulmón patológico), y el
  deslizamiento se ve como neblina que cambia con la respiración, no como el centelleo puntual de la
  pleura visceral.
- **El borde de la cortina muestra el tejido del rayo central** (`curtain-edge-central-ray`, decisión 61):
  en el borde blando la fracción 1 − f del haz ve lo que hay detrás de la lámina en el rayo central
  (`classify` sin la cortina), no la parte del haz que cae bajo el borde; donde detrás de la lámina sigue
  el pulmón del tórax, esa fracción es negra. Su transmisión es la de la línea sin la pérdida de la lámina
  de A0 (ΔL), con el rayo único de la línea por tope, y dentro de la lámina (3 mm) queda hasta ~1 dB alta.
  La lámina no es un obstáculo de la penumbra de la apertura: el borde lo hace solo la fracción de aire.
- **Costura en el límite de la huella del receso** (`curtain-footprint-seam`, decisión 61): la pleura
  parietal se registra solo si la línea cruza la pared dentro de la huella del receso (x ≤ −45 mm,
  y ≤ 40 mm). Una línea que la cruza justo fuera y alcanza después el pulmón de la cortina bajo la pared lo
  ve como el espejo del diafragma de la decisión 57 (en la CPU, 5–7 líneas en la intercostal y 24–36 en la
  subxifoidea, de refilón): allí no hay línea pleural ni neblina, sino lo de antes. Quitar la huella de
  `lungCurtainEdgeMm` lo resolvería cambiando esas ventanas; queda para el dueño.
- **Sin composición espacial bajo la cortina** (`compound-off-under-curtain`, decisión 61): bajo la pleura
  de la cortina la pasada K da a las miradas dirigidas el peso 1 − fAir de la mirada 0 (0 en la cortina
  entera, sin costura en el borde blando): cada mirada reverbera a múltiplos de su propio camino y la media
  de tres partía cada línea A en tres arcos (con SwiftShader, la línea A de orden 3 quedaba 6 dB por debajo
  de la de la mirada 0). Allí la imagen es la de una mirada, como en los preajustes de pulmón de los
  equipos, que no componen; sobre la pleura (la pared) sigue compuesta, así que el cambio de textura cae en
  la línea pleural. Las métricas del compuesto del banco (bandas de hígado limpio) no llevan este peso:
  bajo la pleura con 10⁻³ ≤ fAir < 0,01 cuentan 1 donde K pone 0,99–0,999.
- **Sin composición espacial con el color encendido** (`compound-off-in-color`, decisión 58): con la
  caja de color el cuadro B se refresca a la cadencia del color (4–11 Hz, decisión 39) y las tres miradas
  cubrirían 280–715 ms, con estela respiratoria de varios mm; el compuesto se apaga y la textura del
  hígado vuelve a la de una mirada (desviación del gris ≈ 12 → 16 [ESTIMADO]), como en varios equipos. El
  PW lo conserva. Componer con color exige una métrica de estela y otra decisión.
- **El modo M toma una columna por cuadro de imagen** (`m-mode-frame-rate`, decisión 80): la franja copia la
  línea M de la envolvente de cada cuadro B (16 ms a 60 Hz; con SwiftShader, hasta 250 ms), compuesta como la
  imagen (con la composición espacial, la media de los tres últimos cuadros: 50 ms a 60 Hz, 0,75 s con SwiftShader),
  y no una línea dedicada a ~1 kHz como un equipo. Basta para la VCI y la respiración; no resuelve el movimiento de
  una válvula ni el latido fino de una pared.
- **De frente, el eco de la pared de enfrente estrecha la luz de la VCI en el modo M** (`m-mode-lumen-blooming`,
  decisiones 80, 484 y 494): con la línea M casi perpendicular a la VCI (≥ 84°) el eco especular de la pared posterior
  alcanza la luz en la presentación logarítmica. En s0028, la impedancia y el pulso axial más corto reducen el halo.
  Al respirar, la lectura del borde posterior todavía entra 0,72 mm en la luz (mediana frente a la cuerda del rayo).
  El sesgo residual en la colapsabilidad depende de cómo se
  identifiquen los bordes y los extremos. En el modelo previo, con la línea 2 cm por debajo de la
  desembocadura de las suprahepáticas (~80°), tampoco se sostiene una garantía de ±2 puntos.
  En la CI de `a3a5b1a` la envolvente dio 27,90 % frente a 30,42 % del motor; redondear por separado los cuatro
  clics a píxeles CSS enteros redujo la medida a 25 %. La prueba separa ahora transformación de coordenadas,
  redondeo de presentación y error físico de la envolvente (límite de software ±5 puntos, no precisión clínica
  validada). La cuerda geométrica de la luz a lo largo de la línea sigue a la verdad (31,3 frente a 31,0 %).

## Doppler

- **El aliasing extremo de la porta se lee como «sin flujo»** (`severe-aliasing-not-detected`, decisiones 49 y 94): la
  calidad reconoce el plegado moderado (la sangre toca los dos bordes de la banda con un hueco entre ambos) y, desde la
  decisión 94, el fuerte (la sangre plegada varias veces llena la mitad exterior de la banda ≥ 3 dB sobre el ruido del
  receptor). Pero con la escala a ±4–6 cm/s la banda del filtro de pared (62,5 Hz con el filtro a 25 Hz) es media banda y
  la porta, débil, no llega a llenar el resto (tampoco la suprahepática del sano a ±4): la captura dice «no hay flujo en
  la puerta» en vez de «suba la escala». Nunca da un valor.
- **Con respiración profunda, el clutter del tejido tapa el flujo venoso lento cerca de la línea de base**
  (`respiratory-clutter-masks-slow-flow`, decisión 295; medido en la oblicua anterior a la 547): en la suprahepática media desde la subcostal, en el tercio más rápido de la
  respiración profunda, el tejido queda 57–61 dB sobre el ruido hasta 25 Hz, por encima de un filtro de pared de 25 Hz, y su falda,
  la de la ventana de Hann, sigue a 16–20 dB en 100–150 Hz y a 4–7 dB en 200–300 Hz; desde 450 Hz no se separa del ruido. Con
  respiración tranquila, a ≤ 4 dB en 100–150 Hz y a < 1 dB desde 150 Hz. Es lo que pasa en un equipo real (por eso se
  pide apnea o se sube el filtro), pero el simulador no modela un filtro de pared de alto orden (> 60 dB de rechazo) como los de
  regresión de los equipos.
- **En Color, la velocidad del tejido no lleva la compresión de la sonda** (`color-tissue-velocity-uncompressed`, decisión 295): el
  PW usa la derivada del mapa en el punto material de la puerta; el shader de Color, `tissueVelocity(m)`, la del diafragma por el
  peso. Donde la sonda comprime, la frecuencia del clutter de Color difiere de la del mapa: en la suprahepática media desde la subcostal
  el PW corregía un 14–26 %.
- **La calidad no tiene criterio de señal débil** (`weak-signal-not-flagged`): con la sangre a
  ~15 dB sobre el suelo (VSH a 11 cm desde la pose inicial, transmisión −32 dB) la envolvente, con
  su margen de 12 dB, recoge picos sueltos del moteado espectral y S varía entre capturas
  (18–29 cm/s en el sano). La captura suele dar el patrón correcto pero no lo garantiza; desde la
  ventana intercostal la banda sube a 28 dB. Falta calibrar un umbral de SNR por captura.
- **La colocación anatómica de la puerta ignora las sombras** (`gate-placement-ignores-shadows`):
  sin peso, `bestGateOnVessel` evita la confluencia con la VCI pero no mira la transmisión y desde
  algunos puntos de partida elige un punto en la sombra de una costilla o de la cortina pulmonar.
  Los ganchos de la e2e, las pruebas de escala y la de respiración le pasan `acousticWindowWeight`; las pruebas de la
  cadena del alumno en apnea siguen con la técnica anatómica, ya con la transmisión real hasta la puerta (decisión 94;
  antes, una copia de la puerta con −10 dB fijos). En la app la puerta la pone el alumno.
- **La resolución de las pausas renales depende de la PRF** (`renal-pause-resolution-prf`): la
  verdad cuenta como interrupción una pausa de ≥ 20 ms (decisión 26), lo que resuelve el espectro de
  128 muestras a ~4 kHz. A 1,5–2,6 kHz la captura pierde pausas de 20–30 ms; a 6 kHz ve las de 30 ms.
  Una pausa más corta que la ventana de análisis (21 ms a 6 kHz, 49 a 2,6) puede leerse continua si la señal es fuerte, con la arteria
  dentro de la puerta o sin ella (566), y a 6 kHz una vena lenta
  (valle de 2,2–2,4 cm/s) puede salir bifásica en falso. En la congestión grave la S se lee junto al corte de 0,3·D y una de cada seis tomas
  sale bifásica, con la verdad monofásica (S/D 0,22).
  Con el filtro de pared muy alto (300 Hz) un valle justo por encima del corte cuenta como línea de
  base y el patrón pasa a bifásico. Los casos actuales no tienen pausas de 10–40 ms.
  Para el RVSI automático, una pausa debe abarcar una ventana de análisis y estar acompañada de flujo venoso resoluble.
  El índice queda indeterminado si la vena sale de la puerta o las pausas carecen de corroboración entre latidos. En FA se mide un único latido índice. El requisito técnico de corroboración puede dejar indeterminada una pausa verdadera aislada (512, 524).
- **En tríplex la PRF del PW no se reparte con la imagen** (`triplex-prf-not-shared`): la imagen
  (B + color) pierde la fracción del tiempo que se lleva el PW intercalado (decisión 66), pero la
  escala del PW sigue siendo la del dúplex; algunos equipos limitan la PRF del PW en tríplex
  simultáneo (o pasan a «actualizar», con la imagen congelada) y el Nyquist baja.
- **El color es una emulación del estimador** (`color-emulated-estimator`): potencia y fase se
  calculan por celda a partir de la mezcla sangre/clutter/ruido, no de una IQ real por ensemble.
  La respuesta estacionaria del filtro coincide con los biquads PW (234), pero no reproduce
  sus transitorios ni el rechazo de un ensemble finito. Frente a una referencia de IQ temporal (decisión 298), el aliasing con signo se conserva, pero el filtro se evalúa en la
  frecuencia central y no en la banda (flujo de 30 Hz con corte de 50: 0,07 % de celdas sobre el umbral frente a 8,6 % con IQ asentada, tras el kernel espacial); una mezcla de flujos opuestos se queda en su
  correlación media (±250 Hz: 3,3 % frente a 60,7 %); la varianza de la velocidad no sigue la de la banda (N = 8, ancho 0,265: 0,40 frente a 0,86 cm/s; tono estrecho, 0,12 frente a 0,07); y el movimiento
  dentro del paquete no existe: una aceleración de la mano con velocidad central cero no da flash (0,05 % frente a 99,6 %). No basta una constante: se probaron cuatro parches y se descartaron.
- **Con respiración tranquila la puerta pierde el vaso** (`gate-lost-with-quiet-breathing`): es
  físico solo para vasos finos (el hígado se desplaza 10 mm y una interlobar de 3 mm sale de una
  puerta de 4 mm); el operador debe usar apnea espiratoria o un segmento más grueso, como en la
  práctica. El paciente respira al empezar (535); «Medir» un vaso le pide la apnea (544). Hasta la 0.5.0 también lo sufrían vasos más gruesos que la puerta (tronco portal: PF
  167 % en el sano) por un defecto del volumen de muestra, ya corregido.
- **La traza de la porta está ajustada sobre la propia cadena** (`portal-trace-tuned-on-chain`, decisión 94): el promedio
  móvil de 60 ms, los cuantiles 0,03/0,97 de Vmín/Vmáx y el hueco de 60 Hz de la banda se eligieron en una rejilla sobre
  168 capturas de la cadena del alumno y se validaron con otras seis semillas (a ≤ 10 puntos de la verdad de los latidos
  medidos: 99–100 % de las aceptadas; de la de 7 s: 94,6–98,3 %), no contra el trazado automático de un equipo real ni
  contra clips. Con respiración tranquila la porta del sano sale a
  menudo «intermitente» a ±40–±60: su banda, a −32 dB, pierde la traza en algún latido.
- **Un valle portal muy breve aún puede medirse por encima de cero** (`slow-portal-weak-band-exact`, decisiones 433, 443, 457 y 459):
  en 108 señales IQ simuladas con Vmáx de 4–6,2 cm/s, valle en cero y escala ±8 cm/s, adaptar la ventana dejó 3 lecturas
  exactas con error mayor de 15 puntos, frente a 76 con 128 pulsos. Las tres estiman PF de 63–64 % con verdad 100 %
  y conservan patrón grave. Al buscar evidencia de flujo lento en el valle, las cotas inferiores subieron de 18 a 31
  y quedaron 74 capturas sin medida y las mismas tres lecturas exactas erróneas. Los ocho casos estándar tienen portas
  graves de 11–28 cm/s; este ensayo de resolución usa señales simuladas con verdad conocida.
- **Cuatro latidos no bastan en la FA** (`af-capture-beat-sampling`, decisiones 49 y 94): la captura mide los 4 últimos
  latidos completos, y en la FA la PF portal cambia de un latido a otro (12–47 % en una misma captura de la cadena del
  alumno, con respiración). La mediana de esos 4 puede quedar a más de 10 puntos de la de los ~11 latidos de 7 s (26 frente
  a 41 %): la medición sigue a la verdad de sus latidos, pero el alumno debería promediar más latidos, como en la clínica.
- **Tras respirar, la apnea parte con algo menos de sangre en la puerta** (`pw-population-after-breathing`, decisión 294):
  en la interlobar del caso grave, la población del volumen de muestra queda en 0,892 de una siembra nueva tras 10 s de
  respiración tranquila y vuelta a apnea (16 semillas, 0,75–1,08), frente a 0,992 en apnea sin haber respirado y 0,967
  respirando (8 semillas cada uno); en la suprahepática del sano, 0,933 (8 semillas). La causa no está aislada, pero no era
  el salto del diafragma al pasar a apnea: sin él (decisión 536) queda en 0,890, y con él en 0,904 (las mismas 16 semillas en los dos
  modelos; error estándar 0,03). En apnea solo el flujo renueva la población, así que ese estado se conserva; las capturas tras
  respirar son válidas.
- **Respirando, la PF portal se acepta menos, y la técnica la mide lejos de la bifurcación** (`portal-pf-breathing-quality`, decisión 294): con la
  población nueva, la lectura responde a la puerta que barre la luz y las ramas, y tres reglas de calidad rechazan lo que no es pulsación
  cardíaca. La selección automática pone la puerta a ≥ 20 mm de la bifurcación si allí el ángulo no pasa de 60°. Esos 20 mm se eligieron tras un fallo de la cadena, con el extremo de
  los 1–2 cm de la suprahepática y no con una referencia portal [EXTRAPOLACIÓN PROPIA]; el umbral de la deriva es la tolerancia de la decisión 94, y las reglas se
  eligieron sobre la propia cadena. En 280 capturas no usadas para elegirlas (s41–45): 169 aceptadas, todas a ≤ 10 puntos de la verdad, frente a 194 de
  antes de la decisión, también todas; respirando se aceptan 48 de 140 (antes 68), ninguna en el sano, la FA, la insuficiencia tricuspídea y la ventilación
  mecánica. Con la puerta manual sobre la bifurcación, 0 de 140 respirando y en apnea 125 de 140, 2 de ellas a más de 10 puntos. El alumno no tiene prohibido colocarla
  ahí: a 5–20 mm se aceptaron 12 de 64, todas a ≤ 10, en un conjunto acotado. La regla del reparto solo mira la fracción del tronco: un intercambio entre dos ramas
  no lo detecta. Lee una composición que se renueva cada 384 pulsos (74–296 ms según la escala), igual que la de la puerta que pierde el vaso. El cálculo es caótico y las
  mismas semillas no dan lo mismo en Linux x86 y en Mac ARM: una captura falsa rara puede salir en una plataforma y no en otra (52 frente a 19 en el sano, en CI, con la
  técnica anterior). Una captura aceptada respirando no es tan segura como una en apnea: el alumno debe pedir apnea. Las pruebas de la cadena limitan la PRF solo por el tiempo de vuelo: a la profundidad de la porta, ±60 y ±80 cm/s
  quedan por encima de lo que permite el dúplex de la aplicación (≈ ±40 cm/s), así que esas columnas son robustez de la cadena, no ajustes que el alumno pueda elegir ahí.
- **El volumen de muestra lleva la deformación con un mapa lineal en el centro de la puerta** (`pw-gate-linear-map`, decisión
  294): un mapa material → mundo por paso fisiológico. Junto a la columna, donde el peso respiratorio cambia en 30 mm, se
  separa de la deformación exacta hasta 1,16 mm en una caja ampliada mientras se respira; en la porta y la suprahepática,
  0,02–0,05 mm. Las identidades se clasifican en el punto material del mapa: la población es coherente consigo misma, pero
  respirando la puerta renal ve su anatomía con esa distorsión.
- **La fase del volumen de muestra usa una sola velocidad del tejido, respiratoria** (`pw-phase-kinematics`, decisión 295): la velocidad es la
  derivada del mapa respecto al diafragma en el centro de la puerta, con la compresión del cuadro quieta, común a toda la caja y actualizada
  cada 8 pulsos. Junto a la columna (12 mm de desplazamiento, diafragma a 30 mm/s, haz caudal), los dispersores de una caja irían a 16–82 Hz y suenan todos a
  48 Hz. Cuando la sonda aprieta, la compresión que cambia no aporta velocidad: subiendo 0,1 mm en 32 ms en apnea, la frecuencia relativa es +10,1 Hz, la del tejido inmóvil, y la
  del movimiento sería −2,0 Hz. Tras un cambio brusco de velocidad o de PRF, la frecuencia tarda hasta 8 pulsos. El flujo de la sangre tampoco pasa por la jacobiana del
  mapa: en un fantoma comprimido ×0,7 suena a −354 Hz y su trayectoria en el mundo exigiría −256 Hz.
- **En los codos de un tubo la corriente gira en el nodo** (`pw-stream-capsule-joints`, decisión 294): la sección pasa de un
  segmento al siguiente con la rotación mínima de la tangente, de modo que la cuña exterior del casquete de un nodo interior
  no recibe sangre transportada y la parte interior se recorre con la geometría del segmento. La interlobar medida, con un
  codo de 23° a 6,4 mm del centro de la puerta, cumple la estacionariedad; no se midió un codo dentro de la caja. La
  corriente conserva el radio normalizado de su siembra en todo el tubo (su velocidad y su pertenencia a la luz): tras un
  codo, o en un casquete, la velocidad puede diferir de la del campo en ese punto, y la sangre sembrada en un casquete lleva
  el perfil de su desplazamiento perpendicular, no el de su distancia al nodo extremo. Las cajas de las uniones se calculan al sembrar con
  un margen de ×1,25 sobre el calibre del instante: no es una cota de todo crecimiento (un bolo de 500 ml en el caso grave llega a ×1,34), aunque
  en esos recorridos no se midió peso con la corriente de otro tubo.
- **La luz que crece sobre tejido tarda hasta una visita en llenarse** (`pw-lumen-growth-lag`, decisión 294): el tejido que
  la luz del instante pasa a contener cambia a sangre cuando lo visita la reclasificación, que recorre un cuarto de la
  población cada 96 pulsos (hasta 384 pulsos, ~0,15 s a 2,6 kHz) y después se enciende en dos rampas de 32 pulsos. La
  sangre que la luz deja fuera, y el tejido que fue sangre de una corriente que la luz vuelve a contener, no esperan a la
  visita. Mientras dura, ese tejido sigue sonando dentro de la luz.

## Enseñanza

- **La identidad del vaso la da el modelo, no la imagen** (`vessel-identity-from-model`, decisión 94): una captura cuya
  puerta estaba sobre otro sistema vascular que el de su fila se rechaza como «vaso equivocado» con el vaso que había (sin latidos medidos, se juzga en los adquiridos; decisión 429); el
  simulador lo sabe por la sangre del volumen de muestra, como lo sabría un supervisor, no un ecógrafo. La atribución
  general usa la composición adquirida. Desde la decisión 127, la captura renal añade una guarda conservadora sobre
  los latidos realmente medidos: si domina una arteria interlobar, rechaza la medición venosa automática. El espectro
  pareado sigue visible para inspección; no se asegura que el estimador separe ambas componentes con fiabilidad.

- **El modo ciego es de pantalla, no de código** (`blind-mode-screen-only`, decisión 82): el alumno no ve el nombre del
  caso, sus confusores reales ni la trampa en la pantalla ni en el DOM («Copiar posición» copia el rótulo ciego, no el id; decisión 426), y las explicaciones de las trampas con los
  confusores reales solo viajan en el chunk de la pestaña Docente, que su navegador no descarga. Pero el JS principal
  lleva el registro de casos con la verdad latente (el `PatientState`: la PAD, la PIA, la IT…) y sus nombres para el
  modo docente, y los valores de las opciones del selector de los casos de referencia (`severe-congestion`,
  `af-moderate-congestion`) nombran el diagnóstico: quien lea el código o el DOM puede saber el caso.

- **Los calibres de la franja del modo M solo van con puntero** (`mmode-strip-calipers-pointer`, decisión 425): con el
  teclado, el diámetro de la VCI se mide con la cruz del calibrador sobre la imagen (Tab hasta la imagen, flechas e Intro)
  y la línea M se coloca con ← →, pero los calibres sobre la franja M («Medir» con el modo M activo, en el paso Cava; `#mmode`, `role="img"`) necesitan el
  puntero: la colapsabilidad en modo M no se mide solo con teclado.

## Adulto de referencia en revisión (`?reference=1`)

- `reference-thorax-incomplete` (alternativa procedural; el adulto abdominal usa el campo de la decisión 180): solo los pares 5–10 conservan el ajuste del atlas. Los pares restantes y el esternón son procedurales estimados, no piezas registradas de los 24 OBJ. El perfil corporal superior sigue limitado y la columna es procedural desplazada; no existe un adulto de referencia reconciliado completo. [Plan y estado](anatomy/TORSO_PROGRESS.md).
- `reference-skeletal-organ-overlap` (hallazgo del modelo anterior; el campo de la decisión 180 no detecta intersecciones costales interiores con hígado, riñones, bazo ni páncreas en el muestreo declarado): un muestreo denso del esqueleto sin compresión contra los tejidos originales detecta intersecciones con hígado y cinco muestras sanguíneas en la sexta costilla. La precedencia de hueso en el clasificador no elimina este defecto geométrico. No se movieron órganos ni se ensancharon ventanas para ocultarlo. La superficie del séptimo cartílago queda a un mínimo muestreado de 0,39 mm de la piel externa: también necesita reconciliarse con el espesor cutáneo. [Medición](anatomy/reference-relationships-report.json).
- `reference-cartilage-seventh-only` (alternativa procedural; el adulto abdominal integra los cartílagos fuente 1–7): solo el séptimo cartílago bilateral tiene secciones medidas en los OBJ incluidos; los otros cartílagos siguen pendientes. Las 16 elipses interpoladas tienen residual de superficie RMS 0,94 mm, p95 2,10 mm, máximo 3,15 mm. Promedio bilateral, extremos cerrados y sección elíptica son aproximaciones; pasar CPU/GLSL no constituye validación clínica.

- `reference-diaphragm-incomplete`: el campo legacy comparte dos cúpulas asimétricas; el atlas experimental de la decisión 189 usa el último cruce fuente y extensión de dominio sin cruce en el mismo grafo TS/GLSL. La distancia a ese grafo usa tres proyecciones locales conservadoras; no garantiza el mínimo global y puede omitir parches finos. No distingue tendón central, pilares ni hiatos y no incorpora el diafragma completo. Los contactos vasculares/esofágicos fuente siguen bloqueados. El borde 3D sigue ahora la pared interna del campo corporal compartido; esto no reconstruye las inserciones anatómicas por pieza. Respiración coherente entre consumidores no acredita contactos anatómicos bajo movimiento; véase `anatomy/DIAPHRAGM_AUDIT.md`.

## Identificación automática en el PW renal

- `renal-arterial-dominance-identity`: con proyecciones axiales opuestas, la banda unilateral de la vena se puede medir aunque la
  arterial tenga más potencia. La ruta conserva el rechazo si la arteria domina el volumen de muestra. Los vasos proyectados al
  mismo semiplano siguen requiriendo una puerta más selectiva. La separación y el RVSI requieren evaluación con clips reales (512).

## Resolución numérica del volumen PW

- `pw-adaptive-sampling-resolution`: el refinamiento (×4 en la sangre del vaso
  pequeño, decisión 403) depende del calibre máximo del tubo y su peso geométrico
  frente al ancho lateral del haz. No representa una densidad humana de
  eritrocitos ni garantiza convergencia para todo vaso fino o rama procedural.
  La potencia se conserva en esperanza estadística; cambian las realizaciones de
  speckle. Un extra que la respiración saca de esa sangre se resiembra en ella al
  azar (no por la cara opuesta) o queda mudo. No resuelve la limitación previa de
  reclasificación parcial.
- `s0028-renal-network-estimated`: la red interlobar de s0028 (decisión 402) sigue
  las columnas de corteza de su TAC, pero el TAC sin contraste no muestra los
  vasos intrarrenales: su número (16 pares), sus calibres, la arcuata y la pareja
  de cada arteria con su vena son estimados. Los vasos de menos de 1 mm apenas
  colorean (`color-emulated-estimator`). Nueve de las 34 ramas cortan hasta 4 mm
  de médula, 22 de 735 mm en total.
- `s0028-renal-vessels-cross-organs`: el recorrido de los vasos renales de s0028
  no esquiva a sus vecinos. El eje de la vena derecha entra hasta 3,7 mm en el
  tubo digestivo y el de la izquierda 2,9 mm en él y 3,4 en el páncreas; el 11 %
  de la luz de la arteria derecha cae en el cuerpo vertebral.
- `speckle-reduction-detail-shallow`: a 16,5 cm, la profundidad con que arranca
  la aplicación, la reducción de moteado de nivel 2 ensancha un borde 0,49 mm y
  deja el contraste de un vaso en 0,89; a 18 cm, donde se aprobó (decisión 313),
  0,40 mm y 0,90.

## Señales docentes sincronizadas

- `venous-teaching-pressure-model`: la presión auricular mostrada comparte reloj y muestras
  con ECG y flujo, pero conserva el contorno reducido del motor; no es una medición invasiva
  ni una estimación de PAD desde PW. Escala fija −10 a +50 mmHg, con aviso si se excede.
  El selector sinusal/FA mantiene PAD basal, VD, IT y anatomía, y usa la dispersión RR de
  0,22 del escenario AF existente ([EXTRAPOLACIÓN PROPIA]). No simula cardioversión,
  evolución continua ni respuesta autonómica; cada cambio recalcula otro estado estable.
  La integración docente (271) no calibra las amplitudes ni valida el aprendizaje humano.

## Compliance venosa experimental

- `venous-reservoir-compliance-scope`: el factor relativo del laboratorio cambia
  solo C esplácnica y del cuerpo inferior. No cambia tono/volumen no estresado,
  AD, riñón, hígado o VCI. Cada ajuste es otro escenario a PAD basal especificada;
  no representa una venodilatación que conserve el volumen previo. Dominio 0,5–2
  y magnitudes basales son aproximaciones pendientes de calibración clínica.
  [Mecanismo, referencias y ensayos](physiology/VENOUS_RESERVOIR_COMPLIANCE.md).

`color-complex-kernel-estimated`: el kernel complejo del color es procesamiento espacial estimado sobre autocorrelación emulada; no se han validado resolución ni mezcla de velocidades contra clips independientes. Ganancia/interpolación pueden extender color junto a paredes y no se añade máscara vascular para esconderlo.

Corregida `color-absorption-linear-scaling` (174→176): A2 integra α_t(fD) por segmento usando los exponentes tisulares vigentes y conserva hueso/gas/espejo fijos. Continúan el muestreo grueso, la aproximación de barreras y la falta de calibración clínica de coeficientes; no se declara paridad de apertura ni idéntico muestreo PW/color. No hay suelo de transmisión 1e-6.

## Abdomen de referencia (decisión 178)

- `abdominal-atlas-reference-adult`: contornos de superficies de un adulto BodyParts3D 4.0 a 1,5 mm; no TC clínica ni población representativa. Los contactos se reconcilian y sus pérdidas de volumen se registran. Incluir todos los elementos digestivos disponibles no prueba longitud humana ni conexiones de cada asa. La fuente no etiqueta separadamente el sigmoides.
- `abdominal-viscera-internals-estimated`: bazo, capas digestivas, arquitectura renal interna, fascia y gas estático estimados. El volumen residual no segmentado se declara como tal (182): sólo la proximidad al intestino delgado fuente se atribuye a mesenterio estimado. La amplitud acústica residual se conserva. La pared anterior derecha y lateral hepática del adulto atlas se ajusta de forma estimada al campo hepático (183), sin modificar la segmentación fuente ni reconstruir recesos o grasa perihepática real. La malla hepática fuente y su campo discreto pueden diferir hasta una celda: el máximo solapamiento superficial medido con la pared ajustada es 0,75 mm en la revisión 184, frente al paso del atlas de 1,5 mm. No es una medida clínica ni un contacto exacto de todas las superficies. Sin peristalsis, flujo del contenido hueco ni vejiga distendida; el contorno vesical fuente tiene ~76 ml exteriores. El gas puede interponer reverberación/sombra sobre su luz.
- `abdominal-vascular-branches-estimated`: ejes principales registrados donde hay secciones fuente; conectores y flujos de ramas auxiliares extrapolados. Sin árbol arterial/venoso completo ni conservación en todas las bifurcaciones. Los dos conectores centrales de la arteria esplénica se adaptaron hacia posterior para no atravesar la luz digestiva.
- `abdominal-liver-size-fixed`: el factor de tamaño hepático de los casos anteriores no deforma el adulto fuente; no se simula su hepatomegalia. El contacto normal superior hígado/diafragma usa la cáscara del campo hepático y una transición estimada (179). La transición periférica, hemidiafragma izquierdo, hiatos y relación con corazón todavía deben reconciliarse externamente.
- `abdominal-3d-texture-minimum`: la textura 338×217×280 requiere MAX_3D_TEXTURE_SIZE ≥338, por encima del mínimo WebGL2 de 256. Cada copia del campo ocupa ~82 MB, incluida la del Worker; memoria y latencia en dispositivos pequeños no están validadas. La carga dañada o un dispositivo incompatible falla visiblemente, sin cambiar la anatomía silenciosamente.

- `hepatic-contact-estimated`: el diafragma atlas se apoya en la superficie superior del hígado de este adulto mediante su SDF; no es una segmentación muscular. Dominio independiente auditado: superior z > −45 mm, pendiente < 1, margen al borde proyectado > 13,5 mm, tolerancia de resolución 1,5 mm. El obstáculo hepático evita que la aproximación tangente corte el parénquima; la transición al exterior es continua y acotada a 4 mm del campo (182). No certifica contactos periféricos, patológicos ni respiratorios en toda la superficie. La aparición costofrénica del pulmón sigue estimada. Véase `anatomy/hepatic-diaphragm-contract.md`.
- `hepatic-proximal-veins-partial`: secciones proximales derecha/izquierda de fuente; vena media, conectores y tributarias estimados. Fuente izquierda distal incompatible con el estómago del atlas, conservada como evidencia rechazada. Capacidad de 128 tubos limita las ramas periféricas generadas, sin eliminar vasos principales. Véase `anatomy/hepatic-vein-registration.md`.

- `thoracic-atlas-resolution` (decisión 180): las 24 costillas y 12 vértebras torácicas del adulto registrado sustituyen las elipses, pero el paso de 1,5 mm limita superficies y articulaciones. Distancias a triángulos en banda superficial; cabeza/cuello/tubérculo y torsión conservan la fuente. La prioridad ósea en solapamientos de cartílago y la retirada declarada de fragmentos subcelda son derivaciones, no validación clínica. Faltan cartílagos fuente 8–10, discos torácicos y clavículas/escápulas acústicas.
- `thoracic-atlas-static-respiration` (decisión 180): el esqueleto permanece fijo mientras se mueve el diafragma. No representa aún elevación/rotación respiratoria de cada arco costal.

- `probe-contact-plane-estimated` (184): el marco rígido de una sonda sobre el perfil registrado usa cuerdas de la misma piel a ±medio espesor elevacional (6,5 mm para el convexo actual), en vez de la normal puntual discontinua de la tabla. La distancia de presión usa un gradiente estimado a ±1 mm sobre esa misma piel para evitar otro salto al cruzar celdas; se conserva la tolerancia de 0,05 mm del solver. No es un ajuste biomecánico de toda la huella ni una superficie cutánea nueva. Piel, espesor y gradientes físicos permanecen compartidos. Se verifican nudos y barridos finos; no se certifica cualquier maniobra ni una frecuencia universal de cuadros. La apposición hepática inferomedial conserva huecos estimados de hasta 9,01 mm en el dominio ampliado auditado; no se declara resuelta por el cambio de marco. Véase `anatomy/vexus-window-acceptance.md`.
- `hepatobiliary-connectors-estimated` (285): relación del pedículo y conexión cística estimadas sobre un adulto registrado; sin variantes completas, distensión o ayuno vesicular por caso. La pared de 1,8 mm no es una medición individual. Suavidad de compresión y transición parietal verificadas en poses muestreadas, sin certificación de todas las maniobras ni nueva biomecánica. Véase también `APPROXIMATIONS.md`, decisión 285.

## Ventanas de s0028: medido y aceptado (17-11-2026)

Lo que se midió buscando deuda de imagen y se dejó como está, con la cifra que lo decide. Antes de reabrir uno, repite su medida.

- **Punta de costilla en la ventana renal** (`s0028-renal-rib-tip-shadow`): el plano roza la punta de una costilla en la pared
  (a 43 mm, en el centro del sector) y deja una sombra fina de unos 15 mm por encima del riñón, sin taparlo. Quitarla pide subir
  la sonda 3 mm y balancearla 3,4°: la puerta de las interlobares pasa de 90 a 101 mm y en las poses vecinas no se encuentra
  (la ventana está afinada para ellas, decisión 395).
- **Sombras costales en la esplenorrenal** (`s0028-splenorenal-rib-shadows`, decisión 468): queda una sombra sobre parte
  del bazo. En la pose inicial, al final de la espiración, el área renal bajo barrera pasó del 26 % al 4,5 %.
  En las dos apneas, el centro y sus dos abanicos de ±2° dejan libre al menos el 92 % de la sección renal dentro del sector.
  En el pico de la inspiración profunda, el polo caudal llega al borde del campo y se puede seguir abanicando.
- **Calibre pedagógico del colédoco** (`s0028-triad-calibres-enlarged`): el colédoco conserva los 5 mm de la decisión 412
  para que su eco de pared no llene la luz. Con la arteria más fina y oblicua (479), su luz en modo B es tenue cerca de
  los extremos del tramo y el Doppler color ayuda a seguirla.
- **Sombras de la hepatorrenal** (`s0028-hepatorenal-deep-wall`): en la pose de inicio, el contenido colónico atenúa el haz en
  el borde caudal. Moviendo la sonda, esa sombra puede acercarse al riñón. En el fondo, el plano corta hueso y pared posterior
  detrás del órgano (decisión 466).
- **Vesícula corta y fuera del menú** (`s0028-gallbladder-short`): 58 mm de largo (una en ayunas mide 70–100) porque su fosa
  está acotada por el colon, a 10–14 mm, y por dos ramas de la suprahepática media, a 20–25 mm (decisión 413). Ninguna de las
  diez ventanas la muestra en eje largo; se ve desde subcostal derecho (phi 2,4, z −115).

## Candidato experimental s0028 (317/318)

`s0028-wall-direct`: P2 r2b integra la pared regional en CPU, Worker del corte, 3D y GPU con la regla directa. Usa
logical-surface-v2, cobertura offline 90,98 %, aceptada por el propietario el 04-11-2026 (decisión 320). La aprobación de la pared
y la adquisición sigue pendiente. Los 267 huecos cerrados de la carta (hasta 200 nodos) se rellenan al cargarla por interpolación,
rotulados como estimación, y ceden ante un órgano medido (decisión 376). La espalda queda como tejido no segmentado U, sin cara interna
para la clasificación; los flancos llevan una pared estimada, que se dibuja y apoya la sonda pero no decide cuánto baja un órgano al respirar (559). Para la sonda (r2b-U), un nodo U toma la cara E estimada del nodo
conocido más cercano a ≤ 12 mm. Si queda fuera de ese alcance, acopla por la piel, con el mismo apretón del operador (554). La respiración U sigue una rampa por fila (p10/p90 de
la cara interna conocida), con un salto en la frontera con la celda D/E. Desde la decisión 374 acopla todo elemento que toca la
piel. Donde la pared se dobla bajo la cara, la tabla de compresión interpolada puede deformarla algo. La fracción U de celdas,
los pliegues y las proyecciones sin prueba se registran por ventana en la [migración](anatomia/migracion-s0028.md). Intercostal
sigue bloqueada/P8 y posterior U/P3. La GPU interpola los mismos nodos de profundidad de la pared que la CPU. Los cuartetos XY
ocupan 10.502.144 B en la unidad del perfil corporal. La equivalencia de los tres casos pasa en Metal con sus cotas originales.

`s0028-solids-p3` (321, pendiente): P3 clasifica sólidos y compartimento posterior con la misma política en CPU, Worker
del corte y GPU (r3). Los empates subpíxel de `nearest` entre Float32 y double pueden distinguirse. El interior renal,
Gerota, el cuadrado lumbar aislado, el diafragma posterior y los compartimentos perirrenal/pararrenal son U. El contorno renal es una cara acústica estimada en el borde O de la máscara,
también con U a ambos lados; en la eco sólo se ve como línea donde la incidencia es casi normal. Se conservan sin
resolver los conflictos de dos dueños (693 puntos a 1,5 mm, casi todos grasa compatible D dentro de la banda P2 conocida
y hueso+cartílago) y el solape real hígado/bazo con la banda P2 (4 y 2 vóxeles fuente). La compresión rígida por dueño
se calcula en apnea. Tras B1, las vértebras del sector completo tienen desplazamiento máximo por compresión
0/0/0 mm en nueve ventanas y 0/0,0127/0,0038 mm en flanco, con D = 0/10/20 mm (129 líneas, 0–320 mm a 0,5 mm).
Antes B1, L2 del flanco se trasladaba hasta 11,0824 mm incluso en apnea: los 5,8 mm de la rejilla cartesiana a D = 10
se debían a esa reserva errónea, no a respiración. La tabla no sigue al riñón al respirar: |∂s/∂r| p95 renal
0/0,2900/0,3490 en el sector, y 0,3440/0,3498 a D = 10/20 en la rejilla cartesiana recalculada, pendiente P4. Costillas/cartílagos que acompañan la pared siguen como en main (P8).
La
respiración vigente no conserva la forma renal (peso de superficie 0,044–1). Tampoco ancla el hueso de s0028: usa el
cilindro espinal de la otra persona, centro (0, −60) mm y radio 17 mm. La revisión independiente midió pesos de
0,17/0,38/0,52/0,56/0,31 en L1–L5 y 0,77–0,92 en el flanco (desplazamiento respiratorio = peso × D, incluso sin
presión). Este fallo previo a r3 queda para P4/P7; es distinto del error de compresión B1, corregido en esta PR. Vasos procedurales de la otra persona
cruzan sólidos s0028 (P5). Desde la decisión 345 la aorta, el
tronco portal, sus dos ramas y la esplénica son los de las máscaras de s0028, y desde la 349 también la cava infrahepática y las
tres suprahepáticas (nombre E por posición); el pedículo portal avanza después 6,5 mm (529) y las tres suprahepáticas se
acercan al plano de su ventana (530 y 547). La cava suprahepática, las venas renales, las arterias viscerales y las ramas distales
siguen siendo de la otra persona. No es validación clínica.

P0 prepara herramientas; P1 r4c carga un candidato local sólo por `?abdomen=s0028`.
Los identificadores de limitación del producto permanecen vigentes. [Migración](anatomia/migracion-s0028.md)
distingue observado, derivado, estimado y desconocido: cámaras cardíacas, fascias, capas y
ramas no anotadas no quedan aceptadas por disponer de bytes. Poses/pared son las actuales,
provisionales P2–P8; renal focal poco demostrativa, sombras costales y apoyo lateral parcial
permanecen visibles en las diez láminas abiertas. Piel verificada sólo en D (Z −210…+60 mm,
φ completo), ombligo aproximado 3,140913 mm frente a 3 mm; pelvis/ingle aproximadas.
La cobertura runtime de profundidad/contacto no acredita exactitud fuera del TAC.

B necesita texturas 189×256×685 y 193×139×552, por encima del mínimo WebGL 256.
Techos exclusivos 139.921.010/60.413.664 B intactos, tórax con 0 B de margen. Ocho
programas por variante dentro de techo; clasificación e interiores completos siguen P2–P8.
Gas nearest no es SDF continuo; el psoas, sin fuente, sigue desconocido, sin alias. Los discos son cartílago estimado (531).
Siete empates nearest del lector real (+1 lung crudo) conservan diferencia categórica
CPU double/GPU Float32 en mitad de celda; están explicados, no borrados ni igualados
artificialmente. Nodos y CPU/Worker exactos, distancias dentro de las cotas muestreadas.

El criterio anterior ≤1 GB/objetivo 800 MB se retiró por decisión del propietario antes de r4;
la base r3 Σ ya daba 1,449–1,607 GB. Nuevo criterio Metal ≤2 GB para toda la app: actual
Σ1,447–1,460 GB y B 1,710–1,772 GB en tres pares (incremento 0,250–0,325 GB). No es
pico continuo ni certificación de PC de 8–16 GB. Dos copias CPU siguen necesarias;
sin dependencia de SAB ni promesa de ahorro nominal. Dieta global posterior, fuera de P1.
SwiftShader x64/Rosetta: 46,042/33,760 s actual/B dentro de BOOT_MS, sin pérdida de contexto;
Σ3,084/3,121 GB observados, sin techo de memoria. Heap Worker Swift no medido en el par
limpio: el observador con autoAttach produjo detach/timeouts, conservados como negativos.

Mallas precalculadas exactas (sin recortar triángulos/resolución), hash y normal conservados:
9.672.026 B gzip; paquete HTTP **24.484.081 B**, excede preferencia 19.510.002 B en
4.974.079 B, dentro de autorización 25.000.000 B, margen **515.919 B**. JS 1.027.141 B,
margen **42.939 B**. Anotaciones futuras miden otra vez gzip real.
[Evidencia, negativos y cierre local](evidence/s0028-p1/README.md). Sin cambio de default,
CI remota ni validación clínica.

Historial anterior a A17: el cuarto par Metal repitió por carga externa el segundo, conservado: actual 1,548 s/Σ1,461 GB,
B 1,279 s/Σ1,712 GB, incremento 0,252 GB; también cumple los límites. Las tres pasadas
principales anteriores no se sustituyen por esta repetición.

A17 evita el falso timeout del Worker durante los ticks de presentación mientras la GPU
está pendiente; no cambia sus 3 s por cuadros activos ni el control de Worker colgado.
El humo x64 fallido y la regresión roja se conservan; el escenario original pasa corregido.
