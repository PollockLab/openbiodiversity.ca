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

// KML (Google Earth) polygons as GeoJSON for areaFromGeoJson; KML is always longitude/latitude, outer ring first
export function kmlToGeoJson(text: string): string {
  const ring = (c: string) => c.trim().split(/\s+/).map((p) => p.split(',').slice(0, 2).map(Number));
  const coords = (block: string, tag: string) => [...block.matchAll(new RegExp(`<(?:\\w+:)?${tag}[^>]*>[\\s\\S]*?<(?:\\w+:)?coordinates>([\\s\\S]*?)</`, 'g'))].map((m) => ring(m[1]));
  const polys = [...text.matchAll(/<(?:\w+:)?Polygon[^>]*>([\s\S]*?)<\/(?:\w+:)?Polygon>/g)].map((m) => [...coords(m[1], 'outerBoundaryIs'), ...coords(m[1], 'innerBoundaryIs')]);
  if (!/<(?:\w+:)?kml[\s>]/.test(text)) throw new Error('not-json');
  const name = text.match(/<(?:\w+:)?Placemark[^>]*>[\s\S]*?<(?:\w+:)?name>([^<]*)</)?.[1]?.trim() ?? '';
  return JSON.stringify({ type: 'Feature', properties: { name }, geometry: { type: 'MultiPolygon', coordinates: polys } });
}

// shpjs loops forever on a malformed zip, freezing the tab, so a file reaches it only with an intact central directory that lists a .shp
export function zipHasShp(buf: Uint8Array): boolean {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) !== 0x06054b50) continue;
    const size = view.getUint32(i + 12, true), start = view.getUint32(i + 16, true);
    if (start + size > i) return false;
    // Walk the directory entries: signature, then name/extra/comment lengths at 28/30/32 and the name at 46
    for (let p = start; p + 46 <= start + size && view.getUint32(p, true) === 0x02014b50;) {
      const n = view.getUint16(p + 28, true);
      if (/\.shp$/i.test(new TextDecoder().decode(buf.subarray(p + 46, p + 46 + n)))) return true;
      p += 46 + n + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    }
    return false;
  }
  return false;
}
