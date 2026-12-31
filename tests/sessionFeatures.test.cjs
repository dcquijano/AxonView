const test = require('node:test');
const assert = require('node:assert/strict');
const { NO_ZOOM, clampZoom, zoomAt, pinchStep, revealPoint, zoomTransform } = require('../src/lib/pinchZoom.js');
const { bindTouchpad, moveCursor } = require('../src/lib/touchpad.js');
const { bindRemotePointer } = require('../src/lib/remotePointer.js');
const {
  addFavorite, removeFavorite, renameFavorite, updateFavorite, isFavorite, loadFavorites, saveFavorites, cleanFavorite, MAX_FAVORITES,
} = require('../src/lib/viewerPrefs.js');
const { buildPairingLink, parsePairingLink } = require('../src/lib/pairingLink.js');
const { summarizeConnectionTest, gatherCandidates } = require('../src/lib/connectionTest.js');
const { createViewerSession } = require('../src/lib/viewerSession.js');
const { WebFileTransfer, base64Size } = require('../src/lib/webFileTransfer.js');
const {
  applyQualityMode,
  chooseResolutionTier,
  createBandwidthMonitor,
  nextVideoBitrate,
  normalizePreset,
  LOW_LATENCY,
} = require('../src/lib/videoMetrics.js');
const { createKeepAwake } = require('../src/lib/keepAwake.js');
const { cleanShape } = require('../electron/annotationOverlay.cjs');
const { nativeDeviceName } = require('../src/lib/deviceName.js');
const {
  cleanSettings, DEFAULT_SETTINGS, MAX_SHORTCUTS, moveShortcut, signalLevel, toggleShortcut,
} = require('../src/lib/sessionSettings.js');
const { createHaptics } = require('../src/lib/haptics.js');

test('iPhones and iPads are never labelled as Android in chat or approval prompts', () => {
  assert.equal(nativeDeviceName('ios', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), 'iPhone');
  assert.equal(nativeDeviceName('ios', { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)' }), 'iPad');
  assert.equal(nativeDeviceName('ios', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }), 'iPad');
  assert.equal(nativeDeviceName('android', { userAgent: 'Android' }), 'Android Phone');
});

function memoryStorage() {
  const map = new Map();
  return { getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

test('pinch zoom stays within 1-4x and never reveals empty edges', () => {
  const zoomed = zoomAt(NO_ZOOM, 2, 100, 50, 400, 200);
  assert.deepEqual(zoomed, { scale: 2, x: -100, y: -50 });
  assert.equal(zoomAt(zoomed, 10, 0, 0, 400, 200).scale, 4);
  assert.deepEqual(zoomAt(zoomed, 0.1, 0, 0, 400, 200), { ...NO_ZOOM });
  assert.deepEqual(clampZoom({ scale: 2, x: 50, y: -999 }, 400, 200), { scale: 2, x: 0, y: -200 });
  const box = { left: 10, top: 20, width: 400, height: 200 };
  const panned = pinchStep(zoomed, { prev: { x: 110, y: 70 }, next: { x: 90, y: 70 }, factor: 1 }, box);
  assert.deepEqual(panned, { scale: 2, x: -120, y: -50 });
  assert.equal(zoomTransform(NO_ZOOM), '');
  assert.equal(zoomTransform(zoomed), 'translate(-100px, -50px) scale(2)');
  // A cursor near the right edge pulls the zoomed view along with it.
  const revealed = revealPoint({ scale: 2, x: 0, y: 0 }, 390, 50, 400, 200);
  assert.ok(revealed.x < 0);
});

function fakeVideo(win = new EventTarget()) {
  return Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: win }, videoWidth: 1920, videoHeight: 1080,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 180 }),
  });
}
const fire = (target, type, x, y, id = 1) => {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, button: 0 });
  target.dispatchEvent(event);
};

test('touchpad releases the held mouse button when switching from drag to pinch/scroll', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let clock = 0;
  const video = fakeVideo();
  const sent = [];
  let cursor = { nx: 0.5, ny: 0.5 };
  const cleanup = bindTouchpad(video, {
    send: e => sent.push(e), getCursor: () => cursor, setCursor: c => { cursor = c; }, now: () => clock,
    onPinch() {},
  });
  t.after(cleanup);
  // Tap once, then quickly touch down again to begin tap-and-drag.
  fire(video, 'pointerdown', 100, 100, 1);
  clock = 60;
  fire(video, 'pointerup', 100, 100, 1);
  clock = 150;
  fire(video, 'pointerdown', 102, 100, 1);
  // Second finger lands to pinch/scroll while dragging.
  clock = 200;
  fire(video, 'pointerdown', 160, 100, 2);
  const downs = sent.filter(e => e.kind === 'mousedown' && e.button === 0).length;
  const ups = sent.filter(e => e.kind === 'mouseup' && e.button === 0).length;
  assert.equal(downs, 2);
  assert.equal(ups, 2, 'must release left button when second finger begins two-finger gesture');
  fire(video, 'pointerup', 102, 100, 1);
  fire(video, 'pointerup', 160, 100, 2);
});

test('cancelled two-finger touchpad gesture never triggers a right-click', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let clock = 0;
  const video = fakeVideo();
  const sent = [];
  let cursor = { nx: 0.5, ny: 0.5 };
  const cleanup = bindTouchpad(video, {
    send: e => sent.push(e), getCursor: () => cursor, setCursor: c => { cursor = c; }, now: () => clock,
  });
  t.after(cleanup);
  fire(video, 'pointerdown', 80, 80, 1);
  fire(video, 'pointerdown', 120, 80, 2);
  clock = 60;
  fire(video, 'pointercancel', 80, 80, 1);
  fire(video, 'pointerup', 120, 80, 2);
  assert.ok(!sent.some(e => e.button === 2), 'pointercancel must suppress right-click');

  sent.length = 0;
  clock = 1000;
  fire(video, 'pointerdown', 80, 80, 1);
  fire(video, 'pointerdown', 120, 80, 2);
  clock = 1050;
  fire(video, 'lostpointercapture', 120, 80, 2);
  fire(video, 'pointerup', 80, 80, 1);
  assert.ok(!sent.some(e => e.button === 2), 'lostpointercapture must suppress right-click');
});

test('touchpad moves the cursor relatively, taps click in place and two-finger tap right-clicks', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let clock = 0;
  const video = fakeVideo();
  const sent = [];
  let cursor = { nx: 0.5, ny: 0.5 };
  const cleanup = bindTouchpad(video, {
    send: e => sent.push(e), getCursor: () => cursor, setCursor: c => { cursor = c; }, now: () => clock,
  });
  t.after(cleanup);
  fire(video, 'pointerdown', 10, 10);
  fire(video, 'pointermove', 40, 10);
  fire(video, 'pointerup', 40, 10);
  assert.ok(cursor.nx > 0.5 && cursor.ny === 0.5, 'finger movement moved the cursor right');
  assert.equal(sent[0].kind, 'mousemove');
  assert.ok(!sent.some(e => e.kind === 'mousedown'), 'a drag does not click');
  sent.length = 0;
  clock = 1000;
  fire(video, 'pointerdown', 200, 150);
  clock = 1080;
  fire(video, 'pointerup', 200, 150);
  assert.deepEqual(sent.map(e => e.kind), ['mousedown', 'mouseup']);
  assert.equal(sent[0].nx, cursor.nx, 'tap clicks at the cursor, not under the finger');
  sent.length = 0;
  clock = 5000;
  fire(video, 'pointerdown', 50, 50, 1);
  fire(video, 'pointerdown', 90, 50, 2);
  clock = 5100;
  fire(video, 'pointerup', 50, 50, 1);
  fire(video, 'pointerup', 90, 50, 2);
  assert.deepEqual(sent.map(e => [e.kind, e.button]), [['mousedown', 2], ['mouseup', 2]]);
  assert.equal(moveCursor({ nx: 0.99, ny: 0 }, 500, -500, { width: 100, height: 100 }).nx, 1);
});

test('two-finger spread zooms instead of scrolling when pinch is enabled', t => {
  const video = fakeVideo();
  const sent = [];
  const pinches = [];
  const cleanup = bindRemotePointer(video, {
    send: e => sent.push(e), focus() {}, getMode: () => 0, resetMode() {}, onPinch: step => pinches.push(step),
  });
  t.after(cleanup);
  fire(video, 'pointerdown', 100, 100, 1);
  fire(video, 'pointerdown', 120, 100, 2);
  fire(video, 'pointermove', 160, 100, 2);
  fire(video, 'pointermove', 200, 100, 2);
  assert.ok(pinches.length >= 1);
  assert.ok(pinches.every(p => p.factor > 1));
  assert.ok(!sent.some(e => e.kind === 'wheel' || e.kind === 'mousedown'));
});

test('saved computers keep IDs and names only, never a PIN', () => {
  const storage = memoryStorage();
  let list = addFavorite([], { kind: 'internet', id: '450 280 166', name: 'Studio', pin: '123456' });
  list = addFavorite(list, { kind: 'lan', host: '192.168.8.170', port: 47890 });
  assert.equal(cleanFavorite({ kind: 'internet', id: '12' }), null);
  assert.equal(cleanFavorite({ kind: 'lan', host: 'bad host!', port: 1 }), null);
  assert.ok(isFavorite(list, { kind: 'internet', id: '450280166' }));
  list = renameFavorite(list, { kind: 'lan', host: '192.168.8.170', port: 47890 }, 'Office');
  assert.ok(saveFavorites(list, storage));
  assert.doesNotMatch(storage.map.get('veloxdesk.favorites'), /123456|pin/);
  const loaded = loadFavorites(storage);
  assert.deepEqual(loaded.map(f => f.name), ['Office', 'Studio']);
  assert.equal(removeFavorite(loaded, loaded[1]).length, 1);
  let many = [];
  for (let i = 0; i < 20; i++) many = addFavorite(many, { kind: 'internet', id: String(100000000 + i) });
  assert.equal(many.length, MAX_FAVORITES);
});

test('pairing links carry the ID and LAN address but drop any PIN', () => {
  const link = buildPairingLink({ id: '450 280 166', lanHost: '192.168.8.170', lanPort: 47890 });
  assert.equal(link, 'https://axon-view.vercel.app/?connect=450280166&lan=192.168.8.170%3A47890');
  assert.deepEqual(parsePairingLink(link), { id: '450280166', lanHost: '192.168.8.170', lanPort: '47890' });
  assert.deepEqual(parsePairingLink('450 280 166'), { id: '450280166' });
  assert.deepEqual(parsePairingLink('https://axon-view.vercel.app/?connect=450280166&pin=123456'), { id: '450280166' });
  assert.equal(parsePairingLink('javascript:alert(1)'), null);
  assert.equal(parsePairingLink('https://example.com/?connect=12'), null);
  assert.equal(parsePairingLink('file:///C:/app/index.html'), null);
});

test('connection test verdicts explain blocked routes and slow links', () => {
  assert.equal(summarizeConnectionTest({ online: false }).verdict, 'offline');
  const blocked = summarizeConnectionTest({
    online: true, signaling: { ok: true, ms: 80 }, ice: { supported: true, srflx: false, relay: false }, turnConfigured: false,
  });
  assert.equal(blocked.verdict, 'poor');
  assert.match(blocked.tips.join(' '), /TURN relay/);
  const slow = summarizeConnectionTest({
    online: true, network: { effectiveType: '3g' }, signaling: { ok: true, ms: 120 }, ice: { supported: true, srflx: true },
  });
  assert.equal(slow.verdict, 'fair');
  assert.equal(slow.suggestLowLatency, true);
  const good = summarizeConnectionTest({ online: true, network: {}, signaling: { ok: true, ms: 90 }, ice: { supported: true, srflx: true } });
  assert.equal(good.verdict, 'good');
});

test('ICE gathering reports server-reflexive candidates and closes the probe', async () => {
  let closed = false;
  class FakePC {
    createDataChannel() {}
    async createOffer() { return {}; }
    async setLocalDescription() {
      setImmediate(() => {
        this.onicecandidate({ candidate: { candidate: 'candidate:1 1 udp 1 10.0.0.2 5000 typ host' } });
        this.onicecandidate({ candidate: { candidate: 'candidate:2 1 udp 1 203.0.113.9 6000 typ srflx' } });
        this.onicecandidate({ candidate: null });
      });
    }
    close() { closed = true; }
  }
  const result = await gatherCandidates({ RTCPeerConnectionImpl: FakePC, iceServers: [], now: () => 0 });
  assert.equal(result.host, true);
  assert.equal(result.srflx, true);
  assert.equal(result.relay, false);
  assert.equal(closed, true);
});

test('smart reconnection retries several times, waits for the network and always re-approves', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  let online = true;
  const session = createViewerSession({
    open: () => events.push('open'), close: () => events.push('close'),
    onConnected: () => events.push('connected'), onRetry: n => events.push('retry' + n),
    onFailure: r => events.push(r), maxRetries: 3, retryDelay: () => 1000, isOnline: () => online,
  });
  session.start();
  session.current.approve();
  session.current.firstFrame();
  online = false;
  session.current.mediaState('failed');
  t.mock.timers.tick(5000);
  assert.deepEqual(events, ['open', 'connected', 'close', 'retry1'], 'no attempt while offline');
  online = true;
  session.networkChanged();
  const retry = session.current;
  assert.equal(retry.isRetry, true);
  assert.equal(retry.authenticated, false, 'the host must approve the new attempt');
  retry.fail('signaling dropped', true);
  t.mock.timers.tick(1000);
  session.current.fail('signaling dropped', true);
  t.mock.timers.tick(1000);
  session.current.fail('gave up', true);
  assert.deepEqual(events, [
    'open', 'connected', 'close', 'retry1',
    'open', 'close', 'retry2',
    'open', 'close', 'retry3',
    'open', 'close', 'gave up',
  ]);
});

test('a network change replaces a stalled stream without waiting for the ICE timeout', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const session = createViewerSession({
    open: () => events.push('open'), close: () => events.push('close'), onConnected() {},
    onRetry: () => events.push('retry'), onFailure: r => events.push(r), maxRetries: 3,
  });
  session.start();
  session.current.approve();
  session.current.firstFrame();
  session.current.mediaState('disconnected');
  session.networkChanged();
  assert.deepEqual(events, ['open', 'close', 'retry']);
});

test('a retry attempt timing out continues through all remaining retries', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const session = createViewerSession({
    open: () => events.push('open'),
    close: () => events.push('close'),
    onConnected: () => events.push('connected'),
    onRetry: n => events.push('retry' + n),
    onFailure: r => events.push(r),
    maxRetries: 3,
    retryDelay: () => 1000,
  });
  session.start();
  session.current.approve();
  session.current.firstFrame();
  session.current.mediaState('failed');
  // Retry 1 starts and hangs until its 15s connection timeout fires.
  t.mock.timers.tick(1000);
  t.mock.timers.tick(15000);
  // Retry 2 starts, authenticates, and hangs waiting for the first frame.
  t.mock.timers.tick(1000);
  session.current.approve();
  t.mock.timers.tick(15000);
  // Retry 3 starts and times out, ending recovery cleanly.
  t.mock.timers.tick(1000);
  t.mock.timers.tick(15000);
  assert.deepEqual(events, [
    'open', 'connected', 'close', 'retry1',
    'open', 'close', 'retry2',
    'open', 'close', 'retry3',
    'open', 'close', 'Connection timed out. Check the device address and network, then try again.',
  ]);
});

test('phones stream received chunks to native storage and ACK only after each write', async () => {
  const sent = [];
  const writes = [];
  let finished = false;
  const receiver = new WebFileTransfer({
    send: m => sent.push(m), emit() {},
    createSink: async ({ name, size }) => ({
      write: async (data, length) => { writes.push([data, length]); },
      close: async () => { finished = true; return { uri: 'content://x', note: `Saved ${name} (${size})` }; },
      abort() { writes.push('abort'); },
    }),
  });
  receiver.handleMessage({ type: 'file-offer', id: 'abc', name: '../photo.jpg', size: 7 });
  await new Promise(r => setImmediate(r));
  assert.equal(sent.length, 0, 'waits for Accept before replying file-accept');
  await receiver.accept('abc');
  assert.equal(sent[0].type, 'file-accept');
  receiver.handleMessage({ type: 'file-chunk', id: 'abc', index: 0, data: Buffer.from('abc').toString('base64') });
  receiver.handleMessage({ type: 'file-chunk', id: 'abc', index: 1, data: Buffer.from('defg').toString('base64') });
  receiver.handleMessage({ type: 'file-complete', id: 'abc' });
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(writes.map(w => w[1]), [3, 4]);
  assert.deepEqual(sent.map(m => m.type), ['file-accept', 'file-ack', 'file-ack', 'file-done']);
  assert.equal(sent.at(-1).ok, true);
  assert.ok(finished);
  assert.equal(base64Size('YWJj'), 3);
  assert.equal(base64Size('not base64!'), -1);
});

test('a failed native write declines the rest of the file and discards the partial copy', async () => {
  const sent = [];
  const log = [];
  const receiver = new WebFileTransfer({
    send: m => sent.push(m), emit() {},
    createSink: async () => ({
      write: async () => { throw new Error('Storage full'); },
      close: async () => ({}),
      abort: () => log.push('abort'),
    }),
  });
  receiver.handleMessage({ type: 'file-offer', id: 'f1', name: 'big.bin', size: 3 });
  await new Promise(r => setImmediate(r));
  await receiver.accept('f1');
  receiver.handleMessage({ type: 'file-chunk', id: 'f1', index: 0, data: 'YWJj' });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(sent.at(-1).type, 'file-done');
  assert.equal(sent.at(-1).ok, false);
  assert.match(sent.at(-1).error, /Storage full/);
  assert.deepEqual(log, ['abort']);
});

test('low-latency mode drops to 480p, lowers fps and caps the bitrate', () => {
  const encoding = { maxBitrate: 4000000 };
  assert.equal(applyQualityMode(encoding, 'low'), true);
  assert.deepEqual(encoding, { maxBitrate: LOW_LATENCY.maxBitrate, scaleResolutionDownBy: 2.25, maxFramerate: 20 });
  assert.equal(applyQualityMode(encoding, 'saver'), false);
  assert.equal(normalizePreset('low'), 'saver');
  assert.ok(nextVideoBitrate(700000, { availableBitrate: 9e6, loss: 0 }, LOW_LATENCY.maxBitrate) <= LOW_LATENCY.maxBitrate);
  assert.equal(applyQualityMode(encoding, 'auto'), true);
  assert.equal(encoding.scaleResolutionDownBy, 1);
  assert.equal(applyQualityMode({}, 'auto'), false, 'auto leaves an untouched encoder alone');

  const game = {};
  assert.equal(applyQualityMode(game, 'gaming', { allow60Fps: false }), true);
  assert.equal(game.maxFramerate ?? 30, 30, '60 fps requires host opt-in');
  assert.equal(applyQualityMode(game, 'gaming', { allow60Fps: true }), true);
  assert.equal(game.maxFramerate, 60);
  assert.equal(game.scaleResolutionDownBy, 1.5);
});

test('adaptive resolution steps between 480p, 720p and 1080p and tracks session bandwidth', () => {
  assert.equal(chooseResolutionTier(1080, { loss: 0.08 }), 720);
  assert.equal(chooseResolutionTier(720, { rttMs: 350 }), 480);
  assert.equal(chooseResolutionTier(480, { loss: 0.1 }), 480);
  assert.equal(chooseResolutionTier(480, { loss: 0, rttMs: 40, availableBitrate: 2000000 }), 720);
  assert.equal(chooseResolutionTier(720, { loss: 0, rttMs: 40, availableBitrate: 3000000 }), 1080);

  const monitor = createBandwidthMonitor();
  monitor.record('s1', 1000, 0);
  monitor.record('s1', 6000, 10000);
  monitor.record('s2', 4000, 20000);
  const snap = monitor.snapshot(20000);
  assert.equal(snap.totalBytes, 10000);
  assert.equal(snap.elapsedSec, 20);
  assert.ok(snap.mbPerHour > 0);
});

test('keep-awake prefers the native flag and releases it', async () => {
  const calls = [];
  const awake = createKeepAwake({ native: { setKeepAwake: async ({ enabled }) => calls.push(enabled) }, nav: {}, doc: null });
  assert.equal((await awake.set(true)).method, 'native');
  assert.equal(awake.active, true);
  await awake.set(false);
  assert.deepEqual(calls, [true, false]);
  const unsupported = createKeepAwake({ native: null, nav: {}, doc: null });
  assert.equal((await unsupported.set(true)).method, 'unsupported');
});

test('host overlay accepts only small, normalized annotation shapes', () => {
  assert.deepEqual(cleanShape({ tool: 'arrow', color: '#ffd23f', points: [[0.1, 0.2], [0.5, 0.6]] }),
    { tool: 'arrow', color: '#ffd23f', points: [[0.1, 0.2], [0.5, 0.6]] });
  assert.equal(cleanShape({ tool: 'arrow', points: [[0, 0], [2, 0]] }), null);
  assert.equal(cleanShape({ tool: 'script', points: [[0, 0], [1, 1]] }), null);
  assert.equal(cleanShape({ tool: 'box', points: [[0, 0], [0.5, 0.5], [1, 1]] }), null);
  assert.equal(cleanShape({ tool: 'pen', color: 'red', points: [[0, 0], [1, 1]] }).color, '#ff3b5c');
  const long = cleanShape({ tool: 'pen', points: Array.from({ length: 900 }, (_, i) => [i / 900, 0.5]) });
  assert.equal(long.points.length, 400);
});

test('device cards store valid custom icons and allow editing without adding a PIN', () => {
  let list = addFavorite([], { kind: 'internet', id: '450 280 166', icon: 'gamepad' });
  list = addFavorite(list, { kind: 'lan', host: '192.168.1.10', port: 47890, icon: 'invalid-icon' });
  assert.equal(list[0].icon, 'server', 'LAN falls back to server icon');
  assert.equal(list[1].icon, 'gamepad');
  list = updateFavorite(list, list[1], { name: 'Gaming Rig', icon: 'work', pin: '999999' });
  assert.equal(list[1].name, 'Gaming Rig');
  assert.equal(list[1].icon, 'work');
  assert.equal('pin' in list[1], false);
  // Updating without changing icon preserves existing icon.
  list = renameFavorite(list, list[1], 'Main Rig');
  assert.equal(list[1].icon, 'work');
  assert.equal(list[1].name, 'Main Rig');
});

test('session settings clamp ranges, cap shortcuts, reorder safely and score signal bars', () => {
  const cleaned = cleanSettings({
    layout: 'unknown',
    pointerSpeed: 99,
    scrollSpeed: 0.01,
    cursorSize: 'huge',
    haptics: false,
    qualityBadge: false,
    shortcuts: ['copy', 'copy', 'bogus', 'paste', 'cut', 'undo', 'redo', 'save', 'find', 'newTab', 'enter'],
    gamePad: 'dpad',
  });
  assert.equal(cleaned.layout, DEFAULT_SETTINGS.layout);
  assert.equal(cleaned.pointerSpeed, 3);
  assert.equal(cleaned.scrollSpeed, 0.25);
  assert.equal(cleaned.cursorSize, 'm');
  assert.equal(cleaned.haptics, false);
  assert.equal(cleaned.qualityBadge, false);
  assert.equal(cleaned.gamePad, 'wasd');
  assert.equal(cleaned.shortcuts.length, MAX_SHORTCUTS);
  assert.equal(cleaned.shortcuts.includes('bogus'), false);
  assert.deepEqual(toggleShortcut(['copy', 'paste'], 'copy'), ['paste']);
  assert.deepEqual(toggleShortcut(['copy'], 'undo'), ['copy', 'undo']);
  assert.equal(toggleShortcut(cleaned.shortcuts, 'del').length, MAX_SHORTCUTS);
  assert.deepEqual(moveShortcut(['copy', 'paste', 'undo'], 'undo', -1), ['copy', 'undo', 'paste']);
  assert.deepEqual(moveShortcut(['copy', 'paste'], 'copy', -1), ['copy', 'paste']);
  assert.equal(signalLevel(null), 0);
  assert.equal(signalLevel({ rttMs: 40, loss: 0 }), 4);
  assert.equal(signalLevel({ rttMs: 100, loss: 0.01 }), 3);
  assert.equal(signalLevel({ rttMs: 200, loss: 0 }), 2);
  assert.equal(signalLevel({ rttMs: 450, loss: 0 }), 1);
});

test('haptics throttle rapid taps and fall back to navigator.vibrate if native fails', async () => {
  let clock = 0;
  const nativeCalls = [];
  const vibrated = [];
  const haptics = createHaptics({
    native: { haptic: async ({ style }) => { nativeCalls.push(style); if (style === 'heavy') throw new Error('no engine'); } },
    nav: { vibrate: ms => vibrated.push(ms) },
    now: () => clock,
  });
  assert.equal(haptics.tap('light'), true);
  assert.equal(haptics.tap('medium'), false, 'throttled within 40ms');
  clock = 100;
  assert.equal(haptics.tap('heavy'), true);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(nativeCalls, ['light', 'heavy']);
  assert.deepEqual(vibrated, [24]);
  clock = 200;
  assert.equal(haptics.tap('medium'), true);
  assert.deepEqual(vibrated, [24, 14]);
});
