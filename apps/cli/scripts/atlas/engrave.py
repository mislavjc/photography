import hashlib
import json
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
from zipfile import ZipFile

import contourpy
import h3
import numpy as np
import scipy.ndimage as ndi
import shapefile
import shapely as S
from pyproj import Proj
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon, box, shape
from shapely.ops import unary_union

LAND = "https://naturalearth.s3.amazonaws.com/50m_physical/ne_50m_land.zip"
LAND_SHA = "0b8e670cf80dce9cbebe2a193bc44ba5602758c22e1fa603980553646d7ff162"
MANIFEST = "https://r2.photos.mislavjc.com/variants/r2-manifest.json"
palette = [
    "#f0f5f7",
    "#d6e9f3",
    "#accfe2",
    "#80b6ce",
    "#9ac8bf",
    "#ccdba2",
    "#f4e39a",
    "#efb56d",
    "#e87748",
    "#bf3c2e",
]
levels = [0, 1, 10, 25, 50, 100, 150, 200, 300, 500]
PLACES = [
    ("San Francisco", -122.42, 37.77, (115, 141, 138, "right")),
    ("Hong Kong", 114.17, 22.32, (1124, 227, 132, "left")),
    ("Taipei", 121.56, 25.04, None),
    ("Paris", 2.352, 48.857, (522, 91, 118, "right")),
    ("Amsterdam", 4.904, 52.368, None),
    ("Tokyo", 139.69, 35.68, (1156, 150, 108, "left")),
    ("Singapore", 103.82, 1.35, (906, 336, 114, "right")),
    ("Rio de Janeiro", -43.17, -22.9, (536, 433, 131, "left")),
    ("Toronto", -79.38, 43.65, None),
    ("Buenos Aires", -58.38, -34.6, (285, 481, 130, "right")),
]


def aggregate(raw):
    records = json.loads(raw)
    bins = Counter()
    for photo in records.values():
        loc = (photo.get("exif") or {}).get("location")
        if loc:
            bins[h3.latlng_to_cell(loc["latitude"], loc["longitude"], 5)] += 1
    return bins


def download(url):
    with urlopen(
        Request(
            url,
            headers={
                "User-Agent": "PhotographyAtlas/1.0 (+https://photos.mislavjc.com)"
            },
        ),
        timeout=90,
    ) as response:
        return response.read()


def main():
    bins = aggregate(download(MANIFEST))
    if not bins:
        raise ValueError("Empty archive")
    global tree
    tree = cKDTree(
        unit(
            *np.array(
                [h3.cell_to_latlng(k)[::-1] for k, n in bins.items() for _ in range(n)]
            ).T
        )
    )
    with TemporaryDirectory() as t:
        folder = Path(t)
        source = folder / "land.zip"
        source.write_bytes(download(LAND))
        if hashlib.sha256(source.read_bytes()).hexdigest() != LAND_SHA:
            raise ValueError(
                "Natural Earth release changed. Review coastline data before updating hash."
            )
        with ZipFile(source) as archive:
            for ext in ("shp", "shx", "dbf"):
                archive.extract("ne_50m_land." + ext, folder)
        svg = make(folder / "ne_50m_land", 1344, 664, 0, 0, 0.0385, 600, 44)
    cities = []
    for name, x, y, boxinfo in PLACES:
        label = None
        if boxinfo:
            left, top, width, align = boxinfo
            label = {
                "left": left,
                "top": top,
                "width": width,
                "align": align,
            }
        cities.append(
            {
                "name": name,
                "count": int(query(x, y, 600)),
                "desktopLabel": label,
            }
        )
    print(
        json.dumps(
            {
                "svg": svg,
                "total": sum(bins.values()),
                "radiusKm": 600,
                "bands": [
                    {"color": c, "label": str(v) + ("+" if v == levels[-1] else "")}
                    for v, c in zip(levels, palette)
                ],
                "cities": cities,
            }
        )
    )


def parts(g):
    if g.is_empty:
        return
    if g.geom_type in ["Polygon", "LineString"]:
        yield g
    elif hasattr(g, "geoms"):
        for z in g.geoms:
            yield from parts(z)


def path(coords, close=True):
    return (
        "M"
        + " ".join((f"{round(x, 1):g},{round(y, 1):g}") for x, y in coords)
        + ("Z" if close else "")
    )


def unit(lon, lat):
    x, y = np.radians(lon), np.radians(lat)
    return np.stack([np.cos(x) * np.cos(y), np.sin(x) * np.cos(y), np.sin(y)], -1)


def query(lon, lat, r):
    xyz = unit(lon, lat)
    return tree.query_ball_point(xyz, 2 * np.sin(r / 12742), return_length=True)


def rings(poly):
    return "".join(
        path(p.exterior.coords) + "".join(path(r.coords) for r in p.interiors)
        for p in parts(poly)
        if p.geom_type == "Polygon" and p.area > 0.15
    )


def wire(s, c, sw, fill):
    return f'<path d="{s}" fill="{fill}" fill-rule="evenodd" stroke="{c}" stroke-width="{sw}" stroke-linejoin="round"/>'


def make(landfile, w, h, lo, la, k, r, spacing):
    pr = Proj(proj="eqearth")
    x0, y0 = pr(lo, la)

    def f(x, y):
        a, b = pr(x, y)
        return (a - x0) * k / 1000 + w / 2, h / 2 - (b - y0) * k / 1000

    def inv(x, y):
        return pr(
            (x - w / 2) * 1000 / k + x0, (h / 2 - y) * 1000 / k + y0, inverse=True
        )

    b = box(0, 0, w, h)
    region = box(-180, -90, 180, 90)
    outlines = []
    for sh in shapefile.Reader(str(landfile)).iterShapes(bbox=region.bounds):
        for p in parts(shape(sh.__geo_interface__).intersection(region)):
            if p.geom_type != "Polygon":
                continue
            a = S.transform(p, lambda v: np.array(f(*v.T)).T)
            if a.area > 0.4 and b.intersects(a):
                outlines.extend(
                    [
                        q.simplify(0.25)
                        for q in parts(a.buffer(0).intersection(b))
                        if q.area > 0.25
                    ]
                )
    land = unary_union(outlines).buffer(0)
    x = np.arange(-4 * spacing * k, w + 5 * spacing * k, spacing * k)
    y = np.arange(-4 * spacing * k, h + 5 * spacing * k, spacing * k)
    X, Y = np.meshgrid(x, y)
    a, d = inv(X, Y)
    good = np.isfinite(a) & np.isfinite(d)
    good &= abs(f(a, d)[0] - X) < 1
    v = np.zeros(X.shape)
    v[good] = query(a[good], d[good], r)
    vv = ndi.gaussian_filter(v, 1.15)
    small = ""
    xi = np.linspace(x[0], x[-1], (len(x) - 1) * 6 + 1)
    yi = np.linspace(y[0], y[-1], (len(y) - 1) * 6 + 1)
    z = ndi.zoom(
        vv,
        (
            (len(y) - 1) * 6 / len(y) + 1 / len(y),
            (len(x) - 1) * 6 / len(x) + 1 / len(x),
        ),
        order=3,
    )
    cg = contourpy.contour_generator(x=xi, y=yi, z=z, fill_type="OuterOffset")
    base = wire(rings(land), "none", 0, palette[0])
    bands = ""
    lines = ""
    for j, level in enumerate(levels[1:], 1):
        fills, offs = cg.filled(level - 0.5, np.inf)
        paths = ""
        edges = ""
        for points, offset in zip(fills, offs):
            groups = np.split(points, offset[1:-1])
            p = Polygon(groups[0], groups[1:]).simplify(0.23).buffer(0)
            if p.area < 0.5:
                continue
            cut = land.intersection(p)
            paths += rings(cut)
            edges += "".join(
                path(q.coords, False)
                for q in parts(p.boundary.intersection(land))
                if q.geom_type == "LineString"
            )
        if paths:
            bands += wire(paths, "none", 0, palette[j])
        if edges:
            lines += wire(
                edges,
                ("#ae5835" if j > 6 else "#928644" if j > 4 else "#417d97"),
                0.67 if j not in [2, 5, 7, 9] else 0.93,
                "none",
            )
    coast = wire(rings(land), "#546675", 0.64, "none")
    grid = ""
    for xg in range(-180, 181, 30):
        grid += path([f(xg, yg) for yg in range(-90, 91, 2)], False)
    for yg in range(-75, 76, 15):
        grid += path([f(-180, yg), f(180, yg)], False)
    for j in [3, 18, 36, 75, 125, 175, 250, 350, 400, 450, 550]:
        for line0 in cg.lines(j - 0.37):
            if len(line0) < 3:
                continue
            geom = LineString(line0).simplify(0.17).intersection(land)
            small += "".join(
                path(q.coords, False)
                for q in parts(geom)
                if q.geom_type == "LineString" and q.length > 3
            )
    etch = f'<path d="{small}" fill="none" stroke="#595043" stroke-width=".46" stroke-opacity=".63"/><path d="{grid}" fill="none" stroke="#516e82" stroke-width=".45" stroke-opacity=".28"/>'
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
        + base
        + bands
        + lines
        + coast
        + etch
        + "</svg>"
    )
    return svg


if __name__ == "__main__":
    main()
