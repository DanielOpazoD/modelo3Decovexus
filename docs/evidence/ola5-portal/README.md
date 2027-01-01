# Control de la puerta portal (633)

Se comparó la cadena del alumno de s0028 con el código de captura de la base `d7b3bb4d`. La referencia es la PF interna de los mismos latidos. No es una medición clínica. El supervisor desconoce esa referencia y conserva la señal, el trazo y la mediana originales.

## Reproducción

Usar la toma de `s0028ExamChain.test.ts` de PIA alta y variar los parámetros de cada fila de [la matriz](doppler-100.csv). Los casos A–H siguen el orden de `CASES`. Sumar la semilla adicional al abrir la sesión con `openSession`. Avanzar hasta el comienzo de la serie, en apnea espiratoria. Colocar la puerta en la ventana intrahepática a 95,054 mm y −0,083864 rad, añadiendo al ángulo el desplazamiento en mm dividido por la suma del radio de curvatura y la profundidad. Adquirir 8 s, puerta de 4 mm, foco a 100 mm, filtro a 20 Hz, escala ±40 cm/s y corrección angular cero.

- **30–38 s.** 52 tomas de exploración. Se comprobó igualdad de las columnas espectrales y de cada PF por latido entre compilaciones del código TypeScript. Las ocho repeticiones de E por posición dan más peso a ese caso.
- **18–26 s.** 48 tomas adicionales con otras semillas y desplazamientos de 0, 1 y 3 mm. Las dos versiones de captura interpretaron las mismas columnas, latidos y composición de la puerta.
- El peso portal medio orienta sobre la posición. El control usa la pérdida sostenida durante una ventana FFT completa. Una media superior al 75 % puede ocultar ese tramo. La PF observada en las filas rechazadas se conserva con fines de auditoría y se excluye del grado.
- En la primera serie E da 33,18 % en la puerta inicial y 25,23 % a 2 mm, con referencia interna de 25,31 %. La repetición evita dar por válida una categoría inestable. En la segunda serie el control deja pasar dos cruces limítrofes en C. Una puerta bien ocupada no garantiza la categoría.

## Interfaz y autoescala

En Chromium se fijó la posición de la tarjeta intrahepática con el gancho de prueba y se esperó a que la sonda y el cuadro mostrado coincidieran antes de activar PW. El intervalo se reprodujo en pasos de 32 ms, con actualización de pantalla cada 0,8 s. La autoescala permaneció en ±40 cm/s. La adquisición anterior a la Ola 1 es `cca27266`. La 632 solo cambió la medición de la VCI.

| Pantalla   | Antes                                        | Después                                           |
| ---------- | -------------------------------------------- | ------------------------------------------------- |
| 1280 × 720 | [33,2 %](antes-portal-0-normal-1280x720.png) | [Recolocar](despues-portal-0-normal-1280x720.png) |
| 1440 × 900 | [33,2 %](antes-portal-0-normal-1440x900.png) | [Recolocar](despues-portal-0-normal-1440x900.png) |
