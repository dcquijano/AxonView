'use strict';

const { app } = require('electron');

let autoUpdater = null;

class AppUpdater {
  constructor(emit) {
    this.emit = emit;
    this.configured = false;
  }

  init() {
    if (this.configured || !app.isPackaged) return;
    try {
      ({ autoUpdater } = require('electron-updater'));
    } catch {
      return;
    }
    if (!autoUpdater) return;
    this.configured = true;

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      this.emit({ status: 'checking', version: app.getVersion() });
    });

    autoUpdater.on('update-available', (info) => {
      this.emit({
        status: 'available',
        version: app.getVersion(),
        latestVersion: info?.version || '',
        releaseNotes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : '',
      });
    });

    autoUpdater.on('update-not-available', (info) => {
      const current = app.getVersion();
      const latest = info?.version || current;
      this.emit({
        status: 'not-available',
        version: current,
        latestVersion: latest,
        message: `You are on the latest version (installed: v${current}, latest on GitHub: v${latest}).`,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      this.emit({
        status: 'downloading',
        version: app.getVersion(),
        percent: Math.round(progress?.percent || 0),
        bytesPerSecond: progress?.bytesPerSecond || 0,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.emit({
        status: 'downloaded',
        version: app.getVersion(),
        latestVersion: info?.version || '',
        message: 'Update downloaded. Restart to install.',
      });
    });

    autoUpdater.on('error', (err) => {
      this.emit({
        status: 'error',
        version: app.getVersion(),
        message: err?.message || 'Unable to check for updates.',
      });
    });
  }

  getVersion() {
    return { version: app.getVersion(), isPackaged: app.isPackaged };
  }

  async check() {
    if (!app.isPackaged) {
      const payload = {
        status: 'dev',
        version: app.getVersion(),
        message: 'Auto-updates run in the installed Windows app (configured for GitHub Releases).',
      };
      this.emit(payload);
      return payload;
    }
    this.init();
    if (!autoUpdater) {
      const payload = {
        status: 'error',
        version: app.getVersion(),
        message: 'Updater module is unavailable.',
      };
      this.emit(payload);
      return payload;
    }
    try {
      await autoUpdater.checkForUpdates();
      return { ok: true };
    } catch (err) {
      const payload = {
        status: 'error',
        version: app.getVersion(),
        message: err?.message || 'Could not reach GitHub Releases.',
      };
      this.emit(payload);
      return payload;
    }
  }

  async download() {
    if (!app.isPackaged || !autoUpdater) return { ok: false };
    this.init();
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      this.emit({
        status: 'error',
        version: app.getVersion(),
        message: err?.message || 'Download failed.',
      });
      return { ok: false };
    }
  }

  install() {
    if (!app.isPackaged || !autoUpdater) return false;
    autoUpdater.quitAndInstall(false, true);
    return true;
  }
}

module.exports = { AppUpdater };
