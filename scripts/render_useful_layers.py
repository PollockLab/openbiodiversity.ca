# /// script
# requires-python = ">=3.9"
# dependencies = ["numpy", "pillow", "matplotlib"]
# ///
"""Render the "10 useful layers" rasters to PNGs on one shared display grid.

Usage: uv run scripts/render_useful_layers.py [id ...]   (needs gdalwarp on PATH)

Grid: the 300 m LAEA grid of the KBA / land cover / footprint COGs
(UL -2145000,4276000, 18270 x 14980 px) resampled to 1405 x 1152 (overview) and
2283 x 1872 (hi). Same extent for both, so every layer overlays the others exactly.
Continuous layers use viridis between the 2nd and 98th percentile of valid pixels,
nodata transparent.
"""
import colorsys, csv, io, json, os, subprocess, sys, tempfile, urllib.request
import numpy as np
from matplotlib import colormaps
from PIL import Image

BASE = "/vsicurl/https://object-arbutus.alliancecan.ca/4903c6264e0c4191a74a54c93b6fe1d9:def-pollock-ten-layers/"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "viewers", "layers")
SRS = "+proj=laea +lat_0=45 +lon_0=-100 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
TE = (-2145000, -218000, 3336000, 4276000)  # xmin ymin xmax ymax
SIZES = {"src": (1405, 1152), "srcHi": (2283, 1872)}

# Richness: expected species per 1 km cell (SDM ensemble suitability clipped to range, 1981-2010), key -> file taxon.
RICHNESS = {"vertebrate": "vertebrates", "birds": "birds", "mammals": "mammals", "amphibians": "amphibians",
            "reptiles": "reptiles", "plants": "plants", "cosewic": "cosewic-at-risk", "iucn": "iucn-at-risk"}
RICHNESS_TITLES = {"vertebrate": "All vertebrates", "birds": "Birds", "mammals": "Mammals", "amphibians": "Amphibians",
                   "reptiles": "Reptiles", "plants": "Vascular plants", "cosewic": "Species at risk (COSEWIC)",
                   "iucn": "Species at risk (IUCN)"}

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
TENURE_NAMES = {1: "Water", 2: "Protected", 3: "Indigenous", 4: "Private", 5: "Other", 6: "Public"}

# Biodiversity knowledge index: one raster per taxon group, value = 10 * x_class + y_class (3 x 3 bivariate,
# class breaks from x_value / y_value in the matching .parquet). x = biodiversity coverage, y = climate coverage.
BKI = {"all": "All taxa", "vertebrata": "Vertebrates", "aves": "Birds", "mammalia": "Mammals",
       "amphibia": "Amphibians", "reptilia": "Reptiles", "arthropoda": "Arthropods", "plantae": "Plants",
       "fungi": "Fungi"}
# Stevens 3 x 3 bivariate palette, (x_class, y_class) -> rgb
# Palette from the authors' figure (all taxa, biodiversity and climate coverage).
_BIV = {(1, 1): "ffffff", (2, 1): "d8a386", (3, 1): "dd6a29", (1, 2): "7ebbd2", (2, 2): "819185",
        (3, 2): "845e29", (1, 3): "169dd0", (2, 3): "167984", (3, 3): "174f28"}
BIV_COLORS = {10 * x + y: tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) for (x, y), h in _BIV.items()}
BIV_NAMES = {10 * x + y: f"biodiversity {x}, climate {y}" for x, y in _BIV}

# Data-driven ecoregions: SDM clusters at three nested levels (1 km). The summary CSVs give each cluster's dominant
# official unit: an NEF ecozone id, an ecoprovince code (9.2: ecozone 9) or an ecoregion id and name.
ECO = {"ecozones": "Ecozones", "ecoprovinces": "Ecoprovinces", "ecoregions": "Ecoregions"}
# National Ecological Framework for Canada, terrestrial ecozone ids
ECOZONE_NAMES = {1: "Arctic Cordillera", 2: "Northern Arctic", 3: "Southern Arctic", 4: "Taiga Plains",
                 5: "Taiga Shield", 6: "Boreal Shield", 7: "Atlantic Maritime", 8: "Mixedwood Plains",
                 9: "Boreal Plains", 10: "Prairies", 11: "Taiga Cordillera", 12: "Boreal Cordillera",
                 13: "Pacific Maritime", 14: "Montane Cordillera", 15: "Hudson Plains"}


def cluster_classes(item):
    """Names (cluster -> dominant official unit; the viewer groups clusters sharing one) and well-separated colours for an SDM cluster layer."""
    url = BASE.replace("/vsicurl/", "") + item["lookup"]
    rows = list(csv.DictReader(io.StringIO(urllib.request.urlopen(url).read().decode("utf-8"))))
    lvl = item["level"]
    names = {}
    for r in rows:
        oid = float(r[f"{lvl.upper()}_ID"])
        # the NEF names no ecoprovinces: show the code with the ecozone it belongs to
        unit = (f"Ecoprovince {oid:g} ({ECOZONE_NAMES[int(oid)]})" if lvl == "ecoprovince"
                else r.get(f"{lvl.upper()}_NAME_EN") or ECOZONE_NAMES.get(int(oid)))
        names[int(r["cluster"])] = unit or f"{lvl.capitalize()} {oid:g}"
    # One hue per name (golden-angle steps, so names next in the list differ); clusters sharing a name get shades of it,
    # dark to light, and a number in the same order: "Northern Arctic 1" dark blue, "Northern Arctic 2" lighter blue
    groups = {}
    for c in sorted(names):
        groups.setdefault(names[c], []).append(c)
    colors = {}
    for g, (name, members) in enumerate(groups.items()):
        hue = (g * 0.618034) % 1
        for j, c in enumerate(members):
            light = 0.5 if len(members) == 1 else 0.3 + 0.45 * j / (len(members) - 1)
            colors[c] = tuple(int(v * 255 + .5) for v in colorsys.hls_to_rgb(hue, light, 0.6))
            if len(members) > 1:
                names[c] = f"{name} {j + 1}"
    return names, colors


# id, key, title, eyebrow, desc, src path, kind, resampling, class names
ITEMS = [{"id": "richness", "key": k, "title": RICHNESS_TITLES[k],
          "path": f"01_richness/canada_richness_{n}_sdm-ensemble-clipped_1km_1981-2010.tif",
          "kind": "continuous", "r": "average"}
         for k, n in RICHNESS.items()] + [
    {"id": "endemism", "key": k, "title": ENDEMISM_TITLES[k],
     "path": f"02_endemism/{n}_endemism_sett2_300m.COG.tif", "kind": "continuous", "r": "average"}
    for k, n in ENDEMISM.items()] + [
    {"id": "kba", "key": None, "title": "KBA", "path": "03_kba/KBACanada_raster_2026-08-21.tif",
     "kind": "categorical", "r": "max", "names": {1: "Key Biodiversity Area"}, "colors": {1: (217, 83, 30)}},
    {"id": "landcover", "key": None, "title": "Land cover", "path": "07_land_cover/CEC_300m.tif",
     "kind": "categorical", "r": "mode", "names": LC_NAMES, "skip": [0]},
    {"id": "footprint", "key": None, "title": "Human footprint", "path": "08_human_footprint/human_footprint_300m.tif",
     "kind": "continuous", "r": "average"},
    {"id": "tenure", "key": None, "title": "Land tenure protection",
     "path": "10_land_tenure_protection/ten_layers_land_tenure_protection_v1.tif",
     "kind": "categorical", "r": "mode", "names": TENURE_NAMES},
    # No total raster exists, so total = soil (1 m) + forest, kg/m2 (band 1; band 2 is uncertainty).
    {"id": "carbon", "key": None, "title": "Carbon", "kind": "continuous", "r": "average",
     "paths": ["09_carbon/soil_carbon_300m.tif", "09_carbon/forest_carbon_300m.tif"]},
    {"id": "connectivity", "key": None, "title": "Connectivity", "kind": "continuous", "r": "average",
     "path": "04_connectivity/connectivity_current_density_300m.tif"},
] + [{"id": "bki", "key": k, "title": t, "path": f"05_biodiversity_knowledge_index/{k}.tif",
      "kind": "categorical", "r": "mode", "names": BIV_NAMES, "colors": BIV_COLORS, "bivariate": True}
     for k, t in BKI.items()] + [
    {"id": "ecoregions", "key": k, "title": t, "path": f"06_ecoregions/{k}_SDMs_1km.tif",
     "kind": "categorical", "r": "mode", "lookup": f"06_ecoregions/{k[:-1]}_SDMs_summary.csv", "level": k[:-1]}
    for k, t in ECO.items()
]


def warp(path, size, resampling, dtype, tmp):
    out = os.path.join(tmp, "w.bin")
    nodata = "nan" if dtype == np.float32 else "255"
    # class ids: read full resolution, so overviews (cubic in the old cluster COGs) never blend ids along borders
    ovr = [] if dtype == np.float32 else ["-ovr", "NONE"]
    subprocess.run(["gdalwarp", "-q", "-overwrite", *ovr, "-of", "ENVI", "-t_srs", SRS, "-te", *map(str, TE),
                    "-ts", *map(str, size), "-r", resampling, "-b", "1", "-dstnodata", nodata,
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
                if "lookup" in item and "colors" not in item:
                    item["names"], item["colors"] = cluster_classes(item)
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
    if item.get("bivariate"):
        entry["bivariate"] = True
    return entry


# Base map under every layer: Natural Earth land minus lakes in the SDM explorer's land colour (CARTO light at 0.85
# over the map's #e8eae8; the viewer's background is its water colour), and country / province lines as vectors.
NE = "/vsizip//vsicurl/https://naciscdn.org/naturalearth/10m/"
LAND = (247, 248, 246)
BASE_TE = (TE[0] - 2_500_000, TE[1] - 1_500_000, TE[2] + 2_000_000, TE[3] + 1_000_000)  # past the grid, so land has no hard edge in view
BORDERS = {"national": "cultural/ne_10m_admin_0_boundary_lines_land", "provincial": "cultural/ne_10m_admin_1_states_provinces_lines"}


def ne_laea(name, tmp, *extra):
    """A Natural Earth layer cut to North America and projected to the display grid's LAEA (a whole-globe LAEA folds the far side)."""
    out = os.path.join(tmp, os.path.basename(name) + ".gpkg")
    subprocess.run(["ogr2ogr", "-q", "-overwrite", "-spat", "-180", "10", "-20", "90", "-clipsrc", "spat_extent",
                    "-t_srs", SRS, "-nlt", "PROMOTE_TO_MULTI", *extra, out, f"{NE}{name}.zip"], check=True)
    return out


def render_base(out_dir):
    # Pixel space is the data grid's overview tier; the base map spills past it
    sx, sy = SIZES["src"][0] / (TE[2] - TE[0]), SIZES["src"][1] / (TE[3] - TE[1])
    px = lambda x, y: [round((y - TE[1]) * sy, 1), round((x - TE[0]) * sx, 1)]
    entry = {"bounds": [px(*BASE_TE[:2]), px(*BASE_TE[2:])], "grid": [[0, 0], [SIZES["src"][1], SIZES["src"][0]]]}
    scale = (BASE_TE[2] - BASE_TE[0]) / (TE[2] - TE[0]), (BASE_TE[3] - BASE_TE[1]) / (TE[3] - TE[1])
    with tempfile.TemporaryDirectory() as tmp:
        land, lakes = ne_laea("physical/ne_10m_land", tmp), ne_laea("physical/ne_10m_lakes", tmp)
        for tier, (w, h) in SIZES.items():
            size = round(w * scale[0]), round(h * scale[1])
            out = os.path.join(tmp, "land.bin")
            subprocess.run(["gdal_rasterize", "-q", "-of", "ENVI", "-ot", "Byte", "-init", "255", "-burn", "0", "-te", *map(str, BASE_TE),
                            "-ts", *map(str, size), "-a_srs", SRS, land, out], check=True)
            subprocess.run(["gdal_rasterize", "-q", "-burn", "255", lakes, out], check=True)
            fn = f"land{'_hi' if tier == 'srcHi' else ''}.png"
            palette_png(np.fromfile(out, np.uint8).reshape(size[1], size[0]), [LAND], os.path.join(out_dir, fn))
            entry[tier] = "layers/" + fn
        # KBA outlines, to overlay on any layer: KBA cells with a non-KBA 4-neighbour, on the data grid
        for tier, size in SIZES.items():
            k = warp("03_kba/KBACanada_raster_2026-08-21.tif", size, "max", np.uint8, tmp) == 1
            p = np.pad(k, 1)
            inner = p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
            edge = k & ~inner
            edge |= np.pad(edge, 1)[2:, 1:-1] | np.pad(edge, 1)[1:-1, 2:]  # 2 px, to read at the overview zoom
            fn = f"kba_outline{'_hi' if tier == 'srcHi' else ''}.png"
            # magenta, apart from viridis and the class palettes
            palette_png(np.where(edge, 0, 255).astype(np.uint8), [(224, 33, 138)], os.path.join(out_dir, fn))
            entry["kba" + tier[3:]] = "layers/" + fn
        # Lines in the viewer's pixel space ([y up from the bottom, x], the Leaflet CRS.Simple order), simplified to ~1 km
        for kind, name in BORDERS.items():
            path = ne_laea(name, tmp, "-simplify", "1000", "-clipdst", *map(str, BASE_TE))
            gj = json.loads(subprocess.run(["ogr2ogr", "-f", "GeoJSON", "/vsistdout/", path], check=True, capture_output=True, text=True).stdout)
            entry[kind] = [[px(x, y) for x, y, *_ in line]
                           for f in gj["features"] if f["geometry"] for line in f["geometry"]["coordinates"]]
    return entry


def main():
    out_dir = os.path.normpath(OUT)
    os.makedirs(out_dir, exist_ok=True)
    only = set(sys.argv[1:])
    meta_path = os.path.join(out_dir, "layers.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    if not only or "base" in only:
        meta["base"] = render_base(out_dir)
        print("done base", flush=True)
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
