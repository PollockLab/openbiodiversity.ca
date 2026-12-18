import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import '../data/tilerProtocol';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getGreyStyle } from './BaseMap';
import { addBorders, withRelief } from './SdmMap';
import { MIN_ZOOM, globeMinZoom, labelControls } from './sdmLimits';
import { useLanguage } from '../lib/LanguageContext';

export type Shown = { id: string; tiles: string; opacity: number };
export type Area = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
const AREA = 'crop-area';
const KBA = 'kba-outlines';
const NEF = 'nef-outlines';
// Every layer is a Canada grid; tiles outside it are titiler 404s
export const LAYER_BOUNDS: [number, number, number, number] = [-142, 41, -52, 84];
const CANADA: maplibregl.LngLatBoundsLike = [[-141, 41.7], [-52.6, 70]];

const box = (a: maplibregl.LngLat, b: maplibregl.LngLat): Area => {
  const [w, e, s, n] = [Math.min(a.lng, b.lng), Math.max(a.lng, b.lng), Math.min(a.lat, b.lat), Math.max(a.lat, b.lat)];
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } };
};
export const areaBounds = (f: Area): maplibregl.LngLatBounds => {
  const b = new maplibregl.LngLatBounds();
  const rings = f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat();
  rings.flat().forEach(([x, y]) => b.extend([x, y]));
  return b;
};

type Props = {
  shown: Shown[]; area: Area | null; drawing: boolean; kbaOutline?: boolean;
  // Official NEF v2.2 outlines at this level (ecozones, ecoprovinces, ecoregions), over the data-driven clusters
  official?: string | null;
  onArea: (a: Area) => void; onPick: (lngLat: maplibregl.LngLat) => void; mapRef: React.MutableRefObject<maplibregl.Map | null>;
};

// The SDM explorer's basemap (CARTO grey, relief, OpenFreeMap borders, globe zoomed out) with the active layers stacked on it, first in the list on top
export const retryTiles = (map: maplibregl.Map, prefix: string, onGiveUp: () => void) => {
  const retries: Record<string, number> = {};
  map.on('error', (e) => {
    const id = (e as { sourceId?: string }).sourceId;
    if (!id?.startsWith(prefix)) return;
    if ((retries[id] ?? 0) >= 2) { onGiveUp(); return; }
    retries[id] = (retries[id] ?? 0) + 1;
    setTimeout(() => { const s = map.getSource(id) as maplibregl.RasterTileSource | undefined; if (s?.tiles) s.setTiles(s.tiles); }, 1500 * retries[id]);
  });
};

export default function UsefulLayersMap({ shown, area, drawing, kbaOutline = false, official = null, onArea, onPick, mapRef }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const ready = useRef(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const { lang } = useLanguage();
  const latest = useRef({ shown, area, drawing, kbaOutline, official, onArea, onPick });
  latest.current = { shown, area, drawing, kbaOutline, official, onArea, onPick };
  const nefLevel = useRef<string | null>(null);

  const sync = () => {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    const { shown: list, area: a } = latest.current;
    const keep = new Set(list.map((s) => `ul-${s.id}`));
    for (const l of map.getStyle().layers) if (l.id.startsWith('ul-') && !keep.has(l.id)) { map.removeLayer(l.id); map.removeSource(l.id); }
    // Bottom of the list first, each added below the borders, so the list order is the drawing order
    [...list].reverse().forEach((s) => {
      const id = `ul-${s.id}`;
      const src = map.getSource(id) as maplibregl.RasterTileSource | undefined;
      if (src && (src as unknown as { tiles: string[] }).tiles[0] !== s.tiles) { map.removeLayer(id); map.removeSource(id); }
      if (!map.getSource(id)) {
        map.addSource(id, { type: 'raster', tiles: [s.tiles], tileSize: 256, maxzoom: 12, bounds: LAYER_BOUNDS, attribution: '<a href="https://github.com/PollockLab" target="_blank" rel="noopener noreferrer">Pollock Lab</a>' });
        map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': s.opacity, 'raster-resampling': 'nearest', 'raster-fade-duration': 150 } }, 'admin-lines-halo');
      } else {
        map.setPaintProperty(id, 'raster-opacity', s.opacity);
        map.moveLayer(id, 'admin-lines-halo');
      }
    });
    (map.getSource(AREA) as maplibregl.GeoJSONSource).setData(a ?? { type: 'FeatureCollection', features: [] });
    // KBA outlines load on first use and sit above every raster
    if (latest.current.kbaOutline && !map.getSource(KBA)) {
      map.addSource(KBA, { type: 'geojson', data: `${import.meta.env.BASE_URL}data/kba-outlines.geojson`, attribution: 'KBA Canada' });
      map.addLayer({ id: KBA, type: 'line', source: KBA, paint: { 'line-color': '#c2410c', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 8, 2] } }, `${AREA}-fill`);
    }
    if (map.getLayer(KBA)) map.setLayoutProperty(KBA, 'visibility', latest.current.kbaOutline ? 'visible' : 'none');
    // Official outlines: one file per level, loaded on first use, swapped when the level changes
    const lvl = latest.current.official;
    if (lvl && lvl !== nefLevel.current) {
      const data = `${import.meta.env.BASE_URL}data/nef-${lvl}.geojson`;
      if (map.getSource(NEF)) (map.getSource(NEF) as maplibregl.GeoJSONSource).setData(data);
      else {
        map.addSource(NEF, { type: 'geojson', data, attribution: 'National Ecological Framework for Canada v2.2 (AAFC)' });
        map.addLayer({ id: NEF, type: 'line', source: NEF, paint: { 'line-color': '#1c1917', 'line-opacity': 0.85, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 8, 1.8] } }, map.getLayer(KBA) ? KBA : `${AREA}-fill`);
      }
      nefLevel.current = lvl;
    }
    if (map.getLayer(NEF)) map.setLayoutProperty(NEF, 'visibility', lvl ? 'visible' : 'none');
  };

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current, style: withRelief(getGreyStyle(window.devicePixelRatio >= 2)),
      bounds: CANADA, fitBoundsOptions: { padding: 20 }, minZoom: MIN_ZOOM, attributionControl: false,
    });
    mapRef.current = map;
    map.setTransformConstrain((c, z) => map.transform.defaultConstrain(c, Math.max(z, globeMinZoom(map.transform.width, map.transform.height, c.lat))));
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.on('load', () => {
      addBorders(map);
      map.addSource(AREA, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: `${AREA}-fill`, type: 'fill', source: AREA, paint: { 'fill-color': '#35363b', 'fill-opacity': 0.06 } });
      map.addLayer({ id: `${AREA}-line`, type: 'line', source: AREA, paint: { 'line-color': '#35363b', 'line-width': 2, 'line-dasharray': [2, 1.5] } });
      // Compact attribution opens expanded on load; start it collapsed so it doesn't cover the map on phones
      containerRef.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      ready.current = true;
      sync();
    });
    // Drag a box while drawing; a plain click reads the values under it
    let start: maplibregl.LngLat | null = null;
    const down = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (!latest.current.drawing) return;
      e.preventDefault();
      start = e.lngLat;
    };
    const move = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (start) (map.getSource(AREA) as maplibregl.GeoJSONSource | undefined)?.setData(box(start, e.lngLat));
    };
    const up = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (!start) return;
      const a = box(start, e.lngLat), small = Math.abs(start.lng - e.lngLat.lng) < 1e-3 || Math.abs(start.lat - e.lngLat.lat) < 1e-3;
      start = null;
      if (!small) latest.current.onArea(a);
      else sync();
    };
    map.on('mousedown', down); map.on('touchstart', down);
    map.on('mousemove', move); map.on('touchmove', move);
    map.on('mouseup', up); map.on('touchend', up);
    // titiler takes seconds per tile; say so instead of showing an empty map
    map.on('dataloading', (e) => { if ((e as { sourceId?: string }).sourceId?.startsWith('ul-')) setLoading(true); });
    map.on('idle', () => setLoading(false));
    // A tile server outage otherwise leaves a silently empty map
    // tiler2 answers 500 to some tiles under load and a missing gaps tile reads as well sampled, so re-request a source's tiles twice
    retryTiles(map, 'ul-', () => setFailed(true));
    map.on('sourcedata', (e) => { if (e.tile && e.sourceId.startsWith('ul-')) setFailed(false); });
    map.on('click', (e) => { if (!latest.current.drawing) latest.current.onPick(e.lngLat); });
    // Keyboard users read the layers at the map centre
    map.getCanvas().addEventListener('keydown', (e) => { if (e.key === 'Enter') latest.current.onPick(map.getCenter()); });
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(containerRef.current);
    return () => { resize.disconnect(); map.remove(); mapRef.current = null; ready.current = false; };
  }, []);

  useEffect(sync, [shown, area, kbaOutline, official]);
  useEffect(() => labelControls(containerRef.current, lang), [lang]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    drawing ? map.dragPan.disable() : map.dragPan.enable();
    map.getCanvas().style.cursor = drawing ? 'crosshair' : '';
  }, [drawing]);

  return (
    <>
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />
      {failed && <div role="alert" className="absolute top-3 left-1/2 -translate-x-1/2 bg-white/95 rounded-full shadow border border-amber-300 px-3 py-1 text-xs text-amber-800 pointer-events-none">{lang === 'FR' ? 'La couche n’a pas pu être chargée. Réessayez plus tard.' : 'The layer could not load. Try again later.'}</div>}
      {loading && !failed && <div role="status" className="absolute top-3 left-1/2 -translate-x-1/2 bg-white/95 rounded-full shadow border border-gray-200 px-3 py-1 text-xs text-gray-600 pointer-events-none">{lang === 'FR' ? 'Chargement des couches…' : 'Loading layers…'}</div>}
    </>
  );
}
