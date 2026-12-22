"""Sculpt the people of the Paris 1789 walk into public/models/paris-1789/people.bin.

    python3 scripts/paris-1789/bake-people.py [preview.jpg]

Five Parisians in the dress of 1789, modelled as signed distance fields (so cloth, hats and faces are
rounded, not boxes), meshed by marching cubes and thinned to four versions by distance: a burgher in tailcoat
and cocked hat, a journeyman in trousers and red cap, a market woman in cap and apron, a French Guard with
his musket, and a porter with a back basket. Needs numpy, scikit-image, fast-simplification.

File: uint32 count, then per mesh uint32 vertices, uint32 indices; then per mesh the vertices (int16 x 3
position in mm, int8 x 3 normal, uint8 region | limb << 4, uint8 occlusion, pad) and uint16 indices.
Meshes come in fours, from the nearest version to the furthest. y is up, the figure faces +z, feet at 0.
"""
import struct
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

OUT = Path(__file__).resolve().parents[2] / "public/models/paris-1789/people.bin"
SKIN, COAT, VEST, LEGS, LINEN, LEATHER, HAT, HAIR, SKIRT, APRON, WOOD, RED, STEEL = range(13)
BODY, LLEG, RLEG, LARM, RARM = range(5)
V = lambda *a: np.array(a, float)


def cone(p, a, b, ra, rb, flat=1.0):
    q = p * V(1, 1, 1 / flat)
    a, b = a * V(1, 1, 1 / flat), b * V(1, 1, 1 / flat)
    ab = b - a
    t = np.clip(((q - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(q - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)


def ell(p, c, r):
    q = (p - c) / r
    k0 = np.linalg.norm(q, axis=1)
    k1 = np.linalg.norm(q / r, axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def column(p, ys, rx, rz, cz=None, folds=0, amp=0.0, x0=0.0):
    """A draped column: radii by height, with folds that deepen towards the hem."""
    y = p[:, 1]
    a, b = np.interp(y, ys, rx), np.interp(y, ys, rz)
    z = p[:, 2] - (np.interp(y, ys, cz) if cz is not None else 0)
    x = p[:, 0] - x0
    th = np.arctan2(x, z)
    if folds:
        k = np.clip((ys[-1] - y) / (ys[-1] - ys[0]), 0, 1)
        w = 1 + amp * k * (np.sin(folds * th + 1.3 * np.sin(3 * th)) + 0.4 * np.sin(folds * 2.3 * th + 1))
        a, b = a * w, b * w
    side = (np.hypot(x / a, z / b) - 1) * np.minimum(a, b)
    return np.maximum(side, np.maximum(ys[0] - y, y - ys[-1]))


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


class Figure:
    def __init__(self, p):
        self.p, self.d = p, np.full(len(p), 9.0)
        self.best, self.region, self.limb = np.full(len(p), 9.0), np.zeros(len(p), int), np.zeros(len(p), int)

    def add(self, d, region, limb=BODY, k=0.012):
        self.d = smin(self.d, d, k) if k else np.minimum(self.d, d)
        near = d < self.best
        self.best = np.where(near, d, self.best)
        self.region = np.where(near, region, self.region)
        self.limb = np.where(near, limb, self.limb)

    def head(self, y=1.52, female=False):
        p, c = self.p, V(0, y, 0.015)
        skull = smin(ell(p, c + V(0, 0.03, -0.012), V(0.074, 0.092, 0.092)), ell(p, c + V(0, -0.035, 0.018), V(0.055, 0.075, 0.066)), 0.03)
        nose = cone(p, c + V(0, 0.022, 0.082), c + V(0, -0.018, 0.103), 0.008, 0.0135)
        skull = smin(skull, nose, 0.012)
        skull = smin(skull, cone(p, c + V(-0.034, 0.034, 0.078), c + V(0.034, 0.034, 0.078), 0.007, 0.007), 0.014)
        for s in (-1, 1):
            skull = -smin(-skull, ell(p, c + V(0.029 * s, 0.016, 0.098), V(0.017, 0.011, 0.016)), 0.01)
            skull = np.minimum(skull, ell(p, c + V(0.028 * s, 0.015, 0.071), V(0.013, 0.012, 0.013)))
            skull = smin(skull, ell(p, c + V(0.076 * s, 0.002, -0.008), V(0.012, 0.028, 0.017)), 0.006)
            skull = smin(skull, ell(p, c + V(0.036 * s, -0.02, 0.055), V(0.022, 0.02, 0.022)), 0.02)
        skull = smin(skull, cone(p, c + V(-0.017, -0.047, 0.078), c + V(0.017, -0.047, 0.078), 0.0075, 0.0075), 0.007)
        self.add(skull, SKIN, k=0)
        self.add(cone(p, c + V(0, -0.06, -0.015), V(0, y - 0.17, -0.012), 0.05, 0.056), SKIN, k=0.02)

    def hair(self, y=1.52, queue=True):
        p, c = self.p, V(0, y, 0.015)
        cap = np.maximum(ell(p, c + V(0, 0.028, -0.022), V(0.086, 0.1, 0.098)), -(ell(p, c + V(0, -0.01, 0.1), V(0.07, 0.085, 0.09))))
        self.add(cap, HAIR, k=0.004)
        for s in (-1, 1):
            self.add(cone(p, c + V(0.082 * s, -0.012, -0.04), c + V(0.084 * s, -0.012, 0.015), 0.016, 0.014), HAIR, k=0.006)
        if queue:
            self.add(cone(p, c + V(0, -0.03, -0.095), c + V(0, -0.2, -0.12), 0.022, 0.011), HAIR, k=0.008)
            self.add(ell(p, c + V(0, -0.055, -0.108), V(0.034, 0.014, 0.014)), LEATHER, k=0.002)

    def legs(self, stock=LINEN, trousers=False, sabots=False):
        p = self.p
        for s, limb in ((-1, LLEG), (1, RLEG)):
            hip, knee, foot = V(0.085 * s, 0.86, 0), V(0.092 * s, 0.47, 0.012), V(0.095 * s, 0.085, -0.02)
            if trousers:
                self.add(cone(p, hip, knee, 0.095, 0.075), LEGS, limb, 0.03)
                fold = 0.004 * np.sin(p[:, 1] * 55 + 2 * np.sin(p[:, 0] * 30))
                self.add(cone(p, knee, foot + V(0, 0.09, 0), 0.074, 0.078) + fold, LEGS, limb, 0.02)
                self.add(cone(p, foot + V(0, 0.08, 0), foot, 0.035, 0.034), SKIN, limb, 0.01)
            else:
                self.add(cone(p, hip, knee, 0.092, 0.062), LEGS, limb, 0.03)
                self.add(cone(p, knee + V(0, 0.02, 0), knee + V(0, -0.03, 0), 0.06, 0.054), LEGS, limb, 0.008)
                self.add(cone(p, knee + V(0, -0.02, 0), V(0.093 * s, 0.31, -0.022), 0.047, 0.055), stock, limb, 0.012)
                self.add(cone(p, V(0.093 * s, 0.31, -0.022), foot, 0.054, 0.032), stock, limb, 0.02)
            shoe = smin(ell(p, V(0.1 * s, 0.045, 0.065), V(0.043, 0.036, 0.095)), ell(p, V(0.096 * s, 0.05, -0.025), V(0.036, 0.045, 0.042)), 0.03)
            self.add(np.maximum(shoe, 0.004 - p[:, 1]), WOOD if sabots else LEATHER, limb, 0.006)
            if not trousers and not sabots:
                self.add(ell(p, V(0.099 * s, 0.078, 0.06), V(0.018, 0.009, 0.012)), STEEL, limb, 0)

    def arms(self, region=COAT, cuff=COAT, bend=0.11, out=0.055, short=False, y=1.33, wide=0.19):
        p = self.p
        for s, limb in ((-1, LARM), (1, RARM)):
            sh, el = V(wide * s, y, -0.012), V((wide + out) * s, y - 0.29, -0.035)
            ha = el + V(-0.02 * s, -0.235, bend)
            crease = 0.0035 * np.sin(p[:, 1] * 70 + p[:, 2] * 40)
            self.add(cone(p, sh, el, 0.066, 0.05) + crease, region, limb, 0.025)
            if short:
                self.add(cone(p, el + V(0, 0.02, 0), el, 0.056, 0.058), cuff, limb, 0.004)
                self.add(cone(p, el, ha, 0.037, 0.026), SKIN, limb, 0.01)
            else:
                self.add(cone(p, el, ha, 0.05, 0.043) + crease, region, limb, 0.02)
                self.add(cone(p, ha + (el - ha) * 0.22, ha + (el - ha) * 0.02, 0.054, 0.056), cuff, limb, 0.003)
                self.add(cone(p, ha + (el - ha) * 0.03, ha - (el - ha) * 0.04, 0.037, 0.037), LINEN, limb, 0.002)
            tip = ha + (ha - el) * 0.3
            self.add(cone(p, ha, ha + (ha - el) * 0.16, 0.026, 0.03, 0.8), SKIN, limb, 0.008)
            self.add(cone(p, ha + (ha - el) * 0.16, tip + V(0, 0, 0.012), 0.027, 0.017, 0.7), SKIN, limb, 0.01)
            self.add(cone(p, ha + V(-0.012 * s, -0.012, 0.018), ha + V(-0.02 * s, -0.055, 0.045), 0.01, 0.009), SKIN, limb, 0.006)

    def coat(self, hem=0.56, flare=0.255, region=COAT, buttons=True, lapel=None):
        p = self.p
        ys = [hem, 0.75, 0.93, 1.05, 1.2, 1.33, 1.42]
        body = column(p, ys, [flare, 0.225, 0.178, 0.168, 0.192, 0.195, 0.085], [flare * 0.78, 0.165, 0.125, 0.115, 0.13, 0.12, 0.075], [-0.05, -0.03, -0.005, 0, 0, -0.01, -0.012], 9, 0.045)
        # Cut away in front: open over the waistcoat, wider towards the hem.
        open_w = np.interp(p[:, 1], [hem, 0.95, 1.28, 1.4], [0.24, 0.07, 0.045, 0.02])
        cut = np.maximum(np.abs(p[:, 0]) - open_w, 0.02 - p[:, 2])
        self.add(np.maximum(body, -cut), region, k=0.008)
        # Waistcoat and shirt under it.
        self.add(column(p, [0.8, 0.95, 1.05, 1.2, 1.36], [0.15, 0.158, 0.15, 0.17, 0.09], [0.115, 0.114, 0.106, 0.118, 0.075]), VEST, k=0.004)
        self.add(cone(p, V(0, 1.395, 0.0), V(0, 1.35, 0.01), 0.062, 0.07), LINEN, k=0.004)
        self.add(cone(p, V(0, 1.36, 0.065), V(0, 1.24, 0.108), 0.026, 0.014), LINEN, k=0.006)
        self.add(np.maximum(np.abs(np.hypot(p[:, 0], (p[:, 2] + 0.012) / 0.95) - 0.082) - 0.012, np.abs(p[:, 1] - 1.4) - 0.03) + np.where(p[:, 2] > 0.045, 0.05, 0), lapel or region, k=0.004)
        for s in (-1, 1):
            self.add(cone(p, V(0.075 * s, 1.38, 0.045), V(0.088 * s, 1.12, 0.108), 0.022, 0.012, 0.5), lapel or region, k=0.004)
            if buttons:
                for i in range(6):
                    self.add(ell(p, V(0.088 * s, 1.24 - i * 0.052, 0.119 - 0.002 * i), V(0.0095, 0.0095, 0.006)), STEEL, k=0)

    def tricorne(self, y=1.585, bicorne=False):
        p = self.p - V(0, y, 0.0)
        th = np.arctan2(p[:, 0], p[:, 2])
        rad = np.hypot(p[:, 0], p[:, 2])
        crown = np.maximum(ell(p, V(0, 0.03, -0.005), V(0.092, 0.075, 0.103)), -0.012 - p[:, 1])
        self.add(crown, HAT, k=0.004)
        n = 2 if bicorne else 3
        lift = np.cos(n * (th - (np.pi / 2 if bicorne else 0)))  # +1 at the points
        brim_r = 0.135 + (0.075 if bicorne else 0.045) * lift
        rise = np.clip((rad - 0.085) / 0.07, 0, 1.4) * (0.085 if bicorne else 0.062) * (0.5 - 0.5 * lift) + 0.012 * np.clip((rad - 0.08) / 0.08, 0, 1)
        brim = np.maximum(np.maximum(np.abs(p[:, 1] - rise) - 0.0085, rad - brim_r), 0.07 - rad)
        self.add(brim, HAT, k=0.004)
        self.add(ell(p, V(0.07, 0.06, 0.085), V(0.02, 0.02, 0.01)), RED, k=0)


def burgher(p):
    f = Figure(p)
    f.legs()
    f.coat()
    f.arms()
    f.head()
    f.hair()
    f.tricorne()
    f.add(cone(p, V(0.232, 0.8, 0.13), V(0.27, 0.02, 0.2), 0.0105, 0.009), WOOD, RARM, 0)
    f.add(ell(p, V(0.232, 0.815, 0.13), V(0.02, 0.02, 0.02)), STEEL, RARM, 0)
    return f


def journeyman(p):
    f = Figure(p)
    f.legs(trousers=True, sabots=True)
    ys = [0.8, 0.93, 1.06, 1.2, 1.33, 1.42]
    f.add(column(p, ys, [0.182, 0.172, 0.17, 0.195, 0.197, 0.085], [0.135, 0.126, 0.118, 0.132, 0.12, 0.075], None, 7, 0.03), COAT, k=0.012)
    f.add(np.maximum(np.maximum(column(p, ys, [0.186] * 2 + [0.176, 0.2, 0.2, 0.09], [0.14, 0.132, 0.124, 0.138, 0.126, 0.08]), np.abs(p[:, 0]) - np.interp(p[:, 1], [0.8, 1.42], [0.03, 0.06])), 0.02 - p[:, 2]), LINEN, k=0.003)
    f.add(cone(p, V(-0.05, 1.39, 0.03), V(0.05, 1.39, 0.03), 0.04, 0.04), RED, k=0.01)
    f.add(cone(p, V(0, 1.37, 0.09), V(0.02, 1.27, 0.125), 0.022, 0.01), RED, k=0.008)
    f.arms()
    f.head()
    f.hair(queue=False)
    c = V(0, 1.565, -0.005)
    f.add(np.maximum(ell(p, c + V(0, 0.02, -0.005), V(0.1, 0.095, 0.112)), c[1] - 0.012 - p[:, 1]), RED, k=0.003)
    f.add(cone(p, c + V(0, 0.09, 0.0), c + V(0.025, 0.115, 0.07), 0.055, 0.026), RED, k=0.05)
    f.add(np.maximum(np.abs(np.hypot(p[:, 0], (p[:, 2] + 0.01) / 1.12) - 0.097) - 0.009, np.abs(p[:, 1] - c[1] - 0.0) - 0.017), RED, k=0.003)
    f.add(ell(p, c + V(0.092, 0.025, 0.03), V(0.009, 0.019, 0.019)), LINEN, k=0)
    return f


def market_woman(p):
    f = Figure(p)
    y = 1.46
    for s, limb in ((-1, LLEG), (1, RLEG)):
        shoe = ell(p, V(0.09 * s, 0.045, 0.06), V(0.04, 0.036, 0.092))
        f.add(np.maximum(shoe, 0.004 - p[:, 1]), LEATHER, limb, 0.004)
        f.add(cone(p, V(0.09 * s, 0.32, 0), V(0.09 * s, 0.08, 0), 0.05, 0.032), LINEN, limb, 0.01)
    f.add(column(p, [0.13, 0.4, 0.7, 0.86, 0.96, 1.0], [0.33, 0.3, 0.265, 0.235, 0.165, 0.14], [0.31, 0.275, 0.235, 0.205, 0.14, 0.115], [-0.02, -0.02, -0.02, -0.02, 0, 0], 13, 0.055), SKIRT, k=0.01)
    apron = column(p, [0.24, 0.5, 0.75, 0.9, 1.01], [0.325, 0.3, 0.27, 0.24, 0.155], [0.325, 0.29, 0.245, 0.21, 0.135], [-0.015, -0.015, -0.015, -0.01, 0], 9, 0.05)
    f.add(np.maximum(apron, np.maximum(np.abs(p[:, 0]) - np.interp(p[:, 1], [0.24, 1.0], [0.24, 0.13]), 0.03 - p[:, 2])), APRON, k=0.004)
    f.add(column(p, [0.95, 1.02, 1.14, 1.27, 1.36], [0.145, 0.137, 0.158, 0.172, 0.08], [0.115, 0.108, 0.142, 0.118, 0.072], [0, 0, 0.012, 0, -0.01]), COAT, k=0.01)
    # Fichu crossed over the breast.
    f.add(np.maximum(column(p, [1.12, 1.24, 1.33, 1.4], [0.15, 0.182, 0.15, 0.07], [0.158, 0.142, 0.11, 0.07], [0.012, 0.004, -0.005, -0.012], 7, 0.03), np.abs(p[:, 0]) - np.interp(p[:, 1], [1.1, 1.3], [0.03, 0.2])), LINEN, k=0.005)
    f.arms(y=1.285, wide=0.165, short=True, cuff=LINEN, bend=0.17, out=0.06)
    f.head(y)
    f.hair(y, queue=False)
    c = V(0, y + 0.045, -0.02)
    cap = np.maximum(ell(p, c + V(0, 0.012, -0.012), V(0.112, 0.105, 0.118)), p[:, 2] - 0.06 - (p[:, 1] - y) * 0.25)
    f.add(np.maximum(cap, y - 0.045 - p[:, 1]), LINEN, k=0.003)
    th = np.arctan2(p[:, 0], p[:, 1] - y - 0.02)
    ruff = np.maximum(np.abs(np.hypot(p[:, 0], p[:, 1] - y - 0.02) - 0.107 - 0.006 * np.sin(22 * th)) - 0.014, np.abs(p[:, 2] - 0.055 - (p[:, 1] - y) * 0.2) - 0.012)
    f.add(np.maximum(ruff, y - 0.05 - p[:, 1]), LINEN, k=0.004)
    # Basket on the left arm.
    b = V(-0.29, 0.86, 0.14)
    q = p - b
    weave = 0.004 * np.sin(q[:, 1] * 190) * np.sign(np.sin(np.arctan2(q[:, 0], q[:, 2]) * 14))
    wall = np.maximum(np.hypot(q[:, 0] / 0.12, q[:, 2] / 0.17) - (0.9 + q[:, 1] * 1.4), np.abs(q[:, 1]) - 0.075) * 0.12
    f.add(np.maximum(wall, np.abs(q[:, 1]) - 0.075) + weave, WOOD, LARM, 0)
    f.add(np.maximum(np.hypot(np.hypot(q[:, 1] - 0.05, q[:, 2]) - 0.155, q[:, 0]) - 0.0095, 0.04 - q[:, 1]), WOOD, LARM, 0)
    for i in range(6):
        f.add(ell(p, b + V(0.05 * np.sin(i * 2.1), 0.085, 0.1 * np.cos(i * 1.2)), V(0.045, 0.04, 0.05)), [APRON, RED, SKIRT][i % 3] if i % 2 else VEST, LARM, 0.004)
    return f


def guard(p):
    f = Figure(p)
    f.legs()
    f.coat(hem=0.6, flare=0.235, lapel=RED)
    f.arms(cuff=RED)
    for s in (-1, 1):
        f.add(np.maximum(np.abs(((p - V(0, 1.12, 0)) @ V(0.62 * s, 0.78, 0))) - 0.027, np.abs(column(p, [0.88, 1.05, 1.2, 1.33, 1.42], [0.184, 0.177, 0.201, 0.203, 0.09], [0.133, 0.123, 0.139, 0.129, 0.08])) - 0.007), LINEN, k=0)
        f.add(ell(p, V(0.19 * s, 1.385, -0.012), V(0.05, 0.016, 0.045)), LINEN, k=0.004)
    f.head()
    f.hair()
    f.tricorne(bicorne=True)
    f.add(np.max(np.abs(p - V(0.17, 0.86, -0.12)) - V(0.075, 0.055, 0.03), axis=1), LEATHER, BODY, 0)
    # Musket at the shoulder on the left side.
    a, b = V(-0.205, 0.72, 0.13), V(-0.165, 1.98, -0.12)
    ax = b - a
    f.add(cone(p, a + ax * 0.24, a + ax * 0.86, 0.019, 0.013), WOOD, BODY, 0)
    f.add(cone(p, a, a + ax * 0.26, 0.034, 0.02, 1.5), WOOD, BODY, 0.01)
    f.add(cone(p, a + ax * 0.26 + V(0, 0, 0.018), b, 0.0105, 0.0095), STEEL, BODY, 0)
    f.add(cone(p, b + V(0.015, -0.03, 0), b + V(0.018, 0.33, -0.065), 0.0085, 0.0045), STEEL, BODY, 0)
    return f


def porter(p):
    f = Figure(p)
    f.legs(trousers=False)
    ys = [0.74, 0.93, 1.06, 1.2, 1.33, 1.42]
    f.add(column(p, ys, [0.205, 0.175, 0.172, 0.197, 0.2, 0.088], [0.155, 0.13, 0.122, 0.135, 0.123, 0.077], None, 11, 0.045), LINEN, k=0.012)
    f.add(np.maximum(np.maximum(column(p, ys, [0.21, 0.181, 0.178, 0.203, 0.205, 0.093], [0.161, 0.136, 0.128, 0.141, 0.129, 0.082]), 0.035 + np.interp(p[:, 1], [0.8, 1.4], [0.03, 0.02]) - np.abs(p[:, 0])), 0.95 - p[:, 1]), VEST, k=0.004)
    f.arms(region=LINEN, cuff=LINEN, short=True, bend=0.16)
    f.head()
    f.hair(queue=False)
    q = p - V(0, 1.575, -0.005)
    rad = np.hypot(q[:, 0], q[:, 2])
    f.add(np.maximum(ell(q, V(0, 0.02, 0), V(0.092, 0.08, 0.1)), -0.012 - q[:, 1]), HAT, k=0.003)
    f.add(np.maximum(np.maximum(np.abs(q[:, 1] + 0.035 * np.clip(rad - 0.09, 0, 1) * 3 - 0.012 * np.sin(np.arctan2(q[:, 0], q[:, 2]) * 2)) - 0.008, rad - 0.165), 0.07 - rad), HAT, k=0.004)
    # Back basket (hotte) with firewood.
    q = p - V(0, 1.12, -0.26)
    t = q[:, 1]
    r = np.interp(t, [-0.32, 0.32], [0.12, 0.2])
    weave = 0.005 * np.sin(t * 150) * np.sign(np.sin(np.arctan2(q[:, 0], q[:, 2]) * 16))
    f.add(np.maximum(np.maximum(np.hypot(q[:, 0], q[:, 2] * 1.25) - r, np.abs(t) - 0.32), q[:, 2] - 0.135) + weave, WOOD, BODY, 0)
    for i in range(7):
        a = V(0.055 * (i % 3 - 1), 1.35, -0.2 - 0.075 * (i // 3))
        f.add(cone(p, a, a + V(0.03 * np.sin(i * 2), 0.24 + 0.05 * np.sin(i * 3), 0.02 * np.cos(i)), 0.03, 0.028), WOOD if i % 2 else LEATHER, BODY, 0)
    for s in (-1, 1):
        f.add(cone(p, V(0.11 * s, 1.38, -0.1), V(0.12 * s, 1.36, 0.1), 0.014, 0.014), LEATHER, BODY, 0)
        f.add(cone(p, V(0.12 * s, 1.36, 0.1), V(0.15 * s, 1.0, 0.08), 0.014, 0.014), LEATHER, BODY, 0)
    return f


FIGURES = [burgher, journeyman, market_woman, guard, porter]
STEP = 0.0095
LO, HI = V(-0.48, -0.02, -0.56), V(0.48, 2.4, 0.42)


def build(make):
    out = []
    for target, step in ((3400, STEP), (1100, 0.013), (420, 0.021), (110, 0.036)):
        axes = [np.arange(LO[i], HI[i], step) for i in range(3)]
        if make is not guard:
            axes[1] = axes[1][axes[1] < 1.86]
        grid = np.stack(np.meshgrid(*axes, indexing="ij"), -1)
        # The coarser versions are taken a little full, so thin legs and brims do not vanish.
        field = make(grid.reshape(-1, 3)).d.reshape(grid.shape[:3]) - step * 0.25
        v, f, _, _ = marching_cubes(np.pad(field, 1, constant_values=1), 0, spacing=(step,) * 3)
        v = v + LO - step
        sv, sf = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=target, agg=5)
        sv = sv.astype(float)
        fig = make(sv)
        e = {3400: 0.006, 1100: 0.011, 420: 0.02, 110: 0.035}[target]
        n = np.stack([make(sv + V(*(e * np.eye(3)[i]))).d - make(sv - V(*(e * np.eye(3)[i]))).d for i in range(3)], 1)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        ao = np.ones(len(sv))
        for s, w in ((0.03, 0.5), (0.1, 0.5)):
            ao -= w * (1 - np.clip(make(sv + n * s).d / s, 0, 1))
        fn = np.cross(sv[sf[:, 1]] - sv[sf[:, 0]], sv[sf[:, 2]] - sv[sf[:, 0]])
        if (fn * n[sf].mean(1)).sum() < 0:
            sf = sf[:, ::-1]
        # Cloth is cut face by face, at the face's middle, and corners are doubled where two cloths meet: a
        # corner shared by a coat and a cross-belt would bleed one colour in shards over the other,
        # and a face shared by arm and body would stretch like a wing when the arm goes up.
        mid = make(sv[sf].mean(1))
        keys, idx = np.unique(sf * 256 + np.repeat((mid.region | (mid.limb << 4))[:, None], 3, 1), return_inverse=True)
        at, tag = keys // 256, keys % 256
        out.append((sv[at], n[at], tag, ao[at], idx.reshape(-1, 3)))
    return out


def main():
    with ProcessPoolExecutor(4) as pool:
        meshes = [m for pair in pool.map(build, FIGURES) for m in pair]
    head, body = struct.pack("<I", len(meshes)), b""
    for v, n, tag, ao, f in meshes:
        head += struct.pack("<II", len(v), f.size)
        rec = np.zeros(len(v), dtype=[("p", "<i2", 3), ("n", "i1", 3), ("t", "u1"), ("a", "u1"), ("_", "u1")])
        rec["p"] = np.round(v * 1000)
        rec["n"] = np.round(n * 127)
        rec["t"], rec["a"] = tag, np.clip(ao, 0, 1) * 255
        idx = f.astype("<u2").tobytes()
        body += rec.tobytes() + idx + b"\0" * (-len(idx) % 4)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(head + body)
    print(OUT.name, len(head + body) // 1024, "KB", [(len(m[0]), len(m[4])) for m in meshes])
    return meshes


if __name__ == "__main__":
    main()
