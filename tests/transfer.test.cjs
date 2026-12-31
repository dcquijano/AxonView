const test = require('node:test');
const assert = require('node:assert/strict');
const { FileTransferEndpoint, MAX_FILE_SIZE } = require('../electron/fileTransfer.cjs');
const { WebFileTransfer, MAX_RECEIVE_BYTES, getTransferRoute } = require('../src/lib/webFileTransfer.js');

test('Internet Browse uses the same File input as drop for either desktop role', () => {
  for (const target of ['viewer', 'host']) {
    const route = getTransferRoute({
      target, isElectron: true, viewerTransport: target === 'viewer' ? 'internet' : 'lan',
      hostUsesInternet: target === 'host', peerReceiveLimit: MAX_FILE_SIZE,
    });
    assert.equal(route.internet, true);
    assert.equal(route.useNativePicker, false);
    assert.equal(route.sendLimit, 512 * 1024 ** 2);
  }
});

test('LAN respects mobile, browser, desktop and legacy viewer capabilities', () => {
  const toViewer = (peerReceiveLimit) => getTransferRoute({
    target: 'host', isElectron: true, hostUsesInternet: false, viewerTransport: 'internet', peerReceiveLimit,
  });
  assert.equal(toViewer(0).sendLimit, 0);
  assert.equal(toViewer(0).useNativePicker, false);
  assert.equal(toViewer(MAX_RECEIVE_BYTES).sendLimit, 512 * 1024 ** 2);
  assert.equal(toViewer(MAX_RECEIVE_BYTES).useNativePicker, false);
  assert.equal(toViewer(MAX_FILE_SIZE).sendLimit, 4 * 1024 ** 3);
  assert.equal(toViewer(MAX_FILE_SIZE).useNativePicker, true);
  assert.equal(toViewer(undefined).unknownViewer, true);
  assert.equal(toViewer(null).unknownViewer, true);
});

test('Internet uploads leave room for control events then resume full chunks in order', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  const sent = [];
  const sender = new WebFileTransfer({ send: msg => sent.push(msg), emit() {}, chunkSize: 32768 });
  const bytes = Buffer.alloc(100000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  sender.sendFiles([new File([bytes], 'notes.bin')]);
  const { id } = sent.shift();
  sender.prioritizeInput();
  sender.handleMessage({ type: 'file-accept', id });
  await new Promise(resolve => setImmediate(resolve));
  const chunks = () => sent.filter(m => m.type === 'file-chunk').map(m => Buffer.from(m.data, 'base64'));
  assert.deepEqual(chunks().map(c => c.length), [8192, 8192]);
  t.mock.timers.tick(1600);
  sender.handleMessage({ type: 'file-ack', id, index: 0, received: 8192 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(chunks()[2].length, 32768);
  assert.deepEqual(Buffer.concat(chunks()), bytes);
  assert.equal(sent.at(-1).type, 'file-complete');
  sender.handleMessage({ type: 'file-done', id, ok: true });
});

test('web transport requires Accept/Decline and checks storage, receive cap and permission', async () => {
  const messages = [];
  const events = [];
  let enabled = true;
  let hasSpace = true;
  const receiver = new WebFileTransfer({
    send: (msg) => messages.push(msg),
    emit: (evt) => events.push(evt),
    canReceive: () => enabled,
    checkStorage: async () => (hasSpace ? { ok: true } : { ok: false, reason: 'Not enough free storage on this phone.' }),
  });
  const offer = (id, size) => receiver.handleMessage({ type: 'file-offer', id, name: 'a.bin', size });
  offer('exact', MAX_RECEIVE_BYTES);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(messages.length, 0, 'must not auto-accept before user approval');
  assert.equal(events.at(-1).status, 'awaiting-approval');
  assert.equal(await receiver.accept('exact'), true);
  assert.equal(messages.at(-1).type, 'file-accept');

  offer('decline-me', 12);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(receiver.decline('decline-me'), true);
  assert.equal(messages.at(-1).type, 'file-reject');

  hasSpace = false;
  offer('no-space', 100);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(messages.at(-1).type, 'file-reject');
  assert.match(messages.at(-1).reason, /storage/i);
  hasSpace = true;

  offer('over', MAX_RECEIVE_BYTES + 1);
  assert.equal(messages.at(-1).type, 'file-reject');
  assert.match(messages.at(-1).reason, /512 MiB/);

  enabled = false;
  offer('disabled', 1);
  assert.equal(messages.at(-1).type, 'file-reject');
  receiver.abortAll();
});

test('desktop receiver requires approval before creating files and rejects low disk space', async () => {
  const messages = [];
  const events = [];
  let hasSpace = true;
  const dir = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'axon-ft-'));
  const endpoint = new FileTransferEndpoint({
    send: (msg) => messages.push(msg),
    emit: (evt) => events.push(evt),
    getSaveDir: () => dir,
    isReceiveAllowed: () => true,
    checkStorage: async () => (hasSpace ? { ok: true } : { ok: false, reason: 'Disk full' }),
  });
  await endpoint._onOffer({ id: 'o1', name: 'report.pdf', size: 10 });
  assert.equal(messages.length, 0, 'must not auto-accept');
  assert.equal(events.at(-1).status, 'awaiting-approval');
  assert.equal(require('node:fs').readdirSync(dir).length, 0, 'must not create file before Accept');
  endpoint.decline('o1');
  assert.equal(messages.at(-1).type, 'file-reject');

  hasSpace = false;
  await endpoint._onOffer({ id: 'o2', name: 'big.bin', size: 100 });
  assert.equal(messages.at(-1).type, 'file-reject');
  assert.match(messages.at(-1).reason, /Disk full/);
  require('node:fs').rmSync(dir, { recursive: true, force: true });
});

function mockReceiver(write) {
  const messages = [];
  const endpoint = new FileTransferEndpoint({ send: (msg) => messages.push(msg), emit() {} });
  const transfer = endpoint._newTransfer('receive', 'sample', 'sample.bin', 7);
  transfer.handle = { write, async close() {} };
  transfer.status = 'active';
  for (const [index, part] of ['abc', 'defg'].entries()) {
    endpoint.handleMessage({
      type: 'file-chunk', id: transfer.id, index, data: Buffer.from(part).toString('base64'),
    });
  }
  endpoint.handleMessage({ type: 'file-complete', id: transfer.id });
  return { messages, transfer };
}

test('desktop receiver retries partial writes with the correct offsets before ACK', async () => {
  const disk = Buffer.alloc(7);
  const { messages, transfer } = mockReceiver(async (buffer, offset, length, position) => {
    const bytesWritten = Math.min(2, length);
    buffer.copy(disk, position, offset, offset + bytesWritten);
    return { bytesWritten };
  });
  await transfer.queue;
  assert.equal(disk.toString(), 'abcdefg');
  assert.deepEqual(messages.map((m) => m.type), ['file-ack', 'file-ack', 'file-done']);
  assert.deepEqual(messages.slice(0, 2).map((m) => m.received), [3, 7]);
  assert.equal(messages[2].ok, true);
});

test('a stalled disk write fails without acknowledging an incomplete chunk', async () => {
  const { messages, transfer } = mockReceiver(async () => ({ bytesWritten: 0 }));
  await transfer.queue;
  assert.equal(transfer.status, 'error');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'file-done');
  assert.equal(messages[0].ok, false);
});

test('resumable web file transfer continues from partial offset after approval', async () => {
  const data = Buffer.from('hello world, resume works!');
  const file = new File([data], 'resume.txt', { lastModified: 1700000000 });
  const toReceiver = [];
  const toSender = [];
  let savedBytes = null;
  let lastReceiverEvent = null;
  const sender = new WebFileTransfer({ send: (m) => { toReceiver.push(m); return true; }, emit() {}, chunkSize: 8 });
  const receiver = new WebFileTransfer({
    send: (m) => { toSender.push(m); return true; },
    emit: (evt) => { lastReceiverEvent = evt; },
    save: (blob) => { savedBytes = blob; },
  });

  sender.sendFiles([file]);
  const offer1 = toReceiver.shift();
  receiver.handleMessage(offer1);
  await receiver.accept(offer1.id);
  sender.handleMessage(toSender.shift());
  await new Promise((r) => setTimeout(r, 20));
  // Receive just the first chunk, then interrupt both endpoints.
  const chunk0 = toReceiver.find((m) => m.type === 'file-chunk' && m.index === 0);
  receiver.handleMessage(chunk0);
  toReceiver.length = 0;
  toSender.length = 0;
  sender.abortAll('network lost');
  receiver.abortAll('network lost');

  // Reconnect and resume: receiver must prompt again with resumeOffset.
  assert.equal(sender.resume(offer1.id), true);
  const offer2 = toReceiver.shift();
  receiver.handleMessage(offer2);
  assert.equal(lastReceiverEvent.status, 'awaiting-approval');
  assert.equal(lastReceiverEvent.resumeOffset, 8);
  assert.equal(toSender.length, 0, 'resumed transfer still requires explicit Accept');
  await receiver.accept(offer2.id);
  const accept2 = toSender.shift();
  assert.equal(accept2.offset, 8);
  sender.handleMessage(accept2);
  await new Promise((r) => setTimeout(r, 30));
  while (toReceiver.length) {
    const msg = toReceiver.shift();
    receiver.handleMessage(msg);
    while (toSender.length) sender.handleMessage(toSender.shift());
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(savedBytes, 'received full file after resume');
  assert.equal(await savedBytes.text(), data.toString());
});

test('desktop receiver retains partial file on disconnect and resumes after approval', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-res-'));
  const content = Buffer.from('0123456789abcdef');
  const srcPath = path.join(dir, 'source.bin');
  const outDir = path.join(dir, 'out');
  fs.writeFileSync(srcPath, content);
  const toRx = [];
  const toTx = [];
  let rxEvent = null;
  const sender = new FileTransferEndpoint({
    send: (m) => { toRx.push(m); return true; },
    emit() {},
    getSaveDir: () => outDir,
    isReceiveAllowed: () => true,
  });
  const receiver = new FileTransferEndpoint({
    send: (m) => { toTx.push(m); return true; },
    emit: (e) => { rxEvent = e; },
    getSaveDir: () => outDir,
    isReceiveAllowed: () => true,
    checkStorage: async () => ({ ok: true }),
  });

  await receiver._onOffer({ id: 'r1', name: 'source.bin', size: 16, resumeKey: 'rk_12345678' });
  await receiver.accept('r1');
  const partPath = receiver.transfers.get('r1').savedPath;
  receiver.handleMessage({ type: 'file-chunk', id: 'r1', index: 0, data: content.subarray(0, 6).toString('base64') });
  await receiver.transfers.get('r1').queue;
  receiver.abortAll('wifi drop');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fs.existsSync(partPath), true, 'partial file kept on disconnect');

  toTx.length = 0;
  await receiver._onOffer({ id: 'r2', name: 'source.bin', size: 16, resumeKey: 'rk_12345678' });
  assert.equal(rxEvent.status, 'awaiting-approval');
  assert.equal(rxEvent.resumeOffset, 6);
  await receiver.accept('r2');
  assert.equal(toTx.at(-1).offset, 6);
  receiver.handleMessage({ type: 'file-chunk', id: 'r2', index: 0, data: content.subarray(6).toString('base64') });
  receiver.handleMessage({ type: 'file-complete', id: 'r2' });
  await receiver.transfers.get('r2').queue;
  assert.equal(fs.readFileSync(partPath).equals(content), true);
  fs.rmSync(dir, { recursive: true, force: true });
});
