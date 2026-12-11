import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { continentLimits } from './sdmLimits';

const mercY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;

// Phones to ultrawide monitors, including maps far wider than they are tall, where the furthest view is wider than the world
const SIZES = [[1, 1], [320, 568], [390, 844], [768, 1024], [1280, 720], [1648, 678], [1920, 400], [2560, 600], [3440, 500], [5120, 300], [10000, 100]];

describe('continentLimits', () => {
  for (const [clientWidth, clientHeight] of SIZES) {
    it(`gives limits MapLibre can hold at ${clientWidth} x ${clientHeight}`, () => {
      const { zoom, bounds: [w, s, e, n] } = continentLimits({ clientWidth, clientHeight });
      // MapLibre wraps each edge into one world, so past 360 degrees the limits shrink to a sliver half a world from the data
      assert.ok(e - w < 360, `limits span ${e - w} degrees of longitude`);
      assert.ok(w < e && s < n && s >= -85.06 && n <= 85.06);
      assert.ok(Number.isFinite(zoom) && zoom >= 0);
      // Canada, the US and Mexico stay reachable
      assert.ok(w <= -188 && e >= -48 && s <= 10 && n >= 84);
      // The view at the furthest zoom is no bigger than the limits, so MapLibre never zooms in or moves the camera to hold them
      const world = 512 * 2 ** zoom;
      assert.ok(clientWidth <= (world * (e - w)) / 360 + 1e-6 && clientHeight <= world * (mercY(s) - mercY(n)) + 1e-6);
    });
  }
});
