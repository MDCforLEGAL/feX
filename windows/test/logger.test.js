import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {
  sanitize,
  writeLog,
  crashRecord,
  issueUrl,
  submitIssue,
  createReporter,
  fingerprint,
  pruneLogs,
} from '../src/core/logger.js';

test('sanitize removes tokens and passwords', () => {
  const text = 'token=ghp_abcdefghijklmnopqrstuvwx Authorization: Bearer abcdef123456 password="hunter2"';
  const clean = sanitize(text);
  assert.ok(!clean.includes('ghp_abcdefghijklmnopqrstuvwx'));
  assert.ok(!clean.includes('hunter2'));
  assert.ok(clean.includes('[redacted'));
});

test('writeLog appends a JSON line to the log folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-log-'));
  process.env.FEX_DATA_DIR = dir;
  const record = writeLog('error', 'boom', { token: 'ghp_abcdefghijklmnopqrstuvwx' });
  assert.equal(record.level, 'error');
  const files = fs.readdirSync(path.join(dir, 'logs'));
  assert.equal(files.length, 1);
  const line = fs.readFileSync(path.join(dir, 'logs', files[0]), 'utf8').trim();
  const parsed = JSON.parse(line);
  assert.equal(parsed.message, 'boom');
  assert.ok(!JSON.stringify(parsed).includes('ghp_'));
  pruneLogs(14, Date.now() + 30 * 24 * 60 * 60 * 1000);
  assert.equal(fs.readdirSync(path.join(dir, 'logs')).length, 0);
  delete process.env.FEX_DATA_DIR;
});

test('crashRecord keeps name, message and stack', () => {
  const record = crashRecord(new TypeError('bad value'));
  assert.equal(record.name, 'TypeError');
  assert.equal(record.message, 'bad value');
  assert.ok(record.stack.includes('TypeError'));
});

test('issueUrl builds a pre-filled GitHub URL', () => {
  const url = issueUrl(crashRecord(new Error('kaboom')), 'MDCforLEGAL/feX');
  assert.ok(url.startsWith('https://github.com/MDCforLEGAL/feX/issues/new?'));
  assert.ok(url.includes('labels=bug%2Ccrash'));
  assert.ok(decodeURIComponent(url).includes('kaboom'));
});

test('submitIssue without a token returns the fallback URL', async () => {
  const result = await submitIssue(crashRecord(new Error('x')), {});
  assert.equal(result.submitted, false);
  assert.equal(result.reason, 'no_token');
  assert.ok(result.url.includes('github.com'));
});

test('submitIssue posts to the API with a token', async () => {
  let called = null;
  const fakeFetch = async (url, init) => {
    called = { url, init };
    return { ok: true, json: async () => ({ html_url: 'https://github.com/MDCforLEGAL/feX/issues/1' }) };
  };
  const result = await submitIssue(crashRecord(new Error('api crash')), { token: 'tok', fetchImpl: fakeFetch });
  assert.equal(result.submitted, true);
  assert.ok(called.url.endsWith('/repos/MDCforLEGAL/feX/issues'));
  assert.equal(called.init.method, 'POST');
  assert.ok(called.init.headers.Authorization.startsWith('Bearer '));
});

test('submitIssue reports HTTP errors without throwing', async () => {
  const fakeFetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
  const result = await submitIssue(crashRecord(new Error('denied')), { token: 'tok', fetchImpl: fakeFetch });
  assert.equal(result.submitted, false);
  assert.equal(result.reason, 'http_401');
});

test('reporter rate limits the same crash', async () => {
  const reporter = createReporter({ windowMs: 60_000 });
  const record = crashRecord(new Error('repeat me'));
  assert.equal(await reporter.report(record, {}).then((r) => r.reason), 'no_token');
  const second = await reporter.report(record, {});
  assert.equal(second.reason, 'rate_limited');
  assert.equal(typeof fingerprint(record), 'string');
});
