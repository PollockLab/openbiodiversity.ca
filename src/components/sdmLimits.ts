import type maplibregl from 'maplibre-gl';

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
