# /// script
# requires-python = ">=3.9"
# dependencies = ["numpy", "pillow", "matplotlib"]
# ///
"""How much of each continuous layer's hotspots fall inside Key Biodiversity Areas.

Usage: uv run scripts/kba_hotspots.py [id ...]   (needs gdalwarp on PATH; writes "kba" into layers.json)

On a 900 m grid (3 x 3 of the 300 m COG grid), KBA cover is the fraction of each cell's 300 m KBA pixels.
Hotspots are the top 5 % and 10 % of cells with data. For each, share = KBA area inside the hotspots / hotspot
area, expected = KBA area / area with data, ratio = share / expected. The null keeps the spatial structure of
both maps: the KBA map is cyclically shifted (torus translation) N_SHIFTS times, each shift's ratio normalised
by its own shifted expected share, and the 2.5-97.5 % range and one-sided p (ratio this high or higher) reported.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from render_useful_layers import BASE, ITEMS, OUT, SRS, TE  # the script's own folder is on sys.path

CELL = 900
NX = round((TE[2] - TE[0]) / CELL)
NY = int((TE[3] - TE[1]) // CELL)
TE9 = (TE[0], TE[3] - NY * CELL, TE[2], TE[3])
N_SHIFTS = 199
QS = (5, 10)


def warp(path, res, rs, tmp):
    out = os.path.join(tmp, "k.bin")
    subprocess.run(["gdalwarp", "-q", "-overwrite", "-of", "ENVI", "-t_srs", SRS, "-te", *map(str, TE9),
                    "-tr", str(res), str(res), "-r", rs, "-b", "1", "-dstnodata", "nan", "-ot", "Float32",
                    "--config", "GDAL_NUM_THREADS", "ALL_CPUS", BASE + path, out], check=True)
    return np.fromfile(out, np.float32).reshape(round((TE9[3] - TE9[1]) / res), round((TE9[2] - TE9[0]) / res))


def kba_fraction(tmp):
    k = warp("03_kba/KBACanada_raster_2026-08-21.tif", CELL // 3, "near", tmp)
    k = (np.nan_to_num(k) > 0).astype(np.float32)
    return k.reshape(NY, 3, NX, 3).mean(axis=(1, 3))


def enrichment(v, f, rng):
    valid = np.isfinite(v)
    out = {"expected": round(float(f[valid].mean()), 4)}
    hots = {q: valid & (v >= np.quantile(v[valid], 1 - q / 100)) for q in QS}
    nulls = {q: [] for q in QS}
    for _ in range(N_SHIFTS):
        fs = np.roll(f, (int(rng.integers(NY)), int(rng.integers(NX))), axis=(0, 1))
        e = fs[valid].mean()
        if e > 0:
            for q in QS:
                nulls[q].append(fs[hots[q]].mean() / e)
    for q in QS:
        hot, null = hots[q], np.array(nulls[q])
        share = float(f[hot].mean())
        ratio = share / out["expected"]
        out[f"top{q}"] = {"share": round(share, 4), "ratio": round(ratio, 2),
                          "null95": [round(float(x), 2) for x in np.percentile(null, [2.5, 97.5])],
                          "p": round(float(((null >= ratio).sum() + 1) / (len(null) + 1)), 3)}
    return out


def main():
    only = set(sys.argv[1:])
    meta_path = os.path.join(os.path.normpath(OUT), "layers.json")
    meta = json.load(open(meta_path))
    rng = np.random.default_rng(0)
    with tempfile.TemporaryDirectory() as tmp:
        f = kba_fraction(tmp)
        assert 0 < f.mean() < 1, "KBA mask is empty or full"
        for item in ITEMS:
            if item["kind"] != "continuous" or (only and item["id"] not in only):
                continue
            entry = meta.get(item["id"], {})
            entry = entry.get(item["key"]) if item["key"] else entry
            if not entry:
                continue  # layer not rendered (endemism not published yet)
            try:
                layers = [warp(p, CELL, "average", tmp) for p in item.get("paths", [item.get("path")])]
            except subprocess.CalledProcessError:
                print("skip", item["id"], item["key"], "(source missing)", flush=True)
                continue
            v = layers[0]
            for b in layers[1:]:  # same rule as the renderer: sum, nodata counts as 0 where the other is valid
                v = np.where(np.isfinite(v) | np.isfinite(b), np.nan_to_num(v) + np.nan_to_num(b), np.nan)
            entry["kba"] = enrichment(v, f, rng)
            print(item["id"], item["key"] or "", json.dumps(entry["kba"]), flush=True)
    with open(meta_path, "w") as fh:
        json.dump(meta, fh, indent=1)


if __name__ == "__main__":
    main()
