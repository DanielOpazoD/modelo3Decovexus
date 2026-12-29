# VExUS LAB — simulador ecográfico de congestión venosa

> **Copia de continuidad.** Este repositorio incluye el simulador completo y una
> [maqueta anatómica 3D experimental](maqueta-anatomica/README.md). La maqueta 103
> todavía aumenta el coste GPU y su inserción fascial costal no está completa.
> Las mejoras renales de `wip/red-renal-73` están integradas en `main`; la
> maqueta sigue siendo un prototipo separado del simulador.
> Para retomar el trabajo, leer primero [CONTEXTO-IA.md](CONTEXTO-IA.md).

Simulador web de VExUS (Venous Excess Ultrasound Score) construido como una **cadena causal**:

```
PatientState → fisiología (presiones, flujos, calibres) → anatomía deformable
  → adquisición (sonda 6DOF, haz, transmisión) → imagen B / color / IQ pulsado
  → espectro + audio → medición sobre lo adquirido → clasificación VExUS C
```

Nada dibuja una onda «normal / leve / grave»: las ondas suprahepáticas, la pulsatilidad
portal y el calibre de la cava **emergen** de una red venosa de parámetros concentrados
gobernada por una presión auricular derecha con forma fisiológica (ondas a/c/x/v/y,
insuficiencia tricuspídea, función del VD, respiración). El grado se calcula después, y por
separado para la verdad del caso y para lo que el alumno adquirió.

**Misión:** un gemelo digital ecográfico de la congestión venosa en el que el médico aprende VExUS obteniendo las
señales, no solo reconociéndolas, y puede equivocarse como con un paciente real. Los objetivos medibles (causalidad,
fidelidad ecográfica, anatómica y clínica, enseñar a obtener, interfaz simple, rendimiento y honestidad) y los
criterios para decidir están en [`docs/MISION.md`](docs/MISION.md).

> **Aviso.** No es un dispositivo médico. Los pacientes son sintéticos y muchos parámetros
> están marcados como `EXTRAPOLATION / NEEDS_CALIBRATION` (ver
> [`docs/APPROXIMATIONS.md`](docs/APPROXIMATIONS.md)). La base científica está en el informe
> «VExUS — Base de conocimiento y especificación» (21-09-2026), del que este código toma
> reglas, umbrales y valores iniciales.

## Ejecutar

Fotos de los 8 casos y las 11 ventanas: [bitácora](docs/bitacora/bitacora-vexus.html) (descargar y abrir; retrata la
versión `e80d69f6`).

Para retomar trabajo: [continuidad](docs/CONTINUIDAD.md),
[entorno y mediciones](docs/engineering/workspace.md) y [contribución](CONTRIBUTING.md).
`npm run workspace:doctor` comprueba el entorno local sin instalar ni modificar nada.
`npm run fidelity:external -- --profile` identifica el convexo genérico;
[el contrato de referencias](docs/fidelity/external-evidence.md) conserva explícitamente
pendientes la calibración, la evaluación reservada y la humana.

```bash
./tools/workspace/run.sh npm ci
./tools/workspace/run.sh npm run dev        # http://localhost:6600
```

| Comando              | Qué hace                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`        | servidor de desarrollo (Vite)                                                              |
| `npm test`           | pruebas rápidas (clasificador, anatomía, sonda, capas, documentación)                      |
| `npm run test:all`   | también las lentas (`// @tier slow`: fisiología emergente y cadena Doppler, ~1 min)        |
| `npm run calibrate`  | integra los casos y resume los observables fisiológicos verdaderos                         |
| `npm run docs:index` | regenera `docs/DECISIONS_INDEX.md`                                                         |
| `npm run check`      | formato + lint (con tipos) + tipos + todas las pruebas con cobertura + build + presupuesto |
| `npm run e2e`        | extremo a extremo en Chromium (arranque, medición, pérdida de GPU, equivalencia TS ↔ GLSL) |

Requiere Node 24 (la versión de `.nvmrc`, la que usan la CI y el desarrollo; `engines` admite ≥ 22, sin
probar) y un navegador con WebGL2 + `EXT_color_buffer_float` (Chrome, Safari 17+,
Firefox). Única dependencia de producción: three.js (navegador 3D). La anatomía sale de un TAC real (`s0028`); la imagen, el Doppler y el
audio se calculan en el navegador. El audio Doppler se activa con el botón «Audio» (política de reproducción del navegador).

## Cómo se usa

La **imagen** ocupa la mayor parte de la pantalla, con su HUD y el ECG (el espectro aparece con el PW y la franja del modo M con
el modo M). A la izquierda está el **examen** en cuatro pasos (cava, suprahepática, porta y riñón) y debajo el **torso 3D** con la
sonda. Abajo, los modos (2D, M, Color y PW; Color y PW a la vez es el tríplex), profundidad, ganancia, Congelar y Medir. Lo demás
está en **Ajustes**, que arranca cerrado, con los botones del torso y del **plano** (mapa de lo que atraviesa el corte, con rótulos
en modo docente).

- **Examen**: al pulsar un paso, la sonda se desliza hasta su primera ventana y se despliegan las demás. La ventana hay que afinarla:
  nada teletransporta a una vista. La tarjeta de la ventana en la que está la sonda queda resaltada con el color de su anillo en el
  torso, que marca además los lados del paciente (D e I). Al guardar una medida, su resultado queda escrito en el paso.
- **Medir**: hace lo del paso. En la cava arma el calibrador sobre la imagen o, en modo M, sobre su franja; en los demás abre el PW y, con señal
  de al menos un latido, mide. Una toma válida congela y queda guardada; si no vale, la imagen sigue viva y se lee por qué. «Repetir toma»
  vuelve a adquirir.
- **Sonda (navegador 3D)**: arrastrar la piel desliza; arrastrar el marcador azul o la rueda rota;
  ⇧+arrastrar bascula; ⌥+arrastrar inclina; botón derecho orbita; ⌘/Ctrl+rueda hace zoom. También se
  puede arrastrar la imagen, y el tejido va con el cursor (dos dedos basculan, inclinan y rotan; en Color y PW, el arrastre coloca la caja o
  la puerta), y con el teclado (`W A S D` deslizar, `Q E` rotar, `← →` bascular,
  `↑ ↓` inclinar, `R F` presión, `⇧` fino). Con la imagen enfocada (`Tab`), las flechas mueven la cruz del
  calibrador (`Intro` fija cada punto) o, en vivo, la puerta PW, la caja de color o (`← →`) la línea M. La chuleta de
  gestos y teclado está detrás del «?» del navegador. El arrastre iniciado en la piel continúa fuera de la silueta
  para rodear el tronco. Las tres rotaciones permiten vueltas completas; al deslizar se conserva la orientación del
  haz y puede hacer falta reorientar la cara para recuperar contacto. En vivo, «Poco apoyo» aparece junto al lado
  afectado del sector y se retira al recuperar el contacto.
- **Respiración**: el paciente respira. «Medir» un vaso le pide que sostenga el final de la espiración, lo habitual para el Doppler:
  termina de soltar el aire y se queda quieto. «Apnea», en la barra, lo pide antes o lo suelta. Lo ya medido se conserva.
- **Ajustes**: _Adquirir_ (sonda, marcas de plano y las cuatro maniobras respiratorias; y, plegado, la imagen con su foco y
  lo avanzado: rango dinámico, persistencia, composición espacial y TGC de 8 bandas), _Doppler_
  (contextual: color o PW, con lo avanzado plegado), _Resultado_ (lo medido de la VCI, la
  suprahepática, la porta y la vena interlobar, el contexto clínico y el grado), _Docente_
  (solo con la casilla «Docente» activada, que el build publicado ofrece solo con `?docente` en la dirección y `npm run dev`
  siempre; reúne intervenciones —bolo, diurético y PEEP— sobre la aurícula de lazo cerrado,
  «Reiniciar paciente», verdad fisiológica y estado de la adquisición). Las explicaciones
  están detrás del ⓘ de cada sección.
- En **Resultado**, el grado C y el mVExUS se calculan solo con las medidas del alumno.
  La viñeta orienta la interpretación clínica. En **Docente**, la referencia procede de los últimos 6 s del motor,
  que pueden diferir del momento de la toma. La estimación con contexto aplica las reglas docentes del proyecto a
  esa misma referencia y deja intacto el intento. Por ejemplo, con presión intraabdominal alta, una VCI menor de
  20 mm da un grado literal de 0 que por sí solo no descarta congestión.
- **Modos**: `2` B, `M` modo M (clic en la imagen coloca la línea M, que también se arrastra; su franja
  profundidad × tiempo va debajo del ECG, con el barrido en la sección «Modo M» de Adquirir), `C` Color (clic en la
  imagen centra la caja), `P` PW (clic coloca la puerta), `Espacio` congela, `H` oculta el torso 3D, `[ ]`
  profundidad, `− +` ganancia, `Esc` cancela una herramienta y el calibre a medio poner (la medida anterior sigue).
- **Cine** (`src/ui/controllers/cine.ts`): con la imagen congelada, el deslizador bajo la imagen, `← →` (Inicio y Fin)
  y la rueda sobre la imagen recorren los últimos 6 s de cuadros. Pulsa el ECG congelado para saltar al cuadro más cercano.
  El cursor del ECG, la puerta PW y la línea M siguen al cuadro mostrado. El primer punto del calibrador congela la
  imagen. Si el cuadro cambia antes del segundo, el calibre vuelve a empezar. En el paso de la cava y en
  modo M, «Medir» congela la franja: dos calibres de pared a pared (diámetro máximo y mínimo) dan la colapsabilidad. Cada control
  actúa en su etapa física: la corrección angular solo cambia el rótulo, la línea de base solo la presentación, el
  filtro de pared elimina frecuencias bajas de la IQ.

## Estructura

```
src/core         reloj único, aleatorio con semilla, FFT, unidades y fórmulas Doppler
src/physiology   PatientState, ritmo/ECG, presión de AD, red venosa 0D, respiración, motor
src/anatomy      primitivas implícitas, escena del avatar, deformación respiratoria, consulta
src/probe        sonda 6DOF, contacto/acoplamiento, geometría del haz
src/ultrasound   render WebGL2 por pasadas A–G (transmisión, campo de dispersores, PSF axial/lateral, color, barrido, persistencia)
src/doppler      volumen de muestra físico, IQ, filtro de pared, STFT, medición observada, cadena PW
src/audio        separación direccional (Hilbert) + AudioWorklet
src/vexus        mediciones de referencia y clasificador VExUS C
src/cases        pacientes (normal, congestión grave, FA con congestión moderada)
src/app          Simulator (composición), Store (estado de UI), estilos
src/ui           navegador 3D (three.js), corte ecográfico (Worker), consola por pestañas, entrada de sonda, ECG y espectrograma
src/validation   tests de invariantes (guía §21), ejemplos calculados (base 10.2), capas y documentación
tools/           calibración, depuración de ondas, índice de decisiones, presupuesto de bundle
docs/            DECISIONS.md (+ índice generado), LIMITATIONS.md, APPROXIMATIONS.md, ARCHITECTURE.md,
                 anatomia/revision-normal.md (anatomía y ecografía normal, ventanas VExUS, brechas del modelo)
```

## Estado (v0.5.0)

Cadena causal completa: reloj único → fisiología 0D (aurícula de lazo cerrado en la media con la forma de onda
calibrada, red esplácnico–sinusoidal–
suprahepática–cava con ley de tubo, resistores de Starling y lecho renal; respiración) → anatomía
de un TAC real, la misma en TS y GLSL (pared, costillas, columna, diafragma, pulmón, corazón que late,
hígado, vesícula, VCI, suprahepáticas, porta con pared periportal, vía biliar y riñones con cápsula,
pirámides y seno) → sonda 6DOF con acoplamiento y pared blanda → modo B en GPU (PSF con
número F, grafo de pasadas validado) → color por celdas con varianza de Kasai y cadencia física → PW
con volumen de muestra 3D, espectro y audio → medición del alumno (envolvente por percentil de banda
contigua) → VExUS C basado en las medidas del alumno. Ocho casos con el mismo motor: cuatro de
referencia (sano, congestión grave, FA con congestión moderada y congestión grave con flujo portal invertido, decisión 394) y cuatro trampa con viñeta (presión intraabdominal alta, IT grave con PAD casi normal, ventilación mecánica y
cirrosis con fallo derecho; decisión 82). Los casos llevan su nombre; con `?alumno` en la dirección se muestran como
«Paciente A, B…» para un examen a ciegas (decisión 393).

Bases estructurales (v0.5.0): modelo de dominio (metadatos de vasos, equipo por comandos con
invariantes, sesión, perfil de transductor, matriz de capas), anatomía de una sola fuente (esquema de
uniforms y módulos de órgano con gemelos TS/GLSL del mismo nombre), producto (versión y commit visibles,
diagnóstico exportable con tiempo de GPU, release por tag).

Garantías automáticas: equivalencia TS ↔ GLSL en CI (trece ventanas y 120 000 puntos por caso, acuerdo
exacto), estadística de speckle de Rayleigh en parénquima, cadena completa del alumno por caso (medido =
verdad, grados 0/3/1), propiedades del motor con fast-check, límites del shader con margen, cobertura
≥ 88 % con umbrales, e2e con WebGL real. Guía de trabajo en `CLAUDE.md`, vocabulario en
`docs/GLOSSARY.md`, estrategia de pruebas en `docs/TESTING.md`.

Véase el informe de cierre de cada iteración en `docs/DECISIONS.md`.
Los criterios anatómicos, ecográficos y de adquisición por ventana se reúnen en
[`docs/anatomy/vexus-window-acceptance.md`](docs/anatomy/vexus-window-acceptance.md).
