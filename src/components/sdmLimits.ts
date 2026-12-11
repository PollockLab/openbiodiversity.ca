import type maplibregl from 'maplibre-gl';

// The furthest out the map goes is all of Canada, the US and Mexico in view (the Aleutians past the antimeridian to Newfoundland,
// northern Ellesmere to southern Mexico, Hawaii included),
// worked out for the map's size so a phone still sees the whole continent. Panning stops 15% past the continent, or at the
// edges of that furthest view on a screen whose shape leaves room around it. A map wider than about 2.26 times its height
// would need a view wider than the world to hold the continent, so there the furthest view is as wide as the limits and the
// far north or south needs a pan
const NORTH_AMERICA: [number, number, number, number] = [-188, 10, -48, 84];
const mercY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
const mercLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
// Zoomed out, the map is a globe, so the continent keeps its shape and a wide screen is not filled with the rest of the world.
// It flattens by FLAT_ZOOM, where the tilted view's terrain starts
export const FLAT_ZOOM = 4;
export const GLOBE_OUT: maplibregl.ProjectionSpecification = { type: ['interpolate', ['linear'], ['zoom'], 2.5, 'vertical-perspective', FLAT_ZOOM, 'mercator'] };
// The nearest globe centre that keeps a width x height view inside the continent's box, as the pan limits do on the flat map.
// A view that shows more than the box is centred on it. Longitude is read on the side of the antimeridian nearest the continent
export const onContinent = (lng: number, lat: number, zoom: number, width: number, height: number): [number, number] => {
  const [w, s, e, n] = NORTH_AMERICA, lo = (w + e) / 2 - 180;
  // Half of what the view shows of the globe, in degrees
  const half = (px: number) => (Math.asin(Math.min(1, (px * Math.PI * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom))) * 180) / Math.PI;
  const clamp = (v: number, a: number, b: number) => (a > b ? (a + b) / 2 : Math.min(Math.max(v, a), b));
  return [clamp(((((lng - lo) % 360) + 360) % 360) + lo, w + half(width), e - half(width)), clamp(lat, s + half(height), n - half(height))];
};
export const continentLimits = (el: { clientWidth: number; clientHeight: number }) => {
  const [w, s, e, n] = NORTH_AMERICA, x0 = (w + 180) / 360, x1 = (e + 180) / 360, y0 = mercY(n), y1 = mercY(s);
  const width = Math.max(el.clientWidth, 1), height = Math.max(el.clientHeight, 1);
  const fit = Math.max(0, Math.log2(Math.min(width / (512 * (x1 - x0)), height / (512 * (y1 - y0)))));
  // Half the furthest view, in world fractions, a hair wide so rounding never pushes the zoom back in
  const vx = (width / (512 * 2 ** fit)) * 0.501, vy = (height / (512 * 2 ** fit)) * 0.501;
  // hx stays under half the world: MapLibre wraps each edge of the limits into one world, so limits wider than 360° shrink
  // to the sliver left over and the camera is held there, half a world from the data
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = Math.min(Math.max(((x1 - x0) / 2) * 1.15, vx), 0.499), hy = Math.max(((y1 - y0) / 2) * 1.15, vy);
  // Mercator ends just past 85°N, so a tall screen's extra room goes south of the continent instead
  const top = Math.max(cy - hy, 0.001), bottom = Math.min(top + 2 * hy, 0.999);
  const bounds: [number, number, number, number] = [(cx - hx) * 360 - 180, mercLat(bottom), (cx + hx) * 360 - 180, mercLat(top)];
  // The zoom at which the view is no bigger than the limits, the furthest out MapLibre will go
  const zoom = Math.max(fit, Math.log2(width / (512 * 2 * hx)), Math.log2(height / (512 * (bottom - top))));
  return { zoom, bounds };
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
