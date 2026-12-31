'use strict';

// Persistent, secret-free audit log of connections, PIN rotations, permission
// changes, file approvals, and recording consents.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_ENTRIES = 200;
const ALLOWED_EVENTS = new Set([
  'session-start',
  'session-end',
  'auth-failed',
  'auth-2fa-failed',
  'pin-rotated',
  'permission-changed',
  'file-accepted',
  'file-declined',
  'display-switched',
  'recording-consent',
  'security-updated',
]);

function createActivityLog(filePath) {
  let entries = [];
  if (filePath) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (Array.isArray(parsed)) entries = parsed.slice(0, MAX_ENTRIES);
      }
    } catch {
      entries = [];
    }
  }

  function save() {
    if (!filePath) return;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(entries), { mode: 0o600 });
    } catch {
      // Best-effort persistence.
    }
  }

  function record({ event, detail = '', peer = '', transport = '' } = {}) {
    const type = ALLOWED_EVENTS.has(event) ? event : 'security-updated';
    const clean = {
      id: crypto.randomUUID(),
      at: Date.now(),
      event: type,
      detail: String(detail || '').replace(/\b\d{6}\b/g, '••••••').slice(0, 180),
      peer: String(peer || '').slice(0, 64),
      transport: String(transport || '').slice(0, 16),
    };
    entries = [clean, ...entries].slice(0, MAX_ENTRIES);
    save();
    return clean;
  }

  return {
    record,
    list: () => [...entries],
    clear() {
      entries = [];
      save();
      return [];
    },
  };
}

module.exports = { createActivityLog, MAX_ENTRIES };
