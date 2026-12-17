import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { crc32, zip } from './zip';

describe('zip', () => {
  it('computes the standard CRC-32', () => assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926));
  it('writes an archive unzip accepts, contents intact', async () => {
    const a = new Uint8Array(100000).map((_, i) => i % 7), b = new TextEncoder().encode('hello');
    const dir = mkdtempSync(join(tmpdir(), 'zip-'));
    writeFileSync(join(dir, 't.zip'), new Uint8Array(await (await zip([{ name: 'a.bin', data: a }, { name: 'b.txt', data: b }])).arrayBuffer()));
    assert.match(execFileSync('unzip', ['-t', join(dir, 't.zip')]).toString(), /No errors/);
    assert.equal(execFileSync('unzip', ['-p', join(dir, 't.zip'), 'b.txt']).toString(), 'hello');
    assert.deepEqual(new Uint8Array(execFileSync('unzip', ['-p', join(dir, 't.zip'), 'a.bin'])), a);
  });
});
