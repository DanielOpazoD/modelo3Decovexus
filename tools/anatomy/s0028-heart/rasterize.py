# Rasteriza los tetraedros a una rejilla LAS de h mm con ID, RHO, PHI, Z, V y separa las cavidades.
import sys, numpy as np
from scipy import ndimage as nd

src, out, h = sys.argv[1], sys.argv[2], float(sys.argv[3])
d = np.load(src)
P = d["P"] * np.array([1, -1, 1], np.float32)
C = d["C"]
ID = d["ID"]
A = np.stack([d["RHO"], d["Z"], d["V"], np.cos(d["PHI"]), np.sin(d["PHI"])], 1)
lo = np.floor(P.min(0)) - 6
n = (np.ceil((P.max(0) + 6 - lo) / h) + 1).astype(int)
print("lo", lo, "n", n)
lab = np.zeros(n, np.uint8)
att = np.zeros((*n, 5), np.float32)
cnt = np.zeros(n, np.uint8)
T = (P[C] - lo) / h  # (m,4,3)
mn = np.ceil(T.min(1) - 1e-4).astype(int)
mx = np.floor(T.max(1) + 1e-4).astype(int)
ext = mx - mn + 1
E = np.stack([T[:, 1] - T[:, 0], T[:, 2] - T[:, 0], T[:, 3] - T[:, 0]], 2).astype(np.float64)
I = np.linalg.inv(E)
K = ext.max(0)
print("ext max", K)
for a in range(K[0]):
    for b in range(K[1]):
        for c in range(K[2]):
            s = np.where((ext[:, 0] > a) & (ext[:, 1] > b) & (ext[:, 2] > c))[0]
            if not len(s):
                continue
            q = mn[s] + np.array([a, b, c])
            w = np.einsum("nij,nj->ni", I[s], q - T[s, 0])
            w0 = 1 - w.sum(1)
            ok = (w > -1e-3).all(1) & (w0 > -1e-3)
            s = s[ok]
            q = q[ok]
            W = np.concatenate([w0[ok, None], w[ok]], 1)
            lab[q[:, 0], q[:, 1], q[:, 2]] = ID[s]
            att[q[:, 0], q[:, 1], q[:, 2]] = np.einsum("ni,nij->nj", W, A[C[s]])
bg = lab == 0
L, k = nd.label(bg)
sz = np.bincount(L.ravel())
big = [i for i in np.argsort(-sz) if i and sz[i] * h**3 > 300]
for i in big:
    print(i, "ml", round(sz[i] * h**3 / 1000, 1), "centro", (np.array(nd.center_of_mass(L == i)) * h + lo).round(1))
np.savez_compressed(out, lab=lab, att=att.astype(np.float16), comp=L.astype(np.int32), lo=lo, h=h)
