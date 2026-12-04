"""Prepara la piel y la carta de pared idealizadas de s0028 en su marco LAS.

1. node --import tsx tools/anatomy/s0028-wall-smooth.ts <paquete fuente> <carta efectiva>
2. python tools/anatomy/s0028-paniculo.py <paquete fuente> <ct.nii.gz> <carta efectiva> <destino>
3. node --import tsx tools/anatomy/install-s0028-wall.ts <destino>

El sector, el contacto y el 3D comparten los recursos resultantes. El recorte cutáneo
usa el espesor local de la carta y, en el resto del contorno, estima la capa superficial
a partir del TAC registrado. En el flanco derecho se regulariza la unión grasa–músculo
sobre las celdas conocidas. La zona sin carta conserva su procedencia U.
"""
import argparse
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import struct

import nibabel as nib
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("base", type=Path)
parser.add_argument("ct", type=Path)
parser.add_argument("effective", type=Path)
parser.add_argument("destination", type=Path)
args = parser.parse_args()
root = args.base
tools = Path(__file__).parent
args.destination.mkdir(parents=True, exist_ok=True)
manifest = json.loads((root / "candidate-manifest.bin").read_bytes())
if manifest.get("wallIdealization"):
    raise ValueError("El paquete fuente ya tiene un ajuste del panículo")
case = json.loads((tools / "s0028-case.json").read_bytes())
record = next(x for x in manifest["packing"]["assets"] if x["name"] == "abdominal")
depth = manifest["depth"]
skin = manifest["skin"]
t = manifest["wallP2Offline"]
shape = tuple(t["dimensions"][::-1])
n_z, n_phi = shape
tile_shape = (16, 2, 91, 65, 2)
FRACTION = 0.25
SKIN_MM = 1.5


def sha(data):
    return hashlib.sha256(data).hexdigest()


skin_bytes = gzip.decompress((root / skin["file"]).read_bytes())
if sha(skin_bytes) != skin["sha256Raw"]:
    raise ValueError("Piel divergente")
skin_data = np.frombuffer(skin_bytes, "<f2").reshape(*skin["dimensions"][::-1], 2)
atlas = bytearray(gzip.decompress((root / "abdominal-direct.gzip.bin").read_bytes()))
atlas_grid = np.frombuffer(atlas, "<f2").reshape(*record["textureDimensions"][::-1], 2)
x, y, z = record["depthOffset"]
nx, ny, nz = depth["dimensions"]
grid = atlas_grid[z:z+nz, y:y+ny, x:x+nx, 0]
original = grid.astype(np.float32)
if sha(grid.tobytes()) != depth["sha256Raw"]:
    raise ValueError("Bloque de profundidad distinto")
origin = np.array(depth["originMm"])
pitch = depth["pitchMm"]
upper = origin + pitch * (np.array(depth["dimensions"]) - 1)

chart = args.effective.read_bytes()
if len(chart) != t["payloadBytes"]:
    raise ValueError("Longitud de la carta efectiva distinta de la fuente")

tile_bytes = int(np.prod(tile_shape)) * 2
tiles = np.frombuffer(chart[:tile_bytes], "<f2").reshape(tile_shape)
centers = np.frombuffer(chart[tile_bytes:], "<f2").reshape(n_z, 2)[:, 1]
surface = np.empty((*shape, 4), dtype=np.float32)
for i, block in enumerate(tiles):
    ir, ic = divmod(i, 8)
    surface[ir*90:ir*90+91, ic*64:ic*64+64] = np.concatenate([block[0, :, :64], block[1, :, :64]], -1)
known = np.isfinite(surface[..., :3]).all(axis=-1)

def value(field, points):
    q = (points - origin) / pitch
    bounded = np.clip(q, 0, np.array(depth["dimensions"]) - 1)
    lookup = map_coordinates(field, np.moveaxis(bounded, -1, 0)[::-1], order=1, mode="nearest", prefilter=False)
    return lookup + pitch * np.linalg.norm(q - bounded, axis=-1)

def gradient(field, points):
    return np.stack([(value(field, points + e) - value(field, points - e)) / pitch for e in np.eye(3) * pitch / 2], axis=-1)

def project(field, points):
    d = value(field, points)
    normal = gradient(field, points)
    sq = np.sum(normal ** 2, axis=-1)
    return points - (d / np.maximum(sq, 1e-6))[..., None] * normal

def polar_points(z_mm, base, column):
    fractional_row = (z_mm - skin["originZMm"]) / skin["pitchZMm"]
    lo = np.floor(fractional_row).astype(int)
    dy = fractional_row - lo
    xy = skin_data[lo[:, None], column].astype(np.float64) * (1 - dy[:, None, None])
    xy += skin_data[(lo + 1)[:, None], column].astype(np.float64) * dy[:, None, None]
    return np.dstack((xy, np.broadcast_to(z_mm[:, None], base)))

def root_along(field, points, angle, lo_limit, hi_limit):
    ray = np.stack((np.cos(angle), np.sin(angle), np.zeros_like(angle)), axis=-1)
    lo = np.full(points.shape[:-1], lo_limit, dtype=np.float32)
    hi = np.full(points.shape[:-1], hi_limit, dtype=np.float32)
    valid = (value(field, points + lo[..., None] * ray) < 0) & (value(field, points + hi[..., None] * ray) > 0)
    for _ in range(14):
        middle = (hi + lo) * .5
        inside = value(field, points + middle[..., None] * ray) < 0
        lo = np.where(inside, middle, lo)
        hi = np.where(inside, hi, middle)
    return points + np.where(valid, (lo + hi) * .5, 0)[..., None] * ray, valid

wall_z = t["zMm"][0] + np.arange(n_z) * 1.5
angles = 2 * np.pi * np.arange(n_phi) / n_phi
seed = polar_points(wall_z, shape, np.arange(n_phi) * 2)
skin0, valid_wall = root_along(original, seed, angles, -3, 3)
g = gradient(original, skin0)
normal = g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-6)
# Rango de tejido adiposo medido en https://pmc.ncbi.nlm.nih.gov/articles/PMC7779906/.
# Se avanza desde la piel hasta cuatro milímetros continuos fuera del rango, para atravesar septos finos.
with args.ct.open("rb") as source:
    if hashlib.file_digest(source, "sha256").hexdigest() != case["ctSha256"]:
        raise ValueError("TAC distinto")

image = nib.load(args.ct)
if list(image.shape) != case["shape"] or not np.allclose(image.affine, case["affineRASmm"]):
    raise ValueError("Marco del TAC distinto")
world_to_voxel = np.linalg.inv(np.asarray(case["rasToLASmm"]) @ image.affine)
hu = np.asarray(image.dataobj, dtype=np.float32)
samples = []
for mm in np.arange(2, 74):
    voxel = (skin0 - mm * normal) @ world_to_voxel[:3, :3].T + world_to_voxel[:3, 3]
    samples.append(map_coordinates(hu, np.moveaxis(voxel, -1, 0), order=1, cval=-1024, prefilter=False))
samples = np.asarray(samples)
fat = (samples >= -190) & (samples <= -30)
first_fat = fat.argmax(axis=0)
seen_fat = fat.any(axis=0) & (first_fat < 7) & valid_wall
non_fat_band = (~fat[:-3] & ~fat[1:-2] & ~fat[2:-1] & ~fat[3:]) & (np.arange(len(fat) - 3)[:, None, None] > first_fat)
stop = np.where(non_fat_band.any(axis=0), non_fat_band.argmax(axis=0), len(fat)-3) + 2
ct_fat = np.where(seen_fat, stop - SKIN_MM, np.nan)
print("fat from source p05/50/95/max", np.nanpercentile(ct_fat, [5,50,95,100]), "available", seen_fat.mean(), flush=True)
print("chart p05/50/95/max", np.percentile(surface[known, 0] - SKIN_MM, [5,50,95,100]), "available", known.mean(), flush=True)

# Mezcla angular periódica de las dos fuentes. En U estima el retiro de piel y conserva el estado de la carta.
def weighted(values, confidence, sigma, default=0):
    blur = lambda a: gaussian_filter(a, sigma, mode=("nearest", "wrap"))
    w = blur(confidence.astype(float))
    return np.divide(blur(np.nan_to_num(values) * confidence), w, out=np.full(values.shape, float(default)), where=w > 1e-6)

ct_smooth = weighted(ct_fat, seen_fat, (3, 4), default=0)
w_known = gaussian_filter(known.astype(float), (3, 4), mode=("nearest", "wrap"))
regional = weighted(surface[..., 0] - SKIN_MM, known, (3, 4))
extrapolated = w_known * regional + (1 - w_known) * ct_smooth
fat_mm = weighted(np.where(known, surface[..., 0] - SKIN_MM, extrapolated), np.ones(shape), (3.5, 4))
def taper(z_mm):
    q = np.clip(np.minimum(z_mm - origin[2], upper[2] - z_mm) / 18, 0, 1)
    return q * q * (3 - 2 * q)

def coordinates(p):
    row = np.clip((p[...,2] - wall_z[0]) / 1.5, 0, n_z-1)
    center = np.interp(row, np.arange(n_z), centers)
    col = np.mod(np.arctan2(p[..., 1] - center, p[..., 0]) * n_phi / (2*np.pi), n_phi)
    return row, col

def periodic(values, row, col):
    limits = np.pad(values, ((0,0),(0,1)), mode="wrap")
    return map_coordinates(limits, [row, col], order=1, mode="nearest", prefilter=False)

def offset(p):
    return periodic(inset_mm, *coordinates(p)) * taper(p[..., 2])

def projected_correction(row, col, error, sigma):
    lo_r, lo_c = np.floor(row).astype(int), np.floor(col).astype(int)
    dr, dc = row - lo_r, col - lo_c
    correction = np.zeros(shape)
    coverage = np.zeros(shape)
    for ar, aw in ((0, 1 - dr), (1, dr)):
        for ac, av in ((0, 1 - dc), (1, dc)):
            rr = np.minimum(lo_r + ar, n_z - 1)
            cc = (lo_c + ac) % n_phi
            w = aw * av
            np.add.at(correction, (rr, cc), error * w)
            np.add.at(coverage, (rr, cc), w)
    blur = lambda values: gaussian_filter(values, sigma, mode=("nearest", "wrap"))
    return blur(correction) / np.maximum(blur(coverage), 0.12)


inset_mm = FRACTION * fat_mm
for attempt in range(2):
    # Desplaza los niveles de distancia por la pared y desvanece lejos de ella.
    print("deforming distance", flush=True)
    zz, yy, xx = np.nonzero((original > -105) & (original < 39))
    p = origin + pitch * np.stack([xx, yy, zz], axis=-1)
    from_surface = project(original, p)
    d = original[zz, yy, xx]
    fade = np.clip(np.minimum((d + 105) / 35, (39 - d) / 25), 0, 1)
    fade = fade * fade * (3 - 2 * fade)
    delta = fade * offset(from_surface) * taper(p[:,2])
    v = d + delta
    changed = (v.astype("<f2") != d)
    quantum = np.where(np.abs(v) <= 15, 1 / 16, 1 / 4)
    v[changed] = np.round(v[changed] / quantum[changed]) * quantum[changed]
    grid[zz, yy, xx] = v.astype("<f2")
    new = grid.astype(np.float32)

    print("updating seed", flush=True)
    new_skin = skin_data.copy()
    all_z = skin["originZMm"] + np.arange(len(skin_data)) * skin["pitchZMm"]
    active_levels = (all_z > origin[2]) & (all_z < upper[2])
    a = 2 * np.pi * np.arange(skin_data.shape[1]) / skin_data.shape[1]
    base_seed = np.dstack((skin_data[active_levels].astype(float), np.broadcast_to(all_z[active_levels,None], skin_data[active_levels].shape[:2])))
    mapped, valid = root_along(new, base_seed, a, -35, 4)
    normal_move = np.linalg.norm(mapped-base_seed, axis=-1)
    print("new radial p50/95/max", np.percentile(normal_move,[50,95,100]), "valid", valid.mean(), flush=True)
    new_skin[active_levels] = np.where((valid & (normal_move > .12))[...,None], np.round(mapped[...,:2] * 2) / 2, base_seed[...,:2])

    print("rebasing wall", flush=True)
    # Descuenta el desplazamiento cutáneo en la misma celda de la carta.
    target_skin, _ = root_along(new, seed, angles, -35, 4)
    old_foot = project(original, target_skin)
    shift = offset(old_foot) * taper(target_skin[...,2])
    rebased = surface.copy()
    # Rebasa las tres distancias sobre el nuevo cero para conservar el grosor del músculo.
    shift = np.maximum(0, np.minimum(shift, (surface[...,0]-SKIN_MM)*.5))
    rebased[known,:3] -= shift[known,None]
    # Proyecta las fascias desde sus puntos LAS anteriores a la carta nueva. La normal que cambió
    # con la piel puede proyectar un mismo punto a otra celda.
    refit = surface.copy()
    skin_nodes = skin0[known]
    normal_nodes = normal[known]
    known_field = known.astype(float)

    def at_distance(dist):
        return skin_nodes - dist[:, None] * normal_nodes

    def sample_charts(field, points, layer_values):
        pos = project(field, points)
        rc = coordinates(pos)
        trustworthy = (pos[:,2] >= wall_z[0]) & (pos[:,2] <= wall_z[-1]) & (periodic(known_field, *rc) > .999)
        return value(field, points), rc, periodic(np.nan_to_num(layer_values), *rc), trustworthy

    for layer in range(3):
        original_values = surface[...,layer]
        original_dist = original_values[known]
        low = np.maximum(0.5, original_dist - 14)
        high = original_dist + 15

        def field_face(p):
            d0, _, expected, valid0 = sample_charts(original, p, original_values)
            return -d0 - expected, valid0

        sign_low, valid_low = field_face(at_distance(low))
        sign_high, valid_high = field_face(at_distance(high))
        valid = valid_low & valid_high & (sign_low < 0) & (sign_high > 0)
        for _ in range(13):
            middle = (low + high) / 2
            val, here = field_face(at_distance(middle))
            high = np.where(val >= 0, middle, high)
            low = np.where(val >= 0, low, middle)
            valid &= here

        fixed = at_distance((low+high)/2)
        dd, (row, col), current, supported = sample_charts(new, fixed, rebased[...,layer])
        error = -dd - current
        valid &= supported & (np.abs(error) < 12)
        error = error[valid]
        adjustment = projected_correction(row[valid], col[valid], error, (1.5, 1.5))
        refit[known,layer] = rebased[known,layer] + adjustment[known]
        print("layer", layer, "anchors", valid.sum(), "before error p50/95", np.percentile(np.abs(error),[50,95]), flush=True)

    rebased = refit
    rebased[known, 0] = np.maximum(rebased[known, 0], 1.6)
    for i in range(1,3):
        rebased[known, i] = np.maximum(rebased[known, i], rebased[known, i-1] + (.08 if i == 1 else 0))

    # Un segundo pase realimenta el error de espesor medido al registrar la fascia sobre la carta nueva.
    # La corrección se suaviza y se limita al entorno de la pared anotada.
    residual = rebased[...,0] - (SKIN_MM + (1 - FRACTION) * (surface[...,0] - SKIN_MM))
    if attempt == 0:
        correction = weighted(np.clip(residual, -4, 4), known, (2.5, 3.5))
        inset_mm = np.maximum(0, inset_mm + correction * w_known * .95)

# Regulariza sólo las correcciones del registro. Los contornos de la carta fuente ya contienen
# la geometría del reborde y no reciben un segundo alisado.
for layer in range(3):
    original_depths = surface[..., layer] - shift
    adjustment = rebased[..., layer] - original_depths
    smoothed = weighted(adjustment, known, (0.7, 2.2))
    rebased[known, layer] = original_depths[known] + smoothed[known]

# Recupera el espacio preperitoneal de ambos flancos. Se toma la diferencia medida al comparar
# el mismo borde de fascia en LAS y se desvanece a lo largo de la piel para evitar un escalón.
for phi, z, width_phi, width_z, mm in ((3.354, -111, 0.055, 9, 1.85), (6.015, -82, 0.115, 11, 0.9)):
    azimuth = np.arctan2(np.sin(angles - phi), np.cos(angles - phi))
    taper_fascia = np.exp(-0.5 * ((azimuth / width_phi)**2 + ((wall_z[:, None] - z) / width_z)**2))
    rebased[known, 1] -= mm * taper_fascia[known]
    rebased[known, 2] -= mm * taper_fascia[known]
rebased[known, 1] = np.maximum(rebased[known, 1], rebased[known, 0] + 0.08)
rebased[known, 2] = np.maximum(rebased[known, 2], rebased[known, 1])

# El registro puede engrosar cuatro nodos junto a una transición. Acota allí la cara externa
# al espesor fuente con un paso de almacenamiento, conservando el orden de las tres caras.
rebased[known, 0] = np.minimum(rebased[known, 0], surface[known, 0] - 0.03125)


def regularize_flank_fascia(wall):
    """Idealiza la forma en la ventana renal oblicua sobre la carta del TAC ya registrada."""
    phi = np.broadcast_to(angles, shape)
    z = np.broadcast_to(wall_z[:, None], shape)
    u, v = (phi - 3.30) / 0.2, (z + 125) / 36
    basis = np.stack((np.ones(shape), u, v, u * u, u * v, v * v), axis=-1)
    fit = known & (phi > 2.97) & (phi < 3.67) & (z > -182) & (z < -77)
    weights = np.exp(-0.5 * (u[fit] ** 2 + v[fit] ** 2))
    outer = wall[..., 0]
    geometry = np.linalg.lstsq(basis[fit] * weights[:, None], outer[fit] * weights, rcond=None)[0]

    def edge(low, high, coordinate):
        t = np.clip((coordinate - low) / (high - low), 0, 1)
        return t * t * (3 - 2 * t)

    blend = (edge(2.99, 3.13, phi) - edge(3.56, 3.68, phi)) * (edge(-181, -163, z) - edge(-97, -80, z))
    selected = known & (blend > 0)
    delta = np.sum(basis[selected] * geometry, axis=-1) - outer[selected]
    # Límite gradual de 4 mm. La cara posterior y la interfaz peritoneal conservan su posición.
    fitted = outer[selected] + 4 * np.tanh(delta / 4) * blend[selected]
    outer[selected] = np.clip(fitted, 1.55, wall[selected, 1] - 0.125)


# Parte de la carta empaquetada tras el registro. La segunda cuantización conserva los nodos de fuera de la banda.
rebased = rebased.astype("<f2").astype(np.float32)
regularize_flank_fascia(rebased)

# El contenedor de reserva mantiene la carta, el mapa E y las rampas en sus offsets previos.
spec = importlib.util.spec_from_file_location("wall_derived", tools / "s0028-wall-derived.py")
derived = importlib.util.module_from_spec(spec)
spec.loader.exec_module(derived)
wall = derived.load("wall")
payload = wall.tile_surface(rebased.astype("<f2")).tobytes() + chart[tile_bytes:]
if len(payload) != t["payloadBytes"] or np.any(surface[...,3] != rebased[...,3]):
    raise ValueError("Códigos de procedencia o tamaño de carta distintos de la fuente")
new_skin_raw = new_skin.tobytes()
block, derived_stats = derived.derive_block(rebased.astype("<f2"), derived.skin_seeds(new_skin, skin))
capacity_file = "annotation-capacity.gzip.bin"
capacity_raw = bytearray(gzip.decompress((root / capacity_file).read_bytes()))
magic, count = struct.unpack_from("<4sI", capacity_raw)
if magic != b"S28C" or sha(capacity_raw) != manifest["capacity"]["sha256"]:
    raise ValueError("Reserva fuente distinta")
header = json.loads(capacity_raw[8:8+count])
part = next(p for p in header["parts"] if p["name"] == "wall")
start = part["offsetBytes"]
if start != 4096 or len(payload) + len(block) > part["bytes"]:
    raise ValueError("La carta excede su reserva de pared")
capacity_raw[start:start+len(payload)+len(block)] = payload + block

def archive(file, raw):
    gz = gzip.compress(raw, compresslevel=9, mtime=0)
    if gzip.decompress(gz) != raw:
        raise ValueError("Gzip distinto al reabrir " + file)
    (args.destination / file).write_bytes(gz)
    return dict(rawBytes=len(raw), gzipBytes=len(gz), sha256Gzip=sha(gz), sha256Raw=sha(raw))

abdominal_file = "abdominal-direct.gzip.bin"
record.update(archive(abdominal_file, atlas))
thoracic_file = "thoracic-direct.gzip.bin"
chest = (root / thoracic_file).read_bytes()
thoracic = next(asset for asset in manifest["packing"]["assets"] if asset["name"] == "thoracic")
thoracic.update(gzipBytes=len(chest), sha256Gzip=sha(chest), sha256Raw=sha(gzip.decompress(chest)))
skin.update(archive(skin["file"], new_skin_raw))
depth_raw = grid.tobytes()
compressed_depth = gzip.compress(depth_raw, compresslevel=9, mtime=0)
depth.update(gzipBytes=len(compressed_depth), sha256Raw=sha(depth_raw), sha256Gzip=sha(compressed_depth))
t.update(payloadSha256=sha(payload), annotationId="s0028-P2-R1C-surface-v1-paniculo")
part["annotationId"] = t["annotationId"]
header_bytes = json.dumps(header, separators=(",", ":")).encode()
if len(header_bytes) + 8 > start:
    raise ValueError("Cabecera de reserva demasiado grande")
capacity_raw[:start] = bytes(start)
struct.pack_into("<4sI", capacity_raw, 0, magic, len(header_bytes))
capacity_raw[8:8+len(header_bytes)] = header_bytes
capacity = archive(capacity_file, capacity_raw)
manifest["capacity"].update(downloadBytes=capacity["gzipBytes"], sha256=capacity["sha256Raw"],
                            sha256Gzip=capacity["sha256Gzip"], compressionCredit=capacity["rawBytes"]-capacity["gzipBytes"])
wall_derived = manifest["wallP2Derived"]
wall_derived.update(payloadSha256=t["payloadSha256"], sha256=sha(block))
wall_derived["eMap"]["nodesWithE"] = derived_stats["uNodesWithE"]
solids = manifest["p3Solids"]
solids["p2DerivedSha256"] = wall_derived["sha256"]
pins = {abdominal_file: record, thoracic_file: thoracic, capacity_file: capacity, skin["file"]: skin}
for file in manifest["files"]:
    if file["file"] in pins:
        pin = pins[file["file"]]
        file.update(bytes=pin["gzipBytes"], sha256=pin["sha256Gzip"])
manifest["wallIdealization"] = {"subcutaneousRemaining": 1 - FRACTION}
pretty = json.dumps(manifest, indent=2, ensure_ascii=False)
# El manifiesto fuente conserva la entrada P3 en una línea para caber en su presupuesto.
pretty_solids = json.dumps(solids, indent=2, ensure_ascii=False).replace("\n", "\n  ")
compact_solids = json.dumps(solids, separators=(",", ":"), ensure_ascii=False)
content = (pretty.replace(pretty_solids, compact_solids, 1) + "\n").encode()
(args.destination / "candidate-manifest.bin").write_bytes(content)

thickness0 = surface[known, 0] - SKIN_MM
thickness1 = rebased[known, 0] - SKIN_MM
report = {
    "annotatedNodes": int(known.sum()),
    "percentiles": [5, 50, 95, 100],
    "originalFatMm": np.percentile(thickness0, [5, 50, 95, 100]).tolist(),
    "idealizedFatMm": np.percentile(thickness1, [5, 50, 95, 100]).tolist(),
    "fractionRemaining": np.percentile(thickness1 / thickness0, [5, 50, 95, 100]).tolist(),
    "radialInsetMm": np.percentile(normal_move, [5, 50, 95, 100]).tolist(),
    "atlasGzipBytes": record["gzipBytes"],
    "skinGzipBytes": skin["gzipBytes"],
    "capacityGzipBytes": capacity["gzipBytes"],
    "manifestBytes": len(content),
}
(args.destination / "paniculo.json").write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(report, indent=2))
