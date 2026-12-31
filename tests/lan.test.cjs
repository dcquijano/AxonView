const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { WebSocket, WebSocketServer } = require('ws');
const {
  hostIdentity,
  trustStore,
  viewerSlot,
  lanUrl,
  isAllowedOrigin,
  constantTimePinMatch,
  createPinLimiter,
} = require('../electron/lanSecurity.cjs');

function directory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veloxdesk-cert-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('host reservations cover both pending approval and the active viewer', () => {
  const slot = viewerSlot();
  const socket = {};
  assert.equal(slot.reserve(socket), true);
  assert.equal(slot.reserve('internet'), false);
  slot.release('internet');
  assert.ok(slot.owns(socket));
  slot.release(socket);
  assert.equal(slot.reserve('internet'), true);
  assert.equal(slot.reserve(socket), false);
  slot.release(socket);
  assert.ok(slot.owns('internet'));
  slot.release('internet');
  assert.equal(slot.reserve(socket), true);
});

test('LAN address validation uses only WSS and a single named endpoint', () => {
  assert.equal(lanUrl('My-PC.local', 47890), 'wss://my-pc.local:47890/');
  assert.equal(lanUrl('192.168.2.11', '443'), 'wss://192.168.2.11/');
  for (const name of ['host/other', '127.1', 'host:80', 'a@b', 'ws://pc', '']) {
    assert.throws(() => lanUrl(name));
  }
  for (const port of [0, 'abc', -1, 65536]) assert.throws(() => lanUrl('host', port));
});

test('device identity persists, supports changed LAN addresses and fails on partial configuration', async t => {
  const dir = directory(t);
  const identity = await hostIdentity(dir, 'desktop', ['192.168.1.3'], {});
  const saved = await hostIdentity(dir, 'desktop', ['192.168.1.3'], {});
  assert.equal(identity.leaf.fingerprint256, saved.leaf.fingerprint256);
  assert.ok(identity.leaf.checkIP('192.168.1.3'));
  assert.equal(identity.leaf.ca, false);
  const moved = await hostIdentity(dir, 'desktop', ['192.168.2.8'], {});
  assert.ok(moved.leaf.checkIP('192.168.2.8'));
  await assert.rejects(hostIdentity(dir, 'desktop', [], { VELOXDESK_TLS_CERT: 'missing' }), /both/);
});

test('loopback WSS verifies a paired host, rejects unknown and changed certificates, and honors Forget', async t => {
  const host = await hostIdentity(directory(t), 'desktop', [], {});
  const other = await hostIdentity(directory(t), 'different', [], {});
  const viewerDir = directory(t);
  const trusted = trustStore(viewerDir);
  const server = https.createServer(host);
  const wss = new WebSocketServer({ server });
  let sessions = 0;
  wss.on('connection', socket => {
    sessions++;
    socket.send('ready');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    for (const socket of wss.clients) socket.terminate();
    wss.close();
    server.close();
  });
  const { port } = server.address();
  const url = lanUrl('127.0.0.1', port);
  const connect = async () => {
    const socket = new WebSocket(url, trustStore(viewerDir).options(url));
    try {
      const [data] = await once(socket, 'message');
      assert.equal(data.toString(), 'ready');
    } finally { socket.close(); }
  };
  await assert.rejects(connect(), /certificate|issuer/i);
  assert.throws(() => trusted.add('mismatch', port, host.cert), /match/);
  trusted.add('127.0.0.1', port, host.cert);
  await connect();
  server.setSecureContext(other);
  await assert.rejects(connect(), /certificate|issuer/i);
  server.setSecureContext(host);
  trusted.remove(url);
  await assert.rejects(connect(), /certificate|issuer/i);
  assert.equal(sessions, 1);
});

test('Origin validation allows app/native origins and blocks untrusted web origins', () => {
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin('file://'), true);
  assert.equal(isAllowedOrigin('https://localhost:5173'), true);
  assert.equal(isAllowedOrigin('capacitor://localhost'), true);
  assert.equal(isAllowedOrigin('https://axon-view.vercel.app'), true);
  assert.equal(isAllowedOrigin('https://axonview.vercel.app'), false);
  assert.equal(isAllowedOrigin('https://veloxdesk.vercel.app'), true);
  assert.equal(isAllowedOrigin('https://192.168.1.45:47890'), true);
  assert.equal(isAllowedOrigin('https://evil.example'), false);
  assert.equal(isAllowedOrigin('http://192.168.1.45:47890'), false);
});

test('constant-time PIN check and brute-force lockout work cleanly', () => {
  assert.equal(constantTimePinMatch('482915', '482915'), true);
  assert.equal(constantTimePinMatch(' 482915 ', '482915'), true);
  assert.equal(constantTimePinMatch('482916', '482915'), false);
  assert.equal(constantTimePinMatch('', '482915'), false);

  let clock = 1000;
  const limiter = createPinLimiter({ maxAttempts: 5, windowMs: 60000, now: () => clock });
  for (let i = 0; i < 4; i++) assert.equal(limiter.recordFailure('10.0.0.9'), false);
  assert.equal(limiter.remainingLockoutSec('10.0.0.9'), 0);
  assert.equal(limiter.recordFailure('10.0.0.9'), true);
  assert.equal(limiter.remainingLockoutSec('10.0.0.9'), 60);
  clock += 61000;
  assert.equal(limiter.remainingLockoutSec('10.0.0.9'), 0);
  limiter.recordFailure('10.0.0.9');
  limiter.clear('10.0.0.9');
  assert.equal(limiter.remainingLockoutSec('10.0.0.9'), 0);
});
