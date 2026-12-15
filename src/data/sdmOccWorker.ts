import { fetchLaeaFgb, markInsideRange } from './sdmRange';
import { addYearColorPositions } from './sdmYearStretch';

// Off the main thread: the robin has 760k records in an 81 MB file, so the download, parse and range test take seconds.
// The processed points and compact legend summary go back without holding the records on the main thread.
self.onmessage = async ({ data: { occUrl, rangeUrl, maskUrl } }: MessageEvent<{ occUrl: string; rangeUrl: string; maskUrl: string }>) => {
  try {
    const { points: all, legend } = addYearColorPositions(await fetchLaeaFgb(occUrl));
    const mask: GeoJSON.FeatureCollection = await (await fetch(maskUrl)).json();
    // Records outside the expert range are what widen the clip; without a range, points stay uncolored
    const points = { ...all, features: markInsideRange(all, mask).features.filter((f) => !f.properties?.inside) };
    const range = await fetchLaeaFgb(rangeUrl).catch(() => null);
    self.postMessage({ points: new Blob([JSON.stringify(range ? markInsideRange(points, range) : points)]), yearLegend: legend });
  } catch (e) {
    self.postMessage(String(e));
  }
};
