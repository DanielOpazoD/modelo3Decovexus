import sys, json, numpy as np, nibabel as nib
from scipy import ndimage as nd
from itertools import product

D, F = sys.argv[1:3]
g = json.load(open(F + "/grid.json"))
lo = np.array(g["lo"])
n = g["n"]
mm = g["mm"]
L = np.fromfile(F + "/liver.f32", np.float32).reshape(n[::-1]).transpose(2, 1, 0) < 0
im = nib.load(D + "/liver.nii.gz")
a = (np.asarray(im.dataobj) > 0).astype(np.float32)
inv = np.linalg.inv(im.affine)
G = np.stack(np.meshgrid(*[lo[i] + mm * np.arange(n[i]) for i in range(3)], indexing="ij"), -1)[2:-2:2, 2:-2:2, 2:-2:2]
Ls = L[2:-2:2, 2:-2:2, 2:-2:2]


def dice(T):
    b = nd.map_coordinates(a, np.moveaxis(nib.affines.apply_affine(inv, (G - T) * [-1, 1, 1]), -1, 0), order=1) > 0.5
    return 2 * (b & Ls).sum() / (b.sum() + Ls.sum())


t = np.array([-4, -148.875, -390.625])
s = 3.0
b = (dice(t), t)
while s > 0.1:
    for d in product((-1, 0, 1), repeat=3):
        q = t + np.array(d) * s
        v = dice(q)
        if v > b[0]:
            b = (v, q)
    if np.allclose(b[1], t):
        s /= 2
    t = b[1]
print(b)
