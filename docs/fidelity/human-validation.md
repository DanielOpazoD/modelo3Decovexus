# Piloto formativo de VExUS Sim

**Preparado, sin participantes ni resultados.** ¿Detecta el alumno una medida dudosa y sabe
recuperar la señal? ¿Qué rasgos de la imagen dificultan esa tarea a los expertos?

Copiar la [ficha de observación y rúbrica](ficha-piloto.md) antes de cada sesión. Las frases del guion entre
comillas se leen en voz alta. Las cifras de este plan son propuestas locales para detectar
problemas. Actividad docente sin validación clínica ni certificación de competencia.

## Preparación y citas pendientes

| Sesión prevista                             | Responsables por confirmar                                                                | Cita       |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------- |
| Ensayo de equipo, casos y material          | Instructor y responsable de los originales                                                | Pendiente  |
| Seis sesiones individuales de principiantes | Instructor y observador de la técnica                                                     | Pendientes |
| Lecturas independientes                     | Tres ecografistas con experiencia en VExUS y un especialista en ingeniería de ultrasonido | Pendientes |
| Revisión de incidencias                     | Referente clínico y responsable de desarrollo                                             | Pendiente  |

- **Antes de convocar**, definir la finalidad, obtener los permisos del centro y la revisión ética cuando corresponda. Acordar quién custodiará los datos, con qué acceso y hasta cuándo. Obtener consentimiento voluntario antes de la sesión y permitir retirarse. Usar códigos y guardar las fichas fuera del repositorio. No introducir datos de pacientes en el simulador. Toda grabación de personas requiere permiso específico.
- **Fijar antes de observar** la versión, el commit y el árbol de código, el perfil convexo genérico de 3,5 MHz, el guion, los estímulos, el orden y los criterios siguientes. Anotar experiencia previa y conflictos de interés. Los cinco juicios históricos de agentes son material de desarrollo.
- **Probar el puesto del aula.** Abrir la versión elegida por HTTPS o en localhost en un navegador con WebGL2 y `EXT_color_buffer_float`. Comprobar primer cuadro, movimiento, Color, PW, congelación y nueva medida con el dispositivo de entrada elegido. Preparar cronómetro y ficha. Ante un bloqueo técnico, parar y registrarlo aparte.
- **Separar las vistas.** En `?alumno`, comprobar los rótulos Paciente A, D y E y que no haya medidas previas. En otra sesión, fuera de la vista del participante, comprobar su correspondencia en `?docente`. El simulador ofrece orientación en pantalla. «Sin pista» significa aquí sin ayuda del equipo humano ni acceso a la clave.

### Material del instructor

Preparar con el mismo simulador, antes del primer turno, dos capturas del mismo cuadro de D en
eje largo. En una, medir entre paredes opuestas de la vena cava inferior (VCI). En la otra,
marcar dos puntos fuera de esas paredes. Conservar los puntos visibles y ocultar el grado y
cualquier pista del caso. Un ecografista comprueba las dos y guarda la clave aparte.

Preparar también dos secuencias PW breves, una con puerta bien situada mientras se acumulan
latidos y otra con la puerta fuera del vaso y sin señal útil. Conservar las indicaciones del
equipo. Usar identificadores neutros, alternar el orden en cada pareja y ensayar un pequeño
deslizamiento desde Subcostal en A hasta perder la cava. Para la discusión, preparar en E una
toma de cava y una suprahepática junto con su viñeta. Verificar los ejemplos antes de usarlos.

## Principiantes · 45 minutos por persona

Alternar el orden **A → D** y **D → A** por turno, tres personas por orden. Reservar E para
la discusión. El observador anota la primera respuesta antes de cualquier corrección.

- **0–5 min · Encuadre.** «Probamos la actividad. Puedes detenerte cuando quieras. Trabaja como lo harías normalmente y cuéntame qué ves y qué decides».
- **5–17 y 17–29 min · Un caso por intervalo.** «Explora este caso. Intenta medir la cava y obtener los tres Doppler venosos. Antes de revisar, explica qué puedes concluir y qué te falta». Dejar mover la sonda libremente. Anotar su interpretación antes de pulsar «Revisar intento» y el resultado que lee después. Completar la ficha antes de cambiar de caso.
- **29–37 min · Recuperación y revisión.** Volver al plano inicial de A en vivo y desplazar la sonda según lo ensayado. «Recupera el eje largo de la cava desde aquí». Mostrar las parejas por separado. «¿Qué harías con cada medida y por qué?» «¿Qué harías ahora en cada secuencia?»
- **37–42 min · Discusión.** Cerrar las puntuaciones. Mostrar las tomas y la viñeta de E. «¿Qué hallazgos encajan entre sí? ¿Qué podría cambiar tu interpretación?» Escuchar antes de mostrar la vista docente.
- **42–45 min · Cierre.** «¿Qué comprobarías antes de aceptar una toma?» Revisar en la misma imagen una medida y su repetición. Corregir las conclusiones inseguras antes de terminar.

Durante los intentos y las parejas, repetir solo la consigna si hace falta. Al vencer el tiempo,
anotar hasta dónde llegó. Si hay que intervenir, registrar la ayuda y separar el reintento guiado.
En E, contrastar lo medido, la referencia fisiológica del modelo y la interpretación con contexto.
Discutir cómo la presión abdominal puede estrechar la cava y por qué una distancia guardada o un
grado aislado no acreditan la técnica ni indican tratamiento.

**Criterio primario propuesto.** Al menos 5 de 6 principiantes realizan sin pista las cuatro
acciones de la ficha. Contar una vez por persona. Informar también los resultados de cada acción,
ayudas, abandonos y fallos técnicos. Con menos de seis observaciones completas dejar la meta
pendiente. No seleccionar el mejor intento.

**Errores críticos.** Aceptar como VCI una distancia ajena a sus paredes, dar por normal una
señal ausente o de otro vaso, o deducir tratamiento del grado. Investigar cada incidente aunque
se alcance la meta. Si dos personas cometen el mismo error, detener la ampliación del piloto, reproducir
el problema y repetir la tarea tras corregirlo. Si no se alcanza la meta, revisar la primera
acción que falla antes de ampliar el grupo.

## Ecografistas y especialista · lectura individual

1. Una persona ajena al ajuste reserva originales por paciente y sesión. Quien conozca la clave queda fuera de la lectura independiente. Comprobar autorización de uso, desidentificación y [procedencia de los archivos](external-evidence.md). Mantener la clave separada. Excluir de la reserva el material que haya guiado el desarrollo. Si faltan permisos o clips comparables, limitar la práctica a material sintético y dejar pendiente la comparación externa.
2. Emparejar clips reales y simulados de modo B, Color y PW según la ventana y los ajustes conocidos. Incluir VCI, suprahepáticas, porta, riñón y pared hepatorrenal, con planos vecinos. Registrar ajustes desconocidos y pérdidas al igualar la presentación. Ocultar el origen y aleatorizar el orden antes de cada lectura.
3. «Identifica las estructuras y describe qué cambia al mover la sonda. ¿Qué facilitaría o impediría obtener una medida fiable? ¿Cuál crees que es el origen de cada clip y con qué confianza? Puntúa su realismo de 1 a 7, desde nada creíble hasta indistinguible». Registrar cada respuesta por separado. Cerrar todas las fichas antes de compartir la clave o discutir discrepancias.
4. Al cerrar las lecturas, pedir a cada ecografista que busque el vaso en el simulador desde dos posiciones distintas. Registrar en la ficha el gesto, el plano perdido o recuperado y su efecto en la toma.
5. Si dos lectores independientes señalan el mismo defecto relevante para localizar o medir, intentar reproducirlo desde posiciones intermedias y en planos vecinos. Distinguir ajuste del equipo, anatomía y señal. Informar aciertos, fallos y desacuerdos por lector y ventana. Antes de cambiar el modelo, aislar una causa y predecir qué debería mejorar. Conservar un plano de control y comprobar el cambio con material reservado nuevo.

## Investigación posterior

Este piloto sirve para ajustar la enseñanza. Una evaluación independiente del aprendizaje
requiere su propio protocolo y permisos. Prefijar muestra, precisión, asignación y análisis.
Reservar tareas equivalentes antes, después y a las cuatro semanas, con evaluadores ajenos al
desarrollo y, si es viable, docencia habitual de igual duración como comparación.

Para estudiar transferencia, observar una adquisición supervisada con ecógrafo real sobre
modelo de práctica o voluntario autorizado. Con clips distintos solo se evalúa interpretación.
Informar diferencias pareadas, incertidumbre, ayudas, exclusiones y pérdidas. Agrupar por
persona y sesión, sin contar fotogramas como sujetos. Un resultado sin diferencias significativas
no demuestra equivalencia. Retirar de la reserva todo lote revelado o usado para ajustar.

La [rúbrica](ficha-piloto.md) se inspira en [Tolsgaard y colaboradores, OSAUS](https://doi.org/10.1371/journal.pone.0057687).
Es una adaptación local sin validar. La [revisión de Wang y colaboradores](https://doi.org/10.1111/medu.15751)
motiva volver a medir la adquisición. El intervalo de cuatro semanas y la meta de 5 de 6 son propuestas de este piloto.
