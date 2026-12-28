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

test('web transport checks the receive cap and permission before accepting a file', () => {
  const messages = [];
  let enabled = true;
  const receiver = new WebFileTransfer({
    send: (msg) => messages.push(msg), emit() {}, canReceive: () => enabled,
  });
  const offer = (id, size) => receiver.handleMessage({ type: 'file-offer', id, name: 'a.bin', size });
  offer('exact', MAX_RECEIVE_BYTES);
  offer('over', MAX_RECEIVE_BYTES + 1);
  enabled = false;
  offer('disabled', 1);
  assert.deepEqual(messages.map((m) => m.type), ['file-accept', 'file-reject', 'file-reject']);
  assert.match(messages[1].reason, /512 MiB/);
  receiver.abortAll();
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
