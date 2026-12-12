/**
 * Local control surface of the Windows agent.
 * One HTTP server serves the dashboard; the same port upgrades /ws for the phone.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { WebSocketServer } from 'ws';
import { envelope, parseEnvelope, validateTask, WS_PATH, PROTOCOL_VERSION } from './protocol.js';
import { loadConfig, saveConfig, newPairingCode } from './config.js';
import { log, issueUrl, crashRecord, pruneLogs, logDir } from './logger.js';
import { runTask, powerStatus } from './tasks.js';
import { sendWol, primaryAddress, primaryMac } from './wol.js';
import { parseCommand, describeResult } from './commands.js';
import { askAi, aiStatus, normalizeAiConfig, PROVIDERS } from './ai.js';
import { synthesize, prerender, ttsStatus, clearCache, normalizeTtsConfig, DEFAULT_PHRASES } from './tts.js';
import { getSecret, setSecret, deleteSecret, hasSecret, SECRET_NAMES } from './securestore.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(here, '..', 'ui');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
};

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('invalid json body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, urlPath) {
  const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const target = path.resolve(UI_DIR, relative);
  if (!target.startsWith(UI_DIR)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.readFile(target, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(target)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
}

function speak(text) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: 'unsupported_platform: speech needs Windows' });
      return;
    }
    const safe = String(text).replace(/['"]/g, ' ').slice(0, 800);
    const script = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Speak('${safe}')`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 60000, windowsHide: true },
      (error, _stdout, stderr) => {
        if (error) resolve({ ok: false, error: (stderr || error.message).slice(0, 500) });
        else resolve({ ok: true });
      },
    );
  });
}

/**
 * Start the agent HTTP + WebSocket server.
 * options: { port, configFile, uiDir, allowShell }
 */
export async function startServer(options = {}) {
  const configFile = options.configFile;
  let config = loadConfig(configFile);
  const history = options.history;
  const clients = new Set();
  const events = [];
  let aiKey = await getSecret(SECRET_NAMES.ai);

  if (!config.pairingCode) {
    config = { ...config, pairingCode: newPairingCode() };
    saveConfig(config, configFile);
  }

  const info = () => ({
    name: os.hostname(),
    host: primaryAddress(),
    port: config.port,
    mac: config.mac ?? primaryMac(),
    paired: Boolean(config.token),
    app: '0.1.0',
    os: `${os.type()} ${os.release()}`,
  });

  const record = (level, message, context) => {
    const entry = { ts: Date.now(), level, message, context };
    events.push(entry);
    if (events.length > 100) events.shift();
    if (level === 'error') log.error(message, context);
    else if (level === 'warn') log.warn(message, context);
    else log.info(message, context);
  };

  function broadcast(type, payload) {
    const frame = JSON.stringify(envelope(type, payload, 'windows'));
    for (const socket of clients) {
      if (socket.readyState === 1) socket.send(frame);
    }
  }

  function pushHistory(message) {
    try {
      const stored = history.add(message);
      broadcast('history.append', { message: stored });
      return stored;
    } catch (error) {
      log.warn('history append failed', { error: error.message });
      return null;
    }
  }

  /** Run the AI provider, or report why local commands must answer instead. */
  async function answerWithAi(text) {
    const cfg = normalizeAiConfig(config.ai);
    if (!cfg.enabled) return { ok: false, code: 'disabled' };
    const needKey = PROVIDERS[cfg.provider].needsKey;
    if (needKey && !aiKey) return { ok: false, code: 'no_key' };
    const historyRows = history
      .recent(8)
      .reverse()
      .map((row) => ({ role: row.role, text: row.text }));
    const result = await askAi({ config: cfg, key: aiKey, text, history: historyRows });
    if (result.ok) record('info', 'ai answer', { provider: cfg.provider });
    else record('warn', `ai fallback: ${result.code}`, { provider: cfg.provider });
    return result;
  }

  async function handleCommandText(text, origin, source, { recordUser = true } = {}) {
    const userMessage = recordUser ? pushHistory({ role: 'user', text, origin, source }) : null;
    const intent = parseCommand(text);
    let result = null;
    let replyText;
    if (intent.kind === 'task') {
      result = await runTask(intent.action, intent.args, { allowShell: config.allowShell ?? false });
      replyText = result.ok ? intent.say ?? describeResult(result) : describeResult(result);
      record(result.ok ? 'info' : 'warn', `chat command: ${intent.action}`, { ok: result.ok });
    } else {
      replyText = intent.text;
    }
    const reply = pushHistory({ role: 'assistant', text: replyText, origin: 'windows', source: 'task' });
    return { userMessage, reply, replyText, result };
  }

  async function handleMessage(socket, message) {
    const { type, payload } = message;
    const reply = (t, p) => socket.send(JSON.stringify(envelope(t, p, 'windows')));

    if (type === 'ping') {
      reply('pong', { echo: message.id });
      return;
    }

    if (type === 'hello') {
      const supplied = message.token ?? payload.token ?? socket.fexToken;
      if (config.token && supplied === config.token) {
        socket.fexPaired = true;
        socket.fexToken = config.token;
        reply('hello.ok', { ...info(), capabilities: CAPABILITIES, paired: true });
        record('info', `paired client connected: ${payload.device ?? 'unknown device'}`, {});
        broadcastEvent();
      } else if (!config.token) {
        socket.fexPaired = false;
        reply('hello.ok', { ...info(), capabilities: CAPABILITIES, paired: false });
      } else {
        reply('hello.err', { reason: 'not_paired' });
      }
      return;
    }

    if (type === 'pair.request') {
      const code = String(payload.code ?? '').trim();
      if (code !== config.pairingCode && code !== config.token) {
        reply('pair.err', { reason: 'wrong_code' });
        record('warn', 'pairing failed: wrong code', {});
        return;
      }
      const token = randomUUID();
      config = {
        ...config,
        token,
        pairingCode: newPairingCode(),
        pairedDevices: [
          ...config.pairedDevices.filter((d) => d.name !== payload.device),
          { name: payload.device ?? 'mobile', token, pairedAt: Date.now() },
        ],
      };
      saveConfig(config, configFile);
      socket.fexPaired = true;
      socket.fexToken = token;
      reply('pair.ok', { token });
      record('info', `device paired: ${payload.device ?? 'mobile'}`, {});
      broadcastEvent();
      return;
    }

    if (!socket.fexPaired) {
      reply('hello.err', { reason: 'not_paired' });
      return;
    }

    switch (type) {
      case 'state.get':
        reply('state', { ...publicState(), volume: null });
        break;

      case 'task.run': {
        const action = String(payload.action ?? '');
        const check = validateTask(action, payload.args ?? {});
        if (!check.ok) {
          reply('task.result', { ok: false, action, error: check.error });
          record('warn', `task rejected: ${check.error}`, {});
          return;
        }
        record('info', `task: ${action}`, payload.args ?? {});
        const result = await runTask(action, payload.args ?? {}, { allowShell: config.allowShell ?? false });
        reply('task.result', result);
        pushHistory({
          role: 'assistant',
          text: result.ok ? `Ran ${action}` : `Failed ${action}: ${result.error ?? 'unknown error'}`,
          origin: 'mobile',
          source: 'task',
          meta: { action, ok: result.ok },
        });
        broadcastEvent();
        break;
      }

      case 'history.append': {
        const stored = pushHistory(payload.message ?? {});
        if (!stored) reply('task.result', { ok: false, action: 'history.append', error: 'invalid_message' });
        break;
      }

      case 'history.sync': {
        const messages = history.newerThan(Number(payload.since ?? 0), Math.min(Number(payload.limit ?? 200), 500));
        reply('history.page', { messages });
        break;
      }

      case 'chat.send': {
        const text = String(payload.text ?? '').slice(0, 2000);
        if (!text.trim()) {
          reply('chat.reply', { text: 'That message was empty.', ok: false });
          return;
        }
        const ai = await answerWithAi(text);
        if (ai.ok) {
          pushHistory({ role: 'user', text, origin: 'mobile', source: payload.source ?? 'text' });
          pushHistory({ role: 'assistant', text: ai.text, origin: 'windows', source: 'ai' });
          reply('chat.reply', { text: ai.text, source: 'ai', ok: true });
          broadcastEvent();
          break;
        }
        const outcome = await handleCommandText(text, 'mobile', payload.source ?? 'text');
        reply('chat.reply', {
          text: outcome.replyText,
          action: outcome.result?.action ?? null,
          ok: outcome.result?.ok ?? null,
          fallback: ai.code ?? 'disabled',
        });
        break;
      }

      case 'voice.tts': {
        const text = String(payload.text ?? '').slice(0, 800);
        const result = await synthesize(text, config.tts);
        if (!result.ok) {
          reply('task.result', { ok: false, action: 'voice.tts', error: result.error });
          break;
        }
        const audio = fs.readFileSync(result.path).toString('base64');
        reply('voice.audio', {
          id: message.id,
          text,
          engine: result.engine,
          cached: result.cached,
          mime: 'audio/wav',
          audio,
        });
        break;
      }

      case 'settings.push': {
        const incoming = payload.ai ?? {};
        if (typeof incoming.key === 'string' && incoming.key.trim()) {
          await setSecret(SECRET_NAMES.ai, incoming.key.trim());
          aiKey = incoming.key.trim();
        }
        config = {
          ...config,
          ai: normalizeAiConfig({ ...config.ai, ...incoming }),
          tts: incoming.tts ? normalizeTtsConfig({ ...config.tts, ...incoming.tts }) : config.tts,
        };
        saveConfig(config, configFile);
        reply('settings.ok', { ai: publicState().ai, tts: publicState().tts });
        record('info', 'settings synced from phone', { provider: config.ai.provider });
        broadcastEvent();
        break;
      }

      case 'voice.say': {
        const text = String(payload.text ?? '').slice(0, 800);
        const result = await speak(text);
        reply('task.result', { ok: result.ok, action: 'voice.say', output: text, error: result.error });
        break;
      }

      case 'error.report': {
        record('error', 'client error report', { record: payload.record });
        break;
      }

      default:
        reply('hello.err', { reason: `unhandled_type: ${type}` });
    }
  }

  function broadcastEvent() {
    const state = publicState();
    const frame = JSON.stringify(envelope('state', state, 'windows'));
    for (const socket of clients) {
      if (socket.readyState === 1) socket.send(frame);
    }
  }

  function publicState() {
    return {
      ...powerStatus(),
      name: os.hostname(),
      host: primaryAddress(),
      port: config.port,
      mac: config.mac ?? primaryMac(),
      paired: Boolean(config.token),
      pairedDevices: config.pairedDevices.map((d) => ({ name: d.name, pairedAt: d.pairedAt })),
      allowShell: Boolean(config.allowShell),
      autoStart: Boolean(config.autoStart),
      launchAtLogin: Boolean(config.launchAtLogin),
      pairingCode: config.pairingCode,
      github: { repo: config.github?.repo, hasToken: Boolean(config.github?.token), autoSubmit: Boolean(config.github?.autoSubmit) },
      ai: aiStatus(config.ai, Boolean(aiKey)),
      tts: ttsStatus(config.tts),
      protocol: PROTOCOL_VERSION,
      app: '0.1.0',
    };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = url.pathname;

    try {
      if (pathname === '/api/state' && req.method === 'GET') return json(res, 200, publicState());
      if (pathname === '/api/history' && req.method === 'GET') {
        const query = url.searchParams.get('q');
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 100), 500);
        return json(res, 200, { messages: query ? history.search(query, limit) : history.recent(limit) });
      }
      if (pathname === '/api/history' && req.method === 'POST') {
        const body = await readBody(req);
        const text = String(body.text ?? '').trim();
        if (!text) return json(res, 400, { error: 'text is required' });
        const ai = await answerWithAi(text);
        if (ai.ok) {
          pushHistory({ role: 'user', text, origin: 'windows', source: 'text' });
          pushHistory({ role: 'assistant', text: ai.text, origin: 'windows', source: 'ai' });
          broadcastEvent();
          return json(res, 200, { ok: true, reply: ai.text, source: 'ai', action: null, taskOk: true });
        }
        const outcome = await handleCommandText(text, 'windows', 'text');
        broadcastEvent();
        return json(res, 200, {
          ok: true,
          reply: outcome.replyText,
          action: outcome.result?.action ?? null,
          taskOk: outcome.result?.ok ?? null,
          fallback: ai.code ?? 'disabled',
        });
      }

      if (pathname === '/api/ai' && req.method === 'GET') {
        return json(res, 200, { ...aiStatus(config.ai, Boolean(aiKey)), secureStorage: process.platform === 'win32' ? 'dpapi' : 'dev' });
      }
      if (pathname === '/api/ai' && req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.key === 'string') {
          const key = body.key.trim();
          if (key === '') {
            deleteSecret(SECRET_NAMES.ai);
            aiKey = null;
          } else {
            const stored = await setSecret(SECRET_NAMES.ai, key);
            if (!stored.ok) return json(res, 500, { error: 'Could not store the key securely.' });
            aiKey = key;
          }
        }
        config = { ...config, ai: normalizeAiConfig({ ...config.ai, ...body, enabled: true }) };
        saveConfig(config, configFile);
        record('info', 'ai settings updated', { provider: config.ai.provider, hasKey: Boolean(aiKey) });
        broadcastEvent();
        return json(res, 200, aiStatus(config.ai, Boolean(aiKey)));
      }
      if (pathname === '/api/ai/test' && req.method === 'POST') {
        const body = await readBody(req);
        const result = await askAi({
          config: config.ai,
          key: aiKey,
          text: String(body.text ?? 'Say hello in one short sentence.'),
        });
        return json(res, 200, { ...result, key: undefined });
      }
      if (pathname === '/api/tts/status' && req.method === 'GET') {
        return json(res, 200, ttsStatus(config.tts));
      }
      if (pathname === '/api/tts' && req.method === 'POST') {
        const body = await readBody(req);
        const text = String(body.text ?? '').slice(0, 800);
        if (!text.trim()) return json(res, 400, { error: 'text is required' });
        const result = await synthesize(text, config.tts);
        if (!result.ok) return json(res, 503, { ok: false, code: result.code, error: result.error });
        const audio = fs.readFileSync(result.path);
        res.writeHead(200, {
          'Content-Type': 'audio/wav',
          'Content-Length': audio.length,
          'X-FeX-Engine': result.engine,
          'X-FeX-Cached': String(result.cached),
          'Cache-Control': 'no-store',
        });
        return res.end(audio);
      }
      if (pathname === '/api/tts/prerender' && req.method === 'POST') {
        const body = await readBody(req).catch(() => ({}));
        const phrases = Array.isArray(body.phrases) && body.phrases.length ? body.phrases.slice(0, 40) : DEFAULT_PHRASES;
        return json(res, 200, await prerender(config.tts, phrases));
      }
      if (pathname === '/api/tts/clear' && req.method === 'POST') {
        clearCache();
        return json(res, 200, ttsStatus(config.tts));
      }
      if (pathname === '/api/settings/push' && req.method === 'POST') {
        const body = await readBody(req).catch(() => ({}));
        const payload = {
          ai: { ...normalizeAiConfig(config.ai), hasKey: Boolean(aiKey) },
          tts: normalizeTtsConfig(config.tts),
        };
        if (body.includeKey === true && aiKey) payload.ai.key = aiKey;
        const frame = JSON.stringify(envelope('settings.push', payload, 'windows'));
        let sent = 0;
        for (const socket of clients) {
          if (socket.fexPaired && socket.readyState === 1) {
            socket.send(frame);
            sent += 1;
          }
        }
        return json(res, 200, { ok: sent > 0, sent, includedKey: Boolean(payload.ai.key) });
      }
      if (pathname === '/api/ai/settings' && req.method === 'POST') {
        const body = await readBody(req);
        config = { ...config, tts: normalizeTtsConfig({ ...config.tts, ...(body.tts ?? {}) }) };
        saveConfig(config, configFile);
        broadcastEvent();
        return json(res, 200, ttsStatus(config.tts));
      }
      if (pathname === '/api/history' && req.method === 'DELETE') {
        history.clear();
        broadcastEvent();
        return json(res, 200, { ok: true });
      }
      if (pathname === '/api/events' && req.method === 'GET') return json(res, 200, { events });
      if (pathname === '/api/config' && req.method === 'POST') {
        const body = await readBody(req);
        const patch = {};
        if (typeof body.allowShell === 'boolean') patch.allowShell = body.allowShell;
        if (typeof body.mac === 'string') patch.mac = body.mac;
        if (typeof body.autoStart === 'boolean') patch.autoStart = body.autoStart;
        if (typeof body.launchAtLogin === 'boolean') patch.launchAtLogin = body.launchAtLogin;
        if (body.github && typeof body.github === 'object') {
          patch.github = {
            ...config.github,
            repo: typeof body.github.repo === 'string' ? body.github.repo : config.github.repo,
            autoSubmit: typeof body.github.autoSubmit === 'boolean' ? body.github.autoSubmit : config.github.autoSubmit,
            token: typeof body.github.token === 'string' && body.github.token ? body.github.token : config.github.token,
          };
        }
        config = { ...config, ...patch };
        saveConfig(config, configFile);
        record('info', 'settings updated', Object.keys(patch));
        broadcastEvent();
        return json(res, 200, publicState());
      }
      if (pathname === '/api/pair-code' && req.method === 'POST') {
        config = { ...config, pairingCode: newPairingCode() };
        saveConfig(config, configFile);
        broadcastEvent();
        return json(res, 200, { pairingCode: config.pairingCode });
      }
      if (pathname === '/api/unpair' && req.method === 'POST') {
        config = { ...config, token: null, pairedDevices: [], pairingCode: newPairingCode() };
        saveConfig(config, configFile);
        for (const socket of clients) socket.fexPaired = false;
        broadcastEvent();
        return json(res, 200, publicState());
      }
      if (pathname === '/api/wol' && req.method === 'POST') {
        const body = await readBody(req);
        const mac = body.mac ?? config.mac ?? primaryMac();
        try {
          const result = await sendWol(mac);
          return json(res, 200, { ok: true, ...result });
        } catch (error) {
          return json(res, 400, { ok: false, error: error.message });
        }
      }
      if (pathname === '/api/wol/test' && req.method === 'POST') {
        // Confirm the mobile side can reach this agent: sends the packet back to ourselves.
        return json(res, 200, { ok: true, note: 'use /api/wol to send a magic packet' });
      }
      if (pathname === '/api/task' && req.method === 'POST') {
        const body = await readBody(req);
        const result = await runTask(String(body.action ?? ''), body.args ?? {}, { allowShell: config.allowShell });
        record(result.ok ? 'info' : 'warn', `dashboard task: ${body.action}`, { ok: result.ok });
        return json(res, 200, result);
      }
      if (pathname === '/api/logs' && req.method === 'GET') {
        const files = fs.readdirSync(logDir()).sort().reverse().slice(0, 5);
        const file = files[0];
        const lines = file ? fs.readFileSync(path.join(logDir(), file), 'utf8').trim().split('\n').slice(-100).reverse() : [];
        return json(res, 200, { file: file ?? null, lines });
      }
      if (pathname === '/api/crash' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.cleanup) pruneLogs(config.logRetentionDays ?? 14);
        const recordValue = crashRecord(new Error(body.message ?? 'manual report'), body.context ?? {});
        return json(res, 200, { issueUrl: issueUrl(recordValue, config.github?.repo), record: recordValue });
      }
      if (pathname === '/api/speak' && req.method === 'POST') {
        const body = await readBody(req);
        return json(res, 200, await speak(String(body.text ?? '')));
      }
      if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
      return json(res, 404, { error: 'not_found' });
    } catch (error) {
      record('error', 'http request failed', { error: error.message, path: pathname });
      return json(res, 400, { error: error.message });
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== WS_PATH) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (socket) => {
    socket.fexPaired = false;
    clients.add(socket);
    socket.send(JSON.stringify(envelope('hello.ok', { ...info(), capabilities: CAPABILITIES, paired: Boolean(config.token) })));
    socket.on('message', (raw) => {
      const parsed = parseEnvelope(raw.toString());
      if (!parsed.ok) {
        socket.send(JSON.stringify(envelope('hello.err', { reason: parsed.reason }, 'windows')));
        return;
      }
      handleMessage(socket, parsed.message).catch((error) => {
        record('error', 'message handler failed', { error: error.message });
      });
    });
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
  });

  const port = options.port ?? config.port;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', resolve);
  });
  const actualPort = server.address().port;
  if (actualPort !== config.port) {
    config = { ...config, port: actualPort };
    saveConfig(config, configFile);
  }
  record('info', 'agent server started', { port: actualPort });

  return {
    port: actualPort,
    server,
    wss,
    publicState,
    info,
    getConfig: () => config,
    setConfig(next) {
      config = next;
      saveConfig(config, configFile);
      broadcastEvent();
    },
    pushHistory,
    broadcast,
    clients,
    close: async () => {
      for (const socket of clients) socket.close();
      wss.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export const CAPABILITIES = [
  'wol',
  'task.run',
  'state.get',
  'history.sync',
  'voice.say',
  'error.report',
];
