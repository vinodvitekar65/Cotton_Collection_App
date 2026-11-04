import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeBase64, encodeBase64, parseBackupEnvelope } from '../src/features/backup/format.ts';

test('SQLite binary backup base64 codec round trips arbitrary bytes', () => {
  for (const source of [new Uint8Array([]), new Uint8Array([0]), new Uint8Array([0, 1]), new Uint8Array([0, 1, 2]), Uint8Array.from({ length: 255 }, (_, i) => i)]) {
    assert.deepEqual(decodeBase64(encodeBase64(source)), source);
  }
});

test('backup parser accepts the versioned envelope and rejects malformed data', () => {
  assert.equal(parseBackupEnvelope(JSON.stringify({ format: 'kapus-sqlite-backup', schemaVersion: 3, createdAt: '2026-11-04', sha256: 'abc', data: 'Zg==' })).schemaVersion, 3);
  assert.throws(() => parseBackupEnvelope('{'));
  assert.throws(() => parseBackupEnvelope(JSON.stringify({ format: 'other' })));
  assert.throws(() => decodeBase64('%%%'));
});
