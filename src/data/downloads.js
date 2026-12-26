import { useCallback, useEffect, useState } from 'react';

export const GITHUB_RELEASES_URL = 'https://github.com/dcquijano/VeloxDesk/releases';
export const GITHUB_ACTIONS_URL = 'https://github.com/dcquijano/VeloxDesk/actions';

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
    buildNote: 'Run on Windows. Produces release\\VeloxDesk Setup <version>.exe.',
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
      'Apple only allows .dmg files to be built on macOS. You can run this command on a Mac, or run the "Build Installers" workflow in GitHub Actions to build and download the .dmg automatically (then copy it into release/ if hosting locally).',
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
      'Needs the Android SDK (Platform 37 + Build-Tools). Easiest: open the android folder in Android Studio once so it installs them, then run the command.',
  },
  iOS: {
    detail: 'iPhone & iPad (iOS 14+)',
    fileType: '.ipa package',
    role: 'Viewer with touch control',
    installSteps: [
      'iOS does not allow installing apps from a website link.',
      'Install through a TestFlight invite, or sideload the .ipa with AltStore or Sideloadly.',
      "Open VeloxDesk and enter your PC's LAN IP address and session PIN.",
    ],
    buildCommand: 'npm install && npm run ios:sync && npm run ios:open',
    buildNote:
      'iOS apps require Xcode on macOS. Push a release tag (or trigger "Build Installers" in GitHub Actions) to produce an unsigned VeloxDesk.ipa you can sideload via AltStore / Sideloadly, or open the ios folder in Xcode on a Mac to publish to TestFlight.',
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

// Shared across components so the manifest is fetched once per page load.
let manifestPromise = null;

function fetchManifest(force = false) {
  if (!manifestPromise || force) {
    manifestPromise = fetch(`${import.meta.env.BASE_URL}downloads/manifest.json`, {
      cache: 'no-store',
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .catch((err) => {
        manifestPromise = null; // allow retry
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
