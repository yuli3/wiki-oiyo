"""Bake the base map for the Rome timelapse (src/components/mdx/RomeTimelapse.astro).

Reads open elevation tiles (Terrarium PNG, Mapzen/AWS "elevation-tiles-prod") for
central Rome and writes:

  public/images/rome-timelapse/relief-light.webp   shaded relief
  src/lib/rome-timelapse/river.json                Tiber centre line traced from the
                                                   elevation grid (0..1 map units)

Run:  python3 scripts/rome-timelapse/bake.py
Needs numpy and Pillow. The map window below must match MAP in
src/lib/rome-timelapse/logic.ts.
"""
import heapq, io, json, math, os, urllib.request

import numpy as np
from PIL import Image

Z = 14
SOUTH, NORTH = 41.862, 41.928
WEST, EAST = 12.432, 12.536
ROOT = os.path.join(os.path.dirname(__file__), "..", "..")


def px(lat, lon):
    n = 256 * 2 ** Z
    s = math.sin(math.radians(lat))
    return (lon + 180) / 360 * n, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n


def fetch():
    x0, y0 = px(NORTH, WEST)
    x1, y1 = px(SOUTH, EAST)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    big = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            u = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png"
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


def relief(g, base, low, high, light, dark):
    s = blur(np.maximum(g, 13.0), 1)  # fill the river notch; the river is drawn as a vector
    gy, gx = np.gradient(s)
    # light from the north-west, gentle vertical exaggeration for a city of low hills
    shade = np.clip((-gx - gy) * 0.3, -1, 1)
    t = np.clip((s - 13) / 62, 0, 1)[..., None] ** 0.7
    col = np.array(low) * (1 - t) + np.array(high) * t
    col = np.where(shade[..., None] > 0, col + (np.array(light) - col) * shade[..., None],
                   col + (np.array(dark) - col) * -shade[..., None])
    _ = base
    return Image.fromarray(np.clip(col, 0, 255).astype(np.uint8))


def main():
    g = fetch()
    out = os.path.join(ROOT, "public", "images", "rome-timelapse")
    os.makedirs(out, exist_ok=True)
    size = (1200, round(1200 * g.shape[0] / g.shape[1]))
    relief(g, None, (203, 213, 196), (246, 238, 219), (255, 252, 240), (126, 122, 104)).resize(size, Image.LANCZOS).save(
        os.path.join(out, "relief-light.webp"), quality=78, method=6)
    lib = os.path.join(ROOT, "src", "lib", "rome-timelapse")
    os.makedirs(lib, exist_ok=True)
    with open(os.path.join(lib, "river.json"), "w") as f:
        json.dump({"source": "Terrarium elevation tiles z14 (Mapzen, AWS Open Data)", "aspect": round(g.shape[1] / g.shape[0], 4),
                   "tiber": trace_river(g)}, f)
        f.write("\n")
    print(g.shape, size)


if __name__ == "__main__":
    main()
