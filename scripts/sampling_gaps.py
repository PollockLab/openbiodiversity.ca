# /// script
# requires-python = ">=3.9"
# dependencies = ["numpy"]
# ///
"""Sampling-gap classes from the iNaturalist record counts summed to 10 km cells, masked to Canada, as small Byte COGs the site serves itself.

Usage: uv run scripts/sampling_gaps.py   (needs gdalwarp and gdal_translate on PATH)

The count rasters hold 0 over the ocean and the US as well as on unsampled Canadian land, so the classes are cut
inside Canada (cells at least half land in the Canada area raster). At 1 km 94% of Canada has no records, so the
classes are per 10 km cell: 1 no records, 2 = 1-9, 3 = 10-49, 4 = 50-249, 5 = 250 or more; 0 nodata.
"""
import os, subprocess, tempfile
import numpy as np

INAT = "/vsicurl/https://object-arbutus.alliancecan.ca/86e1f3d5df8442d39450533329f621ae:stac/inat_canada_heatmaps/{}_density_inat_dec25_1km.tif"
MASK = "/vsicurl/https://object-arbutus.alliancecan.ca/4903c6264e0c4191a74a54c93b6fe1d9:def-pollock-ten-layers/00_base_layers/canada_area_raster_300m_CEC.tif"
TAXA = ["All", "Plantae", "Aves", "Insecta", "Mammalia", "Amphibia", "Reptilia", "Actinopterygii", "Arachnida", "Mollusca", "Animalia"]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "data", "sampling-gaps")
TE, RES = (-2145000, -218000, 3355000, 4282000), 10000
NX, NY = (TE[2] - TE[0]) // RES, (TE[3] - TE[1]) // RES
BREAKS = [1, 10, 50, 250]


def read(src, rs, tmp):
    out = os.path.join(tmp, "w.bin")
    subprocess.run(["gdalwarp", "-q", "-overwrite", "-of", "ENVI", "-te", *map(str, TE), "-ts", str(NX), str(NY), "-r", rs,
                    "-dstnodata", "nan", "-ot", "Float32", src, out], check=True)
    return np.fromfile(out, np.float32).reshape(NY, NX)


def classify(counts, canada):
    cls = (np.digitize(np.nan_to_num(counts), BREAKS) + 1).astype(np.uint8)
    cls[~canada] = 0
    return cls


def main():
    with tempfile.TemporaryDirectory() as tmp:
        canada = read(MASK, "average", tmp) >= 0.5
        assert 0.3 < canada.mean() < 0.7, canada.mean()
        hdr = open(os.path.join(tmp, "w.hdr")).read()
        for taxon in TAXA:
            cls = classify(read(INAT.format(taxon), "sum", tmp), canada)
            raw = os.path.join(tmp, "c.bin")
            cls.tofile(raw)
            open(os.path.join(tmp, "c.hdr"), "w").write(hdr.replace("data type = 4", "data type = 1"))
            dst = os.path.join(OUT, f"{taxon.lower()}_gaps_10km.tif")
            subprocess.run(["gdal_translate", "-q", "-of", "COG", "-a_nodata", "0", "-co", "COMPRESS=DEFLATE",
                            "-co", "OVERVIEW_RESAMPLING=MODE", raw, dst], check=True)
            shares = np.bincount(cls[canada], minlength=6)[1:] / canada.sum()
            print(taxon, " ".join(f"{s:.3f}" for s in shares), f"{os.path.getsize(dst) / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    assert (classify(np.array([0, 1, 9, 10, 49, 50, 249, 250, np.nan], np.float32), np.ones(9, bool)) == [1, 2, 2, 3, 3, 4, 4, 5, 1]).all()
    main()
