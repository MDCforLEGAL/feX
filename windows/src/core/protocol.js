/**
 * feX protocol helpers.
 * Mirrors shared/protocol/feX-protocol.json. Keep both files in sync.
 */
import { randomUUID } from 'node:crypto';

export const PROTOCOL_VERSION = 1;
export const DISCOVERY_PORT = 41234;
export const CONTROL_PORT = 47800;
export const WS_PATH = '/ws';
export const WOL_PORTS = [9, 7];

export const ORIGINS = ['mobile', 'windows'];

export const MESSAGE_TYPES = [
  'hello',
  'hello.ok',
  'hello.err',
  'pair.request',
  'pair.ok',
  'pair.err',
  'ping',
  'pong',
  'state.get',
  'state',
  'task.run',
  'task.result',
  'history.append',
  'history.sync',
  'history.page',
  'chat.send',
  'chat.reply',
  'voice.say',
  'voice.tts',
  'voice.audio',
  'settings.push',
  'settings.ok',
  'error.report',
];

export const ACTIONS = [
  'app.launch',
  'url.open',
  'system.lock',
  'system.sleep',
  'system.shutdown',
  'system.restart',
  'system.volume',
  'media.playpause',
  'process.list',
  'power.status',
  'shell.run',
];

/** Build a protocol envelope. */
export function envelope(type, payload = {}, from = 'windows', extra = {}) {
  return {
    v: PROTOCOL_VERSION,
    id: randomUUID(),
    type,
    ts: Date.now(),
    from,
    payload: payload ?? {},
    ...extra,
  };
}

/**
 * Validate an incoming frame.
 * Returns { ok: true, message } or { ok: false, reason }.
 */
export function parseEnvelope(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'frame is not text' };
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid json' };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'not an object' };
  }
  if (value.v !== PROTOCOL_VERSION) return { ok: false, reason: 'unsupported protocol version' };
  if (typeof value.id !== 'string' || value.id.length === 0) return { ok: false, reason: 'missing id' };
  if (!MESSAGE_TYPES.includes(value.type)) return { ok: false, reason: `unknown type: ${value.type}` };
  if (!ORIGINS.includes(value.from)) return { ok: false, reason: 'invalid origin' };
  if (value.payload !== undefined && (typeof value.payload !== 'object' || value.payload === null)) {
    return { ok: false, reason: 'payload must be an object' };
  }
  return {
    ok: true,
    message: {
      ...value,
      ts: typeof value.ts === 'number' ? value.ts : Date.now(),
      payload: value.payload ?? {},
    },
  };
}

/** Validate a task action name and its arguments. */
export function validateTask(action, args = {}) {
  if (typeof action !== 'string' || !ACTIONS.includes(action)) {
    return { ok: false, error: `unsupported_action: ${String(action)}` };
  }
  if (args !== null && typeof args !== 'object') {
    return { ok: false, error: 'invalid_args: args must be an object' };
  }
  const a = args ?? {};
  switch (action) {
    case 'app.launch':
      if (typeof a.target !== 'string' || a.target.trim() === '') {
        return { ok: false, error: 'invalid_args: target is required' };
      }
      return { ok: true };
    case 'url.open':
      if (typeof a.url !== 'string' || !/^https?:\/\//i.test(a.url)) {
        return { ok: false, error: 'invalid_args: http(s) url is required' };
      }
      return { ok: true };
    case 'system.volume': {
      const level = Number(a.level);
      if (!Number.isFinite(level) || level < 0 || level > 100) {
        return { ok: false, error: 'invalid_args: level must be 0-100' };
      }
      return { ok: true };
    }
    case 'shell.run':
      if (typeof a.command !== 'string' || a.command.trim() === '') {
        return { ok: false, error: 'invalid_args: command is required' };
      }
      return { ok: true };
    default:
      return { ok: true };
  }
}

/** Normalize a MAC address to AA:BB:CC:DD:EE:FF, or return null. */
export function normalizeMac(input) {
  if (typeof input !== 'string') return null;
  const hex = input.replace(/[^0-9a-fA-F]/g, '');
  if (hex.length !== 12) return null;
  const pairs = hex.match(/.{2}/g);
  return pairs ? pairs.map((p) => p.toUpperCase()).join(':') : null;
}

/** True when the text looks like a chat message that history can store. */
export function isHistoryMessage(value) {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    ['user', 'assistant', 'system'].includes(value.role) &&
    typeof value.text === 'string' &&
    ORIGINS.includes(value.origin)
  );
}
