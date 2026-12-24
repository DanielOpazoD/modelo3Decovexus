import sys, json, numpy as np, nibabel as nib
from scipy import ndimage as nd, optimize as op
from scipy.spatial.transform import Rotation as Ro

A, D, F, out = sys.argv[1:5]
T = np.array([float(v) for v in sys.argv[5].split(",")])
sdf = lambda m, h: (nd.distance_transform_edt(~m) - nd.distance_transform_edt(m)) * h
# s0028 en rejilla del modelo a 1,5 mm
lo = np.array([-70.0, -60.0, -45.0])
n = np.array([115, 95, 100])
mm = 1.5
G = np.stack(np.meshgrid(*[lo[a] + mm * np.arange(n[a]) for a in range(3)], indexing="ij"), -1)


def load(nm):
    im = nib.load(f"{D}/{nm}.nii.gz")
    a = (np.asarray(im.dataobj) > 0).astype(np.float32)
    a = nd.gaussian_filter(a, 0.7)
    ras = (G - T) * [-1, 1, 1]
    ijk = nib.affines.apply_affine(np.linalg.inv(im.affine), ras)
    return nd.map_coordinates(a, np.moveaxis(ijk, -1, 0), order=1) > 0.5


S = {
    k: load(v)
    for k, v in dict(
        LV="heart_ventricle_left",
        RV="heart_ventricle_right",
        LA="heart_atrium_left",
        RA="heart_atrium_right",
        MY="heart_myocardium",
        AO="aorta",
        PA="pulmonary_artery",
        IVC="inferior_vena_cava",
    ).items()
}
np.savez_compressed(out + "_s0028.npz", lo=lo, mm=mm, **S)
Sd = {k: np.clip(sdf(v, mm), -12, 12) for k, v in S.items()}
d = np.load(A)
f = d["full"]
L = d["lo"]
h = float(d["h"])
R = {"LV": f == 101, "RV": f == 102, "LA": f == 103, "RA": f == 104, "MY": f == 1, "AO": (f == 105)}
c = np.array([-5.0, 5.0, 5.0])
Q = {k: (np.argwhere(v) * h + L - c)[::23] for k, v in R.items()}
Qd = {k: np.clip(sdf(v, h), -12, 12) for k, v in R.items()}
Rd = {k: np.array([nd.map_coordinates(Qd[k], ((q + c - L) / h).T, order=1)]) for k, q in Q.items()}
P2 = {k: (np.argwhere(S[k]) * mm + lo)[::5] for k in R}  # puntos de s0028 hacia el promedio
W = dict(LV=1.5, RV=1.2, LA=1, RA=1.2, MY=1, AO=0.25)


def cost(p):
    M = np.exp(p[6]) * Ro.from_rotvec(p[:3]).as_matrix()
    t = p[3:6] * 10
    Mi = np.linalg.inv(M)
    e = 0
    for k, q in Q.items():
        v = nd.map_coordinates(Sd[k], ((q @ M.T + t - lo) / mm).T, order=1, mode="nearest")
        e += W[k] * np.maximum(v + 0, 0).mean()
        u = nd.map_coordinates(Qd[k], (((P2[k] - t) @ Mi.T + c - L) / h).T, order=1, mode="nearest")
        e += (W[k] if k != "AO" else 0) * np.maximum(u, 0).mean()
    return e


c1 = np.mean([np.argwhere(S[k]).mean(0) * mm + lo for k in ("LV", "RV", "LA", "RA")], 0)
c0 = np.mean([q.mean(0) for k, q in Q.items() if k in ("LV", "RV", "LA", "RA")], 0)
best = None
for r in ([0.28, -0.19, -0.09],):
    x = np.r_[r, (c1 - c0 * 0.9) / 10, np.log(0.9)]
    o = op.minimize(cost, x, method="Powell", options=dict(maxiter=6, xtol=1e-3, ftol=1e-4))
    print(np.round(o.fun, 3), np.round(o.x, 3))
    if best is None or o.fun < best.fun:
        best = o
p = best.x
M = np.exp(p[6]) * Ro.from_rotvec(p[:3]).as_matrix()
t = p[3:6] * 10 - M @ c
print("escala", np.exp(p[6]), "giro°", np.degrees(p[:3]))
np.savez(out, M=M, t=t)
Mi = np.linalg.inv(M)
X = ((G - t) @ Mi.T - L) / h
lab = nd.map_coordinates(f, np.moveaxis(X, -1, 0), order=0, mode="constant")
for k, i in dict(LV=101, RV=102, LA=103, RA=104, MY=1).items():
    a = lab == i
    print(
        k,
        "Dice",
        round(2 * (a & S[k]).sum() / (a.sum() + S[k].sum()), 3),
        "ml",
        round(a.sum() * mm**3 / 1000),
        round(S[k].sum() * mm**3 / 1000),
    )
