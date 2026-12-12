/**
 * Windows auto-start helpers.
 * Registers the agent in the HKCU Run key and reports its state.
 */
import { execFile } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { dataDir } from './config.js';
import { log } from './logger.js';

export const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const VALUE_NAME = 'feX Agent';

/** Build the command that should start at login. */
export function autostartCommand({ execPath = process.execPath, entry = process.argv[1] } = {}) {
  if (/electron/i.test(path.basename(execPath))) {
    return `"${execPath}" "${path.resolve(entry ?? '.')}" --autostart`;
  }
  return `"${execPath}" "${path.resolve(entry ?? 'src/main/agent.js')}" --autostart`;
}

function reg(args, platform) {
  return new Promise((resolve) => {
    if (platform !== 'win32') {
      resolve({ ok: false, error: 'unsupported_platform' });
      return;
    }
    execFile('reg.exe', args, { windowsHide: true }, (error, stdout, stderr) => {
      if (error) resolve({ ok: false, error: (stderr || error.message).trim() });
      else resolve({ ok: true, output: (stdout || '').trim() });
    });
  });
}

/** Add the Run-key entry. */
export async function enableAutostart({ platform = process.platform, command } = {}) {
  const value = command ?? autostartCommand();
  const result = await reg(['add', RUN_KEY, '/v', VALUE_NAME, '/t', 'REG_SZ', '/d', value, '/f'], platform);
  if (result.ok) log.info('autostart enabled', { value });
  return { ...result, value };
}

/** Remove the Run-key entry. */
export async function disableAutostart({ platform = process.platform } = {}) {
  const result = await reg(['delete', RUN_KEY, '/v', VALUE_NAME, '/f'], platform);
  return { ok: result.ok || /unable to find/i.test(result.error ?? ''), output: result.output, error: result.error };
}

/** Read the current state: { enabled, command }. */
export async function autostartStatus({ platform = process.platform } = {}) {
  const result = await reg(['query', RUN_KEY, '/v', VALUE_NAME], platform);
  if (!result.ok) return { enabled: false, command: null };
  const match = result.output.match(/REG_SZ\s+(.*)$/m);
  return { enabled: true, command: match ? match[1].trim() : null };
}

/** Write a one-line marker so users can find the agent data folder. */
export function writeDataFolderHint() {
  try {
    fs.writeFileSync(path.join(dataDir(), 'README.txt'), 'This folder holds the feX agent config, logs and chat history.\n');
  } catch {
    /* ignore */
  }
}
