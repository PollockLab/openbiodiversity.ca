# /// script
# requires-python = ">=3.9"
# dependencies = ["mapbox-vector-tile"]
# ///
"""National and province/state lines from the OpenFreeMap z3 planet tiles, as one small GeoJSON the maps draw below z5.

Usage: uv run scripts/borders_lowzoom.py   (writes public/data/borders-z3.geojson)

Zoomed out, the planet tiles the borders come from weigh ~3.5 MB for a handful of lines. This keeps only the
boundary layer's admin_level 2 and 4 lines that are not maritime (the same filter the map applies), at 0.001 degree.
"""
import gzip, json, math, os, urllib.request
import mapbox_vector_tile as mvt

Z = 3
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "data", "borders-z3.geojson")


def get(url):
    b = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "openbiodiversity.ca build"}), timeout=60).read()
    return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b


def main():
    tiles = json.loads(get("https://tiles.openfreemap.org/planet"))["tiles"][0]
    n, feats = 2 ** Z, []
    for x in range(n):
        for y in range(n):
            layer = mvt.decode(get(tiles.format(z=Z, x=x, y=y)), default_options={"y_coord_down": True}).get("boundary")
            if not layer:
                continue
            ext = layer["extent"]
            ll = lambda px, py: [round((x + px / ext) / n * 360 - 180, 3), round(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / ext) / n)))), 3)]
            for f in layer["features"]:
                p = f["properties"]
                if p.get("admin_level") not in (2, 4) or p.get("maritime") == 1:
                    continue
                g = f["geometry"]
                lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
                feats.append({"type": "Feature", "properties": {"admin_level": p["admin_level"]},
                              "geometry": {"type": "MultiLineString", "coordinates": [[ll(*c) for c in line] for line in lines]}})
    assert any(f["properties"]["admin_level"] == 2 for f in feats) and any(f["properties"]["admin_level"] == 4 for f in feats), "no borders decoded"
    with open(OUT, "w") as fh:
        json.dump({"type": "FeatureCollection", "features": feats}, fh, separators=(",", ":"))
    print(len(feats), "features,", os.path.getsize(OUT) // 1000, "KB")


if __name__ == "__main__":
    main()
