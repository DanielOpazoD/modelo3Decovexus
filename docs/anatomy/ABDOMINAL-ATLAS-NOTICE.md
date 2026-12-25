# Derivados de BodyParts3D

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International.

Fuente: [BodyParts3D release 4.0](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html).
Licencia del publicador: [CC Attribution 4.0 International](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html), página actualizada el 27 de febrero de 2025. Los encabezados históricos de algunos OBJ conservan la mención anterior CC BY-SA 2.1 Japan; esta derivación usa la licencia vigente publicada para la base de datos.

Derivados de esta base que siguen en el programa, con licencia de datos CC BY 4.0 (la MIT del código no sustituye esta atribución):

- `src/anatomy/abdominal-body.bin`, el perfil de piel de s0028: cortes de FJ2810 cada 40 mm. Procedencia en `abdominal-body-provenance.json` y
  `reference-skin-source.json`; recetas `tools/anatomy/reference-body.py`, que escribe sus ocho filas altas, y `tools/anatomy/build-abdominal-body.py`.
- `src/anatomy/referenceCartilageData.ts`, secciones del séptimo cartílago costal: `reference-cartilage-source.json`.
- Los ejes vasculares de referencia de `src/anatomy/abdominalVessels.ts` y el hito del esternón de `src/anatomy/organs/sternum.ts`:
  `abdominal-vessel-source-sections.json` y `hepatic-vein-source-sections.json`.

Transformaciones: registro común LPS→LAS, muestreo radial y ajuste de secciones. Las superficies BodyParts3D son un atlas anatómico, no verdad de
una segmentación de TC. Las capas y propiedades acústicas no provienen de BodyParts3D.

Los campos y mallas abdominales y torácicos de esta base se retiraron con la decisión 565; en la historia de git conservan la misma licencia.

Las imágenes clínicas AIUM empleadas como referencia no se redistribuyen en este repositorio.
