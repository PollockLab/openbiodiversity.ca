import { TILER_TILES, TITILER_BASE, tilerFetch } from './sdmSource';

// The 10 useful layers in the lab's Arbutus bucket: map tiles come through titiler, area crops read the files straight from the bucket when its CORS rules list the site's origin, else through titiler
export const TEN_BASE = 'https://object-arbutus.alliancecan.ca/4903c6264e0c4191a74a54c93b6fe1d9:def-pollock-ten-layers/';

type Text = [string, string];
export type Variant = { key: string; name: Text; url: string; ver?: string; mb: number; range?: [number, number] };
export type Klass = { value: number; label: string; color: string };
export type LayerDef = {
  id: string; name: Text; desc: Text; kind: 'continuous' | 'classes';
  unit?: Text; variants: Variant[]; variantLabel?: Text; source: Text;
  // Class names and colours set here, for files layers.json doesn't describe
  classes?: Klass[];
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
// Sampling gaps, one status file per taxon group (Output/biodiversityinformationindex/coverage_10km_on_1km): 10 km hexagons on the 1 km grid
const GAP_TAXA: [string, Text, number][] = [
  ['all', ['All taxa', 'Tous les taxons'], 0.6], ['vertebrata', ['Vertebrates', 'Vertébrés'], 0.6], ['aves', ['Birds', 'Oiseaux'], 0.6], ['mammalia', ['Mammals', 'Mammifères'], 0.6],
  ['amphibia', ['Amphibians', 'Amphibiens'], 0.5], ['reptilia', ['Reptiles', 'Reptiles'], 0.4], ['plantae', ['Plants', 'Plantes'], 0.6],
  ['arthropoda', ['Arthropods', 'Arthropodes'], 0.6], ['fungi', ['Fungi', 'Champignons'], 0.5],
];
// The status files carry no colour table or names: the scarcer, the darker, as in the other gap maps
const GAP_STATUS: Klass[] = [
  { value: 1, label: 'Unsampled: no records', color: '#4b4759' }, { value: 2, label: 'Too few records (1-10)', color: '#a289a0' },
  { value: 3, label: 'Coverage estimated (11 or more records)', color: '#f8ecdf' },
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
    // KBA Canada's own terms (kbacanada.org/how-to-access-and-download-data): CC BY-NC-SA 4.0 and this citation, so the raster and outlines derived from it carry both
    source: ['KBA Canada. 2026. Key Biodiversity Areas of Canada (data of 21 August 2026). https://kbacanada.org. Licence CC BY-NC-SA 4.0: non-commercial use, share alike', 'KBA Canada. 2026. Zones clés pour la biodiversité du Canada (données du 21 août 2026). https://kbacanada.org. Licence CC BY-NC-SA 4.0 : usage non commercial, partage dans les mêmes conditions'],
    variants: [v('kba', ['KBA', 'ZCB'], '03_kba/KBACanada_raster_2026-08-21.tif', 15)] },
  { id: 'connectivity', kind: 'continuous', name: ['Connectivity', 'Connectivité'], unit: ['Current density, 300 m', 'Densité de courant, 300 m'],
    desc: ['Modelled current density: higher values mean more of the modelled movement across Canada flows through the cell.', 'Densité de courant modélisée : plus la valeur est élevée, plus le déplacement modélisé passe par la cellule.'],
    source: ["Pither R, O'Brien P, Brennan A, Hirsh-Pearson K, Bowman J. 2023. Predicting areas important for ecological connectivity throughout Canada. PLoS ONE 18(2): e0281980. https://doi.org/10.1371/journal.pone.0281980. Data: https://osf.io/z2qs3, CC BY 4.0. Clipped to Canada by the Pollock Lab", "Pither R, O'Brien P, Brennan A, Hirsh-Pearson K, Bowman J. 2023. Predicting areas important for ecological connectivity throughout Canada. PLoS ONE 18(2) : e0281980. https://doi.org/10.1371/journal.pone.0281980. Données : https://osf.io/z2qs3, CC BY 4.0. Découpé au Canada par le laboratoire Pollock"],
    // ver: the file was replaced under the same name (18 Dec 2026, clipped to Canada), so the tiler's cached tiles of the old one are left behind
    variants: [{ ...v('connectivity', ['Current density', 'Densité de courant'], '04_connectivity/connectivity_current_density_300m.tif', 515), ver: '2026-12-18' }] },
  { id: 'gaps', kind: 'classes', name: ['Sampling gaps', "Lacunes d'échantillonnage"], variantLabel: TAXON, classes: GAP_STATUS,
    desc: ['How completely each area’s species have been recorded, per 10 km hexagon on the 1 km grid: no records, too few records to estimate sample coverage, or coverage estimated. It shows what is known about biodiversity, not how much is there; records are opportunistic, so they follow roads, towns and popular sites.', 'Dans quelle mesure les espèces de chaque secteur ont été recensées, par hexagone de 10 km sur la grille de 1 km : aucune observation, trop peu d’observations pour estimer la couverture, ou couverture estimée. La couche montre ce que l’on sait de la biodiversité, pas son abondance ; les observations sont opportunistes et suivent les routes, les villes et les sites fréquentés.'],
    source: ['Pollock Lab, from occurrence records', 'Laboratoire Pollock, d’après des observations d’occurrence'],
    variants: GAP_TAXA.map(([k, n, mb]) => v(k, n, `05_biodiversity_knowledge_index/${k}_status.tif`, mb)) },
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
    source: ['Nature Conservancy of Canada (NCC) 2024, Canadian Human Footprint updated with the 2023 Annual Crop Inventory and the Canada Roads Merged dataset (1 km); Hirsh-Pearson et al. 2022 (300 m), https://doi.org/10.5683/SP2/EVKAVL, CC BY 4.0', 'Conservation de la nature Canada (CNC) 2024, empreinte humaine canadienne mise à jour avec l’Inventaire annuel des cultures 2023 et le jeu de données Canada Roads Merged (1 km); Hirsh-Pearson et al. 2022 (300 m), https://doi.org/10.5683/SP2/EVKAVL, CC BY 4.0'],
    // NCC's 1 km update first: the version the ten-layers paper uses. Ranges inline, as layers.json keeps one flat footprint stretch
    variants: [{ key: 'ncc', name: ['NCC 2024, 1 km', 'CNC 2024, 1 km'], url: 'https://openbiodiversity.ca/data/footprint/ncc_human_footprint_2024_1km.tif', mb: 16, range: [0, 17.24] },
      v('footprint', ['Hirsh-Pearson 2022, 300 m', 'Hirsh-Pearson 2022, 300 m'], '08_human_footprint/human_footprint_300m.tif', 148, [0, 13.5])] },
  { id: 'carbon', kind: 'continuous', name: ['Carbon', 'Carbone'], variantLabel: ['Pool', 'Réservoir'], unit: ['Carbon stock, kg/m²', 'Stock de carbone, kg/m²'],
    desc: ['Carbon stored in soil (to 1 m) and in forest biomass.', 'Carbone stocké dans le sol (jusqu’à 1 m) et dans la biomasse forestière.'],
    source: ['Sothe et al. 2022, https://doi.org/10.4121/c.5421810', 'Sothe et al. 2022, https://doi.org/10.4121/c.5421810'],
    variants: [v('soil', ['Soil, to 1 m', "Sol, jusqu'à 1 m"], '09_carbon/soil_carbon_300m.tif', 869, [6, 151]), v('forest', ['Forest biomass', 'Biomasse forestière'], '09_carbon/forest_carbon_300m.tif', 528, [0.76, 8.2])] },
  { id: 'tenure', kind: 'classes', name: ['Land tenure and protection', 'Tenure et protection'],
    desc: ['Who holds the land and whether it is protected.', 'Qui détient le territoire et s’il est protégé.'],
    source: ['Pollock Lab', 'Laboratoire Pollock'], variants: [v('tenure', ['Tenure', 'Tenure'], '10_land_tenure_protection/ten_layers_land_tenure_protection_v1.tif', 10)] },
];

// SDM explorer's project ramp (cream to plum to charcoal); a little more opaque than in the explorer so each layer holds against the basemap
export const RAMP = ['#f8ecdf', '#edd2be', '#dbb7b1', '#bf9fad', '#a289a0', '#84718a', '#675b72', '#4b4759', '#35363b'];
const ALPHA = [150, 170, 185, 200, 210, 220, 228, 235, 240];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

const cmap = (def: LayerDef, variant: Variant, classes?: Klass[]): string => {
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
  'Unsampled: no records': 'Non échantillonné : aucune observation', 'Too few records (1-10)': 'Trop peu d’observations (1 à 10)',
  'Coverage estimated (11 or more records)': 'Couverture estimée (11 observations ou plus)',
};
export const classLabel = (label: string, lang: 0 | 1) =>
  lang ? CLASS_FR[label] ?? label.replace(/^biodiversity (\d), climate (\d)$/, 'biodiversité $1, climat $2').replace(/^Ecoprovince /, 'Écoprovince ') : label;

// Per-layer metadata the render script wrote: class names and colours, the 2-98% stretch, the KBA readout
export type Meta = { vmin?: number; vmax?: number; classes?: Klass[]; kba?: { expected: number; top5: { ratio: number; p: number } } };
export const metaOf = (all: Record<string, unknown> | null, def: LayerDef, variant: Variant): Meta | undefined => {
  if (def.classes) return { classes: def.classes };
  const entry = all?.[def.id] as Record<string, Meta> | Meta | undefined;
  if (!entry) return undefined;
  return def.variants.length > 1 ? (entry as Record<string, Meta>)[variant.key] : (entry as Meta);
};
export const withRange = (variant: Variant, meta?: Meta): Variant =>
  variant.range || meta?.vmin === undefined ? variant : { ...variant, range: [meta.vmin, meta.vmax!] };

export const CITATION_URL = 'https://openbiodiversity.ca/data/useful-layers-CITATION.txt';
// A file on disk counts as complete only when the server states a length and it matches
export const sameSize = (onDisk: number, contentLength: string | null) => !!contentLength && onDisk === Number(contentLength);
export const allUrls = () => [CITATION_URL, ...LAYERS.flatMap((d) => d.variants.map((x) => x.url))];

// Concept DOI: resolves to the latest version of the Zenodo record of the lab's own layers
export const ZENODO_DOI = 'https://doi.org/10.5281/zenodo.25504080';
const ZENODO_LAYERS = ['endemism', 'richness', 'gaps', 'ecoregions', 'tenure'];

// Attribution shipped with every download; public/data/useful-layers-CITATION.txt is citation(LAYERS), kept in sync by a test
export const citation = (defs: LayerDef[]) => [
  '10 useful layers for conservation in Canada, openbiodiversity.ca',
  'Quantitative Biodiversity Lab (Pollock Lab), McGill University. https://openbiodiversity.ca/#useful-layers',
  '',
  'When you use these layers, cite openbiodiversity.ca and the original source of each layer.',
  ...defs.some((d) => ZENODO_LAYERS.includes(d.id)) ? [`The Pollock Lab layers (endemism, species richness, sampling gaps, data-driven ecoregions, land tenure and protection) are archived on Zenodo, CC BY 4.0. Cite them as: Eckert I, Horikawa M, Hull R, Obiar N, Pollock L, Rogy P, Suijker W, Wightman N. 2026. Useful layers for conservation in Canada (openbiodiversity.ca). Zenodo. ${ZENODO_DOI}`] : [],
  'Layers from third-party sources keep their own licence and citation terms.',
  '',
  ...defs.map((d) => `- ${d.name[0]}: ${d.source[0]}`),
  '',
].join('\n');

