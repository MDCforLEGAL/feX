/**
 * Encrypted secret storage for API keys.
 *
 * Windows: secrets are protected with DPAPI (Windows Data Protection API, the
 * same user-scoped encryption that sits behind Credential Manager). PowerShell
 * calls [ProtectedData] so the agent never writes a plain key to disk.
 *
 * Other platforms (development and tests only): values are kept in a
 * 0600 file with base64 obfuscation, and `isEncrypted()` returns false so the
 * UI can warn the user.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { dataDir } from './config.js';
import { log } from './logger.js';

const cache = new Map();

export function secretsPath() {
  return path.join(dataDir(), 'secrets.json');
}

function readStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(secretsPath(), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  const file = secretsPath();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function powershell(script, input) {
  return new Promise((resolve) => {
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 20000 },
      (error, stdout, stderr) => {
        if (error) resolve({ ok: false, error: (stderr || error.message).trim() });
        else resolve({ ok: true, output: stdout.trim() });
      },
    );
    if (input !== undefined) {
      child.stdin?.end(input);
    }
  });
}

const PROTECT = `
Add-Type -AssemblyName System.Security
$plain = [Console]::In.ReadToEnd()
$bytes = [Text.Encoding]::UTF8.GetBytes($plain)
$protected = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')
[Convert]::ToBase64String($protected)
`;

const UNPROTECT = `
Add-Type -AssemblyName System.Security
$encoded = [Console]::In.ReadToEnd()
$protected = [Convert]::FromBase64String($encoded)
$bytes = [Security.Cryptography.ProtectedData]::Unprotect($protected, $null, 'CurrentUser')
[Text.Encoding]::UTF8.GetString($bytes)
`;

export function isEncrypted(platform = process.platform) {
  return platform === 'win32';
}

/** Store (or replace) one secret. Returns { ok, encrypted }. */
export async function setSecret(name, value, { platform = process.platform } = {}) {
  const store = readStore();
  if (platform === 'win32') {
    const result = await powershell(PROTECT, String(value ?? ''));
    if (!result.ok) {
      log.error('could not protect secret', { error: result.error });
      return { ok: false, encrypted: true, error: result.error };
    }
    store[name] = { scheme: 'dpapi', value: result.output };
  } else {
    store[name] = { scheme: 'dev-base64', value: Buffer.from(String(value ?? ''), 'utf8').toString('base64') };
  }
  writeStore(store);
  cache.set(name, String(value ?? ''));
  return { ok: true, encrypted: isEncrypted(platform) };
}

/** Read one secret, or null when it is not stored. */
export async function getSecret(name, { platform = process.platform } = {}) {
  if (cache.has(name)) return cache.get(name);
  const entry = readStore()[name];
  if (!entry || typeof entry.value !== 'string') return null;

  if (entry.scheme === 'dpapi' && platform === 'win32') {
    const result = await powershell(UNPROTECT, entry.value);
    if (!result.ok) {
      log.warn('could not read a protected secret', { error: result.error });
      return null;
    }
    cache.set(name, result.output);
    return result.output;
  }
  if (entry.scheme === 'dev-base64') {
    const value = Buffer.from(entry.value, 'base64').toString('utf8');
    cache.set(name, value);
    return value;
  }
  return null;
}

/** True when a secret exists, without returning it. */
export async function hasSecret(name, options) {
  const value = await getSecret(name, options);
  return typeof value === 'string' && value.length > 0;
}

/** Remove a secret. */
export function deleteSecret(name) {
  const store = readStore();
  if (!(name in store)) return { ok: true, removed: false };
  delete store[name];
  writeStore(store);
  cache.delete(name);
  return { ok: true, removed: true };
}

/** Masked hint for the UI: shows only the last 4 characters. */
export function maskSecret(value) {
  if (!value) return '';
  const text = String(value);
  if (text.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, text.length - 4))}${text.slice(-4)}`;
}

/** Clear the in-memory cache (used by tests). */
export function resetSecretCache() {
  cache.clear();
}

export const SECRET_NAMES = {
  ai: 'ai-api-key',
};
void os;
