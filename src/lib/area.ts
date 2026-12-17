import type { Area } from '../components/UsefulLayersMap';

type Poly = GeoJSON.Position[][];

// A user's own study area: any GeoJSON whose polygons become one MultiPolygon, rejected when it has none or is not in longitude/latitude
export function areaFromGeoJson(text: string): { area: Area; name: string } {
  let g: GeoJSON.GeoJSON;
  try { g = JSON.parse(text); } catch { throw new Error('not-json'); }
  const polys: Poly[] = [];
  let name = '';
  const walk = (x: GeoJSON.GeoJSON | null): void => {
    if (!x) return;
    if (x.type === 'FeatureCollection') x.features.forEach(walk);
    else if (x.type === 'Feature') { name ||= String(x.properties?.name ?? x.properties?.NAME ?? ''); walk(x.geometry); }
    else if (x.type === 'GeometryCollection') x.geometries.forEach(walk);
    else if (x.type === 'Polygon') polys.push(x.coordinates);
    else if (x.type === 'MultiPolygon') polys.push(...x.coordinates);
  };
  walk(g);
  if (!polys.length) throw new Error('no-polygon');
  if (polys.flat(2).some(([x, y]) => !(Math.abs(x) <= 180 && Math.abs(y) <= 90))) throw new Error('not-lonlat');
  return { area: { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polys } }, name };
}
