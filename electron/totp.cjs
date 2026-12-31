'use strict';

// Pure Node crypto RFC 6238 TOTP (SHA-1, 6 digits, 30s period) plus single-use
// hashed backup codes. No third-party dependencies required.
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD_SEC = 30;
const DIGITS = 6;

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpSecret(byteLength = 20) {
  return base32Encode(crypto.randomBytes(byteLength));
}

function totpCode(secret, step) {
  const key = base32Decode(secret);
  if (!key.length) return '';
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(step)));
  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

function safeEqualText(a, b) {
  const ha = crypto.createHash('sha256').update(String(a || '')).digest();
  const hb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Validates a 6-digit code within +-window 30s steps while blocking replay of
// the last accepted step.
function verifyTotpCode(secret, input, { nowMs = Date.now(), window = 1, lastUsedStep = -1 } = {}) {
  const code = String(input || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code) || !secret) return { ok: false, step: -1 };
  const currentStep = Math.floor(nowMs / 1000 / PERIOD_SEC);
  for (let delta = -window; delta <= window; delta += 1) {
    const step = currentStep + delta;
    if (step <= lastUsedStep) continue;
    const expected = totpCode(secret, step);
    if (expected && safeEqualText(code, expected)) {
      return { ok: true, step };
    }
  }
  return { ok: false, step: -1 };
}

function otpauthUri(secret, account = 'Host PC') {
  const label = encodeURIComponent(`AxonView:${String(account).slice(0, 64)}`);
  const params = new URLSearchParams({
    secret: String(secret),
    issuer: 'AxonView',
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(PERIOD_SEC),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function normalizeBackupCode(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashBackupCode(input) {
  return crypto.createHash('sha256').update(`axon-backup:${normalizeBackupCode(input)}`).digest('hex');
}

function generateBackupCodes(count = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const plaintext = [];
  const hashes = [];
  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (const b of bytes) raw += chars[b % chars.length];
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plaintext.push(formatted);
    hashes.push(hashBackupCode(formatted));
  }
  return { plaintext, hashes };
}

function consumeBackupCode(hashes, input) {
  if (!Array.isArray(hashes) || !hashes.length) return { ok: false, remaining: hashes || [] };
  const norm = normalizeBackupCode(input);
  if (norm.length !== 8) return { ok: false, remaining: hashes };
  const target = hashBackupCode(norm);
  let matchedIndex = -1;
  for (let i = 0; i < hashes.length; i += 1) {
    if (safeEqualText(hashes[i], target) && matchedIndex < 0) matchedIndex = i;
  }
  if (matchedIndex < 0) return { ok: false, remaining: hashes };
  return { ok: true, remaining: hashes.filter((_, idx) => idx !== matchedIndex) };
}

module.exports = {
  PERIOD_SEC,
  base32Encode,
  base32Decode,
  generateTotpSecret,
  totpCode,
  verifyTotpCode,
  otpauthUri,
  generateBackupCodes,
  consumeBackupCode,
};
