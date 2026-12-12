import test from 'node:test';
import assert from 'node:assert/strict';
import {
  envelope,
  parseEnvelope,
  validateTask,
  normalizeMac,
  isHistoryMessage,
  ACTIONS,
  MESSAGE_TYPES,
} from '../src/core/protocol.js';

test('envelope has the documented fields', () => {
  const message = envelope('ping', {}, 'windows');
  assert.equal(message.v, 1);
  assert.equal(message.type, 'ping');
  assert.equal(message.from, 'windows');
  assert.equal(typeof message.id, 'string');
  assert.ok(message.ts > 0);
  assert.deepEqual(message.payload, {});
});

test('parseEnvelope accepts a valid frame', () => {
  const result = parseEnvelope(JSON.stringify(envelope('state.get', {}, 'mobile')));
  assert.equal(result.ok, true);
  assert.equal(result.message.type, 'state.get');
});

test('parseEnvelope rejects broken frames', () => {
  assert.equal(parseEnvelope('not json').ok, false);
  assert.equal(parseEnvelope('[]').ok, false);
  assert.equal(parseEnvelope(JSON.stringify({ v: 2, id: 'a', type: 'ping', from: 'mobile' })).ok, false);
  assert.equal(parseEnvelope(JSON.stringify({ v: 1, id: 'a', type: 'nope', from: 'mobile' })).ok, false);
  assert.equal(parseEnvelope(JSON.stringify({ v: 1, id: 'a', type: 'ping', from: 'tv' })).ok, false);
});

test('validateTask checks arguments per action', () => {
  assert.equal(validateTask('system.lock', {}).ok, true);
  assert.equal(validateTask('app.launch', { target: 'notepad' }).ok, true);
  assert.equal(validateTask('app.launch', {}).ok, false);
  assert.equal(validateTask('url.open', { url: 'not a url' }).ok, false);
  assert.equal(validateTask('url.open', { url: 'https://example.com' }).ok, true);
  assert.equal(validateTask('system.volume', { level: 101 }).ok, false);
  assert.equal(validateTask('system.volume', { level: 40 }).ok, true);
  assert.equal(validateTask('rm -rf /', {}).ok, false);
});

test('every protocol action has a validator path', () => {
  for (const action of ACTIONS) {
    const result = validateTask(action, { target: 'x', url: 'https://x.dev', level: 10, command: 'echo' });
    assert.equal(result.ok, true, `${action} should validate`);
  }
});

test('MESSAGE_TYPES covers the documented types', () => {
  for (const type of ['hello', 'hello.ok', 'pair.request', 'pair.ok', 'task.run', 'task.result', 'history.sync', 'chat.send', 'chat.reply']) {
    assert.ok(MESSAGE_TYPES.includes(type), `${type} missing`);
  }
});

test('normalizeMac accepts common formats', () => {
  assert.equal(normalizeMac('aa-bb-cc-dd-ee-ff'), 'AA:BB:CC:DD:EE:FF');
  assert.equal(normalizeMac('aabbccddeeff'), 'AA:BB:CC:DD:EE:FF');
  assert.equal(normalizeMac('too-short'), null);
});

test('isHistoryMessage validates stored messages', () => {
  assert.equal(isHistoryMessage({ id: 'a', role: 'user', text: 'hi', origin: 'mobile' }), true);
  assert.equal(isHistoryMessage({ id: 'a', role: 'bot', text: 'hi', origin: 'mobile' }), false);
});
