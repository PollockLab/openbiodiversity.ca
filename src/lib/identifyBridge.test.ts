import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSdmExplorerHash,
  identifyFullScreenUrl,
  identifyIframeUrl,
  identifySpeciesFromHash,
  identifyTabHash,
  isTrustedIdentifyOrigin,
  parseIdentifyMessage,
  parseObservationPin,
  shouldClearSpeciesChip,
} from './identifyBridge';

describe('identifyBridge', () => {
  it('parses species from #identify?sp=... and ignores blank or missing values', () => {
    assert.equal(identifySpeciesFromHash('#identify?sp=Rangifer%20tarandus'), 'Rangifer tarandus');
    assert.equal(identifySpeciesFromHash('#identify?sp=Carex+aquatilis&lang=fr'), 'Carex aquatilis');
    assert.equal(identifySpeciesFromHash('#identify?sp=%20%20'), null);
    assert.equal(identifySpeciesFromHash('#identify'), null);
  });

  it('builds iframe and full-screen URLs carrying language, species, and live iframe hash', () => {
    assert.equal(
      identifyIframeUrl('FR', 'Rangifer tarandus'),
      'https://id.openbiodiversity.ca/?embed=1&theme=light&lang=fr#species=Rangifer%20tarandus',
    );
    assert.equal(
      identifyFullScreenUrl('EN', 'Rangifer tarandus'),
      'https://id.openbiodiversity.ca/?lang=en#species=Rangifer%20tarandus',
    );
    assert.equal(
      identifyFullScreenUrl('FR', 'Rangifer tarandus', '#prov=Quebec&lvl=1&taxa=42158'),
      'https://id.openbiodiversity.ca/?lang=fr#prov=Quebec&lvl=1&taxa=42158',
    );
    assert.equal(identifyIframeUrl('EN', null), 'https://id.openbiodiversity.ca/?embed=1&theme=light&lang=en');
    assert.equal(identifyFullScreenUrl('FR', '', '#'), 'https://id.openbiodiversity.ca/?lang=fr');
  });

  it('builds clean #identify tab hashes', () => {
    assert.equal(identifyTabHash('Strix occidentalis'), '#identify?sp=Strix%20occidentalis');
    assert.equal(identifyTabHash('  '), '#identify');
  });

  it('validates trusted postMessage origins strictly', () => {
    assert.equal(isTrustedIdentifyOrigin('https://id.openbiodiversity.ca', 'openbiodiversity.ca'), true);
    assert.equal(isTrustedIdentifyOrigin('https://evil.example', 'openbiodiversity.ca'), false);
    assert.equal(isTrustedIdentifyOrigin('http://127.0.0.1:4123', 'openbiodiversity.ca'), false);
    assert.equal(isTrustedIdentifyOrigin('http://127.0.0.1:4123', '127.0.0.1'), true);
    assert.equal(isTrustedIdentifyOrigin('javascript://id.openbiodiversity.ca', '127.0.0.1'), false);
  });

  it('parses and validates wtid:state and wtid:open-sdm messages', () => {
    assert.deepEqual(parseIdentifyMessage({ type: 'wtid:state', hash: '#lvl=1&prov=Ontario' }), {
      type: 'wtid:state',
      hash: '#lvl=1&prov=Ontario',
    });
    assert.equal(parseIdentifyMessage({ type: 'wtid:state', hash: 'no-leading-hash' }), null);
    assert.equal(parseIdentifyMessage({ type: 'wtid:state', hash: '#ok\nbad' }), null);
    assert.deepEqual(
      parseIdentifyMessage({ type: 'wtid:open-sdm', slug: 'acer-saccharum', lat: 46.209, lon: -74.596, view: 'uncertainty' }),
      { type: 'wtid:open-sdm', slug: 'acer-saccharum', lat: 46.209, lon: -74.596, view: 'uncertainty' },
    );
    assert.equal(parseIdentifyMessage({ type: 'wtid:open-sdm', slug: '../evil' }), null);
    assert.deepEqual(
      parseIdentifyMessage({ type: 'wtid:open-sdm', slug: 'acer-saccharum', lat: 999, lon: 0, view: 'bogus' }),
      { type: 'wtid:open-sdm', slug: 'acer-saccharum' },
    );
  });

  it('builds #sdm-explorer hashes for in-app navigation with observation pin', () => {
    assert.equal(
      buildSdmExplorerHash({ slug: 'acer-saccharum', lat: 46.2091, lon: -74.5962, view: 'uncertainty' }, 'FR'),
      '#sdm-explorer?sp=acer-saccharum&view=uncertainty&at=7/46.209/-74.596&pt=46.209,-74.596&lang=fr',
    );
    assert.equal(
      buildSdmExplorerHash({ slug: 'rangifer-tarandus', view: 'suitability' }, 'EN'),
      '#sdm-explorer?sp=rangifer-tarandus',
    );
  });

  it('parses observation pin coordinates and rejects out-of-range values', () => {
    assert.deepEqual(parseObservationPin('46.209,-74.596'), [-74.596, 46.209]);
    assert.equal(parseObservationPin('95,-74'), null);
    assert.equal(parseObservationPin('bad'), null);
    assert.equal(parseObservationPin(null), null);
  });

  it('clears the header species chip only when the iframe drops both species and taxa filters', () => {
    assert.equal(shouldClearSpeciesChip('Abatia mexicana', '#lvl=1'), true);
    assert.equal(shouldClearSpeciesChip('Rangifer tarandus', '#lvl=1&taxa=42158'), false);
    assert.equal(shouldClearSpeciesChip('Abatia mexicana', '#lvl=1&species=Abatia%20mexicana'), false);
    assert.equal(shouldClearSpeciesChip('Abatia mexicana', '#species=Abatia%20mexicana'), false);
    assert.equal(shouldClearSpeciesChip(null, '#lvl=1'), false);
  });
});
