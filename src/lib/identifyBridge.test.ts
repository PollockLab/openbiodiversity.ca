import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  identifyFullScreenUrl,
  identifyIframeUrl,
  identifySpeciesFromHash,
  identifyTabHash,
} from './identifyBridge';

describe('identifyBridge', () => {
  it('parses species from #identify?sp=... and ignores blank or missing values', () => {
    assert.equal(identifySpeciesFromHash('#identify?sp=Rangifer%20tarandus'), 'Rangifer tarandus');
    assert.equal(identifySpeciesFromHash('#identify?sp=Carex+aquatilis&lang=fr'), 'Carex aquatilis');
    assert.equal(identifySpeciesFromHash('#identify?sp=%20%20'), null);
    assert.equal(identifySpeciesFromHash('#identify'), null);
  });

  it('builds iframe and full-screen URLs carrying language and optional species hash', () => {
    assert.equal(
      identifyIframeUrl('FR', 'Rangifer tarandus'),
      'https://id.openbiodiversity.ca/?embed=1&theme=light&lang=fr#species=Rangifer%20tarandus',
    );
    assert.equal(
      identifyFullScreenUrl('EN', 'Rangifer tarandus'),
      'https://id.openbiodiversity.ca/?lang=en#species=Rangifer%20tarandus',
    );
    assert.equal(identifyIframeUrl('EN', null), 'https://id.openbiodiversity.ca/?embed=1&theme=light&lang=en');
    assert.equal(identifyFullScreenUrl('FR', ''), 'https://id.openbiodiversity.ca/?lang=fr');
  });

  it('builds clean #identify tab hashes', () => {
    assert.equal(identifyTabHash('Strix occidentalis'), '#identify?sp=Strix%20occidentalis');
    assert.equal(identifyTabHash('  '), '#identify');
  });
});
