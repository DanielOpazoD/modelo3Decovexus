"""Corazón sano de s0028: campos estáticos en telediástole y desplazamiento a telesístole.
build.py malla-colocada.npz salida.npz"""

import sys, json, numpy as np
from scipy import ndimage as nd
from concurrent.futures import ThreadPoolExecutor as TP

HI, OUT = sys.argv[1:3]
d = np.load(HI)
f = d["full"]
lo = d["lo"]
h = float(d["h"])
n = np.array(f.shape)
ctr = {i + 1: c for i, c in enumerate(d["ctr"])}
pool = TP(8)
unit = lambda v: v / np.linalg.norm(v)


def edt(m):
    return nd.distance_transform_edt(m).astype(np.float32) * h


def sdf(m, s=0.8):
    return nd.gaussian_filter(edt(~m) - edt(m), s / h)


X = np.stack(np.meshgrid(*[(lo[a] + h * np.arange(n[a])).astype(np.float32) for a in range(3)], indexing="ij"), -1)
M, T, AV, PV = ctr[7], ctr[8], ctr[9], ctr[10]
Z = d["att"][..., 1]
A = X[(f == 1) & (Z >= 0) & (Z < 0.02)].mean(0)
e = unit(A - M)
Lb = (A - M) @ e
sh = unit((T - M) - ((T - M) @ e) * e)
ih = np.cross(e, sh)
ih *= np.sign(ih @ [0, -0.3, -1.0])
print("apex", A.round(1), "e", e.round(3), "L", Lb.round(1), "septal", sh.round(3), "inferior", ih.round(3))
jobs = dict(
    lv=np.isin(f, [101]),
    rv=f == 102,
    la=f == 103,
    ra=f == 104,
    ao=f == 105,
    pu=f == 106,
    lvo=np.isin(f, [101, 1]),
    out=np.isin(f, [1, 2, 3, 4, 7, 8, 9, 10, 101, 102, 103, 104, 5, 6, 105, 106]),
)
S = dict(zip(jobs, pool.map(lambda k: sdf(jobs[k]), jobs)))
# el VI del atlas promedio, llevado a esta persona, queda con la pared gruesa de un remodelado concéntrico: la cavidad gana LV_GAIN mm
# hacia dentro de la pared, sin tocar el epicardio ni los 12 mm de debajo del anillo
LV_GAIN = 1.5
S["lv"] = S["lv"] - LV_GAIN * np.clip(((X - A) @ -e < Lb - 12) + np.clip((Lb - (X - A) @ -e) / 12, 0, 1), 0, 1)
# ---- coordenadas
R = X - M
ht = Lb - (R @ e)
s = R @ sh
i_ = R @ ih  # altura sobre el ápex, lateral (septal +) e inferior
P0 = M - e * 0
seg = Lb - 20.0
tt = np.clip(R @ e, -60, seg)
rv = R - tt[..., None] * e
r = np.linalg.norm(rv, axis=-1)
rh = rv / np.maximum(r, 1e-3)[..., None]
phi = np.degrees(np.arctan2(rv @ ih, rv @ sh)) % 360  # 0 tabique, 90 inferior, 180 lateral, 270 anterior
z = np.clip(ht / Lb, 0, 1.6)
smin = lambda a, b, k: np.minimum(a, b) - np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
smax = lambda a, b, k: -smin(-a, -b, k)


def cap(p, q, ra, rb):
    b = q - p
    t = np.clip(((X - p) @ b) / (b @ b), 0, 1)
    return np.linalg.norm(X - p - t[..., None] * b, axis=-1) - (ra + (rb - ra) * t)


def surf(hz, ph, frac, ch="lv"):
    """Punto a una altura hz (fracción) y ángulo ph del eje del VI, a frac del radio endocárdico"""
    c = M + e * (1 - hz) * Lb
    dr = np.cos(np.radians(ph)) * sh + np.sin(np.radians(ph)) * ih
    q = c + np.outer(np.arange(0, 45, 0.3), dr)
    v = nd.map_coordinates(S[ch], ((q - lo) / h).T, order=1)
    k = np.argmax(v > 0) if ch == "lv" else 0
    return c + dr * q.shape[0] * 0 + dr * np.arange(0, 45, 0.3)[k] * frac


rng = np.random.default_rng(28)


def noise(q, seed, n0=(64, 64, 64)):
    g = np.random.default_rng(seed).standard_normal(n0).astype(np.float32)
    g = nd.gaussian_filter(g, 0.55, mode="wrap")
    g /= g.std()
    return nd.map_coordinates(g, np.moveaxis(q, -1, 0), order=1, mode="grid-wrap")


# ---- sangre del VI: papilares y trabéculas
lv = S["lv"].copy()
wa = np.clip((0.62 - z) / 0.35, 0, 1)
lat = 0.5 - 0.5 * np.cos(np.radians(phi))
rid = noise(np.stack([phi / 360 * 64 * 0.36, z * 64 * 0.055 + phi * 0.004, r * 0 + 3], -1), 1)
rid2 = noise(np.stack([phi / 360 * 64 * 0.62, z * 64 * 0.24, r * 0 + 9], -1), 2)
near = np.exp(-np.maximum(-lv - 1, 0) / 3)
lv += near * (
    wa * (2.1 * np.abs(rid) + 1.1 * np.abs(rid2) - 0.5) * (0.45 + 0.55 * lat)
    + (1 - wa) * (0.2 + 0.8 * lat) * np.clip((0.95 - z) / 0.15, 0, 1) * (0.95 * np.abs(rid) + 0.35 * rid2)
)
pm = []
for ph, hb, ht_ in ((198, 0.36, 0.66), (82, 0.34, 0.64)):  # anterolateral y posteromedial
    base = surf(hb, ph, 1.02)
    mid = surf((hb + ht_) / 2, ph, 0.74)
    tip = surf(ht_, ph, 0.56)
    pm.append(tip)
    side = np.cross(e, unit(mid - M - ((mid - M) @ e) * e))
    D = smin(cap(base, mid, 4.4, 4.0), cap(mid, tip, 4.0, 2.6), 1.5)
    D = smin(D, cap(mid + side * 2.2, tip + side * 2.8 - e * (-1), 2.6, 1.7), 2.0)
    lv = smax(lv, -D, 2.2)
# ---- sangre del VD: trabéculas, banda moderadora y papilar anterior
rvv = S["rv"].copy()
zr = np.clip(ht / Lb, 0, 1.3)
far = np.clip((S["lvo"] - 3) / 8, 0, 1)
q = np.stack([(X @ ih) / 7.5, (X @ e) / 20, (X @ sh) / 9], -1)
rn = noise(q, 5)
rn2 = noise(q * 1.7, 6)
nr = np.exp(-np.maximum(-rvv - 1, 0) / 3.5)
amp = np.clip((0.98 - zr) / 0.35, 0, 1)
rvv += nr * amp * ((0.5 + 1.1 * far) * (1.7 * np.abs(rn) + 0.9 * np.abs(rn2) - 0.4))


def ray(p, dr, ch, sgn=1):
    t = np.arange(0, 60, 0.3)
    v = nd.map_coordinates(S[ch], ((p + np.outer(t, dr) - lo) / h).T, order=1)
    return p + dr * t[np.argmax(v > 0)]


cR = X[f == 102].mean(0)
rvl = []
c = M + e * Lb * 0.52 + 0
w = unit((cR - c) - ((cR - c) @ e) * e)
start = cR + e * 8
sept = ray(start, -w, "rv")
fw = ray(start + e * 7 + ih * 5, w, "rv")
band = smin(cap(sept, (sept + fw) / 2 + e * 2.5, 1.9, 1.7), cap((sept + fw) / 2 + e * 2.5, fw, 1.7, 2.3), 1.0)
ptip = T + (fw - T) * 0.52
pap = cap(fw, ptip, 3.3, 2.0)
rvv = smax(smax(rvv, -band, 1.8), -pap, 2.0)
# ---- aurículas: tabique con fosa oval, cresta y válvula de Eustaquio
la, ra = S["la"].copy(), S["ra"].copy()
rough = noise(X / 5.5, 11)
la += 0.35 * rough
ra += np.exp(-np.maximum(-ra - 1, 0) / 3) * 0.6 * rough
gap = la + ra
ias = (np.abs(la - ra) < 2) & (gap < 9) & (ht > Lb + 8)
I = X[ias].mean(0) if ias.any() else (ctr[3] + ctr[4]) / 2
print("tabique interauricular", I.round(1), "grosor", np.percentile(gap[ias], [5, 50, 95]).round(1))
fo = np.linalg.norm(X - I, axis=-1)
thin = np.exp(-((fo / 8.5) ** 4)) * 0.5 * np.maximum(gap - 1.5, 0)
la -= thin * 1.0
ra -= thin * 1.0
blood = np.minimum.reduce([lv, rvv, la, ra, S["ao"], S["pu"]])
# la valva se dibuja aparte: los planos valvulares son sangre
ivcm = sdf(nd.binary_dilation(f == 17, iterations=2) & ((X - ctr[17]) @ unit(ctr[17] - ctr[4]) > -6), 0.5)
blood = smin(blood, ivcm + 0.6, 1.0)
op = {}
for nm, (c, a, b, k) in dict(
    mv=(M, "lv", "la", 15.5), tv=(T, "rv", "ra", 17.0), av=(AV, "lv", "ao", 10.5), pv=(PV, "rv", "pu", 11.0)
).items():
    nn = (
        unit(
            (
                X[(jobs[a]) & (np.linalg.norm(X - c, axis=-1) < 14)].mean(0)
                - X[(jobs[b]) & (np.linalg.norm(X - c, axis=-1) < 14)].mean(0)
            )
        )
        if (jobs[b] & (np.linalg.norm(X - c, axis=-1) < 14)).any()
        else e
    )
    q = X - c
    ax = q @ nn
    rr = np.linalg.norm(q - ax[..., None] * nn, axis=-1)
    ell = sdf(np.isin(f, [{"mv": 7, "tv": 8, "av": 9, "pv": 10}[nm]]), 0.6)
    op[nm] = (c, nn)
    blood = smin(blood, np.maximum(ell, 0) * 1.0 + np.where(ell < 0, ell, 0), 0.8)
print({k: (v[0].round(1).tolist(), v[1].round(3).tolist()) for k, v in op.items()})
# ---- tronco pulmonar: la malla acaba 4 mm tras la válvula; se prolonga 3 cm hacia atrás, sin tocar la aorta ni la orejuela
nv = op["pv"][1]
hp = (X - PV) @ nv
near_ = (jobs["rv"] | jobs["pu"] | (f == 10)) & (np.linalg.norm(X - PV, axis=-1) < 16) & (np.abs(hp - 3) < 1.5)
p0 = X[near_].mean(0)
td = unit(np.array([-0.1, -0.97, 0.2]))
trunk = cap(p0, p0 + td * 30, 10.5, 10.5)
others = np.minimum.reduce([S["la"], S["ao"], S["lv"], S["ra"]])
blood = smin(blood, smax(trunk, 1.8 - others, 1.0), 1.5)
print("tronco pulmonar", p0.round(2), td.round(3), "área", near_.sum())
# ---- cara externa: corazón cerrado (grasa en los surcos queda fuera)
ext = smin(S["out"], trunk - 1.7, 1.0)
np.savez(
    OUT.replace(".npz", "_land.npz"),
    M=M,
    T=T,
    AV=AV,
    PV=PV,
    A=A,
    e=e,
    sh=sh,
    ih=ih,
    Lb=Lb,
    pm=np.array(pm),
    band=np.array([sept, fw]),
    ptip=ptip,
    I=I,
    **{k + "_n": v[1] for k, v in op.items()}
)
# ---- movimiento -------------------------------------------------------------
FW, FWT = 13.2, 6.0  # lo que avanza el endocardio del VD y lo que engruesa su pared (mm)
Sl = np.interp(s, [-40, -16, 14, 38, 54, 75], [14.5, 14.5, 11.5, 18, 21.5, 22])
Hb = Lb - 1
fl = np.where(ht < Hb, np.clip(ht / Hb, 0, 1) ** 1.08, np.clip(1 - (ht - Hb) / 48.0, 0, 1))
fl = np.where(ht < 0, 0, fl)
long_ = Sl * fl
wb = np.clip((Hb + 8 - ht) / 14, 0, 1)
wb = wb * wb * (3 - 2 * wb)
Ri = np.maximum(r - S["lv"], 4)
Ro = np.maximum(r - S["lvo"], Ri + 3)
lam = 1 - Sl / Hb
dl = np.interp((np.cos(np.radians(phi)) + 1) / 2, [0, 1], [1.8, 0.8]) * np.interp(z, [0, 0.4], [0.3, 1])
# la pared conserva su volumen: por anillos en el cuerpo del VI, por casquetes en la punta. J compensa lo que el suavizado y la rejilla
# de 4 mm quitan al recorrido del endocardio (medido: con 1 perdería un 25 %)
J = 1.35
Rop = Ro - dl
cap_ = np.clip((R @ e - seg) / 6, 0, 1)
ring = lambda rr: np.sqrt(np.maximum(Rop**2 - J * (Ro**2 - rr**2) / lam, 1.0))
dome = lambda rr: np.cbrt(np.maximum(Rop**3 - J * (Ro**3 - rr**3) / lam, 1.0))
q2 = lambda rr: ring(rr) * (1 - cap_) + dome(rr) * cap_
Rip = np.maximum(q2(Ri), 0.38 * Ri)
rn_ = np.where(
    r < Ri, r * Rip / Ri, np.where(r < Ro, np.maximum(q2(r), Rip + (r - Ri) * 1.02), r - dl * np.exp(-np.maximum(r - Ro, 0) / 25))
)
g = r - rn_
rvr = (np.minimum(S["rv"], S["rv"]) < 6) & (r > Ro - 0.5)
tf = np.clip((r - Ro) / np.maximum((r - Ro) - np.minimum(S["rv"], 0), 1.0), 0, 1)
gR = 2.3 + (FW - 2.3) * tf
outR = np.clip(S["rv"] / 3.2, 0, 1)
gR = np.where(S["rv"] > 0, FW - FWT * outR, gR)
side = np.clip((np.cos(np.radians(phi)) + 0.15) / 0.5, 0, 1)
wR = np.clip((r - Ro) / 2.5, 0, 1) * side
g = g * (1 - wR) + gR * wR
tw = np.radians(np.interp(z, [0, 0.5, 1, 1.15], [8, 3, -3, 0])) * np.clip(1 - (r - Ro) / 8, 0, 1)
rot = np.cross(e, rv) * tw[..., None]
DES = e * long_[..., None] - rh * (g * wb)[..., None] + rot * wb[..., None]
# aurículas: vacías en telediástole, llenas en telesístole (la máscara del TAC es un tiempo intermedio)
wA = np.clip((ht - Hb - 3) / 12, 0, 1)
inl = np.ones_like(r)
for k in (16, 17, 12, 13, 14, 15):
    inl = np.minimum(inl, 1 - np.exp(-((np.linalg.norm(X - ctr[k], axis=-1) / 13) ** 2)))


def atr(sd):
    G = np.stack(np.gradient(nd.gaussian_filter(sd, 2 / h), h), -1)
    G /= np.maximum(np.linalg.norm(G, axis=-1), 0.3)[..., None]
    a = np.where(sd < 0, np.clip(1 + sd / 13, 0, 1), np.exp(-np.maximum(sd - 2.5, 0) / 5))
    return -G * a[..., None]


at = (atr(S["la"]) + atr(S["ra"])) * (wA * inl)[..., None]
# la raíz aórtica no se contrae
DED = 2.6 * at
DES = DES - 0.4 * at
sm = lambda D, sg: np.stack(list(pool.map(lambda a: nd.gaussian_filter(D[..., a], sg / h), range(3))), -1)
DED = sm(DED, 1.5)
DES = sm(DES, 1.8)


# ---- salida: rejilla de 1 mm (campos) y de 4 mm (desplazamiento)
def samp(v, p, cv=None):
    return nd.map_coordinates(v, np.moveaxis((p - lo) / h, -1, 0), order=1, mode="nearest")


def vs(D, p):
    return np.stack([samp(D[..., a], p) for a in range(3)], -1)


def inv(D, m, it=40):
    x = m.copy()
    for _ in range(it):
        x = x + 0.7 * (m - vs(D, x) - x)
    return x


PB = 1.15
g1lo = np.array([-40.0, -22.5, -16.5])
g1n = np.array([109, 84, 87])
m1 = np.stack(np.meshgrid(*[g1lo[a] + PB * np.arange(g1n[a], dtype=np.float32) for a in range(3)], indexing="ij"), -1)
xc = inv(DED, m1)
B1 = samp(blood, xc)
E1 = samp(ext, xc)


def redist(v, h):  # vuelve a distancia conservando la isosuperficie subvóxel
    G = np.sqrt(sum(a * a for a in np.gradient(nd.gaussian_filter(v, 0.5), h)))
    near = v / np.clip(G, 0.55, 1.6)
    return np.where(np.abs(v) < 3, near, v)


B1, E1 = redist(B1, PB), redist(E1, PB)
g4lo = np.array([-56.0, -40.0, -28.0])
g4n = np.array([37, 30, 32])
m4 = np.stack(np.meshgrid(*[g4lo[a] + 4.0 * np.arange(g4n[a], dtype=np.float32) for a in range(3)], indexing="ij"), -1)
xs = inv(DES, m4)
U = xs + vs(DED, xs) - m4
ch = np.zeros(f.shape, np.uint8)
for k, v in dict(lv=1, rv=2, la=3, ra=4).items():
    ch[jobs[k]] = v
C1 = nd.map_coordinates(ch, np.moveaxis((xc - lo) / h, -1, 0), order=0)
E0 = E1.copy()
deep = (B1 < -2) & (C1 > 0)
E1 = np.where(deep, -8.0 - C1, np.maximum(E1, -7.5))
np.savez_compressed(OUT, B=B1.astype(np.float32), E=E1.astype(np.float32), C=C1, lo=g1lo, U=U.astype(np.float32), ulo=g4lo)


def Ui(p):
    return np.stack(
        [nd.map_coordinates(U[..., a], np.moveaxis((p - g4lo) / 4, -1, 0), order=1, mode="nearest") for a in range(3)], -1
    )


for t in (0, 0.5, 1.0):
    X_ = m1 + t * Ui(m1)
    c = np.moveaxis((X_ - g1lo) / PB, -1, 0)
    b = nd.map_coordinates(B1, c, order=1) < 0
    c_ = nd.map_coordinates(C1, c, order=0)
    w = nd.map_coordinates(E0, c, order=1) < 0
    print(
        "e",
        t,
        {k: round(float(((c_ == v) & b).sum() * PB**3 / 1000), 1) for k, v in dict(VI=1, VD=2, AI=3, AD=4).items()},
        "total",
        round(float(w.sum() * PB**3 / 1000), 1),
    )
print("U max", np.abs(U).max().round(1))


def st(d):
    a = np.abs(d)
    q = np.where(a < 3, np.round(d * 8) / 8, np.where(a < 6, np.round(d * 2) / 2, np.round(d)))
    return np.clip(q, -12, 8)


json.dump(
    dict(
        fields=dict(lo=g1lo.tolist(), n=g1n.tolist(), mm=PB),
        motion=dict(lo=g4lo.tolist(), n=g4n.tolist(), mm=4),
        land={
            k: np.round(np.array(v, float), 3).tolist()
            for k, v in dict(
                M=M,
                T=T,
                AV=AV,
                PV=PV,
                apex=A,
                e=e,
                sh=sh,
                ih=ih,
                L=Lb,
                papillary=np.array(pm),
                septum=I,
                laC=X[jobs["la"]].mean(0),
                raC=X[jobs["ra"]].mean(0),
                **{k + "_n": v[1] for k, v in op.items()}
            ).items()
        },
    ),
    open(OUT.replace(".npz", ".json"), "w"),
    indent=1,
)
np.stack([st(B1), st(E1)], -1).astype("<f4").tofile(OUT.replace(".npz", "_be.f32"))
(np.round(U * 32) / 32).astype("<f4").tofile(OUT.replace(".npz", "_u.f32"))
