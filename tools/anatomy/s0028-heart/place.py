# Nodos de la malla promedio llevados al modelo con la deformación suave; medidas de los planos valvulares y del saco
import sys, json, numpy as np
from scipy import ndimage as nd

A, REG, WP, F, out = sys.argv[1:6]
d = np.load(A)
r = np.load(REG)
w = np.load(WP)
u = w["u"]
lo = w["lo"]
H = float(w["mm"])
y = (d["P"] * [1, -1, 1]) @ r["M"].T + r["t"]
x = y.copy()
U = lambda p: np.stack([nd.map_coordinates(u[..., a], ((p - lo) / H).T, order=1, mode="nearest") for a in range(3)], -1)
for i in range(60):
    x = x + 0.6 * (y - U(x) - x)
print("residuo", np.abs(x + U(x) - y).max())
C = d["C"]
ID = d["ID"]
np.savez(out, x=x.astype(np.float32))
g = json.load(open(F + "/grid.json"))
n = g["n"]
hs = np.fromfile(F + "/heart.f32", np.float32).reshape(n[::-1]).transpose(2, 1, 0)


def region(i):
    return np.unique(C[ID == i])


for i, nm in {
    7: "mitral",
    8: "tricuspide",
    9: "aortica",
    10: "pulmonar",
    16: "VCS",
    17: "VCI",
    12: "VPSI",
    13: "VPII",
    14: "VPID",
    15: "VPSD",
}.items():
    p = x[region(i)]
    c = p.mean(0)
    s, v = np.linalg.eigh(np.cov((p - c).T))
    print(nm, "c", c.round(1), "n", v[:, 0].round(3), "ejes", (2 * np.sqrt(s[::-1])).round(1), "e1", v[:, 2].round(3))
Z = d["Z"]
lv = region(1)
ap = x[lv][Z[lv] < 0.02].mean(0)
print("apex", ap.round(1))
for i, nm in {1: "VI", 2: "VD", 3: "AI", 4: "AD"}.items():
    p = x[region(i)]
    v = nd.map_coordinates(hs, ((p - g["lo"]) / g["mm"]).T, order=1)
    print(
        nm,
        "distancia al saco (max y percentiles de la cara externa)",
        np.percentile(v, [50, 90, 95, 99, 100]).round(1),
        "fuera",
        (v > 0).mean().round(3),
    )
