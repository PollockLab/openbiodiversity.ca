# /// script
# requires-python = ">=3.9"
# dependencies = ["numpy"]
# ///
"""Sampling-gap classes from the GBIF occurrence counts summed to 10 km cells, masked to Canada, as small Byte COGs the site serves itself.

Usage: uv run scripts/sampling_gaps.py   (needs gdalwarp and gdal_translate on PATH)

The count rasters hold 0 over the ocean and the US as well as on unsampled Canadian land, so the classes are cut
inside Canada (cells at least half land in the Canada area raster). Each taxon gets its own cut-offs at the quartiles
of its sampled cells inside Canada, rounded: 1 no records, 2 to 4 the lower three quartiles, 5 the top quartile
(left clear as well sampled); 0 nodata. The cut-offs go to src/data/samplingGapBreaks.ts for the legend.
"""
import json, math, os, subprocess, tempfile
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


def main():
    cuts = {}
    with tempfile.TemporaryDirectory() as tmp:
        canada = read(MASK, "average", tmp) >= 0.5
        assert 0.3 < canada.mean() < 0.7, canada.mean()
        hdr = open(os.path.join(tmp, "w.hdr")).read()
        for taxon in TAXA:
            counts = np.nan_to_num(read(GBIF.format(taxon, DATE.get(taxon, "05-2024")), "sum", tmp))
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
    main()
