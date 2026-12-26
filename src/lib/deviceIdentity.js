import { Capacitor, registerPlugin } from '@capacitor/core';
import { GITHUB_LATEST_RELEASE_API, GITHUB_RELEASES_URL } from '../data/downloads';

const VeloxDevice = registerPlugin('VeloxDevice');
const PIN_STORAGE_KEY = 'veloxdesk.localSessionPin';

export function generateSixDigitPin() {
  const arr = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    arr[0] = Math.floor(Math.random() * 900000);
  }
  return String(100000 + (arr[0] % 900000));
}

export function loadOrCreatePin() {
  try {
    const existing = localStorage.getItem(PIN_STORAGE_KEY);
    if (existing && /^\d{6}$/.test(existing)) return existing;
    const fresh = generateSixDigitPin();
    localStorage.setItem(PIN_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateSixDigitPin();
  }
}

export function savePin(pin) {
  try {
    localStorage.setItem(PIN_STORAGE_KEY, pin);
  } catch {
    // Ignore storage errors
  }
}

export function compareVersions(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

function detectIpViaWebRtc() {
  return new Promise((resolve) => {
    if (typeof RTCPeerConnection === 'undefined') {
      resolve('');
      return;
    }
    let done = false;
    let pc;
    const finish = (ip) => {
      if (done) return;
      done = true;
      try {
        pc?.close();
      } catch {
        // Ignore
      }
      resolve(ip);
    };
    const timer = setTimeout(() => finish(''), 2500);
    try {
      pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel('ip-check');
      pc.onicecandidate = (e) => {
        const cand = e?.candidate?.candidate;
        if (!cand) return;
        const match = cand.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
        if (match && !match[1].startsWith('127.') && !match[1].startsWith('0.')) {
          clearTimeout(timer);
          finish(match[1]);
        }
      };
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .catch(() => {
          clearTimeout(timer);
          finish('');
        });
    } catch {
      clearTimeout(timer);
      finish('');
    }
  });
}

export async function getMobileDeviceInfo() {
  const platform = Capacitor.getPlatform(); // 'android' | 'ios' | 'web'
  if (Capacitor.isNativePlatform() && platform === 'android') {
    try {
      const info = await VeloxDevice.getNetworkInfo();
      return {
        primaryIp: info?.primaryIp || '',
        deviceName: info?.deviceName || 'Android Device',
        platform,
      };
    } catch {
      // Fall back to WebRTC discovery below
    }
  }

  const rtcIp = await detectIpViaWebRtc();
  return {
    primaryIp: rtcIp,
    deviceName:
      platform === 'ios'
        ? 'iPhone / iPad'
        : platform === 'android'
        ? 'Android Device'
        : 'Web Browser',
    platform,
  };
}

export async function checkGitHubUpdate(currentVersion) {
  const platform = Capacitor.getPlatform();
  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        status: 'error',
        version: currentVersion,
        message: `Could not check GitHub Releases (HTTP ${res.status}).`,
      };
    }
    const release = await res.json();
    const latest = String(release.tag_name || '').replace(/^v/i, '');
    if (!latest) {
      return {
        status: 'error',
        version: currentVersion,
        message: 'No published release version found on GitHub.',
      };
    }

    if (compareVersions(latest, currentVersion) > 0) {
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const wantedExt = platform === 'android' ? '.apk' : platform === 'ios' ? '.ipa' : '';
      const matched = wantedExt
        ? assets.find(
            (a) =>
              String(a.name || '').toLowerCase().endsWith(wantedExt) &&
              !String(a.name || '').toLowerCase().includes('unsigned')
          ) || assets.find((a) => String(a.name || '').toLowerCase().endsWith(wantedExt))
        : null;

      return {
        status: 'available',
        version: currentVersion,
        latestVersion: latest,
        downloadUrl: matched?.browser_download_url || '',
        fileName: matched?.name || '',
        releaseUrl: release.html_url || GITHUB_RELEASES_URL,
        message: `VeloxDesk v${latest} is available (installed: v${currentVersion}).`,
      };
    }

    return {
      status: 'not-available',
      version: currentVersion,
      latestVersion: latest,
      releaseUrl: release.html_url || GITHUB_RELEASES_URL,
      message: `You are on the latest version (installed: v${currentVersion}, latest on GitHub: v${latest}).`,
    };
  } catch {
    return {
      status: 'error',
      version: currentVersion,
      message: 'Unable to reach GitHub Releases. Check your internet connection.',
    };
  }
}
