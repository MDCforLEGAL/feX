import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocket } from 'ws';
import { startServer } from '../src/core/server.js';
import { openHistory } from '../src/core/history.js';
import { envelope } from '../src/core/protocol.js';

function tempEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fex-srv-'));
  process.env.FEX_DATA_DIR = dir;
  return dir;
}

async function withServer(fn) {
  const dir = tempEnv();
  const history = openHistory(path.join(dir, 'fex.db'));
  const server = await startServer({ history, port: 0 });
  try {
    await fn({ server, history, dir });
  } finally {
    await server.close();
    history.close();
    delete process.env.FEX_DATA_DIR;
  }
}

async function connect(port) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const inbox = [];
  const waiters = [];
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else inbox.push(message);
  });
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  return {
    socket,
    inbox,
    send(message) {
      socket.send(JSON.stringify(message));
    },
    next() {
      if (inbox.length > 0) return Promise.resolve(inbox.shift());
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout waiting for frame')), 3000);
        waiters.push((message) => {
          clearTimeout(timer);
          resolve(message);
        });
      });
    },
    /** Wait for the next frame of a given type, skipping server pushes. */
    waitFor(type) {
      const index = inbox.findIndex((message) => message.type === type);
      if (index >= 0) return Promise.resolve(inbox.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout waiting for ${type}`)), 3000);
        const check = (message) => {
          if (message.type !== type) {
            inbox.push(message);
            waiters.push(check);
            return;
          }
          clearTimeout(timer);
          resolve(message);
        };
        waiters.push(check);
      });
    },
    close() {
      socket.close();
    },
  };
}

test('dashboard API serves state and history', async () => {
  await withServer(async ({ server }) => {
    const state = await fetch(`http://127.0.0.1:${server.port}/api/state`).then((r) => r.json());
    assert.equal(typeof state.pairingCode, 'string');
    assert.equal(state.pairingCode.length, 6);
    assert.equal(state.paired, false);

    const chat = await fetch(`http://127.0.0.1:${server.port}/api/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'help' }),
    }).then((r) => r.json());
    assert.equal(chat.ok, true);
    assert.match(chat.reply, /lock the pc/);

    const history = await fetch(`http://127.0.0.1:${server.port}/api/history`).then((r) => r.json());
    assert.equal(history.messages.length, 2);
  });
});

test('dashboard serves the UI page', async () => {
  await withServer(async ({ server }) => {
    const response = await fetch(`http://127.0.0.1:${server.port}/`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /feX — desktop agent/);
  });
});

test('pairing flow issues a token and unlocks tasks', async () => {
  await withServer(async ({ server }) => {
    const state = await fetch(`http://127.0.0.1:${server.port}/api/state`).then((r) => r.json());
    const client = await connect(server.port);
    await client.next(); // hello.ok on connect

    client.send(envelope('hello', { device: 'test-phone', appVersion: '0.1.0' }, 'mobile'));
    const hello = await client.waitFor('hello.ok');
    assert.equal(hello.payload.paired, false);

    client.send(envelope('task.run', { action: 'system.lock' }, 'mobile'));
    const rejected = await client.waitFor('hello.err');
    assert.equal(rejected.payload.reason, 'not_paired');

    client.send(envelope('pair.request', { code: state.pairingCode, device: 'test-phone' }, 'mobile'));
    const paired = await client.waitFor('pair.ok');
    assert.equal(typeof paired.payload.token, 'string');

    client.send(envelope('chat.send', { text: 'help' }, 'mobile', { token: paired.payload.token }));
    const reply = await client.waitFor('chat.reply');
    assert.match(reply.payload.text, /lock the pc/);

    client.send(envelope('ping', {}, 'mobile', { token: paired.payload.token }));
    const pong = await client.waitFor('pong');
    assert.equal(pong.type, 'pong');
    client.close();
  });
});

test('a wrong pairing code is refused', async () => {
  await withServer(async ({ server }) => {
    const client = await connect(server.port);
    await client.next();
    client.send(envelope('pair.request', { code: '000000', device: 'x' }, 'mobile'));
    const reply = await client.waitFor('pair.err');
    assert.equal(reply.type, 'pair.err');
    client.close();
  });
});

test('malformed frames get a hello.err reply', async () => {
  await withServer(async ({ server }) => {
    const client = await connect(server.port);
    await client.next();
    client.socket.send('{ not json');
    const reply = await client.waitFor('hello.err');
    assert.equal(reply.type, 'hello.err');
    client.close();
  });
});

test('AI status starts empty and stores a key encrypted out of config.json', async () => {
  await withServer(async ({ server, dir }) => {
    const before = await fetch(`http://127.0.0.1:${server.port}/api/ai`).then((r) => r.json());
    assert.equal(before.hasKey, false);
    assert.equal(before.providers.length, 4);

    const saved = await fetch(`http://127.0.0.1:${server.port}/api/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'groq', key: 'gsk_test_key_1234567890' }),
    }).then((r) => r.json());
    assert.equal(saved.hasKey, true);
    assert.equal(saved.provider, 'groq');

    const after = await fetch(`http://127.0.0.1:${server.port}/api/ai`).then((r) => r.json());
    assert.equal(after.hasKey, true);
    assert.ok(!JSON.stringify(after).includes('gsk_test_key'));

    const config = fs.readFileSync(path.join(dir, 'config.json'), 'utf8');
    assert.ok(!config.includes('gsk_test_key'), 'the key must not be in config.json');

    const cleared = await fetch(`http://127.0.0.1:${server.port}/api/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: '' }),
    }).then((r) => r.json());
    assert.equal(cleared.hasKey, false);
  });
});

test('chat falls back to local commands when no AI key exists', async () => {
  await withServer(async ({ server }) => {
    await fetch(`http://127.0.0.1:${server.port}/api/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', enabled: true }),
    });
    const body = await fetch(`http://127.0.0.1:${server.port}/api/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'help' }),
    }).then((r) => r.json());
    assert.equal(body.fallback, 'no_key');
    assert.match(body.reply, /lock the pc/);
  });
});

test('voice settings and TTS status are exposed', async () => {
  await withServer(async ({ server }) => {
    const status = await fetch(`http://127.0.0.1:${server.port}/api/tts/status`).then((r) => r.json());
    assert.equal(status.engine, 'system');
    assert.equal(status.engines.length, 3);

    const saved = await fetch(`http://127.0.0.1:${server.port}/api/ai/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tts: { engine: 'xtts', language: 'tr' } }),
    }).then((r) => r.json());
    assert.equal(saved.engine, 'xtts');
    assert.equal(saved.language, 'tr');
    assert.equal(saved.ready.ok, false);
  });
});

test('TTS request without a working engine answers with a clear error', async () => {
  await withServer(async ({ server }) => {
    const response = await fetch(`http://127.0.0.1:${server.port}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello.' }),
    });
    if (process.platform === 'win32') {
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'audio/wav');
    } else {
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.ok, false);
      assert.equal(typeof body.error, 'string');
    }
  });
});


test('known token reconnects without pairing again', async () => {
  await withServer(async ({ server }) => {
    const state = await fetch(`http://127.0.0.1:${server.port}/api/state`).then((r) => r.json());
    const first = await connect(server.port);
    await first.next();
    first.send(envelope('pair.request', { code: state.pairingCode, device: 'phone' }, 'mobile'));
    const paired = await first.waitFor('pair.ok');
    first.close();

    const second = await connect(server.port);
    await second.waitFor('hello.ok');
    second.send(envelope('hello', { device: 'phone' }, 'mobile', { token: paired.payload.token }));
    const hello = await second.waitFor('hello.ok');
    assert.equal(hello.payload.paired, true);
    second.close();
  });
});
