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
