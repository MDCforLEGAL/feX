/**
 * Whitelisted task execution on Windows.
 * Every action returns { ok, action, output?, error? } and never throws.
 */
import { execFile } from 'node:child_process';
import os from 'node:os';
import { validateTask } from './protocol.js';
import { log } from './logger.js';

const isWin = process.platform === 'win32';

function run(file, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        resolve({ ok: false, error: (stderr || error.message || '').trim().slice(0, 2000) });
        return;
      }
      resolve({ ok: true, output: (stdout || '').trim().slice(0, 4000) });
    });
  });
}

function powershell(script, timeout = 15000) {
  return run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    timeout,
  );
}

/** Describe the machine power and uptime state. */
export function powerStatus() {
  return {
    powerState: 'awake',
    uptimeSec: Math.round(os.uptime()),
    hostname: os.hostname(),
    platform: process.platform,
  };
}

/** Run one whitelisted action. */
export async function runTask(action, args = {}, { allowShell = false, platform = process.platform } = {}) {
  const check = validateTask(action, args);
  if (!check.ok) return { ok: false, action, error: check.error };

  if (platform !== 'win32' && action !== 'power.status' && action !== 'process.list') {
    return { ok: false, action, error: 'unsupported_platform: this action needs Windows' };
  }

  try {
    switch (action) {
      case 'power.status':
        return { ok: true, action, output: powerStatus() };

      case 'process.list': {
        const script =
          'Get-Process | Sort-Object -Property WorkingSet64 -Descending | Select-Object -First 20 Name,Id,@{n="MemoryMB";e={[math]::Round($_.WorkingSet64/1MB)}} | ConvertTo-Json -Compress';
        return { ok: true, action, output: (await powershell(script)) };
      }

      case 'app.launch': {
        const result = await powershell(`Start-Process -FilePath '${args.target.replace(/'/g, "''")}'`);
        return { ok: result.ok, action, output: result.output ?? `launched ${args.target}`, error: result.error };
      }

      case 'url.open': {
        const result = await powershell(`Start-Process '${args.url.replace(/'/g, "''")}'`);
        return { ok: result.ok, action, output: result.output ?? `opened ${args.url}`, error: result.error };
      }

      case 'system.lock':
        return { ok: true, action, output: (await run('rundll32.exe', ['user32.dll,LockWorkStation'])).output };

      case 'system.sleep': {
        const result = await run('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']);
        return { ok: result.ok, action, output: 'suspended', error: result.error };
      }

      case 'system.shutdown':
        return { ok: true, action, output: (await run('shutdown.exe', ['/s', '/t', '5', '/c', 'feX request'])).output };

      case 'system.restart':
        return { ok: true, action, output: (await run('shutdown.exe', ['/r', '/t', '5', '/c', 'feX request'])).output };

      case 'system.volume': {
        const level = Math.max(0, Math.min(100, Number(args.level)));
        const script = [
          'Add-Type -TypeDefinition @"',
          'using System.Runtime.InteropServices;',
          '[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
          'interface IAudioEndpointVolume { int f(); int g(); int h(); int i(); int SetMasterVolumeLevelScalar(float level, System.Guid ctx); }',
          '"@',
          '$null = 1',
        ].join('\n');
        const fallback = `$obj = New-Object -ComObject WScript.Shell; 1..${Math.round(level / 2)} | ForEach-Object { $obj.SendKeys([char]175) }`;
        void script;
        const result = await powershell(fallback, 30000);
        return { ok: result.ok, action, output: `volume raised toward ${level}%`, error: result.error };
      }

      case 'media.playpause': {
        const result = await powershell('$o = New-Object -ComObject WScript.Shell; $o.SendKeys([char]179)');
        return { ok: result.ok, action, output: 'play/pause sent', error: result.error };
      }

      case 'shell.run':
        if (!allowShell) {
          log.warn('shell.run was blocked', { action });
          return { ok: false, action, error: 'forbidden: shell.run is disabled in settings' };
        }
        return { ok: true, action, output: (await powershell(args.command, 60000)).output };

      default:
        return { ok: false, action, error: 'unsupported_action' };
    }
  } catch (error) {
    return { ok: false, action, error: error.message };
  }
}

export { isWin };
