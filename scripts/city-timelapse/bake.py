"""Bake the base maps for the city timelapse series (src/components/mdx/CityTimelapse.astro).

Reads open elevation tiles (Terrarium PNG, Mapzen/AWS "elevation-tiles-prod") and writes
for each city in CITIES:

  public/images/city-timelapse/<city>.webp     shaded relief, with wide water painted in
  public/images/city-timelapse/<city>-water.webp  the same water alone on a transparent ground
                                               (cities with `waterOverlay: true`)
  public/images/city-timelapse/<city>-height.png  height map for the 3D view (cities with `height_max`,
                                               which must match `terrainMaxM` in the data file)
  src/lib/city-timelapse/cities/rome-water.ts  (Rome only) Tiber centre line traced from
                                               the elevation grid, in 0..1 map units

Run:  python3 scripts/city-timelapse/bake.py [city ...]
Needs numpy and Pillow. Each window below must match `map` in the city's data file
under src/lib/city-timelapse/cities/.

Water: the sea is every cell at or below sea level. A wide river or lake shows up in the
elevation grid as a large, perfectly flat, low patch, so it is found as "flat, below
`river_max` metres, and part of a patch bigger than `river_min_cells`". A river that
drops along its course (the Han) is smooth rather than level; `river_slope` switches to
a smoothed-slope test for it. Narrow streams are not painted. The shoreline is today's; land reclaimed from the sea shows as land.
"""
import heapq, io, json, math, os, sys, urllib.request

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")

CITIES = {
    "rome": dict(zoom=14, south=41.862, north=41.928, west=12.432, east=12.536,
                 low=13, span=62, shade=0.3, fill=13.0, trace_river=True, height_max=150),
    "seoul": dict(zoom=13, south=37.475, north=37.625, west=126.885, east=127.145,
                  low=10, span=330, shade=0.11, river_max=25.0, river_slope=0.2, river_min_cells=3000, height_max=560),
    "busan": dict(zoom=13, south=35.035, north=35.235, west=128.94, east=129.2,
                  low=0, span=420, shade=0.1, river_max=4.0, river_min_cells=6000, height_max=660),
    "tokyo": dict(zoom=13, south=35.615, north=35.745, west=139.675, east=139.835,
                  low=0, span=42, shade=0.3, smooth=5, river_max=3.0, river_slope=0.15, river_min_cells=1500, height_max=70),
    "beijing": dict(zoom=13, south=39.835, north=39.995, west=116.27, east=116.515,
                    low=36, span=30, shade=0.25, smooth=9, height_max=140),
}

LAND_LOW, LAND_HIGH = (203, 213, 196), (246, 238, 219)
LIGHT, DARK = (255, 252, 240), (126, 122, 104)
WATER, WATER_EDGE = (176, 212, 228), (120, 160, 186)


def px(lat, lon, z):
    n = 256 * 2 ** z
    s = math.sin(math.radians(lat))
    return (lon + 180) / 360 * n, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n


def fetch(c):
    z = c["zoom"]
    x0, y0 = px(c["north"], c["west"], z)
    x1, y1 = px(c["south"], c["east"], z)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    big = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            u = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{tx}/{ty}.png"
            a = np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(u).read())).convert("RGB")).astype(np.float64)
            big[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = (
                a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
            )
    return big[int(y0 - ty0 * 256):int(y1 - ty0 * 256), int(x0 - tx0 * 256):int(x1 - tx0 * 256)]


def blur(a, r):
    """Three box passes approximate a Gaussian of radius r (pixels)."""
    k = max(1, int(round(r)))
    out = a.astype(np.float64)
    for _ in range(3):
        for axis in (0, 1):
            pad = np.pad(out, [(k, k) if i == axis else (0, 0) for i in range(2)], mode="edge")
            c = np.cumsum(pad, axis=axis)
            c = np.insert(c, 0, 0, axis=axis)
            n = out.shape[axis]
            hi = np.take(c, np.arange(2 * k + 1, 2 * k + 1 + n), axis=axis)
            lo = np.take(c, np.arange(0, n), axis=axis)
            out = (hi - lo) / (2 * k + 1)
    return out


def big_patches(mask, min_cells):
    """Keep only 4-connected patches of `mask` with at least `min_cells` cells."""
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    keep = np.zeros_like(mask, dtype=bool)
    for r0, c0 in zip(*np.nonzero(mask)):
        if seen[r0, c0]:
            continue
        stack, cells = [(r0, c0)], []
        seen[r0, c0] = True
        while stack:
            r, c = stack.pop()
            cells.append((r, c))
            for rr, cc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
                if 0 <= rr < h and 0 <= cc < w and mask[rr, cc] and not seen[rr, cc]:
                    seen[rr, cc] = True
                    stack.append((rr, cc))
        if len(cells) >= min_cells:
            rows, cols = zip(*cells)
            keep[rows, cols] = True
    return keep


def water_mask(g, c):
    sea = g <= 0.3
    if "river_max" not in c:
        return big_patches(sea, 400)
    gy, gx = np.gradient(g)
    slope = np.hypot(gx, gy)
    if "river_slope" in c:  # a river that drops along its course: smooth rather than level
        slope = blur(slope, 2)
    flat = (slope < c.get("river_slope", 0.02)) & (g < c["river_max"])
    wide = big_patches(sea | flat, c["river_min_cells"])
    if "river_slope" in c:  # close the gaps that bridges and islets leave
        wide = blur(wide.astype(np.float64), 4) > 0.4
    return wide | big_patches(sea, 400)


def trace_river(g):
    """Cheapest path down the incised channel from the top edge to the bottom edge."""
    h, w = g.shape
    cost = np.maximum(g - 6.5, 0) ** 2 + 0.05
    start = (0, int(np.argmin(g[0, : w // 2])))
    goal_row = h - 1
    dist = np.full((h, w), np.inf)
    prev = {}
    dist[start] = 0
    heap = [(0.0, start)]
    end = None
    while heap:
        d, (r, c) = heapq.heappop(heap)
        if d > dist[r, c]:
            continue
        if r == goal_row:
            end = (r, c)
            break
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            rr, cc = r + dr, c + dc
            if 0 <= rr < h and 0 <= cc < w:
                nd = d + cost[rr, cc] * math.hypot(dr, dc)
                if nd < dist[rr, cc]:
                    dist[rr, cc] = nd
                    prev[(rr, cc)] = (r, c)
                    heapq.heappush(heap, (nd, (rr, cc)))
    path = [end]
    while path[-1] != start:
        path.append(prev[path[-1]])
    path.reverse()
    pts = np.array([(c, r) for r, c in path], dtype=np.float64)
    for _ in range(8):  # smooth the pixel staircase
        pts[1:-1] = (pts[:-2] + 2 * pts[1:-1] + pts[2:]) / 4
    pts = pts[::9].tolist() + [pts[-1].tolist()]
    return [[round(x / w, 4), round(y / h, 4)] for x, y in pts]


def relief(g, c, water):
    s = blur(np.maximum(g, c.get("fill", -1e9)), c.get("smooth", 1))  # flat cities need more, to hide building noise
    gy, gx = np.gradient(s)
    shade = np.clip((-gx - gy) * c["shade"], -1, 1)  # light from the north-west
    t = np.clip((s - c["low"]) / c["span"], 0, 1)[..., None] ** 0.7
    col = np.array(LAND_LOW) * (1 - t) + np.array(LAND_HIGH) * t
    col = np.where(shade[..., None] > 0, col + (np.array(LIGHT) - col) * shade[..., None],
                   col + (np.array(DARK) - col) * -shade[..., None])
    if water.any():
        soft = blur(water.astype(np.float64), 1)[..., None]
        edge = np.clip(1 - np.abs(soft - 0.5) * 2.4, 0, 1) * 0.55
        col = col * (1 - soft) + np.array(WATER) * soft
        col = col * (1 - edge) + np.array(WATER_EDGE) * edge
    return Image.fromarray(np.clip(col, 0, 255).astype(np.uint8))


def water_overlay(water):
    """The same water as a transparent layer, drawn over the built-up area so it never tints the river."""
    soft = blur(water.astype(np.float64), 1)
    edge = (np.clip(1 - np.abs(soft - 0.5) * 2.4, 0, 1) * 0.55)[..., None]
    col = np.array(WATER) * (1 - edge) + np.array(WATER_EDGE) * edge
    alpha = np.clip((soft - 0.25) / 0.5, 0, 1) * 255
    return Image.fromarray(np.dstack([col, alpha]).astype(np.uint8), "RGBA")


def bake(name):
    c = CITIES[name]
    g = fetch(c)
    water = np.zeros(g.shape, dtype=bool) if c.get("trace_river") else water_mask(g, c)
    out = os.path.join(ROOT, "public", "images", "city-timelapse")
    os.makedirs(out, exist_ok=True)
    size = (1200, round(1200 * g.shape[0] / g.shape[1]))
    relief(g, c, water).resize(size, Image.LANCZOS).save(os.path.join(out, f"{name}.webp"), quality=78, method=6)
    if water.any():
        water_overlay(water).resize(size, Image.LANCZOS).save(os.path.join(out, f"{name}-water.webp"), quality=80, method=6)
    aspect = round(g.shape[1] / g.shape[0], 4)
    if c.get("height_max"):  # 8-bit height map for the 3D view: 0 = sea level, 255 = height_max metres
        hm = np.clip(blur(np.where(water, np.minimum(g, 12), g), c.get("smooth", 1)), 0, c["height_max"]) / c["height_max"] * 255
        Image.fromarray(hm.astype(np.uint8)).resize((256, round(256 / aspect)), Image.LANCZOS).save(os.path.join(out, f"{name}-height.png"), optimize=True)
    if c.get("trace_river"):
        lib = os.path.join(ROOT, "src", "lib", "city-timelapse", "cities")
        with open(os.path.join(lib, f"{name}-water.ts"), "w") as f:
            f.write("// Baked by scripts/city-timelapse/bake.py — do not edit by hand.\n")
            f.write(f"export const {name.upper()}_WATER = " + json.dumps({"aspect": aspect, "tiber": trace_river(g)}) + ";\n")
    print(name, g.shape, "aspect", aspect, "elev", round(float(g.min()), 1), round(float(g.max()), 1), "water", round(float(water.mean()), 3))


if __name__ == "__main__":
    for city in sys.argv[1:] or CITIES:
        bake(city)
