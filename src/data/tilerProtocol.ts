import maplibregl from 'maplibre-gl';
import { tilerFetch } from './sdmSource';

// Imported for its side effect by every map that draws TILER_TILES
maplibregl.addProtocol('tiler', async ({ url }, ctl) => {
  const r = await tilerFetch(url.replace('tiler://', 'https://'), { signal: ctl.signal });
  if (!r.ok) throw new Error(`tile ${r.status}`);
  return { data: await r.arrayBuffer() };
});
