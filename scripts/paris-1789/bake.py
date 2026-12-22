"""Bake the street plan for the Paris 1789 walk (src/components/mdx/Paris1789.astro).

Source: the streets of Edme Verniquet's survey of Paris, «Plan de la ville de Paris» (surveyed 1783-1791,
published 1791; the first plan of the whole city measured by triangulation), as vectorised for the eastern
quarters (Saint-Paul, Arsenal, Bastille, faubourg Saint-Antoine) by Charly Bernard for the PeGazUs project
(LASTIG / IGN). Files on GitHub, Licence Ouverte 2.0 (Etalab):
  charlybernard/pegazus-evaluation  data/sources/atlas_verniquet_1791_voies.geojson   (275 street lines)
  charlybernard/pegazus-paris       data/place_vosges/atlas_verniquet_1791_voies.geojson (27 lines, Marais)
Both are in Lambert-93 (EPSG:2154). They are read from raw.githubusercontent.com.

Writes src/lib/paris-1789/verniquet.json:
  origin      [lat, lon] of the local frame's (0, 0): the July Column on today's place de la Bastille
  streets     [{name, kind, pts: [[x, y], ...]}] in metres, x east, y north, simplified to 0.6 m
  water       outline of the Seine beside the quays (the quay line pushed 175 m out), as a polygon
  island      the île Louviers, a timber-yard island joined to the right bank only in 1843 (약도)
  ditch       the Arsenal ditch on the inner side of the rue Contrescarpe (약도, 24 m wide)

The river, island and ditch are sketches drawn from the surveyed quay and counterscarp lines, not survey
data of their own. Run: python3 scripts/paris-1789/bake.py   (needs shapely and pyproj)
"""
import json, math, os, urllib.request

from pyproj import Transformer
from shapely.geometry import LineString

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
OUT = os.path.join(ROOT, "src", "lib", "paris-1789", "verniquet.json")
RAW = "https://raw.githubusercontent.com/charlybernard"
SOURCES = [
    f"{RAW}/pegazus-evaluation/main/data/sources/atlas_verniquet_1791_voies.geojson",
    f"{RAW}/pegazus-paris/main/data/place_vosges/atlas_verniquet_1791_voies.geojson",
]
# The July Column (place de la Bastille), WGS84.
ORIGIN = (48.85318, 2.36914)
to_l93 = Transformer.from_crs(4326, 2154, always_xy=True)
OX, OY = to_l93.transform(ORIGIN[1], ORIGIN[0])

# The quays from upstream (Saint-Paul, west) to downstream... the Seine flows west here, but the chain is
# listed west to east so that its right-hand side is the river.
QUAY_CHAIN = ["Quay Saint Paul", "Quay des Célestins", "Quai du Mail", "Quay de la Rapée"]
RIVER_WIDTH = 175.0
DITCH_WIDTH = 24.0


def kind_of(name: str) -> str:
    n = name.lower()
    if n.startswith(("quai", "quay", "port")):
        return "quay"
    if n.startswith(("place", "marché", "marche")):
        return "square"
    if n.startswith("boulevard"):
        return "boulevard"
    if n.startswith(("cul de sac", "cour", "passage")):
        return "alley"
    if n.startswith(("pont",)):
        return "bridge"
    if n.startswith(("barri",)):
        return "gate"
    if "fauxbourg saint antoine" in n or "faubourg saint-antoine" in n or n.startswith(("rue saint antoine", "rue de charenton", "grande rue")):
        return "main"
    return "street"


def tidy(name: str) -> str:
    name = " ".join(name.replace("Fauxbourg", "Faubourg").replace("Quay ", "Quai ").split())
    return name[0].upper() + name[1:] if name else name


def lines_of(feature):
    g = feature["geometry"]
    return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]


def local(pts):
    return [(x - OX, y - OY) for x, y in pts]


def r1(v):
    return round(v, 1)


def right_band(line, d0, d1):
    """The band between d0 and d1 metres to the right of a line (shapely: negative = right side)."""
    outer = line.buffer(-d1, single_sided=True, join_style="round")
    return outer.difference(line.buffer(-d0, single_sided=True, join_style="round")) if d0 > 0 else outer


def ring(shape):
    if shape.geom_type == "MultiPolygon":
        shape = max(shape.geoms, key=lambda g: g.area)
    return list(shape.simplify(1.5).exterior.coords)[:-1]


def main():
    streets, seen = [], set()
    by_name = {}
    for url in SOURCES:
        with urllib.request.urlopen(url) as fh:
            data = json.load(fh)
        for f in data["features"]:
            name = tidy(f["properties"].get("nom") or f["properties"].get("streetname") or "")
            for line in lines_of(f):
                pts = local(line)
                simple = list(LineString(pts).simplify(0.6).coords)
                key = tuple((round(x), round(y)) for x, y in simple)
                if len(simple) < 2 or key in seen or tuple(reversed(key)) in seen:
                    continue
                seen.add(key)
                streets.append({"name": name, "kind": kind_of(name), "pts": [[r1(x), r1(y)] for x, y in simple]})
                by_name.setdefault(name, []).append(simple)

    # Quay chain, west to east, joined end to end.
    segs = [s for n in QUAY_CHAIN for s in by_name.get(tidy(n), [])]
    chain = [(-748.0, -31.0)]
    while True:
        last = chain[-1]
        best = None
        for s in segs:
            for cand in (s, s[::-1]):
                d = math.dist(last, cand[0])
                if d < 70 and cand[-1][0] > last[0] - 5 and (best is None or d < best[0]) and math.dist(cand[-1], last) > 5:
                    best = (d, cand)
        if not best:
            break
        segs = [s for s in segs if s is not best[1] and s[::-1] != best[1] and list(s) != list(best[1][::-1])]
        chain.extend(best[1][1:])
    chain = LineString(chain).simplify(2)
    water = ring(right_band(chain, 0, RIVER_WIDTH))

    mail = LineString(max(by_name.get("Quai du Mail", []), key=len)).simplify(2)
    if mail.coords[0][0] > mail.coords[-1][0]:
        mail = LineString(list(mail.coords)[::-1])
    island = ring(right_band(mail, 62, 128).buffer(-8).buffer(8))

    contre = sorted((s for s in by_name.get("Rue Contrescarpe", [])), key=lambda s: -max(p[1] for p in s))
    cpts = []
    for s in contre:
        s = s if s[0][1] > s[-1][1] else s[::-1]
        cpts.extend(s if not cpts else s[1:])
    # The counterscarp runs north to south; its right-hand side (west) is the ditch.
    ditch = ring(right_band(LineString(cpts).simplify(1), 3, 3 + DITCH_WIDTH))

    out = {
        "origin": list(ORIGIN),
        "source": "Verniquet, Plan de la ville de Paris (1783-1791); vectorisation PeGazUs (Charly Bernard, LASTIG/IGN), Licence Ouverte 2.0",
        "streets": streets,
        "water": [[r1(x), r1(y)] for x, y in water],
        "island": [[r1(x), r1(y)] for x, y in island],
        "ditch": [[r1(x), r1(y)] for x, y in ditch],
    }
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    xs = [p[0] for s in streets for p in s["pts"]]
    ys = [p[1] for s in streets for p in s["pts"]]
    print(f"{len(streets)} streets, x {min(xs):.0f}..{max(xs):.0f}, y {min(ys):.0f}..{max(ys):.0f}, "
          f"quay chain {len(chain.coords)} pts, {os.path.getsize(OUT) // 1024} KB")


if __name__ == "__main__":
    main()
