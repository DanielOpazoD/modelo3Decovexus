"""Reconstruye el antro de s0028 en su atlas de 1,5 mm, fuera del bucle de imagen.

Uso: python -I tools/anatomy/s0028-fasting-antrum.py <atlas de d31769e> <atlas nuevo>
"""
import gzip
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import sys

import numpy as np
from scipy import ndimage as ndi

BASE_RAW_SHA256 = '242a6473f32e70224a3c381ffb4363b688128e50846d58caec315a124816bd8e'
PITCH = 1.5
ORIGIN = (-115.98527431275116, -105.71478450019774, -371.98879268882285)


def smoothstep(lo, hi, values):
    t = np.clip((values - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def contract(stomach):
    """Acerca las paredes anterior y posterior a su línea media en cada corte LAS."""
    nz, ny, nx = stomach.shape
    z = ORIGIN[2] + PITCH * np.arange(nz)[:, None]
    y = ORIGIN[1] + PITCH * np.arange(ny)[None, :, None]
    x = ORIGIN[0] + PITCH * np.arange(nx)[None, :]
    rear = np.min(np.where(stomach, y, np.inf), axis=1)
    front = np.max(np.where(stomach, y, -np.inf), axis=1)
    exists = np.isfinite(front)
    mid = (np.where(exists, rear, 0) + np.where(exists, front, 0)) / 2
    half = np.where(exists, (front - rear + PITCH) / 2, 0)
    # Banda oblicua del tramo distal anterior, entre el píloro y el cuerpo proximal.
    # La transición devuelve de forma gradual el contorno registrado del TAC.
    across = z - 0.42 * x
    weight = smoothstep(-20, 0, x) * (1 - smoothstep(43, 60, x))
    weight = weight * smoothstep(-133, -118, across) * (1 - smoothstep(-95, -80, across))
    # Una sección ovalada en el centro va aplanándose a lo largo del antro.
    fasting_half = 6 + 2.7 * np.exp(-((x - 23) / 12)**2 - ((across + 104) / 16)**2)
    narrowed = half - weight * np.maximum(half - fasting_half, 0)
    return stomach & (np.abs(y - mid[:, None, :]) < narrowed[:, None, :])


def main(source_path, output_path):
    raw = gzip.decompress(source_path.read_bytes())
    if hashlib.sha256(raw).hexdigest() != BASE_RAW_SHA256:
        raise ValueError('Se requiere el atlas abdominal vigente tras la decisión 477')
    volume = np.frombuffer(raw, dtype='<f2').reshape(685, 256, 189, 2).copy()
    gut = volume[:248, 118:254, :168]
    packed = gut[..., 1].astype(np.uint8)
    owner = packed % 128
    occupied = gut[..., 0] < 0
    stomach = occupied & (owner == 1)
    contracted = contract(stomach)
    removed = stomach & ~contracted
    if not removed.any() or ndi.label(contracted)[1] != ndi.label(stomach)[1]:
        raise ValueError('La contracción debe conservar la continuidad del estómago')

    inside = occupied & ~removed
    signed_field = runpy.run_path(str(Path(__file__).with_name('s0028-source.py')))['signed_field']
    rebuilt = signed_field(inside, np.where(inside, owner, 0).astype(np.uint8))
    # Conserva los otros dueños y sus gases. A 16 mm la distancia almacenada ya está saturada.
    update = (owner == 1) & (ndi.distance_transform_edt(~removed, sampling=PITCH) <= 16 + PITCH / 2)
    rebuilt[..., 1] += np.where(inside, packed - owner, 0)
    gut[update] = rebuilt[update]
    if not np.array_equal(gut[..., 0] < 0, inside):
        raise ValueError('La distancia regenerada cambió la ocupación prevista')
    result = volume.tobytes()
    compressed = subprocess.run(['libdeflate-gzip', '-12', '-c'], input=result, capture_output=True, check=True).stdout
    output_path.write_bytes(compressed)
    print(json.dumps({
        'gastricVolumeBeforeMl': round(int(stomach.sum()) * PITCH**3 / 1000, 1),
        'gastricVolumeAfterMl': round(int(contracted.sum()) * PITCH**3 / 1000, 1),
        'gzipBytes': len(compressed),
        'sha256Gzip': hashlib.sha256(compressed).hexdigest(),
        'sha256Raw': hashlib.sha256(result).hexdigest(),
    }, indent=2))


if __name__ == '__main__':
    main(*(Path(arg) for arg in sys.argv[1:]))
