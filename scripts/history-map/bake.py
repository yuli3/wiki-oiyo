"""Bake the base maps for the 3D history map series (src/components/mdx/HistoryMap3D.astro).

All inputs are open data read straight from their public buckets:

  Copernicus Sentinel-2 L2A true colour (TCI), AWS Open Data "sentinel-cogs" bucket.
    The scenes per 100 km tile are fixed in <map>-scenes.json (September to mid-October 2024-2025,
    lowest cloud first, picked once so the bake is repeatable); clouds are masked with the SCL band
    and each pixel takes the median of the clear scenes. Licence: Copernicus data, free and open
    ("Contains modified Copernicus Sentinel data 2024-2025").
  Copernicus DEM GLO-90, AWS Open Data "copernicus-dem-90m" bucket.
    Licence: free use with attribution ("Copernicus DEM (c) DLR e.V. 2010-2014 and
    (c) Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the
    European Union and ESA").

Writes for each map in MAPS:
  public/images/history-map/<map>.webp         satellite mosaic, sea toned, rivers traced from the DEM
  public/images/history-map/<map>-height.png   8-bit height map for the 3D view (white = height_max m)
  public/images/history-map/<map>-land.png     land mask (opaque = land), used to keep colour off the sea

Rivers: D8 flow accumulation on the DEM after a priority flood; a cell draining more than
`river_km2` is drawn, wider as the catchment grows. This finds the Han, Geum, Imjin and the rest
without any hand tracing; the lines are today's courses.

Run:  python3 scripts/history-map/bake.py [map ...]
Needs numpy, Pillow and rasterio (pip install rasterio).
"""
import heapq, json, math, os, sys

import numpy as np
from PIL import Image

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif")
os.environ.setdefault("GDAL_HTTP_MULTIRANGE", "YES")
import rasterio  # noqa: E402
from rasterio.transform import from_bounds  # noqa: E402
from rasterio.warp import Resampling, reproject  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
HERE = os.path.dirname(__file__)
S2 = "/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs"
DEM = "/vsicurl/https://copernicus-dem-90m.s3.amazonaws.com"

MAPS = {
    # 한강 유역과 그 둘레: 평양에서 경주 북쪽까지. Must match `map` in src/lib/history-map/maps/han-river.ts.
    "han-river": dict(south=35.6, north=39.3, west=125.0, east=129.6, width=2048, height_max=1800, river_km2=900),
}

SEA = np.array([22, 44, 66], dtype=np.float64)
RIVER = np.array([92, 150, 196], dtype=np.float64)


def grid(c):
    lat_mid = math.radians((c["south"] + c["north"]) / 2)
    aspect = (c["east"] - c["west"]) * math.cos(lat_mid) / (c["north"] - c["south"])
    w = c["width"]
    h = round(w / aspect)
    return w, h, from_bounds(c["west"], c["south"], c["east"], c["north"], w, h), aspect


def read_scene(url, tf, w, h):
    """True colour at about 160 m with clouds, cloud shadow, snow and gaps set to 0 (from the SCL band)."""
    part = np.zeros((3, h, w), dtype=np.uint8)
    with rasterio.open(f"{url}/TCI.tif", overview_level=3) as src:  # 1/16 of 10 m
        reproject(rasterio.band(src, [1, 2, 3]), part, dst_transform=tf, dst_crs="EPSG:4326",
                  resampling=Resampling.average, src_nodata=0, dst_nodata=0)
    scl = np.zeros((h, w), dtype=np.uint8)
    with rasterio.open(f"{url}/SCL.tif", overview_level=2) as src:  # 1/8 of 20 m
        reproject(rasterio.band(src, 1), scl, dst_transform=tf, dst_crs="EPSG:4326",
                  resampling=Resampling.nearest, src_nodata=0, dst_nodata=0)
    bad = np.isin(scl, (0, 1, 3, 8, 9, 10, 11)) | (part.max(axis=0) == 0)
    return part, ~bad


def satellite(name, c, w, h, tf):
    """Per 100 km tile, the per-pixel median of several cloud-masked September/October scenes."""
    picks = json.load(open(os.path.join(HERE, f"{name}-scenes.json")))
    rgb = np.zeros((h, w, 3), dtype=np.uint8)
    filled = np.zeros((h, w), dtype=bool)
    for tile, scenes in sorted(picks.items()):
        zone, band, sq = tile[:2], tile[2], tile[3:]
        stack, masks = [], []
        for scene in scenes:
            day = scene.split("_")[2]
            url = f"{S2}/{zone}/{band}/{sq}/{day[:4]}/{int(day[4:6])}/{scene}"
            part, ok = read_scene(url, tf, w, h)
            stack.append(part)
            masks.append(ok)
        footprint = np.any(masks, axis=0)
        rows, cols = np.nonzero(footprint & ~filled)
        if rows.size == 0:
            continue
        r0, r1, c0, c1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
        sub = np.stack([s[:, r0:r1, c0:c1] for s in stack]).astype(np.float32)  # n, 3, y, x
        ok = np.stack([m[r0:r1, c0:c1] for m in masks])
        sub[~np.repeat(ok[:, None], 3, axis=1)] = np.nan
        med = np.nanmedian(sub, axis=0)  # 3, y, x
        take = footprint[r0:r1, c0:c1] & ~filled[r0:r1, c0:c1]
        rgb[r0:r1, c0:c1][take] = np.nan_to_num(med.transpose(1, 2, 0)[take]).astype(np.uint8)
        filled[r0:r1, c0:c1] |= take
        print(" ", tile, len(scenes), "scenes")
    return rgb.astype(np.float64), filled


def dem(c, w, h, tf):
    out = np.full((h, w), np.nan, dtype=np.float32)
    for lat in range(math.floor(c["south"]), math.ceil(c["north"])):
        for lon in range(math.floor(c["west"]), math.ceil(c["east"])):
            tag = f"Copernicus_DSM_COG_30_N{lat:02d}_00_E{lon:03d}_00_DEM"
            try:
                with rasterio.open(f"{DEM}/{tag}/{tag}.tif") as src:
                    part = np.full((h, w), np.nan, dtype=np.float32)
                    reproject(rasterio.band(src, 1), part, dst_transform=tf, dst_crs="EPSG:4326",
                              resampling=Resampling.average, dst_nodata=np.nan)
                out = np.where(np.isnan(out), part, out)
            except rasterio.errors.RasterioIOError:
                pass  # open sea: no tile
    return np.nan_to_num(out, nan=0.0)


def flow_accumulation(g, sea):
    """Priority flood from the sea and the map edge, then D8 accumulation in that order."""
    h, w = g.shape
    done = np.zeros((h, w), dtype=bool)
    order = []
    receiver = np.full(h * w, -1, dtype=np.int64)
    heap = []
    edge = sea.copy()
    edge[0, :] = edge[-1, :] = edge[:, 0] = edge[:, -1] = True
    for r, cc in zip(*np.nonzero(edge)):
        heapq.heappush(heap, (float(g[r, cc]), int(r * w + cc)))
        done[r, cc] = True
    flat = g.ravel()
    moves = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    while heap:
        z, i = heapq.heappop(heap)
        order.append(i)
        r, cc = divmod(i, w)
        for dr, dc in moves:
            rr, c2 = r + dr, cc + dc
            if 0 <= rr < h and 0 <= c2 < w and not done[rr, c2]:
                done[rr, c2] = True
                j = rr * w + c2
                receiver[j] = i
                heapq.heappush(heap, (max(float(flat[j]), z), j))
    acc = np.ones(h * w)
    for i in reversed(order):
        if receiver[i] >= 0:
            acc[receiver[i]] += acc[i]
    return acc.reshape(h, w)


def blur(a, k):
    out = a.astype(np.float64)
    for _ in range(3):
        for axis in (0, 1):
            pad = np.pad(out, [(k, k) if i == axis else (0, 0) for i in range(2)], mode="edge")
            cs = np.insert(np.cumsum(pad, axis=axis), 0, 0, axis=axis)
            n = out.shape[axis]
            out = (np.take(cs, np.arange(2 * k + 1, 2 * k + 1 + n), axis=axis) - np.take(cs, np.arange(n), axis=axis)) / (2 * k + 1)
    return out


def bake(name):
    c = MAPS[name]
    w, h, tf, aspect = grid(c)
    print(name, w, h, "aspect", round(aspect, 4))
    g = dem(c, w, h, tf)
    sea = g <= 0.5
    rgb, filled = satellite(name, c, w, h, tf)

    # Satellite tone: lift the dark L2A true colour, then even out tile seams a little.
    land = ~sea
    rgb = np.clip((rgb / 255.0) ** 0.8 * 255 * 1.12, 0, 255)
    rgb[~filled] = SEA
    # Sea: one calm colour, with a soft shelf glow along the coast.
    near = blur(land.astype(np.float64), 6)
    sea_col = SEA + (np.array([46, 86, 112]) - SEA) * np.clip(near * 2, 0, 1)[..., None]
    soft_land = np.clip(blur(land.astype(np.float64), 1), 0, 1)[..., None]
    rgb = rgb * soft_land + sea_col * (1 - soft_land)

    # Rivers from the DEM, on a half-size grid to keep the flood fast.
    small = np.asarray(Image.fromarray(g).resize((w // 2, h // 2), Image.BILINEAR), dtype=np.float64)
    small_sea = np.asarray(Image.fromarray(sea.astype(np.uint8) * 255).resize((w // 2, h // 2), Image.NEAREST)) > 127
    acc = flow_accumulation(small, small_sea)
    cell_km2 = (c["north"] - c["south"]) * 111.32 / (h // 2) * (c["east"] - c["west"]) * 111.32 * math.cos(math.radians(37.5)) / (w // 2)
    km2 = acc * cell_km2
    strength = np.clip(np.log10(np.maximum(km2, 1) / c["river_km2"]) / 1.3, 0, 1) * ~small_sea
    river = np.asarray(Image.fromarray((strength * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR), dtype=np.float64) / 255
    width_soft = blur(river, 1)
    alpha = np.clip(width_soft * 2.2, 0, 0.85)[..., None] * soft_land
    rgb = rgb * (1 - alpha) + RIVER * alpha

    out = os.path.join(ROOT, "public", "images", "history-map")
    os.makedirs(out, exist_ok=True)
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(os.path.join(out, f"{name}.webp"), quality=82, method=6)
    hm = np.clip(blur(np.where(sea, 0, g), 1), 0, c["height_max"]) / c["height_max"]
    hw = 512
    Image.fromarray((hm * 255).astype(np.uint8)).resize((hw, round(hw / aspect)), Image.LANCZOS).save(os.path.join(out, f"{name}-height.png"))
    mask = Image.fromarray((soft_land[..., 0] * 255).astype(np.uint8)).resize((1024, round(1024 / aspect)), Image.LANCZOS)
    white = Image.new("L", mask.size, 255)  # land in the alpha channel, so canvas "destination-in" and SVG masks both read it
    Image.merge("RGBA", (white, white, white, mask)).save(os.path.join(out, f"{name}-land.png"))
    print(name, "done; elev max", round(float(g.max())), "land", round(float(land.mean()), 3))


if __name__ == "__main__":
    for m in sys.argv[1:] or MAPS:
        bake(m)
