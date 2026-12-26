const {
  app,
  BrowserWindow,
  shell,
  ipcMain,
  desktopCapturer,
  screen,
  dialog,
} = require('electron');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { InputController } = require('./inputController.cjs');
const { FileTransferEndpoint } = require('./fileTransfer.cjs');
const { AppUpdater } = require('./updater.cjs');

// Override with VELOXDESK_PORT to run a second instance on the same PC (useful for testing).
const DEFAULT_PORT = Number(process.env.VELOXDESK_PORT) || 47890;

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
const inputController = new InputController();

// Host server state
let httpServer = null;
let wss = null;
let hostPort = DEFAULT_PORT;
let hostPin = generatePin();
let allowRemoteControl = true;
let allowFileTransfer = true;
let requireApproval = true;
let activeDisplayBounds = null;
let activeViewerWs = null;
let activeViewerInfo = null;
const pendingRequests = new Map();
const APPROVAL_TIMEOUT_MS = 45000;

const appUpdater = new AppUpdater((payload) => notifyRenderer('updater:status', payload));

// Viewer client state (connecting to another PC)
let viewerClientWs = null;

// File transfer: received files always go to a dedicated folder, never elsewhere.
const getReceiveDir = () => path.join(app.getPath('downloads'), 'VeloxDesk Received');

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
});
const viewerFiles = new FileTransferEndpoint({
  send: socketSender(() => viewerClientWs),
  emit: (evt) => notifyRenderer('rd:file-event', { ...evt, channel: 'viewer' }),
  getSaveDir: getReceiveDir,
  isReceiveAllowed: () => allowFileTransfer,
});
const fileEndpointFor = (channel) =>
  channel === 'host' ? hostFiles : channel === 'viewer' ? viewerFiles : null;

function generatePin() {
  return String(crypto.randomInt(100000, 999999));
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
    allowRemoteControl,
    allowFileTransfer,
    requireApproval,
    receiveDir: getReceiveDir(),
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    serverRunning: Boolean(wss),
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

function acceptViewerSocket(ws, remoteAddr, viewerName, markAuthenticated) {
  if (activeViewerWs && activeViewerWs !== ws) {
    hostFiles.abortAll('Another viewer connected');
    sendJson(activeViewerWs, {
      type: 'disconnected',
      reason: 'Another viewer connected',
    });
    try {
      activeViewerWs.close();
    } catch {
      // Ignore
    }
  }
  markAuthenticated();
  activeViewerWs = ws;
  activeViewerInfo = {
    address: remoteAddr,
    name: viewerName,
    connectedAt: Date.now(),
  };
  sendJson(ws, {
    type: 'auth-ok',
    hostName: os.hostname(),
    allowRemoteControl,
    allowFileTransfer,
  });
  notifyRenderer('rd:host-viewer-joined', activeViewerInfo);
}

function stopHostServer() {
  clearPendingRequests('Host server stopped');
  hostFiles.abortAll('The other device disconnected');
  if (activeViewerWs) {
    try {
      activeViewerWs.close();
    } catch {
      // Ignore
    }
    activeViewerWs = null;
    activeViewerInfo = null;
  }
  if (wss) {
    try {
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

function startHostServer(port = DEFAULT_PORT) {
  stopHostServer();
  hostPort = port;

  return new Promise((resolve) => {
    // Plain HTTP health check on the same port lets phones verify LAN reachability in a browser.
    const serverHttp = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (reqPath === '/' || reqPath === '/health') {
        res.writeHead(200);
        res.end(
          JSON.stringify({
            ok: true,
            app: 'VeloxDesk',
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

    const server = new WebSocketServer({ server: serverHttp });

    serverHttp.on('error', (err) => {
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

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }

        if (msg.type === 'auth') {
          if (pendingRequestId) return;
          if (String(msg.pin || '').trim() !== hostPin) {
            sendJson(ws, { type: 'auth-fail', reason: 'Invalid session PIN' });
            ws.close();
            return;
          }

          const viewerName = String(msg.viewerName || 'Remote Device').slice(0, 64);

          if (!requireApproval) {
            acceptViewerSocket(ws, remoteAddr, viewerName, () => {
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
              acceptViewerSocket(ws, remoteAddr, viewerName, () => {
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

        if (!authenticated) return;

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

        if (msg.type === 'answer' || msg.type === 'ice-candidate') {
          notifyRenderer('rd:host-signal', msg);
        } else if (msg.type === 'input' && allowRemoteControl) {
          inputController.handleEvent(msg.event, activeDisplayBounds);
        }
      });

      ws.on('close', () => {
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
          hostFiles.abortAll('The other device disconnected');
          activeViewerWs = null;
          activeViewerInfo = null;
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

function connectToRemoteHost({ host, port, pin, viewerName }) {
  disconnectViewerClient();

  const targetHost = String(host || '').trim();
  const targetPort = Number(port) || DEFAULT_PORT;
  if (!targetHost) {
    return Promise.resolve({ ok: false, error: 'Please enter a valid IP address or hostname.' });
  }

  return new Promise((resolve) => {
    let settled = false;
    const url = `ws://${targetHost}:${targetPort}`;
    const ws = new WebSocket(url);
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
          error: `Connection timed out reaching ${targetHost}:${targetPort}. Ensure both devices are on the same Wi-Fi (no Guest/AP isolation) and Windows Firewall allows VeloxDesk.`,
        });
      }
    }, 6000);

    ws.on('open', () => {
      sendJson(ws, {
        type: 'auth',
        pin: String(pin || '').trim(),
        viewerName: viewerName || os.hostname(),
      });
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'auth-pending') {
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
          state: 'pending',
          hostName: msg.hostName || targetHost,
        });
        return;
      }

      if (msg.type === 'auth-ok') {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          resolve({
            ok: true,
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

      if (settled && typeof msg.type === 'string' && msg.type.startsWith('file-')) {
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
        msg.type === 'offer' ||
        msg.type === 'ice-candidate' ||
        msg.type === 'host-control-state' ||
        msg.type === 'disconnected'
      ) {
        notifyRenderer('rd:viewer-signal', msg);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve({
          ok: false,
          error: err.message || `Could not reach ${targetHost}:${targetPort}`,
        });
      }
      if (viewerClientWs === ws) {
        viewerClientWs = null;
      }
    });

    ws.on('close', () => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        resolve({ ok: false, error: 'Connection closed by remote host.' });
      }
      if (viewerClientWs === ws) {
        viewerFiles.abortAll('The other device disconnected');
        viewerClientWs = null;
        notifyRenderer('rd:viewer-closed', {});
      }
    });
  });
}

function registerIpcHandlers() {
  ipcMain.handle('rd:get-info', () => ({
    ...getLocalNetworkInfo(),
    viewer: activeViewerInfo,
    pendingRequests: Array.from(pendingRequests.entries()).map(([requestId, entry]) => ({
      requestId,
      name: entry.name,
      address: entry.remoteAddr,
      expiresAt: entry.expiresAt,
    })),
  }));

  ipcMain.handle('rd:regenerate-pin', () => {
    hostPin = generatePin();
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:set-control', (_e, enabled) => {
    allowRemoteControl = Boolean(enabled);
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
    hostFiles.abortAll('Host ended the session');
    if (activeViewerWs) {
      sendJson(activeViewerWs, { type: 'disconnected', reason: 'Host ended the session' });
      try {
        activeViewerWs.close();
      } catch {
        // Ignore
      }
      activeViewerWs = null;
      activeViewerInfo = null;
    }
    return getLocalNetworkInfo();
  });

  ipcMain.handle('rd:get-sources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    });
    const displays = screen.getAllDisplays();

    return sources
      .filter((s) => s.name && s.name.trim().length > 0)
      .map((source) => {
        const isScreen = source.id.startsWith('screen:');
        let bounds = null;
        if (isScreen) {
          const matched =
            displays.find((d) => String(d.id) === String(source.display_id)) ||
            screen.getPrimaryDisplay();
          const scale = matched.scaleFactor || 1;
          bounds = {
            x: Math.round(matched.bounds.x * scale),
            y: Math.round(matched.bounds.y * scale),
            width: Math.round(matched.bounds.width * scale),
            height: Math.round(matched.bounds.height * scale),
          };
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

  ipcMain.on('rd:set-active-bounds', (_e, bounds) => {
    activeDisplayBounds = bounds || null;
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
    if (allowRemoteControl && (activeViewerWs || evt?.__internetAuthorized)) {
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
    const endpoint = fileEndpointFor(channel);
    if (!endpoint) return { ok: false, count: 0 };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose files to send',
      properties: ['openFile', 'multiSelections'],
    });
    if (result.canceled || result.filePaths.length === 0) return { ok: true, count: 0 };
    return { ok: true, count: endpoint.sendFiles(result.filePaths) };
  });

  ipcMain.handle('rd:file-send-paths', (_e, channel, paths) => {
    const endpoint = fileEndpointFor(channel);
    if (!endpoint || !Array.isArray(paths)) return { ok: false, count: 0 };
    return { ok: true, count: endpoint.sendFiles(paths) };
  });

  ipcMain.handle('rd:file-cancel', (_e, channel, id) => {
    const endpoint = fileEndpointFor(channel);
    return Boolean(endpoint && typeof id === 'string' && endpoint.cancel(id));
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
    title: 'VeloxDesk — Fast, Secure & High-Performance Remote Desktop',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:') || url.startsWith('http:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  registerIpcHandlers();
  await startHostServer(DEFAULT_PORT);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  stopHostServer();
  disconnectViewerClient();
  inputController.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
