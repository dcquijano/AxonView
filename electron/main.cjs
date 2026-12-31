const {
  app,
  BrowserWindow,
  shell,
  ipcMain,
  desktopCapturer,
  screen,
  dialog,
  Tray,
  Menu,
  Notification,
  clipboard,
  nativeImage,
  nativeTheme,
  safeStorage,
} = require('electron');
const path = require('path');
const os = require('os');
const https = require('node:https');
const fs = require('node:fs');
const {
  hostIdentity,
  readCertificate,
  trustStore,
  viewerSlot,
  lanUrl,
  isAllowedOrigin,
  constantTimePinMatch,
  createPinLimiter,
} = require('./lanSecurity.cjs');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { InputController } = require('./inputController.cjs');
const { FileTransferEndpoint } = require('./fileTransfer.cjs');
const { AppUpdater } = require('./updater.cjs');
const { createAnnotationOverlay } = require('./annotationOverlay.cjs');
const {
  generateTotpSecret,
  verifyTotpCode,
  otpauthUri,
  generateBackupCodes,
  consumeBackupCode,
} = require('./totp.cjs');
const { createActivityLog } = require('./activityLog.cjs');

// Override with VELOXDESK_PORT to run a second instance on the same PC (useful for testing).
const DEFAULT_PORT = Number(process.env.VELOXDESK_PORT) || 47890;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let annotationOverlay = null;
const getAnnotationOverlay = () => (annotationOverlay ??= createAnnotationOverlay({ BrowserWindow, screen }));
const clearAnnotations = () => annotationOverlay?.clear();
const inputController = new InputController();

const getTurnFilePath = () => path.join(app.getPath('userData'), 'turn-config.bin');

function readEncryptedTurnConfig() {
  try {
    const file = getTurnFilePath();
    if (!fs.existsSync(file)) return { urls: '', username: '', credential: '', encrypted: safeStorage.isEncryptionAvailable() };
    const raw = fs.readFileSync(file);
    let jsonStr;
    if (safeStorage.isEncryptionAvailable()) {
      jsonStr = safeStorage.decryptString(raw);
    } else {
      return { urls: '', username: '', credential: '', encrypted: false };
    }
    const parsed = JSON.parse(jsonStr);
    return {
      urls: String(parsed?.urls || ''),
      username: String(parsed?.username || ''),
      credential: String(parsed?.credential || ''),
      encrypted: true,
    };
  } catch {
    return { urls: '', username: '', credential: '', encrypted: safeStorage.isEncryptionAvailable() };
  }
}

function writeEncryptedTurnConfig(cfg) {
  const clean = {
    urls: String(cfg?.urls || '').trim(),
    username: String(cfg?.username || '').trim(),
    credential: String(cfg?.credential || ''),
  };
  if (!clean.urls && !clean.username && !clean.credential) {
    try { fs.rmSync(getTurnFilePath(), { force: true }); } catch { /* ignore */ }
    return { ok: true, encrypted: safeStorage.isEncryptionAvailable() };
  }
  if (!safeStorage.isEncryptionAvailable()) {
    return { ok: false, encrypted: false, error: 'OS credential encryption is unavailable on this system.' };
  }
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const encrypted = safeStorage.encryptString(JSON.stringify(clean));
    fs.writeFileSync(getTurnFilePath(), encrypted, { mode: 0o600 });
    return { ok: true, encrypted: true };
  } catch (err) {
    return { ok: false, encrypted: false, error: err?.message || 'Failed to save encrypted relay settings.' };
  }
}

function restoreMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showDesktopNotification(title, body) {
  try {
    if (!Notification.isSupported()) return;
    const note = new Notification({
      title: String(title || 'AxonView').slice(0, 80),
      body: String(body || '').slice(0, 200),
      icon: path.join(__dirname, '../build/icon.png'),
    });
    note.on('click', restoreMainWindow);
    note.show();
  } catch {
    // Ignore notification errors on headless/restricted systems
  }
}

function updateTrayMenu() {
  if (!tray) return;
  const visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const menu = Menu.buildFromTemplate([
    visible
      ? {
          label: 'Hide to Tray',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
          },
        }
      : { label: 'Show AxonView', click: restoreMainWindow },
    { type: 'separator' },
    ...(process.platform === 'win32'
      ? [{
          label: 'Allow Remote Control',
          type: 'checkbox',
          checked: allowRemoteControl,
          click: (item) => {
            allowRemoteControl = Boolean(item.checked);
            if (!allowRemoteControl) inputController.releaseAll();
            if (activeViewerWs) {
              sendJson(activeViewerWs, { type: 'host-control-state', allowRemoteControl });
            }
            notifyRenderer('rd:host-state', getLocalNetworkInfo());
          },
        }]
      : []),
    { type: 'separator' },
    {
      label: 'Quit AxonView',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createSystemTray() {
  if (tray) return;
  try {
    const iconFile = process.platform === 'win32' ? '../build/icon.ico' : '../build/icon.png';
    const img = nativeImage.createFromPath(path.join(__dirname, iconFile));
    const icon =
      process.platform === 'win32' || img.isEmpty()
        ? img
        : img.resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('AxonView — Running in background');
    tray.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
        mainWindow.hide();
      } else {
        restoreMainWindow();
      }
    });
    tray.on('double-click', restoreMainWindow);
    updateTrayMenu();
  } catch {
    // Tray may be unavailable in minimal Linux desktop environments
  }
}

// Host server state
let httpServer = null;
const slot = viewerSlot();
const pinLimiter = createPinLimiter({ maxAttempts: 5, windowMs: 5 * 60 * 1000 });
let internetSession = null;
let identity;
let trusted;
let lanError = '';
const DISK_LIMIT = 4 * 1024 ** 3;
let wss = null;
let hostPort = DEFAULT_PORT;
let hostPin = generatePin();
let pinTtl = 'never'; // 'never' | '15m' | '1h' | '24h' | 'after-session'
let pinExpiresAt = 0;
let allowRemoteControl = process.platform === 'win32';
let allowFileTransfer = true;
let allowClipboard = true;
let requireApproval = true;
let activityLog = null;
const PIN_TTL_MS = { '15m': 15 * 60 * 1000, '1h': 60 * 60 * 1000, '24h': 24 * 60 * 60 * 1000 };
let pendingTotpSecret = '';
let totpConfig = { enabled: false, secret: '', backupHashes: [], lastUsedStep: -1 };
let activeDisplayBounds = null;
let activeViewerWs = null;
let activeViewerInfo = null;
const pendingRequests = new Map();
const APPROVAL_TIMEOUT_MS = 45000;

const appUpdater = new AppUpdater((payload) => notifyRenderer('updater:status', payload));

// Viewer client state (connecting to another PC)
let viewerClientWs = null;

// File transfer: received files always go to a dedicated folder, never elsewhere.
const getReceiveDir = () => path.join(app.getPath('downloads'), 'AxonView Received');

function socketSender(getSocket) {
  return (msg) => {
    const ws = getSocket();
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };
}

// "host" channel: a viewer is connected to THIS pc. "viewer" channel: THIS pc is viewing another one.
const hostFiles = new FileTransferEndpoint({
  send: socketSender(() => activeViewerWs),
  emit: (evt) => notifyRenderer('rd:file-event', { ...evt, channel: 'host' }),
  getSaveDir: getReceiveDir,
  isReceiveAllowed: () => allowFileTransfer,
  indexPath: path.join(app.getPath('userData'), 'file-partials-host.json'),
});
const viewerFiles = new FileTransferEndpoint({
  send: socketSender(() => viewerClientWs),
  emit: (evt) => notifyRenderer('rd:file-event', { ...evt, channel: 'viewer' }),
  getSaveDir: getReceiveDir,
  isReceiveAllowed: () => allowFileTransfer,
  indexPath: path.join(app.getPath('userData'), 'file-partials-viewer.json'),
});
const fileEndpointFor = (channel) =>
  channel === 'host' ? hostFiles : channel === 'viewer' ? viewerFiles : null;

function generatePin() {
  return String(crypto.randomInt(100000, 1000000));
}

const getPinEncryptedPath = () => path.join(app.getPath('userData'), 'session-pin.bin');
const getPinFallbackPath = () => path.join(app.getPath('userData'), 'session-pin.json');

function saveHostPin(pin) {
  const clean = String(pin || '').trim();
  if (!/^\d{6}$/.test(clean)) return;
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    if (safeStorage.isEncryptionAvailable()) {
      fs.writeFileSync(getPinEncryptedPath(), safeStorage.encryptString(clean), { mode: 0o600 });
      try { fs.rmSync(getPinFallbackPath(), { force: true }); } catch { /* ignore */ }
    } else {
      fs.writeFileSync(getPinFallbackPath(), JSON.stringify({ pin: clean }), { encoding: 'utf8', mode: 0o600 });
    }
  } catch {
    // Keep PIN working in memory if disk write fails
  }
}

function loadOrCreateHostPin() {
  try {
    const encFile = getPinEncryptedPath();
    if (fs.existsSync(encFile) && safeStorage.isEncryptionAvailable()) {
      const dec = safeStorage.decryptString(fs.readFileSync(encFile)).trim();
      if (/^\d{6}$/.test(dec)) return dec;
    }
    const rawFile = getPinFallbackPath();
    if (fs.existsSync(rawFile)) {
      const parsed = JSON.parse(fs.readFileSync(rawFile, 'utf8'));
      const raw = String(parsed?.pin || '').trim();
      if (/^\d{6}$/.test(raw)) {
        if (safeStorage.isEncryptionAvailable()) saveHostPin(raw);
        return raw;
      }
    }
  } catch {
    // Generate a fresh PIN below if stored data is unreadable
  }
  const fresh = generatePin();
  saveHostPin(fresh);
  return fresh;
}

const getTotpFilePath = () => path.join(app.getPath('userData'), 'totp.bin');
const getPinMetaPath = () => path.join(app.getPath('userData'), 'pin-meta.json');

function savePinMeta() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getPinMetaPath(), JSON.stringify({ pinTtl, pinExpiresAt }), { mode: 0o600 });
  } catch { /* ignore */ }
}

function loadPinMeta() {
  try {
    const file = getPinMetaPath();
    if (!fs.existsSync(file)) return;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (['never', '15m', '1h', '24h', 'after-session'].includes(parsed?.pinTtl)) pinTtl = parsed.pinTtl;
    pinExpiresAt = Number.isFinite(Number(parsed?.pinExpiresAt)) ? Number(parsed.pinExpiresAt) : 0;
  } catch { /* ignore */ }
}

function rotateHostPin(reason = 'manual') {
  hostPin = generatePin();
  pinExpiresAt = PIN_TTL_MS[pinTtl] ? Date.now() + PIN_TTL_MS[pinTtl] : 0;
  saveHostPin(hostPin);
  savePinMeta();
  activityLog?.record({ event: 'pin-rotated', detail: `PIN rotated (${reason})` });
  notifyRenderer('rd:host-state', getLocalNetworkInfo());
}

function ensureValidHostPin() {
  if (PIN_TTL_MS[pinTtl] && pinExpiresAt > 0 && Date.now() >= pinExpiresAt) {
    rotateHostPin('expired');
  }
}

function saveTotpConfig() {
  const file = getTotpFilePath();
  if (!totpConfig.enabled || !totpConfig.secret) {
    try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
    return true;
  }
  if (!safeStorage.isEncryptionAvailable()) return false;
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(totpConfig)), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

function loadTotpConfig() {
  try {
    const file = getTotpFilePath();
    if (!fs.existsSync(file) || !safeStorage.isEncryptionAvailable()) return;
    const parsed = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    if (parsed?.enabled && typeof parsed.secret === 'string') {
      totpConfig = {
        enabled: true,
        secret: parsed.secret,
        backupHashes: Array.isArray(parsed.backupHashes) ? parsed.backupHashes : [],
        lastUsedStep: Number.isFinite(Number(parsed.lastUsedStep)) ? Number(parsed.lastUsedStep) : -1,
      };
    }
  } catch { /* leave disabled */ }
}

function checkTotpOrBackup(rawCode) {
  if (!totpConfig.enabled) return { ok: true };
  const code = String(rawCode || '').trim();
  if (!code) return { ok: false, reason: 'Two-factor authentication code required.' };
  const totp = verifyTotpCode(totpConfig.secret, code, { lastUsedStep: totpConfig.lastUsedStep });
  if (totp.ok) {
    totpConfig.lastUsedStep = totp.step;
    saveTotpConfig();
    return { ok: true };
  }
  const backup = consumeBackupCode(totpConfig.backupHashes, code);
  if (backup.ok) {
    totpConfig.backupHashes = backup.remaining;
    saveTotpConfig();
    activityLog?.record({ event: 'security-updated', detail: `Backup code used (${backup.remaining.length} left)` });
    return { ok: true };
  }
  return { ok: false, reason: 'Invalid two-factor authentication code.' };
}

function getLocalNetworkInfo() {
  const nets = os.networkInterfaces();
  const addresses = [];

  for (const [ifaceName, entries] of Object.entries(nets)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push({
          interface: ifaceName,
          address: entry.address,
          isPrivate:
            entry.address.startsWith('192.168.') ||
            entry.address.startsWith('10.') ||
            /^172\.(1[6-9]|2\d|3[0-1])\./.test(entry.address),
        });
      }
    }
  }

  addresses.sort((a, b) => Number(b.isPrivate) - Number(a.isPrivate));

  return {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    port: hostPort,
    pin: hostPin,
    pinTtl,
    pinExpiresAt,
    totpEnabled: Boolean(totpConfig.enabled),
    allowRemoteControl,
    allowFileTransfer,
    allowClipboard,
    requireApproval,
    receiveDir: getReceiveDir(),
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    serverRunning: Boolean(wss),
    lanError,
    fingerprint: identity?.leaf.fingerprint256,
    trusted: trusted?.list() || [],
    addresses,
    primaryIp: addresses[0]?.address || '127.0.0.1',
  };
}

function notifyRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sendJson(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function clearPendingRequests(reason) {
  for (const [requestId, entry] of pendingRequests.entries()) {
    clearTimeout(entry.timer);
    slot.release(entry.ws);
    if (reason) {
      sendJson(entry.ws, { type: 'auth-fail', reason });
      try {
        entry.ws.close();
      } catch {
        // Ignore
      }
    }
    notifyRenderer('rd:host-incoming-cancelled', { requestId });
  }
  pendingRequests.clear();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.flashFrame(false);
  }
}

function acceptViewerSocket(ws, remoteAddr, viewerName, fileReceiveLimit, markAuthenticated) {
  if (!slot.owns(ws) || ws.readyState !== WebSocket.OPEN) return;
  activeDisplayBounds = null;
  markAuthenticated();
  activeViewerWs = ws;
  activeViewerInfo = {
    address: remoteAddr,
    name: viewerName,
    fileReceiveLimit,
    connectedAt: Date.now(),
  };
  sendJson(ws, {
    type: 'auth-ok',
    hostName: os.hostname(),
    fileReceiveLimit: DISK_LIMIT,
    allowRemoteControl,
    allowFileTransfer,
  });
  notifyRenderer('rd:host-viewer-joined', activeViewerInfo);
}

function stopHostServer() {
  clearPendingRequests('Host server stopped');
  hostFiles.abortAll('The other device disconnected');
  if (activeViewerWs) {
    slot.release(activeViewerWs);
    inputController.releaseAll();
    activeDisplayBounds = null;
    sendJson(activeViewerWs, { type: 'disconnected', reason: 'Host stopped sharing' });
    try {
      activeViewerWs.close(1000);
    } catch {
      // Ignore
    }
    activeViewerWs = null;
    activeViewerInfo = null;
  }
  if (wss) {
    try {
      for (const client of wss.clients) client.close(1000);
      wss.close();
    } catch {
      // Ignore
    }
    wss = null;
  }
  if (httpServer) {
    try {
      httpServer.close();
    } catch {
      // Ignore
    }
    httpServer = null;
  }
}

async function startHostServer(port = DEFAULT_PORT) {
  stopHostServer();
  hostPort = port;
  lanError = '';
  let serverHttp;
  try {
    const dir = app.getPath('userData');
    trusted ??= trustStore(dir);
    identity = await hostIdentity(dir, os.hostname(), getLocalNetworkInfo().addresses.map(a => a.address));
    const { cert, key, minVersion } = identity;
    serverHttp = https.createServer({ cert, key, minVersion }, (req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (reqPath === '/' || reqPath === '/health') {
        res.writeHead(200);
        res.end(
          JSON.stringify({
            ok: true,
            app: 'AxonView',
            host: os.hostname(),
            port: hostPort,
            version: app.getVersion(),
          })
        );
        return;
      }
      res.writeHead(404);
      res.end(JSON.stringify({ ok: false }));
    });

  } catch (error) {
    lanError = 'LAN unavailable. Check the TLS certificate and key. ' + error.message;
    notifyRenderer('rd:host-state', getLocalNetworkInfo());
    return { ok: false, error: lanError };
  }
  return new Promise((resolve) => {
    const server = new WebSocketServer({
      server: serverHttp,
      maxPayload: 1024 * 1024,
      verifyClient: (info, cb) => {
        if (!isAllowedOrigin(info.origin)) {
          cb(false, 403, 'Forbidden origin');
          return;
        }
        cb(true);
      },
    });
    server.on('error', () => {}); // The underlying HTTPS server also emits listen errors.
    serverHttp.on('error', (err) => {
      lanError = err.message;
      if (httpServer === serverHttp) httpServer = null;
      if (wss === server) wss = null;
      notifyRenderer('rd:host-state', getLocalNetworkInfo());
      resolve({ ok: false, error: err.message });
    });

    serverHttp.listen(port, '0.0.0.0', () => {
      httpServer = serverHttp;
      wss = server;
      notifyRenderer('rd:host-state', getLocalNetworkInfo());
      resolve({ ok: true, info: getLocalNetworkInfo() });
    });

    server.on('connection', (ws, req) => {
      const remoteAddr = (req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
      let authenticated = false;
      let pendingRequestId = null;
      ws.on('error', () => ws.terminate());

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }

        if (!msg || ws.readyState !== WebSocket.OPEN || wss !== server) return;
        if (msg.type === 'auth') {
          if (authenticated || pendingRequestId) return;
          ensureValidHostPin();
          const lockoutSec = pinLimiter.remainingLockoutSec(remoteAddr);
          if (lockoutSec > 0) {
            sendJson(ws, {
              type: 'auth-fail',
              reason: `Too many failed PIN attempts. Try again in ${lockoutSec}s.`,
            });
            ws.close();
            return;
          }
          if (!constantTimePinMatch(msg.pin, hostPin)) {
            pinLimiter.recordFailure(remoteAddr);
            activityLog?.record({ event: 'auth-failed', detail: 'Invalid session PIN', peer: remoteAddr, transport: 'LAN' });
            sendJson(ws, { type: 'auth-fail', reason: 'Invalid session PIN' });
            ws.close();
            return;
          }
          const twoFa = checkTotpOrBackup(msg.totp);
          if (!twoFa.ok) {
            pinLimiter.recordFailure(remoteAddr);
            activityLog?.record({ event: 'auth-2fa-failed', detail: twoFa.reason, peer: remoteAddr, transport: 'LAN' });
            sendJson(ws, { type: 'auth-fail', reason: twoFa.reason });
            ws.close();
            return;
          }
          pinLimiter.clear(remoteAddr);

          if (!slot.reserve(ws)) {
            sendJson(ws, { type: 'auth-fail', reason: 'Host is busy with another viewer or request.' });
            ws.close(1000);
            return;
          }
          const viewerName = String(msg.viewerName || 'Remote Device').slice(0, 64);

          if (!requireApproval) {
            acceptViewerSocket(ws, remoteAddr, viewerName, msg.fileReceiveLimit, () => {
              authenticated = true;
            });
            return;
          }

          const requestId = crypto.randomUUID();
          pendingRequestId = requestId;
          const expiresAt = Date.now() + APPROVAL_TIMEOUT_MS;

          const timer = setTimeout(() => {
            const entry = pendingRequests.get(requestId);
            if (!entry) return;
            pendingRequests.delete(requestId);
            slot.release(ws);
            pendingRequestId = null;
            sendJson(ws, { type: 'auth-fail', reason: 'Connection request timed out (no response from host).' });
            try {
              ws.close();
            } catch {
              // Ignore
            }
            notifyRenderer('rd:host-incoming-cancelled', { requestId });
            if (pendingRequests.size === 0 && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.flashFrame(false);
            }
          }, APPROVAL_TIMEOUT_MS);

          pendingRequests.set(requestId, {
            ws,
            remoteAddr,
            name: viewerName,
            timer,
            expiresAt,
            accept: () => {
              pendingRequestId = null;
              acceptViewerSocket(ws, remoteAddr, viewerName, msg.fileReceiveLimit, () => {
                authenticated = true;
              });
            },
          });

          sendJson(ws, {
            type: 'auth-pending',
            requestId,
            hostName: os.hostname(),
            timeoutSec: Math.round(APPROVAL_TIMEOUT_MS / 1000),
          });

          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.flashFrame(true);
          }

          notifyRenderer('rd:host-incoming-request', {
            requestId,
            name: viewerName,
            address: remoteAddr,
            expiresAt,
          });
          return;
        }

        if (!authenticated || activeViewerWs !== ws || !slot.owns(ws)) return;

        if (typeof msg.type === 'string' && msg.type.startsWith('file-')) {
          if (ws === activeViewerWs) hostFiles.handleMessage(msg);
          return;
        }

        if (msg.type === 'chat-message') {
          if (ws === activeViewerWs) {
            const text = String(msg.text || '').trim().slice(0, 2000);
            if (!text) return;
            notifyRenderer('rd:chat-event', {
              id: typeof msg.id === 'string' ? msg.id.slice(0, 64) : crypto.randomUUID(),
              senderName: String(msg.senderName || activeViewerInfo?.name || 'Viewer').slice(0, 64),
              text,
              timestamp: Number.isFinite(Number(msg.timestamp)) ? Number(msg.timestamp) : Date.now(),
              channel: 'host',
              self: false,
            });
          }
          return;
        }

        if ((msg.type === 'clipboard' || msg.type === 'clipboard-image') && !allowClipboard) return;
        if (msg.type === 'answer' || msg.type === 'ice-candidate' || msg.type === 'clipboard' ||
            msg.type === 'clipboard-image' || msg.type === 'quality' || msg.type === 'display-request' ||
            msg.type === 'annotation' || msg.type === 'annotation-clear' ||
            msg.type === 'recording-request' || msg.type === 'recording-response' ||
            msg.type === 'recording-stop' || msg.type === 'voice-state' ||
            msg.type === 'voice-offer' || msg.type === 'voice-answer') {
          notifyRenderer('rd:host-signal', msg);
        } else if (msg.type === 'input' && allowRemoteControl && activeDisplayBounds) {
          inputController.handleEvent(msg.event, activeDisplayBounds);
        }
      });

      ws.on('close', () => {
        slot.release(ws);
        if (pendingRequestId) {
          const entry = pendingRequests.get(pendingRequestId);
          if (entry) {
            clearTimeout(entry.timer);
            pendingRequests.delete(pendingRequestId);
            notifyRenderer('rd:host-incoming-cancelled', { requestId: pendingRequestId });
            if (pendingRequests.size === 0 && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.flashFrame(false);
            }
          }
          pendingRequestId = null;
        }
        if (activeViewerWs === ws) {
          inputController.releaseAll();
          clearAnnotations();
          hostFiles.abortAll('The other device disconnected');
          activeViewerWs = null;
          activeViewerInfo = null;
          activeDisplayBounds = null;
          activityLog?.record({ event: 'session-end', detail: 'LAN viewer disconnected', peer: remoteAddr, transport: 'LAN' });
          if (pinTtl === 'after-session') rotateHostPin('after session');
          notifyRenderer('rd:host-viewer-left', { address: remoteAddr });
        }
      });
    });
  });
}

function disconnectViewerClient() {
  viewerFiles.abortAll('Disconnected');
  if (viewerClientWs) {
    try {
      viewerClientWs.close();
    } catch {
      // Ignore
    }
    viewerClientWs = null;
  }
}

function connectToRemoteHost({ host, port, pin, totp, viewerName, attemptId }) {
  disconnectViewerClient();

  const targetHost = String(host || '').trim();
  const targetPort = port ?? DEFAULT_PORT;
  if (!targetHost) {
    return Promise.resolve({ ok: false, error: 'Please enter a valid IP address or hostname.' });
  }

  return new Promise((resolve) => {
    let settled = false;
    let ws;
    let authenticated = false;
    let networkError = false;
    try {
      const url = lanUrl(targetHost, targetPort);
      const options = trusted.options(url, identity?.leaf.toString());
      ws = new WebSocket(url, { ...options, maxPayload: 1024 * 1024 });
    } catch (err) {
      resolve({ ok: false, error: err.message });
      return;
    }
    viewerClientWs = ws;

    let timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          ws.terminate();
        } catch {
          // Ignore
        }
        resolve({
          ok: false,
          error: `Connection timed out reaching ${targetHost}:${targetPort}. Ensure both devices are on the same Wi-Fi (no Guest/AP isolation) and Windows Firewall allows AxonView.`,
        });
      }
    }, 6000);

    ws.on('open', () => {
      if (ws !== viewerClientWs || settled) return;
      sendJson(ws, {
        type: 'auth',
        pin: String(pin || '').trim(),
        ...(totp ? { totp: String(totp).trim() } : {}),
        viewerName: viewerName || os.hostname(),
        fileReceiveLimit: DISK_LIMIT,
      });
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (!msg || ws !== viewerClientWs || (settled && !authenticated)) return;
      if (!settled && msg.type === 'auth-pending') {
        clearTimeout(timeout);
        const waitMs = ((Number(msg.timeoutSec) || 45) + 5) * 1000;
        timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            try {
              ws.terminate();
            } catch {
              // Ignore
            }
            resolve({
              ok: false,
              error: 'Connection request timed out waiting for the host to accept.',
            });
          }
        }, waitMs);
        notifyRenderer('rd:viewer-status', {
          state: 'pending', attemptId,
          hostName: msg.hostName || targetHost,
        });
        return;
      }

      if (msg.type === 'auth-ok') {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          authenticated = true;
          resolve({
            ok: true,
            fileReceiveLimit: msg.fileReceiveLimit,
            hostName: msg.hostName,
            allowRemoteControl: Boolean(msg.allowRemoteControl),
          });
        }
        return;
      }

      if (msg.type === 'auth-fail') {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: msg.reason || 'Authentication failed' });
        }
        return;
      }

      if (!authenticated) return;
      if (typeof msg.type === 'string' && msg.type.startsWith('file-')) {
        if (ws === viewerClientWs) viewerFiles.handleMessage(msg);
        return;
      }

      if (settled && msg.type === 'chat-message') {
        if (ws === viewerClientWs) {
          const text = String(msg.text || '').trim().slice(0, 2000);
          if (!text) return;
          notifyRenderer('rd:chat-event', {
            id: typeof msg.id === 'string' ? msg.id.slice(0, 64) : crypto.randomUUID(),
            senderName: String(msg.senderName || 'Remote PC').slice(0, 64),
            text,
            timestamp: Number.isFinite(Number(msg.timestamp)) ? Number(msg.timestamp) : Date.now(),
            channel: 'viewer',
            self: false,
          });
        }
        return;
      }

      if (
        msg.type === 'clipboard' ||
        msg.type === 'clipboard-image' ||
        msg.type === 'offer' ||
        msg.type === 'ice-candidate' ||
        msg.type === 'host-control-state' ||
        msg.type === 'displays' ||
        msg.type === 'display-response' ||
        msg.type === 'recording-request' ||
        msg.type === 'recording-response' ||
        msg.type === 'recording-stop' ||
        msg.type === 'voice-state' ||
        msg.type === 'voice-offer' ||
        msg.type === 'voice-answer' ||
        msg.type === 'disconnected'
      ) {
        notifyRenderer('rd:viewer-signal', { ...msg, attemptId });
      }
    });

    ws.on('error', (err) => {
      networkError = true;
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve({
          ok: false,
          error: /CERT|SELF_SIGNED|ISSUER|VERIFY/.test(err.code || '')
            ? 'Could not verify this host. Check the LAN address and pair its certificate, or use Internet ID.'
            : err.message || `Could not reach ${targetHost}:${targetPort}`,
        });
      }
    });

    ws.on('close', (code) => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve({ ok: false, error: 'Connection closed by remote host.' });
      }
      if (viewerClientWs === ws) {
        viewerFiles.abortAll('The other device disconnected');
        viewerClientWs = null;
        if (authenticated) notifyRenderer('rd:viewer-closed', { attemptId, unexpected: networkError || code === 1006 });
      }
    });
  });
}

function releaseInternet(id) {
  if (id && internetSession === id) {
    slot.release(id);
    inputController.releaseAll();
    internetSession = null;
    activeDisplayBounds = null;
  }
}

function registerIpcHandlers() {
  ipcMain.handle('rd:reserve-internet', (_event, id) => {
    if (typeof id !== 'string' || !slot.reserve(id)) return false;
    internetSession = id;
    activeDisplayBounds = null;
    return true;
  });
  ipcMain.on('rd:release-internet', (_event, id) => releaseInternet(id));
  ipcMain.handle('rd:export-cert', async () => {
    if (!identity) return { error: 'LAN certificate unavailable.' };
    const choice = await dialog.showSaveDialog(mainWindow, {
      title: 'Save this PC’s public LAN certificate',
      defaultPath: 'AxonView-' + os.hostname() + '.crt',
      filters: [{ name: 'Public certificate', extensions: ['crt'] }],
    });
    if (choice.canceled) return {};
    await fs.promises.writeFile(choice.filePath, identity.leaf.toString(), { flag: 'wx' });
    return { message: 'Certificate exported. Transfer it to the viewing PC using a trusted channel.' };
  });
  ipcMain.handle('rd:pair-host', async (_event, host, port) => {
    const url = lanUrl(host, port);
    const choice = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose the host PC’s public certificate', properties: ['openFile'],
      filters: [{ name: 'Public certificate', extensions: ['crt', 'cer', 'pem'] }],
    });
    if (choice.canceled) return {};
    const file = choice.filePaths[0];
    if ((await fs.promises.stat(file)).size > 65536) throw new Error('Certificate file is too large.');
    const leaf = readCertificate(await fs.promises.readFile(file), new URL(url).hostname);
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question', title: 'Verify the host PC', defaultId: 0, cancelId: 0,
      buttons: ['Cancel', 'Fingerprints match'],
      message: 'Trust ' + new URL(url).host + ' on this device?',
      detail: 'Compare the entire SHA-256 fingerprint with the one displayed on the host PC. Pair only if they match.\n\n' + leaf.fingerprint256,
    });
    if (response !== 1) return {};
    trusted.add(host, port, leaf.toString());
    return { message: 'Paired. Enter the session PIN to connect.', info: getLocalNetworkInfo() };
  });
  ipcMain.handle('rd:forget-host', (_event, url) => {
    trusted.remove(url);
    return { info: getLocalNetworkInfo() };
  });
  ipcMain.handle('rd:get-info', () => {
    ensureValidHostPin();
    return {
      ...getLocalNetworkInfo(),
      viewer: activeViewerInfo,
      pendingRequests: Array.from(pendingRequests.entries()).map(([requestId, entry]) => ({
        requestId,
        name: entry.name,
        address: entry.remoteAddr,
        expiresAt: entry.expiresAt,
      })),
    };
  });

  ipcMain.handle('rd:regenerate-pin', () => {
    rotateHostPin('manual');
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:set-pin-ttl', (_e, ttl) => {
    if (!['never', '15m', '1h', '24h', 'after-session'].includes(ttl)) return getLocalNetworkInfo();
    pinTtl = ttl;
    pinExpiresAt = PIN_TTL_MS[pinTtl] ? Date.now() + PIN_TTL_MS[pinTtl] : 0;
    savePinMeta();
    activityLog?.record({ event: 'security-updated', detail: `PIN expiry set to ${ttl}` });
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:set-clipboard', (_e, enabled) => {
    allowClipboard = Boolean(enabled);
    activityLog?.record({ event: 'permission-changed', detail: `Clipboard ${allowClipboard ? 'enabled' : 'disabled'}` });
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:clipboard-read-image', () => {
    if (!allowClipboard) return { error: 'Clipboard sharing is turned off by the host.' };
    try {
      const img = clipboard.readImage();
      if (!img || img.isEmpty()) return { error: 'Copy a PNG screenshot/image to your clipboard first.' };
      const png = img.toPNG();
      if (png.length > 600 * 1024) {
        return { error: 'Screenshot exceeds 600 KiB. Send larger images via File Transfer.' };
      }
      return { dataUrl: `data:image/png;base64,${png.toString('base64')}` };
    } catch {
      return { error: 'Could not read image from system clipboard.' };
    }
  });

  ipcMain.handle('rd:clipboard-write-image', (_e, dataUrl) => {
    try {
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > 860000) {
        return { error: 'Unsupported or oversized image.' };
      }
      const img = nativeImage.createFromDataURL(dataUrl);
      if (!img || img.isEmpty()) return { error: 'Could not decode image.' };
      clipboard.writeImage(img);
      return { ok: true };
    } catch {
      return { error: 'Could not copy image to system clipboard.' };
    }
  });

  ipcMain.handle('rd:get-security-settings', () => ({
    pinTtl,
    pinExpiresAt,
    totpEnabled: Boolean(totpConfig.enabled),
    backupRemaining: totpConfig.backupHashes.length,
    encryptionAvailable: safeStorage.isEncryptionAvailable(),
  }));

  ipcMain.handle('rd:totp-begin-setup', () => {
    if (!safeStorage.isEncryptionAvailable()) {
      return { error: 'OS credential encryption is unavailable on this system.' };
    }
    pendingTotpSecret = generateTotpSecret();
    return { secret: pendingTotpSecret, uri: otpauthUri(pendingTotpSecret, os.hostname()) };
  });

  ipcMain.handle('rd:totp-enable', (_e, code) => {
    if (!pendingTotpSecret) return { ok: false, error: 'Start 2FA setup first.' };
    const check = verifyTotpCode(pendingTotpSecret, code);
    if (!check.ok) return { ok: false, error: 'Invalid 6-digit code. Check your authenticator app clock.' };
    const backup = generateBackupCodes(8);
    totpConfig = { enabled: true, secret: pendingTotpSecret, backupHashes: backup.hashes, lastUsedStep: check.step };
    pendingTotpSecret = '';
    if (!saveTotpConfig()) {
      totpConfig = { enabled: false, secret: '', backupHashes: [], lastUsedStep: -1 };
      return { ok: false, error: 'Failed to encrypt 2FA secret.' };
    }
    activityLog?.record({ event: 'security-updated', detail: 'Two-factor authentication enabled' });
    return { ok: true, backupCodes: backup.plaintext, info: getLocalNetworkInfo() };
  });

  ipcMain.handle('rd:totp-disable', () => {
    totpConfig = { enabled: false, secret: '', backupHashes: [], lastUsedStep: -1 };
    pendingTotpSecret = '';
    saveTotpConfig();
    activityLog?.record({ event: 'security-updated', detail: 'Two-factor authentication disabled' });
    return { ok: true, info: getLocalNetworkInfo() };
  });

  ipcMain.handle('rd:verify-totp', (_e, code) => checkTotpOrBackup(code));

  ipcMain.handle('rd:get-activity-log', () => activityLog?.list() || []);
  ipcMain.handle('rd:clear-activity-log', () => activityLog?.clear() || []);
  ipcMain.handle('rd:log-activity', (_e, entry) => {
    const clean = activityLog?.record(entry);
    if (entry?.event === 'session-end' && pinTtl === 'after-session') rotateHostPin('after session');
    return clean || null;
  });

  ipcMain.handle('rd:load-turn-config', () => readEncryptedTurnConfig());
  ipcMain.handle('rd:save-turn-config', (_e, cfg) => writeEncryptedTurnConfig(cfg));
  ipcMain.handle('rd:clear-turn-config', () => {
    try { fs.rmSync(getTurnFilePath(), { force: true }); } catch { /* ignore */ }
    return { ok: true };
  });

  ipcMain.on('rd:notify', (_e, title, body) => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || mainWindow.isMinimized() || !mainWindow.isFocused()) {
      showDesktopNotification(title, body);
    }
  });

  ipcMain.handle('rd:set-control', (_e, enabled) => {
    allowRemoteControl = process.platform === 'win32' && Boolean(enabled);
    if (!allowRemoteControl) inputController.releaseAll();
    updateTrayMenu();
    if (activeViewerWs) {
      sendJson(activeViewerWs, {
        type: 'host-control-state',
        allowRemoteControl,
      });
    }
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:start-host', async (_e, port) => {
    return startHostServer(Number(port) || DEFAULT_PORT);
  });

  ipcMain.handle('rd:stop-host', () => {
    stopHostServer();
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:disconnect-viewer', () => {
    inputController.releaseAll();
    hostFiles.abortAll('Host ended the session');
    if (activeViewerWs) {
      sendJson(activeViewerWs, { type: 'disconnected', reason: 'Host ended the session' });
      try {
        activeViewerWs.close(1000);
      } catch {
        // Ignore
      }
      slot.release(activeViewerWs);
      activeDisplayBounds = null;
      activeViewerWs = null;
      activeViewerInfo = null;
    }
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:get-sources', async (_event, includeWindows = true) => {
    const sources = await desktopCapturer.getSources({
      types: includeWindows ? ['screen', 'window'] : ['screen'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: false,
    });
    const displays = screen.getAllDisplays();

    return sources
      .filter((s) => s.name && s.name.trim().length > 0)
      .map((source) => {
        const isScreen = source.id.startsWith('screen:');
        let bounds = null;
        if (isScreen) {
          // Windows cursor injection uses physical coordinates. Scaling the
          // global origin by this monitor's DPI misplaces mixed-DPI displays.
          const matched = displays.find(d => String(d.id) === String(source.display_id)) ||
            (displays.length === 1 ? displays[0] : null);
          if (matched) {
            bounds = process.platform === 'win32'
              ? screen.dipToScreenRect(null, matched.bounds)
              : matched.bounds;
          }
        }
        return {
          id: source.id,
          name: source.name,
          kind: isScreen ? 'screen' : 'window',
          bounds,
          thumbnail: source.thumbnail.toDataURL(),
        };
      });
  });

  // Annotations from the connected viewer, drawn on a click-through overlay
  // above the shared display. Only full displays (with bounds) are supported.
  ipcMain.on('rd:annotate', (_e, shape) => {
    if (!activeDisplayBounds || !(activeViewerWs || internetSession)) return;
    getAnnotationOverlay().draw(shape, activeDisplayBounds);
  });
  ipcMain.on('rd:annotate-clear', () => clearAnnotations());

  ipcMain.on('rd:set-active-bounds', (_e, bounds) => {
    if (activeDisplayBounds) inputController.releaseAll();
    activeDisplayBounds = bounds || null;
    clearAnnotations();
    // Start the Windows input helper while the approved display's video
    // negotiates, so the first tap need not wait for it to initialize.
    if (activeDisplayBounds && allowRemoteControl && (activeViewerWs || internetSession)) {
      inputController.ensureStarted();
    }
  });

  ipcMain.on('rd:flash-window', (_e, active) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (active) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.flashFrame(true);
    } else {
      mainWindow.flashFrame(false);
    }
  });

  ipcMain.on('rd:host-send-signal', (_e, msg) => {
    if (activeViewerWs) {
      sendJson(activeViewerWs, msg);
    }
  });

  ipcMain.on('rd:inject-input', (_e, evt) => {
    if (allowRemoteControl && activeDisplayBounds && (activeViewerWs || (internetSession && evt?.__internetAuthorized))) {
      inputController.handleEvent(evt, activeDisplayBounds);
    }
  });

  ipcMain.handle('rd:set-require-approval', (_e, enabled) => {
    requireApproval = Boolean(enabled);
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:respond-request', (_e, requestId, accepted) => {
    if (typeof requestId !== 'string') return { ok: false };
    const entry = pendingRequests.get(requestId);
    if (!entry) return { ok: false, error: 'Request expired or cancelled.' };
    clearTimeout(entry.timer);
    pendingRequests.delete(requestId);
    if (pendingRequests.size === 0 && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.flashFrame(false);
    }
    if (accepted) {
      entry.accept();
      return { ok: true, accepted: true };
    }
    slot.release(entry.ws);
    sendJson(entry.ws, { type: 'auth-fail', reason: 'Connection was declined by the host.' });
    try {
      entry.ws.close();
    } catch {
      // Ignore
    }
    return { ok: true, accepted: false };
  });

  // ---- Session Chat
  ipcMain.handle('rd:chat-send', (_e, channel, rawText) => {
    const ws = channel === 'host' ? activeViewerWs : channel === 'viewer' ? viewerClientWs : null;
    const text = String(rawText || '').trim().slice(0, 2000);
    if (!ws || ws.readyState !== WebSocket.OPEN || !text) {
      return { ok: false, error: !text ? 'Empty message' : 'Not connected' };
    }
    const payload = {
      type: 'chat-message',
      id: crypto.randomUUID(),
      senderName: os.hostname(),
      text,
      timestamp: Date.now(),
    };
    sendJson(ws, payload);
    notifyRenderer('rd:chat-event', {
      id: payload.id,
      senderName: payload.senderName,
      text: payload.text,
      timestamp: payload.timestamp,
      channel,
      self: true,
    });
    return { ok: true, id: payload.id };
  });

  // ---- Auto-updater
  ipcMain.handle('updater:get-version', () => appUpdater.getVersion());
  ipcMain.handle('updater:check', () => appUpdater.check());
  ipcMain.handle('updater:download', () => appUpdater.download());
  ipcMain.handle('updater:install', () => appUpdater.install());

  // ---- File transfer
  ipcMain.handle('rd:set-file-transfer', (_e, enabled) => {
    allowFileTransfer = Boolean(enabled);
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:file-pick-send', async (_e, channel) => {
    const socket = channel === 'host' ? activeViewerWs : viewerClientWs;
    const endpoint = fileEndpointFor(channel);
    if (!socket || !endpoint) return { ok: false, count: 0 };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose files to send',
      properties: ['openFile', 'multiSelections'],
    });
    if (result.canceled || result.filePaths.length === 0) return { ok: true, count: 0 };
    if (socket !== (channel === 'host' ? activeViewerWs : viewerClientWs)) return { ok: false, count: 0 };
    return { ok: true, count: endpoint.sendFiles(result.filePaths) };
  });

  ipcMain.handle('rd:file-send-paths', (_e, channel, paths) => {
    const endpoint = fileEndpointFor(channel);
    if (!endpoint || !Array.isArray(paths)) return { ok: false, count: 0 };
    return { ok: true, count: endpoint.sendFiles(paths) };
  });

  ipcMain.handle('rd:file-accept', (_e, channel, id) => {
    const endpoint = fileEndpointFor(channel);
    return endpoint && typeof id === 'string' ? endpoint.accept(id) : false;
  });

  ipcMain.handle('rd:file-decline', (_e, channel, id) => {
    const endpoint = fileEndpointFor(channel);
    return Boolean(endpoint && typeof id === 'string' && endpoint.decline(id));
  });

  ipcMain.handle('rd:file-resume', (_e, channel, id) => {
    const endpoint = fileEndpointFor(channel);
    return Boolean(endpoint && typeof id === 'string' && endpoint.resume(id));
  });

  ipcMain.handle('rd:file-cancel', (_e, channel, id) => {
    const endpoint = fileEndpointFor(channel);
    return Boolean(endpoint && typeof id === 'string' && endpoint.cancel(id));
  });

  ipcMain.handle('rd:file-clear-partials', () => {
    return hostFiles.clearPartials() + viewerFiles.clearPartials();
  });

  ipcMain.handle('rd:file-open-folder', async () => {
    const dir = getReceiveDir();
    await require('fs').promises.mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return true;
  });

  ipcMain.handle('rd:file-reveal', (_e, filePath) => {
    // Only files inside the receive folder can be revealed.
    const dir = path.resolve(getReceiveDir());
    const full = path.resolve(String(filePath || ''));
    if (!full.startsWith(dir + path.sep)) return false;
    shell.showItemInFolder(full);
    return true;
  });

  ipcMain.handle('rd:file-open-downloads', async () => {
    const dir = app.getPath('downloads');
    await shell.openPath(dir);
    return true;
  });

  ipcMain.handle('rd:file-reveal-download', async (_e, rawName) => {
    // Only reveal a sanitized basename inside the OS Downloads folder; fall back to opening Downloads.
    const dir = path.resolve(app.getPath('downloads'));
    const safeName = path.basename(String(rawName || '').replace(/\\/g, '/')).trim();
    if (safeName && safeName !== '.' && safeName !== '..') {
      const full = path.resolve(dir, safeName);
      if (full.startsWith(dir + path.sep) && fs.existsSync(full)) {
        shell.showItemInFolder(full);
        return true;
      }
    }
    await shell.openPath(dir);
    return true;
  });

  // Viewer side IPC
  ipcMain.handle('rd:connect-host', async (_e, params) => {
    return connectToRemoteHost(params);
  });

  ipcMain.handle('rd:disconnect-host', () => {
    disconnectViewerClient();
    return { ok: true };
  });

  ipcMain.on('rd:viewer-send-signal', (_e, msg) => {
    if (viewerClientWs) {
      sendJson(viewerClientWs, msg);
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    title: 'AxonView Remote Desktop — Screen sharing',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b1120' : '#ffffff',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const clearSessions = () => {
    clearAnnotations();
    releaseInternet(internetSession);
    clearPendingRequests('Host closed');
    if (activeViewerWs) {
      hostFiles.abortAll('Host closed');
      slot.release(activeViewerWs);
      sendJson(activeViewerWs, { type: 'disconnected', reason: 'Host closed' });
      activeViewerWs.close(1000);
      activeViewerWs = null;
      activeViewerInfo = null;
      activeDisplayBounds = null;
    }
    disconnectViewerClient();
  };
  mainWindow.webContents.on('render-process-gone', clearSessions);
  mainWindow.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) clearSessions();
  });
  mainWindow.on('show', updateTrayMenu);
  mainWindow.on('hide', updateTrayMenu);
  // Keep host running in system tray when closing window; quit via tray menu.
  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
      showDesktopNotification('AxonView is still running', 'Click the tray icon to reopen or quit AxonView.');
    }
  });
  mainWindow.on('closed', clearSessions);

  // Prevent unexpected in-app navigation away from local app bundle / dev server.
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  const isAllowedAppUrl = (targetUrl) => {
    if (targetUrl.startsWith('file://')) return true;
    if (devServerUrl) {
      try {
        return new URL(targetUrl).origin === new URL(devServerUrl).origin;
      } catch {
        return false;
      }
    }
    return false;
  };
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAllowedAppUrl(url)) return;
    event.preventDefault();
    if (url.startsWith('https:') || url.startsWith('http:')) {
      shell.openExternal(url);
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.on('second-instance', () => {
  restoreMainWindow();
});

app.whenReady().then(() => {
  activityLog = createActivityLog(path.join(app.getPath('userData'), 'activity-log.json'));
  loadPinMeta();
  loadTotpConfig();
  // Keep the saved Session PIN locked across restarts unless an expiry policy is enabled.
  hostPin = loadOrCreateHostPin();
  ensureValidHostPin();
  setInterval(ensureValidHostPin, 15000).unref?.();
  registerIpcHandlers();
  createWindow();
  createSystemTray();
  // Start the HTTPS/WSS LAN server concurrently so first paint is not blocked on TLS setup.
  void startHostServer(DEFAULT_PORT);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else {
      restoreMainWindow();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  annotationOverlay?.dispose();
  if (tray) {
    try { tray.destroy(); } catch { /* ignore */ }
    tray = null;
  }
  stopHostServer();
  disconnectViewerClient();
  inputController.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
