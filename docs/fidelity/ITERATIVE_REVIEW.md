# Revisión iterativa de adquisiciones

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

## Circuito de cada corrección

1. Registrar defecto observable y consecuencias docentes.
2. Reproducirlo en captura y cine, con estado y fuente conservados.
3. Localizar anatomía/contacto, haz, señal, procesamiento o medición.
4. Cambiar un mecanismo; usar referencia independiente y un control que falle
   con la versión anterior cuando corresponda.
5. Repetir igual estado y explorar poses vecinas, respiración y casos.
6. Revisar apariencia, magnitudes y costes; conservar resultados negativos.
7. Integrar solo con los controles vigentes y CI del SHA exacto. Actualizar
   decisiones y límites; preparar revisión externa desde el inicio.

El contrato por ventana continúa en `docs/anatomy/vexus-window-acceptance.md`.
Las notas internas y los tests no sustituyen reconocimiento/adquisición por
ultrasonografistas ni validación educativa.

## Barrido reproducible de la hepatorrenal de s0028

En la primera ronda de un defecto ligado a movimiento, compila y sirve base y candidata. El mismo comando repite la maniobra
en ambas con la pose de la tarjeta en la candidata. Revisa `comparacion.png`, localiza dónde aparece el defecto y prueba la causa
en ese plano antes de ejecutar la batería amplia. Anota la comparación que decide el cambio.

```sh
tools/workspace/turno.sh node --import tsx tools/fidelity/hepatorenalSweep.ts --base-url http://127.0.0.1:6601 --url http://127.0.0.1:6600 --out /tmp/vexus-pareado
```

La lámina toma inicio, máxima inspiración y el abanico posterior hacia el lado opuesto. El emparejado comprueba reloj, pose y
mandos. El marco de contacto y la excursión resultante se observan en cada versión. Si el cambio es la pose de la tarjeta, ejecuta
cada build con su pose de partida y compara las figuras por fase y mandos.

Con el build de producción servido en una preview local, la herramienta reproduce un ciclo de respiración profunda en el
adulto sano con dos abanicos de ±5°. Guarda diez cuadros de modo B, su corte de tejidos consultado en la GPU en el mismo
plano y un `barrido.json` con la pose efectiva, el reloj y los ajustes. Se inspira en la inspección sincronizada por episodios
de [3D World Simulator](https://github.com/jwang771/3d-world-simulator/blob/e17a08a20ce91561cfac6052410301c48a7a5456/docs/guide.md#step-3-calibrate-and-inspect-in-the-browser).

```sh
tools/workspace/turno.sh node --import tsx tools/fidelity/hepatorenalSweep.ts --url http://127.0.0.1:6600 --out /tmp/vexus-barrido
```

La pose de referencia es la de la tarjeta. Para aislar un cambio de anatomía entre dos builds, pasa a ambos el mismo
`--pose` con un JSON que contenga `z` y `lift` en mm y `phi`, `yaw`, `rock` y `tilt` en radianes. Se puede extraer la pose de una
captura previa con `jq .pose /tmp/vexus-barrido/barrido.json`. Compara los mismos índices y revisa juntos el contorno, el seno
y la sombra. El mapa contiene etiquetas del modelo. La consulta síncrona del banco está fuera del bucle de la aplicación.

En la aplicación, congela una exploración, selecciona un cuadro y pulsa **Marcar A**. Recorre el cine hasta otro plano y alterna
con **Ver A** y **Ver B**. El corte y el cursor de las tiras usan el cuadro que se presenta. Las marcas pertenecen a ese cine.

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
