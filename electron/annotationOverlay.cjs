// A click-through, always-on-top transparent window over the shared display.
// It renders arrows, boxes and pen strokes sent by the connected viewer during
// remote support. It never receives focus or mouse input, and it is included in
// the screen capture so the viewer sees the annotation in the stream too.
const path = require('path');

const TOOLS = new Set(['arrow', 'box', 'pen']);
const COLORS = new Set(['#ff3b5c', '#ffd23f', '#3bd4ff', '#4ade80']);
const MAX_POINTS = 400;
const HIDE_AFTER_MS = 9000;

function cleanShape(shape) {
  if (!shape || typeof shape !== 'object' || !TOOLS.has(shape.tool)) return null;
  const color = COLORS.has(shape.color) ? shape.color : '#ff3b5c';
  if (!Array.isArray(shape.points) || shape.points.length < 2) return null;
  const points = [];
  for (const point of shape.points.slice(0, MAX_POINTS)) {
    if (!Array.isArray(point) || point.length !== 2) return null;
    const [x, y] = point.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null;
    points.push([Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]);
  }
  if (shape.tool !== 'pen' && points.length !== 2) return null;
  return { tool: shape.tool, color, points };
}

function createAnnotationOverlay({ BrowserWindow, screen, platform = process.platform }) {
  let win = null;
  let ready = false;
  let queue = [];
  let hideTimer = null;
  let bucket = { at: 0, count: 0 };
  let currentBounds = null;

  function dipBounds(bounds) {
    if (!bounds) return null;
    const rect = platform === 'win32' && screen.screenToDipRect ? screen.screenToDipRect(null, bounds) : bounds;
    return {
      x: Math.round(rect.x), y: Math.round(rect.y),
      width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)),
    };
  }

  function ensureWindow(bounds) {
    const rect = dipBounds(bounds);
    if (!rect) return null;
    if (win && !win.isDestroyed()) {
      const key = JSON.stringify(rect);
      if (key !== currentBounds) {
        currentBounds = key;
        win.setBounds(rect);
      }
      return win;
    }
    currentBounds = JSON.stringify(rect);
    ready = false;
    win = new BrowserWindow({
      ...rect,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      webPreferences: {
        preload: path.join(__dirname, 'annotation-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    if (platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.once('did-finish-load', () => {
      ready = true;
      for (const msg of queue) win.webContents.send(msg.channel, msg.payload);
      queue = [];
    });
    win.on('closed', () => { win = null; ready = false; queue = []; });
    win.loadFile(path.join(__dirname, 'annotation.html'));
    return win;
  }

  function post(channel, payload) {
    if (!win || win.isDestroyed()) return;
    if (ready) win.webContents.send(channel, payload);
    else queue.push({ channel, payload });
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (win && !win.isDestroyed()) win.hide();
    }, HIDE_AFTER_MS);
  }

  // Returns true when the shape was accepted.
  function draw(rawShape, bounds) {
    const now = Date.now();
    if (now - bucket.at > 1000) bucket = { at: now, count: 0 };
    if (++bucket.count > 20) return false;
    const shape = cleanShape(rawShape);
    if (!shape || !ensureWindow(bounds)) return false;
    post('annotation:shape', shape);
    if (!win.isVisible()) win.showInactive();
    scheduleHide();
    return true;
  }

  function clear() {
    post('annotation:clear');
    if (win && !win.isDestroyed()) win.hide();
  }

  function dispose() {
    clearTimeout(hideTimer);
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
    ready = false;
    queue = [];
  }

  return { draw, clear, dispose };
}

module.exports = { createAnnotationOverlay, cleanShape };
