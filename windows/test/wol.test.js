import test from 'node:test';
import assert from 'node:assert/strict';
import { magicPacket, broadcastAddresses, primaryAddress, primaryMac, sendWol } from '../src/core/wol.js';

test('magic packet is 102 bytes with the MAC repeated 16 times', () => {
  const packet = magicPacket('AA:BB:CC:DD:EE:FF');
  assert.equal(packet.length, 102);
  assert.deepEqual([...packet.subarray(0, 6)], [255, 255, 255, 255, 255, 255]);
  const mac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff];
  for (let i = 0; i < 16; i += 1) {
    assert.deepEqual([...packet.subarray(6 + i * 6, 12 + i * 6)], mac);
  }
});

test('magic packet rejects a bad MAC', () => {
  assert.throws(() => magicPacket('zz:zz'), /invalid mac/i);
});

test('broadcast addresses always include the global broadcast', () => {
  const list = broadcastAddresses();
  assert.ok(list.includes('255.255.255.255'));
  assert.ok(list.length >= 1);
});

test('primary address and MAC are strings or null', () => {
  assert.equal(typeof primaryAddress(), 'string');
  const mac = primaryMac();
  assert.ok(mac === null || /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac));
});

test('sendWol sends to the requested targets', async () => {
  const result = await sendWol('AA:BB:CC:DD:EE:FF', { targets: ['127.0.0.1'], ports: [9] });
  assert.equal(result.bytes, 102);
  assert.deepEqual(result.targets, ['127.0.0.1']);
});
