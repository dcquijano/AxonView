const test = require('node:test');
const assert = require('node:assert/strict');
const {
  constantTimePinEqual,
  createPinAttemptLimiter,
} = require('../src/lib/internetTransport.js');

test('constantTimePinEqual matches trimmed PINs without accepting empty or wrong values', () => {
  assert.equal(constantTimePinEqual('482915', '482915'), true);
  assert.equal(constantTimePinEqual(' 482915 ', '482915'), true);
  assert.equal(constantTimePinEqual('482916', '482915'), false);
  assert.equal(constantTimePinEqual('48291', '482915'), false);
  assert.equal(constantTimePinEqual('', ''), false);
  assert.equal(constantTimePinEqual('123456', ''), false);
});

test('createPinAttemptLimiter enforces per-peer lockout and global brute-force cap', () => {
  let clock = 10000;
  const limiter = createPinAttemptLimiter({
    maxAttempts: 3,
    maxGlobalAttempts: 5,
    windowMs: 60000,
    now: () => clock,
  });

  // Per-peer lockout after 3 failures
  assert.deepEqual(limiter.recordFailure('peer-a'), { peerLocked: false, globalLocked: false });
  assert.deepEqual(limiter.recordFailure('peer-a'), { peerLocked: false, globalLocked: false });
  assert.equal(limiter.remainingLockoutSec('peer-a'), 0);
  assert.deepEqual(limiter.recordFailure('peer-a'), { peerLocked: true, globalLocked: false });
  assert.equal(limiter.remainingLockoutSec('peer-a'), 60);
  assert.equal(limiter.remainingLockoutSec('peer-b'), 0);

  // Global cap kicks in after 5 failures across peers
  assert.deepEqual(limiter.recordFailure('peer-b'), { peerLocked: false, globalLocked: false });
  assert.deepEqual(limiter.recordFailure('peer-c'), { peerLocked: false, globalLocked: true });
  assert.equal(limiter.remainingLockoutSec('peer-d'), 60);

  // Expires cleanly after windowMs
  clock += 61000;
  assert.equal(limiter.remainingLockoutSec('peer-a'), 0);
  assert.equal(limiter.remainingLockoutSec('peer-d'), 0);
});
