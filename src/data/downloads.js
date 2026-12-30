import { useCallback, useEffect, useState } from 'react';
import { compareVersions, identifyInstaller } from '../lib/releaseAssets.js';

export const GITHUB_REPO = 'dcquijano/AxonView';
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
export const GITHUB_ACTIONS_URL = `https://github.com/${GITHUB_REPO}/actions`;
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=100`;

export const PLATFORM_ORDER = ['Windows', 'macOS', 'Android', 'iOS'];

export const PLATFORMS = {
  Windows: {
    detail: 'Windows 10 / 11 (64-bit)',
    fileType: '.exe installer',
    role: 'Host + viewer (full remote control)',
    installSteps: [
      'Verify the installer source before running setup. Current Windows builds are unsigned.',
      'Share the Internet ID and PIN only with the viewer you expect. Approve the session on the PC.',
      'LAN requires a TLS certificate trusted by the viewing device.',
    ],
    buildCommand: 'npm.cmd run electron:build',
    buildNote: 'Run on Windows to produce release\\AxonView-Setup-<version>.exe, or download from GitHub Releases.',
    githubHosted: true,
  },
  macOS: {
    detail: 'Apple Silicon & Intel',
    fileType: '.dmg disk image',
    role: 'Viewer + screen sharing',
    installSteps: [
      'Current macOS builds are not notarized. Verify the source before installing.',
      'Open the .dmg and drag AxonView into Applications.',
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
      'Verify the installer source. If an earlier debug installation blocks the upgrade, back up any app data before removing it.',
      'Enter your computer’s Internet ID and session PIN. Approve the connection on your computer.',
      'For LAN, allow local network access and use a TLS certificate trusted by this device.',
    ],
    buildCommand: 'npm.cmd run android:build',
    buildNote:
      'Local release builds require Android SDK 37, JDK 21 and signing credentials. See the README for setup.',
    githubHosted: true,
  },
  iOS: {
    detail: 'iPhone & iPad (iOS 16+)',
    fileType: '.ipa package',
    role: 'Viewer with touch control',
    installSteps: [
      'iOS does not allow installing apps directly from a website link.',
      'Use Open in AltStore Classic to sign and install directly, or sideload the unsigned IPA with Sideloadly.',
      'Enter your computer’s Internet ID and session PIN. Approve the connection on your computer.',
      'For LAN, allow local network access and use a TLS certificate trusted by this device.',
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
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'iOS';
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
    Windows: { available: false, fileName: `AxonView-Setup-${version}.exe`, version },
    macOS: { available: false, fileName: `AxonView-${version}.dmg`, version },
    Android: { available: false, fileName: `AxonView-${version}.apk`, version },
    iOS: { available: false, fileName: `AxonView-${version}.ipa`, version },
  };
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

// Desktop and mobile assets arrive separately. Pick the newest ready installer
// for each platform independently, including older builds during a rollout.
export function selectReleaseManifest(releases) {
  const stable = releases
    .filter((r) => !r.draft && !r.prerelease && /^v?\d+\.\d+\.\d+$/i.test(r.tag_name))
    .map((r) => ({ ...r, version: r.tag_name.replace(/^v/i, '') }))
    .sort((a, b) => compareVersions(b.version, a.version));
  if (!stable.length) return null;

  const latest = stable[0];
  const platforms = emptyPlatforms(latest.version);
  for (const release of stable) {
    for (const asset of release.assets || []) {
      const installer = identifyInstaller(asset.name);
      if (!installer || installer.version !== release.version) continue;
      const { platform, version } = installer;
      if (platforms[platform].available || asset.state !== 'uploaded' || !asset.size) continue;
      if (!asset.browser_download_url?.startsWith(`${GITHUB_RELEASES_URL}/download/${release.tag_name}/`)) continue;
      platforms[platform] = {
        available: true,
        fileName: asset.name,
        version,
        url: asset.browser_download_url,
        size: asset.size,
        digest: asset.digest,
        updatedAt: asset.updated_at,
        source: 'github',
      };
    }
  }
  return {
    version: latest.version,
    generatedAt: latest.published_at,
    source: 'github',
    releaseUrl: latest.html_url || GITHUB_RELEASES_URL,
    platforms,
  };
}

export async function fetchGitHubManifest({ recent = false } = {}) {
  const res = await fetch(recent ? GITHUB_RELEASES_API.replace('per_page=100', 'per_page=5') : GITHUB_RELEASES_API, {
    signal: globalThis.AbortSignal?.timeout?.(15000),
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Could not check GitHub Releases (HTTP ${res.status}).`);
  return selectReleaseManifest(await res.json());
}

// Shared across components so manifests are fetched once per page load.
let manifestPromise = null;

async function loadCombinedManifest() {
  const local = await fetchLocalManifest();
  const hasAllLocal = local && PLATFORM_ORDER.every((os) => local.platforms?.[os]?.available);
  if (hasAllLocal) return local;

  const github = await fetchGitHubManifest().catch((error) => {
    if (!local) throw error;
    return null;
  });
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
    version: APP_VERSION,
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

export function useDownloadManifest(enabled = true) {
  const [state, setState] = useState({ loading: true, manifest: null, error: null });

  const load = useCallback((force = false) => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    fetchManifest(force)
      .then((manifest) => setState({ loading: false, manifest, error: null }))
      .catch((error) => setState({ loading: false, manifest: null, error }));
  }, []);

  useEffect(() => {
    if (enabled) load(false);
  }, [enabled, load]);

  return { ...state, reload: () => load(true) };
}
