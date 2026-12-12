/**
 * Config + data folder handling for the Windows agent.
 * Everything stays on this machine. No cloud storage.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONTROL_PORT, DISCOVERY_PORT } from './protocol.js';

export const DEFAULT_CONFIG = {
  deviceName: os.hostname(),
  port: CONTROL_PORT,
  discoveryPort: DISCOVERY_PORT,
  pairingCode: null,
  token: null,
  pairedDevices: [],
  allowShell: false,
  autoStart: true,
  mac: null,
  startMinimized: true,
  launchAtLogin: true,
  ttsVoice: null,
  logRetentionDays: 14,
  github: { repo: 'MDCforLEGAL/feX', token: null, autoSubmit: false },
  // BYOK AI: the key is never stored here, only in the encrypted secret store.
  ai: { provider: 'gemini', model: '', endpoint: '', language: 'en', enabled: false },
  tts: { engine: 'system', serverUrl: '', voicePath: '', language: 'en', speed: 1 },
};

/** Resolve the data folder, creating it when missing. */
export function dataDir() {
  if (process.env.FEX_DATA_DIR) {
    fs.mkdirSync(process.env.FEX_DATA_DIR, { recursive: true });
    return process.env.FEX_DATA_DIR;
  }
  const base =
    process.platform === 'win32'
      ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
      : path.join(os.homedir(), '.config');
  const dir = path.join(base, 'feX');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function configPath() {
  return path.join(dataDir(), 'config.json');
}

/** Read config from disk and merge it over the defaults. */
export function loadConfig(file = configPath()) {
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    stored = {};
  }
  return {
    ...DEFAULT_CONFIG,
    ...stored,
    github: { ...DEFAULT_CONFIG.github, ...(stored.github ?? {}) },
    ai: { ...DEFAULT_CONFIG.ai, ...(stored.ai ?? {}) },
    tts: { ...DEFAULT_CONFIG.tts, ...(stored.tts ?? {}) },
    pairedDevices: Array.isArray(stored.pairedDevices) ? stored.pairedDevices : [],
  };
}

/** Write config to disk atomically with owner-only permissions. */
export function saveConfig(config, file = configPath()) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return config;
}

/** Patch a subset of the config and save it. */
export function updateConfig(patch, file = configPath()) {
  const next = { ...loadConfig(file), ...patch };
  return saveConfig(next, file);
}

/** Generate a 6-digit pairing code. */
export function newPairingCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}
