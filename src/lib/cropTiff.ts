// Crops a GeoTIFF to an area on the source's own pixel grid: same CRS, cell size, data type and nodata, values copied, never resampled.
// Reads only the window it needs (HTTP range requests through geotiff.js) and writes a DEFLATE GeoTIFF.
import proj4 from 'proj4';
import type { GeoTIFF, TypedArray } from 'geotiff';

type Area = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
// About 75% of Canada at 300 m and up to 800 MB in memory; past this the full file is the better download
export const MAX_PIXELS = 200e6;

export class CropError extends Error {
  constructor(readonly reason: 'outside' | 'too-big' | 'unsupported', readonly pixels = 0) { super(reason); }
}

// Only places the area on the grid, so a metre of datum shift just nudges which edge cells count; the output keeps the source georeferencing verbatim
const EPSG: Record<number, string> = {
  3857: 'EPSG:3857',
  3978: '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',
};
const projOf = (k: Record<string, number>) => {
  const off = `+x_0=${k.ProjFalseEastingGeoKey ?? 0} +y_0=${k.ProjFalseNorthingGeoKey ?? 0} +datum=WGS84 +units=m +no_defs`;
  if (k.ProjectedCSTypeGeoKey !== 32767) return EPSG[k.ProjectedCSTypeGeoKey];
  if (k.ProjCoordTransGeoKey === 10) return `+proj=laea +lat_0=${k.ProjCenterLatGeoKey} +lon_0=${k.ProjCenterLongGeoKey} ${off}`;
  // Albers, e.g. the NCC footprint's Canada_Albers_WGS_1984
  if (k.ProjCoordTransGeoKey === 11) return `+proj=aea +lat_0=${k.ProjNatOriginLatGeoKey ?? k.ProjFalseOriginLatGeoKey} +lon_0=${k.ProjNatOriginLongGeoKey ?? k.ProjFalseOriginLongGeoKey} +lat_1=${k.ProjStdParallel1GeoKey} +lat_2=${k.ProjStdParallel2GeoKey} ${off}`;
};

// Edges of a drawn box follow a parallel or meridian, which curves once projected; points every 0.1 degree keep the box's true shape
const densify = (ring: number[][]) => ring.flatMap(([x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length];
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(nx - x), Math.abs(ny - y)) / 0.1));
  return Array.from({ length: n }, (_, j) => [x + ((nx - x) * j) / n, y + ((ny - y) * j) / n]);
});

// Even-odd scanline fill: a cell stays when its centre is inside, so holes and multipolygons need nothing extra
function maskOutside(data: TypedArray, w: number, h: number, rings: number[][][], nodata: number) {
  const px = (x: number) => Math.min(w, Math.max(0, Math.ceil(x - 0.5)));
  for (let r = 0; r < h; r++) {
    const y = r + 0.5, cuts: number[] = [];
    for (const ring of rings) for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
      if (ay > y !== by > y) cuts.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    cuts.sort((a, b) => a - b);
    let from = 0;
    for (let k = 0; k <= cuts.length; k += 2) {
      const to = k < cuts.length ? px(cuts[k]) : w;
      if (to > from) data.fill(nodata, r * w + from, r * w + to);
      from = k < cuts.length ? px(cuts[k + 1]) : w;
    }
  }
}

type Tag = [id: number, type: 2 | 3 | 4 | 12, values: ArrayLike<number> | string];
const ARRAY = { 3: Uint16Array, 4: Uint32Array, 12: Float64Array };
const word = (n: number) => n + (n & 1);

// Classic little-endian TIFF: strips first, then the directory and its out-of-line values
function writeTiff(strips: Uint8Array[], tags: Tag[]): Uint8Array {
  const encoded = tags.sort((a, b) => a[0] - b[0]).map(([id, type, v]) => {
    const bytes = typeof v === 'string' ? new TextEncoder().encode(v.replace(/\0+$/, '') + '\0') : new Uint8Array(new ARRAY[type as 3 | 4 | 12](Array.from(v)).buffer);
    return { id, type, bytes, count: typeof v === 'string' ? bytes.length : v.length };
  });
  const ifd = word(8 + strips.reduce((s, b) => s + b.length, 0));
  let extra = ifd + 2 + encoded.length * 12 + 4;
  const out = new Uint8Array(encoded.reduce((s, e) => s + (e.bytes.length > 4 ? word(e.bytes.length) : 0), extra)), dv = new DataView(out.buffer);
  out.set([0x49, 0x49]); dv.setUint16(2, 42, true); dv.setUint32(4, ifd, true);
  strips.reduce((p, s) => { out.set(s, p); return p + s.length; }, 8);
  dv.setUint16(ifd, encoded.length, true);
  encoded.forEach(({ id, type, bytes, count }, i) => {
    const at = ifd + 2 + i * 12;
    dv.setUint16(at, id, true); dv.setUint16(at + 2, type, true); dv.setUint32(at + 4, count, true);
    if (bytes.length <= 4) out.set(bytes, at + 8);
    else { dv.setUint32(at + 8, extra, true); out.set(bytes, extra); extra += word(bytes.length); }
  });
  return out;
}

const zlib = async (data: Uint8Array) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

export async function cropTiff(tiff: GeoTIFF, area: Area, maxPixels = MAX_PIXELS): Promise<Uint8Array> {
  const img = await tiff.getImage();
  const def = projOf((img.getGeoKeys() ?? {}) as Record<string, number>);
  // Band 1 only: the carbon COGs carry an uncertainty band 2 that the map never shows
  if (!def) throw new CropError('unsupported');
  const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution();
  const W = img.getWidth(), H = img.getHeight();

  const toGrid = proj4('EPSG:4326', def);
  const polys = area.geometry.type === 'Polygon' ? [area.geometry.coordinates] : area.geometry.coordinates;
  const rings = polys.flat().map((r) => densify(r).map((p) => { const [x, y] = toGrid.forward(p); return [(x - ox) / rx, (y - oy) / ry]; }));
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of rings.flat()) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const x0 = Math.max(0, Math.floor(minX)), y0 = Math.max(0, Math.floor(minY)), x1 = Math.min(W, Math.ceil(maxX)), y1 = Math.min(H, Math.ceil(maxY));
  const w = x1 - x0, h = y1 - y0;
  if (!(w > 0 && h > 0)) throw new CropError('outside');
  if (w * h > maxPixels) throw new CropError('too-big', w * h);

  const data = await img.readRasters({ window: [x0, y0, x1, y1], samples: [0], interleave: true });
  const nodata = img.getGDALNoData();
  if (nodata !== null) maskOutside(data, w, h, rings.map((r) => r.map(([x, y]) => [x - x0, y - y0])), nodata);

  const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), rowBytes = w * data.BYTES_PER_ELEMENT;
  const rowsPerStrip = Math.max(1, Math.floor(2 ** 18 / rowBytes));
  const strips = await Promise.all(Array.from({ length: Math.ceil(h / rowsPerStrip) }, (_, i) => zlib(raw.subarray(i * rowsPerStrip * rowBytes, (i + 1) * rowsPerStrip * rowBytes))));
  let end = 8;
  const offsets = strips.map((s) => (end += s.length) - s.length);

  const fd = img.fileDirectory;
  const copy = async (id: number, type: Tag[1], name: Parameters<typeof fd.loadValue>[0]): Promise<Tag[]> => (fd.hasTag(name) ? [[id, type, await fd.loadValue(name)]] : []);
  const tags: Tag[] = [
    [256, 4, [w]], [257, 4, [h]], [258, 3, [8 * data.BYTES_PER_ELEMENT]], [259, 3, [8]], [262, 3, [fd.getValue('PhotometricInterpretation') ?? 1]],
    [273, 4, offsets], [277, 3, [1]], [278, 4, [rowsPerStrip]], [279, 4, strips.map((s) => s.length)], [284, 3, [1]], [339, 3, [img.getSampleFormat()]],
    [33550, 12, [rx, -ry, 0]], [33922, 12, [0, 0, 0, ox + x0 * rx, oy + y0 * ry, 0]],
    ...(await copy(320, 3, 'ColorMap')), ...(await copy(34735, 3, 'GeoKeyDirectory')), ...(await copy(34736, 12, 'GeoDoubleParams')),
    ...(await copy(34737, 2, 'GeoAsciiParams')), ...(await copy(42113, 2, 'GDAL_NODATA')),
  ];
  // Band 1's description, scale and offset carry over; the source's statistics describe all of Canada, not the crop
  if (fd.hasTag('GDAL_METADATA')) tags.push([42112, 2, String(await fd.loadValue('GDAL_METADATA')).replace(/\s*<Item name="STATISTICS_[^"]*"[^>]*>[^<]*<\/Item>/g, '').replace(/\s*<Item [^>]*sample="[1-9]\d*"[^>]*>[^<]*<\/Item>/g, '')]);
  return writeTiff(strips, tags);
}
