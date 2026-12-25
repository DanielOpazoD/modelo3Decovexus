# Relaciones anatómicas básicas, contra un humano real

Criterio del propietario (decisión 311): el modelo no debe parecerse al promedio, sino mantener las relaciones
habituales de un humano cualquiera. No hacen falta decenas de casos ni percentiles. Basta ver, con uno o dos TAC, que las
relaciones básicas, las posiciones, los bordes, los tamaños generales y las formas se cumplen.

## Cómo se comprueba

1. Se compara el mismo plano físico en el modelo y en el TAC, en cada ventana afectada, más un corte axial, coronal y
   sagital. Las láminas se miran antes de cerrar el bloque.
2. Cada fila de la lista se responde sí o no sobre esa lámina. Los números la apoyan y detectan retrocesos; no son metas
   exactas, porque una cifra de una persona no es una norma.
3. Si una medida no capta lo que se ve, se cambia la medida. La lista crece con lo que encuentre el propietario.
4. Las máscaras del modelo salen de las funciones TS reales. Cada TAC usa un único registro rígido, sin ajustar por órgano.
   El TAC no se traduce a brillo ecográfico. Nada de esto es validación clínica.

Referencia: TotalSegmentator v3.0.0, [CC BY 4.0](https://doi.org/10.5281/zenodo.22688904). `s0028` es la persona de
referencia y `s0440`, el contraste. Los datos no entran en el repositorio.

## Lista, medida el 01-11-2026 sobre `main` 234aa1c

| Relación básica                                                                             | Modelo                                                                        | `s0028` / `s0440`                     | ¿Se cumple?                       |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------- | --------------------------------- |
| Riñón derecho inclinado respecto del eje del cuerpo                                         | 28,2° (antes 9,7° y 31,5°); coronal 16,8° (antes 10,7°), decisiones 329 y 330 | 32,5° / 33,1°; coronal 18° / 23°      | Sí; la coronal, casi (07-11-2026) |
| Riñón derecho alojado bajo el hígado: de centro a centro, en altura                         | 86 mm (antes 106 y 99,5), decisión 330                                        | 79 mm / 73 mm                         | No: mejora parcial (07-11-2026)   |
| Riñón izquierdo bajo el hígado y el bazo: de centro a centro, en altura                     | 68 mm del centro hepático (antes 86), decisión 330                            | 64 mm / 54 mm                         | Sí, cerca de s0028 (07-11-2026)   |
| Riñón izquierdo más alto que el derecho                                                     | 18,6 mm (antes 13,3), decisión 330                                            | 15 mm / 19 mm                         | Sí (07-11-2026)                   |
| Riñón derecho por delante de la vértebra a su altura (centroide renal − vertebral, en AP)   | −3,5 mm (main +7,2; tras la 329, −11,9)                                       | +11 mm / +11 mm                       | No: mejora parcial (07-11-2026)   |
| Riñón con grasa alrededor: músculo profundo a su altura en el plano renal, y detrás         | 12,3 y 10,2 cm²                                                               | 9,7 y 28,6 / 3,5 y 32,7 cm²           | No                                |
| Psoas junto a la columna, separado del riñón por grasa en el plano renal                    | junto a la columna; cede 2 mm a los riñones (330)                             | junto a la columna                    | Sí (07-11-2026)                   |
| Masa paravertebral a cada lado de la columna                                                | 805 cm³ de músculo estimado (818 antes de la 330), decisión 328               | 824 / 699 cm³ (580 / 499 de T11 a L5) | Sí (07-11-2026)                   |
| Contorno hepático lleno frente al riñón y la pared: área / envolvente convexa, renal        | 0,90                                                                          | 0,98 / 1,00                           | No                                |
| Pared que sigue el cuerpo: flecha de la piel a ±70 mm en el plano renal (negativo: cóncava) | −11,7 mm                                                                      | +3,5 / +3,6 mm                        | No                                |
| Espesor de la pared que cambia según la zona                                                | anillo casi uniforme                                                          | variable                              | No                                |
| Colon de tamaño razonable                                                                   | 1.084 cm³                                                                     | 471 / 349 cm³                         | No                                |
| Colon separado del riñón izquierdo                                                          | 1,5 mm                                                                        | 28 / 17 mm                            | No                                |
| Gas digestivo limitado (modelo: tramo z −240 a −40 mm)                                      | 479 cm³                                                                       | 79 / 41 cm³                           | No                                |
| Estómago sobre el páncreas, en altura                                                       | 55 mm                                                                         | 28 / 33 mm                            | No                                |
| Distancia del riñón derecho a la línea media                                                | 58 mm (antes 59 y 67)                                                         | 62 / 60 mm                            | Sí                                |
| Aorta y VCI respecto de la columna, a grandes rasgos                                        | ver `s0028-metrics.json` de la auditoría                                      |                                       | Sí                                |

Las filas marcadas con fecha se revisaron el 07-11-2026 con las decisiones 328, 329 y 330; las
medidas del modelo salen de `retroperitoneumRelations.test.ts`. La posición anteroposterior usa el centroide de la vértebra
a la altura de cada riñón (cuerpo, arco y transversas, como las máscaras de TotalSegmentator), no el de L1: el modelo y los
TAC no tienen el riñón a la misma altura vertebral.

Las medidas con HU son descriptivas y no identifican una fascia ni un músculo concreto. La fase de contraste, la fase
respiratoria y el estado de ayuno de los dos casos no constan, y pueden explicar parte de lo que difiere en colon, gas y
base pulmonar. Médula, corteza y fascias no se pueden contrastar con estas máscaras.

## Lista sobre la persona s0028, medida el 14-11-2026 sobre `main` 6ca0ee3 más las decisiones 385 a 387

La lista de arriba compara el modelo analítico anterior con dos TAC. Esta mide la persona `s0028`, que es la que quedará
tras el corte, contra las máscaras de su propio TAC. `tools/anatomy/s0028-relations-grid.ts` clasifica el modelo en los
mismos vóxeles del TAC (299 × 187 × 220 a 1,5 mm, sin remuestreo) y `tools/anatomy/s0028-relations.py` mide cada fila con
la misma función sobre la máscara del modelo y la del TAC. Una fila se da por cumplida si la relación tiene el mismo sentido
y difiere menos de 5°, 6 mm, 0,15 de fracción, 0,05 de llenado o un 25 % más 20 ml.

| Órgano                        | Modelo (ml) | TAC (ml) | Dice | Entre centroides (mm) |
| ----------------------------- | ----------: | -------: | ---: | --------------------: |
| Hígado                        |      1356,5 |   1345,8 | 0,98 |                  0,70 |
| Riñón derecho                 |       142,2 |    108,3 | 0,85 |                  1,17 |
| Riñón izquierdo               |       122,0 |    108,6 | 0,94 |                  1,16 |
| Bazo                          |        95,1 |     95,3 | 1,00 |                  0,05 |
| Páncreas                      |        73,5 |     76,7 | 0,98 |                  0,83 |
| Estómago                      |       568,8 |    568,8 | 1,00 |                  0,00 |
| Colon                         |       362,0 |    403,7 | 0,95 |                   2,6 |
| Cuerpo (piel)                 |     22367,2 |  22819,3 | 0,99 |                   2,5 |
| Columna T10–L5                |       314,6 |    305,2 | 0,98 |                   4,0 |
| Aorta descendente y abdominal |        53,3 |     52,8 | 0,95 |                  0,70 |
| Cava inferior                 |        72,8 |     69,2 | 0,88 |                   3,1 |
| Pulmones                      |      2133,4 |   2137,3 | 1,00 |                  0,07 |
| Psoas                         |       180,6 |    181,4 | 1,00 |                  0,17 |

| Relación básica                                                                       | Modelo s0028 | TAC s0028 | ¿Se cumple? |
| ------------------------------------------------------------------------------------- | -----------: | --------: | ----------- |
| Inclinación del riñón derecho (°)                                                     |         32,7 |      32,5 | Sí          |
| Inclinación coronal del riñón derecho (°)                                             |         18,6 |      18,0 | Sí          |
| Hígado sobre el riñón derecho, de centro a centro (mm)                                |         79,1 |      78,8 | Sí          |
| Hígado sobre el riñón izquierdo, de centro a centro (mm)                              |         63,7 |      63,4 | Sí          |
| Riñón izquierdo más alto que el derecho (mm)                                          |         15,5 |      15,4 | Sí          |
| Riñón derecho por delante de la vértebra a su altura (mm)                             |         10,6 |      10,3 | Sí          |
| Grasa en los 10 mm que rodean el riñón derecho (fracción)                             |         0,61 |      0,63 | Sí          |
| Psoas a la columna, separación mínima (mm)                                            |          2,1 |       2,1 | Sí          |
| Psoas al riñón derecho, separación mínima (mm)                                        |          2,6 |       2,1 | Sí          |
| Contorno hepático lleno en el corte axial del polo renal superior (área / envolvente) |         0,64 |      0,61 | Sí          |
| Volumen del colon (ml)                                                                |        362,0 |     403,7 | Sí          |
| Colon al riñón izquierdo, separación mínima (mm)                                      |         27,6 |      27,6 | Sí          |
| Gas digestivo (ml)                                                                    |         34,8 |      87,5 | Sí          |
| Estómago sobre el páncreas, de centro a centro (mm)                                   |         27,9 |      28,3 | Sí          |
| Riñón derecho a la línea media vertebral (mm)                                         |         61,6 |      62,6 | Sí          |
| Cava a la derecha de la aorta en el corte renal (mm)                                  |         23,7 |      23,3 | Sí          |
| Aorta respecto de la línea media vertebral (mm, + izquierda)                          |          4,9 |       4,7 | Sí          |
| Masa paravertebral T10–L5 (ml)                                                        |        626,4 |     625,7 | Sí          |
| Grasa bajo la piel en el arco anterior y lateral del corte renal, percentil 10 (mm)   |         27,5 |      25,6 | Sí          |
| Grasa bajo la piel en el arco anterior y lateral del corte renal, mediana (mm)        |         37,2 |      37,2 | Sí          |
| Grasa bajo la piel en el arco anterior y lateral del corte renal, percentil 90 (mm)   |         54,2 |      48,5 | Sí          |

Coincide porque los órganos del modelo son las máscaras de este TAC; la tabla sirve sobre todo para detectar retrocesos. El riñón derecho es la excepción a propósito: desde la decisión 387 mide 110 mm de polo a polo (el del TAC, 91) con el mismo centro y ancho, y por eso su Dice baja a 0,85.
Lo que hay que saber al leerla:

- **Medida ajustada tras la primera pasada**, y por qué: el llenado hepático se mide en el corte del polo renal superior
  del TAC, el mismo en los dos (en el del centro renal el hígado es una punta); el colon del modelo incluye la pared y el gas a menos de 6 mm de su
  contenido, como la máscara del TAC, y el estómago se toma por su dueño (desde la decisión 384 el delgado comparte su tejido); la aorta se compara por debajo de z 30 mm; el gas es una cota (menos
  gas que el TAC cumple); y la grasa bajo la piel se mide en el arco anterior y lateral, de −45° a 225°.
- **No modelado, fuera de las ventanas VExUS:** la pared posterior (en la línea media posterior el modelo tiene 50 mm de
  grasa y el TAC, 2 mm hasta la apófisis espinosa), la aorta ascendente (el modelo dibuja grasa) y las suprarrenales.
- **Regularizado a propósito** (decisión 361): en la línea media anterior el TAC tiene 51,5 mm de grasa hasta el primer
  tejido blando y el modelo, 36,5 mm, porque su pared es continua y no reproduce la línea alba.
- **Diferencias de definición:** el riñón del modelo incluye el seno y la pelvis (120 frente a 108 ml); la cava del modelo
  es un tubo de calibre suavizado (Dice 0,88); el modelo tiene 35 ml de gas digestivo y el TAC, 88.
- El intestino delgado, el duodeno, el corazón y los cartílagos costales del TAC quedan cubiertos por tejido propio del modelo
  en más del 97 % de sus vóxeles. La vesícula del TAC (contraída) queda en un 94 % dentro de la luz de la vesícula en ayunas
  del modelo (decisión 413, tabla siguiente).
- **Reconstrucción posterior a la tabla (478).** El atlas de s0028 ocupa 492,1 ml en su máscara gástrica tras acercar las paredes
  del tramo antral que cruza la portal subcostal. Los 568,8 ml de la tabla corresponden al campo anterior, distendido como en el TAC.

La revisión 480 recupera parte del área de la luz registrada alrededor de la bifurcación. Se compararon cinco cortes
perpendiculares sobre los ejes del TAC. Los radios aumentan 0,5–0,8 mm en el final del tronco portal y el inicio de la derecha.

### Estimado a propósito: tríada portal y vesícula (412, 413 y 479)

El TAC registra la porta y la fosa vesicular. La imagen de la vesícula en ayunas, el colédoco y el trayecto arterial son
aproximaciones sobre esos vecinos (decisión 361). Las cifras de la vesícula se midieron el 16-11-2026.

| Relación básica                                                                 |   Modelo s0028 | Referencia                            | ¿Se cumple?    |
| ------------------------------------------------------------------------------- | -------------: | ------------------------------------- | -------------- |
| Vesícula en ayunas: volumen de la luz (ml)                                      |           21,1 | TAC 4,7 (contraída); en ayunas, 20–50 | Sí, estimada   |
| Vesícula: largo de fondo a cuello (mm)                                          |             58 | en ayunas, 70–100                     | Corta: su fosa |
| Vesícula del TAC dentro de la luz de la del modelo (%)                          |             94 | —                                     | Sí             |
| Vesícula: fondo delante, abajo y afuera del cuello; el cuello mira al hilio     |             sí | disposición habitual                  | Sí             |
| Vesícula: vasos a menos de 1 mm de la cara externa de su pared                  |        ninguno | —                                     | Sí             |
| Vesícula: colon desplazado bajo el fondo (ml)                                   |             13 | el fondo apoya en el ángulo hepático  | Sí, estimado   |
| Tríada subcostal: tramo común con colédoco y arteria a ≤ 1 mm del plano (mm)    |          20–30 | arteria oblicua en el eje largo (479) | Sí, idealizada |
| Tríada: orden en profundidad, colédoco – arteria – porta                        |             sí | eje largo clásico del hilio           | Sí, idealizada |
| Tríada: variación de separación colédoco–arteria en el tramo común (mm)         |          < 1,5 | curso casi paralelo                   | Sí             |
| Tríada: calibre del colédoco y de la hepática propia en el tramo común (mm)     | 5 y cerca de 4 | conducto mayor que la arteria (479)   | Sí, estimada   |
| Tríada: hueco mínimo entre paredes de conducto, arteria, porta y suprahepáticas |       > 0,3 mm | no se tocan                           | Sí             |

Lo que hay que saber: la vesícula es más corta que una en ayunas típica porque su fosa en esta persona está acotada (el colon
a 10–14 mm por debajo, una rama de la suprahepática media a 25 mm por fuera y su tributaria a 20 mm por delante). En un corte
transversal del ligamento la tríada no forma la «cabeza de ratón». La ventana docente muestra tres ejes casi paralelos en un
tramo común más breve que los 44 mm de la decisión 412. Al abanicar, la luz arterial cambia de sección antes que el colédoco.
Lámina histórica, fuera del repositorio: `.cache/revision/laminas-16-11-triada-vesicula.png`. Las pruebas que vigilan estas filas son
`s0028Vessels.test.ts` y `s0028Gallbladder.test.ts`. **Falta la revisión del responsable.** No es validación clínica.

Láminas, fuera del repositorio: `relaciones-axial.png`, `relaciones-coronal.png` y `relaciones-sagital.png` (el mismo corte en
el TAC y en el modelo, con los contornos de las máscaras del TAC sobre los dos). Abiertas y revisadas el 13-11-2026 por
Claude: los órganos caen dentro de sus contornos en los tres cortes. **Falta la revisión del responsable**, que es quien da
la lista por pasada (criterio 1 de «Cómo se comprueba»); el corte sigue siendo decisión suya. No es validación clínica.

## Lista vascular V01–V20, decisión 315

Fuente anatómica: decisión 315.
La revisión R1 de `34a208a` corrige el registro cardíaco a [0,2,−25] mm y el dominio del navegador;
las coordenadas vasculares de `e834533` se conservan. El informe nuevo está en `ivc-atrium/fix-r1/report.md`. El SHA de entrega y los recibos
se fijan en el informe externo `vexus-owner-evidence-20261031/ivc-atrium/report.md`. La primera lista conserva su fecha
y versión histórica; esta tabla incorpora las veinte filas de la propuesta de la auditoría `c577e33`, revisadas aquí.
Las filas ajenas al bloque conservan el juicio y las limitaciones de esa auditoría; no se atribuye una nueva reconstrucción vascular.

Láminas fuera del repositorio, bajo [`ivc-atrium/`](../evidence/INDEX.md#ivc-atrium): `s0028-hitos.png`,
`figures/01-ivc-sagittal.png`, `figures/02-ivc-sagittal-medial.png`, `figures/03-hepatic-confluence.png`,
`ivc-ad-antes-despues.png` y `poses-vecinas.png`. El informe registra cuáles se abrieron y su juicio.
Los datos TAC no entran en el producto. **NM** = no medido/homologado; no significa que la relación esté ausente.

La revisión de V02 (decisión 464) sitúa el estrechamiento retrohepático y la apertura hacia la confluencia en cortes del TAC de
s0028 alineados con el sector B. En el cine pareado, con la misma pose y fase respiratoria, se distinguen esos cambios de
contorno durante el ciclo. El cine longitudinal de Justin Bowra sirve de referencia para observar la silueta de la cava en
movimiento. [The POCUS Atlas](https://www.thepocusatlas.com/normal-cardiac-anatomy)

La decisión 529 adelanta el pedículo portal 6,5 mm respecto del TAC para que la cava dilatada no lo invada (V08): el eje portal queda
unos 25 mm por delante del eje cava en z −80.

Las decisiones 530 a 533 idealizan las suprahepáticas media y derecha, los discos, las cavidades cardíacas y el lóbulo izquierdo del
hígado. Las relaciones de esta lista no cambian: cambia el contorno y cada órgano conserva sus vecinos (el caudado sigue apoyado en la cava).
La fila «Hígado» de la tabla de volúmenes es anterior a la 533. Desde la 539 el hígado se apoya en el diafragma, bajo el corazón, y en la
pared, como en una persona, y desde la 560 su contorno es liso: 1.464 ml. La 537 alisa el contorno del corazón (de 439 a 455 ml).
Desde la 545 las cavidades de s0028 son las de su TAC, con la forma de un corazón sano promedio: VI 78 ml, VD 79, AI 37 y AD 52 en telediástole.

| Relación básica                                                                                       | Modelo                                                                                                                                                                                                                                                 | s0028 / s0440                                                                                                         | ¿Se cumple?                                                                                                     |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| V01. VCI a la derecha de aorta y próxima a la columna                                                 | Se ve a la derecha, por delante del esqueleto; su AP relativa cambia según nivel.                                                                                                                                                                      | Se cumple en ambos; en el axial renal la VCI no está obligatoriamente por delante de la aorta.                        | **Sí**, relación básica. Láminas axiales hepática y renal.                                                      |
| V02. VCI con curso sagital que cambia entre nivel renal, retrohepático y entrada cardíaca             | Excursión AP 11,9 mm (antes 2,7), con los mismos 9 nodos infra; anclas renales y de raíces suprahepáticas conservadas.                                                                                                                                 | s0028 / s0440: 12,8 / 14,0 mm de excursión AP; individuos, no norma.                                                  | **No → Sí**, curso básico revisado en sagital y B Metal (314). No se homologa punto por punto.                  |
| V03. Cruce diafragmático coherente con una entrada cardíaca cercana y protegida por tejidos continuos | Entrada AD refinada a z≈20,35 con techo local≈13,32 (7,03 mm; antes del bloque, unos 44 mm). El corazón completo baja 25 mm y avanza 2 mm (R1; antes 12); el mismo suelo acotado apoya sobre la cúpula registrada, sin agujeros ni corredor de tejido. | Transición cava–región cardíaca junto al techo; diafragma y ostio sin máscaras separadas.                             | **No → Sí**, continuidad accesible en la lámina y en rayos vecinos. Nivel exacto TAC **NM**.                    |
| V04. VCI que desemboca en AD sin tapa ni pared vascular intraluminal                                  | El eje llega a AD con sangre; la pared vascular se suprime dentro de la cavidad, conservando tabiques y heartFloor.                                                                                                                                    | Continuidad cava–corazón visible; máscara heart conjunta.                                                             | **Sí geométrico**; detalle endocárdico TAC **NM**.                                                              |
| V05. AD y unión al alcance de una ventana subcostal a través del hígado                               | Centro y cuatro vecinos ±2°: 8–11 rayos y 27,73–34,73 mm tras R1; B Metal actualizado y límites en el informe externo.                                                                                                                                 | Ambos planos intersectan cava y región cardíaca con hígado delante; no prueban transmisión US.                        | **No → Sí** en las poses revisadas; no implica validación ecográfica humana.                                    |
| V06. Suprahepáticas que desembocan en la cava alta, próximas a su llegada auricular                   | RHV y tronco común siguen en z −14 / −3. La llegada a AD queda a unos 34/23 mm axiales de esas raíces (antes del bloque 57/46), sin moverlas.                                                                                                          | Vasos intrahepáticos próximos a cava; tres ostios individuales sin identificar.                                       | **No aceptada → Sí básico** para proximidad del conjunto sobre lámina. Distancias/ángulos TAC **NM**.           |
| V07. Tres venas hepáticas con direcciones distintas y confluencia coherente                           | M y L comparten tronco común. Ángulos de tangentes terminales R–M 67°, R–L 150°, M–L 120°. Son tangentes 3D en puntos distintos, no ángulos coplanares de un mismo ostio.                                                                              | No hay identidades independientes; crecimiento y Hessiano no producen tres árboles verificables.                      | Topología del modelo **estimada**; correspondencia de los ángulos **NM**. No aprobarla por una suma de ángulos. |
| V08. Porta anterior a VCI en el hilio                                                                 | A Z=−80 el eje portal está ≈17,2 mm por delante del eje cava.                                                                                                                                                                                          | Relación anterior visible en ambos. Clase porta/esplénica conjunta.                                                   | **Sí**, relación básica; distancia exacta homologada **NM**.                                                    |
| V09. Arteria hepática anterior respecto de porta, en el pedículo, sin fusionar las luces              | Trayecto estimado anterior e izquierdo de la porta; arteria separada en el axial.                                                                                                                                                                      | Pequeños vasos realzados, sin etiqueta independiente que confirme todo el trayecto hepático.                          | Modelo **compatible**; comprobación completa contra ambos TAC **NM**.                                           |
| V10. Tronco portal oblicuo que entra en el hilio y se bifurca                                         | El tronco va caudocraneal y anterior; bifurcación definida en [−23,7;16;−50]. En `portalTrunk` el segmento se presenta más transversal que en s0028.                                                                                                   | En s0028 se sigue un tramo oblicuo en esa ventana. s0440 lo corta de otra manera; revisar varios planos.              | **Sí topológico**; forma y plano de adquisición **parciales**, no homologados.                                  |
| V11. Rama portal derecha dirigida al lóbulo derecho, con distribución anterior/posterior              | Presente; ramas a X más negativa.                                                                                                                                                                                                                      | Vasos portales intrahepáticos visibles, con cobertura incompleta de sus ramas en la máscara conjunta.                 | **Sí básico en el modelo**; árbol completo de cada TAC **NM**.                                                  |
| V12. Rama portal izquierda dirigida al lóbulo izquierdo y porción anterior/umbilical                  | Presente, más anterior y a X creciente.                                                                                                                                                                                                                | Segmentos anteriores visibles; la clase fuente no separa rama izquierda de esplénica ni todas las ramas finas.        | **Sí básico en el modelo**; forma completa individual **NM**.                                                   |
| V13. Redes portal y suprahepática distintas, sin anastomosis ficticia                                 | Mínima separación entre ejes de ramas principales muestreadas: 10,4 mm, RHV posterior–PV posterior derecha. No es distancia de pared a pared ni prueba de ausencia de colisión de todas las ramas procedurales.                                        | No puedo calcular separación entre redes sin una máscara hepática venosa fiable.                                      | Separación topológica intencionada **sí**; distancia TAC y ausencia de colisiones de toda la red **NM**.        |
| V14. Aorta a la izquierda de VCI y anterior a columna, siguiendo el soporte vertebral                 | Ambas relaciones visibles; el eje aórtico tiene curvatura AP.                                                                                                                                                                                          | Ambas relaciones visibles en los dos individuos. A −65 mm: VCI ≈24,7/33,1 mm a la derecha de aorta.                   | **Sí** para lateralidad y soporte. No se exige la misma distancia.                                              |
| V15. Arteria renal derecha desde aorta, pasando posterior a VCI                                       | Sus primeros nodos pasan posteriores al eje cava; distal sigue el marco del riñón.                                                                                                                                                                     | Pedículos se ven en la secuencia axial, sin segmentación arterial independiente ni identificación completa de ostios. | **Sí básico en el modelo**; trayecto completo contrastado **NM**.                                               |
| V16. Vena renal derecha corta hacia VCI, anterior a la arteria en el hilio                            | Une el hilio con cava por la derecha y delante del trayecto arterial.                                                                                                                                                                                  | Relación del pedículo compatible en axiales; no hay etiqueta venosa renal separada.                                   | **Compatible**, forma/distancia individual **NM**.                                                              |
| V17. Vena renal izquierda más larga, cruzando por delante de aorta hacia VCI                          | Presente a Z≈−124/−126; se ve un arco muy pronunciado en el axial de −125.                                                                                                                                                                             | No se puede homologar ese arco entero en un corte fijo; el hilio y los vasos cambian de nivel entre personas.         | **Sí básico en el modelo**; fidelidad del arco y holguras **NM**.                                               |
| V18. Vena renal izquierda entre aorta y SMA; arteria renal izquierda hacia hilio izquierdo            | Los nodos conservan el cruce anterior a aorta y posterior al trayecto SMA; arteria distal posterior a vena en hilio.                                                                                                                                   | No hay máscara renal vascular/SMA independiente. No se midió pinza ni holgura milimétrica real.                       | Modelo **compatible**; prueba TAC completa **NM**.                                                              |
| V19. Celíaco anterior a aorta, craneal a SMA, con ramas hacia hígado/bazo                             | Orígenes Z≈−84 y −102, respectivamente; ramas hepática común, gástrica y esplénica existentes.                                                                                                                                                         | El realce y los cortes muestran salidas anteriores; no se trazaron de extremo a extremo con identidad independiente.  | **Sí topológico en el modelo**; geometría exacta contra TAC **NM**.                                             |
| V20. SMA anterior a aorta, descendiendo hacia mesenterio                                              | Presente; mantiene relación con vena renal izquierda, páncreas y duodeno por revisar conjuntamente.                                                                                                                                                    | Estructuras anteriores a aorta en la secuencia; sin máscara separada.                                                 | **Sí básico en el modelo**; trayecto y vecindades completas **NM**.                                             |

## Vecindad cardíaca tras revisión R1 de 314

Criterio previo: intersección cavidad VD–esternón no mayor que la base 7d7776c (0,0005 mL), incluyendo profundidades
menores de 4 mm, sin recortar el ventrículo contra el hueso. La traslación conjunta cambia [0,12,−25] → [0,2,−25].

| Relación                                       | Modelo antes → después R1                                                                                                   | s0028, una persona                                                                                                                      | ¿Se cumple?                                                                    |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| VD separado del esternón en la zona denunciada | Intersección 0,592 → 0 mL en la rejilla 0,5 mm de R1. En z35,5/x17,5: separación AP cavidad 6,40 mm y epicardio VD 1,80 mm. | Contorno cardíaco conjunto separado unos 10,5 mm del esternón a x5–10/z35,5; esternón ausente en x17,5 de ese plano. No hay máscara VD. | **Sí básico** en la zona medida; distancia individual y cavidad VD TAC **NM**. |
| Corazón entero en el navegador                 | Mínimo de malla +9,43 → −3,30 mm; 118 → 0 bordes abiertos. Dominio registrado, misma o mejor resolución espacial.           | No aplica a una malla del producto.                                                                                                     | **Sí**, malla real completa contra SDF; no es reconstrucción humana.           |
| Cuatro cavidades preservadas                   | VI/VD/AD/AI 48,01/44,42/44,63/31,46 mL, mínimos >45/30/25/25 sin cambios.                                                   | Máscara `heart` conjunta; cámaras no homologables.                                                                                      | **Sí** para el contrato del esquema; volúmenes humanos **NM**.                 |

Láminas nuevas: `fix-r1/s0028-vd-esternon.png`, `fix-r1/geometria-r1.png`, `fix-r1/ivc-ad-antes-despues.png`,
`fix-r1/poses-vecinas.png` y los cortes en `fix-r1/figures/`. El informe distingue capturas observadas, pruebas y CI pendiente.
No es validación clínica.

Cierre R1: geometría y pruebas en `12fb54d`, Metal Apple M4 9/9 y controles CPU aprobados; CI completa pendiente.
B antes/después, diez poses vecinas y otras ventanas regenerados y abiertos. JS 1.002.298 B / 1.070.080 B.
El epicardio VD queda fuera del esternón en la rejilla R1 (distancia mínima del campo 1,487 mm); el pericardio conserva
una tangencia numérica de −0,0127 mm, menor que la de la base. No se convierte en tolerancia ni se borra de la evidencia.
