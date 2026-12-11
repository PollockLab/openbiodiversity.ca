import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MIN_ZOOM, globeMinZoom } from './sdmLimits';

// MapLibre's globe radius in pixels at a zoom and centre latitude
const radius = (zoom: number, lat: number) => (512 * 2 ** zoom) / (2 * Math.PI) / Math.cos((lat * Math.PI) / 180);

describe('globeMinZoom', () => {
  for (const [w, h] of [[390, 500], [1648, 678], [768, 1024], [3440, 500]]) {
    for (const lat of [0, 45, 70]) {
      it(`fits the whole globe in ${w} x ${h} centred at ${lat}°`, () => {
        const z = globeMinZoom(w, h, lat);
        assert.ok(Math.abs(2 * radius(z, lat) - Math.min(w, h)) < 1e-6);
      });
    }
  }
  it("never goes below MapLibre's lowest zoom, and survives an empty map and the poles", () => {
    assert.equal(globeMinZoom(0, 0, 0), MIN_ZOOM);
    assert.ok(Number.isFinite(globeMinZoom(800, 600, 90)) && globeMinZoom(800, 600, 90) >= MIN_ZOOM);
  });
});
