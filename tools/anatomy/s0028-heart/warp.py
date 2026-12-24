# Deformación suave: x (modelo) -> y=x+u(x) (promedio registrado) que casa las cámaras; sigma del campo en mm
import sys, numpy as np
from scipy import ndimage as nd
from concurrent.futures import ThreadPoolExecutor as TP

A, REG, S28, out, sig, its = sys.argv[1:7]
sig = float(sig)
its = int(its)
sdf = lambda m, h: (nd.distance_transform_edt(~m) - nd.distance_transform_edt(m)) * h
s = np.load(S28)
lo = s["lo"]
mm = float(s["mm"])
st = 2
r = np.load(REG)
Mi = np.linalg.inv(r["M"])
t = r["t"]
sc = np.cbrt(np.linalg.det(r["M"]))
d = np.load(A)
f = d["full"]
L = d["lo"]
h = float(d["h"])
import json

F = sys.argv[7]
g = json.load(open(F + "/grid.json"))
gn = g["n"]
hs = np.fromfile(F + "/heart.f32", np.float32).reshape(gn[::-1]).transpose(2, 1, 0)
GG = np.stack(np.meshgrid(*[lo[a] + mm * np.arange(s["LV"].shape[a]) for a in range(3)], indexing="ij"), 0)
sac = nd.map_coordinates(hs, (GG - np.array(g["lo"])[:, None, None, None]) / g["mm"], order=1, mode="nearest") - 99
# la máscara del TAC de VD y aurículas incluye su pared: se casan caras externas, siempre dentro del saco
K = dict(
    LV=([101], 1.0, None), RV=([102, 2], 1.1, 1.3), LA=([103, 3], 1.0, 1.3), RA=([104, 4], 1.0, 1.3), EPI=([101, 1], 1.0, 1.6)
)
s = {k: s[k] for k in ("LV", "RV", "LA", "RA", "MY")}
tg = dict(
    LV=s["LV"],
    RV=s["RV"],
    LA=s["LA"],
    RA=s["RA"],
    EPI=nd.binary_closing(np.pad(s["LV"] | s["MY"], 8), iterations=4)[8:-8, 8:-8, 8:-8],
)
ep = tg["EPI"] | s["RV"]
Sd = {}
Rd = {}
for k, (i, w, m) in K.items():
    q = sdf(tg[k], mm)
    if m is not None:
        q = np.maximum(q, sac + m)
    Sd[k] = np.clip(nd.gaussian_filter(q, 0.8)[::st, ::st, ::st], -9, 9).astype(np.float32)
    Rd[k] = np.clip(nd.gaussian_filter(sdf(np.isin(f, i), h) * sc, 1.0), -9, 9).astype(np.float32)
G = np.stack(np.meshgrid(*[lo[a] + mm * st * np.arange(Sd["LV"].shape[a]) for a in range(3)], indexing="ij"), -1).astype(
    np.float32
)
u = np.zeros_like(G)
H = mm * st
gR = {k: [g / (h * sc) for g in np.gradient(v)] for k, v in Rd.items()}
Mr = r["M"] / sc  # rotación


def one(k):
    X = ((G + u - t) @ Mi.T - L) / h
    c = np.moveaxis(X, -1, 0)
    v = nd.map_coordinates(Rd[k], c, order=1, mode="nearest")
    gr = np.stack([nd.map_coordinates(g, c, order=1, mode="nearest") for g in gR[k]], -1) @ Mr.T
    e = v - Sd[k]
    near = (np.abs(Sd[k]) < 8.5) | (np.abs(v) < 8.5)
    return K[k][1] * (e * near)[..., None] * gr, np.abs(e[np.abs(Sd[k]) < 1.6]).mean()


al = ep | s["LA"] | s["RA"]
far = nd.distance_transform_edt(~al)[::st, ::st, ::st] * mm
keep = (1 - 0.12 * np.clip((far - 6) / 12, 0, 1) - 0.004)[..., None]
core = al[::st, ::st, ::st]
with TP(5) as ex:
    for it in range(its):
        R = list(ex.map(one, K))
        F = sum(x[0] for x in R)
        s_ = max(sig * (1.8 - it / its * 0.8), sig)
        u -= 1.1 * np.stack([nd.gaussian_filter(F[..., a], s_ / H) for a in range(3)], -1) * 2.2
        u *= keep
        if it % 12 == 0 or it == its - 1:
            print(it, np.round([x[1] for x in R], 2), "max u", np.abs(u).max().round(1))
J = np.stack([np.stack(np.gradient(u[..., a], H), -1) for a in range(3)], -2) + np.eye(3)
dj = np.linalg.det(J)
print(
    "jac",
    dj.min().round(2),
    dj.max().round(2),
    "en el corazon",
    np.percentile(dj[core], [0, 2, 50, 98, 100]).round(2),
    "u",
    np.percentile(np.linalg.norm(u, axis=-1)[core], [50, 95, 100]).round(1),
)
np.savez_compressed(out, u=u, lo=lo, mm=H)
