const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const React = require('react');
const { transformSync } = require('esbuild');

// Run the workspace and its real sharing code with mocked platform APIs and
// child components. Compiling in memory avoids any writes to the source tree.
// No live screen, socket, signaling service or Electron process is involved.
const file = path.resolve(__dirname, '../src/components/RemoteDesktopWorkspace.jsx');
const workspace = transformSync(readFileSync(file, 'utf8'), { loader: 'jsx', format: 'cjs' }).code;
const screen = { id: 'screen:1', kind: 'screen', name: 'Desktop', bounds: { width: 1920, height: 1080 } };
const app = { id: 'window:1', kind: 'window', name: 'Only this window', bounds: null };

// Render only the top-level workspace. Each explicit render commits pending
// effects, keeping state, callbacks and refs across simulated user actions.
function shallowRenderer() {
  const slots = [];
  let cursor, effects, tree;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const hooks = {
    ...React,
    useRef(value) { return slots[cursor++] ??= { current: value }; },
    useState(value) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof value === 'function' ? value() : value;
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useCallback(callback, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) slots[i] = { callback, deps };
      return slots[i].callback;
    },
    useEffect(effect, deps) {
      const i = cursor++;
      if (!same(slots[i]?.deps, deps)) effects.push(() => {
        slots[i]?.cleanup?.();
        slots[i] = { deps, cleanup: effect() };
      });
    },
  };
  function elements(node) {
    if (Array.isArray(node)) return node.flatMap(elements);
    return React.isValidElement(node) ? [node, ...elements(node.props.children)] : [];
  }
  return {
    hooks,
    async render(Component) {
      await new Promise(resolve => setImmediate(resolve));
      cursor = 0;
      effects = [];
      tree = Component();
      for (const commit of effects) commit();
    },
    find: predicate => elements(tree).find(predicate),
    unmount: () => slots.forEach(slot => slot?.cleanup?.()),
  };
}

async function mountHost(t, mode) {
  const ui = shallowRenderer();
  const ipc = {};
  const host = { requested: [], tracks: [], shared: [], bounds: [], ended: 0 };
  const api = new Proxy({
    isElectron: true,
    getInfo: async () => ({ pin: '123456', requireApproval: false, allowRemoteControl: true }),
    getSources: async includeWindows => {
      (host.scans ??= []).push(includeWindows);
      return includeWindows ? [screen, app] : [screen];
    },
    setActiveBounds: bounds => host.bounds.push(bounds),
    reserveInternet: async () => true,
    releaseInternet: () => { host.ended++; },
    disconnectViewer: () => { host.ended++; },
    setRemoteControl: async enabled => ({ pin: '123456', requireApproval: false, allowRemoteControl: enabled }),
    clearAnnotations() {},
    hostSendSignal() {},
  }, { get(obj, key) {
    if (String(key).startsWith('on')) return cb => { ipc[key] = cb; return () => delete ipc[key]; };
    return obj[key];
  } });
  const mediaDevices = {
    async getUserMedia({ video }) {
      const id = video.mandatory.chromeMediaSourceId;
      host.requested.push(id);
      if (host.deny === id) throw new Error('Window unavailable');
      const track = { id, kind: 'video', readyState: 'live', stop() { this.readyState = 'ended'; } };
      host.tracks.push(track);
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    },
  };
  class PeerConnection {
    createDataChannel() { return { close() {} }; }
    addTrack(track) { this.track = track; host.shared.push(track.id); }
    getSenders() {
      return [{ track: this.track, replaceTrack: async next => {
        if (host.rejectSwitch) throw new Error('Cannot replace track');
        this.addTrack(next);
      } }];
    }
    async createOffer() { return { sdp: 'mock' }; }
    async setLocalDescription() {}
    close() {}
  }
  class Peer extends EventEmitter {
    constructor(id, options) {
      super();
      this.id = id;
      this.options = options;
      host.peer = this;
    }
    call(id, stream) {
      const peerConnection = new PeerConnection();
      peerConnection.addTrack(stream.getVideoTracks()[0]);
      return Object.assign(new EventEmitter(), { peerConnection, close() {} });
    }
    destroy() {}
  }
  const noop = () => null;
  const imports = {
    react: ui.hooks, 'lucide-react': require('lucide-react'),
    '../lib/peerLoader': { loadPeer: async () => {
      if (host.delay) await host.delay;
      return Peer;
    } },
    '@capacitor/core': { Capacitor: { isNativePlatform: () => false } },
    './VideoMetrics': { useAdaptiveVideo: noop, VideoMetrics: noop, applyQualityToPeer: noop },
    './SessionFeatures': {
      AnnotationLayer: noop, ANNOTATION_COLORS: ['#ff3b5c'], ConnectionTestPanel: noop, DeviceCards: noop,
      DisplayPicker: noop, DisplayRequestDialog: noop, FloatingToolbar: noop, GamePad: noop, PairingQr: noop,
      QrScanner: noop, QualityBadge: noop, RecordingConsentDialog: noop, SessionSettings: noop, ShortcutBar: noop,
    },
    './SecurityModal': noop,
    '../lib/i18n': require('../src/lib/i18n.js'),
    '../lib/pinchZoom': require('../src/lib/pinchZoom.js'),
    '../lib/touchpad': require('../src/lib/touchpad.js'),
    '../lib/viewerPrefs': require('../src/lib/viewerPrefs.js'),
    '../lib/videoMetrics': require('../src/lib/videoMetrics.js'),
    '../lib/sessionSettings': require('../src/lib/sessionSettings.js'),
    '../lib/haptics': require('../src/lib/haptics.js'),
    '../lib/pairingLink': require('../src/lib/pairingLink.js'),
    '../lib/keepAwake': require('../src/lib/keepAwake.js'),
    '../lib/mobileFiles': require('../src/lib/mobileFiles.js'),
    '../lib/deviceName': require('../src/lib/deviceName.js'),
    './SessionTools': {
      SessionHistory: noop,
      SessionHistoryContent: noop,
      ToolModal: noop,
      useSessionHistory: () => ({ rows: [], enabled: false, storageError: false, setEnabled: noop, clear: noop }),
      ClipboardTools: noop,
    },
    './LanPairing': noop, './FileTransferPanel': noop, './ChatBoxPanel': noop,
    './WorkspaceControls': {
      DeviceStrip: noop, EmptyDisplay: noop, IconButton: noop, PermissionSwitch: noop,
      UpdateNotice: noop, WorkspaceHeader: noop, WorkspaceSidebar: noop,
    },
    '../data/downloads': { APP_VERSION: 'test' }, '../lib/deviceIdentity': {},
    '../lib/mobileUpdates': require('../src/lib/mobileUpdates.js'),
    '../lib/shareSource': require('../src/lib/shareSource.js'),
    '../lib/remotePointer': require('../src/lib/remotePointer.js'),
    '../lib/webFileTransfer': require('../src/lib/webFileTransfer.js'),
    '../lib/internetTransport': { ...require('../src/lib/internetTransport.js'), loadOrCreateDeviceId: () => '123456789', loadTurnConfig: () => ({}) },
    '../lib/lanUrl': require('../src/lib/lanUrl.js'),
    '../lib/viewerSession': require('../src/lib/viewerSession.js'),
  };
  const mod = { exports: {} };
  runInNewContext(workspace, {
    module: mod, require: name => imports[name], crypto,
    window: { veloxDesktop: api }, document: { addEventListener() {}, removeEventListener() {} },
    navigator: { mediaDevices }, RTCPeerConnection: PeerConnection,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {},
  });
  const render = () => ui.render(mod.exports.default);
  t.after(ui.unmount);
  await render();
  await render();
  host.startViewer = async () => {
    const type = (id, value) => ui.find(el => el.props.id === id).props.onChange({ target: { value } });
    type('rd-device-id', '876 543 210');
    type('rd-pin', '123456');
    await render();
    ui.find(el => el.type === 'form').props.onSubmit({ preventDefault() {} });
    await render();
  };
  host.cancelViewer = async () => {
    ui.find(el => el.props.className === 'vd-cta vd-stop').props.onClick();
    await render();
  };
  host.select = async (source) => {
    ui.find(el => el.type === 'button' && el.key === source.kind).props.onClick();
    await render();
    ui.find(el => el.type === 'button' && el.key === source.id).props.onClick();
    await render();
  };
  host.connect = async () => {
    if (mode === 'LAN') ipc.onHostViewerJoined({ name: 'Viewer' });
    else {
      host.sent = [];
      const conn = Object.assign(new EventEmitter(), { open: true, peer: 'viewer', send: msg => host.sent.push(msg), close() {} });
      host.peer.emit('connection', conn);
      conn.emit('data', { type: 'auth', pin: '123456' });
    }
    await render();
  };
  host.assertStopped = async () => {
    await render();
    assert.equal(host.ended, 1);
    assert.equal(host.bounds.at(-1), null);
    assert.ok(host.tracks.every(track => track.readyState === 'ended'));
    assert.ok(ui.find(el => el.props.role === 'alert'), 'Host sees a sharing error');
  };
  host.ui = ui;
  host.render = render;
  return host;
}

test('Internet viewer skips ID allocation and uses a fresh identifier on reconnect', async t => {
  const host = await mountHost(t, 'Internet');
  await host.startViewer();
  const first = host.peer.id;
  assert.match(first, /^viewer-[a-f0-9-]{36}$/);
  assert.equal(host.peer.options.config.iceCandidatePoolSize, 1);
  await host.cancelViewer();
  await host.startViewer();
  assert.notEqual(first, host.peer.id);
});

test('relay settings apply to the running Internet host without re-registering its ID', async t => {
  const host = await mountHost(t, 'Internet');
  const original = host.peer;
  assert.ok(!original.options.config.iceServers.some(s => String(s.urls).startsWith('turn:')));
  host.ui.find(el => el.props.className === 'vd-link vd-relay-link').props.onClick();
  await host.render();
  host.ui.find(el => el.props['aria-label'] === 'TURN server URL').props.onChange({ target: { value: 'turn:relay.example.com:3478' } });
  await host.render();
  await host.render();
  assert.equal(host.peer, original, 'the Internet ID stays registered');
  assert.ok(original.options.config.iceServers.some(s => s.urls === 'turn:relay.example.com:3478'));
});

test('toggling annotations keeps remote control status synced after host toggles control', async t => {
  const host = await mountHost(t, 'Internet');
  await host.connect();
  const controlSwitch = host.ui.find(el => el.props?.label === 'Full control');
  const annotateSwitch = host.ui.find(el => el.props?.label === 'Allow screen annotations');
  await controlSwitch.props.onChange(false);
  await host.render();
  host.sent.length = 0;
  annotateSwitch.props.onChange(false);
  const meta = host.sent.find(m => m.type === 'source-meta');
  assert.ok(meta, 're-sent source metadata');
  assert.equal(meta.annotations, false);
  assert.equal(meta.allowRemoteControl, false, 'must not revert to stale allowRemoteControl=true');
});

test('cancelling while the viewer module loads prevents a late connection', async t => {
  const host = await mountHost(t, 'Internet');
  const original = host.peer;
  let resolve;
  host.delay = new Promise(done => { resolve = done; });
  await host.startViewer();
  await host.cancelViewer();
  resolve();
  await new Promise(done => setImmediate(done));
  assert.equal(host.peer, original);
});

test('capture screens first and only scan windows on first use', async t => {
  const host = await mountHost(t, 'LAN');
  assert.deepEqual(host.scans, [false]);
  await host.select(app);
  await host.select(screen);
  await host.select(app);
  assert.deepEqual(host.scans, [false, true]);
});

for (const mode of ['LAN', 'Internet']) {
  test(mode + ' never substitutes a full display for an unavailable window', async t => {
    const host = await mountHost(t, mode);
    await host.select(app);
    host.deny = app.id;
    await host.connect();
    assert.deepEqual(host.requested, [app.id]);
    assert.deepEqual(host.shared, []);
    await host.assertStopped();
  });

  for (const failure of ['capture', 'replaceTrack']) {
    test(mode + ' stops the old display when switching fails at ' + failure, async t => {
      const host = await mountHost(t, mode);
      await host.connect();
      assert.deepEqual(host.shared, [screen.id]);
      if (failure === 'capture') host.deny = app.id;
      else host.rejectSwitch = true;
      await host.select(app);
      assert.deepEqual(host.requested, [screen.id, app.id]);
      assert.deepEqual(host.shared, [screen.id]);
      await host.assertStopped();
    });
  }

  test(mode + ' ignores the replaced track ending and stops when the current window closes', async t => {
    const host = await mountHost(t, mode);
    await host.connect();
    await host.select(app);
    assert.deepEqual(host.shared, [screen.id, app.id]);
    assert.equal(host.bounds.at(-1), null, 'Window sharing has no remote input bounds');
    assert.equal(host.tracks[0].readyState, 'ended');
    host.tracks[0].onended?.();
    assert.equal(host.ended, 0);
    assert.equal(host.tracks[1].readyState, 'live');
    host.tracks[1].onended();
    assert.deepEqual(host.requested, [screen.id, app.id]);
    await host.assertStopped();
  });
}
