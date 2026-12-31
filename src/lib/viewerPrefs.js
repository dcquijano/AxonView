// Local viewer preferences and saved computers. PINs are never stored.
export const FAVORITES_KEY = 'veloxdesk.favorites';
export const MAX_FAVORITES = 12;

const storageOf = (storage) => {
  if (storage) return storage;
  try { return globalThis.localStorage; } catch { return undefined; }
};

const HOST_RE = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$|^\[?[0-9a-f:.]{2,45}\]?$/i;

// Icons available for device cards.
export const FAVORITE_ICONS = ['desktop', 'laptop', 'server', 'gamepad', 'work', 'home', 'tv'];
const cleanIcon = (icon, kind) => (FAVORITE_ICONS.includes(icon) ? icon : kind === 'lan' ? 'server' : 'desktop');

// Accept only the fields we need. Anything else (including a PIN) is dropped.
export function cleanFavorite(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const name = String(entry.name || '').trim().slice(0, 64);
  const savedAt = Number.isFinite(Number(entry.savedAt)) ? Number(entry.savedAt) : Date.now();
  if (entry.kind === 'internet') {
    const id = String(entry.id || '').replace(/\D/g, '');
    if (!/^\d{9}$/.test(id)) return null;
    return { kind: 'internet', id, name, icon: cleanIcon(entry.icon, 'internet'), savedAt };
  }
  if (entry.kind === 'lan') {
    const host = String(entry.host || '').trim().toLowerCase();
    const port = Number(entry.port);
    if (!HOST_RE.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { kind: 'lan', host, port, name, icon: cleanIcon(entry.icon, 'lan'), savedAt };
  }
  return null;
}

export const favoriteKey = (entry) =>
  entry.kind === 'internet' ? `internet:${entry.id}` : `lan:${entry.host}:${entry.port}`;

export function loadFavorites(storage) {
  try {
    const raw = JSON.parse(storageOf(storage)?.getItem(FAVORITES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw.map(cleanFavorite).filter((entry) => {
      if (!entry || seen.has(favoriteKey(entry))) return false;
      seen.add(favoriteKey(entry));
      return true;
    }).slice(0, MAX_FAVORITES);
  } catch {
    return [];
  }
}

export function saveFavorites(list, storage) {
  try {
    storageOf(storage)?.setItem(FAVORITES_KEY, JSON.stringify(list.map(cleanFavorite).filter(Boolean)));
    return true;
  } catch {
    return false;
  }
}

export function isFavorite(list, entry) {
  const clean = cleanFavorite(entry);
  return Boolean(clean && list.some((item) => favoriteKey(item) === favoriteKey(clean)));
}

// Newest first. Saving an existing computer keeps its custom name unless a new one is given.
export function addFavorite(list, entry) {
  const clean = cleanFavorite(entry);
  if (!clean) return list;
  const key = favoriteKey(clean);
  const existing = list.find((item) => favoriteKey(item) === key);
  const merged = { ...clean, name: clean.name || existing?.name || '', icon: entry.icon ? clean.icon : existing?.icon || clean.icon };
  return [merged, ...list.filter((item) => favoriteKey(item) !== key)].slice(0, MAX_FAVORITES);
}

export function removeFavorite(list, entry) {
  const clean = cleanFavorite(entry);
  if (!clean) return list;
  return list.filter((item) => favoriteKey(item) !== favoriteKey(clean));
}

export function renameFavorite(list, entry, name) {
  return updateFavorite(list, entry, { name });
}

// Change a saved computer's name and/or icon in place.
export function updateFavorite(list, entry, patch) {
  const clean = cleanFavorite(entry);
  if (!clean) return list;
  const key = favoriteKey(clean);
  return list.map((item) => {
    if (favoriteKey(item) !== key) return item;
    const next = cleanFavorite({ ...item, ...('name' in patch ? { name: patch.name } : {}), ...('icon' in patch ? { icon: patch.icon } : {}) });
    return next || item;
  });
}

export function loadPref(key, fallback, storage) {
  try {
    const raw = storageOf(storage)?.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function savePref(key, value, storage) {
  try { storageOf(storage)?.setItem(key, JSON.stringify(value)); } catch { /* Session only. */ }
}
