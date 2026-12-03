"""Radios para la extensión visible del navegador 3D. Uso: script.py ct.nii.gz."""

import json
from pathlib import Path
import sys

import nibabel as nib
import numpy as np
from scipy import ndimage as ndi


manifest = json.loads(Path(__file__).with_name('s0028-case.json').read_text())
ct = nib.load(sys.argv[1])
if list(ct.shape) != manifest['shape'] or not np.allclose(ct.affine, manifest['affineRASmm']):
    raise ValueError('El TAC no coincide con el marco de s0028')
origin = (np.array(manifest['rasToLASmm']) @ ct.affine @ [ct.shape[0] - 1, 0, 0, 1])[:3]
voxels = np.asanyarray(ct.dataobj)[::-1]
angles = np.arange(32) * 2 * np.pi / 32
radius = np.arange(0, 260, 0.5)
for z in [120, 144, 168, 192]:
    index = round((z - origin[2]) / 1.5)
    labels, _ = ndi.label(voxels[:, :, index] > -400)
    counts = np.bincount(labels.ravel())
    counts[0] = 0
    trunk = ndi.binary_fill_holes(labels == counts.argmax())
    coords = np.argwhere(trunk)
    cy = round(origin[1] + 0.75 * (coords[:, 1].min() + coords[:, 1].max()))
    distance = ndi.distance_transform_edt(trunk) - ndi.distance_transform_edt(~trunk)
    x = np.cos(angles[:, None]) * radius
    y = cy + np.sin(angles[:, None]) * radius
    inside = ndi.map_coordinates(distance, [(x - origin[0]) / 1.5, (y - origin[1]) / 1.5], order=1) > 0
    edge = radius[(~inside).argmax(axis=1)] - 0.25
    print([cy, *ndi.gaussian_filter1d(edge, 0.65, mode='wrap').round().astype(int).tolist()])
