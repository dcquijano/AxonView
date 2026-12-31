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
