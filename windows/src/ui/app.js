/* feX dashboard logic — talks to the local agent HTTP API. */

const $ = (id) => document.getElementById(id);

let state = null;

async function api(path, options) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}

function setConn(ok, label) {
  const dot = $('conn-dot');
  dot.className = `dot ${ok ? 'is-ok' : 'is-err'}`;
  $('conn-label').textContent = label;
}

function fmtUptime(seconds) {
  const s = Number(seconds ?? 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

function fmtTime(ts) {
  const d = new Date(Number(ts));
  return d.toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

async function loadState() {
  state = await api('/api/state');
  $('device-name').textContent = state.name ?? 'Desktop agent';
  $('device-sub').textContent = state.host ? `${state.host}:${state.port} · local network` : 'local network bridge';
  $('st-paired').textContent = state.paired ? 'paired with a phone' : 'waiting for a phone';
  $('st-host').textContent = `${state.host ?? '—'}:${state.port ?? '—'}`;
  $('st-mac').textContent = state.mac ?? 'not found';
  $('st-protocol').textContent = `v${state.protocol}`;
  $('st-uptime').textContent = fmtUptime(state.uptimeSec);
  $('pair-code').textContent = state.pairingCode ?? '------';
  if (document.activeElement !== $('wol-mac')) $('wol-mac').value = state.mac ?? '';
  if (document.activeElement !== $('set-mac')) $('set-mac').value = state.mac ?? '';
  if (state.ai) {
    $('ai-provider').value = state.ai.provider ?? 'gemini';
    if (document.activeElement !== $('ai-model')) $('ai-model').value = state.ai.model ?? '';
    if (document.activeElement !== $('ai-endpoint')) $('ai-endpoint').value = state.ai.endpoint ?? '';
    $('ai-key-state').textContent = state.ai.hasKey ? 'saved and encrypted' : state.ai.needsKey ? 'not set' : 'not needed';
  }
  if (state.tts) {
    $('tts-engine').value = state.tts.engine ?? 'system';
    if (document.activeElement !== $('tts-server')) $('tts-server').value = state.tts.serverUrl ?? '';
    if (document.activeElement !== $('tts-voice')) $('tts-voice').value = state.tts.voicePath ?? '';
    const cache = state.tts.cache ?? { clips: 0, bytes: 0 };
    const ready = state.tts.ready?.ok ? 'ready' : state.tts.ready?.reason ?? 'not ready';
    $('tts-hint').textContent = `${state.tts.engineLabel} · ${ready} · ${cache.clips} cached clips`;
  }
  $('set-launch').checked = Boolean(state.launchAtLogin);
  $('set-shell').checked = Boolean(state.allowShell);
  $('set-gh-autosubmit').checked = Boolean(state.github?.autoSubmit);
  if (document.activeElement !== $('set-gh-repo')) $('set-gh-repo').value = state.github?.repo ?? '';
  setConn(true, state.paired ? 'phone paired' : 'ready');
}

async function loadHistory(query = '') {
  const suffix = query ? `?q=${encodeURIComponent(query)}&limit=200` : '?limit=200';
  const { messages } = await api(`/api/history${suffix}`);
  const log = $('chat-log');
  log.replaceChildren();
  const ordered = [...messages].reverse();
  for (const message of ordered) {
    const bubble = document.createElement('div');
    bubble.className = `bubble ${message.role === 'user' ? 'is-user' : 'is-bot'}`;
    bubble.textContent = message.text;
    const time = document.createElement('time');
    time.textContent = `${fmtTime(message.ts)} · ${message.origin}${message.source ? ` · ${message.source}` : ''}`;
    bubble.append(time);
    log.append(bubble);
  }
  if (ordered.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No messages yet. Say or type something.';
    log.append(empty);
  }
  log.scrollTop = log.scrollHeight;

  const list = $('history-list');
  list.replaceChildren();
  for (const message of messages) {
    const item = document.createElement('li');
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `${fmtTime(message.ts)}\n${message.origin}`;
    const text = document.createElement('span');
    text.textContent = message.text;
    item.append(meta, text);
    list.append(item);
  }
  if (messages.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = 'No stored messages.';
    list.append(empty);
  }
}

async function loadLogs() {
  const { file, lines } = await api('/api/logs');
  $('log-output').textContent = lines.length
    ? `${file}\n\n${lines.join('\n')}`
    : 'No errors logged. Good news.';
}

async function runAction(action) {
  const result = await api('/api/task', { method: 'POST', body: JSON.stringify({ action }) });
  $('quick-output').textContent = JSON.stringify(result, null, 2);
}

// --- wire up navigation -------------------------------------------------
$('nav').addEventListener('click', async (event) => {
  const button = event.target.closest('.nav-item');
  if (!button) return;
  for (const item of document.querySelectorAll('.nav-item')) item.classList.toggle('is-active', item === button);
  for (const view of document.querySelectorAll('.view')) {
    view.classList.toggle('is-active', view.id === `view-${button.dataset.view}`);
  }
  if (button.dataset.view === 'logs') await loadLogs().catch(() => {});
  if (button.dataset.view === 'history') await loadHistory($('history-search').value.trim()).catch(() => {});
});

$('btn-refresh').addEventListener('click', () => {
  loadState().catch(() => setConn(false, 'agent offline'));
  loadHistory($('history-search').value.trim()).catch(() => {});
});

$('btn-new-code').addEventListener('click', async () => {
  await api('/api/pair-code', { method: 'POST' });
  await loadState();
});

$('btn-unpair').addEventListener('click', async () => {
  await api('/api/unpair', { method: 'POST' });
  await loadState();
});

$('btn-wol').addEventListener('click', async () => {
  const mac = $('wol-mac').value.trim();
  try {
    const result = await api('/api/wol', { method: 'POST', body: JSON.stringify({ mac }) });
    $('wol-hint').textContent = `Magic packet sent to ${result.mac ?? mac} from ${result.targets?.join(', ')}.`;
  } catch (error) {
    $('wol-hint').textContent = `Could not send: ${error.message}`;
  }
});

$('quick-actions').addEventListener('click', (event) => {
  const chip = event.target.closest('.chip');
  if (chip) runAction(chip.dataset.action).catch((error) => ($('quick-output').textContent = error.message));
});

$('chat-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('chat-input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  await api('/api/task', { method: 'POST', body: JSON.stringify({ action: 'power.status' }) }).catch(() => {});
  const response = await fetch('/api/history', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  }).catch(() => null);
  if (response) {
    const body = await response.json().catch(() => ({}));
    $('chat-hint').textContent =
      body.fallback && body.fallback !== 'disabled' && body.fallback !== 'no_key'
        ? `${body.fallback === 'rate_limit' ? 'Provider rate limit reached' : 'Provider unavailable'}. Local commands answered. Add or check the AI key in Settings.`
        : body.fallback === 'no_key'
          ? 'Answer from local commands. Add an AI key in Settings for smart replies.'
          : 'Text chat is stored locally in fex.db with the phone history.';
  }
  await loadHistory();
});

// --- AI provider -------------------------------------------------------
$('ai-provider').addEventListener('change', () => {
  const presets = {
    gemini: { model: 'gemini-2.0-flash', endpoint: 'https://generativelanguage.googleapis.com/v1beta' },
    openai: { model: 'gpt-4o-mini', endpoint: 'https://api.openai.com/v1' },
    groq: { model: 'llama-3.3-70b-versatile', endpoint: 'https://api.groq.com/openai/v1' },
    ollama: { model: 'llama3.1', endpoint: 'http://127.0.0.1:11434/v1' },
  };
  const preset = presets[$('ai-provider').value];
  if (preset) {
    $('ai-model').value = preset.model;
    $('ai-endpoint').value = preset.endpoint;
  }
});

$('btn-save-ai').addEventListener('click', async () => {
  const body = {
    provider: $('ai-provider').value,
    model: $('ai-model').value.trim(),
    endpoint: $('ai-endpoint').value.trim(),
  };
  const key = $('ai-key').value.trim();
  if (key) body.key = key;
  try {
    const status = await api('/api/ai', { method: 'POST', body: JSON.stringify(body) });
    $('ai-key').value = '';
    $('ai-hint').textContent = status.hasKey || !status.needsKey ? 'Saved. Smart answers are on.' : 'Saved, but no key is set yet.';
    await loadState();
  } catch (error) {
    $('ai-hint').textContent = `Could not save: ${error.message}`;
  }
});

$('btn-clear-ai').addEventListener('click', async () => {
  await api('/api/ai', { method: 'POST', body: JSON.stringify({ key: '' }) });
  $('ai-hint').textContent = 'Key removed. Local commands answer all messages.';
  await loadState();
});

$('btn-test-ai').addEventListener('click', async () => {
  $('ai-hint').textContent = 'Asking the provider…';
  const result = await api('/api/ai/test', { method: 'POST', body: JSON.stringify({ text: 'Reply with one short sentence.' }) });
  $('ai-hint').textContent = result.ok
    ? `Answer: ${result.text}`
    : `${result.error} (${result.code})`;
});

// --- voice -------------------------------------------------------------
$('tts-engine').addEventListener('change', () => {
  const presets = { system: '', xtts: 'http://127.0.0.1:8020', f5: 'http://127.0.0.1:7860' };
  $('tts-server').value = presets[$('tts-engine').value] ?? '';
});

$('btn-save-tts').addEventListener('click', async () => {
  const status = await api('/api/ai/settings', {
    method: 'POST',
    body: JSON.stringify({
      tts: {
        engine: $('tts-engine').value,
        serverUrl: $('tts-server').value.trim(),
        voicePath: $('tts-voice').value.trim(),
      },
    }),
  });
  $('tts-hint').textContent = `${status.engineLabel} · ${status.ready.ok ? 'ready' : status.ready.reason}`;
  await loadState();
});

$('btn-test-tts').addEventListener('click', async () => {
  $('tts-hint').textContent = 'Rendering a sample…';
  try {
    const response = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'feX is ready. This is my voice.' }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      $('tts-hint').textContent = body.error ?? 'The voice engine is not ready.';
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    await new Audio(url).play().catch(() => {});
    $('tts-hint').textContent = `Rendered ${response.headers.get('X-FeX-Engine') ?? 'clip'}${response.headers.get('X-FeX-Cached') === 'true' ? ' from cache' : ''}.`;
  } catch (error) {
    $('tts-hint').textContent = error.message;
  }
});

$('btn-prerender').addEventListener('click', async () => {
  $('tts-hint').textContent = 'Caching common phrases…';
  const result = await api('/api/tts/prerender', { method: 'POST', body: JSON.stringify({}) });
  $('tts-hint').textContent = `${result.ok} of ${result.total} phrases cached.`;
  await loadState();
});

$('btn-clear-cache').addEventListener('click', async () => {
  await api('/api/tts/clear', { method: 'POST' });
  await loadState();
});

$('btn-send-settings').addEventListener('click', async () => {
  const result = await api('/api/settings/push', { method: 'POST', body: JSON.stringify({ includeKey: false }) });
  $('sync-hint').textContent = result.ok
    ? `Sent to ${result.sent} phone. The key stays on this PC unless you send it with the key.`
    : 'No paired phone is connected.';
});

$('history-search').addEventListener('input', (event) => {
  loadHistory(event.target.value.trim()).catch(() => {});
});

$('btn-clear-history').addEventListener('click', async () => {
  await api('/api/history', { method: 'DELETE' });
  await loadHistory();
});

$('btn-save-settings').addEventListener('click', async () => {
  const patch = {
    mac: $('set-mac').value.trim() || undefined,
    launchAtLogin: $('set-launch').checked,
    allowShell: $('set-shell').checked,
    github: {
      repo: $('set-gh-repo').value.trim() || undefined,
      autoSubmit: $('set-gh-autosubmit').checked,
      token: $('set-gh-token').value || undefined,
    },
  };
  await api('/api/config', { method: 'POST', body: JSON.stringify(patch) });
  $('set-gh-token').value = '';
  $('settings-hint').textContent = 'Saved.';
  await loadState();
});

$('btn-report').addEventListener('click', async () => {
  const { issueUrl } = await api('/api/crash', {
    method: 'POST',
    body: JSON.stringify({ message: 'Reported from dashboard', context: {} }),
  });
  window.open(issueUrl, '_blank');
});

$('btn-speak').addEventListener('click', async () => {
  const result = await api('/api/speak', {
    method: 'POST',
    body: JSON.stringify({ text: 'feX is ready.' }),
  });
  if (!result.ok) $('settings-hint').textContent = result.error ?? 'Speech failed.';
});

// --- live updates over the local WebSocket ------------------------------
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${proto}://${location.host}/ws`);
  socket.addEventListener('open', () => setConn(true, state?.paired ? 'phone paired' : 'ready'));
  socket.addEventListener('close', () => {
    setConn(false, 'reconnecting…');
    setTimeout(connect, 2500);
  });
  socket.addEventListener('message', (event) => {
    try {
      const message = JSON.parse(event.data);
      if (message.type === 'state') loadState().catch(() => {});
      if (message.type === 'history.append') loadHistory($('history-search').value.trim()).catch(() => {});
    } catch {
      /* ignore malformed frames */
    }
  });
}

loadState().catch(() => setConn(false, 'agent offline'));
loadHistory().catch(() => {});
connect();
setInterval(() => {
  fetch('/api/state').then(() => setConn(true, state?.paired ? 'phone paired' : 'ready')).catch(() => setConn(false, 'agent offline'));
}, 20000);
