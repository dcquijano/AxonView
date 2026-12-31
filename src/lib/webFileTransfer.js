/**
 * File transfers for browser and mobile viewers, plus Internet sessions
 * on desktop. Desktop LAN sessions use electron/fileTransfer.cjs.
 */

export const CHUNK_SIZE = 256 * 1024;
const WINDOW = 8;
export const MAX_FILE_SIZE = 4 * 1024 * 1024 * 1024;
// Each incoming WebFileTransfer is held in memory until download.
export const MAX_RECEIVE_BYTES = 512 * 1024 * 1024;
const STORAGE_HEADROOM_BYTES = 64 * 1024 * 1024;
const MAX_WEB_PARTIAL_BYTES = 128 * 1024 * 1024;
const MAX_RESUMABLE = 8;

function isValidResumeKey(key) {
  return typeof key === 'string' && /^[\w-]{8,80}$/.test(key);
}

function makeWebResumeKey(file) {
  const safe = sanitizeFileName(file?.name || 'file').replace(/[^\w-]/g, '_').slice(0, 40);
  return `${safe}-${file?.size || 0}-${Math.floor(Number(file?.lastModified) || 0)}`;
}
const PROGRESS_INTERVAL_MS = 120;
const MAX_FILES_PER_BATCH = 100;

export function getTransferRoute({ target, viewerTransport, hostUsesInternet, isElectron, peerReceiveLimit }) {
  const internet = target === 'host' ? hostUsesInternet : viewerTransport === 'internet';
  const modeLimit = internet ? MAX_RECEIVE_BYTES : MAX_FILE_SIZE;
  // Older peers do not advertise a limit. They can still decline an offer.
  const advertised = [0, MAX_RECEIVE_BYTES, MAX_FILE_SIZE].includes(peerReceiveLimit);
  const sendLimit = advertised ? Math.min(modeLimit, peerReceiveLimit) : modeLimit;
  return {
    internet,
    sendLimit,
    unknownViewer: target === 'host' && !advertised,
    // The IPC picker sends paths directly to a LAN socket. Use the file
    // input for Internet sessions and to preflight browser receive limits.
    useNativePicker: Boolean(target && isElectron && !internet && sendLimit === MAX_FILE_SIZE),
  };
}

function bytesToBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function sanitizeFileName(name) {
  let base = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  base = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  if (!base || base === '.' || base === '..') base = 'file';
  return base.slice(0, 180);
}

function makeId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function isValidId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 64 && /^[\w-]+$/.test(id);
}

// Decoded size of a base64 string without decoding it.
export function base64Size(b64) {
  if (typeof b64 !== 'string' || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return -1;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return (b64.length / 4) * 3 - padding;
}

function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 30000);
}

export class WebFileTransfer {
  /**
   * @param {object} opts
   * @param {(msg: object) => boolean} opts.send
   * @param {(evt: object) => void} opts.emit
   * @param {() => boolean} [opts.canReceive]
   * @param {boolean} [opts.requireApproval]
   * @param {(size: number) => Promise<{ok: boolean, reason?: string}>} [opts.checkStorage]
   * @param {(blob: Blob, name: string) => void} [opts.save]
   * @param {(info: {id: string, name: string, size: number}) => Promise<object>} [opts.createSink]
   *   Streams incoming chunks to storage (used by the phone apps) instead of memory.
   */
  constructor({
    send,
    emit,
    canReceive = () => true,
    requireApproval = true,
    checkStorage = null,
    save = triggerDownload,
    createSink = null,
    chunkSize = CHUNK_SIZE,
  }) {
    this.sendRaw = send;
    this.emit = emit;
    this.canReceive = canReceive;
    this.requireApproval = requireApproval;
    this.checkStorage = checkStorage;
    this.save = save;
    this.createSink = createSink;
    this.chunkSize = chunkSize;
    this.interactiveUntil = 0;
    this.transfers = new Map();
    this.partials = new Map();
    this.resumableSends = new Map();
  }

  // Only Internet viewers share a reliable channel for uploads and input.
  // After a tap or keystroke, let queued chunks drain before adding more.
  prioritizeInput() {
    this.interactiveUntil = Date.now() + 1500;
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
      path: null,
      uri: t.uri || null,
      note: t.note || null,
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
      lastEmit: 0,
      nextIndex: 0,
      inflight: 0,
      sent: 0,
      pumping: false,
      completeSent: false,
      chunks: [],
      file: null,
    };
    t.done = new Promise((resolve) => {
      t.resolveDone = resolve;
    });
    this.transfers.set(id, t);
    return t;
  }

  _finish(t, status, error, { keepPartial = false } = {}) {
    if (t.finished) return;
    t.finished = true;
    t.status = status;
    t.error = error || null;
    if (t.direction === 'send') {
      if (keepPartial && t.file && status === 'error') {
        this.resumableSends.set(t.id, { file: t.file, resumeKey: t.resumeKey });
        while (this.resumableSends.size > MAX_RESUMABLE) {
          this.resumableSends.delete(this.resumableSends.keys().next().value);
        }
      } else if (status === 'done' || status === 'cancelled' || status === 'rejected') {
        this.resumableSends.delete(t.id);
      }
    }
    if (t.direction === 'receive' && keepPartial && !this.createSink && t.resumeKey && t.transferred > 0 && t.transferred < t.size && t.transferred <= MAX_WEB_PARTIAL_BYTES) {
      let total = t.transferred;
      for (const entry of this.partials.values()) total += entry.bytes;
      if (total <= MAX_WEB_PARTIAL_BYTES) {
        this.partials.set(t.resumeKey, { chunks: t.chunks, bytes: t.transferred, name: t.name, size: t.size });
      }
    } else if (t.direction === 'receive' && (status === 'done' || status === 'cancelled') && t.resumeKey) {
      this.partials.delete(t.resumeKey);
    }
    t.chunks = [];
    t.file = null;
    if (status !== 'done') t.sink?.abort?.(Boolean(keepPartial && t.resumeKey && t.transferred > 0 && t.transferred < t.size));
    this._publish(t, true);
    this.transfers.delete(t.id);
    t.resolveDone();
  }

  resume(id) {
    const entry = this.resumableSends.get(id);
    if (!entry) return false;
    this.resumableSends.delete(id);
    const t = this._newTransfer('send', makeId(), entry.file.name, entry.file.size);
    t.file = entry.file;
    t.resumeKey = entry.resumeKey;
    this._publish(t, true);
    this._startSend(t);
    return true;
  }

  /** @param {File[]} files */
  sendFiles(files) {
    const items = Array.from(files || [])
      .slice(0, MAX_FILES_PER_BATCH)
      .map((file) => {
        const t = this._newTransfer('send', makeId(), file.name, file.size);
        t.file = file;
        this._publish(t, true);
        return t;
      });

    const run = async () => {
      for (const t of items) {
        if (t.finished) continue;
        this._startSend(t);
        await t.done;
      }
    };
    run().catch(() => {});
    return items.length;
  }

  _startSend(t) {
    if (t.size > MAX_FILE_SIZE) {
      this._finish(t, 'error', 'File is larger than the 4 GiB limit');
      return;
    }
    t.status = 'pending';
    t.resumeKey = t.resumeKey || makeWebResumeKey(t.file);
    if (!this._send({ type: 'file-offer', id: t.id, name: t.name, size: t.size, resumeKey: t.resumeKey })) {
      this._finish(t, 'error', 'Not connected', { keepPartial: true });
      return;
    }
    this._publish(t, true);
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
    const t = this.transfers.get(msg.id);
    switch (msg.type) {
      case 'file-offer':
        this._onOffer(msg);
        break;
      case 'file-accept':
        if (t && t.direction === 'send' && t.status === 'pending') {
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
        break;
      case 'file-reject':
        if (t && t.direction === 'send') {
          this._finish(t, 'rejected', String(msg.reason || 'The other device declined the file'));
        }
        break;
      case 'file-chunk':
        this._onChunk(t, msg);
        break;
      case 'file-ack':
        if (t && t.direction === 'send' && !t.finished) {
          const received = Number(msg.received);
          if (Number.isFinite(received) && received >= 0 && received <= t.size) {
            t.transferred = Math.max(t.transferred, received);
          }
          t.inflight = Math.max(0, t.inflight - 1);
          this._publish(t);
          this._pump(t);
        }
        break;
      case 'file-complete':
        this._onComplete(t);
        break;
      case 'file-done':
        if (t && t.direction === 'send') {
          if (msg.ok) {
            t.transferred = t.size;
            this._finish(t, 'done');
          } else {
            this._finish(t, 'error', String(msg.error || 'The other device reported an error'));
          }
        }
        break;
      case 'file-cancel':
        if (t) this._finish(t, 'cancelled');
        break;
      default:
        break;
    }
  }

  async _verifyStorage(size) {
    if (!this.checkStorage) return { ok: true };
    try {
      const res = await this.checkStorage(size);
      if (res === false) return { ok: false, reason: 'Not enough free storage on the receiving device' };
      if (res && typeof res === 'object' && res.ok === false) {
        return { ok: false, reason: res.reason || 'Not enough free storage on the receiving device' };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err?.message || 'Could not check free storage on the receiving device' };
    }
  }

  async _activateReceive(t) {
    if (!t || t.finished || t.direction !== 'receive') return false;
    if (!this.canReceive()) {
      const reason = 'The other device cannot receive files in this session';
      this._send({ type: 'file-reject', id: t.id, reason });
      this._finish(t, 'rejected', reason);
      return false;
    }
    const space = await this._verifyStorage(Math.max(0, t.size - (t.resumeOffset || 0)));
    if (t.finished) return false;
    if (!space.ok) {
      this._send({ type: 'file-reject', id: t.id, reason: space.reason });
      this._finish(t, 'error', space.reason);
      return false;
    }
    let offset = 0;
    if (!this.createSink && t.resumeOffset > 0 && t.resumeKey) {
      const saved = this.partials.get(t.resumeKey);
      if (saved && saved.size === t.size && saved.name === t.name) {
        t.chunks = saved.chunks;
        t.transferred = saved.bytes;
        t.nextIndex = 0;
        offset = saved.bytes;
        this.partials.delete(t.resumeKey);
      }
    }
    t.status = 'active';
    if (this.createSink) {
      t.announced = 0;
      t.queue = Promise.resolve();
      try {
        const sink = await this.createSink({ id: t.id, name: t.name, size: t.size, resumeKey: t.resumeKey });
        t.sink = sink;
        if (t.finished) {
          sink?.abort?.(false);
          return false;
        }
        if (Number.isSafeInteger(sink?.offset) && sink.offset > 0 && sink.offset < t.size) {
          offset = sink.offset;
          t.transferred = offset;
          t.announced = offset;
          t.nextIndex = 0;
        }
      } catch (err) {
        if (t.finished) return false;
        const reason = err?.message || 'The receiving device could not store the file';
        this._send({ type: 'file-reject', id: t.id, reason });
        this._finish(t, 'error', reason);
        return false;
      }
    }
    this._send({ type: 'file-accept', id: t.id, ...(offset > 0 ? { offset } : {}) });
    this._publish(t, true);
    return true;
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

  _onOffer(msg) {
    const id = msg.id;
    const reject = (reason) => this._send({ type: 'file-reject', id, reason });
    if (this.transfers.has(id)) return;
    const size = Number(msg.size);
    if (!Number.isSafeInteger(size) || size < 0) {
      reject('Invalid file size');
      return;
    }
    if (!this.canReceive()) {
      reject('The other device cannot receive files in this session');
      return;
    }
    if (size > MAX_RECEIVE_BYTES) {
      reject('The receiving device accepts files up to 512 MiB in this session');
      return;
    }
    const t = this._newTransfer('receive', id, sanitizeFileName(msg.name), size);
    if (isValidResumeKey(msg.resumeKey)) {
      t.resumeKey = msg.resumeKey;
      if (!this.createSink) {
        const saved = this.partials.get(t.resumeKey);
        if (saved && saved.size === size && saved.name === t.name && saved.bytes > 0 && saved.bytes < size) {
          t.resumeOffset = saved.bytes;
        }
      }
    }
    if (this.requireApproval) {
      t.status = 'awaiting-approval';
      this._publish(t, true);
      if (this.checkStorage) {
        this._verifyStorage(size).then((space) => {
          if (t.finished || t.status !== 'awaiting-approval') return;
          if (!space.ok) {
            reject(space.reason);
            this._finish(t, 'error', space.reason);
          }
        });
      }
      return;
    }
    this._activateReceive(t);
  }

  // Chunks are written in order; each ACK waits for its write, which limits
  // the sender to the transfer window instead of filling the phone's memory.
  _onSinkChunk(t, msg) {
    const fail = (err) => {
      if (t.finished) return;
      this._send({ type: 'file-done', id: t.id, ok: false, error: err.message });
      this._finish(t, 'error', err.message);
    };
    try {
      if (msg.index !== t.nextIndex) throw new Error('Data arrived out of order');
      const length = base64Size(msg.data);
      if (length <= 0 || length > 1024 * 1024) throw new Error('Invalid chunk size');
      if (t.announced + length > t.size) throw new Error('Received more data than announced');
      t.announced += length;
      t.nextIndex += 1;
      const { index, data } = msg;
      t.queue = t.queue.then(async () => {
        if (t.finished) return;
        await t.sink.write(data, length);
        if (t.finished) return;
        t.transferred += length;
        this._send({ type: 'file-ack', id: t.id, index, received: t.transferred });
        this._publish(t);
      }).catch((err) => fail(new Error(err?.message || 'Could not write the file')));
    } catch (err) {
      fail(err);
    }
  }

  _onSinkComplete(t) {
    t.queue = t.queue.then(async () => {
      if (t.finished) return;
      if (t.transferred !== t.size) throw new Error('File size did not match');
      t.status = 'saving';
      this._publish(t, true);
      const saved = await t.sink.close();
      if (t.finished) return;
      t.uri = saved?.uri || null;
      t.note = saved?.note || null;
      this._send({ type: 'file-done', id: t.id, ok: true });
      this._finish(t, 'done');
    }).catch((err) => {
      if (t.finished) return;
      const message = err?.message || 'Could not save the file';
      this._send({ type: 'file-done', id: t.id, ok: false, error: message });
      this._finish(t, 'error', message);
    });
  }

  clearPartials() {
    const count = this.partials.size;
    this.partials.clear();
    return count;
  }

  _onChunk(t, msg) {
    if (!t || t.direction !== 'receive' || t.finished || t.status !== 'active') return;
    if (t.queue) {
      this._onSinkChunk(t, msg);
      return;
    }
    try {
      if (msg.index !== t.nextIndex) throw new Error('Data arrived out of order');
      if (typeof msg.data !== 'string') throw new Error('Invalid data');
      const bytes = base64ToBytes(msg.data);
      if (bytes.length === 0 || bytes.length > 1024 * 1024) throw new Error('Invalid chunk size');
      if (t.transferred + bytes.length > t.size) throw new Error('Received more data than announced');
      t.chunks.push(bytes);
      t.transferred += bytes.length;
      t.nextIndex += 1;
      this._send({ type: 'file-ack', id: t.id, index: msg.index, received: t.transferred });
      this._publish(t);
    } catch (err) {
      this._send({ type: 'file-done', id: t.id, ok: false, error: err.message });
      this._finish(t, 'error', err.message);
    }
  }

  _onComplete(t) {
    if (!t || t.direction !== 'receive' || t.finished || t.status !== 'active') return;
    if (t.queue) {
      this._onSinkComplete(t);
      return;
    }
    if (t.transferred !== t.size) {
      this._send({ type: 'file-done', id: t.id, ok: false, error: 'File size did not match' });
      this._finish(t, 'error', 'File size did not match');
      return;
    }
    try {
      this.save(new Blob(t.chunks), t.name);
      this._send({ type: 'file-done', id: t.id, ok: true });
      this._finish(t, 'done');
    } catch (err) {
      this._send({ type: 'file-done', id: t.id, ok: false, error: err.message });
      this._finish(t, 'error', err.message);
    }
  }

  async _pump(t) {
    if (t.pumping) return;
    t.pumping = true;
    try {
      while (!t.finished && t.status === 'active' && t.inflight < WINDOW && t.sent < t.size) {
        const interactive = Date.now() < this.interactiveUntil;
        if (interactive && t.inflight >= 2) break;
        const chunkSize = interactive ? Math.min(this.chunkSize, 8192) : this.chunkSize;
        const end = Math.min(t.sent + chunkSize, t.size);
        const buffer = await t.file.slice(t.sent, end).arrayBuffer();
        if (t.finished) break;
        const bytes = new Uint8Array(buffer);
        if (bytes.length === 0) throw new Error('The file changed while it was being sent');
        const ok = this._send({
          type: 'file-chunk',
          id: t.id,
          index: t.nextIndex,
          data: bytesToBase64(bytes),
        });
        if (!ok) throw new Error('Connection lost');
        t.nextIndex += 1;
        t.sent += bytes.length;
        t.inflight += 1;
      }
      if (!t.finished && t.status === 'active' && t.sent >= t.size && !t.completeSent) {
        t.completeSent = true;
        if (!this._send({ type: 'file-complete', id: t.id })) throw new Error('Connection lost');
      }
    } catch (err) {
      this._send({ type: 'file-cancel', id: t.id });
      this._finish(t, 'error', err.message || 'Transfer failed', { keepPartial: true });
    } finally {
      t.pumping = false;
    }
  }
}
