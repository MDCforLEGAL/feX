import test from 'node:test';
import assert from 'node:assert/strict';
import { openHistory } from '../src/core/history.js';

function makeStore() {
  return openHistory(':memory:');
}

test('add and read back a message', () => {
  const store = makeStore();
  const stored = store.add({ role: 'user', text: 'lock the pc', origin: 'mobile', ts: 1000 });
  assert.equal(stored.text, 'lock the pc');
  const recent = store.recent(10);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].id, stored.id);
  store.close();
});

test('messages come back newest first and sync is oldest first', () => {
  const store = makeStore();
  store.add({ text: 'one', ts: 1000 });
  store.add({ text: 'two', ts: 2000 });
  store.add({ text: 'three', ts: 3000 });
  assert.deepEqual(store.recent(10).map((m) => m.text), ['three', 'two', 'one']);
  assert.deepEqual(store.newerThan(1000).map((m) => m.text), ['two', 'three']);
  store.close();
});

test('search finds partial matches', () => {
  const store = makeStore();
  store.add({ text: 'open notepad please', ts: 1 });
  store.add({ text: 'volume 20', ts: 2 });
  assert.equal(store.search('notepad').length, 1);
  assert.equal(store.search('volume').length, 1);
  assert.equal(store.search('nothing').length, 0);
  store.close();
});

test('invalid messages are rejected', () => {
  const store = makeStore();
  assert.throws(() => store.add({ role: 'robot', text: 'hi' }));
  store.close();
});

test('clear empties the store', () => {
  const store = makeStore();
  store.add({ text: 'keep me', ts: 5 });
  store.clear();
  assert.equal(store.recent(10).length, 0);
  store.close();
});
