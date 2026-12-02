"""Bake today's real building pattern for the 3D view of the city timelapse.

Reads the open Overture Maps buildings layer (footprints from OpenStreetMap and other open
sources, ODbL) straight from its public bucket and writes, for each city window in bake.py:

  public/images/city-timelapse/<city>-buildings.png   one pixel per 50-150 m cell (160 across):
      R = share of the cell covered by buildings (0..255 = 0..100%)
      G = footprint-weighted mean building height in metres (clipped at 255)
      B = tallest building in the cell, metres / 3 (clipped at 255)

Only this small grid is shipped, never the footprints themselves. Buildings with no height
use floors x 3.3 m, and failing that are counted as 7 m.

Run:  python3 scripts/city-timelapse/buildings.py [city ...]
Needs numpy, Pillow, pyarrow, shapely and requests. The first run indexes the release
(about a minute) into the cache folder given by OVERTURE_CACHE (default /tmp/overture).
"""
import io, json, os, re, sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import requests
import shapely
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from bake import CITIES, ROOT, px  # noqa: E402

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
RELEASE = "2026-11-18.0"
PREFIX = f"release/{RELEASE}/theme=buildings/type=building/"
CACHE = os.environ.get("OVERTURE_CACHE", "/tmp/overture")
GRID_W = 160


class Remote(io.RawIOBase):
    """A parquet file on the bucket, read with HTTP range requests."""

    def __init__(self, key, size):
        self.url, self.size, self.pos = BUCKET + key, size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = offset if whence == 0 else self.pos + offset if whence == 1 else self.size + offset
        return self.pos

    def readinto(self, buf):
        n = min(len(buf), self.size - self.pos)
        if n <= 0:
            return 0
        for attempt in range(5):
            try:
                r = requests.get(self.url, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"}, timeout=120)
                r.raise_for_status()
                break
            except requests.RequestException:
                if attempt == 4:
                    raise
        buf[: len(r.content)] = r.content
        self.pos += len(r.content)
        return len(r.content)


def open_file(key, size):
    return pq.ParquetFile(pa.PythonFile(io.BufferedReader(Remote(key, size), buffer_size=1 << 20), mode="r"))


def listing():
    out, token = [], None
    while True:
        url = BUCKET + "?list-type=2&prefix=" + PREFIX
        if token:
            url += "&continuation-token=" + requests.utils.quote(token, safe="")
        xml = requests.get(url, timeout=60).text
        out += [(k, int(s)) for k, s in re.findall(r"<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>", xml)]
        more = re.search(r"<NextContinuationToken>([^<]+)<", xml)
        if not more:
            return out
        token = more.group(1)


def footer(item):
    key, size = item
    md = open_file(key, size).metadata
    col = {md.schema.column(i).path: i for i in range(md.num_columns)}
    groups = []
    for g in range(md.num_row_groups):
        rg = md.row_group(g)
        st = lambda name: rg.column(col[name]).statistics  # noqa: E731
        groups.append([st("bbox.xmin").min, st("bbox.xmax").max, st("bbox.ymin").min, st("bbox.ymax").max])
    return key, size, groups


def index():
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f"index-{RELEASE}.json")
    if not os.path.exists(path):
        with ThreadPoolExecutor(16) as pool:
            found = list(pool.map(footer, listing()))
        json.dump(found, open(path, "w"))
    return json.load(open(path))


def read_group(job):
    key, size, g, c = job
    t = open_file(key, size).read_row_group(g, columns=["bbox", "height", "num_floors", "geometry"])
    bbox = t.column("bbox").combine_chunks()
    x = (bbox.field("xmin").to_numpy(zero_copy_only=False) + bbox.field("xmax").to_numpy(zero_copy_only=False)) / 2
    y = (bbox.field("ymin").to_numpy(zero_copy_only=False) + bbox.field("ymax").to_numpy(zero_copy_only=False)) / 2
    keep = (x >= c["west"]) & (x <= c["east"]) & (y >= c["south"]) & (y <= c["north"])
    if not keep.any():
        return None
    t = t.filter(pa.array(keep))
    geom = shapely.from_wkb(t.column("geometry").to_numpy(zero_copy_only=False))
    lat = y[keep]
    # square degrees -> square metres at this latitude
    area = shapely.area(geom) * (111_320.0**2) * np.cos(np.radians(lat))
    height = t.column("height").to_numpy(zero_copy_only=False).astype(np.float64)
    floors = t.column("num_floors").to_numpy(zero_copy_only=False).astype(np.float64)
    return x[keep], lat, area, height, floors


def bake(name, files):
    c = CITIES[name]
    jobs = [
        (key, size, g, c)
        for key, size, groups in files
        for g, (x0, x1, y0, y1) in enumerate(groups)
        if x0 <= c["east"] and x1 >= c["west"] and y0 <= c["north"] and y1 >= c["south"]
    ]
    with ThreadPoolExecutor(12) as pool:
        parts = [p for p in pool.map(read_group, jobs) if p is not None]
    lon, lat, area, height, floors = (np.concatenate(v) for v in zip(*parts))
    known = ~np.isnan(height)
    by_floors = ~known & ~np.isnan(floors)
    h = np.where(known, height, np.where(by_floors, floors * 3.3, 7.0))

    z = c["zoom"]
    x0, y0 = px(c["north"], c["west"], z)
    x1, y1 = px(c["south"], c["east"], z)
    gw = GRID_W
    gh = round(gw * (y1 - y0) / (x1 - x0))
    n = 256 * 2**z
    s = np.sin(np.radians(lat))
    wx = (lon + 180) / 360 * n
    wy = (0.5 - np.log((1 + s) / (1 - s)) / (4 * np.pi)) * n
    col = np.clip(((wx - x0) / (x1 - x0) * gw).astype(int), 0, gw - 1)
    row = np.clip(((wy - y0) / (y1 - y0) * gh).astype(int), 0, gh - 1)
    flat = row * gw + col
    cover = np.bincount(flat, weights=area, minlength=gw * gh)
    weighted = np.bincount(flat, weights=area * h, minlength=gw * gh)
    tallest = np.zeros(gw * gh)
    np.maximum.at(tallest, flat, h)
    width_m = (c["east"] - c["west"]) * 111_320.0 * np.cos(np.radians((c["north"] + c["south"]) / 2))
    cell = (width_m / gw) ** 2
    mean = np.divide(weighted, cover, out=np.zeros_like(cover), where=cover > 0)
    img = np.dstack([
        np.clip(cover / cell, 0, 1) * 255,
        np.clip(mean, 0, 255),
        np.clip(tallest / 3, 0, 255),
    ]).reshape(gh, gw, 3).astype(np.uint8)
    out = os.path.join(ROOT, "public", "images", "city-timelapse", f"{name}-buildings.png")
    Image.fromarray(img, "RGB").save(out, optimize=True)
    print(name, "groups", len(jobs), "buildings", len(h), "height known", round(float(known.mean()), 3),
          "by floors", round(float(by_floors.mean()), 3), "covered", round(float((cover / cell).clip(0, 1).mean()), 3),
          "tallest", round(float(h.max())), "grid", (gw, gh))


if __name__ == "__main__":
    files = index()
    for city in sys.argv[1:] or CITIES:
        bake(city, files)
