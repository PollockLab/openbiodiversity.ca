import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import '../data/tilerProtocol';
import { Maximize2, Minimize2, Plus, Minus, House, Mountain } from 'lucide-react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getGreyStyle } from './BaseMap';
import { SUIT_RAMP, rangeOf, SdmPeriod, sdmCogUrl, sdmTileUrl, sdmPointUrl, sdmRangeUrl, sdmOccurrenceUrl } from '../data/sdmSource';
import { AGREEMENT_COLOURS, AGREEMENT_MODELS, BIVARIATE_AGREEMENT, BIVARIATE_CLEAR, BIVARIATE_COLOURS, BIVARIATE_SUITABILITY, agreementLabel, bivariateLabel, rgb } from '../data/sdmUncertainty';
import { useLanguage } from '../lib/LanguageContext';
import { CATEGORIES, Category, categoryAt, hex, ownThreshold, registerCategoryProtocol, SUITABLE, USES, shownKey, valuesAt, zonesOf, zonesTileUrl } from '../data/sdmCategories';
import SdmControls, { CAT_TIPS, checkbox } from './SdmControls';
import { OCC_BY, OCC_IN, OCC_OUT, OCC_RANGE_IN, OCC_RANGE_OUT, OccBy, OccBySelect, occColour, occPaint } from './SdmOccColour';
import { type YearLegendData, yearColorAtPosition } from '../data/sdmYearStretch';
import { ExpertLegend, ExpertToggles, addExpertLayers, rangeLinePaint, swatch, useExpertRanges } from './SdmExpertRanges';
import { ProtectedAreasLegend, ProtectedAreasToggle, addProtectedAreasLayer, useProtectedAreas } from './SdmProtectedAreas';
import { bindRecordPopups, nearestDot } from './sdmPopup';
import { UNSUITABLE_LABEL, ZONES, ZONE_GROUPS, ZONE_SETS, ZoneAreas, zoneAreas, ZoneSet, ZonesInfo, setFor, zoneCogUrl, zoneLabel, zoneTileUrl, zonesInfo } from '../data/sdmZones';
import { FLAT_ZOOM, GLOBE_OUT, MIN_ZOOM, globeMinZoom, labelControls } from './sdmLimits';
import { fetchCells, evidenceCells, evidenceKey, classifyNew, zoneShares, spanSet, Span, LAST_YEAR } from '../data/sdmTemporal';

const SRC = 'sdm-source';
const LAYER = 'sdm-layer';
// The SDM zones view's future zones, drawn over the present ones (LAYER) when its box is ticked
const ZFUT_SRC = 'sdm-zones-future-source';
const ZFUT = 'sdm-zones-future';
// The models are fit with a ~500 km buffer south of the US border; only Canada and the US are shown. Fill matches the basemap land; a sea-colored coastal band hides raster pixels past the Natural Earth coast.
const MASK = 'outside-ca-us-mask';
const RANGE = 'iucn-range';
const OCC = 'gbif-occurrences';
const OBS = 'gbif-by-year';
const NEW = 'new-records';
const CAT_LABELS: Record<Category, [string, string]> = {
  confirmed: ['Stronghold', 'Bastion'], 'in-range': ['Blind spot', 'Angle mort'], 'range-gap': ['Horizon, recorded', 'Horizon, avec mentions'], frontier: ['Horizon', 'Horizon'], 'climate-risk': ['Losing ground', 'En recul'], 'newly-suitable': ['Arrival zone', "Terre d'accueil"], 'climate-risk-recorded': ['Losing ground, recorded', 'En recul, avec mentions'], 'newly-suitable-recorded': ['Arrival zone, recorded', "Terre d'accueil, avec mentions"],
};
const UNSUITABLE = '#b9b0a0';
// Soft hillshade from AWS Terrain Tiles (Terrarium encoding) between the plain basemap and the model, so ranges read against real mountains and valleys
// Looks to compare for the proposal, picked with #sdm-explorer?look=: relief (default), 3d (tilted terrain) or classic (viridis, flat)
const LOOK = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('look');
const CLASSIC = LOOK === 'classic';
const RELIEF_OVER = 'relief-over';
// The CARTO basemap's borders are baked into its raster and disappear under the model, so national and state/province/territory lines are redrawn from vector tiles above it (OpenFreeMap, OpenMapTiles schema; maritime lines left out)
const BORDERS = 'admin-borders';
const BORDER_LINE = 'admin-lines';
export const addBorders = (map: maplibregl.Map) => {
  const attribution = '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a>';
  map.addSource(BORDERS, { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution });
  // Zoomed out the planet tiles weigh ~3.5 MB for these few lines, so below z5 they come from a 0.3 MB extract of the same tiles (scripts/borders_lowzoom.py)
  map.addSource(`${BORDERS}-low`, { type: 'geojson', data: `${import.meta.env.BASE_URL}data/borders-z3.geojson`, attribution });
  const low = { source: `${BORDERS}-low`, maxzoom: 5 }, high = { source: BORDERS, 'source-layer': 'boundary', minzoom: 5 };
  // National borders: a quiet grey over a soft white halo, which is all but invisible on the pale basemap and lets the line read over the model's
  // darker colours. Province and state lines: a light grey, about 3/4 as thick, that shows against the model's colours
  const national = ['==', ['get', 'admin_level'], 2] as maplibregl.ExpressionSpecification;
  const filter: maplibregl.FilterSpecification = ['all', ['in', ['get', 'admin_level'], ['literal', [2, 4]]], ['!=', ['get', 'maritime'], 1]];
  const layout: maplibregl.LineLayerSpecification['layout'] = { 'line-join': 'round', 'line-cap': 'round' };
  // Blur as wide as the halo, so it fades from the line out to fully transparent with no edge
  const haloWidth: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 2, ['case', national, 3.4, 2.8], 5, ['case', national, 4.4, 3.6], 9, ['case', national, 5.8, 4.8]];
  // Each pair keeps the low-zoom layer under the shared id, below its z5 twin, so layers inserted under these ids still go under both
  const halo: Omit<maplibregl.LineLayerSpecification, 'id' | 'source'> = { type: 'line', filter: ['all', national, ['!=', ['get', 'maritime'], 1]], layout, paint: { 'line-color': '#ffffff', 'line-width': haloWidth, 'line-opacity': 0.55, 'line-blur': haloWidth } };
  map.addLayer({ ...halo, ...low, id: `${BORDER_LINE}-halo` });
  map.addLayer({ ...halo, ...high, id: `${BORDER_LINE}-halo-z5` });
  const line: Omit<maplibregl.LineLayerSpecification, 'id' | 'source'> = { type: 'line', filter, layout, paint: { 'line-color': ['case', national, '#5b6170', '#d0d3d8'], 'line-width': ['interpolate', ['linear'], ['zoom'], 2, ['case', national, 0.8, 0.6], 5, ['case', national, 1.3, 1], 9, ['case', national, 2.2, 1.6]], 'line-opacity': ['case', national, 0.3, 0.85] } };
  map.addLayer({ ...line, ...low, id: BORDER_LINE });
  map.addLayer({ ...line, ...high, id: `${BORDER_LINE}-z5` });
};
const TERRAIN = { source: 'terrain', exaggeration: 1.6 };
// Steeper tilt only once zoomed in, so a continental view keeps its land in frame
// MapLibre renders worse when hillshade and terrain share one source, so each gets its own copy.
// The 3D mesh stops at z7 (the hillshade keeps full detail): few, large tiles load fast and stay cached as fallbacks, so no wall stands while a neighbour loads
const DEM: maplibregl.RasterDEMSourceSpecification = { type: 'raster-dem', tiles: ['land://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener noreferrer">AWS Terrain Tiles</a>' };
// Warms the terrain tiles under and around the camera's footprint, half a screen beyond each edge, at every zoom the tilted mesh draws (z5 fallback up to the near z7 detail).
// Sampled from screen points, not getBounds: a tilted view's bounds reach the horizon and would ask for hundreds of tiles, which queue behind S3's 6 connections and delay the ones on screen
const prefetchTerrain = (map: maplibregl.Map) => {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const top = Math.min(7, Math.floor(map.getZoom()) - 1);
  const urls = new Set<string>();
  for (const fy of [-0.5, 0, 0.5, 1, 1.5]) for (const fx of [-0.5, 0, 0.5, 1, 1.5]) {
    const { lng, lat } = map.unproject([fx * w, fy * h]);
    if (!Number.isFinite(lat) || Math.abs(lat) > 85) continue;
    for (let z = Math.min(5, top); z <= top; z++) {
      const n = 2 ** z, x = Math.floor((lng + 180) / 360 * n), y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n);
      if (y >= 0 && y < n) urls.add(`land://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${(x % n + n) % n}/${y}.png`);
    }
  }
  for (const url of urls) landTile(url).catch(() => {});
};
// Two MapLibre terrain defaults turn a fast pan into walls, so both are trimmed per terrain instance:
// - a tile whose elevation has not arrived is drawn at 0 m, standing its loaded neighbours up as cliffs. It is left undrawn instead, showing the frame's background as the flat map does, and rises in place once its elevation (or a coarser ancestor's) is in
// - each tile hangs a skirt a fifth of its width deep (about 15 km at z9) to hide cracks between zoom levels, and wherever a neighbour is not drawn yet that skirt shows as a streaked curtain. 500 m still covers the cracks
// Both hooks are MapLibre 5 internals; if they go away this is a no-op and the walls come back, nothing breaks
const SKIRT_M = 500;
const tidyTerrainEdges = (map: maplibregl.Map) => {
  const terrain = map.terrain;
  const tiles = terrain?.tileManager;
  if (!terrain || !tiles?.getRenderableTiles || !terrain.getMeshFrameDelta) return;
  const all = tiles.getRenderableTiles.bind(tiles), skirt = terrain.getMeshFrameDelta.bind(terrain);
  tiles.getRenderableTiles = () => all().filter((t) => tiles.getSourceTile(t.tileID, true)?.dem);
  terrain.getMeshFrameDelta = (zoom) => Math.min(SKIRT_M, skirt(zoom));
  // Imagery draped on the terrain (hillshade, basemap) has no coarse tile to fall back on for ground a fast pan uncovers, so that ground shows bare until the full-zoom tiles arrive.
  // Each raster source also requests and keeps the ancestors 2 and 4 levels up of what it shows (1/16 and 1/256 as many tiles), so new ground starts soft and sharpens, anywhere in the world
  for (const source of Object.values(map.style.tileManagers)) {
    const type = source.getSource().type;
    if (!source._updateRetainedTiles || source.usedForTerrain || (type !== 'raster' && type !== 'raster-dem') || (source as { _coarse?: true })._coarse) continue;
    (source as { _coarse?: true })._coarse = true;
    const retain = source._updateRetainedTiles.bind(source);
    source._updateRetainedTiles = (ids, zoom) => {
      const keys = new Set(ids.map((id) => id.key));
      const more = ids.flatMap((id) => [2, 4].map((up) => id.scaledTo(Math.max(source.getSource().minzoom, id.overscaledZ - up))))
        .filter((id) => !keys.has(id.key) && keys.add(id.key));
      return retain([...ids, ...more], zoom);
    };
  }
};
const pitchFor = (z: number) => Math.min(60, 25 + 6 * z);
// Flight mode flies low, so it gets its own finer elevation mesh (z11, ~50 m cells) rather than the z7 one the tilted map uses
const FLIGHT_DEM = 'flight-terrain';
// Cities in flight mode: OpenFreeMap's building footprints raised as plain grey blocks.
// The plane is a toy many times life size seen from kilometres away, so heights are stretched to read beside it.
// Buildings only come in z13+ tiles, and under the steep chase camera MapLibre picks ~z11 tiles near the plane, so the buildings get their own copy of
// the source that asks for tiles 3.5 zooms deeper and none below z13: the city from under the camera to just past the plane loads (~35 tiles), the
// distance stays bare. 4.5 reached the horizon but loaded ~135 tiles and more than doubled the draw time
const FLIGHT_BUILDINGS = 'flight-buildings';
const BUILDING_SOURCE: maplibregl.VectorSourceSpecification = { type: 'vector', url: 'https://tiles.openfreemap.org/planet', minzoom: 13 };
type TileZoom = (...a: number[]) => number;
const addBuildings = (map: maplibregl.Map) => {
  if (map.getLayer(FLIGHT_BUILDINGS)) return;
  map.addSource(FLIGHT_BUILDINGS, BUILDING_SOURCE);
  map.setSourceTileLodParams(9.314, 3, FLIGHT_BUILDINGS); // MapLibre's defaults, to get its tile zoom function onto the source
  const source = map.getSource(FLIGHT_BUILDINGS) as unknown as { calculateTileZoom: TileZoom };
  const tileZoom = source.calculateTileZoom;
  source.calculateTileZoom = (...a) => tileZoom(...a) + 3.5;
  map.addLayer(buildingsLayer);
  // A copy, with MapLibre's defaults spelled out: getLight hands back the live object, and properties left out of setLight are not reset
  savedLight = { anchor: 'viewport', position: [1.15, 210, 30], color: '#ffffff', intensity: 0.5, ...map.getLight() };
  map.setLight(BUILDING_LIGHT);
};
const removeBuildings = (map: maplibregl.Map) => {
  if (map.getLayer(FLIGHT_BUILDINGS)) map.removeLayer(FLIGHT_BUILDINGS);
  if (map.getSource(FLIGHT_BUILDINGS)) map.removeSource(FLIGHT_BUILDINGS);
  if (savedLight) map.setLight(savedLight);
  savedLight = null;
};
// The default light is fixed to the screen, so a building's shading changed every time the plane turned. This one is fixed to the map:
// a low afternoon sun from the south-west, so those walls are bright and the north and east sides fall into shade
const BUILDING_LIGHT: maplibregl.LightSpecification = { anchor: 'map', position: [1.15, 215, 55], color: '#fffaf3', intensity: 0.5 };
let savedLight: maplibregl.LightSpecification | null = null;
const BUILDING_STRETCH = 2;
const buildingsLayer: maplibregl.FillExtrusionLayerSpecification = {
  id: FLIGHT_BUILDINGS, type: 'fill-extrusion', source: FLIGHT_BUILDINGS, 'source-layer': 'building',
  filter: ['!=', ['get', 'hide_3d'], true],
  paint: {
    // Houses and low blocks in warm stone, towers in cooler grey
    'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#e2dfd9', 15, '#dcdad6', 45, '#cbced2', 120, '#b6bcc3'],
    'fill-extrusion-height': ['*', ['coalesce', ['get', 'render_height'], 8], BUILDING_STRETCH],
    'fill-extrusion-base': ['*', ['coalesce', ['get', 'render_min_height'], 0], BUILDING_STRETCH],
    // Fully opaque: see-through extrusions show the buildings behind them through the walls, which flickers as the camera moves
    'fill-extrusion-opacity': 1,
    'fill-extrusion-vertical-gradient': true,
  },
};
// Terrarium carries the sea floor; in 3D the coast then drops into a cliff and the model's edge pixels smear down it. Clamp below sea level to 0
// Processed tiles by URL, shared by both DEM sources and the prefetch, so ground scrolled into view is already decoded instead of a 100-250 ms S3 trip away
const landTiles = new Map<string, Promise<ArrayBuffer>>();
const landTile = (url: string) => {
  let tile = landTiles.get(url);
  if (!tile) {
    tile = clampSeaFloor(url);
    tile.catch(() => landTiles.delete(url));
    landTiles.set(url, tile);
    // shortcut: oldest-first eviction, not true LRU; fine at this size
    if (landTiles.size > 1500) landTiles.delete(landTiles.keys().next().value!);
  }
  return tile;
};
// MapLibre transfers the buffer to a worker, so each caller gets its own copy
maplibregl.addProtocol('land', async ({ url }) => ({ data: (await landTile(url)).slice(0) }));
const clampSeaFloor = async (url: string) => {
  const res = await fetch(url.replace('land://', 'https://'));
  if (!res.ok) throw new Error(`terrain tile ${res.status}`);
  const img = await createImageBitmap(await res.blob());
  const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, img.width, img.height);
  // Terrarium: metres = R * 256 + G + B / 256 - 32768, so R < 128 is below sea level; 128,0,0 is exactly 0 m
  for (let i = 0; i < px.data.length; i += 4) if (px.data[i] < 128) { px.data[i] = 128; px.data[i + 1] = 0; px.data[i + 2] = 0; }
  ctx.putImageData(px, 0, 0);
  return (await ctx.canvas.convertToBlob()).arrayBuffer();
};
export const withRelief = (style: ReturnType<typeof getGreyStyle>): maplibregl.StyleSpecification => ({
  ...style,
  projection: GLOBE_OUT,
  sources: { ...style.sources, relief: DEM, terrain: { ...DEM, maxzoom: 7 } },
  // Haze toward the horizon in the frame's own grey, so the far edge of loaded terrain dissolves instead of ending in a seam
  sky: { 'sky-color': '#e8eae8', 'horizon-color': '#f4f5f3', 'fog-color': '#eef0ee', 'fog-ground-blend': 0.35, 'horizon-fog-blend': 0.6, 'sky-horizon-blend': 0.6, 'atmosphere-blend': 0 },
  // In 3D a translucent raster shows the terrain's overlapping tiles and skirts as raised blocks and walls, so dim the basemap with an opaque fade to white instead (0.15 + 0.85 * colour = 85% opacity over white)
  layers: [...style.layers.map((l) => ({ ...l, paint: { 'raster-brightness-min': 0.15 } })), { id: 'relief', type: 'hillshade', source: 'relief', paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#5b5348', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#7d7468', 'hillshade-illumination-direction': 315 } }],
});
// Records outside the range are a branch of Frontier (Horizon), so it is listed under it, indented
// Grouped by family, the shade without records nearby first
const LEGEND_ROWS: Category[][] = [['in-range', 'confirmed'], ['frontier', 'range-gap'], ['climate-risk', 'climate-risk-recorded'], ['newly-suitable', 'newly-suitable-recorded']];
const RANGE_LINE = '#555c5b'; // darker than the first #747c7b so the outline reads over the suitability colours
// Dots take the colour of the zone they fall in
const ZONE_COLOR = ['match', ['get', 'category'], ...CATEGORIES.flatMap((c) => [c, hex(c)]), UNSUITABLE] as unknown as maplibregl.ExpressionSpecification;
// One thin stacked bar: how something (area, new cells) splits across the zones
type Parts = [string, string, number][];
const strip = (parts: Parts, sum: number) => sum > 0 && parts.map(([name, color, n]) => <span key={name} style={{ width: `${100 * n / sum}%`, background: color }} />);
// `whole`: the same split for the whole map, drawn as a thin strip under the bar so a zoomed-in view keeps its reference
const Bar = ({ label, parts, whole, wholeLabel }: { label: string; parts: Parts; whole?: Parts; wholeLabel?: string }) => {
  const total = (v: Parts) => v.reduce((a, p) => a + p[2], 0), sum = total(parts);
  const say = (v: Parts) => v.filter((p) => p[2]).map((p) => `${p[0]} ${Math.round(100 * p[2] / total(v))}%`).join(', ');
  const text = whole ? `${say(parts) || '–'} | ${wholeLabel}: ${say(whole)}` : say(parts);
  return (
    <div className="mt-1 text-xs pointer-events-auto" title={text}>
      <div className="text-gray-600">{label}</div>
      <div className="flex h-2 rounded-sm overflow-hidden bg-gray-100" role="img" aria-label={`${label}: ${text}`}>
        {strip(parts, sum)}
      </div>
      {whole && <div className="flex h-1 mt-px rounded-sm overflow-hidden bg-gray-100 opacity-70" aria-hidden>{strip(whole, total(whole))}</div>}
    </div>
  );
};
// The flight button: a high-wing bush plane seen from above, nose up (long straight wing, nose prop, tailplane)
const Cessna = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <rect x="8.9" y="2.3" width="6.2" height="1" rx="0.5" />
    <path d="M12 3c1.15 0 1.85.9 1.85 2.2V11l-1.05 9.3h-1.6L10.15 11V5.2C10.15 3.9 10.85 3 12 3z" />
    <path d="M1.4 7h21.2c.35 0 .6.25.6.6v2.9c0 .35-.25.6-.6.6H1.4a.6.6 0 0 1-.6-.6V7.6c0-.35.25-.6.6-.6z" />
    <path d="M8.6 18.2 9.4 17h5.2l.8 1.2v1.3c0 .3-.2.5-.5.5H9.1c-.3 0-.5-.2-.5-.5z" />
  </svg>
);
const sciName = (slug: string) => slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
export type View = 'suitability' | 'categories' | 'future' | 'connectivity' | 'uncertainty' | 'zones';
// The raster each view draws and queries; the zones compose their own tiles from two periods
const PERIOD: Record<View, SdmPeriod> = { suitability: 'current', categories: 'current', future: '2100-clipped', connectivity: '2100-connectivity', uncertainty: 'uncertainty', zones: 'current' };
// The uncertainty view draws model agreement, or the suitability x agreement layer when the bivariate box is ticked
const periodOf = (view: View, biv: boolean): SdmPeriod => (view === 'uncertainty' && biv ? 'bivariate' : PERIOD[view]);
// Adds each record's present-day suitability as `map_value`, once per loaded set of records
async function addMapValues(map: maplibregl.Map, slug: string) {
  const src = map.getSource(OCC) as maplibregl.GeoJSONSource | undefined;
  const fc = (await src?.getData()) as GeoJSON.FeatureCollection<GeoJSON.Point> | undefined;
  if (!src || !fc?.features.length || fc.features.some((f) => f.properties?.map_value !== undefined)) return;
  const vals = await valuesAt(sdmCogUrl(slug, 'current'), fc.features.map((f) => f.geometry.coordinates as [number, number]));
  if (map.getSource(OCC) !== src) return;
  src.setData({ ...fc, features: fc.features.map((f, k) => ({ ...f, properties: { ...f.properties, map_value: vals[k] ?? null } })) });
}
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
type Box = [number, number, number, number];
// A map position in the link, as zoom/lat/lng
export const parseAt = (at: string | null) => {
  const m = /^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(at ?? '');
  if (!m) return null;
  const [zoom, lat, lng] = m.slice(1).map(Number);
  // A whole-globe view on a phone sits below zoom 0
  return zoom >= MIN_ZOOM && zoom <= 22 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { center: [lng, lat] as [number, number], zoom } : null;
};
// Shared COG coverage reaches 6 degrees north; include Mexico in both raster tiles and range fitting.
const DATA_BOUNDS: Box = [-180, 6, -52.6, 83.2];
const FULL_VIEW = { center: [-96, 58] as [number, number], zoom: 2.6 };
type OccWorkerResult = { points: Blob; yearLegend: YearLegendData | null };
// Box around the range, widened by half its size on each side so a shift by 2100 stays in view, and clamped to the rasters
const rangeBounds = (fc: GeoJSON.FeatureCollection): Box | null => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c: any) => {
    if (typeof c[0] !== 'number') return c.forEach(walk);
    // Eastern longitudes are the Aleutians past the antimeridian; keep them west of Alaska, not a map-width away
    const x = c[0] > 0 ? c[0] - 360 : c[0];
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], c[1]);
  };
  fc.features.forEach((f) => walk((f.geometry as any).coordinates));
  const dx = (b[2] - b[0]) / 2, dy = (b[3] - b[1]) / 2;
  const box: Box = [Math.max(b[0] - dx, DATA_BOUNDS[0]), Math.max(b[1] - dy, DATA_BOUNDS[1]), Math.min(b[2] + dx, DATA_BOUNDS[2]), Math.min(b[3] + dy, DATA_BOUNDS[3])];
  return box[0] < box[2] && box[1] < box[3] ? box : null;
};
// Keep in sync with the sidebar widths in SdmSidebar (w-72, sm:w-[310px], md:w-[350px])
const sidebarWidth = () => (window.innerWidth >= 768 ? 350 : window.innerWidth >= 640 ? 310 : 288);
// Map padding for the open sidebar. On a phone the sidebar covers almost all of the map, so the view is laid out as if it were closed
const sidebarPadding = (open: boolean, mapWidth: number) => ({ left: open && mapWidth - sidebarWidth() >= 320 ? sidebarWidth() : 0, top: 0, right: 0, bottom: 0 });
// Left offset of the overlay controls so they clear the open sidebar
const LEFT_OPEN = 'left-3 sm:left-[322px] md:left-[362px]';
const LEFT_CLOSED = 'left-16 sm:left-14';

interface SdmMapProps {
  slug?: string;
  showOcc: boolean;
  onToggleOcc: () => void;
  occBy: OccBy;
  onOccBy: (b: OccBy) => void;
  // GBIF records by year: the dated GBIF cells in the timeline's span (and, in categories, the new records)
  showObs: boolean;
  // Zones view: the GBIF evidence period in inclusive years
  view: View;
  onViewChange: (v: View) => void;
  span: Span;
  onSpanChange: (s: Span) => void;
  // Position the user chose, zoom/lat/lng; while it is set the map does not zoom to the species
  at: string | null;
  pin?: [number, number] | null;
  onMoved: (at: string) => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  isSidebarOpen: boolean;
  // Uncertainty view only: show the suitability x agreement layer in place of model agreement
  biv: boolean;
  onToggleBiv: () => void;
  // SDM zones view only: draw the 2071-2100 zones over the present ones
  zfut: boolean;
  onToggleZfut: () => void;
  // SDM zones view only: which cut-off's zones to draw
  zthr: ZoneSet;
  onZthr: (s: ZoneSet) => void;
}

export default function SdmMap({ slug, showOcc, onToggleOcc, occBy, onOccBy, showObs, view, onViewChange, span, onSpanChange, at, pin = null, onMoved, isExpanded, onToggleExpand, isSidebarOpen, biv, onToggleBiv, zfut, onToggleZfut, zthr, onZthr }: SdmMapProps) {
  const { lang } = useLanguage();
  const [from, to] = span;
  const spanKey = spanSet(span);
  // A popup describes the species, view, years and language it was opened in: close it when any of them changes
  const closePopups = useRef(() => {});
  useEffect(() => closePopups.current(), [slug, view, spanKey, lang, biv, zfut, zthr]);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pinKey = pin ? `${pin[0]},${pin[1]}` : '';
  const [occBusy, setOccBusy] = useState(false);
  const [occErr, setOccErr] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [yearLegend, setYearLegend] = useState<YearLegendData | null>(null);
  const occByRef = useRef(occBy);
  const [showGap, setShowGap] = useState(true);
  const [showEbar, setShowEbar] = useState(true);
  const [showPa, setShowPa] = useState(false);
  // 3D buildings in flight mode, off until switched on in the layers panel while flying; nothing is downloaded for them while off
  const [showBuildings, setShowBuildings] = useState(false);
  // Every expert range the species has is shown again whenever another species is picked
  useEffect(() => { setShowGap(true); setShowEbar(true); }, [slug]);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [tilted, setTilted] = useState(LOOK === '3d');
  // Flight mode (sdmFlight.ts, loaded on first use): drag the plane button onto the map, or click it to take off from the middle of the view
  const [flying, setFlying] = useState(false);
  const flyingRef = useRef(false);
  const stopFlight = useRef<((instant?: boolean) => void) | null>(null);
  const [planeDrag, setPlaneDrag] = useState<{ x0: number; y0: number; x: number; y: number; moved: boolean } | null>(null);
  const compassRef = useRef<HTMLDivElement>(null);
  // Sections open by default, sized from the map box (not the window, the map is embedded): a narrow map gets a collapsed bottom sheet, a short one only the legend
  const [open, setOpen] = useState<{ layers: boolean; legend: boolean } | null>(null);
  const [zoneStats, setZoneStats] = useState<{ thr: number; own: boolean | null; cells: Awaited<ReturnType<typeof fetchCells>>; features: GeoJSON.Feature[] } | null>(null);
  // The legend bars describe what is on screen: the map's bounds [west, south, east, north] after each move
  const [box, setBox] = useState<number[] | null>(null);
  const [tipOf, setTipOf] = useState<Category | null>(null);
  const [use, setUse] = useState(USES[0]);
  const shown = shownKey(use.zones);
  const [inView, setInView] = useState<{ area: number[]; whole: number[]; share: number } | null>(null);
  const slugRef = useRef(slug);
  const rangeName = rangeOf(slug)[lang === 'EN' ? 1 : 2];
  const langRef = useRef(lang);
  slugRef.current = slug;
  const zoneRef = useRef<Span | null>(null);
  zoneRef.current = view === 'categories' ? span : null;
  const viewRef = useRef(view);
  viewRef.current = view;
  const bivRef = useRef(biv);
  bivRef.current = biv;
  const zfutRef = useRef(zfut);
  zfutRef.current = zfut;
  // The species' zone cut-offs from its metadata: undefined while loading, null when it has no zones
  const [zinfo, setZinfo] = useState<ZonesInfo | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setZinfo(undefined);
    if (slug) zonesInfo(slug).then((z) => { if (live) setZinfo(z); });
    return () => { live = false; };
  }, [slug]);
  const zonesOk = zinfo === undefined ? null : !!zinfo;
  // The cut-off drawn: the one picked, unless this species lacks it
  const zset = setFor(zinfo ?? null, zthr);
  const zsetRef = useRef(zset);
  zsetRef.current = zset;
  // Zone areas with the future zones drawn over the present ones, for the legend; the present ones alone come straight from the metadata
  const [zcombined, setZcombined] = useState<ZoneAreas | null>(null);
  useEffect(() => {
    let live = true;
    setZcombined(null);
    if (slug && zinfo && zfut && view === 'zones') zoneAreas(slug, zset, zinfo).then((a) => { if (live) setZcombined(a); });
    return () => { live = false; };
  }, [slug, zinfo, zset, zfut, view]);
  langRef.current = lang;
  const atRef = useRef(at);
  const rangeBox = useRef<ReturnType<typeof rangeBounds>>(null); // the species range extent, for the reset button
  const onMovedRef = useRef(onMoved);
  atRef.current = at;
  onMovedRef.current = onMoved;
  const showObsRef = useRef(showObs);
  showObsRef.current = showObs;
  const popupRef = useRef({ slug, span, lang });
  popupRef.current = { slug, span, lang };
  const sidebarRef = useRef(isSidebarOpen);
  sidebarRef.current = isSidebarOpen;

  useEffect(() => {
    if (!containerRef.current) return;
    registerCategoryProtocol();
    const isRetina = window.devicePixelRatio >= 2;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: CLASSIC ? { ...getGreyStyle(isRetina), projection: { type: 'mercator' } } : withRelief(getGreyStyle(isRetina)),
      ...(parseAt(atRef.current) ?? FULL_VIEW),
      minZoom: MIN_ZOOM,
      attributionControl: false,
      // Smooths the edges of the flight mode's buildings and plane, which otherwise crawl and shimmer as the camera moves
      canvasContextAttributes: { antialias: true },
    });
    mapRef.current = map;
    // The globe turns freely; zooming out stops once all of it is in view, in the part of the map the sidebar leaves free. Flight mode is not held
    map.setTransformConstrain((c, z) => {
      const t = map.transform, p = t.padding;
      return t.defaultConstrain(c, flyingRef.current ? z : Math.max(z, globeMinZoom(t.width - p.left - p.right, t.height - p.top - p.bottom, c.lat)));
    });
    map.setPadding(sidebarPadding(sidebarRef.current, containerRef.current.clientWidth));
    // A tile server outage otherwise leaves a blank globe with no explanation
    const isModel = (id?: string) => id === SRC || id === ZFUT_SRC;
    // A 404 is a tile outside the raster, not an outage
    map.on('error', (e) => { const x = e as { sourceId?: string; error?: { status?: number } }; if (isModel(x.sourceId) && x.error?.status !== 404) setTilesFailed(true); });
    map.on('sourcedata', (e) => { if (e.tile && isModel(e.sourceId)) setTilesFailed(false); });
    // Not 'load': that waits for every relief and basemap tile, which held the model and records back by seconds
    map.once('style.load', () => {
      // Shadows only, above the model, so the terrain still reads through its darkest cells
      if (!CLASSIC) map.addLayer({ id: RELIEF_OVER, type: 'hillshade', source: 'relief', paint: { 'hillshade-exaggeration': 0.5, 'hillshade-shadow-color': 'rgba(30, 20, 40, 0.45)', 'hillshade-highlight-color': 'rgba(255, 255, 255, 0.12)', 'hillshade-accent-color': 'rgba(30, 20, 40, 0.2)', 'hillshade-illumination-direction': 315 } });
      addBorders(map);
      if (LOOK === '3d') map.easeTo({ pitch: pitchFor(map.getZoom()), duration: 0 });
      // Built-in compass: drag it to rotate or tilt, click to face north and flatten. Hosted in our button column, not a map corner
      const compass = new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true }).onAdd(map);
      compassRef.current?.appendChild(compass);
      labelControls(compassRef.current, langRef.current);
      map.once('remove', () => compass.remove());
      // Terrain follows the tilt however it was reached (button, compass, ctrl-drag), so a flat map stays light.
      // Below z4 relief is invisible and terrain only adds skirt walls at the world's edge, so it stays off there
      // Unloaded terrain tiles sit at 0 m, so loaded neighbours stand up as walls: start flat and raise the relief once the first tiles are in
      // Eased over 700 ms on the live mesh rather than a jump, so the relief grows out of the flat map
      const raise = () => { const t0 = performance.now(); const step = (now: number) => { const terrain = map.terrain; if (!terrain) return; const k = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, (now - t0) / 700); terrain.exaggeration = TERRAIN.exaggeration * (1 - (1 - k) ** 3); map.triggerRepaint(); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); };
      const syncTerrain = () => { if (flyingRef.current) return; const t = map.getPitch() > 5; setTilted(t); const on = !CLASSIC && t && map.getZoom() >= 4; if (!!map.getTerrain() === on) return; map.off('idle', raise); map.setTerrain(on ? { ...TERRAIN, exaggeration: 0 } : null); if (on) { tidyTerrainEdges(map); prefetchTerrain(map); map.once('idle', raise); } };
      map.on('pitchend', syncTerrain);
      // During the drag, not after it: ground the camera backs onto needs its DEM before it is drawn. Cached tiles make repeats free
      let lastPrefetch = 0;
      map.on('move', () => { const now = performance.now(); if (map.getTerrain() && !flyingRef.current && now - lastPrefetch > 150) { lastPrefetch = now; prefetchTerrain(map); } });
      map.on('zoomend', syncTerrain);
      syncTerrain();
      map.addSource(RANGE, { type: 'geojson', data: EMPTY });
      map.addLayer({ id: RANGE, type: 'line', source: RANGE, paint: rangeLinePaint(RANGE_LINE) });
      addExpertLayers(map);
      addProtectedAreasLayer(map);
      // Sea-coloured band off the Mexican coast that hides raster pixels leaking past the coastline; records sit on top and are filtered instead, since the band would cut circles in half
      map.addSource(MASK, { type: 'geojson', data: `${import.meta.env.BASE_URL}outside-ca-us.geojson` });
      map.addLayer({ id: MASK, type: 'fill', source: MASK, paint: { 'fill-color': '#d2d7d9' } });
      map.addSource(OCC, { type: 'geojson', data: EMPTY });
      map.addSource(NEW, { type: 'geojson', data: EMPTY });
      map.addSource(OBS, { type: 'geojson', data: EMPTY });
      map.addLayer({ id: NEW, type: 'circle', source: NEW, layout: { visibility: showObsRef.current ? 'visible' : 'none' }, paint: {
        // Records below the suitability threshold are hollow grey rings: kept visible as model misses, but recessive
        'circle-radius': ['case', ['==', ['get', 'category'], 'unsuitable'], 2, ['get', 'discovery'], 4.5, 3],
        'circle-color': ZONE_COLOR,
        'circle-opacity': ['case', ['==', ['get', 'category'], 'unsuitable'], 0, 1],
        'circle-stroke-color': ['case', ['==', ['get', 'category'], 'unsuitable'], '#6b7280', ['get', 'discovery'], '#111827', '#ffffff'],
        'circle-stroke-width': ['case', ['==', ['get', 'category'], 'unsuitable'], 1, ['get', 'discovery'], 1.5, 0.8] } });
      map.addLayer({ id: OCC, type: 'circle', source: OCC, paint: { 'circle-radius': ['case', ['has', 'evidence'], 2, 2.5], 'circle-color': OCC_BY.range.paint, 'circle-stroke-color': '#374151', 'circle-stroke-width': 0.5, 'circle-stroke-opacity': ['case', ['has', 'evidence'], 0.35, 1] } });
      // Baseline records shrink at country scale so the zones under them stay readable
      map.addLayer({ id: OBS, type: 'circle', source: OBS, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 1.2, 7, 2.5], 'circle-color': ['case', ['has', 'test'], '#fde68a', ['has', 'category'], ZONE_COLOR, OCC_IN], 'circle-stroke-color': ['case', ['has', 'category'], '#ffffff', '#374151'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 0.3, 7, ['case', ['has', 'category'], 0.8, 0.5]] } });
      map.moveLayer(OBS, NEW); // dated records under the new ones
    });

    // Only moves the user made go in the link, not the fit to a species, a resize or the sidebar
    const moved = () => {
      const c = map.getCenter();
      onMovedRef.current(`${map.getZoom().toFixed(1)}/${c.lat.toFixed(3)}/${c.lng.toFixed(3)}`);
    };
    map.on('moveend', (e: any) => { if (e.originalEvent || e.user) moved(); });
    map.on('moveend', () => { if (!flyingRef.current) setBox(map.getBounds().toArray().flat()); });
    // A shift-drag box zoom ends with a moveend that does not carry the user's event
    map.on('boxzoomend', moved);

    // Clicking a GBIF dot opens its records instead (sdmPopup)
    const unbind = bindRecordPopups(map, { new: NEW, evidence: OBS, test: OBS, training: OCC }, () => {
      const { slug: s, span: sp, lang: l } = popupRef.current;
      return { slug: s, sci: sciName(s ?? ''), fr: l === 'FR', span: sp, label: (c) => CAT_LABELS[c as Category]?.[l === 'EN' ? 0 : 1] ?? c };
    });
    let spot: maplibregl.Popup | null = null;
    closePopups.current = () => { unbind(); spot?.remove(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') spot?.remove(); };
    window.addEventListener('keydown', esc);
    map.on('click', async (e) => {
      const s = slugRef.current;
      if (!s || nearestDot(map, e.point, [NEW, OBS, OCC])) return;
      const fr = langRef.current === 'FR';
      let text = fr ? 'Aucune prédiction' : 'No prediction', tip = '', colour = '';
      const zoneSpan = zoneRef.current;
      if (zoneSpan) {
        // The zones compare two periods, so name the zone instead of one period's suitability
        const c = await categoryAt(s, e.lngLat.lng, e.lngLat.lat, evidenceKey(s, await fetchCells(sciName(s)).catch(() => []), zoneSpan), 7).catch(() => undefined); // z7: the pixels the map draws
        text = c ? CAT_LABELS[c][fr ? 1 : 0] : c === undefined ? (fr ? 'Aucune prédiction ici' : 'No prediction here') : fr ? "Hors d'atteinte : non favorable aux deux périodes" : 'Out of reach: unsuitable in both periods';
        if (c) { tip = CAT_TIPS[c][fr ? 1 : 0]; colour = hex(c); }
      } else if (viewRef.current === 'zones') {
        if (!map.queryRenderedFeatures(e.point, { layers: [MASK] }).length && await zonesInfo(s)) try {
          // A future zone, where one is drawn, covers the present one under it
          const at = async (p: 'present' | 'future') => { const r = await fetch(sdmPointUrl(zoneCogUrl(s, p, zsetRef.current), e.lngLat.lng, e.lngLat.lat)); return r.ok ? (await r.json()).values?.[0] : undefined; };
          const v = (zfutRef.current ? await at('future') : null) ?? await at('present');
          if (v !== undefined) ({ label: text, colour } = zoneLabel(v, fr ? 'FR' : 'EN'));
        } catch { /* network failure: keep "No prediction" */ }
      } else if (!map.queryRenderedFeatures(e.point, { layers: [MASK] }).length) try {
        const period = periodOf(viewRef.current, bivRef.current);
        const res = await fetch(sdmPointUrl(sdmCogUrl(s, period), e.lngLat.lng, e.lngLat.lat));
        if (res.ok) {
          const v = (await res.json()).values?.[0];
          if (period === 'bivariate' && typeof v === 'number') text = bivariateLabel(v, fr ? 'FR' : 'EN') ?? text;
          else if (period === 'uncertainty' && typeof v === 'number') text = agreementLabel(v, fr ? 'FR' : 'EN') ?? text;
          else if (typeof v === 'number' && v >= 0 && v <= 99) text = `${fr ? 'Convenance' : 'Suitability'}: ${v}%`;
        } // non-ok (e.g. outside dataset bounds) falls through to "No prediction"
      } catch { /* network failure: keep "No prediction" */ }
      if (mapRef.current !== map || slugRef.current !== s) return;
      // One small card at a time; it closes on its button, on Escape, on a click elsewhere and when the map moves
      const card = document.createElement('div');
      const head = card.appendChild(document.createElement('strong'));
      if (colour) head.appendChild(Object.assign(document.createElement('i'), { style: `display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${colour}` }));
      head.append(text);
      if (tip) card.appendChild(document.createElement('div')).textContent = tip;
      spot?.remove();
      spot = new maplibregl.Popup({ closeOnMove: true, className: 'sdm-spot', maxWidth: '240px' }).setLngLat(e.lngLat).setDOMContent(card).addTo(map);
    });

    return () => { window.removeEventListener('keydown', esc); unbind(); stopFlight.current?.(true); map.remove(); mapRef.current = null; };
  }, []);

  // Observation pin carried from What to ID (&pt=lat,lon): matches its record dot and keeps 1 km click inspection active underneath
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pin) return;
    const dot = document.createElement('div');
    dot.setAttribute('aria-hidden', 'true');
    dot.style.cssText = 'width:14px;height:14px;border-radius:9999px;background:#111;border:2.5px solid #fff;box-shadow:0 0 0 1.5px rgba(17,17,17,.35),0 2px 6px rgba(0,0,0,.3);pointer-events:none';
    const marker = new maplibregl.Marker({ element: dot, anchor: 'center' }).setLngLat(pin).addTo(map);
    return () => { marker.remove(); };
  }, [pinKey]);

  // MapLibre labels its canvas "Map" in English only
  useEffect(() => { mapRef.current?.getCanvas().setAttribute('aria-label', lang === 'EN' ? 'Map' : 'Carte'); }, [lang]);
  // Licence lives in the map's attribution box so it never overlaps it on a phone
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const licence = '<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener noreferrer license">CC BY-NC 4.0</a>';
    const ctrl = new maplibregl.AttributionControl({ compact: true, customAttribution: (lang === 'EN' ? 'Models: Pollock Lab, ' : 'Modèles : Laboratoire Pollock, ') + licence + ' | EBAR © NatureServe Canada 2026 (CC BY 4.0) | USGS Gap Analysis Project 2018, <a href="https://doi.org/10.5066/F7D21WSG" target="_blank" rel="noopener noreferrer">doi:10.5066/F7D21WSG</a>' });
    map.addControl(ctrl);
    const attrib = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    attrib?.classList.remove('maplibregl-compact-show');
    attrib?.removeAttribute('open');
    labelControls(map.getContainer(), lang);
    labelControls(compassRef.current, lang);
    // On unmount the map teardown above runs first and nulls mapRef
    return () => { if (mapRef.current) map.removeControl(ctrl); };
  }, [lang]);

  // Resize with the container (expand mode) and re-center in the space the sidebar leaves free
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      mapRef.current?.resize();
      mapRef.current?.setPadding(sidebarPadding(sidebarRef.current, el.clientWidth));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    mapRef.current?.easeTo({ padding: sidebarPadding(isSidebarOpen, containerRef.current?.clientWidth ?? 0), duration: 350 });
  }, [isSidebarOpen]);

  // Swap the raster when the species changes, without re-creating the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let live = true;
    const apply = async () => {
      if (map.getLayer(ZFUT)) map.removeLayer(ZFUT);
      if (map.getSource(ZFUT_SRC)) map.removeSource(ZFUT_SRC);
      if (map.getLayer(LAYER)) map.removeLayer(LAYER);
      if (map.getSource(SRC)) map.removeSource(SRC);
      if (!slug) return;
      if (view === 'zones') {
        // Species without zone files draw nothing; the map says so
        const info = await zonesInfo(slug);
        if (!info || !live || map.getSource(SRC)) return;
        const set = setFor(info, zthr);
        const below = map.getLayer(RELIEF_OVER) ? RELIEF_OVER : map.getLayer(BORDER_LINE) ? BORDER_LINE : map.getLayer(RANGE) ? RANGE : undefined;
        // Classes: no resampling blends two zones into a colour that is neither
        const paint: maplibregl.RasterLayerSpecification['paint'] = { 'raster-opacity': 0.9, 'raster-resampling': 'nearest' };
        map.addSource(SRC, { type: 'raster', tiles: [zoneTileUrl(slug, 'present', set)], tileSize: 256, bounds: DATA_BOUNDS, maxzoom: 12 });
        map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint }, below);
        if (zfut) {
          map.addSource(ZFUT_SRC, { type: 'raster', tiles: [zoneTileUrl(slug, 'future', set)], tileSize: 256, bounds: DATA_BOUNDS, maxzoom: 12 });
          map.addLayer({ id: ZFUT, type: 'raster', source: ZFUT_SRC, paint }, below);
        }
        return;
      }
      const cats = view === 'categories';
      // Precomputed zones (scripts/sdm-zones.py) come straight from titiler; without them they are composed here from the records
      const pre = cats && await zonesOf(slug, spanKey);
      // Zones still draw when GBIF is down: without records nothing is Confirmed
      if (cats && !pre) evidenceKey(slug, await fetchCells(sciName(slug)).catch(() => []), span);
      if (!live || map.getSource(SRC)) return;
      // Category tiles are composed client-side from two COGs, so cap their zoom (512 px z7 ≈ 600 m pixels at 45°N) and let MapLibre overzoom
      map.addSource(SRC, { type: 'raster', tiles: [pre ? zonesTileUrl(slug, spanKey, shown) : cats ? `sdmcat://${slug}/${spanKey}/${shown}/{z}/{x}/{y}` : sdmTileUrl(slug, periodOf(view, biv), CLASSIC)], tileSize: cats ? 512 : 256, bounds: DATA_BOUNDS, maxzoom: cats ? 7 : 12 });
      // The suitability ramp carries its own alpha; past its 1 km cells it also fades so the basemap shows when zoomed in
      map.addLayer({ id: LAYER, type: 'raster', source: SRC, paint: { 'raster-opacity': view === 'uncertainty' ? 0.85 : CLASSIC ? (cats ? 0.75 : 0.85) : cats ? 0.85 : ['interpolate', ['linear'], ['zoom'], 6, 1, 9, 0.55], 'raster-resampling': cats || view === 'uncertainty' ? 'nearest' : 'linear' } }, map.getLayer(RELIEF_OVER) ? RELIEF_OVER : map.getLayer(BORDER_LINE) ? BORDER_LINE : map.getLayer(RANGE) ? RANGE : undefined);
    };
    if (map.getSource(RANGE)) apply(); else map.once('style.load', apply); // not isStyleLoaded(): it is false while any tile loads, and 'style.load' fires once
    return () => { live = false; map.off('style.load', apply); };
  }, [slug, view, spanKey, shown, biv, zfut, zthr]);

  // Records added after the evidence period, coloured by the zone they land in, and the zone shares for the legend bars
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let live = true;
    const apply = async () => {
      const src = map.getSource(NEW) as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData(EMPTY);
      setZoneStats(null);
      if (!slug || view !== 'categories') return;
      const cells = await fetchCells(sciName(slug)).catch(() => []);
      const fresh = span[1] < LAST_YEAR ? await classifyNew(slug, cells, span, [span[1] + 1, LAST_YEAR]) : undefined;
      if (!live || mapRef.current !== map) return;
      src.setData({ type: 'FeatureCollection', features: fresh?.features ?? [] });
      const own = await ownThreshold(slug);
      // The file did not load: precomputed zones stay on the map, so the legend states the cutoff they were built at
      const kept = own === null ? await zonesOf(slug, spanKey) : null;
      if (live) setZoneStats({ thr: own ?? kept?.threshold ?? SUITABLE, own: own === null ? null : own !== undefined, cells, features: fresh?.features ?? [] });
    };
    if (map.getSource(NEW)) apply().catch((e) => console.warn('New GBIF records unavailable', e)); else map.once('style.load', apply);
    return () => { live = false; map.off('style.load', apply); };
  }, [slug, view, spanKey]);
  useEffect(() => {
    setInView(null);
    if (!zoneStats || !slug) return;
    let live = true;
    zoneShares(slug, zoneStats.cells, span, box).then((v) => { if (live) setInView(v); }).catch(() => {});
    return () => { live = false; };
  }, [zoneStats, box]);

  // IUCN outline is period-independent: reload on species change only. The map zooms to it here and nowhere else, so the view holds still when the period, clip or records change. A position the user chose (at) is kept instead
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const src = map.getSource(RANGE) as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData(EMPTY);
      rangeBox.current = null;
      if (!slug) return;
      const current = () => mapRef.current === map && slugRef.current === slug;
      // flatgeobuf + proj4 load lazily so they stay out of the main bundle
      import('../data/sdmRange').then((m) => m.fetchLaeaFgb(sdmRangeUrl(slug))).then((fc) => {
        if (!current()) return;
        src.setData(fc);
        const box = rangeBox.current = rangeBounds(fc);
        if (atRef.current) return;
        if (box) map.fitBounds(box, { maxZoom: 7 }); else map.easeTo(FULL_VIEW);
      }).catch((e) => { console.warn('IUCN range unavailable', e); if (current() && !atRef.current) map.easeTo(FULL_VIEW); });
    };
    if (map.getSource(RANGE)) apply(); else map.once('style.load', apply);
    return () => { map.off('style.load', apply); };
  }, [slug]);

  const { entry } = useExpertRanges(mapRef, slug, showGap, showEbar);
  const paBusy = useProtectedAreas(mapRef, showPa);

  // The model's training records load only while the toggle is on
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // A worker per load: leaving the species or the toggle stops the download and frees the records
    let worker: Worker | undefined;
    let blobUrl = '';
    let live = true;
    const src = () => map.getSource(OCC) as maplibregl.GeoJSONSource | undefined;
    src()?.setData(EMPTY);
    setYearLegend(null);
    if (!slug || !showOcc) return;
    // Download in parallel with the map's first load; draw once the source exists
    let draw = () => {};
    setOccBusy(true); setOccErr(false);
    worker = new Worker(new URL('../data/sdmOccWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<OccWorkerResult | string>) => {
      setOccBusy(false);
      if (typeof data === 'string') return (setOccErr(true), console.warn('GBIF occurrences unavailable', data));
      draw = () => {
        if (!live || mapRef.current !== map) return;
        setYearLegend(data.yearLegend);
        src()!.setData(blobUrl = URL.createObjectURL(data.points));
        if (occByRef.current === 'value') addMapValues(map, slug);
      };
      if (src()) draw(); else map.once('style.load', draw);
    };
    worker.onerror = (e) => { setOccBusy(false); setOccErr(true); console.warn('GBIF occurrences unavailable', e.message); };
    worker.postMessage({ occUrl: sdmOccurrenceUrl(slug), rangeUrl: sdmRangeUrl(slug), maskUrl: new URL(`${import.meta.env.BASE_URL}outside-ca-us.geojson`, location.href).href });
    return () => { live = false; worker?.terminate(); URL.revokeObjectURL(blobUrl); setOccBusy(false); setOccErr(false); map.off('style.load', draw); };
  }, [slug, showOcc]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    occByRef.current = occBy;
    const apply = () => { map.setPaintProperty(OCC, 'circle-color', occPaint(occBy, view === 'uncertainty')); if (occBy === 'value' && slug) addMapValues(map, slug); };
    if (map.getLayer(OCC)) apply(); else map.once('style.load', apply);
    return () => { map.off('style.load', apply); };
  }, [occBy, view]);

  // Dated GBIF cells in the timeline's span (white); in the suitability views the later test-period cells too (amber), in categories those are the coloured new records
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let live = true;
    const apply = () => {
      const src = map.getSource(OBS) as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData(EMPTY);
      if (!slug || !showObs) return;
      import('../data/sdmRange').then(async (m) => {
        const cells = await fetchCells(sciName(slug)), later: Span = [to + 1, LAST_YEAR];
        const mask: GeoJSON.FeatureCollection = await (await fetch(`${import.meta.env.BASE_URL}outside-ca-us.geojson`)).json();
        const pts = (cs: typeof cells, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature[] => cs.map((c) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [c.lon, c.lat] }, properties }));
        const test = view === 'categories' ? [] : evidenceCells(cells, later).filter((c) => !evidenceCells([c], span).length);
        const evidence = evidenceCells(cells, span), key = evidenceKey(slug, cells, span);
        // In the zones view the evidence dots take their zone's colour
        const zoned = view === 'categories' ? await Promise.all(evidence.map((c) => categoryAt(slug, c.lon, c.lat, key).catch(() => null))) : [];
        const all: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [...pts(evidence, {}).map((f, i) => (zoned.length ? { ...f, properties: { category: zoned[i] ?? 'unsuitable' } } : f)), ...pts(test, { test: true })] };
        // Points over the sea mask are dropped; markInsideRange flags them `inside`
        return { ...all, features: m.markInsideRange(all, mask).features.filter((f) => !f.properties?.inside).map((f) => ({ ...f, properties: f.properties?.test ? { test: true } : f.properties?.category ? { category: f.properties.category } : {} })) };
      }).then((fc) => { if (live && mapRef.current === map) src.setData(fc); })
        .catch((e) => console.warn('GBIF records by year unavailable', e));
    };
    if (map.getSource(OBS)) apply(); else map.once('style.load', apply);
    return () => { live = false; map.off('style.load', apply); };
  }, [slug, showObs, view, spanKey]);
  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer(NEW)) map.setLayoutProperty(NEW, 'visibility', showObs ? 'visible' : 'none');
  }, [showObs]);

  const fly = async (at?: maplibregl.LngLat) => {
    const map = mapRef.current;
    if (!map || flyingRef.current || !map.loaded()) return;
    flyingRef.current = true;
    setFlying(true);
    const [{ startFlight }, { hasHerd }] = await Promise.all([import('./sdmFlight'), import('./sdmFlightAnimals')]);
    const before = map.getTerrain();
    if (!map.getSource(FLIGHT_DEM)) map.addSource(FLIGHT_DEM, { ...DEM, maxzoom: 11 });
    // Relief a little taller than the tilted map's, so mountains still loom under a toy-sized plane
    map.setTerrain({ source: FLIGHT_DEM, exaggeration: TERRAIN.exaggeration * 1.5 });
    tidyTerrainEdges(map);
    // The model fades as the flat map zooms in, so the basemap shows through; in flight it stays solid
    const opacity = map.getLayer(LAYER) ? map.getPaintProperty(LAYER, 'raster-opacity') : undefined;
    if (opacity !== undefined) map.setPaintProperty(LAYER, 'raster-opacity', 0.92);
    // Close to a slope MapLibre asks for z20 basemap tiles, which never arrive at flying speed: cap the basemap and hillshade while flying and stretch coarser tiles instead
    const caps = ([['carto', 12], ['relief', 12]] as const).flatMap(([id, z]) => { const src = map.getSource(id) as { maxzoom: number } | undefined; if (!src) return []; const was = src.maxzoom; src.maxzoom = z; return [() => { src.maxzoom = was; }]; });
    // Animals walk the suitable cells of the view's own suitability layer (present day for the views that show something else)
    const herd = slug && hasHerd(slug) ? { slug, cog: sdmCogUrl(slug, viewRef.current === 'future' || viewRef.current === 'connectivity' ? PERIOD[viewRef.current] : 'current') } : undefined;
    stopFlight.current = startFlight(map, at ?? map.getCenter(), () => {
      caps.forEach((undo) => undo());
      if (opacity !== undefined && map.getLayer(LAYER)) map.setPaintProperty(LAYER, 'raster-opacity', opacity);
      removeBuildings(map);
      map.setTerrain(before ?? null);
      if (before) tidyTerrainEdges(map);
      flyingRef.current = false;
      stopFlight.current = null;
      setFlying(false);
    }, herd);
  };
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flying) return;
    if (showBuildings) addBuildings(map); else removeBuildings(map);
  }, [flying, showBuildings]);
  // The plane button follows the pointer once it has moved a few pixels; let go over the map to take off there
  const planeUp = (e: React.PointerEvent) => {
    const d = planeDrag;
    setPlaneDrag(null);
    if (!d) return;
    if (!d.moved) { fly(); return; }
    const box = containerRef.current?.getBoundingClientRect(), map = mapRef.current;
    if (!box || !map || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
    const at = map.unproject([e.clientX - box.left, e.clientY - box.top]);
    if (Number.isFinite(at.lat)) fly(at);
  };
  const flyLabel = lang === 'EN' ? 'Drag the plane onto the map to fly' : "Faites glisser l'avion sur la carte pour voler";

  return (
    <div ref={(el) => { if (el && !open) setOpen({ layers: el.clientWidth >= 600 && el.clientHeight >= 520, legend: el.clientWidth >= 600 }); }} className="@container relative w-full h-full min-h-[480px] overflow-hidden bg-[#e8eae8]">
      <div ref={containerRef} className="w-full h-full" />
      {tilesFailed && <div role="alert" className="absolute top-14 left-1/2 -translate-x-1/2 z-10 bg-white/95 rounded-full shadow border border-amber-300 px-3 py-1 text-xs text-amber-800 pointer-events-none">{lang === 'EN' ? 'The map could not load. Try again later.' : 'La carte n’a pas pu être chargée. Réessayez plus tard.'}</div>}
      {!flying && slug && (
        <button type="button" title={flyLabel} aria-label={flyLabel}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setPlaneDrag({ x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false }); }}
          onPointerMove={(e) => planeDrag && setPlaneDrag({ ...planeDrag, x: e.clientX, y: e.clientY, moved: planeDrag.moved || Math.hypot(e.clientX - planeDrag.x0, e.clientY - planeDrag.y0) > 6 })}
          onPointerUp={planeUp} onPointerCancel={() => setPlaneDrag(null)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fly(); } }}
          className={`absolute ${isSidebarOpen ? LEFT_OPEN : LEFT_CLOSED} bottom-3 z-20 w-9 h-9 rounded-full bg-white/95 hover:bg-white shadow-md border border-gray-200 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none select-none focus:outline-none focus:ring-2 focus:ring-sage-500`}>
          <Cessna className={`w-5 h-5 text-sage-700 rotate-45 ${planeDrag?.moved ? 'opacity-30' : ''}`} />
        </button>
      )}
      {planeDrag?.moved && (
        <div className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white shadow-lg border border-sage-500 flex items-center justify-center" style={{ left: planeDrag.x, top: planeDrag.y }}>
          <Cessna className="w-5 h-5 text-sage-700 rotate-45" />
        </div>
      )}
      <SdmControls zonesOk={zonesOk} slug={slug} slot={slot} lang={lang} left={isSidebarOpen ? LEFT_OPEN : LEFT_CLOSED} view={view} onViewChange={onViewChange} showOcc={showOcc} onToggleOcc={onToggleOcc} occBusy={occBusy} occErr={occErr} showObs={showObs} span={span} onSpanChange={onSpanChange} extra={<>{showOcc && <OccBySelect lang={lang} value={occBy} onChange={onOccBy} />}<ExpertToggles lang={lang} entry={entry} showGap={showGap} onToggleGap={() => setShowGap(!showGap)} showEbar={showEbar} onToggleEbar={() => setShowEbar(!showEbar)} /><ProtectedAreasToggle lang={lang} show={showPa} onToggle={() => setShowPa(!showPa)} busy={paBusy} />{flying && checkbox(() => setShowBuildings(!showBuildings), showBuildings, lang === 'EN' ? '3D buildings' : 'Bâtiments 3D', { title: lang === 'EN' ? 'Buildings from OpenStreetMap, raised around the plane while flying (heights doubled to read beside the toy-sized plane)' : "Bâtiments d'OpenStreetMap, dressés autour de l'avion en vol (hauteurs doublées pour être lisibles à côté de l'avion miniature)" })}{(view === 'future' || view === 'connectivity') && checkbox(() => onViewChange(view === 'connectivity' ? 'future' : 'connectivity'), view === 'connectivity', lang === 'EN' ? 'Connectivity' : 'Connectivité', { title: lang === 'EN' ? 'Limit the future map to places the species could reach through the landscape, allowing for barriers such as cities, roads, lakes and poor habitat' : "Limiter la carte future aux lieux que l'espèce pourrait atteindre à travers le paysage, compte tenu d'obstacles comme les villes, les routes, les lacs et les habitats défavorables" })}{view === 'zones' && zinfo && ZONE_SETS.length > 1 && <div role="group" aria-label={lang === 'EN' ? 'Zone cut-off' : 'Seuil des zones'} className="flex items-center gap-1.5">
        <span>{lang === 'EN' ? 'Cut-off' : 'Seuil'}</span>
        <div className="flex rounded-md border border-gray-200 overflow-hidden">
          {ZONE_SETS.map((k) => {
            const has = zinfo.cutOff[k] !== undefined, pct = has ? Math.round(100 * zinfo.cutOff[k]!) : 0;
            const tip = !has ? (lang === 'EN' ? 'Not available for this species: too few records to set a records cut-off' : "Non disponible pour cette espèce : trop peu de mentions pour un seuil fondé sur les mentions")
              : k === 'maxsss' ? (lang === 'EN' ? `Ensemble MaxSSS: the score that best balances sensitivity and specificity on held-out data (${pct}% for this species)` : `MaxSSS de l'ensemble : le score qui équilibre le mieux sensibilité et spécificité sur les données réservées (${pct} % pour cette espèce)`)
              : (lang === 'EN' ? `Records: the score that 95% of the species' record cells reach, weighted for survey effort (${pct}% for this species)` : `Mentions : le score atteint par 95 % des cellules avec mentions de l'espèce, pondéré selon l'effort d'observation (${pct} % pour cette espèce)`);
            return <button key={k} type="button" disabled={!has} onClick={() => onZthr(k)} aria-pressed={zset === k} title={tip}
              className={`px-2 py-0.5 ${zset === k ? 'bg-sage-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'} ${has ? 'cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}>{k === 'maxsss' ? 'MaxSSS' : (lang === 'EN' ? 'Records' : 'Mentions')}</button>;
          })}
        </div>
      </div>}{view === 'zones' && zonesOk && checkbox(onToggleZfut, zfut, lang === 'EN' ? 'Future zones (2071–2100)' : 'Zones futures (2071–2100)', { title: lang === 'EN' ? 'Add the zones that change by 2071-2100 under SSP3-7.0: climate risk and watch where suitability is lost, colonization and newly suitable where it is gained' : "Ajouter les zones qui changent d'ici 2071-2100 selon le SSP3-7.0 : risque et veille climatiques là où la convenance se perd, colonisation et nouvellement favorable là où elle se gagne" })}{view === 'uncertainty' && checkbox(onToggleBiv, biv, lang === 'EN' ? 'Suitability × agreement' : 'Convenance × accord', { title: lang === 'EN' ? 'Bivariate layer: suitability (low, medium, high) crossed with how many of the 4 models agree' : "Couche bivariée : convenance (faible, moyenne, élevée) croisée avec le nombre de modèles sur 4 qui concordent" })}</>} />
      <div className="absolute top-3 right-3 @[600px]:right-[15.25rem] z-20 flex flex-col gap-2 items-center">
        <button type="button" onClick={onToggleExpand} aria-pressed={isExpanded}
          title={isExpanded ? (lang === 'EN' ? 'Exit expanded view (Esc)' : 'Quitter le mode plein écran (Échap)') : (lang === 'EN' ? 'Expand viewer' : 'Agrandir le visualiseur')}
          aria-label={isExpanded ? (lang === 'EN' ? 'Exit expanded view' : 'Quitter le mode plein écran') : (lang === 'EN' ? 'Expand viewer' : 'Agrandir le visualiseur')}
          className="w-11 h-11 sm:w-8 sm:h-8 rounded-lg bg-white/95 hover:bg-white shadow-md border border-gray-200 flex items-center justify-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-sage-500">
          {isExpanded ? <Minimize2 className="w-4 h-4 text-sage-700" /> : <Maximize2 className="w-4 h-4 text-sage-700" />}
        </button>
        <div className="flex flex-col rounded-lg bg-white/95 shadow-md border border-gray-200 overflow-hidden divide-y divide-gray-200">
          {([[Plus, () => mapRef.current?.zoomIn({}, { user: true }), lang === 'EN' ? 'Zoom in' : 'Zoom avant'], [Minus, () => mapRef.current?.zoomOut({}, { user: true }), lang === 'EN' ? 'Zoom out' : 'Zoom arrière'],
            [House, () => { onMovedRef.current(''); const b = rangeBox.current; if (b) mapRef.current?.fitBounds(b, { maxZoom: 7 }); else mapRef.current?.easeTo(FULL_VIEW); }, lang === 'EN' ? 'Reset view' : 'Réinitialiser la vue'],
            // Tilt drapes the model over the terrain in 3D; flat drops the terrain again so the map stays light
            [Mountain, () => { const m = mapRef.current; if (!m) return; const up = !tilted; m.easeTo({ pitch: up ? pitchFor(m.getZoom()) : 0, duration: 600 }); }, tilted ? (lang === 'EN' ? 'Flat view' : 'Vue à plat') : (lang === 'EN' ? 'Tilt to 3D terrain' : 'Incliner en relief 3D'), tilted]] as const).map(([Icon, fn, label, pressed]) => (
            <button key={label} type="button" onClick={fn} title={label} aria-label={label} {...(Icon === Mountain ? { 'aria-pressed': !!pressed } : {})}
              className={`w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center hover:bg-gray-50 cursor-pointer ${pressed ? 'text-sage-700 bg-sage-50' : 'text-gray-700'}`}>
              <Icon className="w-4 h-4" />
            </button>
          ))}
        </div>
        <div ref={compassRef} className="sdm-compass" />
      </div>
      {/* z-20 and after the zoom buttons in the DOM: the column must stay readable over them. Right column on desktop, bottom sheet on a phone (sections collapsed there) */}
      {/* The flight help sits under it, small and see-through */}
      <div className="absolute z-20 flex flex-col gap-1.5 inset-x-3 bottom-16 max-h-[60%] @[600px]:inset-x-auto @[600px]:bottom-auto @[600px]:top-3 @[600px]:right-3 @[600px]:w-56 @[600px]:max-h-[calc(100%-3.5rem)]">
      <div className="min-h-0 bg-white/95 backdrop-blur-sm rounded-xl px-3 py-2.5 text-xs font-sans text-gray-700 shadow-lg border border-gray-200 overflow-y-auto overflow-x-hidden">
        <details open={!!open?.layers}>
          <summary className="py-1 text-xs uppercase tracking-wide text-gray-500 font-semibold cursor-pointer">{lang === 'EN' ? 'Layers' : 'Calques'}</summary>
          <div ref={setSlot} className="mt-1" />
        </details>
        <details open={!!open?.legend} className="mt-2 pt-2 border-t border-gray-100">
          <summary className="py-1 text-xs uppercase tracking-wide text-gray-500 font-semibold cursor-pointer">{lang === 'EN' ? 'Legend' : 'Légende'}</summary>
        {view === 'categories' && slug ? (
          <div role="group" aria-label={lang === 'EN' ? 'Zones, current to future' : 'Zones, actuel à futur'} className="mt-1">
            <label className="flex items-center gap-2 mb-1 text-xs">{lang === 'EN' ? 'Show zones for' : 'Zones pour'}
              <select value={use.id} onChange={(e) => setUse(USES.find((u) => u.id === e.target.value)!)} className="flex-1 min-w-0 rounded border border-gray-300 bg-white px-1 py-0.5 text-xs">
                {USES.map((u) => <option key={u.id} value={u.id}>{u.label[lang === 'EN' ? 0 : 1]}</option>)}
              </select>
            </label>
            {/* A row is a button so touch and keyboard users can read the definition that hover gives on desktop; the number is the zone's share of suitable area in view */}
            {LEGEND_ROWS.map((row) => (
              <div key={row[0]} className="mb-1">
                {row.map((c) => {
                  const i = CATEGORIES.indexOf(c), sum = inView ? inView.area.reduce((a, b) => a + b, 0) : 0, share = sum ? inView!.area[i] / sum : null;
                  return (
                    <div key={c}>
                      <button type="button" onClick={() => setTipOf(tipOf === c ? null : c)} aria-expanded={tipOf === c} title={CAT_TIPS[c][lang === 'EN' ? 0 : 1]} className={`flex w-full min-h-6 items-center gap-2 text-xs text-left pointer-events-auto cursor-help ${use.zones.includes(c) ? '' : 'opacity-40'}`}>
                        <span className="inline-block w-3 h-3 rounded-sm" style={{ background: hex(c) }} />
                        <span className="flex-1">{CAT_LABELS[c][lang === 'EN' ? 0 : 1]}</span>
                        {share !== null && <span className="tabular-nums text-gray-600">{share > 0 && share < 0.01 ? '<1' : Math.round(100 * share)}%</span>}
                      </button>
                      {tipOf === c && <div className="ml-5 text-xs text-gray-600">{CAT_TIPS[c][lang === 'EN' ? 0 : 1]}</div>}
                    </div>
                  );
                })}
              </div>
            ))}
            <div className="flex items-center gap-2 mt-0.5 text-xs" title={lang === 'EN' ? 'Unsuitable now and in 2100' : "Non favorable aujourd'hui et en 2100"}>
              <span className="inline-block w-3 h-3 rounded-sm border border-gray-400" />
              <span>{lang === 'EN' ? 'Out of reach (no colour)' : "Hors d'atteinte (sans couleur)"}</span>
            </div>
            {zoneStats && <div className="mt-1 text-xs text-gray-600">{lang === 'EN'
              ? `Suitable = a model score of ${zoneStats.thr}% or higher.${zoneStats.own === null ? '' : zoneStats.own ? ' 9 in 10 of the records used to train this model score that high.' : ' This is the default threshold: too few records for a species-specific one.'}`
              : `Favorable\u00a0= score du modèle de ${zoneStats.thr}\u00a0% ou plus.${zoneStats.own === null ? '' : zoneStats.own ? ' 9 mentions sur 10 ayant servi à entraîner ce modèle atteignent ce score.' : " C'est le seuil par défaut\u00a0: trop peu de mentions pour un seuil propre à l'espèce."}`}</div>}
            <div className="flex items-center gap-2 mt-1.5 pt-1.5 border-t border-gray-200 text-xs">
              {swatch(RANGE_LINE)}
              <span>{lang === 'EN' ? `${rangeName} range` : `Aire ${rangeName}`}</span>
            </div>
            <ExpertLegend lang={lang} entry={entry} showGap={showGap} showEbar={showEbar} />
            <ProtectedAreasLegend lang={lang} show={showPa} />
            {!(zoneStats && inView) && <div className="mt-1 text-xs text-gray-600" role="status">{lang === 'EN' ? 'Loading zones…' : 'Chargement des zones…'}</div>}
            {zoneStats && inView && (() => {
              const en = lang === 'EN', name = (c: Category) => CAT_LABELS[c][en ? 0 : 1];
              // Nearly everything on screen counts as the whole map, so a snug fit does not read as a partial view
              const whole = !box || inView.share > 0.98;
              const all = zoneStats.features, seen = whole ? all : all.filter((f) => { const [x, y] = (f.geometry as GeoJSON.Point).coordinates; return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]; });
              const sets = [seen, seen.filter((f) => f.properties?.discovery)], totals = [all.length, all.filter((f) => f.properties?.discovery).length];
              const split = (fs: GeoJSON.Feature[]): Parts => [...CATEGORIES, 'unsuitable' as const].map((c) => [c === 'unsuitable' ? (en ? 'Out of reach' : "Hors d'atteinte") : name(c), c === 'unsuitable' ? UNSUITABLE : hex(c), fs.filter((f) => f.properties?.category === c).length]);
              const everything = [all, all.filter((f) => f.properties?.discovery)], ref = (v: Parts) => (whole ? {} : { whole: v, wholeLabel: en ? 'whole map' : 'toute la carte' });
              const n = (i: 0 | 1) => (whole ? `${totals[i]}` : en ? `${sets[i].length} of ${totals[i]}` : `${sets[i].length} sur ${totals[i]}`);
              const pct = inView.share < 0.01 ? '<1' : `${Math.round(100 * inView.share)}`;
              return (
                <details className="mt-1 pt-1 border-t border-gray-100">
                  <summary className="cursor-pointer text-gray-600 pointer-events-auto">{en ? 'Numbers' : 'Chiffres'}</summary>
                  <div className="text-xs font-medium" role="status">
                    {whole
                      ? <span className="text-gray-600">{en ? 'Bars: whole map' : 'Barres : toute la carte'}</span>
                      : <><span className="rounded px-1 bg-sage-500 text-white">{en ? `This view: ${pct}% of the zoned area` : `Cette vue : ${pct} % de la superficie classée`}</span> <span className="text-gray-600 font-normal">{en ? 'Thin strips: whole map' : 'Bandes minces : toute la carte'}</span></>}
                  </div>
                  {inView.share > 0
                    ? <Bar label={en ? 'Share of suitable area' : 'Part de la superficie favorable'} parts={CATEGORIES.map((c, i) => [name(c), hex(c), inView.area[i]])} {...ref(CATEGORIES.map((c, i) => [name(c), hex(c), inView.whole[i]]))} />
                    : <div className="mt-1 text-xs text-gray-600">{en ? 'No zoned area in this view' : 'Aucune superficie classée dans cette vue'}</div>}
                  {!!totals[0] && <Bar label={en ? `New cells since ${to + 1} (${n(0)})` : `Nouvelles cellules depuis ${to + 1} (${n(0)})`} parts={split(sets[0])} {...ref(split(everything[0]))} />}
                  {!!totals[1] && <Bar label={en ? `Discoveries, over 10 km from records (${n(1)})` : `Découvertes, à plus de 10 km des mentions (${n(1)})`} parts={split(sets[1])} {...ref(split(everything[1]))} />}
                </details>
              );
            })()}
            {showObs && (
              <div className="mt-1 pt-1 border-t border-gray-100 text-xs text-gray-600">
                {lang === 'EN'
                  ? `Dots: observed ${from}–${to}, white edge. New since ${to + 1}: larger, dark edge if >10 km from earlier records, hollow grey if unsuitable.`
                  : `Points : observés ${from}–${to}, bord blanc. Nouveau depuis ${to + 1} : plus gros, bord foncé si >10 km des mentions antérieures, gris vide si non favorable.`}
              </div>
            )}
            <div className="mt-1 pt-1 border-t border-gray-100 text-xs text-amber-900">
              {lang === 'EN'
                ? 'Prototype: provisional thresholds, not peer reviewed. Not for decisions.'
                : "Prototype : seuils provisoires, non évalué par des pairs. Pas pour décider."}
            </div>
          </div>
        ) : (<>
        {slug && (
          <>
            {view === 'zones' ? (zonesOk === false
              ? <div className="text-xs text-gray-600">{lang === 'EN' ? 'No SDM zones for this species yet' : "Pas encore de zones SDM pour cette espèce"}</div>
              : <>
              <ZoneBars lang={lang} areas={zfut ? zcombined?.combined : zinfo ? presentAreas(zinfo, zset) : undefined} future={zfut} estimated={zfut && !!zcombined?.estimated} />
              {/* Unsuitable cells are left clear so the basemap reads through */}
              <div className="flex items-center gap-2 mt-1 text-xs">
                <span className="inline-block w-3 h-3 rounded-sm border border-gray-400" />
                <span>{lang === 'EN' ? `${UNSUITABLE_LABEL[0]} (no colour)` : `${UNSUITABLE_LABEL[1]} (sans couleur)`}</span>
              </div>
              <div className="mt-1 text-xs text-gray-600">{zinfo?.cutOff[zset] !== undefined && (() => { const pct = Math.round(100 * zinfo.cutOff[zset]!); return lang === 'EN'
                ? `Suitable = a model score of ${pct}% or higher (${zset === 'maxsss' ? 'ensemble MaxSSS cut-off' : "records cut-off: 95% of the species' record cells reach it"}).`
                : `Favorable\u00a0= score du modèle de ${pct}\u00a0% ou plus (${zset === 'maxsss' ? "seuil MaxSSS de l'ensemble" : "seuil des mentions : 95\u00a0% des cellules avec mentions l'atteignent"}).`; })()}{zfut ? (lang === 'EN' ? ' Future: SSP3-7.0.' : ' Futur : SSP3-7.0.') : ''}</div>
            </>) : view === 'uncertainty' && biv ? <>
              <div className="text-gray-700 text-xs font-semibold">{lang === 'EN' ? 'Suitability × model agreement' : 'Convenance × accord entre les modèles'}</div>
              <table className="mt-1 text-[10px] text-gray-600 border-separate" style={{ borderSpacing: 2 }}>
                <tbody>
                  {BIVARIATE_AGREEMENT.map(([en, fr], row) => (
                    <tr key={en}>
                      <th scope="row" className="pr-1 text-left font-normal whitespace-nowrap">{lang === 'EN' ? en : fr}</th>
                      {[1, 2, 3].map((col) => {
                        const k = row * 3 + col;
                        // A clear class shows as an outlined empty swatch: it is not drawn on the map
                        return BIVARIATE_CLEAR.has(k)
                          ? <td key={col} className="w-6 h-3.5 rounded-sm border border-dashed border-gray-400" title={lang === 'EN' ? 'Not shown on the map' : 'Non affiché sur la carte'} />
                          : <td key={col} className="w-6 h-3.5 rounded-sm" style={{ background: rgb(BIVARIATE_COLOURS[k]), opacity: 0.85 }} />;
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td />
                    {BIVARIATE_SUITABILITY.map(([en, fr]) => <td key={en} className="text-center">{lang === 'EN' ? en : fr}</td>)}
                  </tr>
                  <tr>
                    <td />
                    <th scope="col" colSpan={3} className="text-center font-normal">{lang === 'EN' ? 'Suitability' : 'Convenance'}</th>
                  </tr>
                </tbody>
              </table>
            </> : view === 'uncertainty' ? <>
              <div className="text-gray-700 text-xs font-semibold">{lang === 'EN' ? 'Model agreement' : 'Accord entre les modèles'}</div>
              <div className="flex gap-0.5 mt-1 w-40">
                {Array.from({ length: AGREEMENT_MODELS }, (_, i) => i + 1).map((n) => (
                  <div key={n} className="flex-1 text-center">
                    <div className="h-3 rounded-sm" style={{ background: rgb(AGREEMENT_COLOURS[n]), opacity: 0.85 }} />
                    <div className="text-gray-500 text-xs">{n}</div>
                  </div>
                ))}
              </div>
              <div className="text-gray-500 text-xs">{lang === 'EN' ? 'Number of models that agree the species is present' : "Nombre de modèles qui s'accordent sur la présence de l'espèce"}</div>
              <div className="mt-1 text-xs text-gray-600">{lang === 'EN' ? `Out of ${AGREEMENT_MODELS} models. Current period only.` : `Sur ${AGREEMENT_MODELS} modèles. Période actuelle seulement.`}</div>
            </> : <>
            <div className="h-2 w-40 rounded-sm" style={{ background: CLASSIC ? 'linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)' : `linear-gradient(to right, transparent 10%, ${SUIT_RAMP.map(([lo, r, g, b, a]) => `rgba(${r},${g},${b},${a / 255}) ${lo + 5}%`).join(', ')})` }} />
            <div className="flex justify-between w-40 mt-0.5 text-gray-500 text-xs">
              <span>0</span>
              <span>{lang === 'EN' ? 'Suitability (%)' : 'Convenance (%)'}</span>
              <span>100</span>
            </div>
            </>}
            <div className="flex items-center gap-2 mt-1.5 pt-1 border-t border-gray-100 text-xs">
              {swatch(RANGE_LINE)}
              <span>{lang === 'EN' ? `${rangeName} range` : `Aire de répartition ${rangeName}`}</span>
            </div>
            <ExpertLegend lang={lang} entry={entry} showGap={showGap} showEbar={showEbar} />
            <ProtectedAreasLegend lang={lang} show={showPa} />
            {/* Ranges and areas above the line, record dots below it */}
            {(showObs || showOcc) && <div className="mt-1.5 border-t border-gray-100" />}
            {([
              ...(showObs ? [[OCC_IN, lang === 'EN' ? `GBIF records ${from}–${to}` : `Observations GBIF ${from}–${to}`], ['#fde68a', lang === 'EN' ? `GBIF records since ${to + 1}` : `Observations GBIF depuis ${to + 1}`]] : []),
              ...(showOcc && occBy !== 'year' && OCC_BY[occBy].legend ? OCC_BY[occBy].legend.map(([c, a, b]) => [occColour(c, view === 'uncertainty'), lang === 'EN' ? a : b]) : showOcc && occBy !== 'year' ? [[OCC_RANGE_IN, lang === 'EN' ? `Records inside ${rangeName} range` : `Observations dans l'aire ${rangeName}`], [OCC_RANGE_OUT, lang === 'EN' ? `Records outside ${rangeName} range` : `Observations hors de l'aire ${rangeName}`]] : []),
            ] as [string, string][]).map(([c, label]) => (
              <div key={label} className="flex items-center gap-2 mt-1 text-xs">
                <span className="inline-block w-5 text-center"><span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: c, border: '0.5px solid #374151' }} /></span>
                <span>{label}</span>
              </div>
            ))}
            {showOcc && occBy === 'year' && (
              yearLegend ? (
                <div className="mt-1 space-y-1">
                  {yearLegend.stops.map(({ quantile, year, position }) => {
                    const kind = quantile === 0 ? (lang === 'EN' ? 'minimum year' : 'année minimale') : quantile === 0.5 ? (lang === 'EN' ? 'median year' : 'année médiane') : (lang === 'EN' ? 'maximum year' : 'année maximale');
                    return (
                      <div key={quantile} className="flex items-center gap-2 text-xs">
                        <span className="inline-block w-5 text-center"><span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: yearColorAtPosition(position), border: '0.5px solid #374151' }} /></span>
                        <span>{`q=${quantile} (${kind} ${year})`}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-1 text-xs text-gray-500">{occBusy ? (lang === 'EN' ? 'Loading year distribution…' : 'Chargement des années…') : occErr ? (lang === 'EN' ? 'Year distribution unavailable' : 'Répartition des années indisponible') : (lang === 'EN' ? 'No dated GBIF records' : 'Aucune mention GBIF datée')}</div>
              )
            )}
          </>
        )}
        </>)}
        </details>
      </div>
      {flying && (
        <div className="shrink-0 flex items-center gap-2 rounded-lg bg-white/60 backdrop-blur-sm border border-white/40 pl-2 pr-1 py-1 text-[10px] leading-tight font-sans text-gray-700">
          <span className="flex-1">{lang === 'EN' ? 'Arrows or WASD to fly, or drag the map · Esc to exit' : 'Flèches ou WASD pour piloter, ou glissez la carte · Échap pour quitter'}</span>
          <button type="button" onClick={() => stopFlight.current?.()} className="shrink-0 rounded-md bg-sage-700/90 hover:bg-sage-800 text-white px-2 py-1.5 text-[11px] cursor-pointer">
            {lang === 'EN' ? 'Exit' : 'Quitter'}
          </button>
        </div>
      )}
      </div>
      {slug && view === 'zones' && zonesOk === false && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <p className="bg-white px-4 py-2 rounded-lg shadow text-sm text-wood-900 font-sans">
            {lang === 'EN' ? 'No SDM zones for this species yet' : "Pas encore de zones SDM pour cette espèce"}
          </p>
        </div>
      )}
      {!slug && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/50 pointer-events-none">
          <p className="bg-white px-4 py-2 rounded-lg shadow text-sm text-wood-900 font-sans">
            {lang === 'EN' ? 'No ECCC_2026 model available for this species yet' : "Aucun modèle ECCC_2026 n'est encore disponible pour cette espèce"}
          </p>
        </div>
      )}
    </div>
  );
}

const presentAreas = (info: ZonesInfo, set: ZoneSet) => { const a = info.area[set]; return a ? Array.from({ length: 9 }, (_, c) => (c >= 1 && c <= 4 ? a[c] ?? 0 : 0)) : undefined; };
// A class colour taken 40% toward black, for text that has to read on the light panel
const deepen = ([r, g, b]: [number, number, number]) => `rgb(${Math.round(r * 0.6)},${Math.round(g * 0.6)},${Math.round(b * 0.6)})`;
// The zones legend: one row per pair of zones, a bar split between them by area, and the share of the pair in the darker zone, the part with
// records nearby (evidence); hovering a zone gives its own area
function ZoneBars({ lang, areas, future, estimated }: { lang: string; areas?: number[]; future: boolean; estimated: boolean }) {
  const i = lang === 'EN' ? 0 : 1;
  const zone = (code: number) => ZONES.find((z) => z.code === code)!;
  const fmt = (p: number) => (p > 0 && p < 0.01 ? '<1' : Math.round(100 * p));
  const km2 = (n: number) => `${Math.round(n).toLocaleString(i ? 'fr-CA' : 'en-CA')} km²`;
  return (
    <div className="mt-1 rounded-lg bg-[#f3f1ec] px-2 py-1.5 space-y-1.5" aria-busy={!areas}>
      {/* How to read a row: the lighter part has no records nearby, the darker part has, and the % is the darker part's share */}
      <div className="pb-1.5 border-b border-black/10">
        <div className="text-[10px] uppercase tracking-wide font-semibold text-gray-500">{i ? 'Comment lire' : 'How to read'}</div>
        <div className="mt-0.5 flex h-2.5 w-full overflow-hidden rounded-sm">
          <span className="w-1/2 bg-gray-300" />
          <span className="w-1/2 bg-gray-500" />
        </div>
        <div className="mt-0.5 flex justify-between gap-2 text-[10px] leading-tight">
          <span className="text-gray-500">{i ? 'Sans mentions' : 'No records'}</span>
          <span className="font-semibold text-gray-700">{i ? 'Mentions' : 'Records'}</span>
        </div>
        <div className="mt-0.5 text-[10px] leading-tight text-gray-500">{i ? 'Pourcentage de la zone avec des mentions à proximité, indiqué par la teinte foncée' : 'Percentage of zone with records nearby indicated by the dark hue'}</div>
      </div>
      {ZONE_GROUPS.filter((g) => future || !g.future).map((g) => {
        const light = zone(g.light), dark = zone(g.dark);
        const nl = areas?.[g.light] ?? 0, nd = areas?.[g.dark] ?? 0, n = nl + nd;
        const pct = !areas || !n ? null : nd / n;
        // Only the present zones' rows depend on the estimated split
        const approx = estimated && !g.future;
        return (
          <div key={g.label[0]}>
            <div className="flex items-baseline justify-between gap-2 text-xs font-semibold text-gray-800">
              <span>{g.label[i]}</span>
              <span className="tabular-nums" style={pct !== null ? { color: deepen(dark.rgb) } : undefined}
                title={(i ? `Part en « ${dark.label[1]} », avec des mentions à proximité (preuves)` : `Share that is ${dark.label[0]}, with records nearby (evidence)`) + (approx ? (i ? ' ; estimation : la part cachée par les zones futures est estimée à partir de cartes réduites' : '; estimate: the part hidden by the future zones is estimated from reduced maps') : '')}>
                {!areas ? '…' : pct === null ? '–' : `${approx ? '≈' : ''}${fmt(pct)}%`}</span>
            </div>
            <div className={`mt-0.5 flex h-2.5 w-full overflow-hidden rounded-sm bg-gray-200 ${areas ? '' : 'animate-pulse'}`}>
              {areas && n > 0 && <>
                <span title={`${light.label[i]}: ${fmt(nl / n)}% (${km2(nl)})`} style={{ width: `${(100 * nl) / n}%`, background: rgb(light.rgb) }} />
                <span title={`${dark.label[i]}: ${fmt(nd / n)}% (${km2(nd)})`} style={{ width: `${(100 * nd) / n}%`, background: rgb(dark.rgb) }} />
              </>}
            </div>
            <div className="mt-0.5 flex justify-between gap-2 text-[10px] leading-tight">
              <span className="text-gray-500 cursor-help" title={light.tip[i]}>{light.label[i]}</span>
              <span className="font-semibold text-right cursor-help" style={{ color: deepen(dark.rgb) }} title={dark.tip[i]}>{dark.label[i]}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
