import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import '../data/tilerProtocol';
import { MIN_ZOOM } from './sdmLimits';
import { addBorders } from './SdmMap';
import { LAYER_BOUNDS, retryTiles, type Shown } from './UsefulLayersMap';

const ID = 'swipe-layer';
const STEP = 5;

type Props = { main: React.MutableRefObject<maplibregl.Map | null>; layer: Shown; name: string; label: string; failedText: string; pos: number; onPos: (p: number) => void };

// The top layer lives in a second, transparent map that follows the main one; CSS clips it to the left of the divider
export default function SwipeCompare({ main, layer, name, label, failedText, pos, onPos }: Props) {
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const latest = useRef(layer);
  latest.current = layer;

  const apply = () => {
    const m = mapRef.current;
    // Not isStyleLoaded(): it stays false while the border sources load
    if (!m || !ready.current) return;
    const { tiles, opacity } = latest.current;
    const src = m.getSource(ID) as (maplibregl.RasterTileSource & { tiles: string[] }) | undefined;
    if (src && src.tiles[0] !== tiles) { m.removeLayer(ID); m.removeSource(ID); }
    if (!m.getSource(ID)) {
      m.addSource(ID, { type: 'raster', tiles: [tiles], tileSize: 256, maxzoom: 12, bounds: LAYER_BOUNDS });
      // No fade under reduced motion
      m.addLayer({ id: ID, type: 'raster', source: ID, paint: { 'raster-opacity': opacity, 'raster-resampling': 'nearest', 'raster-fade-duration': matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150 } }, 'admin-lines-halo');
    } else m.setPaintProperty(ID, 'raster-opacity', opacity);
  };

  useEffect(() => {
    const base = main.current;
    if (!host.current || !base) return;
    const m = new maplibregl.Map({
      container: host.current, style: { version: 8, projection: { type: 'globe' }, sources: {}, layers: [] }, interactive: false, attributionControl: false,
      center: base.getCenter(), zoom: base.getZoom(), bearing: base.getBearing(), pitch: base.getPitch(), minZoom: MIN_ZOOM,
    });
    mapRef.current = m;
    const follow = () => m.jumpTo({ center: base.getCenter(), zoom: base.getZoom(), bearing: base.getBearing(), pitch: base.getPitch() });
    // Its own copy of the borders, so the left layer doesn't cover them
    m.on('load', () => { addBorders(m); ready.current = true; apply(); });
    retryTiles(m, ID, () => setFailed(true));
    base.on('move', follow);
    const resize = new ResizeObserver(() => { m.resize(); follow(); });
    resize.observe(host.current);
    return () => { resize.disconnect(); base.off('move', follow); m.remove(); mapRef.current = null; ready.current = false; };
  }, []);
  useEffect(apply, [layer.tiles, layer.opacity]);

  const set = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.parentElement!.getBoundingClientRect();
    onPos(Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))));
  };
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -STEP : e.key === 'ArrowRight' ? STEP : 0;
    if (!d) return;
    e.preventDefault();
    onPos(Math.min(100, Math.max(0, pos + d)));
  };

  return (
    <>
      {/* Inline position: maplibre's own CSS sets the container to relative */}
      <div ref={host} className="pointer-events-none" style={{ position: 'absolute', inset: 0, clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
      {failed && <div role="alert" className="absolute top-12 left-14 z-10 bg-white/95 rounded-full shadow border border-amber-300 px-3 py-1 text-xs text-amber-800 pointer-events-none">{failedText}</div>}
      <div className="absolute top-3 left-14 z-10 max-w-[calc(100%-8rem)] truncate bg-white/95 rounded-full shadow border border-gray-200 px-3 py-1 text-xs text-gray-700 pointer-events-none">{name}</div>
      <div role="slider" tabIndex={0} aria-label={label} aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pos} aria-valuetext={`${pos} %`}
        onKeyDown={key} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e); }}
        className="group absolute top-0 bottom-0 z-10 w-11 -ml-[22px] flex justify-center cursor-ew-resize touch-none focus:outline-none" style={{ left: `${pos}%` }}>
        <span className="w-0.5 h-full bg-white shadow group-focus-visible:bg-[#4b4759]" />
        <span className="absolute top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white shadow-md border border-gray-300 flex items-center justify-center text-xs text-gray-600 group-focus-visible:ring-2 group-focus-visible:ring-[#4b4759]" aria-hidden>↔</span>
      </div>
    </>
  );
}
