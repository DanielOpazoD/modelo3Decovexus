# Historial de cambios

Formato de [Keep a Changelog](https://keepachangelog.com/es/1.1.0/); versiones semánticas. Los
detalles de cada decisión están en `docs/DECISIONS.md` (número entre paréntesis).

## [Sin publicar]

- Imagen. El contenido del estómago y del intestino se ve como una suspensión irregular, con zonas más y menos densas; antes era una rejilla de puntos iguales (584).
- Imagen. En la ventana portal subcostal el borde del hígado frente al estómago es curvo, sin esquina, y el antro se ve como un óvalo con luz; antes eran un bloque y dos láminas rectas (585).
- Imagen. En la ventana portal la cava que queda cortada por el reflejo del diafragma se ve como un vaso de borde suave; antes era un rectángulo negro de lados rectos (586).
- Imagen. El diafragma detrás del hígado y la línea del pulmón bajo la cava se ven como líneas finas y brillantes; antes eran bandas blancas gruesas (587).
- Imagen. La columna se ve como una línea blanca fina con su sombra detrás, también donde el haz le llega a través de un disco; antes era una cúpula negra sin borde (588).
- Imagen. El borde anterior del hígado bajo la pared es una línea fina y discreta; antes era una franja blanca (589).
- Imagen. Las costillas y la columna se dibujan como una línea fina que brilla de frente y se apaga hacia los lados; antes eran bandas gruesas de blanco puro (583).
- Imagen. La cava entra en la aurícula derecha con un borde curvo; antes terminaba en un escalón recto, más visible con la cava dilatada. Su diámetro no cambia (582).
- Imagen. La pared de la vesícula se ve como un anillo fino y continuo. Antes solo se veían dos arcos, donde el haz le llegaba de frente (579).
- Imagen. El contenido del estómago se ve como líquido con ecos finos en suspensión. Antes parecía una masa a guijarros (578).
- Imagen. El centro brillante del riñón (el seno renal) se ve más parejo, sin manchas ni puntos blancos sueltos, y deja ver mejor sus vasos (577).
- Imagen. Las paredes de los vasos se ven enteras: el contorno brillante de las ramas de la porta, el anillo de la aorta y las dos líneas finas de la cava. Antes se perdían donde el haz las veía de canto. Los diámetros no cambian (576).
- Imagen. Bajo el pulmón que se ve entre las costillas aparecen las líneas A (las repeticiones de la línea pleural, cada una más tenue) y el gris de debajo se va apagando con la profundidad. Antes era un abanico gris plano hasta el fondo, sin líneas (575).
- Imagen. La línea brillante del pulmón detrás de la cava, en las ventanas subxifoidea y subcostal, sale entera y con su brillo. Antes se veía cortada en tramos y apagada (573).
- Imagen. Un hueso visto de refilón, como el borde de una vértebra a través del disco, ya no deja trazos blancos sueltos. El arco de la vértebra y el remate de las costillas se ven igual de continuos, con un brillo más parejo (572).
- CI. El reparto de la e2e en dieciséis fragmentos se recalibra con las 172 pruebas actuales, medidas en tres ejecuciones completas; 58 no tenían medida y se repartían con una estimación. Lo calcula el flujo «Recalibrar el reparto E2E» (581).
- CI. Al fusionar un PR, main ya no repite las pruebas si el árbol fusionado es idéntico al que el veredicto de ese PR aprobó: hereda ese resultado y lo nombra. Si difiere en un solo byte, o ante cualquier duda, se mide entero como antes (590).
- Vasos. En modo B se ve un eco tenue junto a la pared de la cava, las suprahepáticas y la porta. El centro sigue oscuro. Mejora discreta, más visible al ampliar la imagen (596).
- Corazón. Mejora discreta en las ventanas subcostal y subxifoidea. Bajo la aurícula derecha se distingue mejor el contorno del pericardio como una línea fina (595).
- Pulmón. Entre la línea pleural y las líneas A hay ahora un velo gris con grano, como en un equipo, en vez de un fondo casi negro; las líneas A destacan igual y el velo se apaga con la profundidad (594).
- Modo M. La franja deja de ser un dibujo de rayas lisas: cada columna tiene su grano, como en un equipo, y la luz de la cava sigue negra y con el mismo calibre (593).
- Pantalla. Los rótulos de la derecha (profundidad, puerta PW, Color) ya no tapan la regla de profundidad, tampoco cuando el sector es más estrecho que la pantalla (593).
- Doppler color. El borde del relleno es algo menos dentado: el color entra gradualmente por fuera de lo que antes se cortaba en un píxel, sin quitar nada de lo que ya se pintaba. Los vasos finos del riñón se ven algo más llenos (en el sano, de 174 a 250 píxeles rojos en el peor cuadro de un latido) y el rojo y el azul siguen puros. Mejora discreta: el interior sigue plano (592).
- CI. Dos gradas en lugar de once flujos por PR. Cada PR corre lo esencial en menos de 15 minutos: build, pruebas rápidas con un suelo de cobertura y 54 pruebas e2e que cubren lo que un alumno vería roto. La batería completa (pruebas lentas, matrices, las 172 e2e, mutantes y repeticiones de estabilidad) corre cada noche sobre main y a mano; una release la exige en verde. Se retiran dos flujos que repetían pruebas de la e2e (591).
- Intervenciones. Lo que se mide después de un bolo, un diurético o un cambio de PEEP coincide más con lo que le pasa al paciente: la vena renal que se para ya no sale «continua» con la escala inicial. El fallo derecho refractario, con la válvula dañada por un cable, sigue en grado 3 aunque se le retire 1 L; la IT grave conserva la S invertida con la cava ya normal (571).
- Medición renal. Una vena lenta o casi perpendicular al haz ya no sale «bifásica» por no verse su valle: sale «fases no resolubles», y el aviso propone buscar otra más paralela al haz (570).
- Medición renal. Con la escala alta, la vena de la congestión grave y de la cirrosis ya no sale «bifásica» cuando es monofásica. A la escala inicial no pasaba (569).
- Anatomía. El simulador tiene una sola anatomía, el TAC real que ya abría por defecto. Los enlaces antiguos con `?abdomen=` o `?reference=` abren el simulador normal. Imagen, medidas y ventanas no cambian; los archivos publicados pesan 20 MB menos (567).
- Navegación. «Medir» un vaso pide la apnea por su cuenta. Si el PW ya estaba abierto con el paciente respirando, además guarda la toma en cuanto hay cuatro latidos válidos (544).
- Imagen. Las costillas tienen su línea brillante y su sombra. El corazón y el hígado ya no muestran mellas ni huecos entre ellos, y el diafragma no se corta. La porta sigue a la vista al inspirar, el riñón izquierdo se ve entero y las ventanas se ajustan a la profundidad de lo que enseñan (537, 539, 542, 543).
- Navegación. Al arrastrar la imagen, el tejido va con el cursor, y con dos dedos se bascula, se inclina y se rota. «Medir» guarda la toma si vale; si no, la imagen sigue viva y dice qué corregir. El riñón entra con Color. Sobre la imagen quedan solo los rótulos que se miran, con la regla recta, y el torso gira hacia donde se apoya la sonda (538, 540, 541).
- Respiración. Al pulsar «Apnea», soltarla o cambiar de maniobra, el paciente termina de soltar el aire y la imagen ya no salta (536).
- Respiración. El paciente respira desde el arranque. «Apnea», en la barra, le pide que sostenga el final de la espiración para el Doppler, y lo ya medido se conserva: la cava medida respirando y el Doppler en apnea entran en el mismo grado. De la cava cuenta el mayor diámetro, en la imagen o en modo M (535).

- Pantalla. El examen es una lista de cuatro pasos con su ventana y su resultado. La imagen ocupa el 71 % de la pantalla en 2D y el 51 % con el espectro abierto (47 % en el riñón); desde ahí no encoge al congelar ni al medir. Un solo botón «Medir» sirve para la cava y el Doppler; el resto de los mandos está en Ajustes. El torso 3D ya no rotula las ventanas ni «cabeza» y «pies»; conserva D e I, y la tarjeta de la ventana actual lleva el color de su anillo. «Medir» conserva el foco del teclado, y la pantalla dice por qué se rechaza una medida o la franja M no se puede medir (534).

- Imagen. El corazón, el lóbulo izquierdo del hígado, las suprahepáticas y la columna se ven como en una ecografía: sin diana, sin esquinas, sin puntas romas y con la sombra de la columna casi continua (530–533).

- Anatomía. Al dilatarse, la cava ya no se funde con la porta en los casos de congestión, y en eje corto mide lo que dice la fisiología: el sano deja de pasar de 2 cm (529).

- Bundle. El navegador ya no descarga los textos de procedencia de la pared y la piel de s0028, que siguen en su manifiesto. El techo no sube.

- Doppler renal. El foco y el espesor del haz determinan el relleno de Color. Cuando la respiración desplaza la vena fuera de la puerta PW, la consola indica cómo recuperar la toma (525, 526).

- Modo M. Un pulso axial más corto reduce el halo de las paredes. «Medir» abre los calibres en la franja (494).

- Medición renal: una interlobar plegada entera por el Nyquist se informa como aliasing y no como medible con la D recortada (448)

- Medición renal: una S en el suelo de la banda ya no hace «bifásica» una interlobar monofásica (el grave bajaba de VExUS 3 a 2 de ±40 a ±80 cm/s); si la lectura no resuelve la fase, lo dice (447)

- Medición renal: la interlobar monofásica en apnea ya no sale «intermitente» por desvanecimientos del moteado más breves que la ventana de análisis (446)

- HUD: la FC del monitor promedia los RR ya vividos, no el del latido en curso (442)

- Imagen: con la sonda quieta y respiración profunda, s0028 rehace la rejilla de tubos ≤ 10 veces por respiración (antes hasta 31); la imagen no cambia (445)

- HUD y Medir: la línea de color rotula también la cadencia del cuadro en pantalla, congelada y en cine; la cruz del calibrador mide 12 px CSS a cualquier DPR y el primer punto de ⌘/Ctrl+clic se ve (444)

- Medición: una porta con el valle en la línea de base que sale de golpe ya no se acepta como PF exacta (era leve con verdad 100 %); el veredicto en el suelo + 1 bin no depende del redondeo; la cota dice «el valle cae en el filtro de pared» (443)

- Fisiología: nada del latido depende de la pausa que viene: la R siguiente apaga el descenso y, la AD y el pulso arterial se centran sin el RR propio y los ventrículos se llenan según el ciclo previo (442)

- Bundle: la clausura JS de s0028 recupera 8,6 KiB compactando sus datos generados, sin cambiar ningún resultado ni subir su techo (441)

- Pruebas: cuatro pruebas que no comprobaban su título ahora lo comprueban (grasa D en los vasos, solapes arteria–vena, reverberación, caso cargado en las e2e de equivalencia) (440)

- Medida de coste: `frameCostMs` compara con la misma pasada sin repetir y el tiempo de GPU solo suma las pasadas vigentes (439)

- Imagen: la persistencia no mezcla el abanico de otra profundidad ni el negro de una historia recién creada (438); la TGC usa `TGC_BANDS` también en GLSL

- Comparación venosa (PW): la puerta virtual y su ventana acústica ya no dependen de la profundidad B del alumno (437)

- Doppler: pulsar «Escala» en el techo físico ya no deja pedido el tope del mando; al relajar el límite la escala no sube sola (436)

- Medir y HUD: repetir la VCI y cancelar conserva la medida anterior, Esc suelta el punto a medio poner y, congelada o en cine, el HUD rotula el cuadro mostrado (435)

- Fisiología: con la PIA por encima de la presión hepática la salida hepática hace cascada y ningún volumen se vuelve negativo sin cota (434)

- Medición: la porta con el valle en la línea de base y la banda débil vuelve a ser cota inferior, no una PF exacta a 20 puntos (433)

- Docente: pulsar la PEEP ya activa no archiva las mediciones; la verdad del modo M sigue al modo docente; el patrón leve se rotula «leve (S≤D)» y la subcostal de s0028 describe su propia pose

- Documentación: estado de imagen y arquitectura (s0028 dibuja B y A0 por etapas en cualquier GPU, 406), caja portal del atlas, casilla Docente del build publicado (`?docente`), `prescribed-ra-contour` y lo que acredita la CI de main

- Sonda: con la imagen congelada la animación hacia una ventana se pausa y sigue al descongelar, sin salto; el preajuste de cada ventana deja la TGC con sus 8 bandas (432)

- Comparación venosa (PW): la IQ ya no se atrasa ni se reinicia en equipos lentos y la medición deja de decir «pocos latidos» por falta de CPU; el HUD y el abanico 3D dejan de rehacer trabajo por cuadro (431)

- Medir y HUD: S y D de la VSH muestran una cifra más cuando la décima las iguala, la línea de color del HUD describe el cuadro en pantalla, los deslizadores rotulan el valor alcanzado y Esc sobre el corte no cancela la herramienta (430)

- Medir: el calibrador de la VCI mide en un solo cuadro; «Capturar» antes del primer latido conserva la captura anterior y pide esperar; la porta con la puerta en otro vaso dice «vaso equivocado» aunque no haya traza (429)

- Herramientas: la release solo se publica desde un commit de main con su CI en verde, y el único job con permiso de escritura no ejecuta código del repositorio ni de npm (428)

- Anatomía s0028: la VCI lleva el radio de referencia hasta z = 5 (el alisado del eje borraba ese nodo y el sano medía 20,5 mm a 1,25 cm de la aurícula); el corte rotula su tubo digestivo con los rótulos de su TAC (427)

- Modo alumno: «Copiar posición» no revela el caso y la posición copiada distingue la persona s0028 del atlas (426)

- Textos: la nota de la trampa PIA sitúa la suprahepática bajo el diafragma, la viñeta del fallo derecho refractario ya no cita una ascitis que la imagen no tiene y las tarjetas portal, intercostal y renal de s0028 describen sus propias poses

- Accesibilidad: el protocolo VExUS se completa con el teclado (Tab hasta la imagen, flechas e Intro mueven y fijan la cruz del calibrador, la puerta PW, la caja de color o la línea M); los atajos y la sonda ya no reaccionan a Ctrl/⌘ ni a campos de texto, y los avisos se anuncian (425)

- Doppler: con corrección angular, el HUD, el mando «Escala», el pie y la regla muestran la misma escala PW (424)

- Interfaz: el texto y las marcas de los lienzos se ven a 12 px CSS o más también en pantallas 2×; en móvil el pie PW se parte sin perder θ ni INV (423)

- Sesión: congelar y cambiar de caso, o reiniciar al paciente, ya no deja medir la VCI sobre la imagen del paciente anterior; el navegador 3D se recupera tras perder su contexto WebGL y el fallo queda registrado (422)

- Imagen: en inspiración profunda o apnea inspiratoria la GPU ya no descarta ramas portales que la CPU y la puerta PW ven (421)

- Fisiología: en FA la sístole sigue al RR previo (ningún latido «adivina» la pausa siguiente), los ventrículos pierden la patada auricular y el pulso arterial entra centrado en la red: los caudales medios ya no cambian solo con la FC (420)

- Medición: la VCI, la PF y las velocidades nunca se redondean a través de un umbral ni muestran «NaN»; la porta grave con el valle en el filtro de pared se informa como «PF ≥ X %» en vez de un «no medible» imposible de resolver (419)

- Mapa de corte s0028: las interlobares del riñón derecho recuperan su identidad arterial o venosa (el índice de vaso ya no se desborda)

- Anatomía s0028: la VCI tiene calibre regular donde se mide; en la imagen mide lo que la fisiología y el sano ya no pasa de 2 cm junto a la aurícula (396)

- Anatomía s0028: sus interlobares van hacia el borde convexo y la ventana renal ofrece una a lo largo del haz; la cadena VExUS da la renal y el grado de la verdad en los ocho casos (395)

- Casos: congestión venosa grave con flujo portal invertido (VExUS 3 con la porta invertida en sístole) (394)

- Interfaz: los casos llevan su nombre descriptivo por defecto; «Paciente A, B…» solo con `?alumno` (393)

- Doppler s0028: sus suprahepáticas fluyen con el área de referencia; la cadena VExUS desde sus ventanas da el grado de la verdad sin plegado a la escala de partida (392)

- Ventanas s0028: la subxifoidea, bajo el xifoides y abanicada hacia la cabeza, enseña la cava entrando en la aurícula derecha (391)

- Imagen s0028: el músculo de la pared se ve más oscuro que la grasa y estriado, y la fascia de Scarpa más tenue que las otras caras (390)

- Anatomía s0028: la vena renal nace en el hilio; desaparece la cuña negra que parecía una pelvis dilatada en mitad del seno (389)

- Ventanas s0028: en la intercostal ninguna costilla cae sobre la suprahepática derecha, que queda entera hasta la cava (388)

- Anatomía s0028: el riñón derecho mide 110 mm de polo a polo (el de su TAC, 91); la ventana renal enseña 99 mm de riñón (387)

- Ventanas s0028: la subcostal portal enseña la porta principal en eje largo sobre la cava, en vez del codo de la bifurcación (386)

- Ventanas s0028: la intrahepática sigue la porta derecha hasta su rama anterior, sin gancho en la unión ni grasa en el borde (385)

- Imagen s0028: el duodeno y el intestino delgado llevan contenido, no líquido negro; el colédoco ya no cruza la luz del duodeno (384)

- Ventanas s0028: la hepatorrenal muestra el riñón entero sin el duodeno al lado y la intercostal, la suprahepática entrando en la cava (383)

- Anatomía s0028: la lista de relaciones del TAC, medida sobre la propia persona s0028 con su herramienta; 21 de 21 filas

- CI: el job principal tiene un tope de 40 minutos en vez de 25; un corredor lento ya no lo cancela en verde (382)

- Ventanas s0028: la subcostal portal muestra la porta como un vaso continuo en codo, no en dos trozos (381)

- Imagen s0028: entre el hígado y el corazón hay una línea fina (diafragma y pericardio) y grasa oscura en vez de una banda blanca (380)

- Imagen s0028: el borde del hígado tiene línea también bajo la grasa preperitoneal; se ve en la hepatorrenal (379)

- Imagen s0028: aparece la línea hepatorrenal; la cápsula hepática se ve donde linda con la grasa perirrenal (378)

- Imagen s0028: la cápsula hepática bajo la pared queda en arco continuo, sin el hombro; pared regularizada a mayor escala (377)

- Imagen s0028: las fascias y el músculo de la pared ya no se cortan; los huecos cerrados de la carta se rellenan como estimación (376)

- Anatomía s0028: el pulmón ya no pisa la cava; su pared posterior queda continua hasta la aurícula, con el diafragma detrás (375)

- Imagen s0028: desaparecen las bandas negras rectas que nacían en la piel en las subcostales; acopla todo elemento que toca la piel (374)

- Imagen s0028: las fascias de la pared pierden los escalones; la carta de pared se alisa al cargarla (373)

- Anatomía s0028: toda la superficie del hígado queda alisada, no solo su cara anterior (372)

- Imagen s0028: la pared sin carta deja de verse a parches; lo no rotulado se dibuja como su grasa (371)

- Imagen s0028: la aorta se distingue de la cava por su pared ecogénica (370)

- Anatomía s0028: el corazón lleva pared libre de miocardio y sus cavidades se distinguen de ella (369)

- Imagen s0028: las vértebras dibujan su cortical como un arco brillante con sombra; la aorta deja de fundirse con ella (368)

- Imagen s0028: el páncreas es algo más ecogénico que el hígado y se distingue de él y de la grasa que lo rodea (367)

- Imagen s0028: la pared se lee por capas, con fascias continuas de lado a lado y el músculo más oscuro que la grasa (366)

- Anatomía s0028: las suprahepáticas se abren en trompeta hacia la cava, sin estrecharse antes de desembocar (365)

- Imagen s0028: el fondo deja de verse en mosaico; lo no rotulado dentro de la cavidad se dibuja como grasa visceral. Techo del paquete de s0028 +16 KiB (364)

- Anatomía s0028: el estómago no lleva burbuja de gas; la cava en eje largo se ve entera, sin el corte de su sombra (363)

- Imagen s0028: la pleura solo refleja como espejo en la base del pulmón; desaparece el duplicado negro de la cava junto al corazón (362)

- Anatomía s0028: borde anterior del hígado lineal y liso, con una sola línea de cápsula y sin franja gris bajo la pared; rumbo de modelo idealizado (361)

- Sonda sobre s0028: la grasa de la pared cede bajo la cara; la pared se ve más fina, la cava y la porta profundas dejan de deformarse (360)

- Ventana hepatorrenal de s0028: riñón bajo el hígado sin la sombra costal en medio; el buscador de poses admite «un órgano visto detrás de otro» con el plano libre (359)

- Anatomía s0028: cinco tributarias suprahepáticas de su TAC, uniones entre venas sin nudo y ramas generadas repartidas entre todas las venas (358)

- Anatomía s0028: el árbol portal es el de su TAC (cuatro ramas de segundo orden y catorce más) y su pared periportal se distingue a cualquier ángulo (357)

- Anatomía s0028: tiene corazón (cuatro cavidades encajadas a su TAC) y la cava en eje largo desemboca en la aurícula derecha (356)

- Imagen s0028: la grasa visceral y perirrenal se distingue del hígado y del riñón; el estómago y el colon llenos dejan de parecer líquido o hígado (355)

- Anatomía s0028: los vasos se dibujan como curvas (hasta 24 tramos por tubo) y ninguna luz atraviesa otra: la mesentérica superior sale de su TAC y deja de cruzar la cava; arteria mesentérica, renal derecha y hepáticas se retrazan (354)

- Anatomía s0028: los ejes de la porta, la cava, la aorta y las suprahepáticas reparten el giro entre sus nodos y dejan de quebrarse en esquinas (353)

- Imagen s0028: la pared se lee por capas (fascia superficial, vaina a los dos lados, músculo estriado, grasa preperitoneal hipoecoica), la cápsula renal es una línea continua y la ventana hepatorrenal muestra el riñón tras el hígado, sin colon delante (352)

- Imagen s0028: la grasa perirrenal y visceral se ve ecogénica (el riñón ya no parece rodeado de líquido), la pleura refleja con la normal del pulmón (sin raya ni cuñas negras junto a la cava) y la ventana de la cava muestra su tramo intrahepático (351).

- Anatomía s0028: los vasos renales van en el marco de su propio riñón; la ventana renal muestra venas y arterias interlobares en Doppler color (350).

- Anatomía s0028: la cava infrahepática y las tres suprahepáticas salen de su TAC; la ventana subcostal muestra la confluencia de la derecha y la media en la cava (349).

- Anatomía s0028: el diafragma deja de ser la cúpula de la otra persona y pasa a ser una lámina bajo la base de su propio pulmón (348).

- Flujo de trabajo: el gancho de push comprueba en proporción a lo que cambia; un push de documentación tarda segundos y no minutos (347).

- Ventanas de s0028: seis poses propias, halladas sobre su anatomía. «Portal» e «intercostal» dejan de caer sobre el pulmón y la hepatorrenal llena el sector (346).

- Pruebas: el primer mapa del Worker se espera en segundos de simulación, no en 30 cuadros; en una GPU nativa eso era medio segundo.

- Anatomía s0028: la aorta, el tronco portal, sus dos ramas y la esplénica salen de las máscaras de la propia persona; la bifurcación portal aparece en el hilio, como en su TAC (345).

- Pruebas: la paridad de la pared de s0028 lleva una cota por backend; en Metal fallaba por el filtro del hardware, no por la regla (344).

- Anatomía s0028: la grasa del TAC llega a todo el abdomen superior; el fondo oscuro alrededor del riñón pasa a ser tejido ecogénico (343).

- Rendimiento: mover la sonda ya no baja la imagen de 60 a 20 cuadros por segundo; va aproximadamente al doble, 37–49 en un M4 (342).

- Anatomía s0028: el riñón deja de ser una mancha homogénea. Corteza, médula y seno salen del propio TAC, en la CPU, el corte y la imagen (341).

- Imagen renal: seno menos compacto, separación medular y seis raíces interlobares conectadas con sus paredes. A0 nativa current conserva la imagen y reduce el coste GPU medido en ocho escenas, sin filtros ni cambios de sonda (339).

- Metal usa la rejilla vascular conservadora: conserva las curvas y paredes con ocho capturas idénticas y reduce el coste GPU medido (decisión338).
- Anatomía: doce trayectos hepáticos y portales se curvan entre sus hitos originales; sus paredes siguen la misma geometría que la luz y el Doppler. Sin filtros ni cambios de sonda (337).

- Imagen: la pared abdominal sale algo menos oscura: +3 dB de compensación nominal en el campo cercano, lo que admite la meta de la grasa. Sigue por debajo de lo real en cuatro de cinco ventanas (306).

- Imagen: el seno renal deja de ser un óvalo liso: es digitado, con los dedos entre las pirámides, y las pirámides se ven algo mayores. En la ventana renal su contorno entra en lo que se mide en riñones reales; en la hepatorrenal apenas cambia (305).

- Clasificación: la frontera del riñón ya no se salta cambios de tejido en el muestreo elevacional de las ventanas renales (305).

- Pruebas: la navegación libre por seis regiones pasa a dos pruebas de tres, con el mismo plazo; agotaba sus 6 minutos con los corredores lentos (304).

- Imagen: la ventana renal deja de tener medio sector negro: el riñón sale con contorno y seno claros, y se conserva el acceso Doppler a las interlobares. Respirando, la puerta cuesta más: hay que pedir apnea (303).

- Pruebas: `registeredComparison` rellena ocho cuadros menos por arranque; `main` agotaba sus 12 minutos con los corredores más lentos. Mismo plazo y mismas aserciones (302).

- Imagen: la cápsula hepática deja de verse como un rosario de cuentas blancas. Era el escalón del vóxel del atlas en la normal; ahora el lóbulo especular usa la normal promediada, y el perfil del eco no cambia. El residuo sin segmentar ya no se trata como grasa (301).

- Imagen: la ventana hepatorrenal muestra el riñón completo en eje largo con el hígado delante, y todo el sector en contacto (300).

- Doppler: velocidades del sano en lo publicado: suprahepáticas S 24 y 23 cm/s (43–51), renal principal 83/33 (144/58), ramas portales 21 y 19 (26 y 25). Preajuste suprahepático ±40 cm/s. La verdad de la vena derecha no depende de esta escala. Una onda en el último 15 % de la banda pide subir la escala (299).

- Auditorías de los materiales acústicos y del Color emulado frente a referencias: sin cambios de producto, con lo que se conserva y lo que queda abierto (298).

- Doppler: las arterias del sano se acercan a lo publicado, con un perfil menos parabólico: interlobar 34/14 cm/s e IR 0,60 (antes 41/20 y 0,52), renal 144 (175) y aorta 100 (57); la hepática común ya alimenta a la propia (297).

- Doppler: las ramas portales de segundo orden ya no van más rápido que su rama madre (24,4 → 14,5 cm/s en las derechas del sano) y no aliasan antes que el tronco (296).
- Doppler PW: el tejido del volumen de muestra se mueve con la derivada del mapa y en el instante de cada pulso; desaparecen las líneas horizontales a múltiplos de 250 Hz con respiración profunda (295).

- Doppler PW: la sangre del volumen de muestra sigue la corriente de su tubo y entra por la cara opuesta; tras respirar y volver a apnea, la vena interlobar se capta sin mover la puerta. Su velocidad sigue el perfil de la sección del instante y la luz que crece o mengua cambia en rampa la identidad de sus dispersores. Respirando, la PF portal ahora responde a la puerta que barre el vaso: la captura se rechaza si la deriva explica más que la tolerancia, si la puerta pierde el vaso o si cambia el reparto entre tronco y ramas, y la selección automática mide el tronco lejos de la bifurcación si el ángulo lo permite; se piden más apneas (294).

- Refracción: fija frente al banco de ondas con la bilis a 37 °C (1524 y 1541 m/s) que la c de la tabla reproduce la sombra del borde de la vesícula y que corregirla sola la deja menos honda; no modifica el render (293).

- Doppler PW: cambiar filtro, ganancia, frecuencia o escala descarta la adquisición incompatible incluso congelado; la captura usa sus ajustes adquiridos y conserva los resultados anteriores identificados (292).

- Referencia acústica: añade adquisición 3D reproducible del espesor de corte, controles de foco/altura y verificación de perfiles desde RF; conserva la referencia 2D y no reajusta el render (291).

- Fidelidad: hace reproducible la dependencia del moteado respecto al recorrido y la cadencia, con controles de retorno y tres contratos pendientes explícitos; no modifica el render (290).

- Pruebas: testigo rápido de adquisición portal con respiración y cambio de escala; detecta una regresión real de renovación PW sin sustituir la matriz exhaustiva (289).

- Referencia PSF: declara el campo 2D realmente utilizado por PyMUST con Y=0, rechaza atribuciones de foco elevacional y conserva los originales y sus anchuras (288).

- Adquisición renal: entrada posterolateral con pared menos oblicua y puertas venosa/arterial en el mismo plano; caja ajustada, sin mover órganos ni ocultar sombras (276).
- Medición portal: distingue sentido dominante de dirección anatómica y solicita confirmarla (277).

- Build: referencias estáticas GLSL sin pérdida recuperan 7,5 KiB sin cambiar programas ni ampliar presupuestos (275).

- Renal: escala inicial ±15 cm/s en Color/PW, filtro bajo y caja propia; explicación del filtro color y del aliasing sin modificar las velocidades (274).

- Adquisición: cambios respiratorios e intervenciones abren una serie sin mezclar señales; historial de mediciones separado y cálculo literal/contextual identificado (273).

- Patrones venosos: fases ausentes/solo S e entradas inválidas dejan de parecer inversión, S+D o normalidad; PF sin contradicción por redondeo y textos docentes que distinguen modelo, contexto y hallazgos (272).

- Laboratorio venoso: presión auricular sincronizada con ECG/PW y cursor común; selector sinusal/FA que conserva el escenario y exportación v2 de parámetros con importación compatible v1 (271).

- Comparación renal: identifica por separado la puerta venosa y el contraste arterial; deja de prometer ambas señales y advierte antes del espectro cuando la adquisición no debe interpretarse como venosa (270).

- Calendario Doppler por intervalos completos: PRF efectiva compartida por señal, escala y captura; controla mesetas de escala y entradas iguales al rótulo redondeado sin modificar imágenes adquiridas; las lecturas diagnósticas esperan su adquisición (269).

- Build: retira ocho registros gráficos Three sin consumidor y conserva los GLSL utilizados; reduce 5.925 bytes JS en la medición candidata, con inventario independiente y guarda de versión (268).

- Ecos cilíndricos: conserva el término mixto de curvatura al girar el eje, con referencia compleja 2D y sin reajustar ganancias; mantiene el contrato diagonal genérico y explicita el alcance a incidencia normal del oráculo (267).
- Pruebas de curvatura: sustituye la comprobación de cadenas GLSL por ejecución WebGL2 frente al fixture independiente, con degeneración y negativo histórico; conserva los cinco controles físicos CPU y los límites numéricos (267).

- Referencia espectral fundamental: separa camino tisular, pérdida fija y receptor con un oráculo offline y muestras complejas trazables; conserva el negativo de convergencia, sin modificar todavía la imagen (266).

- Pruebas venosas tempranas: una ejecución de cada suite en lugar de tres; conserva host, aserciones, plazos, originales y CI completa. Reduce consumo repetido de corredores con el coste de menor detección probabilística de intermitencias (265).

- Calidad renal: la energía arterial opuesta no se atribuye a aliasing del lado venoso; conserva el predominio arterial y los rechazos espectrales simultáneos sin habilitar marcas inválidas (264).

- Doppler PW: incluye el eco del reemplazo sanguíneo en el pulso de cruce, en su posición transportada y sin duplicar advección, fase o rampa; conserva los controles espectrales y la captura renal (264).

- Atlas: conserva exactamente los campos constantes al interpolar distancias y evita atribuir grasa mesentérica por redondeo en un campo saturado; mismos nodos, etiquetas y resolución (263).

- Sonda: un arrastre activo consume el movimiento ignorado durante la congelación y se reanuda sin salto, también con uno o dos dedos; los gestos iniciados congelados siguen ignorados (261).

- Pruebas del corte: sustituye hashes de contorno sensibles a ARM/x86 por geometría histórica con residuo numérico explícito; conserva píxeles exactos y controles de caché y desplazamiento (260).

- Clasificación del corte: reutiliza la distancia vertebral ya calculada y evita consultar el diafragma para tubos que no requieren corrección auricular; misma clasificación completa, sin estado ni aproximaciones nuevos (259).

- Corte: reutiliza la proyección exacta y omite centroides de rótulos ocultos; conserva píxeles, mapas y selección. Retira código sin uso y reduce 374 bytes de JS; menor coste de pintado, sin mejora demostrada del desfase global (258).

- Referencia acústica independiente: adquisición puntual RF/IQ con PyMUST offline, comparación de PSF y control de apertura sobre los mismos originales; diferencias y límites explícitos, sin modificar la imagen (257).
- Continuidad: ronda de quince bloques y evolución justificada de contratos de prueba, conservando negativos y aceptación final.

- Transmisión: reutiliza A0/A1 solo con entradas GPU idénticas; conserva ruido, composición, resolución y cuadros al explorar (256).
- Medición: drena el calentamiento desde un framebuffer válido y restaura READ sin alterar DRAW; evita atribuir trabajo previo al coste medido (255).

- Pared: normales musculares derivadas del campo material; textura de caras continua en el dorso, sin cambiar capas anatómicas (248,252).
- Cine Color: conserva rango y fase de las correlaciones con ganancia alta mediante RG32F; mantiene los 120 cuadros y añade 7,37 MB (254).
- Pruebas: reutiliza los PNG registrados para sus hashes sin repetir lecturas GPU, conservando adquisiciones y plazos (253).
- Doppler: memoria PW separada al cambiar PRF, ganancia Color en unidades de potencia y mezcla compleja por submuestra antes de estimar velocidad (246,247,250).
- Iteración: transporte GLSL sin pérdida, auditorías vinculadas a la fuente/build servido y fase de receptor explícita para comparaciones registradas (243–245).

- Corte: calcula profundidad corporal sin las derivadas descartadas, conservando el campo anatómico exacto; primera pintura p95 26,8 → 25,2 ms en la pareja local, sin mejora del desfase global p95 (242).

- Corte: publica el mapa al recibirlo y atiende la última adquisición, sin repetir ECG/espectro/M por ese mapa; conserva rejilla, física, una petición y plazos (241).

- Iteración: preflight HTTP inmediato, recursos del equipo en las evidencias y lote CPU local acotado con fallback secuencial; conserva inventario, cobertura, aislamiento, plazos y CI completa (233).

- Corte: acelera el descarte vascular observado en el perfil CPU, conservando el cálculo original junto al límite numérico (232).

- Corte: reutiliza direcciones de haz y elimina bucles repetidos de interpolación, conservando los mismos puntos y valores fuente (231).

- Cortical vertebral Atlas: eje y curvatura proceden de su campo fuente, en lugar del cilindro antiguo (230).

- Pared: los planos entre oblicuos se reúnen con sus fascias hacia la espalda, sin cambiar órganos ni espesores (229).

- Entorno: recibo de build y verificación automática de fuente/recursos de la preview antes de abrir Chromium; detecta builds obsoletos sin gastar GPU (227).

- Iteración: reparto actualizado de las 154 E2E con tres CI verificadas, un worker GPU local por defecto y auditoría de costes del proceso, sin reducir casos ni controles (226).

- Banco de pruebas: evita grabación continua adicional durante el barrido con dos vistas; conserva sus capturas explícitas, DOM/fuentes, todos los puntos y los plazos (225).

- Validación sin pérdida de imagen: capturas con transporte compacto, conservando todos los píxeles y los plazos (224).

- Pared hepatorrenal: continuidad bajo el borde hepático para eliminar la cuña de relleno que deformaba la musculatura, con protección de vísceras y huesos en el modelo compartido (222).
- Coherencia ósea CPU/GPU junto a los platillos vertebrales y normales costales; diagnósticos de corte y error de arranque inmediato, con los controles originales de cuadros/GPU (223).

- Entorno: continuidad canónica, diagnóstico Node/Git/dependencias y perfiles locales Metal/SwiftShader con evidencias separadas, sin cambiar el simulador ni los controles de CI (207).

### Corregido

- Pared corporal continua al mover la sonda: geometría y normales compartidas, malla adaptable y regresiones de continuidad (216).

- Doppler Color: degradado y cifras legibles en la esquina, también con PW; cero y ±cm/s conservan la escala de la adquisición congelada (214).

- VExUS LAB: nueva marca e icono; la porta subcostal Atlas se apoya bajo el reborde derecho y muestra su rama derecha más alineada con el haz, con PW adquirido en ambos pacientes y geometría compartida durante el movimiento (213).

- Ventanas: selector compacto por territorio con ocho accesos; añade una porta subcostal anterior real en los tres modelos, conservando el movimiento libre y la lista compartida con 3D (212).

- Doppler: puerta PW y caja de color se arrastran en vivo, juntas en tríplex; elegir otra ventana inicia una nueva adquisición 2D y cancela la medición pendiente (211).

- Interfaz: fondo claro, mandos legibles y examen adaptable desde 320 px; corrige el colapso de la imagen y el desborde móvil, conservando los lienzos y la adquisición al redimensionar (210).

- Sonda: el mando de presión utiliza los límites físicos compartidos, de separación 25 mm a hundimiento 6 mm, sin ofrecer hundimientos que la pose recorta (209).

- Corte anatómico: sigue las nuevas poses adquiridas sin esperar la cadencia de reposo de 8 Hz; conserva una petición en vuelo, la rejilla y el modelo compartido durante el recorrido libre (206).

- Sonda: elimina las paradas de traslación a 40° y al salir de la silueta 3D; permite las tres rotaciones completas, cruza la costura posterior y comparte los extremos del torso con el apoyo y su piel. Conserva los ejes al deslizar y descarta el acoplamiento de elementos orientados hacia fuera (205).

- Arranque con varias vistas: prepara ambos contextos antes de adquirir y limita cada vista a un cuadro GPU en vuelo mediante consultas sin espera; conserva el 3D y su fallback informado (204).

- Lecho renal Atlas: redondea en el campo compartido los extremos artificialmente angulosos del cuadrado lumbar y extrae superficies 3D cerradas con el mismo número de muestras; conserva riñones, grasa perirrenal y psoas (203).

- Atlas renal: corrige el conector venoso esplénico estimado que atravesaba el polo superior izquierdo, conservando riñones y calibres; representación ecográfica y validación clínica pendientes (176, seguimiento).
- Banco de comparación: registra la fase real del receptor mediante renders ordinarios y conserva el reloj; evita atribuir al modelo diferencias de ruido por distinto trabajo previo; distribuye las ventanas y elimina relleno innecesario manteniendo cobertura y plazos (149, seguimiento 2026-10-07).

- Plano anatómico: comparte módulos CPU con la aplicación en el build sin duplicarlos en un bundle del trabajador; conserva estado separado y reduce JavaScript sin ampliar presupuestos (25, seguimiento 2026-10-07).

- Laboratorio venoso: guardar/importar parámetros JSON versionados, con validación de dominio y protección contra lecturas tardías; no se presentan como grabaciones ni réplicas exactas de señales (165).

- Laboratorio venoso: recorrer las guías conserva FC y compliance venosa personalizadas; el reinicio explícito mantiene su restauración completa (164).

- PW: retiene siete segundos para capturar a PRF alta dentro del dominio del equipo, sin modificar la FFT ni el historial habitual y con memoria acotada (163).

- Tests: errores al preparar las simulaciones ya no pueden confundirse con dos limitaciones esperadas; se conservan controles fisiológicos y se elimina cálculo duplicado (162).

- PW: el equipo y el receptor declaran el mismo corte efectivo del filtro de pared a PRF baja, preservando su respuesta física existente (161).

- CI: separa adquisición y presentación del visor en la validación rápida, manteniendo pruebas, límites y tres repeticiones por caso (160).

- Porta: conserva y muestra la variación de PF entre latidos adquiridos; advierte cruces de umbral sin alterar la mediana ni simular certeza sobre latidos no registrados (159).

- PW principal: cambiar PRF ya no muestra el historial ni marcas antiguas bajo una escala de velocidad incompatible, tampoco estando congelado (158).

- Build: recupera 4863 bytes de presupuesto con empaquetado GLSL reversible; conserva todos los shaders y declara el pequeño aumento de tamaño comprimido (157).

- PW: una pausa de adquisición ya no une muestras antiguas y nuevas en la misma FFT; conserva el historial y reinicia filtro/audio al retomar (156).

- CI: recalibración reproducible del reparto E2E con tres runs completos, hashes de evidencia y medianas verificadas; mantiene todos los tests y rechaza resultados con reintentos (155).

- Visor venoso: barrido visible de 3/6 segundos compartido por PW, ECG y respiración, con cursor limitado al intervalo y adquisición/medición intactas (154).

- QA hepática: guardas GPU de moteado y composición antes de las capturas; conserva exactamente pruebas y umbrales, y registra dos propuestas de textura rechazadas (153).

- Visor PW: una ventana ausente afecta solo a su territorio; las otras señales continúan y conservan su adquisición al recuperar o ajustar la fila afectada (152).

- Laboratorio venoso: FC sinusal de 50–120 lpm alimenta el reloj y motor originales; ECG/PW comparten eventos y la progresión conserva la frecuencia basal (151).

- Visor PW: inversión de pantalla independiente por territorio, con marcas, valores y dirección coherentes; conserva adquisición, calidad y fisiología (150).

- QA visual portal: preparación y captura con tiempos fisiológicos fijos, congelación síncrona y metadatos de estado/cuadro; sin prometer identidad de píxeles ante ruido de receptor (149).

- Visor PW: detalle de FFT, paso de velocidad por bin y ventana temporal calculados desde la columna adquirida, con distinción explícita respecto de exactitud clínica (148).

- Validación: barrido hepático de 56 poses en fase exhaustiva, pared física/presentación en suites independientes y cobertura representativa conservada; errores de cálculo no pasan como fallo geométrico esperado (147).

- Transporte GLSL: cuarto banco reversible con selección reproducible; recupera 3139 bytes de margen sin cambiar shaders ni elevar presupuestos (146).

- Visor PW: longitud de puerta de 2/4/6 mm por territorio, aplicada al volumen de muestra y límite de PRF; conserva centros, escalas basales y calidad (145).

- PW virtual: PRF acotada por profundidad y cara distal de la puerta; regla lateral y marcas usan la escala efectiva, con aviso cuando limita la solicitada (144).

- Visor VSH: alternativa de inclinación física +2° para recuperar ventanas sin modificar hemodinámica; pose habitual por defecto y calidad de adquisición conservada (143).

- E2E de regla PW: estabilización fisiológica antes de activar IQ, conservando adquisición real, aserciones, capturas y plazos; evita calcular señal descartada durante la preparación (142).

- Visor PW: una ventana anatómica no disponible se informa y limpia sin degradar el bucle ni mostrar cifras de referencia como mediciones; recuperación tras corregir la adquisición (141).

- Adquisición virtual portal: centro separado de la bifurcación por una longitud de puerta para reducir mezcla de ramas; flujo y espectro sin recortes cosméticos (140).

- Visor venoso móvil: encabezado fijo compacto con caso/pausa/cierre, espacio de desplazamiento ajustado a su altura y controles fuera de la zona cubierta (139).

- CI: cobertura y matrices IQ en paralelo, con veredicto obligatorio que reconcilia commit, hashes y todos los archivos; mismos umbrales, pruebas y plazos (138).

- Visor PW: cambiar escala, filtro o presentación conserva la puerta anatómica; reconstruye el historial con dispersores nuevos y elimina mediciones previas (137).

- Laboratorio: compliance relativa de reservorios venosos esplácnico/periférico mediante la ley volumen-presión, con alcance explícito y casos basales idénticos (136).

- Visor PW: valores opcionales medidos de S/D/A y máximos/mínimos, con signo de pantalla y número de latidos; se ocultan cuando falla la calidad y no dependen de ganancia de imagen (135).

- Reparto E2E recalibrado con tres ejecuciones completas verificadas; mismos tests, ocho corredores y cero reintentos, sin relajar cobertura ni timeouts (134).

- Visor PW: selección explícita de ventana renal venosa o par arterial/venoso para inspección, sin reescalar velocidades y conservando las advertencias de calidad (133).

- Margen del bundle recuperado con un tercer banco de transporte GLSL reversible; conserva programas idénticos y todos los límites de tamaño (132).

- Anotaciones renales: el patrón observado monofásico muestra D/mín sin añadir una onda S independiente; conserva el máximo sistólico numérico y lo identifica como máximo por fase (131).

- Muestreo PW refinado en vasos pequeños respecto al haz, con potencia normalizada y caché exacta de tejido quieto (128). No asigna ondas por diagnóstico ni rellena espectros desde una curva.

- Calibración renal provisional por territorio perfundido (127): 5 % del flujo por interlobar representada, conservando el caudal renal total; verificación de patrones, aliasing y presupuesto Q/A. No es una proporción anatómica humana validada.

- Promedio espectral PW: conserva la rejilla Hz de cada columna y no mezcla escalas, resoluciones FFT ni adquisiciones separadas por saltos del reloj; la captura toma solo el último tramo continuo (125). No supone calibración clínica de las velocidades.

### Añadido

- Corazón y mediastino (85). Por encima del diafragma ya no todo es pulmón: el corazón apoya en el centro tendinoso, con la aurícula derecha recibiendo la VCI por su suelo justo sobre el hiato, el ventrículo derecho delante tras el xifoides, el izquierdo y la aurícula izquierda detrás, miocardio hipoecoico (pared del VD de 4 mm, de la AD de 2), cavidades anecoicas y el pericardio como una línea brillante; alrededor, la grasa del mediastino, que sigue por detrás alrededor de la aorta torácica, y los pulmones a los lados. En la subxifoidea la VCI entra en la aurícula (antes, 0 de 669 muestras de la aurícula a la vista; ahora 296 de 345, a 11 cm) con el diafragma y el pericardio de por medio; en la subcostal la aurícula aparece más allá de la suprahepática media y la VCI se ve entera; al abanicar la epigástrica hacia la cabeza la aorta ya no se pierde. La VCI se estrecha en el hiato del diafragma y se abre en la aurícula (antes, paredes paralelas hasta el borde del espejo del pulmón); dilatada por la congestión, no atraviesa el tabique interauricular ni entra en la aurícula izquierda, que se abre en el ventrículo izquierdo por la mitral. El corte del docente rotula AD, VD, VI y AI, miocardio y mediastino; el 3D dibuja el corazón. El corazón es un esquema estático, igual en todos los casos (limitación `schematic-static-heart`).
- Dos ventanas clásicas más (83). La **transversa epigástrica** («Epigástrico»: bajo el xifoides en la línea media, con el marcador a la derecha del paciente) muestra la vértebra con su sombra al fondo, la aorta redonda justo delante y la VCI oval a su lado con el hígado delante; deslizando la sonda hacia los pies salen de la aorta el tronco celíaco y después la mesentérica superior, y abanicando el haz hacia la cabeza las suprahepáticas se acercan a la VCI. La **suprahepática subcostal** («Subcostal · VSH»: bajo el reborde costal derecho) muestra la suprahepática media en eje largo hasta el tronco común y la VCI, medible con PW a 1–2 cm de la VCI con un ángulo de 40–47°. Las tarjetas del carril se compactan para que las siete dejen sitio al navegador 3D; la tarjeta resaltada es la de la ventana en la que está la sonda también por su giro (una sonda sagital junto a la línea media es la subxifoidea, no la epigástrica, y la sonda girada 180° no está en ninguna); volver a pulsar una tarjeta devuelve también la basculación y la inclinación de la ventana, y la sonda gira por el camino corto; con el teclado, Intro sobre una tarjeta ya lleva la sonda a su ventana (antes la propia tecla cancelaba el deslizamiento); en el 3D el rótulo de la epigástrica ya no pisa al de la subxifoidea. Quedan declarados en las limitaciones que por encima de la cúpula todo es pulmón (la aurícula derecha no se ve desde el abdomen, tampoco desde la subxifoidea, y al abanicar la epigástrica hacia la cabeza se pierde la aorta), la vértebra sin cortical, la aorta que no late en modo B y el «conejo» subxifoideo incompleto (la sonda no bascula más de 40°).
- Cine y modo M (80). Con la imagen congelada se recorren los últimos 6 s de cuadros adquiridos con el deslizador bajo
  la imagen, ← → (Inicio y Fin) o la rueda sobre la imagen: el ECG (y el espectro o la franja M) marca con un cursor el
  cuadro mostrado, la imagen se ve como se vio (con su color, su profundidad y su persistencia) y el calibrador de la
  VCI mide sobre ella; al final del cine está el cuadro congelado, idéntico. Congelada, la sonda no se mueve y el clic
  solo mide. Modo M en la barra, [2D | M | Color | PW] (tecla M): una línea M sobre la imagen, que se coloca con un clic
  o se arrastra, y debajo su franja profundidad × tiempo con los grises de la imagen, al barrido de 25, 50 o 100 mm/s.
  En Medir, «VCI modo M»: dos calibres sobre la franja (diámetro máximo y mínimo) dan el colapso (máx − mín)/máx, que el
  modo docente compara con el diámetro de la VCI del motor. Todo en la GPU, sin lecturas por cuadro: 55 MB para el cine
  y 1 MB para la franja.

- Casos trampa y contexto clínico (82): cuatro casos nuevos con la fisiología de siempre y un confusor de la literatura revisada: presión intraabdominal alta con fallo derecho (VCI de 14–16 mm con la PAD en 13–14 mmHg: un grado 0 falso), insuficiencia tricuspídea grave con la PAD casi normal (S invertida y grado 2 sin congestión), ventilación mecánica con PEEP 10 sin congestión (VCI dilatada y poco variable, grado 1) y cirrosis con fallo derecho (la porta sale leve, 32–35 %, cuando el mismo corazón sin cirrosis da 69–76 %). La pestaña Medir empieza por «Contexto clínico»: la viñeta del caso (lo que el operador sabe: historia, ventilador, presión vesical, ECG) y siete casillas (ERC avanzada o diálisis, cirrosis, fibrilación auricular, sin ECG, ventilación con presión positiva, presión intraabdominal alta, deportista) que el alumno marca. Lo marcado entra en el grado: cada confusor quita solo el hallazgo que puede falsear (la ERC un riñón grave, el deportista una porta grave, la cirrosis la porta y una suprahepática que no esté invertida), que se marca «no fiable» y deja el grado en intervalo; cada confusor avisa con su motivo; una VCI pequeña con la presión intraabdominal alta ya no cierra en grado 0; y el resultado añade la nota de la VCI a ±2 mm del corte y el mVExUS sin riñón. Las casillas empiezan sin marcar y se borran al cambiar de caso. La pestaña Docente muestra el nombre del caso, sus confusores reales, por qué engaña y el grado de la verdad con ese contexto; el alumno solo ve la viñeta, y las explicaciones de las trampas y los confusores reales viajan con la pestaña Docente, que su navegador no descarga. Los tres casos de siempre también tienen viñeta (la FA, con su contexto).

- Aurícula de lazo cerrado e intervenciones docentes (79): la presión media de la aurícula derecha deja de ser un dato fijo del caso y sale del equilibrio entre el retorno venoso (una curva de Guyton sacada de la red venosa) y la curva de Frank–Starling del ventrículo derecho; la forma de onda (a, c, x, v, y y la onda de la insuficiencia tricuspídea) conserva su forma calibrada, con la rigidez de la aurícula y la insuficiencia tricuspídea funcional siguiendo al llenado. Los tres casos no cambian (idénticos bit a bit sin intervenciones). En la pestaña Docente (con `?docente`): bolo de 250 o 500 mL, diurético o ultrafiltración de −500 mL y PEEP 0/5/10/15 cmH₂O (una CPAP si respira solo), en tiempo docente acelerado ×30 para los líquidos, con el estado frente al caso y el tiempo transcurrido; «Reiniciar paciente» vuelve al caso. El sano responde a 500 mL con +18 % de gasto y la VCI pasa de 18 a 24,5 mm (grado 1 con los Doppler normales); la congestión grave, en la meseta, casi no sube el gasto y empeora; −500 mL la llevan de grado 3 a 1 con la suprahepática de S invertida a S < D; la PEEP sube la PAD, reduce el colapso de la VCI y el retorno venoso, y en los congestivos hace la porta más pulsátil. Cada intervención borra las mediciones de la pestaña Medir (el grado del alumno no mezcla el antes y el después). Sin barorreflejo: el gasto cae con la PEEP más que en la clínica.
- Composición espacial (58): la imagen promedia tres miradas intercaladas (0° y ±7° en el elemento, una por cuadro) formadas en la misma rejilla, como los convexos actuales con el preajuste abdominal. Cada mirada ve los mismos dispersores con la fase de su dirección, así que su moteado se decorrela del de las otras según la física del haz, y la media sube la SNR del moteado como √N_eff sin agrandar el grano (no es un filtro de suavizado). El gemelo en CPU predice, en la subxifoidea, la SNR de 2,0 a 2,5–3,1 y la fracción oscura de 0,06 a 0,003–0,012; la sombra de una costilla se acorta ~3 mm y las caras oblicuas brillan en unas miradas y no en otras. Se apaga con el color (la imagen iría a la cadencia del color y las tres miradas cubrirían 0,3–0,7 s) y se conserva con el PW; conmutador «Compuesto» en la pestaña Imagen y «CX» en el HUD. Pendiente de calibrar θ en 6–8° y de medir con GPU (objetivos en `docs/fidelity/README.md`).

- Métricas del contorno de la cápsula hepática, sin cambio de imagen y solo informadas (primer paso de las decisiones 60 y 64): el banco de fidelidad agrupa las caras hasta 80° de incidencia y da, por tramo, el contraste en gris, el CVc (con el que se comparan las referencias reales, porque no depende de la curva de grises del equipo) y σ_L (la variación del nivel a escala de centímetros que hace ver la línea «dibujada»), además de los extremos bruscos de la cápsula (con los cortes por cambio de dueño) y el salto de incidencia entre líneas vecinas. Las pruebas de las dos decisiones quedan escritas y fallan hoy: el contorno del hígado tiene 11 aristas en las cuatro vistas de las capturas, todas donde se cruzan el hígado, la pared y la cúpula, y la cápsula oblicua queda en el suelo del moteado desde ~35° (1,16–1,19 veces el hígado con huecos en el 62–71 % de las líneas).
- Banco de interfaces en el banco de fidelidad: la pared anterior por sistema (VCI, suprahepáticas y porta), la cápsula hepática, el diafragma con la línea pleural y Morison, por tramos de incidencia sobre la normal real de cada cara (gradiente de la nueva `faceSdf`, la misma distancia que decide la clasificación), con cociente, huecos, tramo de hueco más largo, rosario, anchura del eco a −6 dB y pico en dB de envolvente (con la compensación nominal de la atenuación del hígado, para que la cara y su referencia a 3–10 mm estén a la misma escala); en el diafragma, además, la posición de la línea, la costura oscura bajo la pleura y el desfase del espejo de la GPU junto a su suelo con la marcha gruesa de hoy (~1 mm); y la saturación junto a la cúpula, el riñón y la vesícula. `npm run fidelity -- --sweep` agrega cuatro poses más por vista (±6° de basculación e inclinación) y lista por escena los tramos vigilados que no llegan a 10 registros: las suprahepáticas y el diafragma a 0–20° quedan casi vacíos en todas. Una e2e compara por primera vez las normales de la GPU con el gradiente de TS: cúpula, vesícula, el riñón fuera de la escotadura hiliar y casi todo el tubo coinciden (|n·∇| ≥ 0,98); la VCI entera (su sección elíptica aparta la normal 6–10°), las uniones de tubos, la escotadura hiliar y la cápsula hepática (normal por tramos) se apartan y se informan en filas propias; una prueba cuenta las ranuras de uniforms de cada shader de fragmentos (≤ 179 de 224).
- Banco de fidelidad del modo B (`npm run fidelity`, `docs/fidelity/`): textura de la envolvente (SNR, grano frente a la PSF por bandas de profundidad, lóbulo secundario, fracción oscura e índice de grietas) y de la imagen mostrada (gris del hígado, perfil en profundidad, contraste pared/hígado), con GPU real en 2 casos × 4 vistas; y el protocolo de la prueba ciega con referencias de Wikimedia Commons (`npm run fidelity:blind`). La primera prueba ciega dio 21/21 imágenes simuladas reconocidas, nota 2/7 (52).
- Invariantes de la guía §21 sobre la señal de la cadena completa (`invariants.test.ts`): mismo estado y semilla → espectro y medición idénticos bit a bit (y otra semilla, otro espectro); invertir la pantalla y corregir el ángulo no cambian el patrón de una captura real (S y D ×2 exactos a 60°); un vaso que sale de la puerta pierde la señal y la recupera; la inversión del color es solo presentación (51).
- Control de calidad de la captura PW (pestaña Medir): «no medible» con el motivo si no hay flujo fuera del filtro de pared, si el vaso entra y sale de la puerta (algún latido con sangre en < 60 % de sus columnas; en la interlobar se juzga el lado de la vena), si hay pocos latidos, si el flujo se pliega (la sangre toca a la vez los dos bordes de la banda: a PRF baja el pico S del sano plegado se leía como S invertida, «grave») o, en la suprahepática, si la onda no se reproduce entre latidos (S anterógrada en unos e invertida en otros, o D invertida en alguno: otro vaso ocupa la puerta a ratos); esa captura no entra en el grado. Con respiración tranquila la puerta fija daba «grave» en el sano con el visto bueno de la calidad (49). Antes el ruido se clasificaba: la VSH del caso grave en la prueba de la cadena del alumno «acertaba» midiendo ruido (la puerta caía en la confluencia con la VCI dilatada).

### Cambiado

- Análisis PW diferido al armar una medición (93): botón de preparación mientras se descarga, captura síncrona después. Principal −10.121 bytes; total JS −278 bytes, con límites intactos. Privacidad nativa de las pestañas conserva la API pública.

- Vasos orgánicos (90): las suprahepáticas y la porta cortadas de través son óvalos (antes, círculos perfectos) y su
  calibre ondula unos pocos por ciento a lo largo del vaso; una vena distendida por la congestión se redondea. La VCI se
  curva también en el plano coronal y se estrecha con suavidad por debajo de donde se mide (antes, en el flanco, dos
  rectas paralelas de borde a borde), y en la subxifoidea se estrecha hacia caudal al apartarse del plano. La
  suprahepática media se curva y es más tubular (antes, un cono recto), y desde la subcostal el haz la corta a 32° (antes
  40°). El diámetro de la VCI que puede medir el alumno (de 1–2 cm bajo la confluencia de las suprahepáticas a la línea M de
  la subxifoidea), las áreas de la fisiología, `npm run calibrate` y los patrones y grados de la cadena del alumno no
  cambian; el cuadro cuesta ~0,35 ms más.
- Textura del hígado y ruido del receptor (89). El parénquima hepático deja de ser un moteado de granos redondos
  iguales: una pequeña fracción de dispersores más fuertes por debajo de la resolución da destellos sueltos y la
  estadística algo pre-Rayleigh del hígado real (m de Nakagami 0,85 en ventanas de tres pulsos, frente a 0,81 del hígado
  sano a 3,5 MHz), y la densidad de dispersores varía a escala de milímetros (textura sobre la textura), con el gris
  medio del hígado donde estaba. Las tríadas portales tienen un brillo variable, con cola, y más de través al haz que a lo
  largo de él. El ruido del receptor ya no pasa por la PSF lateral: es independiente de una línea a otra y solo se
  correlaciona a lo largo de ella, así que las luces de los vasos se ven con el ruido fino de un equipo y no con
  pinceladas a lo ancho. El estiramiento lateral del moteado hondo es el de la PSF (decisión 84) y no cambia. Las
  guardas del moteado de la e2e y los objetivos de la composición del banco se desplazan con lo que predice el gemelo.
- Costillas opacas y pared con relieve (88): bajo una costilla ya no asoma nada (antes, la pleura y el peritoneo cruzaban
  su sombra como una línea gris, porque el borde fino de la costilla dejaba pasar parte del haz y los lóbulos laterales
  traían la pleura de al lado); la sombra empieza en la cortical, sin el disco gris del hueso, y se estrecha con la
  profundidad como en la física. La costilla es un arco brillante en su cresta (la difusa de la cortical se apaga más
  allá del ángulo crítico, 27°) y cada una tiene su sección. Las capas de la pared ondulan y cambian de espesor a lo
  largo del corte (la grasa ±11 %, los planos del músculo se acercan y se separan, y con un músculo fino se funden): ya no son arcos
  concéntricos y equidistantes. En la intercostal el músculo queda algo más oscuro (la parte del haz que roza las
  costillas en elevación ya no devuelve moteado del hueso).
- Riñón y venas sin primitivas (87): las pirámides son conos oscuros con la base hacia la corteza y la punta en el seno
  (antes, bandas bajo la corteza a las que el cáliz se comía la punta), con los vasos arcuatos en el borde de su base; el
  seno es grasa ecogénica en lóbulos, más brillante y heterogénea que el hígado; la grasa perirrenal y la retroperitoneal
  son más ecogénicas, así que el contorno del riñón se cierra a cualquier incidencia, con la línea de la cápsula encima
  de frente; la cápsula ya no cruza la boca del hilio y la vena renal nace en el borde medial del seno (antes, una columna
  negra desde el centro del seno que cruzaba el contorno); las interlobares se afilan hacia la corteza (antes, tres
  hendiduras negras). En el hígado, las ramas finales de las venas y las madres sin hijas se afilan hasta apagarse en
  lugar de acabar en una tapa redonda. Los patrones y la calidad del Doppler renal no cambian (en el sano, la D se mueve un
  escalón de velocidad).
- Artefactos del líquido (86): detrás de la vesícula aparecen las sombras de borde por refracción, en el eco del haz
  enfocado cuyos rayos desvía la bilis (bordes a −4 dB de media y hasta −9 dB a 2–4 cm de ella, a los lados de la banda
  del refuerzo, sin foco en su centro), contrastadas con un banco de ondas 2D; tras los vasos y la aurícula derecha, que
  la sangre apenas refracta, no se ven (≤ 0,8 dB en los vasos y 1,5 en la aurícula), como en las referencias reales.
  Las sombras costales conservan su núcleo oscuro en profundidad y se abren con el abanico (la penumbra lleva la
  apodización de la emisión). El refuerzo posterior ya salía de la atenuación y no cambia: bajo la VCI en eje largo la
  banda del foco, que la TGC nominal no compensa, se come la mayor parte (+2,3 dB de refuerzo, −1,8 dB de foco en el
  sano), y donde no hay hígado detrás está el pulmón, la vértebra o la grasa retroperitoneal. El color y el PW no
  cambian.
- Ecos de interfaz como en un ecógrafo y no como trazos (65): cada cara refleja con facetas de normal inclinada por un
  campo liso anclado al tejido (unos grados, correlación de 1,5–3 mm), así que la línea brilla de frente con tramos más y
  menos intensos y, al inclinarse, se rompe y se apaga en lugar de seguir como un alambre; la rugosidad fina de las
  facetas que devuelven el eco es la de frente (antes subía con la oblicuidad y dejaba las fascias y la cápsula renal
  brillando a 30–40°), y la energía que quita vuelve como una componente difusa granulosa y casi independiente del
  ángulo. La cápsula hepática, la renal y la cara externa de la grasa perirrenal tienen el lóbulo más estrecho; donde la
  cara interna de la pared tiene grasa detrás (el retroperitoneo de la ventana renal) es solo una fascia, y contra el
  hígado sigue siendo la línea grasa/hígado. Morison vuelve a su rango (2,01–2,13; con la PSF de la decisión 84 estaba
  en 2,19–2,32) y se rompe a 20–40°; la «U» del contorno profundo del riñón y las paredes de la VCI dejan de ser líneas
  uniformes (rosario 0,14–0,28).
- Retroperitoneo (81): el riñón derecho ya no aparece rodeado de asas: lo rodea la grasa retroperitoneal, ecogénica y granulosa, y las asas quedan delante (duodeno, colon). Hay psoas y cuadrado lumbar a los dos lados, hipoecoicos y con estrías finas a lo largo de sus fibras, junto a la columna y contra la pared posterior; se ven en las vistas transversas y más posteriores del flanco. La cápsula del lado cercano del riñón y Morison son una sola línea (antes, dos paralelas a 1–1,6 mm), y entre la VCI y la aorta del flanco hay grasa en lugar de asas.
- Build aún más ligero, tercera etapa: el texto de los shaders se publica sin los espacios ni los saltos de línea que no separan nada (las directivas siguen en su propia línea). El chunk principal baja de 318,0 a 304,6 kB y el JS total de 953,1 a 939,6 kB; el fuente no cambia y una prueba comprueba que cada programa del build tiene los mismos tokens y las mismas directivas que sin la etapa.
- La pestaña Docente (verdad fisiológica, intervenciones y diagnóstico) se descarga la primera vez que se activa el modo
  docente: el alumno no la carga y el chunk principal baja ~7 kB. El JS total del presupuesto del bundle cuenta lo que
  puede descargar un usuario; los ganchos de prueba (`?e2e`) quedan fuera. Una prueba vigila que ningún `import`
  estático vuelva a meter en el chunk principal los módulos diferidos.
- Build aún más ligero: los nombres propios del texto de los shaders (funciones, variables, constantes, macros y structs) se publican con una o dos letras, con el mismo mapa en todos los programas; los uniforms, las entradas y salidas y todo lo que nombra el código JS conservan su nombre. El chunk principal baja de 314,9 a 300,2 kB y el JS total de 997,9 a 983,2 kB; el fuente no cambia y una prueba comprueba que cada programa del build es el original con los nombres cambiados.
- Hígado con tríadas portales (78): el parénquima deja de ser un moteado uniforme. Salen dispersos focos brillantes y trazos cortos, la mayoría con el centro oscuro: las ramas portales finas con su vaina fibrosa, orientadas hacia el hilio y ancladas al tejido (no hierven al mover la sonda).
- Armónica tisular (77): la imagen arranca en armónica tisular (THI, emisión a 1,75 MHz e imagen a 3,5 MHz), como un equipo abdominal moderno. El campo cercano sale más limpio (sin el transitorio del transductor, con la piel y la grasa algo más oscuras), baja la neblina de los lóbulos laterales y de la reverberación de la pared, y hay algo más de ruido en profundidad; el tejido no cambia. Se apaga en Adquirir → Avanzado → «Armónica (THI)», y el HUD lo indica («THI 3,5 MHz»). El color y el PW no cambian.
- Ecos parásitos del modo fundamental (76): las luces de los vasos y de la vesícula ya no son de un negro puro. Los lóbulos laterales del haz, con la aberración de la pared, llevan a su interior una neblina tenue de lo que las rodea, y la parte anterior de la vesícula muestra réplicas débiles de su pared (la reverberación clásica que puede imitar barro). Crecen con la grasa subcutánea; el tejido no cambia.
- Interfaz más simple y esquemática (75): las ventanas VExUS pasan al carril izquierdo como tarjetas con el color de su anillo del 3D y una línea con lo que muestran, resaltada la actual; el navegador 3D lleva sus herramientas en una fila y la ayuda de gestos y teclado detrás de «?»; el corte ocupa menos y se pliega; el espectro solo aparece con el PW (la imagen gana ~160 px de alto); la consola se ordena en secciones plegables con lo avanzado plegado y las explicaciones detrás de ⓘ, e «Imagen» se funde en «Adquirir»; la barra inferior tiene un control segmentado [2D | Color | PW] en el que el tríplex son dos segmentos encendidos.
- El resto del abdomen (74): lo que no es un órgano modelado (asas, mesenterio, grasa retroperitoneal) deja de verse como hígado: aparecen asas intestinales con su pared en capas (serosa y mucosa brillantes, muscular oscura) y contenido líquido o mixto, en grasa mesentérica más brillante y granulosa que el hígado. El riñón, la porta y la VCI del flanco ya no parecen rodeados de hígado.
- VCI menos pulsátil (73): la pared de la VCI es viscoelástica y el latido la mueve la mitad que antes (1,2 mm en el sano y 1,4 mm en la congestión grave, antes 2,9 y 3,5 mm), mientras que la respiración la sigue moviendo igual (colapsabilidad del 24 % en el sano con respiración tranquila, la misma media). Los grados no cambian.
- Hígado (72): el borde inferior es agudo y apoya en la pared, como en un hígado normal (49–57° en el lóbulo derecho y 34–37° junto a la línea media; antes 98–141°, un bloque con las esquinas cuadradas), la cara visceral es cóncava y el hígado lateral baja en el flanco junto al riñón como en la vista de Morison. El borde cruza en diagonal del flanco derecho al lóbulo izquierdo, que se afila hacia la izquierda, y en el epigastrio ya no hay intestino entre la pared y el lóbulo izquierdo. Tamaño de la revisión: 15,7 cm de la cúpula a la punta en la medioclavicular y 9,5 × 6,9 cm el lóbulo izquierdo sobre la aorta; la congestión grave lo agranda a 16–18 cm con los bordes romos. El tronco celíaco, la esplénica y la aorta ya no pasan por dentro del hígado. El 3D del navegador muestra la nueva forma.
- Pulmón anterior (71): con la sonda en un espacio intercostal anterior derecho se ven la línea pleural, las líneas A y el deslizamiento, como en el lateral; antes el pulmón bajo la pared anterior se dibujaba como el espejo del diafragma, sin líneas A.
- Doppler color (70): el color de los vasos deja de verse en bloques de la rejilla: cada punto se estima en su sitio y el ruido y el moteado de la sangre tienen el grano de la celda de resolución (1,5–4 mm), así que el relleno es moteado, con bordes irregulares y huecos ocasionales, y cambia en cada cuadro como en un equipo. Junto a la caja aparece la barra de escala del color con ±Nyquist en cm/s.
- VCI y aorta (69): la VCI deja de ser un tubo recto: sube hacia delante con una curva suave desde el nivel renal y se ensancha en embudo hacia la aurícula, con las suprahepáticas desembocando en su pared; por encima del hígado queda por delante de la aorta (13–26 mm) y a su derecha. La aorta se afila y tiene sus ramas viscerales: el tronco celíaco con la esplénica y la hepática común (la «gaviota» del corte transverso) y la mesentérica superior, con la vena renal izquierda pasando entre ella y la aorta. El tronco portal nace detrás del páncreas y pasa por delante de la VCI (antes nacía dentro de la aorta), y el colédoco va a su derecha.
- Riñón (68): la cápsula es una sola línea que brilla de frente y se apaga en los bordes (antes, una doble línea concéntrica perfecta por una grasa perirrenal de 4 mm constante); la grasa perirrenal es fina contra el hígado (Morison) y gruesa detrás y en los polos, sin línea donde se funde con la grasa retroperitoneal. Las pirámides son conos tenues de tamaños distintos bajo la corteza (antes, rayas oscuras), el seno tiene bordes digitados hacia las papilas, la pelvis está colapsada (sin la barra negra) y las interlobares suben por columnas desiguales hasta la base de las pirámides.
- VCI y aorta (69): la VCI deja de ser un tubo recto: sube hacia delante con una curva suave desde el nivel renal y se ensancha en embudo hacia la aurícula, con las suprahepáticas desembocando en su pared; por encima del hígado queda por delante de la aorta (11–24 mm) y a su derecha. La aorta se afila, apoyada en la cara anterior izquierda de la vértebra, y tiene sus ramas viscerales: el tronco celíaco con la esplénica y la hepática común (la «gaviota» del corte transverso) y la mesentérica superior, con su pulso trifásico de ayunas y la vena renal izquierda pasando entre ella y la aorta. El tronco portal nace detrás del páncreas y pasa por delante de la VCI (antes nacía dentro de la aorta), y el colédoco va a su derecha.
- Riñón (68): la cápsula es una sola línea que brilla de frente y se apaga en los bordes (antes, una doble línea concéntrica perfecta por una grasa perirrenal de 4 mm constante); la grasa perirrenal es fina contra el hígado (Morison) y gruesa detrás y en los polos, en los dos riñones, sin línea donde se funde con la grasa retroperitoneal; Morison tiene una sola línea en todo el contacto con el hígado, también donde la grasa es gruesa. Las pirámides son conos tenues de tamaños distintos con 7 mm de corteza encima (antes, rayas oscuras), el seno tiene bordes digitados hacia las papilas, la pelvis está colapsada (sin la barra negra) y las interlobares suben por columnas desiguales hasta la base de las pirámides.
- Vesícula biliar (67): deja de ser un óvalo geométrico con doble pared y pasa a una pera curvada con el fondo redondeado junto a la pared anterior, el cuerpo, la bolsa de Hartmann que cuelga y el cuello doblado en «S» hacia el cístico (35 mL, ~8 cm), con una sola pared fina de 1,8 mm: la cápsula hepática de la fosa ya no dibuja una segunda línea paralela. La suprahepática media ya no atraviesa la vesícula (antes su primer tramo cruzaba la bilis 34 mm, con flujo en color dentro): nace en el parénquima por encima de la fosa. El cístico sale del cuello y llega al colédoco.
- Build más ligero: el texto de los shaders se publica sin comentarios ni sangría (el fuente no cambia), así que el chunk principal baja de 312,7 a 284,3 kB y el JS total de 988 a 959 kB; los saltos de línea y las directivas se conservan y la e2e prueba los shaders minificados.
- Tríplex (66): al pulsar PW con el color encendido el color sigue en pantalla, como en un ecógrafo real, y la puerta aparece en el centro de la caja si estaba fuera de ella; al mover la puerta fuera de la caja, la caja la acompaña. Volver a pulsar PW deja el color solo y 2D apaga los dos. La imagen se refresca más despacio en tríplex porque el PW intercalado se lleva su parte del tiempo de disparo (con la puerta a 9 cm, un 31 % menos de cuadros); el HUD muestra las líneas del color y del PW.
- La sonda comprime el tejido (63): el tronco era rígido y la cara convexa, apoyada en una piel convexa, solo la tocaba en un punto, así que bajo la huella la piel, las fascias, el peritoneo y la pleura se dibujaban como una cúpula y los bordes quedaban en el aire. Ahora el operador aprieta: la sonda se hunde a lo largo de su eje lo que haga falta para que toda la cara apoye (hasta un tope de presión que crece con la blandura de la pared) y el tejido solo se aparta de ella, sin estirarse a lo largo de las líneas. Bajo las líneas que apoyan, la piel queda en la cara y cada capa de la pared paralela a ella (la cara interna a W … W + 1,75 mm; antes, una cúpula de 18–32 mm), con su normal de frente a cada línea para el eco y la textura; lo hondo se acerca a la sonda como al apretar en un examen (la VCI del flanco, de 127 a 112,5 mm por la línea central). Un solo campo de desplazamiento en `toMaterial`, el mismo en CPU y GPU, que ven la clasificación, el moteado anclado, la transmisión, los ecos, la pleura y la cortina, el Doppler y los gemelos. El acoplamiento de cada línea es el contacto conseguido: donde la cara no consigue la pared paralela con la presión máxima la línea no acopla, con una transición de unas 12 líneas (los bordes de la intercostal más allá de ±21,5°, sobre el tórax lateral curvo, y la punta de la subxifoidea basculada más allá de +18°); el flanco y el renal apoyan enteros; una sonda levantada no acopla ni deforma. La vista intercostal se queda a lo largo del 8.º espacio: la coronal entre dos costillas apoyaría entera pero cruza 3–5 costillas. Pendiente: la comparación visual con GPU.
- Pared torácica y abdominal realista (62): la pared deja de ser tres bandas de moteado uniforme y se ve como en un convexo de 3,5 MHz, una pila de líneas finas brillantes que siguen la curvatura de la sonda: la piel, la fascia de Scarpa dentro de la grasa, la fascia sobre el músculo, los planos entre los músculos del flanco (hacia la línea media se funden con las vainas del recto), la fascia transversalis y el peritoneo, que junto al hígado se ve con su cápsula como una sola línea. La grasa se ve en lóbulos oscuros separados por septos ecogénicos y el músculo hipoecoico con estrías finas casi paralelas a la piel; unas y otras brillan más cuanto más de frente les llega el haz. Las líneas son gris-blancas y con tramos, más tenues que la pleura y la cortical, que siguen siendo lo más brillante de la imagen. Las costillas dan una cortical convexa muy brillante con su sombra, solo por la cara que mira a la sonda (sin anillos), y el cartílago costal es hipoecoico con un contorno tenue. Todo está anclado a la anatomía: no «hierve» al mover la sonda. En el gemelo de la imagen hay 4–7 líneas dentro de la pared (antes ninguna), a +6–14 dB sobre el hígado a incidencia normal y sin saturar, el interior de los lóbulos queda al 47–57 % del gris del hígado, los septos y las estrías 5–10 dB sobre su capa y la cortical a +19 dB sobre el hígado; la línea del peritoneo con la cápsula, 1,82–1,83 veces el hígado (la cápsula sola daba 1,48–1,79); el hígado y el riñón no cambian (0,1–0,6 dB más claros: la grasa preperitoneal atenúa algo menos que el músculo). La vista intercostal de partida va a lo largo del 8.º espacio intercostal en la línea axilar media, sin costillas en el sector y con el Doppler de las suprahepáticas a 35–43°. Bajo la pleura de la cortina pulmonar (61), la neblina copia la pared con sus capas: bandas horizontales tenues con el deslizamiento a la vista entre ellas. El banco de fidelidad mide la pared en cada vista (líneas brillantes con su nivel, saturación y variación a lo largo, lóbulos, septos, estrías y cortical, lejos de las fascias para no contar la falda de sus ecos) y la línea del peritoneo aparte de la cápsula. Una línea que roza el borde de la cortina y llega mucho más hondo al pulmón del receso ve ahí el espejo del diafragma, no la cortina (enmienda de la 61). Pendiente de medir con GPU y del juicio visual frente a las referencias.
- Pleura y cortina pulmonar (61): en la ventana intercostal y el flanco, el pulmón que baja con la inspiración sobre el hígado ya no deja un rectángulo negro con arcos finos. La pleura es la línea más brillante de la imagen (y se apaga hacia los bordes del sector); debajo hay una neblina gris con bandas horizontales —la reverberación de la pared entre la pleura y la sonda— y líneas A a múltiplos de la profundidad de la pleura que se apagan con la profundidad; la neblina junto a la pleura cambia con la respiración mientras la pared de encima queda quieta (el deslizamiento pulmonar), y el borde de la cortina es blando, de ~1 cm, con el hígado viéndose a medias a través de él, y baja con la inspiración. El espejo del diafragma no cambia. En el gemelo de CPU la línea pleural satura a 0–15°, la neblina queda a 0,7 del hígado y el borde mide ~10,5 mm de 10 a 90 %; falta medirlo con GPU (`docs/fidelity/README.md`). Bajo la cortina la imagen es la de una sola mirada: la composición espacial partía cada línea A en tres arcos.
- Rendimiento del modo B sin cambio de imagen: las tablas por tejido de los shaders van de 4 en 4 (la pasada B declara 105 ranuras de uniforms en lugar de 125, y el color 96 en lugar de 156: sitio para la composición espacial y la armónica) y el transitorio del campo cercano deja de calcularse desde 38 mm, donde su nivel es una décima del ruido del receptor al sumarse (en la imagen, tras el enfoque, como mucho una séptima parte: el fondo de ruido sube menos de 0,1 dB). El banco de fidelidad mide ahora el coste del cuadro con el color apagado y encendido, las dos veces en la misma pose: antes, con la caja abierta, la medida apenas dibujaba cuadros porque la cadencia del color los saltaba, y ahora la medida sin forzar el color se niega en vez de dar ≈ 0 ms. Los ganchos de prueba pueden además repetir una pasada dentro del cuadro para atribuir su coste por diferencia, también en Metal, que no separa el tiempo de las pasadas (47); cada repetición va a su propio destino para que una GPU de teselas no la descarte.
- Ecos de interfaz (57): las paredes de las suprahepáticas, la VCI y la porta, la cápsula hepática, el diafragma y la interfaz hepatorrenal (Morison) dan un eco especular continuo, que se suma coherente al moteado en la cara exacta y depende de la incidencia como una superficie lisa: la VSH brilla solo cerca de la perpendicular y la porta, con su vaina de Glisson, también oblicua. En el gemelo de CPU la pared pasa de 1,14–1,16 veces el hígado (lo que daba el moteado solo, con huecos en el 75–79 % de las líneas) a 1,51–1,62, la cápsula a 1,78, el diafragma a 2,16 y Morison a 2,17; el nivel del eco ya no cambia con la profundidad seleccionada ni, en la VCI, con su aplanamiento (el eco se evalúa en la distancia real a la pared, y la curvatura es la local de su sección elíptica: la pared lateral de la VCI aplanada, más curva, brilla algo menos que la anterior), y la VCI que entra en la aurícula derecha no dibuja pared dentro de ella. Cada cara la dibuja un solo tejido, con el salto de impedancia de Fresnel o, si es menor, la capa de colágeno que la separa; K se queda en 55 dB tras medir con GPU (M4): la cápsula pasa de 1,02–1,16 con huecos en el 70–93 % de las líneas a 1,64–1,89 sin huecos, Morison da 1,97–2,18 y la VCI 1,54–1,73 en la congestión y 1,23–1,51 en el sano, más baja que en el gemelo porque está honda y la coherencia de curvatura cae con la profundidad. Las normales de la VCI, la cápsula hepática y el riñón son ahora el gradiente de su distancia (se apartaban hasta 6–10°).
- Moteado por tejido (56): cada tejido es otra población de dispersores, así que su moteado ya no continúa a través de las paredes. El seno renal y la grasa tienen grumos (pocos dispersores dominantes, estadística K) con la misma ecogenicidad media, anclados al medio para que no parpadeen al inclinar la sonda. La heterogeneidad del hígado es continua: antes eran cubos de 6,25 mm con saltos de hasta 4 dB en sus caras.
- Sombras de costillas y columna físicas (54): el hueso atenúa lo que dicen las tablas clínicas (20 dB/cm/MHz efectivos; antes 4,7, y tras una costilla el tejido seguía visible dentro de la sombra) y la sombra del modo B promedia la transmisión sobre el cono de la apertura: es completa junto al hueso, se rellena en profundidad y su borde es una rampa, no un escalón de una línea. La pasada A pasa de ~2,5 millones de clasificaciones por cuadro (cada profundidad remarchaba su rayo) a ~60 000 en cuatro etapas, con la misma transmisión de un solo rayo que la CPU (≤ 0,0001 dB); las profundidades de impacto ya no se interpolan entre líneas. El cuadro entero cuesta 4,6–7,3 ms (antes 12,9–16,3).
- Preajuste abdominal: 70 dB de rango (antes 60) y el hígado a media escala con la ganancia a 0 dB, como en un equipo: mediana 99–103 de gris y desviación 15–16 (antes 141–147 y 22–23, el contraste de un moteado crudo que delataba la imagen en la prueba ciega); la luz vascular baja de 14–37 a 7–24. La prioridad del color se recalibra para bloquear el mismo tejido (el color cubre el 91 % de la sangre de la caja y el 0,07 % del hígado) (53).
- La ganancia de color es en dB (−20 a +24; 0 dB por defecto) sobre una referencia calibrada con GPU real: por defecto la suprahepática se ve desde la ventana intercostal sin una celda de ruido y al máximo el ruido electrónico llena el 64 % de la caja, como en un equipo real. Antes el deslizador (×0,2–×4) no llegaba nunca al ruido (50).
- La técnica del operador para colocar la puerta (`bestGateOnVessel`) evita la confluencia con la VCI (≥ 10 mm) en las venas que desembocan en ella, como pide el protocolo VExUS, y admite un peso de ventana acústica (`acousticWindowWeight`: transmisión real hasta el punto) que usan los ganchos de la e2e: la captura de prueba mide ahora una VSH real en apnea en vez del ruido de una sombra.
- Modo alumno ciego (guía §17): el alumno ve los casos como «Paciente A/B/C» en el selector, el HUD y el panel; el corte ecográfico pierde los rótulos de estructuras y el navegador 3D los vasos (el calibre de la VCI delata la congestión). En producción la casilla «Docente» solo aparece con `?docente` en la dirección; en desarrollo siempre.

### Corregido

- PW: transporte y sensibilidad por pulso, reentrada conservando sobrepaso y movimiento tisular intrapaso, con regresiones físicas de frecuencia y densidad (123). No modifica el modelo hemodinámico ni los criterios de captura.

- Costuras y peine (91). Bajo la sombra de una costilla la textura cambiaba a saltos en costuras verticales que seguían
  hasta el fondo, y la pared de la VCI, 8 cm más abajo, se rompía con bordes verticales: la penumbra de la apertura se
  promediaba con nueve tomas en líneas enteras y los ecos especulares llevaban la transmisión del rayo central en toda
  la profundidad. Ahora la penumbra es la integral exacta de su cono (continua entre líneas y en profundidad) y los
  especulares, la de sus pares en la apertura con lo que las facetas de la cara reparten lo reflejado: bajo la costilla,
  lejos de su borde, se apagan como antes (en las 1–4 líneas de dentro del borde queda su penumbra, hasta 7 dB más que
  con el rayo central) y en profundidad se atenúan como el moteado, sin hueco. En el borde de la subcostal, la
  mirada dirigida dibujaba tras el pulmón el tejido a lo largo de la dirección reflejada de una sola línea y lo estiraba
  en estrías horizontales («peine»); ahora sigue su propio camino reflejado.
- La PF portal que medía el alumno dependía de la escala del PW (94): en el sano (verdad 13–20 %) salía 100 % a ±20 cm/s,
  111–114 % a ±40 (la escala por defecto), 79–95 % a ±60 y 18–24 % a ±80, y en el grave 133 % (verdad 75 %), todo con el
  visto bueno de la calidad: una porta «grave» en un sano. La traza tomaba el semiplano dominante columna a columna y,
  con la banda débil de un vaso profundo, el clutter junto a la línea de base o su imagen hundían Vmín a 0 o por debajo.
  Ahora la porta se lee en su semiplano anterógrado fijo con una envolvente que no cuenta lo simétrico (clutter,
  transitorios del filtro de pared, imagen), los huecos de la señal no son pausas y Vmáx/Vmín son cuantiles robustos de
  la traza: en 168 capturas de los 7 casos a las 4 escalas, con y sin apnea, el 98 % de las aceptadas queda a ≤ 10
  puntos de la verdad de 7 s (antes, el 28 %), todas frente a la de sus latidos, y ninguna es «grave» con la verdad
  normal (antes, 26). La interlobar a ±60–±80 ya
  no lee el clutter del riñón como flujo sistólico (la vena monofásica del grave salía «continua»). Con la escala muy
  baja la captura dice «aliasing: suba la escala» en vez de «no hay flujo»; con el pico de la porta en el Nyquist
  (recortado o plegado al otro lado, que se leía como porta invertida), también; y con el filtro de pared tan alto que el
  valle cae en su banda, «baje el filtro de pared» en vez de una PF menor. Tras «Capturar», el espectro muestra la traza
  automática, los latidos analizados y dónde se leyó cada valor (S/D/A, Vmáx/Vmín o S/D/mín), también congelado y en el
  cine. Una captura con la puerta sobre otro vaso que el de su fila se rechaza: «vaso equivocado, la puerta está en la
  porta». La prueba de la cadena del alumno usaba una copia de la puerta con la transmisión fija en −10 dB y solo la PRF
  máxima; ahora recorre la ruta de la aplicación.
- Las costillas derechas eran cartílago en todo su arco anterolateral y posterior (la regla del cartílago costal suponía el lado izquierdo): la ventana intercostal no veía costillas óseas, ni su cortical ni su sombra. Ahora el cartílago es solo el arco anterior, hasta la línea medioclavicular, y lateral a él la costilla es hueso con cortical brillante y sombra limpia; las costillas 8.ª–10.ª acaban en el reborde costal en lugar de cruzar la línea media, y la ventana subxifoidea queda libre de cartílago. La vista intercostal de partida, que con costillas óseas cruzaba seis sombras, va ahora a lo largo del 8.º espacio intercostal en la línea axilar media (marcador hacia la axila): una costilla asoma en un borde con su sombra, el resto muestra el hígado, las suprahepáticas y la VCI con la respiración tranquila, y la cortina pulmonar baja sobre ellas en inspiración profunda (62).
- La calidad de la captura renal decía «el vaso entra y sale de la puerta» en la congestión grave en apnea cuando la causa era el plegado: a 2600 Hz la onda D roza el Nyquist y deja su ventana sin sangre. Ahora dice aliasing (suba la escala). Además, el latido renal se juzga en su ventana diastólica y debe repetirse igual que los demás latidos (mediana de los otros: con 4 latidos, un reparto 2/2 ya no pasa). Con respiración, la precisión de las capturas aceptadas sube del 70 % al 88 % (49).
- Costura negra entre el diafragma y su imagen especular: el espejo quedaba en el centro de la primera celda gruesa de pulmón, hasta 1,1 mm dentro, y el camino reflejado cruzaba pulmón. Ahora la pasada A lo coloca en el cruce exacto (≤ 0,009 mm), la pleura dibuja su eco allí y las líneas A salen de la pleura exacta (57).
- La guarda de Rayleigh podía medir parches con un vaso entre sus puntos de control: solo miraba 9 muestras de cada parche y la distancia del hígado a su frontera, que no cuenta los tubos, así que tampoco guardaba los 6 mm a los vasos. Ahora usa la máscara del banco de fidelidad (hígado a ≥ 6 mm de cualquier otro tejido en el plano, vasos incluidos, con lo de fuera del sector como otro tejido) y, en cada muestra del parche, además los 6 mm al borde del hígado en 3D que ya exigía. En el sano ningún parche de las vistas de la e2e llegaba a contener un vaso (clasificación en CPU); quedan 215–283 parches de 16 × 8 (antes 319–376), todos lejos de los vasos y del borde del sector.
- El moteado del modo B cambiaba entero al girar la sonda medio grado: la compresión elevacional del campo de dispersores usaba la normal actual del plano y el origen del mundo como pivote, así que girar la sonda cambiaba el medio. Ahora el medio está anclado y no sigue a la sonda. El grano se conserva al abanicar (0,95 con 0,5°) y se renueva cuando el plano atraviesa otro tejido (0,11 con 4°), como en un equipo. Pasados 6° de giro el ancla se renueva con un fundido de 8 cuadros, antes de que la célula elevacional se adelgace (55).
- La arteria y la vena renales compartían el nodo hiliar: el 14–21 % del eje arterial se clasificaba como vena y una puerta PW sobre la arteria del hilio daba el espectro venoso. Ahora la vena va delante de la arteria con los ejes a 9 mm, sin tocarse en todo su recorrido (37).
- En la congestión grave una rama procedural de la suprahepática izquierda cruzaba la fisura umbilical: tenía los dos extremos dentro del hígado y el punto medio 4 mm fuera, y una luz con flujo sustituía al ligamento redondo. Ahora cada rama se comprueba en todo su recorrido con el calibre más dilatado y su pared, lejos de la cápsula y de las fisuras; el grave pasa de 48 a 47 ramas y los otros casos no cambian (34).
- El patrón renal «continuo» exigía un mínimo ≥ 30 % del máximo, y el VExUS lo define por la ausencia de interrupción: un flujo pulsátil que nunca llega a la línea de base salía bifásico, o monofásico si S era pequeña, y entonces subía el grado (S 5, D 20, mín 4 cm/s daba grado 2 con hígado y porta normales). Ahora hay interrupción si el mínimo no supera max(suelo, 10 % del máximo). En la captura, el suelo es el borde de la banda del filtro de pared en Hz: el patrón ya no cambia con la corrección angular. El mínimo es el exacto de la traza (el cuantil robusto escondía pausas reales de 30 ms), pero una columna con sangre en el lado de la vena no puede fijarlo: a 2600 Hz la envolvente se hunde en el pico de la vena y el sano salía bifásico en 12 de 72 capturas (también con la regla vieja). La verdad cuenta solo las pausas de ≥ 20 ms, las que el espectro puede mostrar. Los tres casos no cambian (26).
- Documentación alineada con el código tras la revisión externa: el color no comparte la IQ ni el filtro de pared del PW (solo el campo de velocidades y el signo); la PEEP no tiene efecto hemodinámico; el IR arterial medido es 0,53 (renal) y 0,63 (hepático), igual en los tres casos; el atajo de los planos laterales de elevación no ve los vasos. Limitaciones nuevas: sin bazo ni costillas izquierdas, PEEP, IR fijo y planos laterales; una prueba bloquea que se añada una costilla izquierda sin llevar `rightOnly` al shader.
- Con la respiración, el volumen de muestra llenaba todo el espectro de energía falsa: el peso del haz de cada dispersor cambiaba a escalones cada 8 ticks (el clutter del tejido que se mueve, 40 dB sobre la sangre, se replicaba a múltiplos de PRF/8) y los dispersores de tejido aparecían, desaparecían y cambiaban de identidad (×100 de amplitud) de golpe, con un chasquido de banda ancha cada vez. Además la transmisión hasta la puerta, recalculada cada ~32 ms con la anatomía que respira, cambiaba a saltos (sombras costales) y cada salto era una línea vertical en el espectrograma. Ahora el peso cambia en rampa, el tejido entra y sale en rampa, el cambio de identidad se hace en dos rampas y la transmisión se aplica suavizada: en respiración profunda el suelo del espectro baja de 20–40 dB sobre el ruido a su nivel real y el clutter queda junto a la línea de base (51).
- El color veía menos atenuación que el PW en el mismo punto: convertía la transmisión del modo B a la frecuencia Doppler con un exponente fijo (0,714, como si el modo B fuera a 3,5 MHz) cuando el perfil de la sonda tiene ambas a 2,5 MHz. Ahora usa el cociente del perfil: color y PW coinciden a ±0,8 dB en cuatro ventanas (50).
- La envolvente del espectro se hundía justo en el pico S de una vena grande: el suelo de ruido de cada columna era su mediana y, cuando la sangre llena más de media banda (perfil de 0 a vmax a PRF 2600), la mediana es sangre y el umbral suelo + 12 dB la borraba. La S del sano salía 0–18 cm/s en un latido de cada tres y el patrón oscilaba entre normal y leve. Ahora el suelo de cada columna sale de su percentil 25 más la forma del ruido de la captura (`captureNoiseFloorsDb`), sin depender de la ganancia: S/D 1,74 frente a 1,72 de la verdad a PRF 5000 (49).
- El volumen de muestra PW perdía la sangre tras la primera inspiración y no la recuperaba aunque el vaso siguiera en la puerta (tronco portal con respiración tranquila: 0 % de sangre frente al 95 % real; PF medida 167 % en el sano y 136 % en el grave). La comprobación de salida de la caja y la resiembra usaban dos desplazamientos respiratorios distintos. Ahora PF 20 % y 73 % (verdad 19 % y 63 %).
- El volumen de muestra PW se vaciaba con la puerta quieta, incluso en apnea: al salir de la caja, la sangre reentraba por su recta de corriente pero con la dirección reclasificada en el punto de entrada; en un vaso curvo la recta de vuelta no era la de ida, la población derivaba hacia una esquina de la caja y quedaba atrapada en cuerdas cortas. Sobre la suprahepática del sano los dispersores del centro de la puerta pasaban de 30 a 0 en 10 s y la señal se perdía (la VSH acababa «sin señal» a los ~20 s), con 19 000–30 000 clasificaciones anatómicas por segundo. Ahora la sangre reentra con su identidad y su dirección (órbita cerrada): la medición es estable 26 s y el coste baja a ~4 400 clasificaciones por segundo (48).
- La medición renal elegía el lado de la vena al azar cuando la arteria vecina asomaba débil en la puerta: la regla «el lado de mayor S/D es la arteria» comparaba la vena con una traza arterial plana e intermitente. Ahora la vena es el lado que domina la potencia (≥ 6 dB); si los dos son comparables, decide el predominio sistólico (48).
- El color y el PW mostraban flujo con la sonda separada de la piel (modo B en negro; antipatrón §23 de la guía): la transmisión de la puerta (`app/gateTransmission.ts`) y la pasada de color multiplican ahora por el acoplamiento de su línea, como el modo B. Con la sonda levantada 10 mm: 0 celdas de color y el espectro en el nivel del ruido.
- El espectrograma no avanzaba en el mismo eje temporal que el ECG: cada columna ocupaba `round(dtCol·px/s)` píxeles y, cuando una columna medía menos de un píxel (dpr 1, barrido lento o PRF alta), el espectro corría hasta 5,5× más rápido (2× a 25 mm/s y PRF 2600). Ahora el mapa de bits se desplaza con el tiempo real y cada columna se pinta en su intervalo (`ui/sweep.ts`, compartido con el ECG).

## [0.5.0] — 2026-09-22 — bases estructurales (plan de fases 0–3 tras la evaluación 3,8/7; decisiones 41–47)

### Añadido

- Producto (Fase 3): versión y commit visibles en la barra y en el diagnóstico exportable (versión, navegador, GPU, caso, equipo, fps, tiempo de GPU y últimos errores, sin datos del usuario); release por tag (`.github/workflows/release.yml`) con las notas de esta sección; e2e en paralelo y con la duración de cada prueba en el log de CI.
- Guarda de fidelidad de imagen: la e2e mide la SNR de la envolvente en parénquima hepático (parches 16 × 8 lejos de interfaces) y exige la de Rayleigh (1,6–2,25); detectar intensidad o sumar magnitudes antes del haz la hacen fallar (1,11 y 6,18).
- Grafo de pasadas del renderer (`ultrasound/passGraph.ts`), validado como grafo (orden, escritor único, sin pasadas muertas); tiempo de GPU del cuadro, y por pasada donde el navegador lo separa (en WebKit/Metal cada consulta devuelve el cuadro entero y no se publica por pasada), en la pestaña Docente y en el diagnóstico (47).
- Documentación para incorporar a un equipo: `CLAUDE.md` (invariantes que se rompen fácil), `docs/GLOSSARY.md`, `docs/TESTING.md`, plantilla de decisión en `CONTRIBUTING.md`; afirmaciones obsoletas corregidas y el «Estado» del README atado a la versión. ESLint con reglas tipadas, Dependabot semanal (versiones mayores por separado) y hook de pre-push.
- Cortina pulmonar con líneas A (signo de la cortina) que baja con la inspiración; cápsula y pelvis renales; pirámides discretas con columnas de Bertin (43).
- Segmentos de Couinaud derivados de los planos de las suprahepáticas, la fisura umbilical y el plano portal; hígado 3D translúcido coloreado por segmento con rótulos I–VIII; lámina del ligamento venoso (`LigamentumVenosum`) en el modelo acústico y en el corte (42).

### Cambiado

- Anatomía de una sola fuente (Fase 2): esquema único de uniforms (`anatomy/gpu/sceneUniforms.ts`), del que salen las declaraciones GLSL y la subida desde el renderer (45); la anatomía es dueña de su gemelo GPU (`anatomy/gpu/`) y los órganos viven en módulos con gemelos TS/GLSL del mismo nombre y constantes generadas (`anatomy/organs/`: ligamentos hepáticos, cortina pulmonar, riñón, vesícula e hígado; las funciones solo-GPU se declaran con su motivo); equivalencia volumétrica exacta en 50 000 puntos por caso en la e2e (46).
- Modelo de dominio (Fase 1): `VESSEL_META` sustituye a los `startsWith('ivc')`; registro de casos de una sola fuente; la cadena PW recibe un `AudioSink`; matriz completa de dependencias entre capas; estado del ecógrafo inmutable (`EquipmentController`) que solo cambia por comandos con invariantes físicas (puerta, caja y foco dentro de la imagen, PRF ≤ c/2d); `SimulationSession` y `main.ts` como raíz de composición (450 → 319 líneas) con controladores de UI puros; `TransducerProfile` reúne geometría, haz y frecuencias efectivas.
- Rendimiento: carga inicial 760 → 179 kB de JS (navegador 3D y ganchos de prueba con `import()` dinámico). El cambio de caso ya no recompila nada: el `UltrasoundRenderer` pasa al simulador nuevo con `setScene` y el navegador 3D libera los grupos anteriores tras el primer render con los nuevos (three.js recompilaba 5 de 10 programas). Con SwiftShader, parte síncrona 1 750 → 178 ms y cambio completo ≈ 1,7 → 0,3 s.
- Interfaz hígado–riñón sin hueco (cápsula hepática → grasa de Gerota → cápsula renal); pared periportal proporcional al calibre; pared blanda que conserva el acoplamiento al bascular en el epigastrio; punto de partida renal en eje largo (43).
- Vesícula en pera con base propia, afilamiento fondo→cuello, pared ecogénica de 1,5 mm y fosa; la porción umbilical de la porta izquierda termina bajo la fisura umbilical (receso de Rex) (41). Se retira la limitación `axis-aligned-gallbladder`.
- Pestaña «Adquirir» con los mandos básicos de imagen (profundidad, ganancia, foco); profundidad por defecto 18 cm. Costillas con oblicuidad creciente hacia abajo (`ribTiltMm`), misma ley en el SDF y en el 3D.
- Dependencias: Vitest 5, ESLint 10 (con `@eslint/js` 10 y `globals` 17) y Vite 8 (Rolldown: `codeSplitting.groups` en lugar de `manualChunks`), cada una en su PR. TypeScript 7 queda fuera: `typescript-eslint` exige TypeScript < 6.1.

### Corregido

- El intestino (el «resto» de la clasificación) devolvía una distancia a la frontera fija de 5 mm en TS y GLSL: el gate volumétrico daba por interior un punto pegado al diafragma que float32 clasificaba al otro lado (flaky en CI). Ahora es la distancia a las interfaces que ganan antes.
- La e2e «cambia de caso y el HUD lo refleja» fallaba en CI porque el primer cuadro tras el cambio superaba 15 s (recompilación de shaders propios y de three.js); además, si el HUD no cambia, la prueba informa caso, selector, avisos y errores.
- Pruebas por propiedades (fast-check) sobre todo el dominio de pacientes coherentes: hallaron una VCI colapsada que daba 288 m/s → resistor de Starling (R ∝ 1/A² bajo 8 mm, integración implícita) y lumen residual de 3 mm; dos contraejemplos extremos quedan como `it.fails` de las limitaciones `prescribed-ra-contour` y `no-thoracic-waterfall`. Límites del shader derivados de las constantes con prueba de margen. Cobertura de todos los niveles con umbrales en CI. La e2e de medición exige un valor numérico.
- La medición del alumno (pestaña Medir) confundía picos de ruido con ondas: el caso sano salía «leve» y la FA «grave». Envolvente por percentil de la banda contigua con espectro promediado, extremos robustos, vena interlobar leída en su lado y «S invertida» solo si el retrógrado alcanza el 50 % del pico; prueba de la cadena completa del alumno para los 3 casos y los 3 territorios (44).
- Fallos silenciosos: registro de errores único (`errorLog`, visible en Docente) con manejadores globales; el Worker del corte informa sus errores y se reinicia; el audio se activa de forma transaccional; el cambio de caso es transaccional; el bucle se recupera tras errores repetidos; guardia `NonFiniteStateError` en el motor fisiológico; e2e de pérdida y recuperación del contexto WebGL.
- La equivalencia TS ↔ GLSL solo se comprobaba a mano en la pestaña Docente: ahora la e2e (WebGL real con SwiftShader) compara tejido, vaso y velocidad de la sangre en los 4 puntos de partida de los 3 casos y en 50 000 puntos de todo el tronco.
- El Doppler color usaba caudal constante mientras la CPU (PW, medición) usa velocidad media uniforme por vaso (decisión 6): ahora la GPU usa la misma ley.
- La transmisión hasta la puerta PW cobraba 6 dB en cada paso dentro del hueso; la GPU solo al entrar. Regla única `rayAttenuationDb` con test.
- Fuga de memoria de vídeo: cada redimensionado creaba tres destinos de pantalla sin liberar los anteriores.
- CI no ejecutaba `format:check`; añadidos permisos mínimos y auditoría de dependencias de producción.

## [0.4.0] — 2026-09-22 — fidelidad anatómica y ecográfica (evaluación experta, decisiones 33–40)

### Añadido

- Fisura umbilical con ligamento redondo ecogénico (tejido `LigamentumTeres`) entre los segmentos III y IV, en el SDF compartido TS/GLSL y en el 3D (40).
- Árbol vascular hepático procedural de 3.º–4.º orden (~60 ramas confinadas al hígado) y lista de tubos por cuadro (34).

### Cambiado

- Doppler color por celdas (línea × paquete), coherencia y varianza de Kasai por ensanchamiento espectral (moteado real dentro del vaso) y cadencia física PRF/(líneas·ensemble) + cuadro B rotulada en pantalla (39).
- PSF lateral con número F (`beamModel`: FWHM ≈ 1,4 mm hasta el foco, ≈ 3,5 mm a 16 cm), puerta PW con la misma anchura y ensanchamiento espectral intrínseco por dispersión angular de la apertura (38).
- Riñón en judía con escotadura hiliar, 16 pirámides, corteza hipoecoica e interlobares en abanico (37).
- Proporciones craneocaudales referidas al xifoides (cúpula +55, confluencia +50, hilio −45, reborde −56), tronco AP 21 cm y diafragma en dos hemicúpulas sobre la inserción costal (36).
- Columna con arco posterior y apófisis transversas; costillas sin arco retrovertebral; grandes vasos delante del cuerpo vertebral; rótulo «columna» (35).
- La congestión se ve: calibres basales de suprahepáticas reales, plétora ×1,6, hepatomegalia por `sizeFactor`, avatar 3D con el calibre del caso (33).

## [0.3.0] — 2026-09-22 — saneamiento, equivalencia TS ↔ GLSL, FA y e2e

### Corregido

- Ocultar el «Torso 3D» sacaba el carril de la rejilla (`display:none`) y corría la imagen y la consola de columna: el carril queda en su columna de 0 px (`visibility:hidden`); columnas explícitas y test estático de la disposición.
- El riñón 3D era un elipsoide liso: ahora es la misma judía con escotadura hiliar que corta el haz (marching cubes sobre `kidneyOuterSdf`, `meshFromSdf` compartido con el hígado) con test de malla.
- Los puntos de partida «Subxifoideo» y «Flanco · VCI» no cortaban la VCI (abanicaban en vez de bascular; plano coronal por delante de la vena); ahora cada ventana tiene un test que comprueba lo que promete su texto.
- Una ventana de medida NaN (sin onda A) devolvía el mínimo global como «A» y descartaba el latido (31).
- La medición renal sobrevivía al cambio de caso o a «Borrar» (27).
- El navegador 3D no reconstruía la anatomía al cambiar de caso; el renderizador no liberaba recursos GPU (27).
- `tubeQuery` con sección elíptica prolongaba la cava más allá de su último nodo, en TS y GLSL (27).
- `Beat.rr` era el intervalo anterior, no el siguiente; las ventanas de medida terminaban ~26 ms fuera (27).

### Cambiado

- Geometría del sector en un módulo puro con pruebas; árbol vascular en `anatomy/vesselTree.ts`; `classify` por pasos; `CaseId` tipado (29).
- Consola por pestañas en `src/ui/panel/*` y geometría del navegador 3D en `src/ui/navigator3d/*` (28).
- Prettier, reglas de lint adicionales, CI, plantillas; helpers compartidos (`core/series.ts`,
  Nyquist en `core/units.ts`, constantes TS ↔ GLSL, puntos de partida, límites del equipo) (27).
- `main.ts` cede animación de sonda y atajos a módulos propios; ganchos de depuración solo en desarrollo (27).

### Añadido

- Pruebas de extremo a extremo con Playwright en CI (arranque, render, caso, modos, medición) (32).
- Ritmo de fibrilación auricular (RR irregular, sin P ni A, ondas f) y caso «FA · congestión moderada» (31).
- Comprobación en vivo de la equivalencia TS ↔ GLSL en modo docente: 100 % de acuerdo celda a celda (30).
- 20 pruebas nuevas de nivel rápido con valores cerrados y `npm run test:coverage` (27).

## [0.2.0] — 2026-09-22 — iteración 2

### Añadido

- Riñones implícitos con seno, pirámides, grasa perirrenal, vasos renales e interlobares
  derechos; tejidos renales y pared biliar (24).
- Vía biliar: colédoco, hepáticos, cístico (23).
- Suprahepáticas con tributarias y tronco común; porta con porción umbilical y ramas II–III y
  IV (23).
- Compartimento renal en la red venosa; patrón venoso intrarrenal emergente; medición renal
  observada; VExUS C completo (26).
- Corte ecográfico calculado en un Worker con la anatomía TypeScript (25).
- Textura de datos de escena con esferas envolventes para los tubos (24).
- Rótulos de orientación (cabeza/pies/D/I) en el navegador 3D (22).
- Infraestructura: CI en GitHub Actions, plantillas de PR e issue, guía de contribución.

### Cambiado

- Hígado en cuña con borde inferior agudo, fosa vesicular e impresión renal (23).
- Compensación nominal + TGC con techo de 50 dB, frecuencia efectiva 2,5 MHz, ruido −72 dB,
  ecos de gas escalados por la transmisión (21).
- Navegador 3D en espejo para corregir el marco anatómico levógiro (22).
- Ley de tubo de la VCI desplazada (P₀ 0 mmHg) al añadir el caudal renal (26).

### Eliminado

- Gas intestinal del avatar de referencia (queda como confusor opcional) (23).

## [0.1.0] — 2026-09-21 — iteración 1

### Añadido

- Cadena causal completa: reloj único, fisiología emergente (contorno de AD + red venosa 0D con
  ley de tubo), anatomía implícita compartida TS/GLSL, sonda 6DOF, modo B en WebGL2, color
  emulado, PW con volumen de muestra físico, audio direccional, medición observada y
  clasificación VExUS C (1–11, 19).
- Navegador 3D con three.js, disposición de tres columnas y consola por pestañas (14–17).
- Tests por niveles, test de capas, test de documentación, presupuesto de bundle (20).
