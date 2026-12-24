# Rasteriza la malla ya en el modelo a 0,6 mm; separa cavidades con semillas; guarda etiquetas y coordenadas ventriculares
import sys, numpy as np
from scipy import ndimage as nd
from skimage.segmentation import watershed

A, ME, out = sys.argv[1:4]
h = 0.6
d = np.load(A)
P = np.load(ME)["x"].astype(np.float64)
C = d["C"]
ID = d["ID"]
AT = np.stack([d["RHO"], d["Z"]], 1)
lo = np.array([-48.0, -36.0, -26.0])
n = np.array([232, 192, 190])
lab = np.zeros(n, np.uint8)
att = np.full((*n, 2), -9, np.float32)
T = (P[C] - lo) / h
mn = np.maximum(np.ceil(T.min(1) - 1e-4).astype(int), 0)
mx = np.minimum(np.floor(T.max(1) + 1e-4).astype(int), n - 1)
ext = mx - mn + 1
E = np.stack([T[:, 1] - T[:, 0], T[:, 2] - T[:, 0], T[:, 3] - T[:, 0]], 2)
D = np.linalg.det(E)
print("invertidos", (np.sign(D) != np.sign(np.median(D))).mean())
I = np.linalg.inv(E)
K = np.minimum(ext.max(0), 14)
order = np.argsort((ID >= 5).astype(int), kind="stable")
for a in range(K[0]):
    sa = np.where(ext[:, 0] > a)[0]
    for b in range(K[1]):
        sb = sa[ext[sa, 1] > b]
        for c in range(K[2]):
            s = sb[ext[sb, 2] > c]
            if not len(s):
                break
            q = mn[s] + np.array([a, b, c])
            w = np.einsum("nij,nj->ni", I[s], q - T[s, 0])
            w0 = 1 - w.sum(1)
            ok = (w > -2e-3).all(1) & (w0 > -2e-3)
            s = s[ok]
            q = q[ok]
            W = np.concatenate([w0[ok, None], w[ok]], 1)
            lab[q[:, 0], q[:, 1], q[:, 2]] = ID[s]
            att[q[:, 0], q[:, 1], q[:, 2]] = np.einsum("ni,nij->nj", W, AT[C[s]])
ctr = {i: P[np.unique(C[ID == i])].mean(0) for i in range(1, 25)}
free = lab == 0
dist = nd.distance_transform_edt(free) * h
L, k = nd.label(dist > 2.2)
sz = np.bincount(L.ravel())
S = np.zeros(n, np.int32)
cand = [i for i in range(1, k + 1) if sz[i] > 3000]
com = {i: np.array(nd.center_of_mass(L == i)) * h + lo for i in cand}
seed = {
    101: ctr[7] + 0.45 * (ctr[1] - ctr[7]) * 1.6,
    102: ctr[8] + np.array([0.665, 0.724, -0.18]) * 20,
    103: ctr[7] + np.array([-0.67, -0.65, 0.35]) * 18,
    104: ctr[8] - np.array([0.665, 0.724, -0.18]) * 18,
}
S[L == 1] = 1
for v, p in seed.items():
    i = L[tuple(np.round((p - lo) / h).astype(int))]
    print(v, "semilla", p.round(1), "comp", i, "ml", sz[i] * h**3 / 1000)
    S[L == i] = v if i > 1 else S[L == i]


def lumen(w, ax=2):
    q = np.moveaxis(w, ax, 0)
    f = np.array([nd.binary_fill_holes(nd.binary_closing(np.pad(s, 6), iterations=4))[6:-6, 6:-6] for s in q])
    return np.moveaxis(f, 0, ax) & ~w


ao = lumen((lab == 5) | (lab == 9))
pu = lumen((lab == 6) | (lab == 10)) | lumen((lab == 6) | (lab == 10), 0)
for m, v in ((ao, 105), (pu, 106)):
    S[m & (S == 1)] = 0
    S[m & (dist > 1.2) & (S == 0)] = v
W = watershed(np.zeros(n, np.uint8), markers=S, mask=free, connectivity=1)
full = lab.copy()
full[free] = np.where(W[free] <= 1, 0, W[free])
for v in range(101, 107):
    print(v, "ml", round((full == v).sum() * h**3 / 1000, 1))
np.savez_compressed(out, full=full, att=att.astype(np.float16), lo=lo, h=h, ctr=np.array([ctr[i] for i in range(1, 25)]))
