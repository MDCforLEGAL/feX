/**
 * Bring-your-own-key AI router.
 * Supported: Google Gemini, OpenAI, Groq and a local Ollama endpoint.
 * The key comes from the encrypted store and is never logged.
 */
import { log } from './logger.js';

export const PROVIDERS = {
  gemini: {
    label: 'Google Gemini',
    model: 'gemini-2.0-flash',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta',
    needsKey: true,
  },
  openai: {
    label: 'OpenAI',
    model: 'gpt-4o-mini',
    endpoint: 'https://api.openai.com/v1',
    needsKey: true,
  },
  groq: {
    label: 'Groq',
    model: 'llama-3.3-70b-versatile',
    endpoint: 'https://api.groq.com/openai/v1',
    needsKey: true,
  },
  ollama: {
    label: 'Ollama (local)',
    model: 'llama3.1',
    endpoint: 'http://127.0.0.1:11434/v1',
    needsKey: false,
  },
};

export const DEFAULT_SYSTEM_PROMPT = [
  'You are feX, a calm and precise desktop assistant.',
  'Answer in the same language the user writes in.',
  'Keep answers short: two sentences at most unless the user asks for detail.',
  'Do not invent actions. If a request needs a PC command, tell the user the exact command to say.',
].join(' ');

/** Fill missing provider fields with defaults. */
export function normalizeAiConfig(input = {}) {
  const provider = PROVIDERS[input.provider] ? input.provider : 'gemini';
  const preset = PROVIDERS[provider];
  return {
    provider,
    model: (input.model || preset.model).trim(),
    endpoint: (input.endpoint || preset.endpoint).trim().replace(/\/+$/, ''),
    language: input.language || 'en',
    enabled: Boolean(input.enabled),
  };
}

function classifyStatus(status) {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limit';
  if (status === 404) return 'bad_model';
  if (status >= 500) return 'provider_error';
  return 'http_error';
}

function trimHistory(messages, max = 12) {
  const list = Array.isArray(messages) ? messages : [];
  return list
    .filter((m) => m && typeof m.text === 'string' && ['user', 'assistant', 'system'].includes(m.role))
    .slice(-max)
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : m.role, content: m.text.slice(0, 4000) }));
}

/** Build the provider request: url, headers and body. */
export function buildRequest(config, userText, history = []) {
  const cfg = normalizeAiConfig(config);
  const past = trimHistory(history);
  const messages = [...past, { role: 'user', content: String(userText).slice(0, 4000) }];

  if (cfg.provider === 'gemini') {
    const url = `${cfg.endpoint}/models/${encodeURIComponent(cfg.model)}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: DEFAULT_SYSTEM_PROMPT }] },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      generationConfig: { temperature: 0.6, maxOutputTokens: 512 },
    };
    return { url, headers: { 'Content-Type': 'application/json' }, body, style: 'gemini' };
  }

  const url = `${cfg.endpoint}/chat/completions`;
  const body = {
    model: cfg.model,
    messages: [{ role: 'system', content: DEFAULT_SYSTEM_PROMPT }, ...messages],
    temperature: 0.6,
    max_tokens: 512,
  };
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.provider !== 'ollama') headers.Authorization = `Bearer ${config.key ?? ''}`;
  return { url, headers, body, style: 'openai' };
}

/** Read the answer text from a provider response. */
export function extractText(style, json) {
  if (!json || typeof json !== 'object') return '';
  if (style === 'gemini') {
    const parts = json.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) return parts.map((p) => p?.text ?? '').join('').trim();
    return '';
  }
  const message = json.choices?.[0]?.message?.content;
  if (typeof message === 'string') return message.trim();
  if (Array.isArray(message)) return message.map((p) => p?.text ?? '').join('').trim();
  return '';
}

/**
 * Ask the configured provider.
 * Returns { ok, text, code, error } and never throws.
 */
export async function askAi({ config = {}, key = null, text, history = [], fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
  const cfg = normalizeAiConfig(config);
  if (!text || !String(text).trim()) {
    return { ok: false, code: 'empty_input', error: 'Nothing to send.' };
  }
  if (PROVIDERS[cfg.provider].needsKey && !key) {
    return { ok: false, code: 'no_key', error: 'Add your API key in Settings to get smart answers.' };
  }
  if (typeof fetchImpl !== 'function') {
    return { ok: false, code: 'no_fetch', error: 'This runtime cannot reach the internet.' };
  }

  const request = buildRequest({ ...cfg, key }, text, history);
  const url = request.style === 'gemini' ? `${request.url}?key=${encodeURIComponent(key ?? '')}` : request.url;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller?.signal,
    });
    if (!response.ok) {
      const code = classifyStatus(response.status);
      log.warn('ai request rejected', { provider: cfg.provider, status: response.status, code });
      return {
        ok: false,
        code,
        error:
          code === 'rate_limit'
            ? 'The provider rate limit is reached. feX will use local commands for now.'
            : code === 'auth'
              ? 'The API key was refused. Check it in Settings.'
              : code === 'bad_model'
                ? 'The model name was not found. Check it in Settings.'
                : `The provider answered with status ${response.status}.`,
      };
    }
    const json = await response.json();
    const answer = extractText(request.style, json);
    if (!answer) return { ok: false, code: 'bad_response', error: 'The provider sent an empty answer.' };
    return { ok: true, text: answer, code: 'ok' };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    log.warn('ai request failed', { provider: cfg.provider, error: error?.message ?? 'unknown' });
    return {
      ok: false,
      code: aborted ? 'timeout' : 'network',
      error: aborted ? 'The provider did not answer in time.' : 'No connection to the provider.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Short status for the UI. Never includes the key. */
export function aiStatus(config, hasKey) {
  const cfg = normalizeAiConfig(config);
  return {
    provider: cfg.provider,
    providerLabel: PROVIDERS[cfg.provider].label,
    model: cfg.model,
    endpoint: cfg.endpoint,
    enabled: cfg.enabled && (hasKey || !PROVIDERS[cfg.provider].needsKey),
    hasKey: Boolean(hasKey),
    needsKey: PROVIDERS[cfg.provider].needsKey,
    providers: Object.entries(PROVIDERS).map(([id, value]) => ({ id, label: value.label, model: value.model, needsKey: value.needsKey })),
  };
}
