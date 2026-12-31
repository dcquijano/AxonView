const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const net = require('node:net');
const { X509Certificate, createHash, createPrivateKey, randomUUID, timingSafeEqual } = require('node:crypto');
const { lanUrl } = require('./lanUrl.mjs');

function readCertificate(pem, hostname) {
  const leaf = new X509Certificate(pem);
  if (Date.parse(leaf.validFrom) > Date.now() || Date.parse(leaf.validTo) <= Date.now()) {
    throw new Error('Certificate is expired or not yet valid.');
  }
  if (hostname && !(net.isIP(hostname) ? leaf.checkIP(hostname) : leaf.checkHost(hostname, { subject: 'never' }))) {
    throw new Error('Certificate does not match this address. Check the host name or IP.');
  }
  return leaf;
}

function saveJson(file, value) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
  fs.renameSync(tmp, file);
}

async function hostIdentity(userData, hostname, addresses, env = process.env) {
  const { VELOXDESK_TLS_CERT: certPath, VELOXDESK_TLS_KEY: keyPath } = env;
  let cert, key;
  if (certPath || keyPath) {
    if (!keyPath || !certPath) throw new Error('Configure both VELOXDESK_TLS_CERT and VELOXDESK_TLS_KEY.');
    cert = fs.readFileSync(certPath, 'utf8');
    key = fs.readFileSync(keyPath, 'utf8');
  } else {
    const file = path.join(userData, 'lan-identity.json');
    const ips = [...new Set(['127.0.0.1', ...addresses])].sort();
    const dns = [...new Set(['localhost', hostname.toLowerCase()])];
    if (fs.existsSync(file)) {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      const leaf = new X509Certificate(saved.cert);
      if (Date.parse(leaf.validTo) > Date.now() && ips.every(ip => leaf.checkIP(ip)) && dns.every(n => leaf.checkHost(n))) {
        ({ cert, key } = saved);
      }
    }
    if (!cert) {
      const { generate } = require('selfsigned');
      const material = await generate([{ name: 'commonName', value: hostname }], {
        keyType: 'ec', curve: 'P-256', algorithm: 'sha256',
        extensions: [
          { name: 'basicConstraints', cA: false, critical: true },
          { name: 'keyUsage', digitalSignature: true, critical: true },
          { name: 'extKeyUsage', serverAuth: true },
          { name: 'subjectAltName', altNames: [
            ...ips.map(ip => ({ type: 7, ip })), ...dns.map(value => ({ type: 2, value })),
          ] },
        ],
      });
      cert = material.cert;
      key = material.private;
      saveJson(file, { cert, key });
    }
  }
  const leaf = readCertificate(cert);
  if (!leaf.checkPrivateKey(createPrivateKey(key))) throw new Error('LAN certificate and key do not match.');
  return { cert, key, leaf, minVersion: 'TLSv1.2' };
}

// A pin is scoped to one host:port. It never changes the OS trust store.
function trustStore(userData) {
  const file = path.join(userData, 'lan-trusted.json');
  const entries = new Map(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []);
  function save() { saveJson(file, [...entries]); }
  return {
    list: () => [...entries].map(([url, pem]) => ({
      url, fingerprint: new X509Certificate(pem).fingerprint256,
    })),
    add(host, port, pem) {
      const url = lanUrl(host, port);
      const leaf = readCertificate(pem, new URL(url).hostname);
      if (leaf.ca) throw new Error('Choose the PC’s server certificate, not a certificate authority.');
      entries.set(url, leaf.toString());
      save();
    },
    remove(url) { entries.delete(url); save(); },
    options(url, localCert) {
      const name = new URL(url).hostname;
      const pem = entries.get(url) || (name === '127.0.0.1' ? localCert : null);
      const options = { rejectUnauthorized: true, minVersion: 'TLSv1.2', handshakeTimeout: 6000 };
      if (pem) {
        const leaf = readCertificate(pem, name);
        options.ca = leaf.toString();
        options.allowPartialTrustChain = true;
        options.checkServerIdentity = (hostname, peer) =>
          tls.checkServerIdentity(hostname, peer) ||
          (leaf.fingerprint256 !== peer.fingerprint256 ? new Error('The paired host certificate has changed.') : undefined);
      }
      return options;
    },
  };
}

// Pending approvals count as occupied. Only the owner can release a reservation.
function viewerSlot() {
  let owner = null;
  return {
    reserve(id) {
      if (owner !== null || !id) return false;
      owner = id;
      return true;
    },
    owns: id => Boolean(id) && owner === id,
    release(id) { if (id && owner === id) owner = null; },
  };
}
function isAllowedOrigin(origin) {
  // Native Electron / non-browser clients omit Origin.
  if (!origin || origin === 'null' || origin === 'file://') return true;
  try {
    const u = new URL(origin);
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (u.protocol === 'capacitor:' || u.protocol === 'ionic:') return true;
    if (
      u.protocol === 'https:' &&
      (host === 'axon-view.vercel.app' ||
        host.endsWith('.axonview.app') ||
        host === 'veloxdesk.vercel.app' ||
        host.endsWith('.veloxdesk.app'))
    ) {
      return true;
    }
    if (u.protocol === 'https:' && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function constantTimePinMatch(inputPin, expectedPin) {
  const a = createHash('sha256').update(String(inputPin || '').trim()).digest();
  const b = createHash('sha256').update(String(expectedPin || '').trim()).digest();
  return timingSafeEqual(a, b);
}

function createPinLimiter({ maxAttempts = 5, windowMs = 5 * 60 * 1000, now = () => Date.now() } = {}) {
  const byIp = new Map();
  return {
    remainingLockoutSec(ip) {
      const entry = byIp.get(ip);
      if (!entry) return 0;
      const t = now();
      if (entry.lockedUntil && entry.lockedUntil > t) {
        return Math.ceil((entry.lockedUntil - t) / 1000);
      }
      if (t - entry.windowStart > windowMs) byIp.delete(ip);
      return 0;
    },
    recordFailure(ip) {
      const t = now();
      const existing = byIp.get(ip);
      const entry = existing && t - existing.windowStart <= windowMs
        ? existing
        : { count: 0, windowStart: t, lockedUntil: 0 };
      entry.count += 1;
      if (entry.count >= maxAttempts) entry.lockedUntil = t + windowMs;
      byIp.set(ip, entry);
      return entry.lockedUntil > t;
    },
    clear(ip) {
      byIp.delete(ip);
    },
  };
}

module.exports = {
  hostIdentity,
  readCertificate,
  trustStore,
  viewerSlot,
  lanUrl,
  isAllowedOrigin,
  constantTimePinMatch,
  createPinLimiter,
};
