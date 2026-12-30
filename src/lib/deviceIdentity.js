import { Capacitor, registerPlugin } from '@capacitor/core';
import { fetchGitHubManifest } from '../data/downloads.js';
import { compareVersions } from './releaseAssets.js';

export const VeloxDevice = registerPlugin('VeloxDevice');

export async function requestLanAccess() {
  if (Capacitor.getPlatform() === 'android') await VeloxDevice.requestLanAccess();
}

export async function checkGitHubUpdate(currentVersion, platform = Capacitor.getPlatform()) {
  const version = currentVersion;
  try {
    const manifest = await fetchGitHubManifest({ recent: platform === 'android' || platform === 'ios' });
    if (!manifest) {
      return { status: 'error', version, message: 'No published release found on GitHub.' };
    }

    const installerPlatform = { android: 'Android', ios: 'iOS', darwin: 'macOS' }[platform];
    const entry = installerPlatform && manifest.platforms[installerPlatform];
    const availableVersion = installerPlatform
      ? (entry?.available ? entry.version : undefined)
      : manifest.version;
    if (availableVersion && compareVersions(availableVersion, version) > 0) {
      return {
        status: 'available',
        version,
        latestVersion: availableVersion,
        digest: entry?.digest,
        size: entry?.size,
        downloadUrl: entry?.url || '',
        fileName: entry?.fileName || '',
        releaseUrl: manifest.releaseUrl,
        message: installerPlatform
          ? `AxonView v${availableVersion} for ${installerPlatform} is available. You have v${version}.`
          : `AxonView v${availableVersion} is available. This web viewer is v${version}.`,
      };
    }

    const pending = installerPlatform && compareVersions(manifest.version, version) > 0;
    return {
      status: 'not-available',
      version,
      latestVersion: availableVersion,
      message: pending
        ? `The ${installerPlatform} installer for v${manifest.version} isn’t ready yet.`
        : `AxonView v${version} is up to date.`,
    };
  } catch (error) {
    return {
      status: 'error',
      version,
      message: error?.message || 'Unable to reach GitHub Releases. Check your internet connection.',
    };
  }
}
