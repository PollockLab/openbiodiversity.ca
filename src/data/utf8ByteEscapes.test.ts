import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeUtf8ByteEscapes } from './utf8ByteEscapes.mjs';

describe('decodeUtf8ByteEscapes', () => {
  it('decodes UTF-8 byte tokens in common names', () => {
    assert.equal(decodeUtf8ByteEscapes('Barratt<e2><80><99>s Sedge'), 'Barratt’s Sedge');
    assert.equal(decodeUtf8ByteEscapes('Caf<c3><a9>'), 'Café');
  });

  it('preserves already-decoded and ASCII names', () => {
    assert.equal(decodeUtf8ByteEscapes('Balsam fir'), 'Balsam fir');
    assert.equal(decodeUtf8ByteEscapes('O’Brien’s Sedge'), 'O’Brien’s Sedge');
  });

  it('leaves invalid UTF-8 tokens unchanged', () => {
    assert.equal(decodeUtf8ByteEscapes('Name<ff><fe>'), 'Name<ff><fe>');
  });
});
