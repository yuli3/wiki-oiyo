"""Bake one neighbourhood for the 3D neighbourhood series (wiki 「3D로 걷는 우리 동네」).

Reads the open Overture Maps release (see overture.py) for a small box and writes
public/data/neighborhood-3d/<name>.json in local metres (x east, y north, origin = box centre):

  extent     the detailed box; around = the context box (bigger buildings, main roads, water, parks)
  buildings  [ring (flat x,y list, dm), height dm, kind, flags]      kind: see KIND below; flags 1 = estimated height, 2 = context
  roads      [line (flat x,y list, dm), width dm, kind]
  areas      [ring (flat), kind]                                     water, park, grass, school, pitch, plaza, rail yard
  rails      [line, level, kind]                                     raised rail (the elevated subway)
  decks      [line, width dm, kind, level]                           road bridges and flyovers
  spots      [x dm, y dm, kind]                                       cafes, bars, restaurants, fashion, galleries

Heights: Overture height, else floors x 3.3 m, else a FLOORS override file
(scripts/neighborhood-3d/data/<name>-floors.json, from VWorld GIS 건물통합정보 when available),
else an estimate from the footprint (flag bit 1 = estimated). Estimated heights are labelled
as such in the article.

Run:  python3 scripts/neighborhood-3d/bake.py seongsu
Needs numpy, pyarrow, shapely, pyproj, requests.
"""
import json, os, sys
import numpy as np
import shapely
import shapely.ops
from shapely.geometry import box as make_box
from pyproj import Transformer

sys.path.insert(0, os.path.dirname(__file__))
import overture  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

PLACES = {
    # west, south, east, north  (lon/lat)
    # box = the detailed district; around = context shown with fewer details (big buildings, main roads, water)
    "seongsu": {"box": (127.0335, 37.5345, 127.0675, 37.5525), "around": (127.0115, 37.5195, 127.0895, 37.5675), "epsg": 5186},
}

KIND = {"house": 0, "apartments": 1, "commercial": 2, "industrial": 3, "school": 4, "office": 5, "other": 6, "station": 7, "religious": 8}
ROAD = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3, "residential": 4, "living_street": 4,
        "unclassified": 4, "service": 5, "pedestrian": 6, "footway": 6, "cycleway": 7, "steps": 6}
ROAD_WIDTH = {0: 26, 1: 20, 2: 15, 3: 11, 4: 6.5, 5: 4.5, 6: 3, 7: 3}
AREA = {"water": 0, "park": 1, "grass": 2, "school": 3, "pitch": 4, "plaza": 5, "railway": 6, "forest": 1}
SPOT = {"cafe": 0, "coffee_shop": 0, "bar": 1, "restaurant": 2, "casual_eatery": 2, "fast_food_restaurant": 2,
        "fashion_and_apparel_store": 3, "art_gallery": 4, "museum": 4}


def bake(name):
    cfg = PLACES[name]
    west, south, east, north = cfg["box"]
    lon0, lat0 = (west + east) / 2, (south + north) / 2
    to_m = Transformer.from_crs(4326, cfg["epsg"], always_xy=True)
    ox, oy = to_m.transform(lon0, lat0)
    frame = make_box(west, south, east, north)
    outer = make_box(*cfg["around"])

    def local(geom):
        g = shapely.transform(geom, lambda c: np.column_stack(to_m.transform(c[:, 0], c[:, 1])) - [ox, oy])
        return g

    def flat(coords):
        return [int(round(v * 10)) for xy in coords for v in xy]

    def polys(geom):
        if geom.is_empty:
            return []
        if geom.geom_type == "Polygon":
            return [geom]
        if geom.geom_type in ("MultiPolygon", "GeometryCollection"):
            return [p for g in geom.geoms for p in polys(g)]
        return []

    def lines(geom):
        if geom.is_empty:
            return []
        if geom.geom_type == "LineString":
            return [geom]
        if geom.geom_type in ("MultiLineString", "GeometryCollection"):
            return [p for g in geom.geoms for p in lines(g)]
        return []

    override = {}
    path = os.path.join(os.path.dirname(__file__), "data", f"{name}-floors.json")
    if os.path.exists(path):
        override = json.load(open(path))  # overture id -> floors

    # ---- buildings
    t = overture.read_box("buildings", "building", cfg["around"])
    geoms = shapely.from_wkb(t.column("geometry").to_numpy(zero_copy_only=False))
    rows = t.select(["id", "height", "num_floors", "class", "subtype", "is_underground"]).to_pylist()
    rng = np.random.default_rng(7)
    buildings, est, known = [], 0, 0
    for geom, r in zip(geoms, rows):
        if r["is_underground"] or not outer.contains(geom.centroid):
            continue
        context = not frame.contains(geom.centroid)
        g = local(geom).simplify(2.5 if context else 0.4)
        for p in polys(g):
            area = p.area
            if area < (260 if context else 12):
                continue
            cls, sub = r["class"] or "", r["subtype"] or ""
            kind = ("station" if cls == "train_station" else "apartments" if cls == "apartments"
                    else "house" if cls in ("house", "detached", "residential") else
                    "school" if sub == "education" else "office" if cls == "office" else
                    "industrial" if cls in ("industrial", "warehouse", "factory") else
                    "commercial" if sub == "commercial" or cls in ("commercial", "retail") else
                    "religious" if sub == "religious" else "other")
            flags = 2 if context else 0
            if r["height"]:
                h = float(r["height"]); known += 1
            elif r["num_floors"]:
                h = float(r["num_floors"]) * 3.3; known += 1
            elif r["id"] in override:
                h = float(override[r["id"]]) * 3.3; known += 1
            else:
                # Estimate from footprint: Seongsu's unlabelled stock is mostly 2-5 storey
                # houses and workshops; very large footprints are 1-2 storey factory halls.
                flags |= 1; est += 1
                if area > 2500:
                    floors = rng.integers(1, 3)
                elif area > 600:
                    floors = rng.integers(2, 6)
                elif area > 150:
                    floors = rng.integers(2, 5)
                else:
                    floors = rng.integers(1, 4)
                h = floors * 3.3 + 0.6
                if kind == "other":
                    kind = "industrial" if area > 900 else "house" if area < 160 else "commercial"
            ring = list(p.exterior.coords)[:-1]
            if shapely.LinearRing(p.exterior.coords).is_ccw is False:
                ring = ring[::-1]
            buildings.append([flat(ring), int(round(h * 10)), KIND[kind], flags])

    # ---- roads, rails and raised decks (bridges, the elevated subway)
    t = overture.read_box("transportation", "segment", cfg["around"],
                          columns=["bbox", "geometry", "subtype", "class", "level_rules"])
    roads, rails, decks = [], [], []
    for geom, r in zip(shapely.from_wkb(t.column("geometry").to_numpy(zero_copy_only=False)),
                       t.select(["subtype", "class", "level_rules"]).to_pylist()):
        # Split the full line by its level ranges before clipping (ranges are along the full line).
        pieces = [(0.0, 1.0, 0)]
        for rule in r["level_rules"] or []:
            a, b = rule["between"] or (0.0, 1.0)
            pieces = [q for (x0, x1, lv) in pieces for q in
                      ([(x0, min(x1, a), lv)] if x0 < a else []) +
                      ([(max(x0, a), min(x1, b), rule["value"])] if max(x0, a) < min(x1, b) else []) +
                      ([(max(x0, b), x1, lv)] if x1 > b else [])]
        for a, b, level in pieces:
            part = shapely.ops.substring(geom, a, b, normalized=True)
            main_road = r["subtype"] == "rail" or ROAD.get(r["class"], 9) <= 3 or level >= 1
            for ln in lines(shapely.intersection(part, outer if main_road else frame)):
                ln = local(ln).simplify(0.5)
                if len(ln.coords) < 2 or ln.length < 1:
                    continue
                if r["subtype"] == "rail":
                    if level >= 1:
                        rails.append([flat(ln.coords), level, 0 if r["class"] == "subway" else 1])
                elif r["class"] in ROAD:
                    k = ROAD[r["class"]]
                    if level < 0:
                        continue
                    (decks if level >= 1 else roads).append(
                        [flat(ln.coords), int(ROAD_WIDTH[k] * 10), k] + ([level] if level >= 1 else []))

    # ---- areas
    areas = []
    for theme, kind, pick in [
        ("base", "water", lambda r: "water" if r["subtype"] in ("river", "lake", "pond", "water", "stream", "canal", "reservoir") else None),
        ("base", "land_use", lambda r: {"park": "park", "grass": "grass", "garden": "park", "school": "school", "university": "school",
                                        "pitch": "pitch", "playground": "plaza", "pedestrian": "plaza", "railway": "railway"}.get(r["class"])),
        ("base", "land_cover", lambda r: "forest" if r["subtype"] == "forest" else None),
    ]:
        t = overture.read_box(theme, kind, cfg["around"])
        names = [c for c in ("subtype", "class") if c in t.schema.names]
        for geom, r in zip(shapely.from_wkb(t.column("geometry").to_numpy(zero_copy_only=False)), t.select(names).to_pylist()):
            r.setdefault("class", None)
            k = pick(r)
            if not k:
                continue
            for p in polys(shapely.intersection(geom.buffer(0), outer)):
                p = local(p).simplify(0.6)
                if p.area < 40:
                    continue
                areas.append([flat(list(p.exterior.coords)[:-1]), AREA[k]])
    areas.sort(key=lambda a: -a[1] if a[1] != 0 else 0)

    # ---- spots
    t = overture.read_box("places", "place", cfg["box"], columns=["bbox", "geometry", "basic_category", "confidence"])
    spots = []
    for geom, r in zip(shapely.from_wkb(t.column("geometry").to_numpy(zero_copy_only=False)), t.select(["basic_category", "confidence"]).to_pylist()):
        k = SPOT.get(r["basic_category"])
        if k is None or (r["confidence"] or 0) < 0.6 or not frame.contains(geom):
            continue
        x, y = local(geom).coords[0]
        spots.append([int(round(x * 10)), int(round(y * 10)), k])

    x0, y0 = to_m.transform(west, south)
    x1, y1 = to_m.transform(east, north)
    ax0, ay0 = to_m.transform(cfg["around"][0], cfg["around"][1])
    ax1, ay1 = to_m.transform(cfg["around"][2], cfg["around"][3])
    out = {
        "name": name,
        "release": overture.RELEASE,
        "origin": [round(lon0, 6), round(lat0, 6)],
        "extent": [round((x0 - ox), 1), round((y0 - oy), 1), round((x1 - ox), 1), round((y1 - oy), 1)],
        "around": [round(ax0 - ox, 1), round(ay0 - oy, 1), round(ax1 - ox, 1), round(ay1 - oy, 1)],
        "buildings": buildings,
        "roads": roads,
        "rails": rails,
        "decks": decks,
        "areas": areas,
        "spots": spots,
    }
    dest = os.path.join(ROOT, "public", "data", "neighborhood-3d", f"{name}.json")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    json.dump(out, open(dest, "w"), separators=(",", ":"))
    print(name, "buildings", len(buildings), "known height", known, "estimated", est, "roads", len(roads),
          "rails", len(rails), "decks", len(decks), "areas", len(areas), "spots", len(spots), "bytes", os.path.getsize(dest))


if __name__ == "__main__":
    for n in sys.argv[1:] or PLACES:
        bake(n)
