import { useCallback, useEffect, useState } from 'react';

export const GITHUB_REPO = 'dcquijano/VeloxDesk';
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const GITHUB_ACTIONS_URL = `https://github.com/${GITHUB_REPO}/actions`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

export const PLATFORM_ORDER = ['Windows', 'macOS', 'Android', 'iOS'];

export const PLATFORMS = {
  Windows: {
    detail: 'Windows 10 / 11 (64-bit)',
    fileType: '.exe installer',
    role: 'Host + viewer (full remote control)',
    installSteps: [
      'Run the downloaded setup file and follow the installation wizard.',
      'The installer is not code-signed yet: if SmartScreen appears, click "More info" → "Run anyway".',
      'Allow VeloxDesk through Windows Firewall on Private networks so other devices can connect.',
    ],
    buildCommand: 'npm.cmd run electron:build',
    buildNote: 'Run on Windows to produce release\\VeloxDesk-Setup-<version>.exe, or download from GitHub Releases.',
    githubHosted: true,
  },
  macOS: {
    detail: 'Apple Silicon & Intel',
    fileType: '.dmg disk image',
    role: 'Viewer + screen sharing',
    installSteps: [
      'Open the .dmg and drag VeloxDesk into Applications.',
      'The app is not notarized yet: on first launch, right-click VeloxDesk → Open.',
      'Grant Screen Recording permission in System Settings → Privacy & Security.',
    ],
    buildCommand: 'npm run electron:build:mac',
    buildNote:
      'Apple only allows .dmg files to be built on macOS. Run this on a Mac, or download from GitHub Releases / Actions.',
    githubHosted: true,
  },
  Android: {
    detail: 'Android 8.0 or later',
    fileType: '.apk package',
    role: 'Viewer with touch control',
    installSteps: [
      'Download the .apk on your Android phone or tablet.',
      'Allow "Install unknown apps" for your browser or file manager when prompted.',
      "Open VeloxDesk and enter your PC's LAN IP address and session PIN.",
    ],
    buildCommand: 'npm.cmd run android:build',
    buildNote:
      'Needs the Android SDK (Platform 37) and JDK 21, or download the built .apk from GitHub Releases.',
    githubHosted: true,
  },
  iOS: {
    detail: 'iPhone & iPad (iOS 14+)',
    fileType: '.ipa package',
    role: 'Viewer with touch control',
    installSteps: [
      'iOS does not allow installing apps directly from a website link.',
      'Install through TestFlight, or sideload the .ipa with AltStore or Sideloadly.',
      "Open VeloxDesk and enter your PC's LAN IP address and session PIN.",
    ],
    buildCommand: 'npm install && npm run ios:sync && npm run ios:open',
    buildNote:
      'iOS apps require Xcode on macOS. Download the unsigned .ipa from GitHub Releases (for AltStore / Sideloadly), or open the ios folder in Xcode on a Mac.',
    githubHosted: true,
  },
};

export function detectPlatform() {
  if (typeof navigator === 'undefined') return 'Windows';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  return 'Windows';
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0';

function extractVersion(name, fallback) {
  const match = String(name || '').match(/(\d+\.\d+\.\d+)/);
  return match ? match[1] : fallback;
}

function emptyPlatforms(version = APP_VERSION) {
  return {
    Windows: { available: false, fileName: `VeloxDesk-Setup-${version}.exe`, version },
    macOS: { available: false, fileName: `VeloxDesk-${version}.dmg`, version },
    Android: { available: false, fileName: `VeloxDesk-${version}.apk`, version },
    iOS: { available: false, fileName: `VeloxDesk-${version}.ipa`, version },
  };
}

function matchAssetToPlatform(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.exe') && !lower.includes('uninstaller') && !lower.includes('blockmap')) {
    return 'Windows';
  }
  if (lower.endsWith('.dmg')) return 'macOS';
  if (lower.endsWith('.apk') && !lower.includes('unsigned')) return 'Android';
  if (lower.endsWith('.ipa')) return 'iOS';
  return null;
}

async function fetchLocalManifest() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}downloads/manifest.json`, {
      cache: 'no-store',
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) return null;
    const data = await res.json();
    if (!data || !data.platforms) return null;
    const platforms = { ...data.platforms };
    for (const os of PLATFORM_ORDER) {
      if (platforms[os]) {
        platforms[os] = {
          ...platforms[os],
          version: platforms[os].version || extractVersion(platforms[os].fileName, data.version || APP_VERSION),
        };
      }
    }
    return { ...data, platforms, source: 'local' };
  } catch {
    return null;
  }
}

async function fetchGitHubManifest() {
  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const release = await res.json();
    const version = String(release.tag_name || APP_VERSION).replace(/^v/i, '');
    const platforms = emptyPlatforms(version);
    for (const asset of release.assets || []) {
      const platform = matchAssetToPlatform(asset.name);
      if (!platform || platforms[platform].available) continue;
      platforms[platform] = {
        available: true,
        fileName: asset.name,
        version: extractVersion(asset.name, version),
        url: asset.browser_download_url,
        size: asset.size,
        updatedAt: asset.updated_at,
        source: 'github',
      };
    }
    return {
      version,
      generatedAt: release.published_at || new Date().toISOString(),
      source: 'github',
      releaseUrl: release.html_url || GITHUB_RELEASES_URL,
      platforms,
    };
  } catch {
    return null;
  }
}

// Shared across components so manifests are fetched once per page load.
let manifestPromise = null;

async function loadCombinedManifest() {
  const local = await fetchLocalManifest();
  const hasAllLocal = local && PLATFORM_ORDER.every((os) => local.platforms?.[os]?.available);
  if (hasAllLocal) return local;

  const github = await fetchGitHubManifest();
  if (local && github) {
    // Prefer locally served files on localhost, fill missing OS (e.g. macOS/iOS) from GitHub Releases.
    const merged = { ...local.platforms };
    for (const os of PLATFORM_ORDER) {
      if (!merged[os]?.available && github.platforms?.[os]?.available) {
        merged[os] = github.platforms[os];
      }
    }
    return { ...local, platforms: merged, releaseUrl: github.releaseUrl };
  }
  if (local) return local;
  if (github) return github;

  return {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    source: 'none',
    releaseUrl: GITHUB_RELEASES_URL,
    platforms: emptyPlatforms(),
  };
}

function fetchManifest(force = false) {
  if (!manifestPromise || force) {
    manifestPromise = loadCombinedManifest().catch((err) => {
      manifestPromise = null;
      throw err;
    });
  }
  return manifestPromise;
}

export function useDownloadManifest() {
  const [state, setState] = useState({ loading: true, manifest: null, error: null });

  const load = useCallback((force = false) => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    fetchManifest(force)
      .then((manifest) => setState({ loading: false, manifest, error: null }))
      .catch((error) => setState({ loading: false, manifest: null, error }));
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  return { ...state, reload: () => load(true) };
}
