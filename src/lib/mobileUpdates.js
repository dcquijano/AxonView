import { altStoreLink, compareVersions } from './releaseAssets.js';

// Only prepare files while the viewer is idle. Opening an installer always
// requires an explicit tap, even if preparation finished in the background.
export function mobileUpdates({ platform, version, check, device, notify, idle, page, win }) {
  let stopped = false;
  let pending = false;
  let nextCheck = 0;
  let timer;
  const active = () => !stopped && idle();
  const show = state => { if (active()) notify(state); };

  async function refresh(automatic = false) {
    if (!active() || pending || page.hidden || (automatic && Date.now() < nextCheck)) return;
    pending = true;
    if (!automatic) show({ status: 'checking' });
    try {
      const info = await check(version, platform);
      if (!active()) return;
      nextCheck = Date.now() + (info.status === 'error' ? 15 * 60000 : 6 * 3600000);
      if (info.status !== 'available' || compareVersions(info.latestVersion, version) <= 0) {
        if (!automatic) show(info);
        return;
      }
      if (platform === 'ios') {
        const link = altStoreLink(info.latestVersion, info.downloadUrl);
        if (!link) throw new Error('No verified iOS update link is available.');
        show({ ...info, altStore: link, message: info.message + ' AltStore Classic is required to sign and install it.' });
        return;
      }
      if (platform !== 'android') return;
      const target = info.latestVersion;
      const expected = `https://github.com/dcquijano/AxonView/releases/download/v${target}/AxonView-${target}.apk`;
      if (!/^\d+\.\d+\.\d+$/.test(target) || info.downloadUrl !== expected ||
          !/^sha256:[a-f0-9]{64}$/.test(info.digest) || !Number.isSafeInteger(info.size) ||
          info.size <= 0 || info.size > 100 * 1024 * 1024) {
        throw new Error('Missing verified Android update details. Check again later.');
      }
      const apk = { version: target, digest: info.digest, size: info.size };
      if (page.hidden && automatic) { nextCheck = 0; return; }
      if (!automatic) show({ status: 'preparing', message: 'Preparing and verifying the Android update…' });
      try {
        const { ready } = await device.prepareUpdate({ ...apk, automatic: true });
        show({ status: 'available', apk, ready, message: ready
          ? `AxonView v${target} is ready. Confirm installation in Android.`
          : `AxonView v${target} is available. Updating now may use mobile data.` });
        if (!ready) nextCheck = Date.now() + 15 * 60000;
      } catch (error) {
        show({ status: 'available', apk, ready: false, message: error.message });
      }
    } catch (error) {
      if (!automatic) show({ status: 'error', message: error.message });
    } finally {
      pending = false;
    }
  }

  async function install({ apk, ready }) {
    if (!apk || !active() || pending || page.hidden) return;
    pending = true;
    try {
      if (!ready) {
        show({ status: 'preparing', message: 'Preparing and verifying the Android update…' });
        const result = await device.prepareUpdate({ ...apk, automatic: false });
        if (!result.ready) throw new Error('Android update is unavailable. Try again later.');
      }
      if (!active()) return;
      const prepared = { status: 'available', apk, ready: true, message: `AxonView v${apk.version} is ready to install.` };
      if (page.hidden) return show(prepared);
      show({ status: 'preparing', message: 'Allow AxonView to install updates and confirm in Android.' });
      await device.installUpdate(apk);
      show(prepared);
    } catch (error) {
      show({ status: 'available', apk, ready: false, message: error.message || 'Android could not install this update.' });
    } finally {
      pending = false;
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (stopped || page.hidden) return;
    timer = setTimeout(async () => {
      await refresh(true);
      schedule();
    }, Math.max(4000, nextCheck - Date.now()));
  }
  page.addEventListener('visibilitychange', schedule);
  win.addEventListener('online', schedule);
  schedule();
  return {
    refresh: () => refresh(false), install,
    stop() {
      stopped = true;
      clearTimeout(timer);
      page.removeEventListener('visibilitychange', schedule);
      win.removeEventListener('online', schedule);
    },
  };
}
