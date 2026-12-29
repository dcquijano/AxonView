/**
 * Helpers for VeloxDesk Internet Mode (no same Wi-Fi required).
 * Uses PeerJS signaling (WSS port 443) + public STUN servers (with optional user TURN relay)
 * to establish an encrypted WebRTC DataChannel & MediaStream across different networks
 * (e.g. phone on 4G/5G mobile data connecting to a PC on home/office Ethernet).
 */

export const PEER_PREFIX = 'vd-';
export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export const INTERNET_CHUNK_SIZE = 32 * 1024; // safe under WebRTC SCTP 64 KB message limits

const DEVICE_ID_STORAGE_KEY = 'veloxdesk.internetDeviceId';
const TURN_STORAGE_KEY = 'veloxdesk.turnConfig';

export function generateNineDigitId() {
  const arr = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    arr[0] = Math.floor(Math.random() * 900000000);
  }
  const num = 100000000 + (arr[0] % 900000000);
  return String(num);
}

export function formatDeviceId(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 9);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function normalizePeerId(input) {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase().startsWith(PEER_PREFIX)) {
    const rest = trimmed.slice(PEER_PREFIX.length).replace(/\D/g, '');
    return rest ? `${PEER_PREFIX}${rest}` : '';
  }
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 6 ? `${PEER_PREFIX}${digits}` : '';
}

export function loadOrCreateDeviceId() {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^\d{9}$/.test(existing)) return existing;
    const fresh = generateNineDigitId();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateNineDigitId();
  }
}

export function saveDeviceId(digits) {
  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, digits);
  } catch {
    // Ignore storage errors
  }
}

export function loadTurnConfig() {
  try {
    const raw = localStorage.getItem(TURN_STORAGE_KEY);
    if (!raw) return { urls: '', username: '', credential: '' };
    const parsed = JSON.parse(raw);
    return {
      urls: String(parsed?.urls || ''),
      username: String(parsed?.username || ''),
      credential: String(parsed?.credential || ''),
    };
  } catch {
    return { urls: '', username: '', credential: '' };
  }
}

export function saveTurnConfig(cfg) {
  try {
    localStorage.setItem(TURN_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage errors
  }
}

export function clearTurnConfig() {
  try {
    localStorage.removeItem(TURN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

// Constant-time string comparison (browser & Node safe, no short-circuit on mismatch).
export function constantTimePinEqual(inputPin, expectedPin) {
  const a = String(inputPin || '').trim();
  const b = String(expectedPin || '').trim();
  if (!b) return false;
  const maxLen = Math.max(a.length, b.length, 16);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

// Rate limiter for Internet Mode (PeerJS) PIN authentication attempts.
export function createPinAttemptLimiter({
  maxAttempts = 5,
  maxGlobalAttempts = 15,
  windowMs = 5 * 60 * 1000,
  now = () => Date.now(),
} = {}) {
  const byPeer = new Map();
  let globalCount = 0;
  let globalWindowStart = now();
  let globalLockedUntil = 0;

  return {
    remainingLockoutSec(peerId) {
      const t = now();
      if (globalLockedUntil > t) return Math.ceil((globalLockedUntil - t) / 1000);
      if (t - globalWindowStart > windowMs) {
        globalCount = 0;
        globalWindowStart = t;
      }
      const key = String(peerId || 'unknown');
      const entry = byPeer.get(key);
      if (!entry) return 0;
      if (entry.lockedUntil > t) return Math.ceil((entry.lockedUntil - t) / 1000);
      if (t - entry.windowStart > windowMs) byPeer.delete(key);
      return 0;
    },
    recordFailure(peerId) {
      const t = now();
      const key = String(peerId || 'unknown');
      const prev = byPeer.get(key);
      const entry = prev && t - prev.windowStart <= windowMs
        ? prev
        : { count: 0, windowStart: t, lockedUntil: 0 };
      entry.count += 1;
      if (entry.count >= maxAttempts) entry.lockedUntil = t + windowMs;
      byPeer.set(key, entry);

      if (t - globalWindowStart > windowMs) {
        globalCount = 0;
        globalWindowStart = t;
      }
      globalCount += 1;
      const globalLocked = globalCount >= maxGlobalAttempts;
      if (globalLocked) globalLockedUntil = t + windowMs;
      return { peerLocked: entry.lockedUntil > t, globalLocked };
    },
    clear(peerId) {
      byPeer.delete(String(peerId || 'unknown'));
    },
  };
}

export function buildIceServers(turnCfg) {
  const servers = [...DEFAULT_ICE_SERVERS];
  const url = String(turnCfg?.urls || '').trim();
  if (url) {
    const entry = { urls: url };
    if (turnCfg?.username) entry.username = String(turnCfg.username).trim();
    if (turnCfg?.credential) entry.credential = String(turnCfg.credential);
    servers.push(entry);
  }
  return servers;
}
