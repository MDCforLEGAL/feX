/**
 * Optional desktop shell (tray + window) for the feX agent.
 * Runs the same core server as the headless agent.
 * Start with: npm run desktop
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Menu, Tray, nativeImage, shell } from 'electron';
import { loadConfig, newPairingCode, saveConfig } from '../core/config.js';
import { installCrashHandlers, log, pruneLogs, crashRecord, issueUrl } from '../core/logger.js';
import { openHistory } from '../core/history.js';
import { startServer } from '../core/server.js';
import { startDiscovery } from '../core/discovery.js';
import { primaryMac } from '../core/wol.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const startMinimized = process.argv.includes('--autostart');

let tray = null;
let window = null;
let server = null;
let discovery = null;
let history = null;
let quitting = false;

installCrashHandlers({
  onCrash(record) {
    log.error('electron crash', { error: record.message });
  },
});

function showWindow() {
  if (!window) createWindow();
  else window.show();
}

function createWindow() {
  window = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 880,
    minHeight: 620,
    show: false,
    title: 'feX',
    backgroundColor: '#101215',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  window.loadURL(`http://127.0.0.1:${server.port}/`);
  window.once('ready-to-show', () => {
    if (!startMinimized) window.show();
  });
  window.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      window.hide();
    }
  });
}

function createTray() {
  const iconPath = path.join(here, '..', 'ui', 'tray.png');
  const image = nativeImage.createFromPath(iconPath);
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 16, height: 16 }));
  tray.setToolTip('feX desktop agent');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open feX', click: showWindow },
      {
        label: 'Pair code',
        click: () => {
          const code = server.publicState().pairingCode;
          tray.setToolTip(`feX pairing code: ${code}`);
          window?.webContents.send?.('fex:pair-code', code);
        },
      },
      { type: 'separator' },
      {
        label: 'Report a problem',
        click: () => shell.openExternal(issueUrl(crashRecord(new Error('User reported a problem')))),
      },
      {
        label: 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('double-click', showWindow);
}

async function main() {
  await app.whenReady();

  let config = loadConfig();
  if (!config.pairingCode) {
    config = { ...config, pairingCode: newPairingCode(), mac: config.mac ?? primaryMac() };
    saveConfig(config);
  }
  history = openHistory();
  server = await startServer({ history, port: config.port });
  discovery = startDiscovery({
    getInfo: () => ({ mac: config.mac ?? primaryMac(), port: server.port }),
  });
  pruneLogs(config.logRetentionDays ?? 14);

  createTray();
  if (!startMinimized) createWindow();

  app.on('window-all-closed', () => {
    /* stay in the tray */
  });

  app.on('before-quit', async () => {
    quitting = true;
    await discovery?.close().catch(() => {});
    await server?.close().catch(() => {});
    history?.close();
  });
}

app.setAppUserModelId('com.fex.agent');
main().catch((error) => {
  log.error('electron start failed', { error: error.message });
  app.quit();
});
