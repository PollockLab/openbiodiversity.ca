import { TILER_TILES, TITILER_BASE, tilerFetch } from './sdmSource';
import { GAP_BREAKS, GAP_VERSION } from './samplingGapBreaks';

// The 10 useful layers in the lab's Arbutus bucket: map tiles come through titiler, area crops read the files straight from the bucket when its CORS rules list the site's origin, else through titiler
export const TEN_BASE = 'https://object-arbutus.alliancecan.ca/4903c6264e0c4191a74a54c93b6fe1d9:def-pollock-ten-layers/';
// Gap classes cut from the GBIF 1 km counts inside Canada by scripts/sampling_gaps.py, served by the site itself (titiler needs a public URL)
const GAPS_BASE = 'https://openbiodiversity.ca/data/sampling-gaps/';

type Text = [string, string];
export type Variant = { key: string; name: Text; url: string; ver?: string; mb: number; range?: [number, number]; breaks?: number[] };
export type Klass = { value: number; label: string; color: string };
export type LayerDef = {
  id: string; name: Text; desc: Text; kind: 'continuous' | 'classes' | 'gaps';
  unit?: Text; variants: Variant[]; variantLabel?: Text; source: Text;
};

const v = (key: string, name: Text, path: string, mb: number, range?: [number, number]): Variant => ({ key, name, url: TEN_BASE + path, mb, range });
const RICH: [string, Text, string, number][] = [
  ['vertebrate', ['All vertebrates', 'Tous les vertébrés'], 'vertebrates', 42], ['birds', ['Birds', 'Oiseaux'], 'birds', 42], ['mammals', ['Mammals', 'Mammifères'], 'mammals', 41],
  ['amphibians', ['Amphibians', 'Amphibiens'], 'amphibians', 32], ['reptiles', ['Reptiles', 'Reptiles'], 'reptiles', 20], ['plants', ['Vascular plants', 'Plantes vasculaires'], 'plants', 41],
  ['cosewic', ['Species at risk (COSEWIC)', 'Espèces en péril (COSEPAC)'], 'cosewic-at-risk', 42], ['iucn', ['Species at risk (IUCN)', 'Espèces en péril (UICN)'], 'iucn-at-risk', 41],
];
const ENDEM: [string, Text, string, number][] = [
  ['vertebrate', ['All vertebrates', 'Tous les vertébrés'], 'Vertebrate', 570], ['birds', ['Birds', 'Oiseaux'], 'Birds', 572], ['mammals', ['Mammals', 'Mammifères'], 'Mammals', 572],
  ['amphibians', ['Amphibians', 'Amphibiens'], 'Amphibians', 371], ['reptiles', ['Reptiles', 'Reptiles'], 'Reptiles', 512], ['threatened', ['Threatened species', 'Espèces menacées'], 'Threatened', 577],
];
// GBIF occurrences per 1 km cell (reptiles June 2022, the rest May 2024), summed to 10 km by scripts/sampling_gaps.py
const GBIF: [string, Text][] = [
  ['all', ['All taxa', 'Tous les taxons']], ['plants', ['Plants', 'Plantes']], ['birds', ['Birds', 'Oiseaux']], ['arthropods', ['Arthropods', 'Arthropodes']],
  ['mammals', ['Mammals', 'Mammifères']], ['amphibians', ['Amphibians', 'Amphibiens']], ['reptiles', ['Reptiles', 'Reptiles']],
];

const TAXON: Text = ['Taxon', 'Taxon'];
export const LAYERS: LayerDef[] = [
  { id: 'endemism', kind: 'continuous', name: ['Endemism', 'Endémisme'], variantLabel: TAXON, unit: ['Range-size weighted richness, 300 m', 'Richesse pondérée par l’aire, 300 m'],
    desc: ['Richness weighted by how small each species’ Canadian range is: high where many narrow-ranged species meet.', 'Richesse pondérée par la petitesse de l’aire canadienne de chaque espèce : élevée là où se croisent des espèces à aire restreinte.'],
    source: ['Pollock Lab', 'Laboratoire Pollock'], variants: ENDEM.map(([k, n, f, mb]) => v(k, n, `02_endemism/${f}_endemism_sett2_300m.COG.tif`, mb)) },
  { id: 'richness', kind: 'continuous', name: ['Species richness', 'Richesse spécifique'], variantLabel: TAXON, unit: ['Expected species per 1 km cell', 'Espèces attendues par cellule de 1 km'],
    desc: ['Expected number of species per 1 km cell, from the SDM ensemble clipped to expert ranges (1981-2010).', "Nombre d'espèces attendu par cellule de 1 km, d'après l'ensemble de MDE limité aux aires de répartition (1981-2010)."],
    source: ['Pollock Lab SDMs', 'MDE du laboratoire Pollock'], variants: RICH.map(([k, n, f, mb]) => v(k, n, `01_richness/canada_richness_${f}_sdm-ensemble-clipped_1km_1981-2010.tif`, mb)) },
  { id: 'kba', kind: 'classes', name: ['Key Biodiversity Areas', 'Zones clés pour la biodiversité'],
    desc: ['Sites of global or national significance for the persistence of biodiversity (KBA Canada, August 2026).', 'Sites d’importance mondiale ou nationale pour la persistance de la biodiversité (ZCB Canada, août 2026).'],
    source: ['KBA Canada', 'ZCB Canada'], variants: [v('kba', ['KBA', 'ZCB'], '03_kba/KBACanada_raster_2026-08-21.tif', 15)] },
  { id: 'connectivity', kind: 'continuous', name: ['Connectivity', 'Connectivité'], unit: ['Current density, 300 m', 'Densité de courant, 300 m'],
    desc: ['Modelled current density: higher values mean more of the modelled movement across Canada flows through the cell.', 'Densité de courant modélisée : plus la valeur est élevée, plus le déplacement modélisé passe par la cellule.'],
    source: ['Pollock Lab', 'Laboratoire Pollock'],
    // ver: the file was replaced under the same name (18 Dec 2026, clipped to Canada), so the tiler's cached tiles of the old one are left behind
    variants: [{ ...v('connectivity', ['Current density', 'Densité de courant'], '04_connectivity/connectivity_current_density_300m.tif', 515), ver: '2026-12-18' }] },
  { id: 'gaps', kind: 'gaps', name: ['Sampling gaps', "Lacunes d'échantillonnage"], variantLabel: TAXON, unit: ['GBIF records per 10 km cell', 'Observations GBIF par cellule de 10 km'],
    desc: ['Where GBIF records are missing or scarce, counted per 10 km cell. Classes follow the half-ignorance score of Ruete 2015: the median count of a taxon’s sampled cells marks half ignorance, and cells with about three times that are left clear as well sampled. “No records” can also mean the taxon does not live there.', 'Là où les observations GBIF manquent ou sont rares, comptées par cellule de 10 km. Les classes suivent le score de demi-ignorance de Ruete 2015 : la médiane des cellules échantillonnées d’un taxon marque la demi-ignorance, et les cellules qui en ont environ trois fois plus restent transparentes, car bien échantillonnées. «\u00a0Aucune observation\u00a0» peut aussi signifier que le taxon n’y vit pas.'],
    source: ['GBIF.org (17 December 2026) GBIF Occurrence Download https://doi.org/10.15468/dl.gzqugk, CC BY-NC 4.0; classes after Ruete 2015, https://doi.org/10.3897/BDJ.3.e5361', 'GBIF.org (17 December 2026) GBIF Occurrence Download https://doi.org/10.15468/dl.gzqugk, CC BY-NC 4.0; classes d’après Ruete 2015, https://doi.org/10.3897/BDJ.3.e5361'],
    variants: GBIF.map(([k, n]) => ({ key: k, name: n, url: `${GAPS_BASE}gbif_${k}_gaps_10km.tif`, ver: GAP_VERSION, mb: 0.05, breaks: GAP_BREAKS[k] })) },
  { id: 'ecoregions', kind: 'classes', name: ['Data-driven ecoregions', 'Écorégions issues des données'], variantLabel: ['Level', 'Niveau'],
    desc: ['Ecoregions drawn from the data: clusters of species distribution models at three nested levels, 1 km, each named after the official unit it overlaps most.', 'Écorégions tirées des données : regroupements de MDE à trois niveaux emboîtés, 1 km, chacun nommé d’après l’unité officielle qu’il recouvre le plus.'],
    source: ['Pollock Lab', 'Laboratoire Pollock'],
    // 1 km, no overviews: the tiler reads real cluster ids at every zoom, so borders never blend
    variants: [v('ecozones', ['Ecozones', 'Écozones'], '06_ecoregions/ecozones_SDMs_1km.tif', 0.9), v('ecoprovinces', ['Ecoprovinces', 'Écoprovinces'], '06_ecoregions/ecoprovinces_SDMs_1km.tif', 1.2), v('ecoregions', ['Ecoregions', 'Écorégions'], '06_ecoregions/ecoregions_SDMs_1km.tif', 1.9)] },
  { id: 'landcover', kind: 'classes', name: ['Land cover', 'Couverture terrestre'],
    desc: ['North American Land Change Monitoring System land cover, 2020, 300 m.', 'Couverture terrestre du NALCMS, 2020, 300 m.'],
    source: ['CEC NALCMS', 'CCE NALCMS'], variants: [v('landcover', ['Land cover', 'Couverture terrestre'], '07_land_cover/CEC_300m.tif', 30)] },
  { id: 'footprint', kind: 'continuous', name: ['Human footprint', 'Empreinte humaine'], variantLabel: ['Version', 'Version'], unit: ['Human footprint index', "Indice d'empreinte humaine"],
    desc: ['Cumulative human pressure on the land: settlements, roads, agriculture, industry.', 'Pression humaine cumulée : habitations, routes, agriculture, industrie.'],
    source: ['Nature Conservancy of Canada (NCC) 2024, Canadian Human Footprint updated with the 2023 Annual Crop Inventory and the Canada Roads Merged dataset (1 km); Hirsh-Pearson et al. 2022 (300 m)', 'Conservation de la nature Canada (CNC) 2024, empreinte humaine canadienne mise à jour avec l’Inventaire annuel des cultures 2023 et le jeu de données Canada Roads Merged (1 km); Hirsh-Pearson et al. 2022 (300 m)'],
    // NCC's 1 km update first: the version the ten-layers paper uses. Ranges inline, as layers.json keeps one flat footprint stretch
    variants: [{ key: 'ncc', name: ['NCC 2024, 1 km', 'CNC 2024, 1 km'], url: 'https://openbiodiversity.ca/data/footprint/ncc_human_footprint_2024_1km.tif', mb: 16, range: [0, 17.24] },
      v('footprint', ['Hirsh-Pearson 2022, 300 m', 'Hirsh-Pearson 2022, 300 m'], '08_human_footprint/human_footprint_300m.tif', 148, [0, 13.5])] },
  { id: 'carbon', kind: 'continuous', name: ['Carbon', 'Carbone'], variantLabel: ['Pool', 'Réservoir'], unit: ['Carbon stock, kg/m²', 'Stock de carbone, kg/m²'],
    desc: ['Carbon stored in soil (to 1 m) and in forest biomass.', 'Carbone stocké dans le sol (jusqu’à 1 m) et dans la biomasse forestière.'],
    source: ['Sothe et al. 2022', 'Sothe et al. 2022'],
    variants: [v('soil', ['Soil, to 1 m', "Sol, jusqu'à 1 m"], '09_carbon/soil_carbon_300m.tif', 869, [6, 151]), v('forest', ['Forest biomass', 'Biomasse forestière'], '09_carbon/forest_carbon_300m.tif', 528, [0.76, 8.2])] },
  { id: 'tenure', kind: 'classes', name: ['Land tenure and protection', 'Tenure et protection'],
    desc: ['Who holds the land and whether it is protected.', 'Qui détient le territoire et s’il est protégé.'],
    source: ['Pollock Lab', 'Laboratoire Pollock'], variants: [v('tenure', ['Tenure', 'Tenure'], '10_land_tenure_protection/ten_layers_land_tenure_protection_v1.tif', 10)] },
];

// SDM explorer's project ramp (cream to plum to charcoal); a little more opaque than in the explorer so each layer holds against the basemap
export const RAMP = ['#f8ecdf', '#edd2be', '#dbb7b1', '#bf9fad', '#a289a0', '#84718a', '#675b72', '#4b4759', '#35363b'];
const ALPHA = [150, 170, 185, 200, 210, 220, 228, 235, 240];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// Gap classes, records per cell: the scarcer, the darker; well-sampled cells stay clear so the basemap and other layers show through
export const GAP_CLASSES: { value: number; color: string }[] = [
  { value: 1, color: '#4b4759' }, { value: 2, color: '#84718a' }, { value: 3, color: '#bf9fad' }, { value: 4, color: '#edd2be' },
];
// Class 1 is no records, 2 to 4 the ranges between the variant's cut-offs, 5 the clear well-sampled cells
export const gapLabel = (variant: Variant, value: number, lang: 0 | 1): string => {
  const b = variant.breaks!;
  if (value === 1) return lang ? 'Aucune observation' : 'No records';
  if (value === 5) return lang ? `${b[3]} et plus` : `${b[3]} or more`;
  const lo = b[value - 2], hi = b[value - 1] - 1;
  return lo === hi ? `${lo}` : lang ? `${lo} à ${hi}` : `${lo} to ${hi}`;
};

const cmap = (def: LayerDef, variant: Variant, classes?: Klass[]): string => {
  // Class 5 (the top quarter) has no entry, so it stays clear
  if (def.kind === 'gaps') return JSON.stringify(Object.fromEntries(GAP_CLASSES.map((c) => [c.value, [...rgb(c.color), 215]])));
  if (def.kind === 'classes') return JSON.stringify(Object.fromEntries((classes ?? []).map((c) => [c.value, [...rgb(c.color), 215]])));
  const [lo, hi] = variant.range!;
  const step = (hi - lo) / RAMP.length;
  // Open-ended first and last bins, so values past the 2-98% stretch still draw
  return JSON.stringify(RAMP.map((h, i) => [[i ? lo + i * step : -1e30, i < RAMP.length - 1 ? lo + (i + 1) * step : 1e30], [...rgb(h), ALPHA[i]]]));
};

// The tiler keeps a file's size and blocks for a while, so a file rebuilt under the same name is asked for with its version
const tilerSrc = (variant: Variant) => encodeURIComponent(variant.ver ? `${variant.url}?v=${variant.ver}` : variant.url);
// bidx=1: the carbon COGs carry an uncertainty band 2, and a colormap needs a single band
export const tileUrl = (def: LayerDef, variant: Variant, classes?: Klass[]) =>
  `${TILER_TILES}/tiles/WebMercatorQuad/{z}/{x}/{y}.png?url=${tilerSrc(variant)}&bidx=1&colormap=${encodeURIComponent(cmap(def, variant, classes))}`;
// The value under a point, read from a raw z12 tile (~25-40 m pixels in Canada, nearest neighbour): the tiler's /point answers carry no CORS header, its tiles do.
// A .npy tile holds the band then the mask (0 = no data). Files with a colour table (land cover, tenure) come back as RGBA whatever the query asks,
// so their class is found by colour among `classes`, whose colours the render script read from that same table.
// null where the layer has no value; throws when the server can't be reached.
const NPY: Record<string, [number, (d: DataView, o: number) => number]> = {
  '|u1': [1, (d, o) => d.getUint8(o)], '|i1': [1, (d, o) => d.getInt8(o)], '<u2': [2, (d, o) => d.getUint16(o, true)], '<i2': [2, (d, o) => d.getInt16(o, true)],
  '<u4': [4, (d, o) => d.getUint32(o, true)], '<i4': [4, (d, o) => d.getInt32(o, true)], '<f4': [4, (d, o) => d.getFloat32(o, true)], '<f8': [8, (d, o) => d.getFloat64(o, true)],
};
export async function pointValue(variant: Variant, lon: number, lat: number, classes?: Klass[]): Promise<number | null> {
  const z = 12, n = 2 ** z;
  const fx = (lon + 180) / 360 * n, fy = (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2 * n;
  const x = Math.floor(fx), y = Math.floor(fy);
  const r = await tilerFetch(`${TITILER_BASE}/tiles/WebMercatorQuad/${z}/${x}/${y}.npy?url=${tilerSrc(variant)}&bidx=1`);
  if (!r.ok) return null; // the tiler 404s tiles outside the file
  const buf = await r.arrayBuffer(), d = new DataView(buf);
  const major = d.getUint8(6), hlen = major === 1 ? d.getUint16(8, true) : d.getUint32(8, true), start = major === 1 ? 10 : 12;
  const header = new TextDecoder().decode(new Uint8Array(buf, start, hlen));
  const [size, get] = NPY[/'descr': '([^']+)'/.exec(header)?.[1] ?? ''] ?? [];
  const [, bands, h, w] = (/'shape': \((\d+), (\d+), (\d+)\)/.exec(header) ?? []).map(Number);
  if (!get || !h || !w) return null;
  const i = Math.floor((fy - y) * h) * w + Math.floor((fx - x) * w), o = start + hlen;
  if (!get(d, o + ((bands - 1) * h * w + i) * size)) return null;
  if (bands === 4) {
    const hex = '#' + [0, 1, 2].map((b) => get(d, o + (b * h * w + i) * size).toString(16).padStart(2, '0')).join('');
    return classes?.find((c) => c.color.toLowerCase() === hex)?.value ?? null;
  }
  const v = get(d, o + i * size);
  return Number.isFinite(v) ? v : null;
}
// Fallback crop when the bucket refuses the browser: titiler warps to LAEA and caps the longer side at CROP_MAX pixels, so values may be resampled
const LAEA = '+proj=laea +lat_0=45 +lon_0=-100 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs';
const CROP_MAX = 4096;
export const cropUrl = (variant: Variant) => `${TITILER_BASE}/feature.tif?url=${tilerSrc(variant)}&dst_crs=${encodeURIComponent(LAEA)}&max_size=${CROP_MAX}`;

// French for the generic class names in layers.json; place names (data-driven ecoregions) stay as published
const CLASS_FR: Record<string, string> = {
  'Key Biodiversity Area': 'Zone clé pour la biodiversité', Protected: 'Protégé', Indigenous: 'Autochtone', Public: 'Public', Private: 'Privé', Other: 'Autre',
  'Temperate or sub-polar needleleaf forest': 'Forêt de conifères tempérée ou subpolaire', 'Sub-polar taiga needleleaf forest': 'Taïga subpolaire de conifères',
  'Temperate or sub-polar broadleaf deciduous forest': 'Forêt de feuillus tempérée ou subpolaire', 'Mixed forest': 'Forêt mixte',
  'Temperate or sub-polar shrubland': 'Arbustaie tempérée ou subpolaire', 'Temperate or sub-polar grassland': 'Prairie tempérée ou subpolaire',
  'Sub-polar or polar shrubland-lichen-moss': 'Arbustaie, lichens et mousses subpolaire ou polaire', 'Sub-polar or polar grassland-lichen-moss': 'Prairie, lichens et mousses subpolaire ou polaire',
  'Sub-polar or polar barren-lichen-moss': 'Terrain nu, lichens et mousses subpolaire ou polaire', Wetland: 'Milieu humide', Cropland: 'Terre cultivée',
  'Barren land': 'Terrain nu', Urban: 'Urbain', Water: 'Eau', 'Snow and ice': 'Neige et glace',
};
export const classLabel = (label: string, lang: 0 | 1) =>
  lang ? CLASS_FR[label] ?? label.replace(/^biodiversity (\d), climate (\d)$/, 'biodiversité $1, climat $2').replace(/^Ecoprovince /, 'Écoprovince ') : label;

// Per-layer metadata the render script wrote: class names and colours, the 2-98% stretch, the KBA readout
export type Meta = { vmin?: number; vmax?: number; classes?: Klass[]; kba?: { expected: number; top5: { ratio: number; p: number } } };
export const metaOf = (all: Record<string, unknown> | null, def: LayerDef, variant: Variant): Meta | undefined => {
  const entry = all?.[def.id] as Record<string, Meta> | Meta | undefined;
  if (!entry) return undefined;
  return def.variants.length > 1 ? (entry as Record<string, Meta>)[variant.key] : (entry as Meta);
};
export const withRange = (variant: Variant, meta?: Meta): Variant =>
  variant.range || meta?.vmin === undefined ? variant : { ...variant, range: [meta.vmin, meta.vmax!] };

export const CITATION_URL = 'https://openbiodiversity.ca/data/useful-layers-CITATION.txt';
export const allUrls = () => [CITATION_URL, ...LAYERS.flatMap((d) => d.variants.map((x) => x.url))];

// Attribution shipped with every download; public/data/useful-layers-CITATION.txt is citation(LAYERS), kept in sync by a test
export const citation = (defs: LayerDef[]) => [
  '10 useful layers for conservation in Canada, openbiodiversity.ca',
  'Quantitative Biodiversity Lab (Pollock Lab), McGill University. https://openbiodiversity.ca/#useful-layers',
  '',
  'When you use these layers, cite openbiodiversity.ca and the original source of each layer.',
  'Layers from third-party sources keep their own licence and citation terms.',
  '',
  ...defs.map((d) => `- ${d.name[0]}: ${d.source[0]}`),
  '',
].join('\n');

