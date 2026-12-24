# Etiquetas completas del promedio: paredes (ID) y sangre 101 VI 102 VD 103 AI 104 AD 105 Ao 106 Pu
import sys, numpy as np
from scipy import ndimage as nd

d = np.load(sys.argv[1])
lab = d["lab"].astype(np.uint8)
lo = d["lo"]
h = float(d["h"])
B = nd.binary_dilation(lab > 0)
L, k = nd.label(~B)
seeds = {101: [23, -1, -7], 102: [-10, 28, -7], 103: [-15, -30, 34]}
S = np.zeros(lab.shape, np.int32)
sz = np.bincount(L.ravel())
out = L == 1
S[out] = 1
for v, c in seeds.items():
    best = min(
        (i for i in range(2, k + 1) if sz[i] > 2000),
        key=lambda i: np.linalg.norm(np.array(nd.center_of_mass(L == i)) * h + lo - c),
    )
    S[L == best] = v
# AD: con más dilatación
B2 = nd.binary_dilation(lab > 0, iterations=2)
L2, k2 = nd.label(~B2)
s2 = np.bincount(L2.ravel())
b = min(
    (i for i in range(1, k2 + 1) if s2[i] > 2000),
    key=lambda i: np.linalg.norm(np.array(nd.center_of_mass(L2 == i)) * h + lo - [-45, -2, 13]),
)
S[out & nd.binary_dilation(L2 == b, iterations=1) & ~B] = 104


# luces de los grandes vasos: relleno por cortes z de su pared
def lumen(wall, axes=(2,)):
    o = np.zeros_like(wall)
    for ax in axes:
        w = np.moveaxis(wall, ax, 0)
        f = np.array([nd.binary_fill_holes(nd.binary_closing(np.pad(s, 3), iterations=2))[3:-3, 3:-3] for s in w])
        o |= np.moveaxis(f, 0, ax)
    return o & ~wall


ao = lumen((lab == 5) | (lab == 9))
pu = lumen((lab == 6) | (lab == 10))
# crecimiento geodésico hasta la pared
from skimage.segmentation import watershed

S[(S == 1) & (ao | pu)] = 0
S[ao & (S == 0) & nd.binary_erosion(ao | (lab == 5) | (lab == 9), iterations=2)] = 105
S[pu & (S == 0) & nd.binary_erosion(pu | (lab == 6) | (lab == 10), iterations=2)] = 106
W = watershed(np.zeros(lab.shape, np.uint8), markers=S, mask=lab == 0, connectivity=1)
full = lab.astype(np.int16).copy()
m = lab == 0
full[m] = np.where(W[m] == 1, 0, W[m])
for v in range(101, 107):
    print(v, "ml", round((full == v).sum() * h**3 / 1000, 1), (np.array(nd.center_of_mass(full == v)) * h + lo).round(1))
np.savez_compressed(sys.argv[2], full=full.astype(np.uint8), att=d["att"], lo=lo, h=h)
