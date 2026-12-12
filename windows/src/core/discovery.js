/**
 * LAN discovery: answers UDP broadcasts so the phone finds the PC without typing an IP.
 */
import dgram from 'node:dgram';
import os from 'node:os';
import { DISCOVERY_PORT, PROTOCOL_VERSION } from './protocol.js';
import { primaryAddress, primaryMac } from './wol.js';
import { log } from './logger.js';

/**
 * Start the discovery responder.
 * Returns { close, advertise }.
 */
export function startDiscovery({ port = DISCOVERY_PORT, getInfo, intervalMs = 15000 } = {}) {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let timer = null;

  const payload = () => {
    const info = getInfo ? getInfo() : {};
    return JSON.stringify({
      fex: 'advertise',
      v: PROTOCOL_VERSION,
      name: os.hostname(),
      host: primaryAddress(),
      port: 47800,
      mac: primaryMac(),
      os: `${os.type()} ${os.release()}`,
      ...info,
    });
  };

  socket.on('error', (error) => log.warn('discovery socket error', { error: error.message }));

  socket.on('message', (buffer, remote) => {
    let text = '';
    try {
      text = buffer.toString('utf8');
    } catch {
      return;
    }
    if (!text.includes('"discover"')) return;
    const response = Buffer.from(payload());
    socket.send(response, remote.port, remote.address, (error) => {
      if (error) log.warn('discovery reply failed', { error: error.message });
    });
  });

  socket.bind(port, () => {
    try {
      socket.setBroadcast(true);
    } catch {
      /* ignore */
    }
    timer = setInterval(() => {
      const buffer = Buffer.from(payload());
      socket.send(buffer, port, '255.255.255.255', () => {});
    }, intervalMs);
    if (timer.unref) timer.unref();
    log.info('discovery listening', { port });
  });

  return {
    close() {
      if (timer) clearInterval(timer);
      return new Promise((resolve) => socket.close(resolve));
    },
    advertise() {
      const buffer = Buffer.from(payload());
      socket.send(buffer, port, '255.255.255.255', () => {});
    },
    payload,
  };
}
