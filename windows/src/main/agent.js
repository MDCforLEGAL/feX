#!/usr/bin/env node
/**
 * feX Windows agent entry point (headless).
 * Starts the local server, LAN discovery and error handlers.
 * Run with: npm start   (or: node src/main/agent.js)
 */
import os from 'node:os';
import { loadConfig, saveConfig, dataDir, newPairingCode } from '../core/config.js';
import { installCrashHandlers, log, pruneLogs, crashRecord, issueUrl, createReporter } from '../core/logger.js';
import { openHistory } from '../core/history.js';
import { startServer } from '../core/server.js';
import { startDiscovery } from '../core/discovery.js';
import { enableAutostart, autostartStatus } from '../core/autostart.js';
import { primaryAddress, primaryMac } from '../core/wol.js';

const args = process.argv.slice(2);
const isAutostart = args.includes('--autostart') || args.includes('--silent');

const reporter = createReporter();

installCrashHandlers({
  onCrash(record) {
    const mapped = crashRecord(new Error(record.message), record.context ?? {});
    console.error('[feX] error logged:', record.message);
    console.error('[feX] report it here:', issueUrl(mapped));
  },
});

async function main() {
  let config = loadConfig();
  if (!config.pairingCode) {
    config = { ...config, pairingCode: newPairingCode() };
    if (!config.mac) config.mac = primaryMac();
    saveConfig(config);
  }

  const history = openHistory();
  const server = await startServer({ configFile: undefined, history, port: config.port });
  const discovery = startDiscovery({
    port: config.discoveryPort,
    getInfo: () => ({
      mac: config.mac ?? primaryMac(),
      port: server.port,
      paired: Boolean(config.token),
      app: '0.1.0',
    }),
  });

  if (config.launchAtLogin && process.platform === 'win32') {
    const state = await autostartStatus();
    if (!state.enabled) {
      const result = await enableAutostart();
      if (result.ok) log.info('registered for login auto-start', {});
    }
  }

  const cleanup = async (signal) => {
    log.info('agent stopping', { signal });
    await discovery.close().catch(() => {});
    await server.close().catch(() => {});
    history.close();
    process.exit(0);
  };
  process.on('SIGINT', () => cleanup('SIGINT'));
  process.on('SIGTERM', () => cleanup('SIGTERM'));

  pruneLogs(config.logRetentionDays ?? 14);

  if (!isAutostart) {
    const state = server.publicState();
    console.log('');
    console.log('  feX desktop agent is running');
    console.log('  ---------------------------------------------');
    console.log(`  Dashboard : http://127.0.0.1:${server.port}`);
    console.log(`  LAN host  : ${primaryAddress()}:${server.port}`);
    console.log(`  MAC       : ${state.mac ?? 'not found'}`);
    console.log(`  Pair code : ${state.pairingCode}`);
    console.log(`  Data      : ${dataDir()}`);
    console.log('');
    if (state.paired) console.log('  Status    : paired with a phone');
    else console.log('  Enter the pair code in the feX mobile app.');
    console.log('');
  }
  void os;
  void reporter;
}

main().catch((error) => {
  log.error('agent failed to start', { error: error.message, stack: error.stack });
  console.error('[feX] failed to start:', error.message);
  process.exit(1);
});
