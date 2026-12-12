import test from 'node:test';
import assert from 'node:assert/strict';
import { askAi, buildRequest, extractText, normalizeAiConfig, aiStatus, PROVIDERS } from '../src/core/ai.js';

test('normalizeAiConfig fills provider defaults', () => {
  assert.equal(normalizeAiConfig({ provider: 'gemini' }).model, PROVIDERS.gemini.model);
  assert.equal(normalizeAiConfig({ provider: 'openai' }).endpoint, 'https://api.openai.com/v1');
  assert.equal(normalizeAiConfig({ provider: 'nope' }).provider, 'gemini');
  assert.equal(normalizeAiConfig({ provider: 'ollama', endpoint: 'http://host:11434/v1/' }).endpoint, 'http://host:11434/v1');
});

test('buildRequest uses the Gemini generateContent shape', () => {
  const request = buildRequest({ provider: 'gemini', model: 'gemini-2.0-flash' }, 'hello');
  assert.match(request.url, /models\/gemini-2\.0-flash:generateContent$/);
  assert.equal(request.style, 'gemini');
  assert.equal(request.body.contents.at(-1).parts[0].text, 'hello');
  assert.ok(request.body.systemInstruction.parts[0].text.includes('feX'));
});

test('buildRequest uses the OpenAI chat shape with a bearer key', () => {
  const request = buildRequest({ provider: 'groq', key: 'gsk_secret' }, 'hi');
  assert.match(request.url, /\/chat\/completions$/);
  assert.equal(request.headers.Authorization, 'Bearer gsk_secret');
  assert.equal(request.body.messages[0].role, 'system');
  assert.equal(request.body.messages.at(-1).content, 'hi');
});

test('ollama needs no key and sends none', () => {
  const request = buildRequest({ provider: 'ollama' }, 'hi');
  assert.equal(request.headers.Authorization, undefined);
  assert.match(request.url, /127\.0\.0\.1:11434/);
});

test('extractText reads both provider shapes', () => {
  assert.equal(extractText('gemini', { candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'there' }] } }] }), 'Hello there');
  assert.equal(extractText('openai', { choices: [{ message: { content: 'Hi.' } }] }), 'Hi.');
  assert.equal(extractText('openai', {}), '');
});

test('askAi without a key returns no_key for hosted providers', async () => {
  const result = await askAi({ config: { provider: 'openai' }, key: null, text: 'hello' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'no_key');
});

test('askAi works without a key on ollama', async () => {
  const fakeFetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'Local answer.' } }] }) });
  const result = await askAi({ config: { provider: 'ollama' }, key: null, text: 'hello', fetchImpl: fakeFetch });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Local answer.');
});

test('askAi maps a rate limit answer', async () => {
  const fakeFetch = async () => ({ ok: false, status: 429 });
  const result = await askAi({ config: { provider: 'openai' }, key: 'k', text: 'hi', fetchImpl: fakeFetch });
  assert.equal(result.code, 'rate_limit');
  assert.match(result.error, /rate limit/i);
});

test('askAi maps a refused key', async () => {
  const fakeFetch = async () => ({ ok: false, status: 401 });
  const result = await askAi({ config: { provider: 'openai' }, key: 'k', text: 'hi', fetchImpl: fakeFetch });
  assert.equal(result.code, 'auth');
});

test('askAi survives a network error and an empty answer', async () => {
  const throwing = async () => {
    throw new Error('offline');
  };
  assert.equal((await askAi({ config: { provider: 'openai' }, key: 'k', text: 'hi', fetchImpl: throwing })).code, 'network');
  const empty = async () => ({ ok: true, json: async () => ({ choices: [] }) });
  assert.equal((await askAi({ config: { provider: 'openai' }, key: 'k', text: 'hi', fetchImpl: empty })).code, 'bad_response');
});

test('the Gemini key travels in the query string only', async () => {
  let seen = null;
  const fakeFetch = async (url, init) => {
    seen = { url, init };
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) };
  };
  await askAi({ config: { provider: 'gemini' }, key: 'AIzaTESTKEY', text: 'hi', fetchImpl: fakeFetch });
  assert.ok(seen.url.includes('key=AIzaTESTKEY'));
  assert.equal(seen.init.headers.Authorization, undefined);
  assert.ok(!JSON.stringify(seen.init.body).includes('AIzaTESTKEY'));
});

test('aiStatus reports masks and capabilities without the key', () => {
  const status = aiStatus({ provider: 'groq', enabled: true }, true);
  assert.equal(status.hasKey, true);
  assert.equal(status.enabled, true);
  assert.equal(status.providers.length, 4);
  assert.ok(!JSON.stringify(status).includes('sk-'));
  assert.equal(aiStatus({ provider: 'groq', enabled: true }, false).enabled, false);
});
