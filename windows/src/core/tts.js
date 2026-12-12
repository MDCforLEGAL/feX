/**
 * Voice output for the agent.
 *
 * Engines:
 *   system  - Windows SAPI voice, always available, no setup.
 *   xtts    - Coqui XTTS v2 server (zero-shot voice cloning, 17 languages).
 *   f5      - F5-TTS server (HTTP JSON API).
 *
 * A reference sample (10-30 s of clean speech) at assets/voices/custom_voice.wav
 * gives feX the same tone, cadence and accent everywhere.
 * Rendered clips are cached by text + voice + engine, so common phrases are
 * instant after the first run.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dataDir } from './config.js';
import { log } from './logger.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..', '..', '..');

export const ENGINES = {
  system: { label: 'Windows system voice', needsServer: false, clonesVoice: false },
  xtts: { label: 'Coqui XTTS v2 (voice cloning)', needsServer: true, clonesVoice: true, defaultUrl: 'http://127.0.0.1:8020' },
  f5: { label: 'F5-TTS (voice cloning)', needsServer: true, clonesVoice: true, defaultUrl: 'http://127.0.0.1:7860' },
};

export const DEFAULT_PHRASES = [
  'Yes.',
  'Done.',
  'Listening.',
  'I am here.',
  'One moment.',
  'The PC is on.',
  'Good morning.',
  'Good evening.',
  'That is not available right now.',
];

export const MIN_REFERENCE_SECONDS = 8;
export const MAX_REFERENCE_SECONDS = 32;

/** Default path of the user's reference sample. */
export function defaultVoicePath() {
  return path.join(REPO_ROOT, 'assets', 'voices', 'custom_voice.wav');
}

export function normalizeTtsConfig(input = {}) {
  const engine = ENGINES[input.engine] ? input.engine : 'system';
  const preset = ENGINES[engine];
  return {
    engine,
    serverUrl: (input.serverUrl || preset.defaultUrl || '').trim().replace(/\/+$/, ''),
    voicePath: (input.voicePath || defaultVoicePath()).trim(),
    language: input.language || 'en',
    maxChars: Math.min(Number(input.maxChars) || 600, 2000),
    speed: Math.min(Math.max(Number(input.speed) || 1, 0.5), 1.8),
  };
}

/** Read duration and format from a WAV buffer. Returns null when it is not PCM WAV. */
export function wavInfo(buffer) {
  if (!buffer || buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  let dataSize = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      channels = buffer.readUInt16LE(body + 2);
      sampleRate = buffer.readUInt32LE(body + 4);
      bits = buffer.readUInt16LE(body + 14);
    } else if (id === 'data') {
      dataSize = Math.min(size, buffer.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!sampleRate || !channels || !bits) return null;
  const seconds = dataSize / (sampleRate * channels * (bits / 8));
  return { sampleRate, channels, bits, seconds: Number(seconds.toFixed(2)) };
}

/** Check the reference voice sample. */
export function referenceVoiceInfo(file = defaultVoicePath()) {
  if (!fs.existsSync(file)) {
    return { exists: false, valid: false, path: file, seconds: 0, reason: 'The reference sample is missing.' };
  }
  let info = null;
  try {
    info = wavInfo(fs.readFileSync(file));
  } catch {
    info = null;
  }
  if (!info) {
    return { exists: true, valid: false, path: file, seconds: 0, reason: 'The file is not a PCM WAV file.' };
  }
  if (info.seconds < MIN_REFERENCE_SECONDS) {
    return { exists: true, valid: false, path: file, ...info, reason: `The sample is ${info.seconds}s. Use ${MIN_REFERENCE_SECONDS}-${MAX_REFERENCE_SECONDS}s.` };
  }
  if (info.seconds > MAX_REFERENCE_SECONDS) {
    return { exists: true, valid: false, path: file, ...info, reason: `The sample is ${info.seconds}s. Trim it to ${MIN_REFERENCE_SECONDS}-${MAX_REFERENCE_SECONDS}s.` };
  }
  return { exists: true, valid: true, path: file, ...info, reason: 'Ready.' };
}

export function cacheDir() {
  const dir = path.join(dataDir(), 'cache', 'tts');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Stable cache key: same text, voice and engine hit the same clip. */
export function cacheKey(text, config) {
  const cfg = normalizeTtsConfig(config);
  const key = `${cfg.engine}|${cfg.language}|${cfg.speed}|${cfg.voicePath}|${text}`;
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
}

export function cachedClip(text, config) {
  const file = path.join(cacheDir(), `${cacheKey(text, config)}.wav`);
  return fs.existsSync(file) ? file : null;
}

/** Fine when a Windows system voice is used or a cloning server is configured. */
export function ttsReady(config) {
  const cfg = normalizeTtsConfig(config);
  if (cfg.engine === 'system') return { ok: true, reason: 'Windows system voice.' };
  if (!cfg.serverUrl) return { ok: false, reason: 'Add the local voice server address.' };
  if (!ENGINES[cfg.engine].clonesVoice) return { ok: true, reason: 'Ready.' };
  const voice = referenceVoiceInfo(cfg.voicePath);
  if (!voice.valid) return { ok: false, reason: voice.reason };
  return { ok: true, reason: 'Cloning server configured.' };
}

/** Render with the Windows system voice to a file. */
function synthesizeSystem(text, cfg, outFile) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, code: 'unsupported_platform', error: 'The Windows system voice needs Windows.' });
      return;
    }
    const safeText = text.replace(/['"`]/g, ' ').slice(0, cfg.maxChars);
    const safePath = outFile.replace(/\\/g, '\\\\').replace(/'/g, "''");
    const script = [
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      `$s.Rate = ${Math.round((cfg.speed - 1) * 5)}`,
      `$s.SetOutputToWaveFile('${safePath}')`,
      `$s.Speak('${safeText.replace(/'/g, "''")}')`,
      '$s.Dispose()',
    ].join('; ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 60000 },
      (error, _stdout, stderr) => {
        if (error) resolve({ ok: false, code: 'engine_error', error: (stderr || error.message).slice(0, 500) });
        else resolve({ ok: true, path: outFile });
      },
    );
  });
}

/** Render with a cloning server that answers with audio/wav. */
async function synthesizeRemote(text, cfg, outFile) {
  const fetchImpl = globalThis.fetch;
  if (typeof fetchImpl !== 'function') return { ok: false, code: 'no_fetch', error: 'No fetch available.' };
  if (!cfg.serverUrl) return { ok: false, code: 'no_server', error: 'Add the local voice server address in Settings.' };
  const voice = referenceVoiceInfo(cfg.voicePath);
  if (!voice.valid) return { ok: false, code: 'no_reference', error: voice.reason };

  const endpoints =
    cfg.engine === 'xtts'
      ? [{ url: `${cfg.serverUrl}/tts_to_audio/`, body: { text, speaker_wav: cfg.voicePath, language: cfg.language, speed: cfg.speed } }]
      : [{ url: `${cfg.serverUrl}/api/tts`, body: { text, reference_audio: cfg.voicePath, language: cfg.language, speed: cfg.speed, format: 'wav' } }];

  let lastError = 'The voice server did not answer.';
  for (const endpoint of endpoints) {
    try {
      const response = await fetchImpl(endpoint.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(endpoint.body),
      });
      if (!response.ok) {
        lastError = `The voice server answered with status ${response.status}.`;
        continue;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!wavInfo(buffer)) {
        lastError = 'The voice server did not return WAV audio.';
        continue;
      }
      fs.writeFileSync(outFile, buffer);
      return { ok: true, path: outFile };
    } catch (error) {
      lastError = error?.message ?? lastError;
    }
  }
  return { ok: false, code: 'server_error', error: lastError };
}

/**
 * Speak text to a WAV file, using the cache when possible.
 * Returns { ok, path, cached, engine } or { ok:false, code, error }.
 */
export async function synthesize(text, config = {}) {
  const cfg = normalizeTtsConfig(config);
  const clean = String(text ?? '').trim();
  if (!clean) return { ok: false, code: 'empty_text', error: 'Nothing to say.' };
  const clipped = clean.slice(0, cfg.maxChars);

  const cached = cachedClip(clipped, cfg);
  if (cached) return { ok: true, path: cached, cached: true, engine: cfg.engine };

  const outFile = path.join(cacheDir(), `${cacheKey(clipped, cfg)}.wav`);
  const result = cfg.engine === 'system'
    ? await synthesizeSystem(clipped, cfg, outFile)
    : await synthesizeRemote(clipped, cfg, outFile);

  if (!result.ok) {
    log.warn('tts failed', { engine: cfg.engine, code: result.code, error: result.error });
    return { ...result, engine: cfg.engine };
  }
  return { ok: true, path: outFile, cached: false, engine: cfg.engine };
}

/** Render the common phrases so answers start instantly. */
export async function prerender(config = {}, phrases = DEFAULT_PHRASES) {
  const rendered = [];
  for (const phrase of phrases) {
    const result = await synthesize(phrase, config);
    rendered.push({ phrase, ok: result.ok, cached: Boolean(result.cached), error: result.error });
  }
  const okCount = rendered.filter((item) => item.ok).length;
  log.info('tts pre-render finished', { ok: okCount, total: rendered.length });
  return { total: rendered.length, ok: okCount, items: rendered };
}

/** Count and size of the cached clips. */
export function cacheStats() {
  const dir = cacheDir();
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.wav'));
  const bytes = files.reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
  return { clips: files.length, bytes };
}

/** Remove all cached clips. */
export function clearCache() {
  const dir = cacheDir();
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('.wav')) fs.unlinkSync(path.join(dir, name));
  }
  return true;
}

export function ttsStatus(config) {
  const cfg = normalizeTtsConfig(config);
  const voice = ENGINES[cfg.engine].clonesVoice ? referenceVoiceInfo(cfg.voicePath) : null;
  return {
    engine: cfg.engine,
    engineLabel: ENGINES[cfg.engine].label,
    serverUrl: cfg.serverUrl,
    voicePath: cfg.voicePath,
    language: cfg.language,
    speed: cfg.speed,
    reference: voice,
    ready: ttsReady(cfg),
    cache: cacheStats(),
    engines: Object.entries(ENGINES).map(([id, value]) => ({
      id,
      label: value.label,
      needsServer: value.needsServer,
      clonesVoice: value.clonesVoice,
      defaultUrl: value.defaultUrl ?? '',
    })),
  };
}
