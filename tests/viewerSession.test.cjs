const test = require('node:test');
const assert = require('node:assert/strict');
const { createViewerSession } = require('../src/lib/viewerSession.js');

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const session = createViewerSession({
    open: () => events.push('open'),
    close: () => events.push('close'),
    onConnected: () => events.push('connected'),
    onRetry: () => events.push('retry'),
    onFailure: (reason) => events.push(reason),
  });
  session.start();
  return { session, events, tick: (ms) => t.mock.timers.tick(ms) };
}

test('an early close ends an approved viewer attempt before video starts', (t) => {
  const { session, events, tick } = setup(t);
  const old = session.current;
  old.approve();
  old.fail('closed', true);
  old.firstFrame();
  tick(60000);
  assert.equal(session.current, null);
  assert.deepEqual(events, ['open', 'close', 'closed']);
});

test('the first frame has its own deadline after approval', (t) => {
  const { session, events, tick } = setup(t);
  session.current.timeout(50000, 'approval expired');
  tick(44000);
  session.current.approve();
  tick(14999);
  assert.deepEqual(events, ['open']);
  tick(1);
  assert.equal(session.current, null);
  assert.match(events[2], /No video/);
});

test('retry once after sustained network loss, with a fresh attempt requiring approval', (t) => {
  const { session, events, tick } = setup(t);
  const old = session.current;
  old.approve();
  old.firstFrame();
  old.mediaState('disconnected');
  tick(1000);
  old.mediaState('connected');
  tick(20000);
  assert.deepEqual(events, ['open', 'connected']);
  old.mediaState('disconnected');
  tick(5000);
  assert.equal(session.current, null);
  tick(2000);
  const retry = session.current;
  assert.notEqual(retry.id, old.id);
  assert.equal(retry.authenticated, false);
  old.fail('stale close');
  retry.firstFrame();
  assert.equal(retry.playing, false);
  retry.approve();
  retry.firstFrame();
  retry.fail('lost again', true);
  tick(60000);
  assert.deepEqual(events, ['open', 'connected', 'close', 'retry', 'open', 'connected', 'close', 'lost again']);
});

test('cancelling while waiting to reconnect prevents another connection', (t) => {
  const { session, events, tick } = setup(t);
  session.current.approve();
  session.current.firstFrame();
  session.current.mediaState('failed');
  session.stop();
  tick(60000);
  assert.deepEqual(events, ['open', 'connected', 'close', 'retry']);
});

test('a host ending a live session never triggers a retry', (t) => {
  const { session, events, tick } = setup(t);
  session.current.approve();
  session.current.firstFrame();
  session.current.fail('host ended session');
  tick(60000);
  assert.deepEqual(events, ['open', 'connected', 'close', 'host ended session']);
});

test('manual cancellation and decline both clear approval timers', (t) => {
  const { session, events, tick } = setup(t);
  const cancelled = session.current;
  session.stop();
  cancelled.approve();
  cancelled.fail('stale error');
  tick(60000);
  assert.deepEqual(events, ['open', 'close']);
  session.start();
  session.current.fail('declined');
  tick(60000);
  assert.deepEqual(events, ['open', 'close', 'open', 'close', 'declined']);
});
