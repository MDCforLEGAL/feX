/**
 * Structured local logger + GitHub issue reporter.
 * Logs go to <data>/logs/fex-YYYY-MM-DD.log as JSON lines.
 * Secrets are removed before anything is written or uploaded.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { dataDir } from './config.js';

const SECRET_PATTERNS = [
  /(gh[pousr]_[A-Za-z0-9]{20,})/g,
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi,
  /("?(?:token|password|secret|apiKey|api_key|authorization)"?\s*[:=]\s*"?)([^"\s,}\]]+)/gi,
];

/** Remove tokens, passwords and personal paths from text. */
export function sanitize(text) {
  let out = typeof text === 'string' ? text : String(text ?? '');
  out = out.replace(SECRET_PATTERNS[0], '[redacted-token]');
  out = out.replace(SECRET_PATTERNS[1], '$1[redacted]');
  out = out.replace(SECRET_PATTERNS[2], '$1[redacted]');
  const home = os.homedir();
  if (home) out = out.split(home).join('~');
  return out;
}

export function logDir() {
  const dir = path.join(dataDir(), 'logs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function todayFile() {
  const day = new Date().toISOString().slice(0, 10);
  return path.join(logDir(), `fex-${day}.log`);
}

/** Append one structured record to today's log file. */
export function writeLog(level, message, context = {}) {
  const record = {
    ts: new Date().toISOString(),
    level,
    message: sanitize(message),
    context: Object.fromEntries(
      Object.entries(context ?? {}).map(([key, value]) => [
        key,
        typeof value === 'string' ? sanitize(value) : value,
      ]),
    ),
    app: { name: 'feX-windows-agent', version: process.env.npm_package_version ?? '0.1.0' },
    runtime: { node: process.version, platform: process.platform, release: os.release() },
  };
  try {
    fs.appendFileSync(todayFile(), `${JSON.stringify(record)}\n`, { mode: 0o600 });
  } catch {
    /* logging must never break the agent */
  }
  return record;
}

export const log = {
  info: (message, context) => writeLog('info', message, context),
  warn: (message, context) => writeLog('warn', message, context),
  error: (message, context) => writeLog('error', message, context),
};

/** Turn an Error into a serializable record. */
export function crashRecord(error, context = {}) {
  const err = error instanceof Error ? error : new Error(String(error));
  return {
    ts: new Date().toISOString(),
    name: err.name,
    message: sanitize(err.message),
    stack: sanitize(err.stack ?? ''),
    context: Object.fromEntries(
      Object.entries(context).map(([key, value]) => [key, typeof value === 'string' ? sanitize(value) : value]),
    ),
    app: { name: 'feX-windows-agent', version: process.env.npm_package_version ?? '0.1.0' },
    runtime: { node: process.version, platform: process.platform, release: os.release() },
  };
}

/** Install process-wide handlers that write a log and print a short notice. */
export function installCrashHandlers({ onCrash } = {}) {
  const handle = (source) => (error) => {
    const record = writeLog('error', `${source}: ${error?.message ?? error}`, {
      stack: error?.stack ?? '',
      source,
    });
    if (typeof onCrash === 'function') {
      try {
        onCrash(record);
      } catch {
        /* ignore */
      }
    }
  };
  process.on('uncaughtException', handle('uncaughtException'));
  process.on('unhandledRejection', handle('unhandledRejection'));
  return () => {
    process.removeAllListeners('uncaughtException');
  };
}

/** Stable fingerprint so the same crash is not reported twice. */
export function fingerprint(record) {
  const base = `${record.name}:${record.message}:${(record.stack ?? '').split('\n')[1] ?? ''}`;
  return crypto.createHash('sha256').update(base).digest('hex').slice(0, 16);
}

/** Build a pre-filled GitHub issue URL. Works with no token at all. */
export function issueUrl(record, repo = 'MDCforLEGAL/feX') {
  const title = sanitize(`[crash] ${record.name}: ${record.message}`).slice(0, 120);
  const stack = [record.stack].flat().filter(Boolean).join('\n').slice(0, 4000);
  const body = [
    '### What happened',
    '',
    '```',
    sanitize(record.message ?? ''),
    '```',
    '',
    '### Stack trace',
    '',
    '```',
    stack || 'no stack trace',
    '```',
    '',
    '### Environment',
    '',
    `- Client: ${record.app?.name ?? 'feX'}`,
    `- Client version: ${record.app?.version ?? 'unknown'}`,
    `- Platform: ${record.runtime?.platform ?? process.platform} ${record.runtime?.release ?? os.release()}`,
    `- Runtime: ${record.runtime?.node ?? process.version}`,
    `- Time: ${record.ts ?? new Date().toISOString()}`,
    '',
    '<!-- Sent from the feX error reporter. Secrets were removed. -->',
  ].join('\n');
  const params = new URLSearchParams({ title, body, labels: 'bug,crash' });
  return `https://github.com/${repo}/issues/new?${params.toString()}`;
}

/**
 * Submit a crash record through the GitHub REST API.
 * Never throws. Returns { submitted, reason, url }.
 */
export async function submitIssue(record, { token, repo = 'MDCforLEGAL/feX', fetchImpl = globalThis.fetch } = {}) {
  if (!token) {
    return { submitted: false, reason: 'no_token', url: issueUrl(record, repo) };
  }
  if (typeof fetchImpl !== 'function') {
    return { submitted: false, reason: 'no_fetch', url: issueUrl(record, repo) };
  }
  const title = sanitize(`[crash] ${record.name}: ${record.message}`).slice(0, 120);
  const body = [
    `Crash at ${record.ts ?? new Date().toISOString()}`,
    '',
    '```',
    sanitize(record.stack ?? record.message ?? ''),
    '```',
    '',
    `- Client: ${record.app?.name ?? 'feX'} ${record.app?.version ?? ''}`,
    `- Platform: ${record.runtime?.platform ?? process.platform}`,
    `- Fingerprint: ${fingerprint(record)}`,
  ].join('\n');
  try {
    const response = await fetchImpl(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'feX-agent',
      },
      body: JSON.stringify({ title, body, labels: ['bug', 'crash'] }),
    });
    if (!response.ok) {
      return { submitted: false, reason: `http_${response.status}`, url: issueUrl(record, repo) };
    }
    const json = await response.json();
    return { submitted: true, reason: 'created', url: json.html_url ?? issueUrl(record, repo) };
  } catch (error) {
    return { submitted: false, reason: sanitize(error.message), url: issueUrl(record, repo) };
  }
}

/** Rate limiter: at most one report per fingerprint in the window. */
export function createReporter({ windowMs = 6 * 60 * 60 * 1000 } = {}) {
  const seen = new Map();
  return {
    canReport(record) {
      const key = fingerprint(record);
      const last = seen.get(key) ?? 0;
      if (Date.now() - last < windowMs) return false;
      seen.set(key, Date.now());
      return true;
    },
    async report(record, options) {
      if (!this.canReport(record)) return { submitted: false, reason: 'rate_limited', url: issueUrl(record, options?.repo) };
      return submitIssue(record, options);
    },
  };
}

/** Delete log files older than the retention window. */
export function pruneLogs(days = 14, now = Date.now()) {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const file of fs.readdirSync(logDir())) {
    const full = path.join(logDir(), file);
    try {
      if (fs.statSync(full).mtimeMs < cutoff) {
        fs.unlinkSync(full);
        removed += 1;
      }
    } catch {
      /* ignore unreadable files */
    }
  }
  return removed;
}
