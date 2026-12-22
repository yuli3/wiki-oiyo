"""Bake the surfaces of the Paris 1789 walk into public/images/paris-1789/.

    npm pack com.mavrodiev.asset-library && tar xzf com.mavrodiev.asset-library-*.tgz
    python3 scripts/paris-1789/bake-textures.py package

The grain of every surface is a photograph (CC0, Poly Haven and ambientCG, as repackaged in that npm
package). What the photo libraries lack is laid out here in real sizes: Paris sandstone setts, limestone
courses, rubble, roof slates, flat clay tiles, and the window and shop bays of the houses. Each stone,
slate or board takes its own crop of a photograph, and height, normal and occlusion come from the layout.
Needs numpy, scipy, opencv-python-headless and Pillow. Takes about a minute.
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "package").resolve() / "Textures"
OUT = Path(__file__).resolve().parents[2] / "public/images/paris-1789"
N = 1024
PHOTO = {
    "plaster": "PolyHaven/plaster_grey_04/plaster_grey_04_diff_1k.jpg",
    "sand": "PolyHaven/coast_sand_01/coast_sand_01_diff_1k.jpg",
    "trail": "PolyHaven/rocky_trail/rocky_trail_diff_1k.jpg",
    "grass": "PolyHaven/leafy_grass/leafy_grass_diff_1k.jpg",
    "moss": "PolyHaven/mossy_rock/mossy_rock_diff_1k.jpg",
    "tilestone": "PolyHaven/large_floor_tiles_02/large_floor_tiles_02_diff_1k.jpg",
    "rock": "ambientCG/Rock020/Rock020_1K-JPG_Color.jpg",
    "concrete": "ambientCG/Concrete034/Concrete034_1K-JPG_Color.jpg",
    "wood": "ambientCG/PaintedWood009C/PaintedWood009C_1K-JPG_Color.jpg",
    "oak": "ambientCG/Wood048/Wood048_1K-JPG_Color.jpg",
}
_cache = {}


def photo(name):
    if name not in _cache:
        img = Image.open(SRC / PHOTO[name]).convert("RGB")
        if img.size != (N, N):  # a 2:1 photograph is repeated, it already tiles
            img = Image.fromarray(np.tile(np.asarray(img), (N // img.height, N // img.width, 1)))
        _cache[name] = np.asarray(img, np.float32) / 255
    return _cache[name]


def grain(name):
    """The photograph's brightness round 1, large blotches removed."""
    key = name + "~"
    if key not in _cache:
        g = photo(name).mean(2)
        _cache[key] = g / cv2.GaussianBlur(np.pad(g, 128, mode="wrap"), (0, 0), 40)[128:-128, 128:-128]
    return _cache[key]


def noise(n, scale, seed, octaves=4):
    """Tileable noise, about -1..1; scale = feature size as a share of the tile."""
    r = np.random.default_rng(seed)
    f = np.hypot(np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None]) * n * scale
    out = np.zeros((n, n), np.float32)
    for o in range(octaves):
        k = f / 2**o
        band = k * np.exp(-(k**2))
        w = np.fft.irfft2(np.fft.rfft2(r.standard_normal((n, n))) * band, (n, n))
        out += (w / w.std()).astype(np.float32) * 0.5**o
    return out / 2.2


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def normal_of(height, size):
    """Height in metres on a tile of `size` metres, to a GL normal map (wraps)."""
    k = height.shape[1] / size / 2
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * k
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * k
    nz = 1 / np.sqrt(dx * dx + dy * dy + 1)
    return np.stack([-dx * nz * 0.5 + 0.5, -dy * nz * 0.5 + 0.5, nz], 2)


def occlusion(height, size, radius, strength):
    s = radius * height.shape[1] / size
    p = int(s * 3) + 1
    blur = cv2.GaussianBlur(np.pad(height, p, mode="wrap"), (0, 0), s)[p:-p, p:-p]
    return np.clip(1 - np.maximum(0, blur - height) * strength, 0.15, 1)


def save(name, rgb, quality=82):
    img = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8))
    img.save(OUT / f"{name}.webp", quality=quality, method=6)
    print(f"{name}.webp {img.size} {(OUT / f'{name}.webp').stat().st_size // 1024} KB", flush=True)


def hexc(h):
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def courses(size, row_h, unit_w, seed, jitter=0.22, row_jitter=0.12, bond=True):
    """Courses of units: per pixel the unit id, and distances (m) to its nearest side, top and bottom."""
    r = np.random.default_rng(seed)
    rows = round(size / row_h)
    edges = np.concatenate([[0], np.cumsum(1 + r.uniform(-row_jitter, row_jitter, rows))])
    edges = edges / edges[-1] * size
    m = (np.arange(N) + 0.5) * size / N
    ids = np.zeros((N, N), np.int32)
    left, right = np.zeros((N, N), np.float32), np.zeros((N, N), np.float32)
    row = np.clip(np.searchsorted(edges, m) - 1, 0, rows - 1)
    n = 0
    for j in range(rows):
        cols = max(2, round(size / unit_w))
        cut = np.cumsum(1 + r.uniform(-jitter, jitter, cols))
        cut = (cut / cut[-1] * size + ((j % 2) * 0.5 if bond else 0) * size / cols + r.uniform(0, 0.2) * unit_w) % size
        cut.sort()
        k = np.searchsorted(cut, m) % cols
        lo = np.where(k > 0, cut[k - 1], cut[-1])
        dl, dr = (m - lo) % size, (cut[k] - m) % size
        sel = row == j
        ids[sel], left[sel], right[sel] = n + k, dl, dr
        n += cols
    down = np.repeat((edges[row + 1] - m)[:, None], N, 1).astype(np.float32)
    top = np.repeat((m - edges[row])[:, None], N, 1).astype(np.float32)
    return ids, n, left, right, top, down


def crops(name, ids, n, seed, size_px=1):
    """Each unit shows its own shifted piece of the photograph's grain."""
    r = np.random.default_rng(seed)
    g = grain(name)
    ox, oy = r.integers(0, 1024, n), r.integers(0, 1024, n)
    y, x = np.mgrid[0:N, 0:N]
    return g[(y * size_px + oy[ids]) % 1024, (x * size_px + ox[ids]) % 1024]


def rounded(a, b, c, d, r, warp):
    """Distance inside a rounded block from its four edge distances."""
    x, y = np.minimum(a, b) + warp, np.minimum(c, d) + warp
    return np.where((x < r) & (y < r), r - np.hypot(r - x, r - y), np.minimum(x, y))


def setts():
    size = 2.88
    ids, n, l, rr, t, d = courses(size, 0.206, 0.206, 1, 0.16, 0.1)
    r = np.random.default_rng(2)
    e = rounded(l, rr, t, d, 0.05, noise(N, 0.02, 3) * 0.006)
    stone = sstep(0.006, 0.02, e)
    dome = 1 - (1 - np.clip(e / 0.07, 0, 1)) ** 2
    tilt = (l - rr) * r.uniform(-0.06, 0.06, n)[ids] + (t - d) * r.uniform(-0.06, 0.06, n)[ids]
    h = stone * (0.02 * dome + 0.012 + r.uniform(-0.006, 0.006, n)[ids] + tilt * 0.6 + noise(N, 0.03, 4) * 0.0025)
    h += (1 - stone) * noise(N, 0.02, 5) * 0.002
    g = crops("rock", ids, n, 6) * 0.6 + crops("concrete", ids, n, 7) * 0.4
    pal = np.stack([hexc(c) for c in ("#8d8577", "#9a907e", "#7f7a72", "#a39886", "#877a6a", "#93897c")])
    col = pal[r.integers(0, len(pal), n)][ids] * r.uniform(0.86, 1.1, n)[ids][..., None] * (0.45 + 0.55 * g)[..., None]
    wear = np.clip(dome * 1.0 + 0.1, 0, 1)
    col = col * (0.72 + 0.3 * wear[..., None])
    dirt = photo("sand") * np.array([0.62, 0.56, 0.5])
    mud = np.clip(noise(N, 0.35, 8, 3) * 0.35 + 0.12, 0, 0.55)[..., None] * (1 - 0.5 * dome[..., None])
    col = col * (1 - mud) + dirt * mud
    col = dirt * (1 - stone[..., None]) + col * stone[..., None]
    col *= occlusion(h, size, 0.03, 26)[..., None]
    save("setts", col)
    save("setts-n", normal_of(h, size), 78)


def ashlar():
    size = 4.8
    ids, n, l, rr, t, d = courses(size, 0.4, 0.8, 11, 0.3, 0.12)
    r = np.random.default_rng(12)
    chip = np.maximum(0, noise(N, 0.05, 13)) ** 2 * 0.02
    e = rounded(l, rr, t, d, 0.02, noise(N, 0.015, 14) * 0.004 - chip)
    stone = sstep(0.004, 0.014, e)
    pits = np.maximum(0, noise(N, 0.012, 15) - 0.75) * 0.012
    tooling = noise(N, 0.02, 16) * 0.0016
    h = stone * (0.014 * np.clip(e / 0.03, 0, 1) ** 0.6 + r.uniform(-0.004, 0.006, n)[ids] + tooling - pits)
    g = crops("plaster", ids, n, 17) * 0.55 + crops("concrete", ids, n, 18) * 0.45
    pal = np.stack([hexc(c) for c in ("#cbbfa5", "#c2b498", "#d2c7af", "#b9ab91", "#c9b995", "#bfb5a2")])
    col = pal[r.integers(0, len(pal), n)][ids] * r.uniform(0.86, 1.06, n)[ids][..., None] * (0.35 + 0.65 * g)[..., None]
    soot = np.clip(noise(N, 0.3, 19, 4) * 0.3 + 0.1, 0, 0.45)[..., None]
    col = col * (1 - soot) + col * np.array([0.6, 0.57, 0.53]) * soot
    mortar = np.array([0.66, 0.61, 0.52]) * (0.4 + 0.6 * grain("sand"))[..., None]
    col = mortar * 0.8 * (1 - stone[..., None]) + col * stone[..., None]
    col *= occlusion(h, size, 0.03, 32)[..., None]
    save("ashlar", col)
    save("ashlar-n", normal_of(h * 1.3, size), 78)


def rubble():
    """Moellons: rough field stones in lime mortar, for garden walls, courts and the ditch."""
    size = 3.0
    r = np.random.default_rng(21)
    rows, cols = 15, 10
    pts = np.array([[(i + 0.5 * (j % 2) + r.uniform(-0.28, 0.28)) / cols, (j + 0.5 + r.uniform(-0.25, 0.25)) / rows] for j in range(rows) for i in range(cols)]) % 1
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N
    x += noise(N, 0.05, 22) * 0.006
    y += noise(N, 0.05, 23) * 0.005
    f1, f2, ids = np.full((N, N), 9.0, np.float32), np.full((N, N), 9.0, np.float32), np.zeros((N, N), np.int32)
    for k, (px, py) in enumerate(pts):
        dx, dy = (x - px + 0.5) % 1 - 0.5, (y - py + 0.5) % 1 - 0.5
        dist = np.hypot(dx * size, dy * size * 1.55)
        near = dist < f1
        f2 = np.where(near, f1, np.minimum(f2, dist))
        ids = np.where(near, k, ids)
        f1 = np.where(near, dist, f1)
    e = (f2 - f1) * 0.5
    stone = sstep(0.014, 0.034, e)
    h = stone * (0.035 * np.clip(e / 0.1, 0, 1) ** 0.5 + r.uniform(-0.008, 0.012, len(pts))[ids] + noise(N, 0.04, 24) * 0.005)
    h += (1 - stone) * (0.008 + noise(N, 0.02, 25) * 0.003)
    g = crops("rock", ids, len(pts), 26) * 0.5 + crops("plaster", ids, len(pts), 27) * 0.5
    pal = np.stack([hexc(c) for c in ("#b8a888", "#a99a7f", "#c4b698", "#9c8f7a", "#b39d76")])
    col = pal[r.integers(0, len(pal), len(pts))][ids] * r.uniform(0.82, 1.1, len(pts))[ids][..., None] * (0.45 + 0.55 * g)[..., None]
    mortar = np.array([0.72, 0.65, 0.53]) * (0.35 + 0.65 * grain("sand"))[..., None]
    col = mortar * (1 - stone[..., None]) + col * stone[..., None]
    moss = np.clip(noise(N, 0.25, 28) - 0.75, 0, 0.5)[..., None]
    col = col * (1 - moss) + photo("moss") * moss
    col *= occlusion(h, size, 0.04, 16)[..., None]
    save("rubble", col)
    save("rubble-n", normal_of(h, size), 78)


def shingles(name, size, row_h, unit_w, seed, palette, source, lap, curve, moss_amt):
    ids, n, l, rr, t, d = courses(size, row_h, unit_w, seed, 0.18, 0.02)
    r = np.random.default_rng(seed + 1)
    ragged = noise(N, 0.02, seed + 2) * 0.004 + r.uniform(-0.008, 0.008, n)[ids]
    gap = sstep(0.0015, 0.005, np.minimum(l, rr))
    lower = sstep(0.002, 0.007, d + ragged)
    ramp = t / row_h
    h = lap * ramp * lower * (0.35 + 0.65 * gap) + r.uniform(0, lap * 0.35, n)[ids]
    h += curve * (1 - ((l - rr) / unit_w) ** 2) + noise(N, 0.03, seed + 3) * lap * 0.08
    g = crops(source, ids, n, seed + 4)
    pal = np.stack([hexc(c) for c in palette])
    col = pal[r.integers(0, len(pal), n)][ids] * r.uniform(0.78, 1.14, n)[ids][..., None] * (0.4 + 0.6 * g)[..., None]
    streak = np.clip(noise(N, 0.3, seed + 5) * 0.18 + 0.05, 0, 0.35)[..., None]
    col = col * (1 - streak * 0.7)
    moss = (np.clip(noise(N, 0.12, seed + 6) - 1.0 + moss_amt, 0, 0.7) * (0.4 + 0.6 * ramp))[..., None]
    col = col * (1 - moss) + photo("moss") * np.array([0.85, 0.9, 0.7]) * moss
    shade = (0.35 + 0.65 * sstep(0, row_h * 0.28, t)) * (0.45 + 0.55 * gap) * (0.5 + 0.5 * lower)
    save(name, col * shade[..., None])
    save(name + "-n", normal_of(h, size), 78)


def slate():
    shingles("slate", 2.4, 0.12, 0.2, 31, ("#59616c", "#666c75", "#4e555f", "#6f7278", "#5c6064", "#626873"), "tilestone", 0.011, 0.0, 0.1)


def tile():
    shingles("tile", 2.2, 0.11, 0.17, 41, ("#9a5a40", "#8a4c38", "#a96b4a", "#7a4636", "#b07a55", "#8f6048", "#6d4a3e"), "concrete", 0.016, 0.004, 0.35)


def soils():
    y = photo("sand") * 0.75 + photo("trail") * 0.25
    lum = y.mean(2)
    h = cv2.GaussianBlur(lum, (0, 0), 1) * 0.03 + noise(N, 0.12, 51) * 0.012
    straw = np.zeros((N, N), np.float32)
    r = np.random.default_rng(52)
    for _ in range(420):
        x0, y0, a, s = r.uniform(0, N), r.uniform(0, N), r.uniform(0, np.pi), r.uniform(8, 26)
        p, q = (int(x0), int(y0)), (int(x0 + np.cos(a) * s), int(y0 + np.sin(a) * s))
        cv2.line(straw, p, q, float(r.uniform(0.3, 0.9)), 1, cv2.LINE_AA)
    wet = np.clip(noise(N, 0.3, 53) * 0.14 + 0.06, 0, 0.26)[..., None]
    col = y * np.array([1.12, 1.06, 0.98]) * (1 - wet) + np.array([0.75, 0.64, 0.42]) * straw[..., None] * 0.35
    save("earth", col)
    save("earth-n", normal_of(h, 3.0), 76)
    g = photo("grass")
    lum = g.mean(2, keepdims=True)
    green = (g * 0.6 + lum * 0.4) * np.array([0.84, 0.98, 0.62])
    save("grass", green)
    p = photo("plaster")
    # Limewash: the photograph's grain without its blue cast.
    g = (p / p.mean((0, 1))).mean(2, keepdims=True)
    pl = 0.8 * (0.35 + 0.65 * g) * np.array([1.0, 0.985, 0.955])
    save("plaster", pl)
    lum = cv2.GaussianBlur(p.mean(2), (0, 0), 0.8)
    save("plaster-n", normal_of(lum * 0.02 + noise(N, 0.08, 54) * 0.003, 3.0), 74)


def wood():
    n = 10
    ids = np.repeat((np.arange(N) * n // N)[:, None], N, 1)
    edge = np.minimum(np.arange(N) % (N / n), N / n - np.arange(N) % (N / n))[:, None] * 2.0 / N
    r = np.random.default_rng(61)
    g = crops("wood", ids, n, 62) * 0.5 + crops("oak", ids, n, 63) * 0.5
    col = np.array([0.66, 0.6, 0.52]) * r.uniform(0.75, 1.08, n)[ids][..., None] * (0.35 + 0.65 * g)[..., None]
    col = col * (0.35 + 0.65 * sstep(0.0, 0.008, edge))[..., None]
    save("wood", cv2.resize(col.astype(np.float32), (512, 512), interpolation=cv2.INTER_AREA))


def water():
    h = noise(N, 0.09, 65, 5) * 0.5 + (1 - np.abs(noise(N, 0.05, 66, 4))) * 0.35
    save("water-n", cv2.resize(normal_of(h.astype(np.float32) * 0.05, 4.0).astype(np.float32), (512, 512), interpolation=cv2.INTER_AREA))


def foliage():
    """A spray of leaves on a clear ground, for the crowns of the trees."""
    s = 1024
    r = np.random.default_rng(71)
    rgb, a = np.zeros((s, s, 3), np.float32) + np.array([0.2, 0.27, 0.1], np.float32), np.zeros((s, s), np.float32)
    y, x = np.mgrid[0:s, 0:s].astype(np.float32)
    for k in range(1150):
        depth = k / 1150
        rad, th = np.sqrt(r.uniform(0, 1)) * 430, r.uniform(0, 2 * np.pi)
        cx, cy = s / 2 + rad * np.cos(th), s / 2 + rad * np.sin(th)
        if np.sin(th * 5 + 1) * 60 + 380 < rad:
            continue
        ln, wd, t = r.uniform(20, 34), r.uniform(9, 14), th + r.normal(0, 0.9)
        x0, x1, y0, y1 = (int(max(0, v)) for v in (cx - 50, cx + 50, cy - 50, cy + 50))
        X, Y = x[y0:y1, x0:x1] - cx, y[y0:y1, x0:x1] - cy
        u, v = (X * np.cos(t) + Y * np.sin(t)) / ln, (-X * np.sin(t) + Y * np.cos(t)) / wd
        inside = np.clip((1 - np.abs(v) / np.maximum(1e-3, 1 - u * u * (1.15 - 0.3 * u))) * wd * 0.8, 0, 1) * (np.abs(u) < 0.98)
        base = np.array([0.33, 0.42, 0.17]) * r.uniform(0.75, 1.25) * np.array([r.uniform(0.85, 1.2), 1, r.uniform(0.7, 1.1)])
        lit = (0.45 + 0.75 * depth) * (1 + 0.16 * np.sign(v) * np.cos(t)) * (1 - 0.3 * np.exp(-((v * 9) ** 2)))
        c = base * lit[..., None]
        rgb[y0:y1, x0:x1] = rgb[y0:y1, x0:x1] * (1 - inside[..., None]) + c * inside[..., None]
        a[y0:y1, x0:x1] = np.maximum(a[y0:y1, x0:x1], inside)
    out = np.dstack([rgb, a])
    img = Image.fromarray((np.clip(cv2.resize(out, (512, 512), interpolation=cv2.INTER_AREA), 0, 1) * 255).astype(np.uint8), "RGBA")
    img.save(OUT / "leaves.webp", quality=84, method=6, exact=True)
    print("leaves.webp", (OUT / "leaves.webp").stat().st_size // 1024, "KB")


def sky():
    """The clear-to-cloudy July sky: the upper half of Poly Haven's kloofendal HDRI, sun disc removed."""
    data = (SRC.parent / "HDRIs/kloofendal_48d_partly_cloudy_puresky_2k.hdr").read_bytes()
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)[..., ::-1]
    lum = img.mean(2)
    j, i = np.unravel_index(cv2.GaussianBlur(lum, (0, 0), 6).argmax(), lum.shape)
    print("sun at azimuth", round(i / img.shape[1], 3), "elevation", round(90 - 180 * j / img.shape[0], 1))
    top = img[: img.shape[0] // 2 + 8]
    top = top / np.percentile(top.mean(2), 60) * 0.42
    top = top / (1 + np.maximum(0, top.max(2, keepdims=True) - 0.7) * 0.8)
    srgb = np.where(top < 0.0031308, top * 12.92, 1.055 * np.maximum(top, 1e-6) ** (1 / 2.4) - 0.055)
    save("sky", srgb, 88)


# --- the bays of the houses: 2.6 m wide, 3.1 m high, drawn in metres from the lower left corner -----------
BW, BH, PX = 2.6, 3.1, 1024
yy, xx = np.mgrid[0:PX, 0:PX].astype(np.float32)
XX, YY = (xx + 0.5) * BW / PX, BH - (yy + 0.5) * BH / PX
STONE, OAK = np.array([0.80, 0.745, 0.64]), np.array([0.42, 0.31, 0.21])


class Bay:
    def __init__(self, seed):
        self.rgb = np.full((PX, PX, 3), 0.8, np.float32)
        self.h = np.zeros((PX, PX), np.float32)
        self.wall = np.ones((PX, PX), np.float32)
        self.wood = np.zeros((PX, PX), np.float32)
        self.r = np.random.default_rng(seed)

    def put(self, sd, depth, colour, wall=0.0, wood=0.0, bevel=0.012, tex=None, rel=False):
        """Lay a part where sd < 0 (metres), its face at `depth` (m, + out of the wall)."""
        m = np.clip(0.5 - sd / (BW / PX), 0, 1)
        c = np.asarray(colour, np.float32)
        if tex is not None:
            name, scale, turn = tex
            g = grain(name)
            a, b = (yy, xx) if turn else (xx, yy)
            ox, oy = self.r.integers(0, 1024, 2)
            k = g[((b * scale + oy).astype(int)) % 1024, ((a * scale + ox).astype(int)) % 1024]
            c = c * (0.45 + 0.55 * k)[..., None]
        face = depth - np.clip(1 + sd / bevel, 0, 1) * min(bevel, 0.02) if bevel else np.full_like(sd, depth)
        if rel:
            face = face + self.h
        self.rgb = self.rgb * (1 - m[..., None]) + c * m[..., None]
        self.h = self.h * (1 - m) + face * m
        self.wall = self.wall * (1 - m) + wall * m
        self.wood = self.wood * (1 - m) + wood * m

    def rect(self, x0, y0, x1, y1, depth, colour, **k):
        self.put(box(x0, y0, x1, y1), depth, colour, **k)

    def boards(self, x0, y0, x1, y1, depth, n, tint=True, vertical=True, colour=(0.8, 0.8, 0.78)):
        for i in range(n):
            a, b = i / n, (i + 1) / n
            c = np.array(colour) * self.r.uniform(0.86, 1.06)
            q = (x0 + (x1 - x0) * a, y0, x0 + (x1 - x0) * b, y1) if vertical else (x0, y0 + (y1 - y0) * a, x1, y0 + (y1 - y0) * b)
            self.rect(*q, depth, c, wood=float(tint), bevel=0.008, tex=("wood", 1.3, vertical))

    def finish(self):
        px = BW / PX
        occ = 1.0
        for radius, k in ((0.03, 5.0), (0.12, 2.2)):
            blur = cv2.GaussianBlur(self.h, (0, 0), radius / px, borderType=cv2.BORDER_REPLICATE)
            occ = occ * np.clip(1 - np.maximum(0, blur - self.h) * k, 0.25, 1)
        rgb = np.clip(self.rgb * occ[..., None], 0, 1)
        h = cv2.GaussianBlur(self.h, (0, 0), 1.6)
        kx, ky = 1 / (2 * px), 1 / (2 * BH / PX)
        dx = np.gradient(h, axis=1) * 2 * kx
        dy = -np.gradient(h, axis=0) * 2 * ky
        dx, dy = np.clip(dx, -2.5, 2.5), np.clip(dy, -2.5, 2.5)
        nz = 1 / np.sqrt(dx * dx + dy * dy + 1)
        nrm = np.stack([-dx * nz * 0.5 + 0.5, -dy * nz * 0.5 + 0.5, occ], 2)
        # height: 0.35 m back to 0.15 m out
        mask = np.stack([self.wall, self.wood, np.clip((self.h + 0.35) / 0.5, 0, 1)], 2)
        small = lambda a: cv2.resize(np.clip(a, 0, 1).astype(np.float32), (512, 512), interpolation=cv2.INTER_AREA)
        return small(rgb), small(nrm), small(mask)


def box(x0, y0, x1, y1):
    dx, dy = np.maximum(x0 - XX, XX - x1), np.maximum(y0 - YY, YY - y1)
    return np.maximum(dx, dy)


def arch(x0, x1, y0, spring, rise):
    """Opening with a flattened arch: straight jambs up to `spring`, then an elliptical head."""
    cx, a = (x0 + x1) / 2, (x1 - x0) / 2
    e = np.hypot((XX - cx) / a, np.maximum(0, YY - spring) / rise)
    head = (e - 1) * min(a, rise)
    return np.maximum(np.where(YY > spring, head, np.abs(XX - cx) - a), y0 - YY)


GLASS = np.array([0.075, 0.09, 0.10])


def sash(b, x0, y0, x1, y1, rows, cols=2, curtain=True):
    """Casement: glass with reflections and curtains, oak frame, glazing bars."""
    b.rect(x0, y0, x1, y1, -0.2, GLASS, bevel=0)
    m = (box(x0, y0, x1, y1) < 0).astype(np.float32)
    sheen = sstep(-0.2, 1.0, (YY - y0) / (y1 - y0) + (XX - x0) * 0.25)[..., None]
    b.rgb += m[..., None] * sheen * np.array([0.05, 0.075, 0.1])
    if curtain:
        for s in (0, 1):
            edge = x0 + (x1 - x0) * (0.24 if s == 0 else 0.76) + 0.05 * np.sin(YY * 2.2 + s) * (1 if s == 0 else -1)
            k = m * (sstep(0.02, -0.02, XX - edge) if s == 0 else sstep(-0.02, 0.02, XX - edge))
            folds = 0.34 + 0.09 * np.sin(XX * 95 + np.sin(YY * 3))
            b.rgb = b.rgb * (1 - 0.75 * k[..., None]) + 0.75 * (k * folds)[..., None] * np.array([1, 0.96, 0.86])
    paint = np.array([0.74, 0.73, 0.68])
    fr = dict(wood=0.0, bevel=0.01, tex=("wood", 1.2, True))
    for bar in ((x0, y0, x0 + 0.055, y1), (x1 - 0.055, y0, x1, y1), (x0, y0, x1, y0 + 0.07), (x0, y1 - 0.055, x1, y1)):
        b.rect(*bar, -0.15, paint, **fr)
    cx = (x0 + x1) / 2
    b.rect(cx - 0.045, y0, cx + 0.045, y1, -0.14, paint, **fr)
    for i in range(1, rows):
        y = y0 + (y1 - y0) * i / rows
        b.rect(x0, y - 0.014, x1, y + 0.014, -0.17, paint, bevel=0.006)
    if cols == 4:
        for x in (x0 + (x1 - x0) * 0.27, x0 + (x1 - x0) * 0.73):
            b.rect(x - 0.012, y0, x + 0.012, y1, -0.17, paint, bevel=0.006)


def surround(b, x0, y0, x1, y1, w=0.16, key=False, sill=True):
    stone = dict(bevel=0.014, tex=("plaster", 1.4, False))
    n = 7
    for i in range(n):
        a, c = y0 + (y1 - y0) * i / n, y0 + (y1 - y0) * (i + 1) / n
        out = 0.05 if i % 2 else 0
        for s in ((x0 - w - out, x0), (x1, x1 + w + out)):
            b.rect(s[0], a, s[1], c, 0.035, STONE * b.r.uniform(0.9, 1.05), **stone)
    b.rect(x0 - w, y1, x1 + w, y1 + 0.2, 0.04, STONE, **stone)
    if key:
        cx = (x0 + x1) / 2
        b.put(np.maximum(box(cx - 0.2, y1 - 0.02, cx + 0.2, y1 + 0.27), np.abs(XX - cx) - 0.09 - (YY - y1) * 0.2), 0.08, STONE * 1.04, **stone)
    if sill:
        b.rect(x0 - w - 0.06, y0 - 0.12, x1 + w + 0.06, y0, 0.11, STONE * 1.03, **stone)


def shutter(b, x0, y0, x1, y1, louvre=True, depth=0.075):
    b.boards(x0, y0, x1, y1, depth, 3)
    c = np.array([0.8, 0.8, 0.78])
    for q in ((x0, y0, x0 + 0.06, y1), (x1 - 0.06, y0, x1, y1), (x0, y0, x1, y0 + 0.08), (x0, y1 - 0.08, x1, y1), (x0, (y0 + y1) / 2 - 0.045, x1, (y0 + y1) / 2 + 0.045)):
        b.rect(*q, depth + 0.02, c, wood=1.0, bevel=0.01, tex=("wood", 1.3, True))
    if louvre:
        s = np.abs(((YY - y0) / 0.052) % 1 - 0.5)
        m = (box(x0 + 0.06, y0 + 0.08, x1 - 0.06, y1 - 0.08) < 0) & (np.abs(YY - (y0 + y1) / 2) > 0.045)
        b.rgb[m] *= (0.62 + 0.76 * s[m])[..., None]
        b.h[m] += (s[m] - 0.25) * 0.02


def course(b, y=0.0):
    b.rect(-1, y, BW + 1, y + 0.13, 0.05, STONE * 0.98, bevel=0.02, tex=("plaster", 1.4, False))


def opening(b, sd, colour=(0.035, 0.03, 0.026)):
    b.put(sd, -0.34, colour, bevel=0)


def bay(kind):
    b = Bay(100 + kind)
    X0, X1 = 0.78, 1.82
    if kind <= 3:
        lo, hi = 0.62, 2.62
        opening(b, box(X0, lo, X1, hi))
        if kind == 3:  # open casement, bedding airing on the sill
            for s in (0, 1):
                x = X0 if s == 0 else X1 - 0.2
                b.rect(x, lo, x + 0.2, hi, -0.08, (0.62, 0.61, 0.56), tex=("wood", 1.2, True))
                for i in range(4):
                    b.rect(x + 0.04, lo + 0.08 + i * 0.49, x + 0.16, lo + 0.48 + i * 0.49, -0.1, GLASS * 1.8, bevel=0.004)
        else:
            sash(b, X0, lo, X1, hi, 4, curtain=kind != 1)
        surround(b, X0, lo, X1, hi, key=kind == 1)
        if kind == 0:
            shutter(b, X0 - 0.16 - 0.54, lo, X0 - 0.14, hi)
            shutter(b, X1 + 0.14, lo, X1 + 0.16 + 0.54, hi)
        if kind == 1:  # iron balcony rail
            iron = (0.07, 0.07, 0.075)
            for y in (lo + 0.02, lo + 0.78):
                b.rect(X0 - 0.04, y, X1 + 0.04, y + 0.03, 0.09, iron, bevel=0.006)
            for i in range(11):
                x = X0 + (X1 - X0) * i / 10
                b.rect(x - 0.009, lo, x + 0.009, lo + 0.8, 0.085, iron, bevel=0.004)
            for i in range(5):
                cx = X0 + (X1 - X0) * (i + 0.5) / 5
                b.put(np.abs(np.hypot(XX - cx, YY - lo - 0.4) - 0.085) - 0.009, 0.088, iron, bevel=0.004)
        if kind == 2:  # one leaf shut
            shutter(b, X0 + 0.0, lo, (X0 + X1) / 2, hi, depth=-0.01)
            shutter(b, X1 + 0.14, lo, X1 + 0.7, hi)
        if kind == 3:
            m = np.maximum(box(X0 + 0.08, lo - 0.42, X1 - 0.12, lo + 0.05), YY * 0 - 1 + 0.0)
            b.put(m + 0.02 * np.sin(XX * 9), 0.15, (0.72, 0.66, 0.55), bevel=0.02)
            k = m < 0
            b.rgb[k] *= (0.86 + 0.14 * np.sin(XX[k] * 26 + np.sin(YY[k] * 5)))[..., None]
            b.rgb[k & (np.abs((YY - lo + 0.3)) < 0.03)] *= np.array([0.6, 0.35, 0.3])
        course(b)
    elif kind == 4:  # poor room: small window under an oak lintel
        lo, hi, a, c = 0.95, 2.2, 0.98, 1.78
        opening(b, box(a, lo, c, hi))
        sash(b, a, lo, c, hi, 3)
        b.rect(a - 0.22, hi, c + 0.22, hi + 0.2, 0.03, OAK, bevel=0.016, tex=("oak", 1.0, False))
        b.rect(a - 0.08, lo - 0.1, c + 0.08, lo, 0.09, STONE * 0.95, tex=("plaster", 1.4, False))
        shutter(b, c + 0.03, lo, c + 0.5, hi, louvre=False)
    elif kind == 5:  # stone arch shop, stall board down
        sd = arch(0.3, 2.3, 0, 1.95, 0.62)
        stones(b, sd)
        opening(b, sd)
        goods(b, sd, 0.3, 2.3, 0.95)
        b.put(np.maximum(sd, box(0.3, 2.0, 2.3, 2.06)), -0.12, OAK * 0.8, bevel=0.006)
        b.boards(0.3, 0.0, 1.5, 0.86, -0.02, 5)
        b.rect(0.24, 0.84, 1.54, 0.93, 0.13, OAK * 1.1, tex=("oak", 1.0, False))
        b.boards(2.3, 0.35, 2.56, 1.95, 0.06, 2)
    elif kind == 6:  # joiner's shopfront: fascia, small panes, half door
        b.rect(0.06, 0, 2.54, 2.86, 0.05, (0.8, 0.8, 0.78), wood=1.0, tex=("wood", 1.3, True))
        b.rect(0.02, 2.38, 2.58, 2.84, 0.1, (0.72, 0.72, 0.7), wood=1.0, bevel=0.02, tex=("wood", 1.3, False))
        b.rect(0.0, 2.82, 2.6, 2.92, 0.15, (0.84, 0.84, 0.82), wood=1.0, bevel=0.03, tex=("wood", 1.3, False))
        fascia(b, 1.3, 2.61)
        opening(b, box(0.2, 0.86, 1.52, 2.3))
        goods(b, box(0.2, 0.86, 1.52, 2.3), 0.2, 1.52, 0.86)
        for i in range(6):
            x = 0.2 + 1.32 * i / 5
            b.rect(x - 0.016, 0.86, x + 0.016, 2.3, 0.0, (0.8, 0.8, 0.78), wood=1.0, bevel=0.006)
        for i in range(5):
            y = 0.86 + 1.44 * i / 4
            b.rect(0.2, y - 0.016, 1.52, y + 0.016, 0.0, (0.8, 0.8, 0.78), wood=1.0, bevel=0.006)
        for x in (0.24, 0.9):
            b.rect(x, 0.14, x + 0.58, 0.74, 0.03, (0.76, 0.76, 0.74), wood=1.0, bevel=0.03, tex=("wood", 1.3, True))
        opening(b, box(1.7, 0, 2.42, 2.3))
        b.boards(1.7, 0.0, 2.42, 1.05, -0.05, 4)
    elif kind == 7:  # house door with a fanlight, and a barred window
        sd = arch(0.35, 1.4, 0, 2.05, 0.4)
        stones(b, sd, 0.2)
        opening(b, sd)
        b.put(np.maximum(sd, 2.1 - YY), -0.18, GLASS * 1.6, bevel=0)
        for i in range(5):
            t = np.pi * (i + 0.5) / 5
            dx, dy = XX - 0.875, YY - 2.08
            b.put(np.maximum(sd, np.abs(dx * np.sin(t) - dy * np.cos(t)) - 0.011), -0.15, (0.12, 0.11, 0.1), bevel=0.004)
        b.rect(0.35, 2.02, 1.4, 2.12, -0.1, (0.8, 0.8, 0.78), wood=1.0, tex=("wood", 1.3, False))
        b.boards(0.35, 0.04, 1.4, 2.02, -0.14, 2)
        for x in (0.43, 0.95):
            for y, z in ((0.16, 0.78), (0.9, 1.88)):
                b.rect(x, y, x + 0.37, z, -0.11, (0.78, 0.78, 0.76), wood=1.0, bevel=0.035, tex=("wood", 1.3, True))
        b.put(np.hypot(XX - 0.92, YY - 1.02) - 0.035, -0.06, (0.35, 0.27, 0.12), bevel=0.02)
        b.rect(0.28, 0, 1.47, 0.1, 0.12, STONE * 0.85, tex=("plaster", 1.4, False))
        opening(b, box(1.78, 1.25, 2.36, 2.2))
        sash(b, 1.78, 1.25, 2.36, 2.2, 2, curtain=False)
        surround(b, 1.78, 1.25, 2.36, 2.2, 0.11)
        for i in range(5):
            x = 1.84 + 0.115 * i
            b.rect(x - 0.011, 1.25, x + 0.011, 2.2, -0.04, (0.08, 0.075, 0.07), bevel=0.006)
    elif kind == 8:  # carriage gate to the courtyard
        sd = arch(0.22, 2.38, 0, 2.05, 0.7)
        stones(b, sd, 0.24)
        opening(b, sd)
        m = Bay(5)
        m.boards(0.22, 0, 1.3, 3, -0.2, 6)
        m.boards(1.3, 0, 2.38, 3, -0.2, 6)
        for y in (0.12, 0.98, 2.0):
            m.rect(0.22, y, 2.38, y + 0.14, -0.17, (0.76, 0.76, 0.74), wood=1.0, tex=("wood", 1.3, False))
        m.rect(1.27, 0, 1.33, 3, -0.15, (0.7, 0.7, 0.68), wood=1.0)
        for y in (0.19, 1.05, 2.07):
            for i in range(14):
                x = 0.3 + i * 0.155
                m.put(np.hypot(XX - x, YY - y) - 0.018, -0.14, (0.1, 0.09, 0.08), bevel=0.012)
        k = np.clip(0.5 - sd / (BW / PX), 0, 1)
        for n in ("h", "wall", "wood"):
            setattr(b, n, getattr(b, n) * (1 - k) + getattr(m, n) * k)
        b.rgb = b.rgb * (1 - k[..., None]) + m.rgb * k[..., None]
        for x in (0.1, 2.5):  # guard stones
            b.put(np.maximum(np.abs(XX - x) - 0.15 + YY * 0.1, YY - 0.7), 0.15, STONE * 0.8, bevel=0.08, tex=("plaster", 1.4, False))
    elif kind == 9:  # workshop: wide opening under an oak beam, planks leaning
        opening(b, box(0.25, 0, 2.35, 2.35))
        goods(b, box(0.25, 0, 2.35, 2.35), 0.25, 2.35, 0.0)
        b.rect(0.02, 2.35, 2.58, 2.66, 0.04, OAK, bevel=0.02, tex=("oak", 0.8, False))
        for x in (0.12, 2.36):
            b.rect(x, 0, x + 0.14, 2.35, 0.02, OAK * 0.95, tex=("oak", 0.8, True))
        for i in range(4):
            x = 1.7 + i * 0.13
            b.put(np.maximum(np.abs(XX - x - YY * 0.06) - 0.055, np.abs(YY - 1.0) - 1.0), 0.05 - i * 0.02, (0.68, 0.54, 0.36), bevel=0.008, tex=("oak", 1.1, True))
        b.boards(0.25, 0, 1.2, 1.05, -0.05, 5)
    elif kind == 10:  # blind bay: a filled-in window
        b.rect(0.85, 0.75, 1.75, 2.5, -0.05, (0.77, 0.75, 0.7), wall=0.8, bevel=0.01)
        surround(b, 0.85, 0.75, 1.75, 2.5, 0.12)
        course(b)
    elif kind == 11:  # attic dormer face: one casement filling most of the bay
        b.rect(0.0, 0.0, 2.6, 3.1, 0.0, STONE * 0.96, tex=("plaster", 1.4, False))
        opening(b, box(0.5, 0.35, 2.1, 2.7))
        sash(b, 0.5, 0.35, 2.1, 2.7, 3, curtain=False)
        surround(b, 0.5, 0.35, 2.1, 2.7, 0.2)
    return b.finish()


def stones(b, sd, w=0.26):
    """Dressed voussoirs and jambs round an opening given by its distance field."""
    ring = np.maximum(sd - w, -sd - 0.02)
    b.put(ring, 0.04, STONE, bevel=0.014, tex=("plaster", 1.4, False))
    cx = 1.3 if w > 0.21 else 0.875
    ang = np.arctan2(XX - cx, np.maximum(0.001, YY - 1.5))
    joints = np.where(YY > 2.0, np.abs((ang * 5.2) % 1 - 0.5) * 0.18, np.abs((YY / 0.38) % 1 - 0.5) * 0.38)
    m = (ring < -0.004) & (joints < 0.008)
    b.rgb[m] *= 0.62
    b.h[m] -= 0.012


def goods(b, sd, x0, x1, floor):
    """Dim shelves with jars, loaves and rolls of cloth inside an opening."""
    inside = np.clip(-sd / 0.03, 0, 1)
    glow = sstep(2.6, 0.2, YY) * 0.05
    b.rgb += (inside * glow)[..., None] * np.array([1.0, 0.8, 0.55])
    tones = [hexc(c) for c in ("#7a4a2c", "#8c6b3e", "#54402e", "#6d2f26", "#77705c", "#3d4a4a", "#9a7a48")]
    for y in np.arange(floor + 0.25, floor + 1.25, 0.42):
        b.put(np.maximum(sd + 0.02, box(x0, y - 0.035, x1, y)), -0.31, OAK * 0.42, bevel=0.004)
        x = x0 + 0.05
        while x < x1 - 0.12:
            w, h = b.r.uniform(0.07, 0.2), b.r.uniform(0.12, 0.3)
            c = tones[b.r.integers(len(tones))] * b.r.uniform(0.35, 0.65)
            cyl = 0.65 + 0.35 * np.cos(np.clip((XX - x - w / 2) / (w / 2), -1, 1) * 1.4)
            b.put(np.maximum(sd + 0.02, box(x, y, x + w, y + h)), -0.29, c * cyl[..., None], bevel=0.01)
            x += w + b.r.uniform(0.01, 0.07)


def fascia(b, cx, y):
    """Painted sign band: a gilt tool of the trade between two scrolls, no lettering."""
    gilt = (0.78, 0.6, 0.26)
    for s in (-1, 1):
        for i in range(3):
            b.put(np.abs(np.hypot(XX - cx - s * (0.42 + i * 0.2), YY - y) - 0.06 + i * 0.012) - 0.011, 0.112, gilt, bevel=0.004)
    b.put(np.maximum(np.abs(XX - cx) - 0.2, np.abs(YY - y) - 0.025), 0.114, gilt, bevel=0.008)
    b.put(np.hypot((XX - cx) / 1.0, (YY - y) / 1.0) - 0.075, 0.116, gilt, bevel=0.03)


def bays():
    with ProcessPoolExecutor(3) as pool:
        parts = list(pool.map(bay, range(12)))
    for i, name in enumerate(("bays", "bays-n", "bays-m")):
        sheet = np.concatenate([np.concatenate([parts[j * 4 + k][i] for k in range(4)], 1) for j in range(3)], 0)
        save(name, sheet, 86)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    only = sys.argv[2:]
    jobs = [setts, ashlar, rubble, slate, tile, soils, wood, water, foliage, sky]
    if only:
        jobs = [j for j in jobs if j.__name__ in only]
    with ProcessPoolExecutor(4) as pool:
        for f in [pool.submit(j) for j in jobs]:
            f.result()
    if not only or "bays" in only:
        bays()
