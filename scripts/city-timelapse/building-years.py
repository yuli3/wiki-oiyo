"""Bake when today's buildings went up, for the 3D view of the city timelapse (Seoul, Busan).

Source: 국토교통부 건축HUB 건축물대장정보 서비스 (공공데이터포털 15134735), 표제부의 사용승인일과
연면적. The register has no coordinates, so building-years-harvest.mjs sums it per 법정동
into scripts/city-timelapse/data/<city>-building-years.json. This script spreads those
years over the same grid as <city>-buildings.png and writes

  public/images/city-timelapse/<city>-years.png   one pixel per cell (160 across):
      R, G, B = the year by which 10%, 50% and 90% of the 법정동's floor area that stands
                today had been approved for use, as year - 1900 (0 = no data)

Only buildings that stand today are in the register: a block rebuilt in 2005 counts as 2005.

Seoul: each cell takes the 법정동 it lies in (outlines: southkorea/seoul-maps, 도로명주소 2015).
Busan: no open 법정동 outline was at hand, so the 행정동 outlines of vuski/admdongkor are used;
a 행정동 takes the 법정동 of the same name without its number (대연3동 -> 대연동), and where no
name matches it takes the years of its 구 as a whole.

Run:  python3 scripts/city-timelapse/building-years.py [city ...]
Needs numpy, Pillow and requests.
"""
import json, os, re, sys

import numpy as np
import requests
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(__file__))
from bake import CITIES, ROOT, px  # noqa: E402

GRID_W = 160
DATA = os.path.join(os.path.dirname(__file__), "data")
SEOUL = "https://raw.githubusercontent.com/southkorea/seoul-maps/master/juso/2015/json/seoul_neighborhoods_geo_simple.json"
HANGJEONG = "https://raw.githubusercontent.com/vuski/admdongkor/master/ver20261001/HangJeongDong_ver20261001.geojson"
SIDO = {"busan": "26"}


def grid(c):
    z = c["zoom"]
    x0, y0 = px(c["north"], c["west"], z)
    x1, y1 = px(c["south"], c["east"], z)
    gh = round(GRID_W * (y1 - y0) / (x1 - x0))

    def to_cell(lon, lat):
        x, y = px(lat, lon, z)
        return (x - x0) / (x1 - x0) * GRID_W, (y - y0) / (y1 - y0) * gh

    return gh, to_cell


def areas(name, data):
    """Yield (outline feature, [y10, y50, y90]) for every outline that has years."""
    dongs = {code: d["q"] for code, d in data["dongs"].items() if d.get("q")}
    if name == "seoul":
        for f in requests.get(SEOUL, timeout=60).json()["features"]:
            q = dongs.get(f["properties"]["EMD_CD"])
            if q:
                yield f, q
        return
    by_name = {(code[:5], d["name"]): d["q"] for code, d in data["dongs"].items() if d.get("q") and d.get("name")}
    for f in requests.get(HANGJEONG, timeout=300).json()["features"]:
        p = f["properties"]
        if p["sido"] != SIDO[name]:
            continue
        legal = re.sub(r"제?\d+동$", "동", p["adm_nm"].split()[-1])
        q = by_name.get((p["sgg"], legal)) or data.get("gu", {}).get(p["sgg"])
        if q:
            yield f, q


def bake(name):
    c = CITIES[name]
    data = json.load(open(os.path.join(DATA, f"{name}-building-years.json"), encoding="utf-8"))
    gh, to_cell = grid(c)
    scale = 4  # draw finer than the grid, then take the centre sample of each cell
    canvas = Image.new("RGB", (GRID_W * scale, gh * scale), (0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    count = 0
    for f, q in areas(name, data):
        geom = f["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        colour = tuple(int(np.clip(y - 1900, 1, 255)) for y in q)
        count += 1
        for poly in polys:
            ring = [tuple(v * scale for v in to_cell(lon, lat)) for lon, lat in poly[0]]
            if len(ring) >= 3:
                draw.polygon(ring, fill=colour)
    img = np.asarray(canvas)[scale // 2::scale, scale // 2::scale]
    out = os.path.join(ROOT, "public", "images", "city-timelapse", f"{name}-years.png")
    Image.fromarray(img, "RGB").save(out, optimize=True)
    filled = img[..., 1] > 0
    print(name, "outlines", count, "cells with data", round(float(filled.mean()), 3),
          "median year", round(float(np.median(img[..., 1][filled])) + 1900), "grid", (GRID_W, gh))


if __name__ == "__main__":
    for city in sys.argv[1:] or ["seoul", "busan"]:
        bake(city)
