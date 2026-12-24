# Corazón sano de s0028 (decisión 545)

Construye los dos campos que lee el simulador (`heartModel.ts`): distancia a la sangre y a la cara externa en telediástole, y
desplazamiento a telesístole. Se corre a mano; ni la aplicación ni la CI lo necesitan.

**Datos** (fuera del repositorio, sin registro):

- Corazón promedio de 19 adultos sanos: Rodero y otros, PLoS Comput Biol 2021;17(4):e1008851. `average.vtk` de
  [Zenodo 4593739](https://doi.org/10.5281/zenodo.4593739), CC BY 4.0.
- Cámaras de la misma persona del atlas, caso `s0028` de TotalSegmentator v1: Wasserthal y otros,
  [Zenodo 6802614](https://doi.org/10.5281/zenodo.6802614), CC BY 4.0. Solo las máscaras del corazón, la aorta, la arteria pulmonar, la
  cava inferior y el hígado.

**Entorno**: Python 3.12 con `numpy`, `scipy`, `scikit-image`, `nibabel` y `vtk`.

```bash
S=<datos> W=<trabajo> D=tools/anatomy/s0028-heart
node --import tsx $D/export-fields.ts $W/campos
python $D/align.py $S/s0028-v1 $W/campos                                   # traslación del TAC v1 al modelo, por su hígado
python $D/read_mesh.py $S/average.vtk $W/average.npz
python $D/rasterize.py $W/average.npz $W/raster.npz 1.0
python $D/chambers.py $W/raster.npz $W/chambers.npz                        # paredes y sangre de cada cámara
python $D/register.py $W/chambers.npz $S/s0028-v1 $W/campos $W/reg "-3.0475,-148.65,-390.989"
python $D/warp.py $W/chambers.npz $W/reg.npz $W/reg_s0028.npz $W/warp.npz 12 49 $W/campos
python $D/place.py $W/average.npz $W/reg.npz $W/warp.npz $W/campos $W/placed.npz
python $D/rasterize_placed.py $W/average.npz $W/placed.npz $W/fine.npz     # 0,6 mm, ya en el modelo
python $D/build.py $W/fine.npz $W/heart.npz                                # trabéculas, papilares, tronco pulmonar y movimiento
node --import tsx tools/anatomy/s0028-heart-model.ts $W --write            # lo instala en el atlas
node --import tsx tools/anatomy/build-s0028-surfaces.ts
```

`build.py` añade lo que la malla no trae, con medidas de un adulto sano y no de esta persona: papilares, trabéculas, banda moderadora,
fosa oval, 3 cm de tronco pulmonar y el movimiento. También ensancha 1,5 mm la cavidad del VI a costa de su pared (`LV_GAIN`), que el
ajuste a esta persona dejaba gruesa, y reparte el vaciado para que los dos ventrículos expulsen casi lo mismo. Las valvas y las cuerdas las dibuja el simulador.
