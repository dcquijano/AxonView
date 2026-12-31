// QR pairing links carry only the host's Internet ID and optional LAN address.
// The session PIN is never encoded: it must still be shared separately.
export const PAIRING_URL = 'https://axon-view.vercel.app/';

const HOST_RE = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i;

export function buildPairingLink({ id, lanHost, lanPort } = {}) {
  const digits = String(id || '').replace(/\D/g, '');
  const params = new URLSearchParams();
  if (/^\d{9}$/.test(digits)) params.set('connect', digits);
  const port = Number(lanPort);
  if (lanHost && HOST_RE.test(String(lanHost)) && Number.isInteger(port) && port > 0 && port < 65536) {
    params.set('lan', `${lanHost}:${port}`);
  }
  const query = params.toString();
  return query ? `${PAIRING_URL}?${query}` : '';
}

export function parsePairingLink(text) {
  const value = String(text || '').trim();
  if (!value) return null;
  const digitsOnly = value.replace(/[\s-]/g, '');
  if (/^\d{9}$/.test(digitsOnly)) return { id: digitsOnly };
  let params;
  try {
    const url = new URL(value);
    if (!['https:', 'http:', 'axonview:'].includes(url.protocol)) return null;
    params = url.searchParams;
  } catch {
    return null;
  }
  const result = {};
  const id = String(params.get('connect') || params.get('id') || '').replace(/\D/g, '');
  if (/^\d{9}$/.test(id)) result.id = id;
  const lan = String(params.get('lan') || '');
  const match = lan.match(/^([a-z0-9.-]{1,253}):(\d{1,5})$/i);
  if (match && HOST_RE.test(match[1]) && Number(match[2]) > 0 && Number(match[2]) < 65536) {
    result.lanHost = match[1];
    result.lanPort = match[2];
  }
  return result.id || result.lanHost ? result : null;
}
