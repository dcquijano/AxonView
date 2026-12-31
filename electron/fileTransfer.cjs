'use strict';

/**
 * File transfer over the existing authenticated AxonView WebSocket link.
 *
 * Protocol (JSON messages, file data is base64 in "file-chunk"):
 *   sender   -> file-offer    { id, name, size }
 *   receiver -> file-accept   { id }              | file-reject { id, reason }
 *   sender   -> file-chunk    { id, index, data }  (at most WINDOW chunks un-acked)
 *   receiver -> file-ack      { id, index, received }
 *   sender   -> file-complete { id }
 *   receiver -> file-done     { id, ok, error? }
 *   either   -> file-cancel   { id }
 *
 * Security notes:
 *  - Incoming names are reduced to a safe base name (no paths, no reserved
 *    Windows names), so a peer can never write outside the receive folder.
 *  - Existing files are never overwritten (a " (1)" suffix is added instead).
 *  - Receiving can be switched off, and size / concurrency are capped.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CHUNK_SIZE = 256 * 1024;
const MAX_CHUNK_BYTES = 1024 * 1024;
const WINDOW = 8;
const MAX_FILE_SIZE = 4 * 1024 * 1024 * 1024;
const MAX_ACTIVE_RECEIVES = 4;
const MAX_FILES_PER_BATCH = 100;
const PROGRESS_INTERVAL_MS = 120;
const STORAGE_HEADROOM_BYTES = 64 * 1024 * 1024;
const MAX_PARTIALS = 20;
const PARTIAL_TTL_MS = 24 * 60 * 60 * 1000;

function isValidResumeKey(key) {
  return typeof key === 'string' && /^[\w-]{8,80}$/.test(key);
}

function makeResumeKey(name, size, mtimeMs = 0) {
  return crypto
    .createHash('sha256')
    .update(`${name}:${size}:${Math.floor(Number(mtimeMs) || 0)}`)
    .digest('hex')
    .slice(0, 32);
}

async function defaultCheckStorage(dir, size) {
  if (typeof fs.promises.statfs !== 'function') return { ok: true };
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    const stats = await fs.promises.statfs(dir);
    const available = Number(stats.bavail) * Number(stats.bsize);
    if (Number.isFinite(available) && available < size + STORAGE_HEADROOM_BYTES) {
      return { ok: false, reason: 'Not enough free disk space on the receiving device' };
    }
  } catch {
    // Allow transfer when statfs is unsupported on the target filesystem.
  }
  return { ok: true };
}

function sanitizeFileName(name) {
  let base = path.basename(String(name || '').replace(/\\/g, '/'));
  base = base
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
    .trim();
  if (!base || base === '.' || base === '..') base = 'file';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(base)) base = `_${base}`;
  return base.slice(0, 180);
}

function friendlyError(err) {
  const code = err && err.code;
  if (code === 'ENOSPC') return 'Not enough free disk space';
  if (code === 'EACCES' || code === 'EPERM') return 'Permission denied';
  if (code === 'ENOENT') return 'File not found';
  if (code === 'EBUSY') return 'File is in use by another program';
  return (err && err.message) || 'Transfer failed';
}

function isValidId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 64 && /^[\w-]+$/.test(id);
}

async function createUniqueFile(dir, name) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length) || 'file';
  for (let i = 0; i < 1000; i += 1) {
    const candidate = i === 0 ? name : `${stem} (${i})${ext}`;
    const fullPath = path.join(dir, candidate);
    try {
      const handle = await fs.promises.open(fullPath, 'wx');
      return { handle, fullPath, fileName: candidate };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('Could not create a unique file name');
}

class FileTransferEndpoint {
  /**
   * @param {object} opts
   * @param {(msg: object) => boolean} opts.send  returns false when the link is down
   * @param {(evt: object) => void} opts.emit     progress / status updates for the UI
   * @param {() => string} opts.getSaveDir        folder for received files
   * @param {() => boolean} opts.isReceiveAllowed
   * @param {boolean} [opts.requireApproval]
   * @param {(dir: string, size: number) => Promise<{ok: boolean, reason?: string}>} [opts.checkStorage]
   */
  constructor({ send, emit, getSaveDir, isReceiveAllowed, requireApproval = true, checkStorage = defaultCheckStorage, indexPath = null }) {
    this.sendRaw = send;
    this.emit = emit;
    this.getSaveDir = getSaveDir;
    this.isReceiveAllowed = isReceiveAllowed;
    this.requireApproval = requireApproval;
    this.checkStorage = checkStorage;
    this.indexPath = indexPath;
    this.transfers = new Map();
    this.partials = new Map();
    this.resumableSends = new Map();
    this._loadPartials();
  }

  _loadPartials() {
    if (!this.indexPath) return;
    try {
      if (!fs.existsSync(this.indexPath)) return;
      const entries = JSON.parse(fs.readFileSync(this.indexPath, 'utf8'));
      const now = Date.now();
      for (const [key, entry] of Object.entries(entries || {})) {
        if (!isValidResumeKey(key) || !entry?.partPath) continue;
        if (now - Number(entry.savedAt) > PARTIAL_TTL_MS || !fs.existsSync(entry.partPath)) {
          fs.promises.unlink(entry.partPath).catch(() => {});
          continue;
        }
        this.partials.set(key, entry);
      }
      this._persistPartials();
    } catch {
      // Ignore corrupt index file.
    }
  }

  _persistPartials() {
    if (!this.indexPath) return;
    try {
      fs.mkdirSync(path.dirname(this.indexPath), { recursive: true });
      const obj = Object.fromEntries(this.partials.entries());
      fs.writeFileSync(this.indexPath, JSON.stringify(obj), { mode: 0o600 });
    } catch {
      // Best-effort persistence.
    }
  }

  clearPartials() {
    const count = this.partials.size;
    for (const entry of this.partials.values()) {
      if (entry?.partPath) fs.promises.unlink(entry.partPath).catch(() => {});
    }
    this.partials.clear();
    this._persistPartials();
    return count;
  }

  _send(msg) {
    try {
      return this.sendRaw(msg) !== false;
    } catch {
      return false;
    }
  }

  _publish(t, force = false) {
    const now = Date.now();
    if (!force && now - t.lastEmit < PROGRESS_INTERVAL_MS) return;
    t.lastEmit = now;
    this.emit({
      id: t.id,
      direction: t.direction,
      name: t.name,
      size: t.size,
      transferred: t.transferred,
      status: t.status,
      resumeOffset: t.resumeOffset || 0,
      canResume: Boolean(t.direction === 'send' && this.resumableSends.has(t.id)),
      path: t.status === 'done' && t.direction === 'receive' ? t.savedPath : null,
      error: t.error || null,
    });
  }

  _newTransfer(direction, id, name, size) {
    const t = {
      id,
      direction,
      name,
      size,
      transferred: 0,
      status: 'queued',
      error: null,
      finished: false,
      handle: null,
      savedPath: null,
      lastEmit: 0,
      nextIndex: 0,
      inflight: 0,
      sent: 0,
      pumping: false,
      completeSent: false,
      queue: Promise.resolve(),
      resolveDone: null,
    };
    t.done = new Promise((resolve) => {
      t.resolveDone = resolve;
    });
    this.transfers.set(id, t);
    return t;
  }

  _savePartial(t) {
    if (!t.resumeKey || !t.savedPath || t.transferred <= 0 || t.transferred >= t.size) return false;
    const now = Date.now();
    for (const [k, v] of this.partials) {
      if (now - v.savedAt > PARTIAL_TTL_MS) {
        this.partials.delete(k);
        fs.promises.unlink(v.partPath).catch(() => {});
      }
    }
    this.partials.set(t.resumeKey, {
      partPath: t.savedPath,
      name: t.name,
      size: t.size,
      bytes: t.transferred,
      savedAt: now,
    });
    while (this.partials.size > MAX_PARTIALS) {
      const oldestKey = this.partials.keys().next().value;
      const oldest = this.partials.get(oldestKey);
      this.partials.delete(oldestKey);
      if (oldest?.partPath) fs.promises.unlink(oldest.partPath).catch(() => {});
    }
    this._persistPartials();
    return true;
  }

  _finish(t, status, error, { keepPartial = false } = {}) {
    if (t.finished) return;
    t.finished = true;
    t.status = status;
    t.error = error || null;

    if (t.direction === 'send') {
      if (keepPartial && t.filePath && status === 'error') {
        this.resumableSends.set(t.id, { filePath: t.filePath, resumeKey: t.resumeKey });
        while (this.resumableSends.size > MAX_PARTIALS) {
          this.resumableSends.delete(this.resumableSends.keys().next().value);
        }
      } else if (status === 'done' || status === 'cancelled' || status === 'rejected') {
        this.resumableSends.delete(t.id);
      }
    }

    const handle = t.handle;
    t.handle = null;
    const retain = t.direction === 'receive' && keepPartial && this._savePartial(t);
    const partialPath = t.direction === 'receive' && status !== 'done' && !retain ? t.savedPath : null;
    if (t.direction === 'receive' && (status === 'done' || status === 'cancelled') && t.resumeKey) {
      this.partials.delete(t.resumeKey);
      this._persistPartials();
    }
    (async () => {
      if (handle) {
        try {
          await handle.close();
        } catch {
          // ignore
        }
      }
      if (partialPath) {
        try {
          await fs.promises.unlink(partialPath);
        } catch {
          // ignore
        }
      }
    })();

    this._publish(t, true);
    this.transfers.delete(t.id);
    t.resolveDone();
  }

  resume(id) {
    const entry = this.resumableSends.get(id);
    if (!entry) return false;
    this.resumableSends.delete(id);
    const t = this._newTransfer('send', crypto.randomUUID(), path.basename(entry.filePath), 0);
    t.filePath = entry.filePath;
    t.resumeKey = entry.resumeKey;
    this._publish(t, true);
    this._startSend(t).catch(() => {});
    return true;
  }

  /** Queue files (absolute paths) and send them one after another. */
  sendFiles(filePaths) {
    const items = (Array.isArray(filePaths) ? filePaths : [])
      .filter((p) => typeof p === 'string' && p.length > 0)
      .slice(0, MAX_FILES_PER_BATCH)
      .map((filePath) => {
        const t = this._newTransfer('send', crypto.randomUUID(), path.basename(filePath), 0);
        t.filePath = filePath;
        this._publish(t, true);
        return t;
      });

    const run = async () => {
      for (const t of items) {
        if (t.finished) continue; // cancelled while waiting in the queue
        await this._startSend(t);
        await t.done;
      }
    };
    run().catch(() => {});
    return items.length;
  }

  async _startSend(t) {
    try {
      const stat = await fs.promises.stat(t.filePath);
      if (!stat.isFile()) throw new Error('Only files can be sent (not folders)');
      if (stat.size > MAX_FILE_SIZE) throw new Error('File is larger than the 4 GiB limit');
      if (t.finished) return;
      t.size = stat.size;
      t.resumeKey = t.resumeKey || makeResumeKey(t.name, t.size, stat.mtimeMs);
      t.handle = await fs.promises.open(t.filePath, 'r');
      if (t.finished) {
        await t.handle.close().catch(() => {});
        t.handle = null;
        return;
      }
      t.status = 'pending';
      if (!this._send({ type: 'file-offer', id: t.id, name: t.name, size: t.size, resumeKey: t.resumeKey })) {
        throw new Error('Not connected');
      }
      this._publish(t, true);
    } catch (err) {
      this._finish(t, 'error', friendlyError(err), { keepPartial: Boolean(t.filePath) });
    }
  }

  cancel(id) {
    const t = this.transfers.get(id);
    if (!t || t.finished) return false;
    if (t.status !== 'queued') this._send({ type: 'file-cancel', id });
    this._finish(t, 'cancelled');
    return true;
  }

  abortAll(reason) {
    for (const t of Array.from(this.transfers.values())) {
      this._finish(t, 'error', reason || 'Connection closed', { keepPartial: true });
    }
  }

  handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || !isValidId(msg.id)) return;
    switch (msg.type) {
      case 'file-offer':
        this._onOffer(msg).catch(() => {});
        break;
      case 'file-accept':
        this._onAccept(msg);
        break;
      case 'file-reject': {
        const t = this.transfers.get(msg.id);
        if (t && t.direction === 'send') {
          this._finish(t, 'rejected', String(msg.reason || 'The other device declined the file'));
        }
        break;
      }
      case 'file-chunk':
        this._onChunk(msg);
        break;
      case 'file-ack':
        this._onAck(msg);
        break;
      case 'file-complete':
        this._onComplete(msg);
        break;
      case 'file-done': {
        const t = this.transfers.get(msg.id);
        if (t && t.direction === 'send') {
          if (msg.ok) {
            t.transferred = t.size;
            this._finish(t, 'done');
          } else {
            this._finish(t, 'error', String(msg.error || 'The other device reported an error'));
          }
        }
        break;
      }
      case 'file-cancel': {
        const t = this.transfers.get(msg.id);
        if (t) this._finish(t, 'cancelled');
        break;
      }
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- receiving

  async _activateReceive(t) {
    if (!t || t.finished || t.direction !== 'receive') return false;
    const reject = (reason) => this._send({ type: 'file-reject', id: t.id, reason });
    if (!this.isReceiveAllowed()) {
      const reason = 'File transfer is turned off on the receiving device';
      reject(reason);
      this._finish(t, 'rejected', reason);
      return false;
    }
    try {
      const dir = this.getSaveDir();
      await fs.promises.mkdir(dir, { recursive: true });
      let handle;
      let fullPath;
      let fileName = t.name;
      let offset = 0;
      const saved = t.resumeOffset > 0 && t.resumeKey ? this.partials.get(t.resumeKey) : null;
      if (saved && saved.partPath && path.resolve(saved.partPath).startsWith(path.resolve(dir) + path.sep)) {
        try {
          const stat = await fs.promises.stat(saved.partPath);
          if (stat.size > 0 && stat.size < t.size) {
            handle = await fs.promises.open(saved.partPath, 'r+');
            fullPath = saved.partPath;
            fileName = saved.name;
            offset = stat.size;
          }
        } catch {
          handle = null;
        }
      }
      const space = this.checkStorage ? await this.checkStorage(dir, Math.max(0, t.size - offset)) : { ok: true };
      if (t.finished) {
        await handle?.close().catch(() => {});
        return false;
      }
      if (space && space.ok === false) {
        await handle?.close().catch(() => {});
        const reason = space.reason || 'Not enough free disk space on the receiving device';
        reject(reason);
        this._finish(t, 'error', reason);
        return false;
      }
      if (!handle) {
        const created = await createUniqueFile(dir, t.name);
        handle = created.handle;
        fullPath = created.fullPath;
        fileName = created.fileName;
      }
      if (t.finished) {
        await handle.close().catch(() => {});
        if (!offset) await fs.promises.unlink(fullPath).catch(() => {});
        return false;
      }
      t.handle = handle;
      t.savedPath = fullPath;
      t.name = fileName;
      t.transferred = offset;
      t.nextIndex = 0;
      t.status = 'active';
      this._send({ type: 'file-accept', id: t.id, ...(offset > 0 ? { offset } : {}) });
      this._publish(t, true);
      return true;
    } catch (err) {
      reject(friendlyError(err));
      this._finish(t, 'error', friendlyError(err));
      return false;
    }
  }

  async accept(id) {
    const t = this.transfers.get(id);
    if (!t || t.direction !== 'receive' || t.status !== 'awaiting-approval' || t.finished) return false;
    t.status = 'pending';
    this._publish(t, true);
    return this._activateReceive(t);
  }

  decline(id, reason = 'The receiving device declined the file') {
    const t = this.transfers.get(id);
    if (!t || t.direction !== 'receive' || t.status !== 'awaiting-approval' || t.finished) return false;
    this._send({ type: 'file-reject', id: t.id, reason });
    this._finish(t, 'rejected', reason);
    return true;
  }

  async _onOffer(msg) {
    const id = msg.id;
    const reject = (reason) => this._send({ type: 'file-reject', id, reason });
    if (this.transfers.has(id)) return;

    const size = Number(msg.size);
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE_SIZE) {
      reject('Invalid or too large file (limit is 4 GiB)');
      return;
    }
    if (!this.isReceiveAllowed()) {
      reject('File transfer is turned off on the receiving device');
      return;
    }
    const activeReceives = Array.from(this.transfers.values()).filter(
      (x) => x.direction === 'receive'
    ).length;
    if (activeReceives >= MAX_ACTIVE_RECEIVES) {
      reject('Too many incoming transfers, try again in a moment');
      return;
    }

    const t = this._newTransfer('receive', id, sanitizeFileName(msg.name), size);
    if (isValidResumeKey(msg.resumeKey)) {
      t.resumeKey = msg.resumeKey;
      const saved = this.partials.get(t.resumeKey);
      if (saved && saved.size === size && saved.name === t.name && Date.now() - saved.savedAt <= PARTIAL_TTL_MS) {
        try {
          const stat = await fs.promises.stat(saved.partPath);
          if (stat.size > 0 && stat.size < size) t.resumeOffset = stat.size;
        } catch {
          this.partials.delete(t.resumeKey);
        }
      }
    }
    if (this.requireApproval) {
      t.status = 'awaiting-approval';
      this._publish(t, true);
      if (this.checkStorage) {
        const space = await this.checkStorage(this.getSaveDir(), Math.max(0, size - (t.resumeOffset || 0))).catch(() => ({ ok: true }));
        if (!t.finished && t.status === 'awaiting-approval' && space && space.ok === false) {
          const reason = space.reason || 'Not enough free disk space on the receiving device';
          reject(reason);
          this._finish(t, 'error', reason);
        }
      }
      return;
    }
    await this._activateReceive(t);
  }

  _onChunk(msg) {
    const t = this.transfers.get(msg.id);
    if (!t || t.direction !== 'receive' || t.finished) return;

    t.queue = t.queue.then(async () => {
      if (t.finished || !t.handle) return;
      try {
        if (msg.index !== t.nextIndex) throw new Error('Data arrived out of order');
        if (typeof msg.data !== 'string') throw new Error('Invalid data');
        const buf = Buffer.from(msg.data, 'base64');
        if (buf.length === 0 || buf.length > MAX_CHUNK_BYTES) throw new Error('Invalid chunk size');
        if (t.transferred + buf.length > t.size) throw new Error('Received more data than announced');
        // A successful write may still be short. Acknowledge only a full chunk.
        let offset = 0;
        while (offset < buf.length) {
          const { bytesWritten } = await t.handle.write(
            buf, offset, buf.length - offset, t.transferred + offset
          );
          if (t.finished) return;
          if (bytesWritten === 0) throw new Error('Could not finish writing the file');
          offset += bytesWritten;
        }
        t.transferred += buf.length;
        t.nextIndex += 1;
        t.status = 'active';
        this._send({ type: 'file-ack', id: t.id, index: msg.index, received: t.transferred });
        this._publish(t);
      } catch (err) {
        if (t.finished) return;
        this._send({ type: 'file-done', id: t.id, ok: false, error: friendlyError(err) });
        this._finish(t, 'error', friendlyError(err));
      }
    });
  }

  _onComplete(msg) {
    const t = this.transfers.get(msg.id);
    if (!t || t.direction !== 'receive' || t.finished) return;

    t.queue = t.queue.then(async () => {
      if (t.finished) return;
      if (t.transferred !== t.size) {
        this._send({ type: 'file-done', id: t.id, ok: false, error: 'File size did not match' });
        this._finish(t, 'error', 'File size did not match');
        return;
      }
      try {
        const handle = t.handle;
        t.handle = null;
        if (handle) await handle.close();
        this._send({ type: 'file-done', id: t.id, ok: true });
        this._finish(t, 'done');
      } catch (err) {
        this._send({ type: 'file-done', id: t.id, ok: false, error: friendlyError(err) });
        this._finish(t, 'error', friendlyError(err));
      }
    });
  }

  // ---------------------------------------------------------------- sending

  _onAccept(msg) {
    const t = this.transfers.get(msg.id);
    if (!t || t.direction !== 'send' || t.finished || t.status !== 'pending') return;
    const offset = Number(msg.offset);
    if (Number.isSafeInteger(offset) && offset > 0 && offset <= t.size) {
      t.sent = offset;
      t.transferred = offset;
      t.nextIndex = 0;
    }
    t.status = 'active';
    this._publish(t, true);
    this._pump(t);
  }

  _onAck(msg) {
    const t = this.transfers.get(msg.id);
    if (!t || t.direction !== 'send' || t.finished) return;
    const received = Number(msg.received);
    if (Number.isFinite(received) && received >= 0 && received <= t.size) {
      t.transferred = Math.max(t.transferred, received);
    }
    t.inflight = Math.max(0, t.inflight - 1);
    this._publish(t);
    this._pump(t);
  }

  async _pump(t) {
    if (t.pumping) return;
    t.pumping = true;
    try {
      while (!t.finished && t.status === 'active' && t.inflight < WINDOW && t.sent < t.size) {
        const len = Math.min(CHUNK_SIZE, t.size - t.sent);
        const buf = Buffer.allocUnsafe(len);
        const { bytesRead } = await t.handle.read(buf, 0, len, t.sent);
        if (t.finished) break;
        if (bytesRead === 0) throw new Error('The file changed while it was being sent');
        const ok = this._send({
          type: 'file-chunk',
          id: t.id,
          index: t.nextIndex,
          data: buf.subarray(0, bytesRead).toString('base64'),
        });
        if (!ok) throw new Error('Connection lost');
        t.nextIndex += 1;
        t.sent += bytesRead;
        t.inflight += 1;
      }
      if (!t.finished && t.status === 'active' && t.sent >= t.size && !t.completeSent) {
        t.completeSent = true;
        if (!this._send({ type: 'file-complete', id: t.id })) throw new Error('Connection lost');
      }
    } catch (err) {
      this._send({ type: 'file-cancel', id: t.id });
      this._finish(t, 'error', friendlyError(err), { keepPartial: true });
    } finally {
      t.pumping = false;
    }
  }
}

module.exports = {
  FileTransferEndpoint,
  sanitizeFileName,
  CHUNK_SIZE,
  MAX_FILE_SIZE,
};
