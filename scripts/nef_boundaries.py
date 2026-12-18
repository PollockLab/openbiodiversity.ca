# /// script
# requires-python = ">=3.9"
# ///
"""Official National Ecological Framework outlines for the data-driven ecoregions layer.

Usage: uv run scripts/nef_boundaries.py [path or URL of nef_ca_ter_ecoregion_v2_2.geojson]   (needs ogr2ogr on PATH)

Dissolves the NEF v2.2 terrestrial ecoregions to each level (ecozone, ecoprovince, ecoregion), simplifies to about
1 km (the data-driven layer's grid) and writes public/data/nef-{level}.geojson, one feature per official unit with its
id, for the map to draw as lines over the clusters.
"""
import json, os, subprocess, sys, tempfile

SRC = sys.argv[1] if len(sys.argv) > 1 else (
    "https://agriculture.canada.ca/atlas/data_donnees/nationalEcologicalFramework/data_donnees/geoJSON/er/nef_ca_ter_ecoregion_v2_2.geojson")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "data")
# ECOPROVINCE_ID is stored as a float (9.1999998): round it, as the R pipeline does
LEVELS = {"ecozones": "ECOZONE_ID", "ecoprovinces": "ROUND(ECOPROVINCE_ID, 1)", "ecoregions": "ECOREGION_ID"}
LAEA = "+proj=laea +lat_0=45 +lon_0=-100 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"


def main():
    src = SRC if os.path.exists(SRC) else "/vsicurl/" + SRC
    # GeoJSON layers take the file's name, so ask rather than assume it
    listing = subprocess.run(["ogrinfo", "-ro", "-so", "-q", src], check=True, capture_output=True, text=True).stdout
    layer = listing.split(":", 1)[1].split("(")[0].strip()
    with tempfile.TemporaryDirectory() as tmp:
        for level, field in LEVELS.items():
            out = os.path.join(tmp, f"{level}.geojson")
            # Dissolve in an equal-area metre CRS, simplify by 1 km there, then back to lon/lat
            sql = f"SELECT ST_Union(geometry) AS geometry, {field} AS id FROM \"{layer}\" GROUP BY {field}"
            # three steps: with -simplify and -t_srs in one call the tolerance lands on degrees and empties every ring
            laea, simple = os.path.join(tmp, f"{level}_laea.gpkg"), os.path.join(tmp, f"{level}_simple.gpkg")
            subprocess.run(["ogr2ogr", "-q", "-f", "GPKG", laea, src, "-dialect", "SQLite", "-sql", sql, "-t_srs", LAEA, "-nln", level], check=True)
            subprocess.run(["ogr2ogr", "-q", "-f", "GPKG", simple, laea, "-simplify", "1000"], check=True)
            subprocess.run(["ogr2ogr", "-q", "-f", "GeoJSON", out, simple, "-t_srs", "EPSG:4326",
                            "-lco", "COORDINATE_PRECISION=4", "-lco", "RFC7946=YES"], check=True)
            gj = json.load(open(out, encoding="utf-8"))
            gj.pop("name", None)
            for f in gj["features"]:
                v = f["properties"]["id"]
                f["properties"] = {"id": round(v, 1) if level == "ecoprovinces" else int(v)}
            path = os.path.join(OUT, f"nef-{level}.geojson")
            with open(path, "w", encoding="utf-8", newline="\n") as fh:
                json.dump(gj, fh, separators=(",", ":"))
            print(level, len(gj["features"]), "units", round(os.path.getsize(path) / 1e6, 2), "MB", flush=True)


if __name__ == "__main__":
    main()
