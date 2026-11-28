# Revisión iterativa de adquisiciones

## Ciclo de revisión visual

1. **Elegir un defecto visible.** Priorizar lo que oculta un hito, crea una estructura engañosa o dificulta una
   maniobra de VExUS. Anotar la ventana, el efecto que ve el alumno y una predicción que permita refutar la causa.
2. **Fijar el material de comparación.** Elegir ejemplos por ventana y modo. Conservar escala, sonda, equipo y
   ajustes si constan. Reservar pacientes y sesiones completos antes de probar cambios. Usar el TAC de s0028
   en el plano de la sonda para resolver dudas de geometría y el cine ecográfico para juzgar la apariencia y su movimiento.
3. **Emparejar la adquisición virtual.** Tomar una lámina desde la tarjeta y otra con el instante fisiológico
   fijado. Para comparar modelos, emparejar paciente, semilla, pose, respiración, profundidad, ganancia, armónica y
   composición. Si se corrige la pose, emparejar los demás ajustes y comparar cada corte con su plano en el TAC.
4. **Corregir un mecanismo.** Probar primero desplazamiento, giro o contacto si la sombra se mueve con la sonda.
   Si persiste, localizarla en anatomía, transmisión, haz o procesamiento. Conservar un control que reproduzca el
   defecto anterior. Antes de ajustar textura o moteado se aplica la revisión humana que exige [REGLAS.md](../REGLAS.md).
5. **Mirar antes de decidir.** Revisar A/B con el mismo encuadre, después cine, poses vecinas y dos estados
   respiratorios. Registrar qué hitos aparecen, cuáles confunden y cómo se relacionan. Medir solo el observable
   que discrimina la causa, como luz continua, zona bajo sombra o refuerzo posterior. Comparar grises a profundidad
   equivalente. La resolución y el ruido de la señal lineal se contrastan con fantomas y metadatos calibrados.
6. **Cerrar o descartar.** Si gana el cambio, conservar una lámina y la cifra clave, ejecutar las pruebas del área
   y comprobar el coste en el bucle real. Dejar una línea con la causa cuando falle. La revisión ciega de clips
   reservados se hace con ecografistas, alternando el orden y registrando la respuesta por evaluador y caso.
   Complementa la revisión de adquisición libre del [protocolo humano](human-validation.md).

### Referencias y repositorios de trabajo

| Pregunta                           | Fuente                                                                                                                                                                                                                                                   | Uso en una ronda                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| ¿Qué anatomía atraviesa el haz?    | [TAC TotalSegmentator v3.0.0, s0028](https://doi.org/10.5281/zenodo.22688904)                                                                                                                                                                            | Cortes del mismo plano y máscaras fuente.                        |
| ¿Cómo se obtiene la esplenorrenal? | [Manual de ecografía MSF, §10.3](https://medicalguidelines.msf.org/sites/default/files/2023-07/MSF%20International%20Ultrasound%20manual%20Guideline%2020181004%20EN.pdf) y [cine normal de Justin Bowra](https://www.thepocusatlas.com/trauma-teaching) | Posición intercostal, sombras al abanicar y relación bazo–riñón. |
| ¿Cómo cambia entre ecógrafos?      | [Clinical Ultrasound Image Repository, MONAI](https://registry.opendata.aws/clinical-ultrasound-image-data/)                                                                                                                                             | DICOM abdominales y contraste entre adquisiciones.               |
| ¿Cómo se ve el Doppler de VExUS?   | [Beaubien-Souligny et al., fig. 5](https://link.springer.com/article/10.1186/s13089-020-00163-w/figures/5)                                                                                                                                               | Ejemplos originales de las tres ondas venosas adquiridas.        |

En el piloto se leyó la escala de 30 imágenes DICOM en modo B de dos estudios, uno Philips y otro GE.
La escala intraimagen fue de 0,218 a 0,354 mm/píxel según la
[calibración regional DICOM](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_C.8.5.5.html).
Son referencias de desarrollo para grises mostrados y relaciones anatómicas. Los archivos de referencia se guardan
fuera de Git con su licencia y procedencia. El [contrato externo](external-evidence.md) recoge los datos requeridos
cuando se quiere contrastar un observable físico.

### Adquisición breve de s0028

En cada checkout, compilar y servir su build. Estas dos órdenes recogen una adquisición real desde la tarjeta y
un cuadro con el reloj fijado. Se ejecutan con el mismo caso y perfil en base y candidata, en directorios de salida
distintos. El protocolo estático toma los mandos de arranque y el de interacción aplica los de la tarjeta.

```sh
npm run fidelity:audit -- --url http://localhost:6609 --out /tmp/vexus-ui --anatomy s0028 --views splenorenal --cases normal-adult --protocol ui
npm run fidelity:audit -- --url http://localhost:6609 --out /tmp/vexus-par --anatomy s0028 --views splenorenal --cases normal-adult --protocol static --time 30
```

## Contrato previo: banco de nueve ventanas

**Defecto y aprendizaje.** El banco histórico evalúa cuatro presets y no declara
atlas/legacy. La auditoría del 07-10-2026 capturó inicialmente una VSH antes de
terminar la animación; además, los ajustes portales se heredaban en otras ventanas.
Una comparación así puede atribuir al modelo un error del instrumento.

**Mecanismo y dominio.** Extender las herramientas de revisión, conservando el
render real. Usar el registro `startPointsFor`, una página nueva por adquisición
y estado del cuadro presentado. Dominio inicial: adulto normal/congestivo,
nueve ventanas, atlas o legacy explícitos. No valida una población humana.

**Predicción.** Cada PNG se vincula a versión/árbol, hashes de geometría, caso,
semilla, pose, marco presentado, compresión, instante y ajustes. El protocolo UI
espera el objetivo real del preset y conserva el reloj; el estático controla
instante e historia con `comparisonState`. No se comparan ambos como equivalentes.

**Invariantes y confusores.** No cambia anatomía, señal, controles ni presupuesto.
El navegador y la GPU se identifican. Una imagen de cine antiguo con una pose o
configuración actual diferente no representa una adquisición reproducible.
Los errores y capturas fallidas se conservan; una repetición es otra ejecución.

**Refutación.** Rechazar estado incompleto, tiempos inconsistentes, marco distinto
del presentado, color activo en captura B, atlas incorrecto o datos fuente que
cambien durante la sesión. Una imagen que pase estos controles aún puede ser
anatómica o ecográficamente incorrecta.

**Aceptación.** Capturas reales de las nueve ventanas con manifiestos completos;
controles discriminantes de identidad; inspección visual por ventana y vecinos.
Falta referencia clínica reservada y evaluación externa real. Cada hallazgo se
registra abierto/reprobado/aceptado y se vincula a su captura y versión.

## Uso

```sh
npm run fidelity:audit -- --url http://127.0.0.1:3012 --out /tmp/vexus-review --anatomy atlas --protocol ui
npm run fidelity:audit -- --url http://127.0.0.1:3012 --out /tmp/vexus-static --anatomy atlas --protocol static --time 30
```

El protocolo UI recorre tarjetas y congela con el botón real. El estático
reinicia explícitamente la historia para comparación de señal; no demuestra
fluidez de exploración. `--views portal,subcostal` y `--cases normal-adult`
permiten iteraciones focalizadas; la salida declara el subconjunto utilizado.
Los archivos de evidencia se guardan fuera del repositorio. Cada sidecar marca
solo `acquisition-state-verified` y enlaza su `manifest.json` por `runId`. El
manifiesto permanece `pending` durante el trabajo, pasa a `verified` tras
comprobar también los recursos HTTP finales y ausencia de fallos, o queda
`rejected`. Un sidecar aislado no acredita el cierre de una corrida.
La URL exacta de entrada, incluidos ruta y parámetros, debe servir el mismo
HTML que `index.html` en el recibo del build. Se comprueba antes del navegador,
en la respuesta realmente navegada y al cerrar; se rechazan redirecciones.
Una ruta alternativa solo es admisible si conserva esos bytes.

El contrato por ventana continúa en `docs/anatomy/vexus-window-acceptance.md`.
Las notas internas y los tests no sustituyen reconocimiento/adquisición por
ultrasonografistas ni validación educativa.

## Referencia externa y siguiente secuencia

El usuario acepta continuar con el convexo **genérico de 3,5 MHz**, no con una
calibración comercial. [Admisión de evidencia](external-evidence.md) verifica
procedencia, archivos y separación entre desarrollo y reservado. Un informe
admitido no prueba fidelidad; datos sintéticos o referencias ya usadas para
ajustar nunca se convierten en una evaluación independiente.

Prioridades aceptadas y condición de cierre:

1. Respuesta estacionaria Color/PW y contexto ventilatorio: decisiones 234/236;
   aceptar con negativos discriminantes, GPU y CI del head final. Persisten las
   diferencias de estimador y transitorios, y el reparto tríplex declarado.
2. Reposición PW: reproducida la pérdida de peso renal frente a siembra nueva;
   rotación aislada y clasificación en una posición de referencia distinta de
   la que emite IQ son rechazadas. Exigir densidad, trayectoria anatómica,
   velocidad coherente, potencia, audio/espectro sin impulsos y las capturas
   renales existentes; no cerrar con un fantoma sin flujo.
3. Referencia acústica independiente: PSF/flujo lineal con Field II o SIMUS y
   fantomas heterogéneos seleccionados con k-Wave, offline. Registrar versión,
   ajustes, unidades, ROI, archivos y límites; reservar datos antes de ajustar.
   El banco gaussiano interno y su gemelo no sustituyen ese contraste.
4. Pared hepatorrenal regional: comparar el SHA actual y poses intermedias con
   referencia anatómica independiente. Solo entonces cambiar geometría
   compartida, conservando paridad TS/GLSL y ambos pacientes. No borrar grasa
   humana ni añadir textura para ocultar un límite geométrico.
5. Evaluación educativa: separar política de feedback del modo docente. Un
   intento debe conservar captura original y aplazar todos los juicios hasta
   finalizar, incluidos DOM, anuncios, contadores y marcas. Mantener enseñanza
   actual y no inventar una rúbrica ni notas.
6. Validación humana: evaluadores clínicos e ingeniería independientes, clips
   reservados y tareas de adquisición, discriminación experto/novato y estudio
   de transferencia. Usar [protocolo humano](human-validation.md); las rondas
   históricas de agentes sirven a desarrollo y no acreditan resultados humanos.

Estas son condiciones de trabajo, no una declaración de cierre de los seis
bloques. Las limitaciones se conservan hasta disponer de evidencia suficiente.
