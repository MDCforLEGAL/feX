import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, describeResult } from '../src/core/commands.js';

test('power intents map to tasks', () => {
  assert.equal(parseCommand('shut down the pc').action, 'system.shutdown');
  assert.equal(parseCommand('please sleep').action, 'system.sleep');
  assert.equal(parseCommand('restart now').action, 'system.restart');
  assert.equal(parseCommand('lock the screen').action, 'system.lock');
  assert.equal(parseCommand('play pause').action, 'media.playpause');
});

test('volume parses the level', () => {
  const intent = parseCommand('set volume to 35');
  assert.equal(intent.action, 'system.volume');
  assert.equal(intent.args.level, 35);
});

test('open targets pass through', () => {
  assert.equal(parseCommand('open notepad').args.target, 'notepad');
  const url = parseCommand('open https://example.com');
  assert.equal(url.action, 'url.open');
  assert.equal(url.args.url, 'https://example.com');
});

test('help and greeting are plain replies', () => {
  assert.match(parseCommand('help').text, /lock the pc/);
  assert.equal(parseCommand('hello').kind, 'reply');
  assert.equal(parseCommand('').kind, 'reply');
  assert.match(parseCommand('do a barrel roll').text, /did not catch/);
});

test('describeResult explains results', () => {
  assert.equal(describeResult({ ok: true, action: 'system.lock' }), 'Done.');
  assert.match(describeResult({ ok: false, error: 'boom' }), /failed: boom/);
  assert.match(
    describeResult({ ok: true, action: 'power.status', output: { uptimeSec: 7200 } }),
    /2 hours/,
  );
});
