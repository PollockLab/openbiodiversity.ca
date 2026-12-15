import type maplibregl from 'maplibre-gl';

// Zoomed out, the map is a globe that turns freely; it flattens by FLAT_ZOOM, where the tilted view's terrain starts
export const FLAT_ZOOM = 4;
export const GLOBE_OUT: maplibregl.ProjectionSpecification = { type: ['interpolate', ['linear'], ['zoom'], 2.5, 'vertical-perspective', FLAT_ZOOM, 'mercator'] };

// The furthest out the map goes: the whole globe just fits the free part of the map (width x height, past any padding).
// MapLibre draws the globe with a radius of worldSize / 2π / cos(latitude of the centre), so one zoom keeps the same apparent size
// as the centre moves north or south only if it shifts with the latitude; the camera's perspective makes the visible disc a little
// smaller than that radius, which leaves a thin margin. A phone centred far north needs a zoom below 0; MapLibre stops at -2
export const MIN_ZOOM = -2;
export const globeMinZoom = (width: number, height: number, lat: number) => {
  const r = Math.max(Math.min(width, height), 1) / 2;
  return Math.max(MIN_ZOOM, Math.log2((r * 2 * Math.PI * Math.cos((Math.min(Math.abs(lat), 85) * Math.PI) / 180)) / 512));
};

// With terrain on, MapLibre moves the camera through a copy of it that carries its own zoom and pan limits and writes them
// back on the next move, so the limits are set on both or the old ones return
type CameraCopy = { setMaxBounds(b: maplibregl.LngLatBounds | null): void; setMinZoom(z: number): void };
export const setLimits = (map: maplibregl.Map, bounds: maplibregl.LngLatBounds | null, minZoom: number) => {
  map.setMinZoom(minZoom);
  map.setMaxBounds(bounds);
  const copy = (map as unknown as { _requestedCameraState?: CameraCopy })._requestedCameraState;
  copy?.setMinZoom(minZoom);
  copy?.setMaxBounds(bounds);
};
