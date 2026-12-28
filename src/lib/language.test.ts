import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clearLangParam } from './LanguageContext';

describe('clearLangParam', () => {
  it('removes ?lang from search params while preserving other query params and hash', () => {
    assert.equal(clearLangParam('https://openbiodiversity.ca/?lang=fr#home'), 'https://openbiodiversity.ca/#home');
    assert.equal(
      clearLangParam('https://openbiodiversity.ca/?foo=1&lang=fr#sdm-explorer'),
      'https://openbiodiversity.ca/?foo=1#sdm-explorer',
    );
  });

  it('removes lang from hash query params while preserving other hash params', () => {
    assert.equal(
      clearLangParam('https://openbiodiversity.ca/#identify?lang=fr'),
      'https://openbiodiversity.ca/#identify',
    );
    assert.equal(
      clearLangParam('https://openbiodiversity.ca/#sdm-explorer?species=acer&lang=en'),
      'https://openbiodiversity.ca/#sdm-explorer?species=acer',
    );
  });

  it('leaves URLs without lang untouched', () => {
    assert.equal(clearLangParam('https://openbiodiversity.ca/#identify'), 'https://openbiodiversity.ca/#identify');
    assert.equal(clearLangParam('https://openbiodiversity.ca/'), 'https://openbiodiversity.ca/');
  });
});
