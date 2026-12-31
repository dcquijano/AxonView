const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  base32Encode,
  base32Decode,
  generateTotpSecret,
  totpCode,
  verifyTotpCode,
  otpauthUri,
  generateBackupCodes,
  consumeBackupCode,
} = require('../electron/totp.cjs');
const { createActivityLog, MAX_ENTRIES } = require('../electron/activityLog.cjs');
const { FileTransferEndpoint } = require('../electron/fileTransfer.cjs');
const { applyQualityMode, initialTierForNetwork, LOW_LATENCY } = require('../src/lib/videoMetrics.js');
const { cleanSettings } = require('../src/lib/sessionSettings.js');
const { t, normalizeLang } = require('../src/lib/i18n.js');

test('TOTP secret generation, verification, replay protection and backup codes work', () => {
  const sample = Buffer.from('12345678901234567890');
  assert.equal(base32Decode(base32Encode(sample)).toString(), '12345678901234567890');

  const secret = generateTotpSecret();
  const nowMs = 1700000000000;
  const step = Math.floor(nowMs / 1000 / 30);
  const code = totpCode(secret, step);
  assert.match(code, /^\d{6}$/);
  assert.match(otpauthUri(secret, 'OfficePC'), /^otpauth:\/\/totp\/AxonView%3AOfficePC\?/);

  const ok = verifyTotpCode(secret, code, { nowMs });
  assert.equal(ok.ok, true);
  assert.equal(ok.step, step);
  // Same code step cannot be replayed.
  assert.equal(verifyTotpCode(secret, code, { nowMs, lastUsedStep: ok.step }).ok, false);
  // Previous step within +-1 window is accepted if unused.
  const prev = totpCode(secret, step - 1);
  assert.equal(verifyTotpCode(secret, prev, { nowMs }).ok, true);

  const backup = generateBackupCodes(8);
  assert.equal(backup.plaintext.length, 8);
  const used = consumeBackupCode(backup.hashes, backup.plaintext[2].toLowerCase());
  assert.equal(used.ok, true);
  assert.equal(used.remaining.length, 7);
  assert.equal(consumeBackupCode(used.remaining, backup.plaintext[2]).ok, false);
});

test('activity log persists, caps entries and redacts 6-digit PINs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-log-'));
  const file = path.join(dir, 'activity.json');
  const log = createActivityLog(file);
  log.record({ event: 'auth-failed', detail: 'Bad PIN 482915 tried', peer: '10.0.0.5', transport: 'LAN' });
  const reloaded = createActivityLog(file);
  assert.equal(reloaded.list().length, 1);
  assert.doesNotMatch(reloaded.list()[0].detail, /482915/);
  assert.match(reloaded.list()[0].detail, /••••••/);

  for (let i = 0; i < MAX_ENTRIES + 25; i += 1) {
    reloaded.record({ event: 'pin-rotated', detail: `rotation ${i}` });
  }
  assert.equal(reloaded.list().length, MAX_ENTRIES);
  reloaded.clear();
  assert.equal(reloaded.list().length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('leaving Data Saver immediately lifts bitrate and seeds initial tier from network class', () => {
  const enc = { maxBitrate: LOW_LATENCY.maxBitrate, scaleResolutionDownBy: 2.25, maxFramerate: 20 };
  assert.equal(applyQualityMode(enc, 'auto', { sourceHeight: 1080, targetHeight: 1080 }), true);
  assert.equal(enc.maxBitrate, 2000000);
  assert.equal(enc.scaleResolutionDownBy, 1);
  assert.equal(enc.maxFramerate, 30);

  assert.equal(initialTierForNetwork({ connection: { effectiveType: '3g' } }), 480);
  assert.equal(initialTierForNetwork({ connection: { saveData: true } }), 480);
  assert.equal(initialTierForNetwork({ connection: { downlink: 2 } }), 720);
  assert.equal(initialTierForNetwork({ connection: { downlink: 10 } }), 1080);
});

test('desktop partial file index survives restart and clearPartials removes leftovers', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axon-pidx-'));
  const outDir = path.join(dir, 'received');
  const indexPath = path.join(dir, 'partials.json');
  const makeEndpoint = (emit = () => {}) => new FileTransferEndpoint({
    send: () => true,
    emit,
    getSaveDir: () => outDir,
    isReceiveAllowed: () => true,
    checkStorage: async () => ({ ok: true }),
    indexPath,
  });

  const first = makeEndpoint();
  await first._onOffer({ id: 'p1', name: 'video.mp4', size: 100, resumeKey: 'persist_key_123' });
  await first.accept('p1');
  const partPath = first.transfers.get('p1').savedPath;
  first.handleMessage({ type: 'file-chunk', id: 'p1', index: 0, data: Buffer.from('abcdef').toString('base64') });
  await first.transfers.get('p1').queue;
  first.abortAll('restart');
  await new Promise((r) => setTimeout(r, 25));

  let event = null;
  const second = makeEndpoint((e) => { event = e; });
  await second._onOffer({ id: 'p2', name: 'video.mp4', size: 100, resumeKey: 'persist_key_123' });
  assert.equal(event.status, 'awaiting-approval');
  assert.equal(event.resumeOffset, 6);
  second.decline('p2');
  assert.equal(second.clearPartials(), 1);
  assert.equal(fs.existsSync(partPath), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('gamepad customization settings clamp safely and i18n supports English and Filipino', () => {
  const s = cleanSettings({ lang: 'fil', padScale: 5, padOffsetX: -999, actionsOffsetY: 500 });
  assert.equal(s.lang, 'fil');
  assert.equal(s.padScale, 1.4);
  assert.equal(s.padOffsetX, -120);
  assert.equal(s.actionsOffsetY, 120);
  assert.equal(normalizeLang('xx'), 'en');
  assert.equal(t('en', 'connect'), 'Connect');
  assert.equal(t('fil', 'connect'), 'Kumonekta');
  assert.equal(t('fil', 'nonexistentKey'), 'nonexistentKey');
});
