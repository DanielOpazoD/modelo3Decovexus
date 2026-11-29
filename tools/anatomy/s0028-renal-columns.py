"""Separa los núcleos medulares del riñón derecho de s0028 dentro del rótulo original.

Lee los códigos por vóxel de stdin y devuelve la misma caja en stdout. Los núcleos gruesos
del rótulo derivado del TAC dan la ubicación de las pirámides y el seno, su orientación.
Entre dos pirámides se reconstruye la columna cortical dentro del parénquima.
"""

import sys

import numpy as np
from scipy import ndimage


def separate_medulla(codes):
    pitch_mm = 1.5
    material = codes & 7
    medulla = material == 2
    parenchyma = (material == 1) | medulla
    sinus = material >= 3
    if not sinus.any():
        raise ValueError('Falta el seno que orienta las pirámides')
    outer_depth = ndimage.distance_transform_edt(parenchyma | sinus, sampling=pitch_mm)
    from_source = ndimage.distance_transform_edt(~medulla, sampling=pitch_mm)
    sinus_distance, sinus_indices = ndimage.distance_transform_edt(~sinus, sampling=pitch_mm, return_indices=True)
    depth = ndimage.distance_transform_edt(medulla, sampling=pitch_mm)
    cores, _ = ndimage.label(depth >= 3)
    sizes = np.bincount(cores.ravel())[1:]
    seeds = np.flatnonzero(sizes >= 12) + 1
    if len(seeds) < 2:
        raise ValueError('Faltan núcleos medulares para delimitar las columnas')
    distances = np.stack([ndimage.distance_transform_edt(cores != seed, sampling=pitch_mm) for seed in seeds])
    near, second = np.partition(distances, 1, axis=0)[:2]
    assigned = np.argmin(distances, axis=0)
    grid = pitch_mm * np.moveaxis(np.indices(codes.shape), 0, -1)
    from_sinus = grid - pitch_mm * np.moveaxis(sinus_indices, 0, -1)
    supported = parenchyma & (outer_depth >= 3) & (from_source <= 3) & (second - near >= 3.4)
    pyramids = np.zeros(codes.shape, dtype=bool)
    for index, seed in enumerate(seeds):
        core = cores == seed
        direction = from_sinus[core].mean(axis=0)
        norm = np.linalg.norm(direction)
        if norm == 0:
            raise ValueError('No se pudo orientar un núcleo medular hacia el seno')
        direction /= norm
        delta = grid - grid[core].mean(axis=0)
        along = np.sum(delta * direction, axis=-1)
        across = np.linalg.norm(delta - along[..., None] * direction, axis=-1)
        source = (assigned == index) & medulla
        apex = max(float(sinus_distance[core].mean()), 4.5)
        base = np.percentile(along[source], 98) + 0.9
        radius = np.percentile(across[source], 87)
        # Sección más estrecha hacia el seno, más amplia hacia la corteza (idealización E).
        taper = np.sqrt(np.clip(1 + along / apex, 0.12, 1))
        pyramids |= supported & (assigned == index) & (along >= 1 - apex) & (along <= base) & (across <= radius * taper)
    connected, _ = ndimage.label(pyramids)
    pyramids &= np.bincount(connected.ravel())[connected] >= 12
    return np.where(pyramids, 10, np.where(medulla, 9, codes)).astype(np.uint8)


if __name__ == '__main__':
    shape = tuple(map(int, sys.argv[1:]))
    if len(shape) != 3 or min(shape) < 3:
        raise ValueError('Se necesita la caja xyz del rótulo')
    codes = np.frombuffer(sys.stdin.buffer.read(), dtype=np.uint8).reshape(shape)
    sys.stdout.buffer.write(separate_medulla(codes).tobytes())
