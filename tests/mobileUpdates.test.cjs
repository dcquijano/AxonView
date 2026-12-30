const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mobileUpdates } = require('../src/lib/mobileUpdates.js');
const { checkGitHubUpdate } = require('../src/lib/deviceIdentity.js');
const { altStoreLink } = require('../src/lib/releaseAssets.js');

const url = 'https://github.com/dcquijano/AxonView/releases/download/v2.0.3/AxonView-2.0.3.';
const digest = 'sha256:' + 'a'.repeat(64);
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(t, platform = 'android') {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100 });
  const page = new EventTarget();
  const win = new EventTarget();
  const state = { checks: 0, events: [], notices: [], idle: true, metered: false };
  const asset = ext => ({
    state: 'uploaded', name: 'AxonView-2.0.3.' + ext, size: 123456, digest, browser_download_url: url + ext,
  });
  state.assets = [asset('ipa'), asset('apk')];
  t.mock.method(globalThis, 'fetch', async () => {
    state.checks++;
    return Response.json([{ tag_name: 'v2.0.3', assets: state.assets }]);
  });
  const device = {
    async prepareUpdate(request) {
      state.events.push(request.automatic ? 'auto' : 'manual');
      assert.equal(request.digest, digest);
      assert.equal(request.version, '2.0.3');
      assert.equal(request.size, 123456);
      return { ready: !request.automatic || !state.metered };
    },
    async installUpdate() { state.events.push('install'); },
  };
  const controller = mobileUpdates({
    platform, version: '2.0.2', device, check: checkGitHubUpdate, page, win,
    notify: notice => state.notices.push(notice), idle: () => state.idle,
  });
  t.after(controller.stop);
  return { controller, state, device, page };
}

test('idle Android prefetch is delayed, rate-limited and never launches installation itself', async t => {
  const { controller, state, page } = setup(t);
  t.mock.timers.tick(3999);
  assert.equal(state.checks, 0);
  t.mock.timers.tick(1);
  await tick();
  assert.deepEqual(state.events, ['auto']);
  assert.equal(state.notices.at(-1).ready, true);
  page.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(5000);
  assert.equal(state.checks, 1);
  await controller.install(state.notices.at(-1));
  assert.deepEqual(state.events, ['auto', 'install']);
  t.mock.timers.tick(6 * 3600000);
  await tick();
  assert.equal(state.checks, 2);
});

test('metered Android requires a tap and will not launch over a new session', async t => {
  const { controller, state, device } = setup(t);
  state.metered = true;
  await controller.refresh();
  const notice = state.notices.at(-1);
  assert.equal(notice.ready, false);
  await controller.install(notice);
  assert.deepEqual(state.events, ['auto', 'manual', 'install']);
  device.prepareUpdate = async () => { state.idle = false; return { ready: true }; };
  await controller.install(notice);
  assert.equal(state.events.filter(e => e === 'install').length, 1);
});

test('incomplete Android metadata, wrong URL and failed validation never reach the installer', async t => {
  const { controller, state, device } = setup(t);
  const apk = state.assets[1];
  for (const changes of [{ digest: undefined }, { size: 999999999 }, { browser_download_url: url + 'apk?redirect' }]) {
    state.assets[1] = { ...apk, ...changes };
    await controller.refresh();
    assert.equal(state.notices.at(-1).status, 'error');
  }
  assert.deepEqual(state.events, []);
  state.assets[1] = apk;
  device.prepareUpdate = async () => { throw new Error('Signature mismatch'); };
  await controller.refresh();
  await controller.install(state.notices.at(-1));
  assert.match(state.notices.at(-1).message, /Signature mismatch/);
  assert.deepEqual(state.events, []);
});

test('iOS offers the exact published IPA to AltStore Classic without invoking Android APIs', async t => {
  const { state } = setup(t, 'ios');
  t.mock.timers.tick(4000);
  await tick();
  assert.equal(state.notices[0].altStore, 'altstore-classic://install?url=' + encodeURIComponent(url + 'ipa'));
  assert.equal(altStoreLink('2.0.3', url + 'ipa#extra'), null);
  assert.equal(altStoreLink('2.0.2', url + 'ipa'), null);
  assert.deepEqual(state.events, []);
});

test('no background check while hidden and no late UI or download after session start', async t => {
  const { controller, state, page } = setup(t);
  page.hidden = true;
  t.mock.timers.tick(4000);
  await tick();
  assert.equal(state.checks, 0);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(4000);
  controller.stop();
  await tick();
  assert.equal(state.checks, 1);
  assert.deepEqual(state.notices, []);
  assert.deepEqual(state.events, []);
});
