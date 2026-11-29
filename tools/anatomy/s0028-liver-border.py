"""Hígado de s0028 idealizado (decisiones 361 y 372): cierra la boca de su fisura anterior y alisa toda su superficie.

El responsable pidió un borde anterior como el de un hígado promedio y un modelo de bordes regulares, aunque el TAC de esta
persona tenga ahí la fisura del ligamento falciforme y su máscara, ondulaciones de 2 mm. Tres pasos sobre el campo `liver`:
  1. cierre morfológico de 12 mm, solo donde no hay hígado por delante (y creciente = anterior): puentea la fisura;
  2. cierre de la altura de la cara anterior con un disco de 20 mm (tope 30 mm): rellena el valle que queda;
  3. alisado gaussiano de 3 mm de la distancia junto a toda la superficie (decisión 372; en la 361, solo la cara anterior).
Lo que pasa a ser hígado se filtra con el clasificador del simulador (`s0028-liver-border-filter.ts`): fuera de la pared y sin
otro dueño.

  python -I s0028-liver-border.py candidates <abdominal-direct.gzip.bin> <candidatos.json>
  node --import tsx tools/anatomy/s0028-liver-border-filter.ts <candidatos.json> <aceptados.json>
  python -I s0028-liver-border.py apply <abdominal-direct.gzip.bin> <aceptados.json> <salida.gzip.bin>

Los tres pasos parten del recurso original (sha256 del crudo; el filtro debe correr con él instalado) y `apply` vuelve a escribir
solo los vóxeles cuya distancia cambia.

El borde del flanco derecho (474) se rehace después sobre el atlas de la decisión 372. Usar los mismos comandos con
flank-candidates y flank-apply. El segundo modo admite --raw para volver a empaquetar el atlas sin pérdida.
"""
import gzip, hashlib, json, sys
import numpy as np
from scipy import ndimage as ndi

ORIGINAL_RAW_SHA256 = 'cb91610c5ad9421d4ceb4f42bd301b7ee7588ae066048e010d665165a4be9a08'
FLANK_RAW_SHA256 = 'b5e4765fd2870317fe6e08780f0ce3184ee9f0abf214c8e525014232aaa40630'
TEXTURE = (189, 256, 685)  # ancho, alto, cortes del atlas abdominal RG16F
ORIGIN = np.array([-133.98527431275116, -81.71478450019774, -142.48879268882285])
DIMS = (173, 117, 112)
OFFSET = (0, 105, 477)
PITCH = 1.5
CLOSE_MM, DISK_MM, LIFT_MM, SMOOTH_MM = 12.0, 20.0, 30.0, 3.0


def load(path):
    raw = gzip.open(path).read()
    volume = np.frombuffer(raw, dtype=np.float16).reshape(TEXTURE[2], TEXTURE[1], TEXTURE[0], 2).copy()
    return raw, volume


def block(volume):
    (ox, oy, oz), (nx, ny, nz) = OFFSET, DIMS
    return volume[oz:oz + nz, oy:oy + ny, ox:ox + nx]  # vista (z, y, x, canal)


def ball(r):
    g = np.arange(-r, r + 1)
    z, y, x = np.meshgrid(g, g, g, indexing='ij')
    return x * x + y * y + z * z <= r * r


def additions(mask):
    r = int(round(CLOSE_MM / PITCH))
    padded = np.pad(mask, r + 2)
    closed = ndi.binary_erosion(ndi.binary_dilation(padded, ball(r)), ball(r))[r + 2:-r - 2, r + 2:-r - 2, r + 2:-r - 2]
    ahead = np.flip(np.cumsum(np.flip(mask, 1), 1), 1) - mask  # vóxeles de hígado con y mayor en la misma columna
    bridged = mask | (closed & ~mask & (ahead == 0))
    ny = mask.shape[1]
    top = np.where(bridged.any(1), ny - 1 - np.argmax(np.flip(bridged, 1), 1), -1)  # (z, x): vóxel más anterior
    d = int(round(DISK_MM / PITCH))
    g = np.arange(-d, d + 1)
    disk = g[:, None] ** 2 + g[None, :] ** 2 <= d * d
    level = ndi.grey_closing(np.where(top < 0, -1000.0, top), footprint=disk, mode='constant', cval=-1000.0)
    lift = np.where(top >= 0, np.clip(level - top, 0, LIFT_MM / PITCH), 0)
    y = np.arange(ny)[None, :, None]
    valley = (y > top[:, None, :]) & (y <= (top + lift)[:, None, :]) & (top[:, None, :] >= 0)
    return (bridged | valley) & ~mask


def signed_distance(mask, clip=True):
    inside = ndi.distance_transform_edt(mask) * PITCH - PITCH / 2
    outside = ndi.distance_transform_edt(~mask) * PITCH - PITCH / 2
    return np.where(mask, -inside, np.minimum(outside, 16.0) if clip else outside)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def reshaped(mask):
    """Distancia del hígado con la fisura cerrada y la cara anterior alisada, sin filtrar."""
    grown = mask | additions(mask)
    exact = signed_distance(grown, clip=False)
    smooth = ndi.gaussian_filter(exact, SMOOTH_MM / PITCH)
    # Toda la superficie (decisión 372; hasta ella, solo la cara anterior): a más de 6 mm la distancia exacta basta. En pasos de
    # 1/16 mm, para que el recurso comprima.
    weight = 1 - smoothstep(3.0, 6.0, np.abs(exact))
    return np.where(weight > 0.01, np.round((exact + weight * (smooth - exact)) * 16) / 16, exact)


def rounded_flank(old):
    """Parche cuadrático del contacto hepático derecho, en el marco LAS del atlas."""
    box = (slice(0, 54), slice(13, 67), slice(0, 43))
    local = old[box]
    z, y, x = (ORIGIN[axis] + PITCH * np.arange(s.start, s.stop, dtype=np.float64)
               for axis, s in zip((2, 1, 0), box))
    z, y, x = np.meshgrid(z, y, x, indexing='ij')

    def band(a, b, c, d, t):
        return smoothstep(a, b, t) - smoothstep(c, d, t)

    weight = band(-135, -125, -91, -78, x) * band(-61, -42, -4, 13, y) * band(-142, -134, -84, -66, z)
    a, b, c = (x + 106) / 21, (y + 22) / 30, (z + 112) / 38
    basis = np.stack((np.ones_like(a), a, b, c, a*b, a*c, b*c, a*a, b*b, c*c), axis=-1)
    samples = (np.abs(local) < 7) & (weight > 0.1)
    fit, _, rank, _ = np.linalg.lstsq(basis[samples], local[samples], rcond=None)
    if rank != basis.shape[-1]:
        raise ValueError('El flanco no tiene suficientes apoyos en la cápsula')
    # Se rellena suavemente la escotadura superficial sobre el ajuste. En la periferia del parche vuelve el TAC.
    relief = 2.4 * np.exp(-0.5 * (((y + 22) / 12)**2 + ((z + 113) / 15)**2))
    target = basis @ fit - relief
    delta = 7.0 * np.tanh((target - local) / 7.0)
    weight *= 1 - smoothstep(7.0, 12.0, np.abs(local))
    result = old.copy()
    result[box] = np.where(weight > 0, np.round((local + weight * delta) * 16) / 16, local)
    return result


def main():
    mode, source = sys.argv[1:3]
    if mode not in ('candidates', 'apply', 'flank-candidates', 'flank-apply'):
        raise SystemExit('Modo de reconstrucción desconocido')
    flank = mode.startswith('flank-')
    raw, volume = load(source)
    expected = FLANK_RAW_SHA256 if flank else ORIGINAL_RAW_SHA256
    if hashlib.sha256(raw).hexdigest() != expected:
        raise SystemExit('El recurso no es el atlas de partida de esta reconstrucción')
    liver = block(volume)
    old = liver[..., 0].astype(np.float32)
    mask = old < 0
    new = rounded_flank(old) if flank else reshaped(mask)
    gained = (new < 0) & ~mask
    if mode.endswith('candidates'):
        zyx = np.argwhere(gained)
        points = (ORIGIN + PITCH * zyx[:, ::-1]).round(6).tolist()
        json.dump({'index': zyx.tolist(), 'points': points}, open(sys.argv[3], 'w'))
        print(f'{len(zyx)} candidatos, {len(zyx) * PITCH ** 3 / 1000:.1f} ml')
        return
    accepted = np.zeros_like(mask)
    accepted[tuple(np.array(json.load(open(sys.argv[3]))['index']).T)] = True
    # Lo rechazado por el filtro (pared u otro dueño) sigue fuera del hígado.
    rejected = gained & ~accepted
    new[rejected] = np.maximum(new[rejected], 0.3)
    new = np.minimum(new, 16.0).astype(np.float32)
    changed = np.abs(new - old) > 0.01
    liver[..., 0][changed] = new[changed].astype(np.float16)
    out = volume.tobytes()
    packed = None if '--raw' in sys.argv[5:] else gzip.compress(out, compresslevel=9, mtime=0)
    open(sys.argv[4], 'wb').write(out if packed is None else packed)
    after = liver[..., 0].astype(np.float32) < 0
    print(json.dumps({'gainedMl': round(int((after & ~mask).sum()) * PITCH ** 3 / 1000, 1), 'lostMl': round(int((mask & ~after).sum()) * PITCH ** 3 / 1000, 1),
                      'liverMl': round(int(after.sum()) * PITCH ** 3 / 1000, 1), 'changedVoxels': int(changed.sum()), 'rawBytes': len(out),
                      'rejectedVoxels': int(rejected.sum()), 'sha256Raw': hashlib.sha256(out).hexdigest(),
                      **({'gzipBytes': len(packed), 'sha256Gzip': hashlib.sha256(packed).hexdigest()} if packed else {})}, indent=1))


main()
