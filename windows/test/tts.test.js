import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  wavInfo,
  referenceVoiceInfo,
  normalizeTtsConfig,
  cacheKey,
  cachedClip,
  cacheDir,
  cacheStats,
  clearCache,
  synthesize,
  prerender,
  ttsStatus,
  ttsReady,
  MIN_REFERENCE_SECONDS,
} from '../src/core/tts.js';

/** Build a small PCM WAV buffer for tests. */
function makeWav(seconds, sampleRate = 22050) {
  const samples = Math.round(seconds * sampleRate);
  const data = Buffer.alloc(samples * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

test('wavInfo reads duration and format', () => {
  const info = wavInfo(makeWav(2.5));
  assert.equal(info.seconds, 2.5);
  assert.equal(info.sampleRate, 22050);
  assert.equal(info.channels, 1);
  assert.equal(wavInfo(Buffer.from('not a wav')), null);
});

test('referenceVoiceInfo rejects a missing file', () => {
  const info = referenceVoiceInfo('/tmp/fex-no-such-voice.wav');
  assert.equal(info.exists, false);
  assert.equal(info.valid, false);
  assert.match(info.reason, /missing/i);
});

test('referenceVoiceInfo rejects a short or long sample', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-voice-'));
  const short = path.join(dir, 'short.wav');
  fs.writeFileSync(short, makeWav(2));
  assert.equal(referenceVoiceInfo(short).valid, false);

  const long = path.join(dir, 'long.wav');
  fs.writeFileSync(long, makeWav(45));
  assert.equal(referenceVoiceInfo(long).valid, false);
});

test('referenceVoiceInfo accepts a 10-30 second sample', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-voice-'));
  const good = path.join(dir, 'good.wav');
  fs.writeFileSync(good, makeWav(MIN_REFERENCE_SECONDS + 4));
  const info = referenceVoiceInfo(good);
  assert.equal(info.valid, true);
  assert.equal(info.reason, 'Ready.');
});

test('normalizeTtsConfig keeps sane values', () => {
  const cfg = normalizeTtsConfig({ engine: 'xtts', speed: 9, maxChars: 9000 });
  assert.equal(cfg.engine, 'xtts');
  assert.equal(cfg.serverUrl, 'http://127.0.0.1:8020');
  assert.equal(cfg.speed, 1.8);
  assert.equal(cfg.maxChars, 2000);
  assert.equal(normalizeTtsConfig({ engine: 'other' }).engine, 'system');
});

test('cache keys are stable per text, engine and voice', () => {
  const a = cacheKey('hello', { engine: 'xtts', voicePath: '/v/a.wav' });
  const b = cacheKey('hello', { engine: 'xtts', voicePath: '/v/a.wav' });
  const c = cacheKey('hello', { engine: 'xtts', voicePath: '/v/b.wav' });
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('synthesize returns a cached clip without touching an engine', async () => {
  process.env.FEX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-tts-'));
  const config = { engine: 'xtts', voicePath: '/tmp/voice.wav' };
  const file = path.join(cacheDir(), `${cacheKey('Done.', config)}.wav`);
  fs.writeFileSync(file, makeWav(1));
  const result = await synthesize('Done.', config);
  assert.equal(result.ok, true);
  assert.equal(result.cached, true);
  assert.equal(cachedClip('Done.', config), file);
  assert.ok(cacheStats().clips >= 1);
  clearCache();
  assert.equal(cacheStats().clips, 0);
});

test('synthesize explains a missing cloning server', async () => {
  process.env.FEX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-tts-'));
  const result = await synthesize('Hello from feX.', { engine: 'xtts', serverUrl: '', voicePath: '/tmp/none.wav' });
  assert.equal(result.ok, false);
  assert.ok(['no_server', 'no_reference'].includes(result.code));
});

test('synthesize rejects empty text', async () => {
  const result = await synthesize('   ', { engine: 'system' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'empty_text');
});

test('prerender reports each phrase', async () => {
  process.env.FEX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-tts-'));
  const result = await prerender({ engine: 'system' }, ['Done.', 'Listening.']);
  assert.equal(result.total, 2);
  assert.equal(result.items.length, 2);
  assert.equal(typeof result.items[0].ok, 'boolean');
});

test('ttsStatus and ttsReady describe the setup', () => {
  const status = ttsStatus({ engine: 'system' });
  assert.equal(status.engine, 'system');
  assert.equal(status.ready.ok, true);
  assert.equal(status.engines.length, 3);
  assert.equal(ttsReady({ engine: 'xtts', serverUrl: '' }).ok, false);
});
