import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { areaFromGeoJson, kmlToGeoJson, zipHasShp } from './area';

const sq = [[[-75, 45], [-74, 45], [-74, 46], [-75, 46], [-75, 45]]];

describe('areaFromGeoJson', () => {
  it('merges every polygon of a FeatureCollection and keeps the first name', () => {
    const fc = { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { name: 'Site A' }, geometry: { type: 'Polygon', coordinates: sq } },
      { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [sq, sq] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-75, 45] } },
    ] };
    const { area, name } = areaFromGeoJson(JSON.stringify(fc));
    assert.equal(name, 'Site A');
    assert.equal(area.geometry.type, 'MultiPolygon');
    assert.equal(area.geometry.coordinates.length, 3);
  });
  it('accepts a bare geometry', () => {
    assert.equal(areaFromGeoJson(JSON.stringify({ type: 'Polygon', coordinates: sq })).area.geometry.coordinates.length, 1);
  });
  it('rejects bad input with a reason', () => {
    assert.throws(() => areaFromGeoJson('{oops'), /not-json/);
    assert.throws(() => areaFromGeoJson(JSON.stringify({ type: 'Point', coordinates: [0, 0] })), /no-polygon/);
    assert.throws(() => areaFromGeoJson(JSON.stringify({ type: 'FeatureCollection', features: [] })), /no-polygon/);
    assert.throws(() => areaFromGeoJson(JSON.stringify({ type: 'Polygon', coordinates: [[[500000, 5000000], [500100, 5000000], [500100, 5000100], [500000, 5000000]]] })), /not-lonlat/);
  });
});

describe('zipHasShp', () => {
  it('passes a zip that lists a .shp and rejects anything else', () => {
    const d = mkdtempSync(join(tmpdir(), 'shp-'));
    for (const f of ['site.shp', 'site.shx', 'notes.txt']) writeFileSync(join(d, f), 'x');
    execFileSync('zip', ['-q', 'a.zip', 'site.shp', 'site.shx'], { cwd: d });
    execFileSync('zip', ['-q', 'b.zip', 'notes.txt'], { cwd: d });
    const a = readFileSync(join(d, 'a.zip'));
    assert.equal(zipHasShp(a), true);
    assert.equal(zipHasShp(readFileSync(join(d, 'b.zip'))), false);
    assert.equal(zipHasShp(a.subarray(0, a.length - 10)), false);
    assert.equal(zipHasShp(new TextEncoder().encode('PK\x03\x04garbage')), false);
    assert.equal(zipHasShp(new Uint8Array(0)), false);
  });
});

describe('kmlToGeoJson', () => {
  const kml = '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name> Mont Royal </name><Polygon><outerBoundaryIs><LinearRing><coordinates>-75,45,0 -74,45,0\n -74,46,0 -75,46,0 -75,45,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>';
  it('reads a Google Earth polygon and its name', () => {
    const { area, name } = areaFromGeoJson(kmlToGeoJson(kml));
    assert.equal(name, 'Mont Royal');
    assert.deepEqual(area.geometry.coordinates, [sq]);
  });
  it('rejects KML without a polygon and non-KML text', () => {
    assert.throws(() => areaFromGeoJson(kmlToGeoJson('<kml><Placemark><Point><coordinates>1,2</coordinates></Point></Placemark></kml>')), /no-polygon/);
    assert.throws(() => kmlToGeoJson('hello'), /not-json/);
  });
});
