import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// sdmSource reads window.location at import time
(globalThis as { window?: unknown }).window = { location: { hash: '' } };
const { CITATION_URL, LAYERS, allUrls, citation, sameSize } = await import('./usefulLayers');

describe('useful layers attribution', () => {
  it('names every layer and its source', () => {
    const text = citation(LAYERS);
    for (const d of LAYERS) assert.ok(text.includes(`${d.name[0]}: ${d.source[0]}`), d.id);
  });
  it('ships the static citation file in sync with the layer list', () => {
    assert.equal(readFileSync('public/data/useful-layers-CITATION.txt', 'utf8'), citation(LAYERS));
  });
  it('ships the KBA Canada licence with a KBA download', () => {
    assert.match(citation(LAYERS.filter((d) => d.id === 'kba')), /kbacanada\.org.*CC BY-NC-SA 4\.0/);
  });
  it('cites the Zenodo record only for downloads that hold a layer archived there', () => {
    assert.doesNotMatch(citation(LAYERS.filter((d) => ['kba', 'connectivity', 'landcover', 'footprint', 'carbon'].includes(d.id))), /zenodo/i);
    for (const id of ['endemism', 'richness', 'gaps', 'ecoregions', 'tenure']) assert.match(citation(LAYERS.filter((d) => d.id === id)), /zenodo\.25504080/, id);
  });
  it('puts the citation first in the bulk list', () => assert.equal(allUrls()[0], CITATION_URL));
  it('skips a file on resume only when the stated length matches the size on disk', () => {
    assert.equal(sameSize(100, '100'), true);
    assert.equal(sameSize(60, '100'), false);
    assert.equal(sameSize(100, null), false);
  });
});
