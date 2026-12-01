# /// script
# requires-python = ">=3.9"
# dependencies = ["numpy", "pillow", "matplotlib"]
# ///
"""Render the extra "10 useful layers" rasters to PNGs on the richness grid.

Usage: uv run scripts/render_useful_layers.py [id ...]   (needs gdalwarp on PATH)

Grid (derived from the embedded richness PNGs): the 300 m LAEA grid of the KBA /
land cover / footprint COGs (UL -2145000,4276000, 18270 x 14980 px) resampled to
1405 x 1152 (overview) and 2283 x 1872 (hi). Same extent for both, so every layer
overlays the richness images exactly. Continuous layers use viridis between the
2nd and 98th percentile of valid pixels, nodata transparent.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from matplotlib import colormaps
from PIL import Image

BASE = "/vsicurl/https://object-arbutus.alliancecan.ca/4903c6264e0c4191a74a54c93b6fe1d9:def-pollock-ten-layers/"
BON = "/vsicurl/https://object-arbutus.alliancecan.ca/86e1f3d5df8442d39450533329f621ae:stac/"  # public BON in a Box
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "viewers", "layers")
SRS = "+proj=laea +lat_0=45 +lon_0=-100 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
TE = (-2145000, -218000, 3336000, 4276000)  # xmin ymin xmax ymax
SIZES = {"src": (1405, 1152), "srcHi": (2283, 1872)}

ENDEMISM = {"vertebrate": "Vertebrate", "birds": "Birds", "mammals": "Mammals",
            "amphibians": "Amphibians", "reptiles": "Reptiles", "threatened": "Threatened"}
ENDEMISM_TITLES = {"vertebrate": "All vertebrates", "birds": "Birds", "mammals": "Mammals",
                   "amphibians": "Amphibians", "reptiles": "Reptiles", "threatened": "Threatened species"}

# NALCMS 2020 legend. The COG has a colour table but no class names, so names are from the NALCMS spec.
LC_NAMES = {
    1: "Temperate or sub-polar needleleaf forest", 2: "Sub-polar taiga needleleaf forest",
    3: "Tropical or sub-tropical broadleaf evergreen forest", 4: "Tropical or sub-tropical broadleaf deciduous forest",
    5: "Temperate or sub-polar broadleaf deciduous forest", 6: "Mixed forest",
    7: "Tropical or sub-tropical shrubland", 8: "Temperate or sub-polar shrubland",
    9: "Tropical or sub-tropical grassland", 10: "Temperate or sub-polar grassland",
    11: "Sub-polar or polar shrubland-lichen-moss", 12: "Sub-polar or polar grassland-lichen-moss",
    13: "Sub-polar or polar barren-lichen-moss", 14: "Wetland", 15: "Cropland", 16: "Barren land",
    17: "Urban", 18: "Water", 19: "Snow and ice",
}
# Tenure COG has a colour table but no names anywhere: fill in here (value -> label).
TENURE_NAMES = {}

# id, key, title, eyebrow, desc, src path, kind, resampling, class names
ITEMS = [{"id": "endemism", "key": k, "title": ENDEMISM_TITLES[k],
          "path": f"02_endemism/{n}_endemism_sett2_300m.COG.tif", "kind": "continuous", "r": "average"}
         for k, n in ENDEMISM.items()] + [
    {"id": "kba", "key": None, "title": "Key Biodiversity Areas", "path": "03_kba/KBACanada_raster_2026-08-21.tif",
     "kind": "categorical", "r": "max", "names": {1: "Key Biodiversity Area"}, "colors": {1: (217, 83, 30)}},
    {"id": "landcover", "key": None, "title": "Land cover", "path": "07_land_cover/CEC_300m.tif",
     "kind": "categorical", "r": "mode", "names": LC_NAMES, "skip": [0]},
    {"id": "footprint", "key": None, "title": "Human footprint", "path": "08_human_footprint/human_footprint_300m.tif",
     "kind": "continuous", "r": "average"},
    {"id": "tenure", "key": None, "title": "Land tenure & protection",
     "path": "10_land_tenure_protection/ten_layers_land_tenure_protection_v1.tif",
     "kind": "categorical", "r": "mode", "names": TENURE_NAMES},
    # Interim BON in a Box sources. Carbon: no total raster exists, so total = soil (1 m) + forest, kg/m2.
    {"id": "carbon", "key": None, "title": "Carbon storage", "kind": "continuous", "r": "average", "paths": [
        BON + "sothe_2022_canadian_carbon_stocks/McMaster_WWFCanada_soil_carbon1m_250m_kg-m2_version3.0.tif",
        BON + "sothe_2022_canadian_carbon_stocks/McMaster_WWFCanada_forest_carbon_250m_kg-m2_version1.0.tif"]},
    # Connectivity: regional only (St Lawrence / Bas-Saint-Laurent study area), unitless.
    {"id": "connectivity", "key": None, "title": "Ecological connectivity", "kind": "continuous", "r": "average",
     "paths": [BON + "btsl-connectivity/Linkages_with_buffer.tif"]},
]


def warp(path, size, resampling, dtype, tmp):
    out = os.path.join(tmp, "w.bin")
    nodata = "nan" if dtype == np.float32 else "255"
    subprocess.run(["gdalwarp", "-q", "-overwrite", "-of", "ENVI", "-t_srs", SRS, "-te", *map(str, TE),
                    "-ts", *map(str, size), "-r", resampling, "-dstnodata", nodata,
                    "-ot", "Float32" if dtype == np.float32 else "Byte",
                    "--config", "GDAL_NUM_THREADS", "ALL_CPUS", path if path.startswith("/vsicurl") else BASE + path, out], check=True)
    return np.fromfile(out, dtype=dtype).reshape(size[1], size[0])


def palette_png(idx, palette, path):
    """idx: uint8 array, 255 = transparent. palette: list of (r,g,b) for 0..254."""
    im = Image.fromarray(idx, "P")
    flat = [c for rgb in palette for c in rgb]
    im.putpalette(flat + [0] * (768 - len(flat)))
    im.save(path, optimize=True, transparency=255)


def ct_colors(path):
    """Colour table of a paletted COG as {value: (r,g,b)}."""
    info = json.loads(subprocess.run(["gdalinfo", "-json", BASE + path], check=True, capture_output=True, text=True).stdout)
    return {i: tuple(e[:3]) for i, e in enumerate(info["bands"][0]["colorTable"]["entries"])}


def render(item, out_dir):
    name = item["id"] + (f"_{item['key']}" if item["key"] else "")
    entry = {"title": item["title"], "w": SIZES["src"][0], "h": SIZES["src"][1]}
    with tempfile.TemporaryDirectory() as tmp:
        for tier, size in SIZES.items():
            fn = f"{name}{'_hi' if tier == 'srcHi' else ''}.png"
            if item["kind"] == "continuous":
                layers = [warp(q, size, item["r"], np.float32, tmp) for q in item.get("paths", [item.get("path")])]
                a = layers[0]
                for b in layers[1:]:  # sum; nodata in either raster counts as 0 where the other is valid
                    a = np.where(np.isfinite(a) | np.isfinite(b), np.nan_to_num(a) + np.nan_to_num(b), np.nan)
                valid = np.isfinite(a)
                if tier == "src":  # same vmin/vmax for both tiers
                    v = a[valid]
                    lo, hi = (float(x) for x in np.percentile(v, [2, 98]))
                    if hi <= lo:
                        lo, hi = float(v.min()), float(v.max())
                    # 3 significant figures: endemism values are tiny
                    entry.update(vmin=float(f"{lo:.3g}"), vmax=float(f"{hi:.3g}"))
                lut = [tuple(int(c * 255 + .5) for c in colormaps["viridis"](i / 254)[:3]) for i in range(255)]
                t = np.clip((np.nan_to_num(a) - entry["vmin"]) / (entry["vmax"] - entry["vmin"]), 0, 1)
                idx = np.where(valid, np.round(t * 254), 255).astype(np.uint8)
                palette_png(idx, lut, os.path.join(out_dir, fn))
            else:
                a = warp(item["path"], size, item["r"], np.uint8, tmp)
                if item["kind"] == "categorical" and "colors" in item:
                    cols = {**{i: (0, 0, 0) for i in range(256)}, **item["colors"]}
                else:
                    cols = ct_colors(item["path"])
                hide = (a == 255) | np.isin(a, item.get("skip", []))
                if "colors" in item:  # single-class layers: anything but the class is background
                    hide |= ~np.isin(a, list(item["colors"]))
                # palette index = class value; 255 stays transparent
                palette_png(np.where(hide, 255, a).astype(np.uint8), [cols[i] for i in range(255)], os.path.join(out_dir, fn))
                if tier == "src":
                    present = sorted(int(x) for x in np.unique(a[~hide]))
                    names = item.get("names", {})
                    entry["classes"] = [{"value": v, "label": names.get(v, f"Class {v}"), "named": v in names,
                                         "color": "#%02x%02x%02x" % cols[v]} for v in present]
            entry[tier] = "layers/" + fn
    return entry


def main():
    out_dir = os.path.normpath(OUT)
    os.makedirs(out_dir, exist_ok=True)
    only = set(sys.argv[1:])
    meta_path = os.path.join(out_dir, "layers.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    for item in ITEMS:
        if only and item["id"] not in only:
            continue
        e = render(item, out_dir)
        if item["key"]:
            meta.setdefault(item["id"], {})[item["key"]] = e
        else:
            meta[item["id"]] = e
        print("done", item["id"], item["key"] or "", {k: v for k, v in e.items() if k in ("vmin", "vmax")}, flush=True)
    with open(meta_path, "w") as f:
        json.dump(meta, f, indent=1)


if __name__ == "__main__":
    main()
