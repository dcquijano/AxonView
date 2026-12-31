// Per-device viewer preferences: layout, pointer feel, haptics and shortcuts.
export const SETTINGS_KEY = 'veloxdesk.sessionSettings';

const K = (code, keyCode) => ({ code, keyCode });
const CTRL = K('ControlLeft', 17);
const ALT = K('AltLeft', 18);
const SHIFT = K('ShiftLeft', 16);
const WIN = K('MetaLeft', 91);

// Shortcut catalog for the customizable phone shortcut bar.
export const SHORTCUTS = {
  copy: { label: 'Copy', keys: [CTRL, K('KeyC', 67)] },
  paste: { label: 'Paste', keys: [CTRL, K('KeyV', 86)] },
  cut: { label: 'Cut', keys: [CTRL, K('KeyX', 88)] },
  undo: { label: 'Undo', keys: [CTRL, K('KeyZ', 90)] },
  redo: { label: 'Redo', keys: [CTRL, K('KeyY', 89)] },
  selectAll: { label: 'Select all', keys: [CTRL, K('KeyA', 65)] },
  save: { label: 'Save', keys: [CTRL, K('KeyS', 83)] },
  find: { label: 'Find', keys: [CTRL, K('KeyF', 70)] },
  newTab: { label: 'New tab', keys: [CTRL, K('KeyT', 84)] },
  closeTab: { label: 'Close tab', keys: [CTRL, K('KeyW', 87)] },
  altTab: { label: 'Alt+Tab', keys: [ALT, K('Tab', 9)] },
  closeApp: { label: 'Alt+F4', keys: [ALT, K('F4', 115)] },
  desktop: { label: 'Show desktop', keys: [WIN, K('KeyD', 68)] },
  start: { label: 'Start', keys: [WIN] },
  explorer: { label: 'Files', keys: [WIN, K('KeyE', 69)] },
  taskManager: { label: 'Task Mgr', keys: [CTRL, SHIFT, K('Escape', 27)] },
  screenshot: { label: 'Snip', keys: [WIN, SHIFT, K('KeyS', 83)] },
  esc: { label: 'Esc', keys: [K('Escape', 27)] },
  enter: { label: 'Enter', keys: [K('Enter', 13)] },
  tab: { label: 'Tab', keys: [K('Tab', 9)] },
  backspace: { label: 'Bksp', keys: [K('Backspace', 8)] },
  del: { label: 'Del', keys: [K('Delete', 46)] },
  refresh: { label: 'Refresh', keys: [K('F5', 116)] },
  fullscreen: { label: 'F11', keys: [K('F11', 122)] },
};
export const MAX_SHORTCUTS = 8;

// On-screen game pad: a direction cluster plus action keys that can be held.
export const GAME_PADS = {
  wasd: { up: K('KeyW', 87), left: K('KeyA', 65), down: K('KeyS', 83), right: K('KeyD', 68), labels: ['W', 'A', 'S', 'D'] },
  arrows: { up: K('ArrowUp', 38), left: K('ArrowLeft', 37), down: K('ArrowDown', 40), right: K('ArrowRight', 39), labels: ['↑', '←', '↓', '→'] },
};
export const GAME_ACTIONS = [
  { id: 'space', label: 'Space', key: K('Space', 32) },
  { id: 'shift', label: 'Shift', key: SHIFT },
  { id: 'e', label: 'E', key: K('KeyE', 69) },
  { id: 'q', label: 'Q', key: K('KeyQ', 81) },
  { id: 'enter', label: 'Enter', key: K('Enter', 13) },
  { id: 'esc', label: 'Esc', key: K('Escape', 27) },
];

export const CURSOR_SIZES = { s: 16, m: 22, l: 30, xl: 40 };
export const LAYOUTS = ['productivity', 'gaming'];
export const PRESET_IDS = ['auto', 'saver', 'balanced', 'high', 'gaming'];

export const DEFAULT_SETTINGS = Object.freeze({
  layout: 'productivity',
  lang: 'en',
  videoPreset: 'auto',
  prefer60Fps: false,
  pointerSpeed: 1.25,
  scrollSpeed: 1,
  cursorSize: 'm',
  haptics: true,
  qualityBadge: true,
  shortcuts: ['copy', 'paste', 'undo', 'altTab', 'esc', 'enter'],
  gamePad: 'wasd',
  padScale: 1,
  padOffsetX: 0,
  padOffsetY: 0,
  actionsOffsetX: 0,
  actionsOffsetY: 0,
});

const clampNumber = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fallback;
};

export function cleanSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const shortcuts = Array.isArray(s.shortcuts)
    ? [...new Set(s.shortcuts.filter(id => typeof id === 'string' && SHORTCUTS[id]))].slice(0, MAX_SHORTCUTS)
    : [...DEFAULT_SETTINGS.shortcuts];
  return {
    layout: LAYOUTS.includes(s.layout) ? s.layout : DEFAULT_SETTINGS.layout,
    lang: s.lang === 'fil' ? 'fil' : 'en',
    videoPreset: PRESET_IDS.includes(s.videoPreset) ? s.videoPreset : DEFAULT_SETTINGS.videoPreset,
    prefer60Fps: Boolean(s.prefer60Fps),
    pointerSpeed: clampNumber(s.pointerSpeed, 0.5, 3, DEFAULT_SETTINGS.pointerSpeed),
    scrollSpeed: clampNumber(s.scrollSpeed, 0.25, 3, DEFAULT_SETTINGS.scrollSpeed),
    cursorSize: CURSOR_SIZES[s.cursorSize] ? s.cursorSize : DEFAULT_SETTINGS.cursorSize,
    haptics: s.haptics !== false,
    qualityBadge: s.qualityBadge !== false,
    shortcuts,
    gamePad: GAME_PADS[s.gamePad] ? s.gamePad : DEFAULT_SETTINGS.gamePad,
    padScale: clampNumber(s.padScale, 0.75, 1.4, 1),
    padOffsetX: clampNumber(s.padOffsetX, -120, 120, 0),
    padOffsetY: clampNumber(s.padOffsetY, -120, 120, 0),
    actionsOffsetX: clampNumber(s.actionsOffsetX, -120, 120, 0),
    actionsOffsetY: clampNumber(s.actionsOffsetY, -120, 120, 0),
  };
}

export function loadSessionSettings(storage) {
  try {
    const store = storage || globalThis.localStorage;
    return cleanSettings(JSON.parse(store?.getItem(SETTINGS_KEY) || 'null'));
  } catch {
    return cleanSettings(null);
  }
}

export function saveSessionSettings(settings, storage) {
  try {
    (storage || globalThis.localStorage)?.setItem(SETTINGS_KEY, JSON.stringify(cleanSettings(settings)));
  } catch { /* Session only. */ }
}

export function toggleShortcut(list, id) {
  if (!SHORTCUTS[id]) return list;
  if (list.includes(id)) return list.filter(item => item !== id);
  return list.length >= MAX_SHORTCUTS ? list : [...list, id];
}

export function moveShortcut(list, id, direction) {
  const index = list.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// 0-4 signal bars for the floating connection indicator.
export function signalLevel(stats) {
  if (!stats) return 0;
  const { rttMs, loss, jitterMs } = stats;
  if (loss >= 0.05 || rttMs >= 350 || jitterMs >= 80) return 1;
  if (loss >= 0.02 || rttMs >= 150 || jitterMs >= 30) return 2;
  if (Number.isFinite(rttMs) && rttMs < 80 && (loss ?? 0) < 0.01) return 4;
  if (Number.isFinite(rttMs) || Number.isFinite(loss)) return 3;
  return 0;
}
