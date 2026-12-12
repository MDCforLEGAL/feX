import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  setSecret,
  getSecret,
  hasSecret,
  deleteSecret,
  maskSecret,
  isEncrypted,
  resetSecretCache,
  secretsPath,
} from '../src/core/securestore.js';

test('secrets round trip and are removed', async () => {
  process.env.FEX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-sec-'));
  resetSecretCache();
  const stored = await setSecret('ai-api-key', 'test-key-1234');
  assert.equal(stored.ok, true);
  assert.equal(await getSecret('ai-api-key'), 'test-key-1234');
  assert.equal(await hasSecret('ai-api-key'), true);

  deleteSecret('ai-api-key');
  resetSecretCache();
  assert.equal(await getSecret('ai-api-key'), null);
  assert.equal(await hasSecret('ai-api-key'), false);
});

test('the secrets file has owner-only permissions', async () => {
  process.env.FEX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-sec-'));
  resetSecretCache();
  await setSecret('ai-api-key', 'another-key');
  const mode = fs.statSync(secretsPath()).mode & 0o777;
  assert.equal(mode, 0o600);
});

test('platform reports whether encryption is native', () => {
  assert.equal(isEncrypted('win32'), true);
  assert.equal(isEncrypted('linux'), false);
});

test('maskSecret shows only the tail', () => {
  const masked = maskSecret('AIzaSyExampleKey9876');
  assert.ok(masked.endsWith('9876'));
  assert.ok(!masked.includes('AIza'));
  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret('abc'), '••••');
});
