# /// script
# requires-python = ">=3.9"
# dependencies = ["numpy", "pyproj"]
# ///
"""Sampling-gap classes from the GBIF occurrence counts summed to 10 km cells, masked to Canada, as small Byte COGs the site serves itself.

Usage: uv run scripts/sampling_gaps.py [GBIF_SQL_DOWNLOAD.zip]   (needs gdalwarp and gdal_translate on PATH)

With a zip from the SQL download in scripts/gbif_sampling_gaps_query.json (counts per 0.05 degree bin and taxon, kept when
present and free of geospatial issues), the bins
are summed into the 10 km cells at their centres; without one, the GEO BON gbif_heatmaps rasters are used.

The count rasters hold 0 over the ocean and the US as well as on unsampled Canadian land, so the classes are cut
inside Canada (cells at least half land in the Canada area raster). Each taxon gets its own cut-offs at the quartiles
of its sampled cells inside Canada, rounded: 1 no records, 2 to 4 the lower three quartiles, 5 the top quartile
(left clear as well sampled); 0 nodata. The cut-offs go to src/data/samplingGapBreaks.ts for the legend.
"""
import csv, io, json, math, os, subprocess, sys, tempfile, zipfile
import numpy as np

GBIF = "/vsicurl/https://object-arbutus.alliancecan.ca/86e1f3d5df8442d39450533329f621ae:stac/gbif_heatmaps/gbif_{}_density_{}.tif"
# The May 2024 reptiles raster is all zeros, so reptiles use June 2022
DATE = {"reptiles": "06-2022"}
MASK = "/vsicurl/https://object-arbutus.alliancecan.ca/4903c6264e0c4191a74a54c93b6fe1d9:def-pollock-ten-layers/00_base_layers/canada_area_raster_300m_CEC.tif"
TAXA = ["all", "plants", "birds", "arthropods", "mammals", "amphibians", "reptiles"]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "data", "sampling-gaps")
SRS = "+proj=laea +lat_0=45 +lon_0=-100 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
TE, RES = (-2145000, -218000, 3355000, 4282000), 10000
NX, NY = (TE[2] - TE[0]) // RES, (TE[3] - TE[1]) // RES


def read(src, rs, tmp):
    out = os.path.join(tmp, "w.bin")
    subprocess.run(["gdalwarp", "-q", "-overwrite", "-ovr", "NONE", "-of", "ENVI", "-t_srs", SRS, "-te", *map(str, TE), "-ts", str(NX), str(NY),
                    "-r", rs, "-dstnodata", "nan", "-ot", "Float32", src, out], check=True)
    return np.fromfile(out, np.float32).reshape(NY, NX)


def from_download(rows):
    """Per taxon, the download's 0.05 degree bin counts summed into the 10 km grid at each bin's centre."""
    from pyproj import Transformer
    lat = (np.array([float(r["lat20"]) for r in rows]) + 0.5) / 20
    lon = (np.array([float(r["lon20"]) for r in rows]) + 0.5) / 20
    x, y = Transformer.from_crs("EPSG:4326", SRS, always_xy=True).transform(lon, lat)
    col, row = np.floor((x - TE[0]) / RES).astype(int), np.floor((TE[3] - y) / RES).astype(int)
    ok = (col >= 0) & (col < NX) & (row >= 0) & (row < NY)
    grids = {}
    for taxon in TAXA:
        g = np.zeros((NY, NX), np.float32)
        np.add.at(g, (row[ok], col[ok]), np.array([float(r[f"n_{taxon}"]) for r in rows])[ok])
        if not g.any():
            sys.exit(f"n_{taxon} is zero everywhere: the taxon filter in the GBIF query matched nothing")
        grids[taxon] = g
    return grids


def read_download(path):
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.endswith((".csv", ".tsv", ".txt")))
        rows = list(csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8"), delimiter="\t"))
    # Grouped, not filtered, in the query: GBIF now stores DETECTED/NOT_DETECTED, so a WHERE on 'PRESENT' returned no rows
    print("status/geo-issue values:", sorted({(r["occurrencestatus"], r["hasgeospatialissues"]) for r in rows}))
    return [r for r in rows if r["occurrencestatus"].upper() in ("DETECTED", "PRESENT") and r["hasgeospatialissues"].lower() in ("false", "0", "f")]


def nice(x):
    p = 10 ** math.floor(math.log10(x))
    return int(math.floor(x / p + 0.5) * p)


def breaks(counts):
    """[1, q25, q50, q75] of the sampled cells, rounded to one significant figure and kept strictly increasing."""
    b = [1]
    for q in np.quantile(counts[counts > 0], [0.25, 0.5, 0.75]):
        b.append(max(nice(max(q, 2)), b[-1] + 1))
    return b


def classify(counts, canada, b):
    cls = (np.digitize(np.nan_to_num(counts), b) + 1).astype(np.uint8)
    cls[~canada] = 0
    return cls


def main(download=None):
    cuts = {}
    grids = from_download(read_download(download)) if download else None
    with tempfile.TemporaryDirectory() as tmp:
        canada = read(MASK, "average", tmp) >= 0.5
        assert 0.3 < canada.mean() < 0.7, canada.mean()
        hdr = open(os.path.join(tmp, "w.hdr")).read()
        for taxon in TAXA:
            counts = grids[taxon] if grids else np.nan_to_num(read(GBIF.format(taxon, DATE.get(taxon, "05-2024")), "sum", tmp))
            cuts[taxon] = b = breaks(counts[canada])
            cls = classify(counts, canada, b)
            raw = os.path.join(tmp, "c.bin")
            cls.tofile(raw)
            open(os.path.join(tmp, "c.hdr"), "w").write(hdr.replace("data type = 4", "data type = 1"))
            dst = os.path.join(OUT, f"gbif_{taxon}_gaps_10km.tif")
            subprocess.run(["gdal_translate", "-q", "-of", "COG", "-a_nodata", "0", "-co", "COMPRESS=DEFLATE",
                            "-co", "OVERVIEW_RESAMPLING=MODE", raw, dst], check=True)
            shares = np.bincount(cls[canada], minlength=6)[1:] / canada.sum()
            print(taxon, b, " ".join(f"{s:.3f}" for s in shares), f"{os.path.getsize(dst) / 1e3:.0f} KB", flush=True)
    with open(os.path.join(ROOT, "src", "data", "samplingGapBreaks.ts"), "w") as f:
        f.write("// Written by scripts/sampling_gaps.py: per taxon, the lower bounds of gap classes 2 to 5 (GBIF records per 10 km cell)\n")
        f.write(f"export const GAP_BREAKS: Record<string, number[]> = {json.dumps(cuts)};\n")


if __name__ == "__main__":
    assert (classify(np.array([0, 1, 9, 10, 49, 50, 249, 250, np.nan], np.float32), np.ones(9, bool), [1, 10, 50, 250]) == [1, 2, 2, 3, 3, 4, 4, 5, 1]).all()
    assert breaks(np.array([0, 1, 1, 1, 1, 2, 3, 37, 400, 9000], np.float32)) == [1, 2, 3, 40]
    assert nice(37) == 40 and nice(2) == 2 and nice(250) == 300
    # Two bins near the LAEA origin (45 N, 100 W) land in one cell; a bin in Europe falls off the grid
    g = from_download([{"lat20": "900", "lon20": "-2000", **{f"n_{t}": "2" for t in TAXA}}, {"lat20": "900", "lon20": "-2000", **{f"n_{t}": "3" for t in TAXA}},
                       {"lat20": "1000", "lon20": "40", **{f"n_{t}": "7" for t in TAXA}}])
    assert g["birds"].sum() == 5 and g["birds"].max() == 5
    main(sys.argv[1] if len(sys.argv) > 1 else None)
