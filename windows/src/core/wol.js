/**
 * Wake-on-LAN helpers. Pure Node, no native modules.
 */
import dgram from 'node:dgram';
import os from 'node:os';
import { normalizeMac, WOL_PORTS } from './protocol.js';

/** Build the 102-byte magic packet for a MAC address. */
export function magicPacket(mac) {
  const normalized = normalizeMac(mac);
  if (!normalized) throw new Error('invalid mac address');
  const macBytes = Buffer.from(normalized.split(':').map((p) => parseInt(p, 16)));
  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i += 1) macBytes.copy(packet, 6 + i * 6);
  return packet;
}

/** List the IPv4 broadcast addresses of this machine. */
export function broadcastAddresses() {
  const result = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const entry of list ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const parts = entry.address.split('.').map(Number);
      const mask = entry.netmask.split('.').map(Number);
      const broadcast = parts.map((part, index) => (part & mask[index]) | (~mask[index] & 255));
      result.add(broadcast.join('.'));
    }
  }
  return [...result];
}

/** Return the first non-internal IPv4 address, or 127.0.0.1. */
export function primaryAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const entry of list ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return '127.0.0.1';
}

/** Return the MAC address that belongs to the network interface used for LAN. */
export function primaryMac() {
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/loopback|virtual|vmware|vbox|hyper-v|vethernet/i.test(name)) continue;
    for (const entry of list ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && entry.mac && entry.mac !== '00:00:00:00:00:00') {
        return normalizeMac(entry.mac);
      }
    }
  }
  return null;
}

/** Send a magic packet to every broadcast address on the WoL ports. */
export async function sendWol(mac, { ports = WOL_PORTS, targets = broadcastAddresses() } = {}) {
  const packet = magicPacket(mac);
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  socket.bind(() => {
    try {
      socket.setBroadcast(true);
    } catch {
      /* keep going: some platforms refuse the flag on unbound sockets */
    }
    for (const target of targets) {
      for (const port of ports) socket.send(packet, port, target, () => {});
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 250));
  await new Promise((resolve) => socket.close(resolve));
  return { mac: normalizeMac(mac), targets, ports, bytes: packet.length };
}
