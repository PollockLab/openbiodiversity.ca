import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { areaFromGeoJson } from './area';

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
