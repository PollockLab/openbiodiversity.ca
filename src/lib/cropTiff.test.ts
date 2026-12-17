import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fromArrayBuffer } from 'geotiff';
import proj4 from 'proj4';
import { CropError, cropTiff } from './cropTiff';

const SRC = 'public/data/sampling-gaps/gbif_all_gaps_10km.tif';
const open = (bytes: Uint8Array) => fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
const source = () => open(readFileSync(SRC));
const LAEA = '+proj=laea +lat_0=45 +lon_0=-100 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs';
const [W, S, E, N] = [-80, 45, -70, 50];
const box: GeoJSON.Feature<GeoJSON.Polygon> = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[W, S], [E, S], [E, N], [W, N], [W, S]]] } };
const hasGdal = (() => { try { execFileSync('gdalinfo', ['--version']); return true; } catch { return false; } })();

describe('cropTiff', () => {
  it('copies source cells on the source grid and clears cells outside the area', async () => {
    const src = await (await source()).getImage();
    const out = await (await open(await cropTiff(await source(), box))).getImage();
    const [ox, oy] = src.getOrigin(), [rx, ry] = src.getResolution(), [cx, cy] = out.getOrigin();
    assert.deepEqual(out.getResolution(), src.getResolution());
    assert.deepEqual(out.getGeoKeys(), src.getGeoKeys());
    assert.equal(out.getGDALNoData(), src.getGDALNoData());
    const dx = (cx - ox) / rx, dy = (cy - oy) / ry;
    assert.ok(Number.isInteger(dx) && Number.isInteger(dy), `origin on the source grid: ${dx}, ${dy}`);

    const w = out.getWidth(), h = out.getHeight();
    const got = await out.readRasters({ interleave: true });
    const want = await src.readRasters({ window: [dx, dy, dx + w, dy + h], interleave: true });
    assert.equal(got.constructor, want.constructor);
    const toLonLat = proj4(LAEA, 'EPSG:4326');
    let kept = 0;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const [lon, lat] = toLonLat.forward([cx + (c + 0.5) * rx, cy + (r + 0.5) * ry]);
      const inside = lon > W && lon < E && lat > S && lat < N;
      assert.equal(got[r * w + c], inside ? want[r * w + c] : 0, `cell ${c},${r}`);
      if (inside && want[r * w + c]) kept++;
    }
    assert.ok(kept > 100, `kept ${kept} data cells`);
  });

  it('refuses a window over the limit and an area off the layer', async () => {
    await assert.rejects(cropTiff(await source(), box, 100), (e: CropError) => e.reason === 'too-big' && e.pixels > 100);
    const europe = { ...box, geometry: { type: 'Polygon' as const, coordinates: [[[0, 45], [10, 45], [10, 50], [0, 50], [0, 45]]] } };
    await assert.rejects(cropTiff(await source(), europe), (e: CropError) => e.reason === 'outside');
  });

  it('opens in GDAL with the source CRS, cell size and values', { skip: !hasGdal && 'gdalinfo not on PATH' }, async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'crop-')), 'crop.tif');
    writeFileSync(path, await cropTiff(await source(), box));
    const info = (f: string) => JSON.parse(execFileSync('gdalinfo', ['-json', f], { encoding: 'utf8' }));
    const [a, b] = [info(SRC), info(path)];
    assert.equal(b.coordinateSystem.wkt, a.coordinateSystem.wkt);
    assert.deepEqual([b.geoTransform[1], b.geoTransform[5]], [a.geoTransform[1], a.geoTransform[5]]);
    assert.equal(b.bands[0].type, a.bands[0].type);
    assert.equal(b.bands[0].noDataValue, a.bands[0].noDataValue);
    assert.equal(b.metadata['IMAGE_STRUCTURE']?.COMPRESSION, 'DEFLATE');
    const at = (f: string, x: number, y: number) => execFileSync('gdallocationinfo', ['-valonly', '-geoloc', f, String(x), String(y)], { encoding: 'utf8' }).trim();
    const toGrid = proj4('EPSG:4326', LAEA);
    for (const [lon, lat] of [[-75, 47.5], [-78.3, 46.1], [-71.2, 49.4]]) {
      const [x, y] = toGrid.forward([lon, lat]);
      assert.equal(at(path, x, y), at(SRC, x, y), `${lon}, ${lat}`);
    }
  });

  it('crops band 1 of a two-band file to one band', { skip: !hasGdal && 'gdal_translate not on PATH' }, async () => {
    const two = join(mkdtempSync(join(tmpdir(), 'crop-')), 'two.tif');
    execFileSync('gdal_translate', ['-q', '-b', '1', '-b', '1', '-co', 'TILED=YES', SRC, two]);
    const [a, b] = [await cropTiff(await source(), box), await cropTiff(await open(readFileSync(two)), box)];
    const img = await (await open(b)).getImage();
    assert.equal(img.getSamplesPerPixel(), 1);
    assert.deepEqual(await img.readRasters({ interleave: true }), await (await (await open(a)).getImage()).readRasters({ interleave: true }));
  });
  it('crops a custom Albers file such as the NCC footprint', { skip: !hasGdal && 'gdalwarp not on PATH' }, async () => {
    const AEA = '+proj=aea +lat_0=40 +lon_0=-96 +lat_1=50 +lat_2=70 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs';
    const aea = join(mkdtempSync(join(tmpdir(), 'crop-')), 'aea.tif');
    execFileSync('gdalwarp', ['-q', '-t_srs', AEA, '-tr', '10000', '10000', '-co', 'TILED=YES', SRC, aea]);
    const src = await (await open(readFileSync(aea))).getImage();
    const out = await (await open(await cropTiff(await open(readFileSync(aea)), box))).getImage();
    assert.deepEqual(out.getGeoKeys(), src.getGeoKeys());
    const [cx, cy] = out.getOrigin(), [rx, ry] = out.getResolution(), w = out.getWidth();
    const got = await out.readRasters({ interleave: true });
    const toLonLat = proj4(AEA, 'EPSG:4326');
    let kept = 0, outside = 0;
    for (let i = 0; i < got.length; i++) {
      const [lon, lat] = toLonLat.forward([cx + ((i % w) + 0.5) * rx, cy + (Math.floor(i / w) + 0.5) * ry]);
      const inside = lon > W && lon < E && lat > S && lat < N;
      if (inside && got[i]) kept++; else if (!inside && got[i]) outside++;
    }
    assert.ok(kept > 100, `kept ${kept} data cells`);
    assert.equal(outside, 0);
  });
});
