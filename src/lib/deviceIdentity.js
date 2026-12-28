import { Capacitor, registerPlugin } from '@capacitor/core';
import { fetchGitHubManifest } from '../data/downloads.js';
import { compareVersions } from './releaseAssets.js';

const VeloxDevice = registerPlugin('VeloxDevice');

export async function requestLanAccess() {
  if (Capacitor.getPlatform() === 'android') await VeloxDevice.requestLanAccess();
}

export async function checkGitHubUpdate(currentVersion, platform = Capacitor.getPlatform()) {
  const version = currentVersion;
  try {
    const manifest = await fetchGitHubManifest();
    if (!manifest) {
      return { status: 'error', version, message: 'No published release found on GitHub.' };
    }

    const mobile = { android: 'Android', ios: 'iOS' }[platform];
    const entry = mobile && manifest.platforms[mobile];
    const availableVersion = mobile ? entry?.version : manifest.version;
    if ((!mobile || entry?.available) && compareVersions(availableVersion, version) > 0) {
      return {
        status: 'available',
        version,
        latestVersion: availableVersion,
        downloadUrl: entry?.url || '',
        fileName: entry?.fileName || '',
        releaseUrl: manifest.releaseUrl,
        message: mobile
          ? `VeloxDesk v${availableVersion} for ${mobile} is available. Installed version is v${version}.`
          : `VeloxDesk v${availableVersion} is available. This web viewer is v${version}.`,
      };
    }

    const pending = mobile && compareVersions(manifest.version, version) > 0;
    return {
      status: 'not-available',
      version,
      latestVersion: entry?.available ? entry.version : mobile ? undefined : manifest.version,
      message: pending
        ? `No ${mobile} installer is available for v${manifest.version} yet. Check again later.`
        : `VeloxDesk v${version} is up to date.`,
    };
  } catch (error) {
    return {
      status: 'error',
      version,
      message: error?.message || 'Unable to reach GitHub Releases. Check your internet connection.',
    };
  }
}
