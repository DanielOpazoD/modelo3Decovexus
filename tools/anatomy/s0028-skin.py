"""Comparador cutáneo P0e y huellas P0 congeladas, sin datos en CI."""
import importlib.util
from pathlib import Path
import numpy as np

SPEC = importlib.util.spec_from_file_location('direct', Path(__file__).with_name('s0028-direct.py'))
lib = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(lib)


def stats(a):
    if not len(a):
        raise ValueError('Huella vacía')
    p95, maximum = float(np.quantile(a, .95)), float(np.max(a))
    return {'samples': len(a), 'p95Mm': p95, 'maxMm': maximum,
            'pass': p95 <= 1.5 and maximum <= 3}
