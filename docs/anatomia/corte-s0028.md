# Corte a s0028: qué está listo, qué falta y en qué orden

**Producto cortado el 25-12-2026 (decisión 565).** El programa solo lleva `s0028`; falta el GLSL de la otra persona y sus ramas en
la escena compartida. El resto de esta página es el plan de noviembre, con el resultado de cada paso al final.

Actualizado: 2026-11-15. El corte deja s0028 como la única anatomía y retira `default` y `legacy` (decisión 340, `docs/REGLAS.md`). El
responsable lo aprobó el 15-11-2026 tras revisar la página [Revisión del corte s0028](https://claude.ai/artifact/VAVUYUcufbFQnwXk9TXZcQ)
y la aplicación, con el coste medido (decisión 401): s0028 es la persona por defecto desde la PR 66.

## Listo

| Qué                   | Estado                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| Relaciones con su TAC | 21 de 21, medidas sobre main el 15-11 (`relaciones-tac.md`); láminas axial, coronal y sagital                |
| Ventanas              | ocho con pose propia (decisiones 381–396)                                                                    |
| Cadena del alumno     | el grado de la verdad en los ocho casos; escalas del equipo (PR 58), porta invertida (394), VCI (396)        |
| Paridad TS ↔ GLSL     | `s0028SolidsGpu`, `s0028WallGpu` y `s0028Equivalence` (diez ventanas, 80 000 puntos, 15 caras; 46–59 s/caso) |
| Primer mapa del corte | 4,7–5,2 s tras cargar, antes que la otra persona (6,4 s)                                                     |

## Falta

**Coste.** Cumplido el 16-11-2026: 58–62 fps con la sonda quieta en los ocho estados del banco (decisiones 405 y 406; detalle en
`docs/estado/imagen.md`). Al mover, 26–37 fps; el límite es el contacto en la CPU.

La palanca grande es abaratar cada clasificación: s0028 lee unos 19 campos fuente por punto y, sin leerlos (experimento que rompe
la imagen, solo para medir), el cuadro baja de 21–23 a 12,6–14 ms. Aprobado por el responsable el 15-11-2026, en curso: un mapa de ocupación por celda de
6 mm que diga qué campos pueden quedar cerca (a menos de un margen mayor que todos sus umbrales) y, con él, no leer los demás: en las
ventanas, solo 1,7–2,3 de los 19 campos quedan a menos de 16 mm de cada muestra, así que caerían casi todas las lecturas. Sería
exacto: la trilineal está acotada por sus nodos, así que «el campo no baja de M en la celda» se calcula sin muestreo. Solo cambia la
GPU (la CPU sigue leyéndolo todo y el gate de equivalencia lo comprueba). Costaría un dato nuevo de unos 360 kB y vigilar los techos
de SwiftShader (s0028 usa cerca de un tercio: `docs/estado/presupuestos.md`).

**Pruebas.** Inventario de la e2e completa con `E2E_ABDOMEN=s0028` en la CI (PR 64, 15-11, sin los fragmentos 4 y 9): de 170
pruebas pasan 78 y fallan 92.

| Grupo                                          | Fallos | Qué se hace                                                                    |
| ---------------------------------------------- | -----: | ------------------------------------------------------------------------------ |
| Esperaban la pose de la otra persona           |     26 | arreglado: `windowAcquired` y `aortaPulse` usan la persona cargada (PR 67)     |
| Propias de la otra persona                     |     42 | atlas registrado, `legacy` y `?reference=1`: se retiran con ella               |
| Cifras o poses calibradas para la otra persona |     24 | se portan a s0028 o se retiran: rejilla 8 mm (PR 65), costillas, fascia renal… |

Al corregir las poses, `aortaPulse` destapó el único fallo real hallado: en la raíz aórtica, dentro del corazón, la GPU daba sangre
donde la CPU da pared (decisión 398, PR 68). La lista por prueba va en la descripción de la PR de este documento.

## Qué se borra

- Producto (hecho): `src/anatomy/people/default` (lo comparten `default` y `legacy`), sus atlas y superficies (19,9 MB comprimidos en el
  repositorio), la rama de `selectPerson` y lo que solo existe para ellas en el renderizador (A0 y rejilla propias, decisión 339).
- Pruebas (decisión 399, aprobada por el responsable el 15-11-2026): la escena procedural de apoyo
  (`validation/support/legacyPerson`, que usan 173 archivos unitarios y que también monta s0028 en `loadS0028`) sigue como apoyo
  de pruebas del motor, fuera del producto. Solo se portan a s0028 las pruebas de lo que el alumno ve; las 26 e2e que arrancan con
  `?abdomen=legacy` se portan o se retiran con su persona.

## Orden propuesto

1. Hecho: persona por defecto s0028 (PR 66, decisión 401), con la otra en `?abdomen=atlas`. No se borra nada.
2. Hecho: las e2e corren con s0028; las propias de la otra persona se retiraron.
3. Hecho: el gate de equivalencia es el de s0028 (`e2e/s0028Equivalence.spec.ts`).
4. Hecho en el producto (decisión 565): código de carga, ventanas, navegador, herramientas y 19,9 MB de atlas. Pendiente: el GLSL
   de la otra persona, sus ramas en `scene.ts` y `renderer.ts`, y bajar el techo de JS.
5. Hecho: la escena procedural sigue en `validation/support/legacyPerson` para las pruebas del motor; con los atlas cayeron las
   que medían sus mallas.
