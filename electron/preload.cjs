const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, data) => callback(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('veloxDesktop', {
  isElectron: true,
  platform: process.platform,

  // Host & Network APIs
  reserveInternet: (id) => ipcRenderer.invoke('rd:reserve-internet', id),
  releaseInternet: (id) => ipcRenderer.send('rd:release-internet', id),
  exportCertificate: () => ipcRenderer.invoke('rd:export-cert'),
  pairHost: (host, port) => ipcRenderer.invoke('rd:pair-host', host, port),
  forgetHost: (url) => ipcRenderer.invoke('rd:forget-host', url),
  getInfo: () => ipcRenderer.invoke('rd:get-info'),
  loadTurnConfig: () => ipcRenderer.invoke('rd:load-turn-config'),
  saveTurnConfig: (cfg) => ipcRenderer.invoke('rd:save-turn-config', cfg),
  clearTurnConfig: () => ipcRenderer.invoke('rd:clear-turn-config'),
  notify: (title, body) => ipcRenderer.send('rd:notify', title, body),
  regeneratePin: () => ipcRenderer.invoke('rd:regenerate-pin'),
  setPinTtl: (ttl) => ipcRenderer.invoke('rd:set-pin-ttl', ttl),
  setClipboard: (enabled) => ipcRenderer.invoke('rd:set-clipboard', enabled),
  readClipboardImage: () => ipcRenderer.invoke('rd:clipboard-read-image'),
  writeClipboardImage: (dataUrl) => ipcRenderer.invoke('rd:clipboard-write-image', dataUrl),
  getSecuritySettings: () => ipcRenderer.invoke('rd:get-security-settings'),
  totpBeginSetup: () => ipcRenderer.invoke('rd:totp-begin-setup'),
  totpEnable: (code) => ipcRenderer.invoke('rd:totp-enable', code),
  totpDisable: () => ipcRenderer.invoke('rd:totp-disable'),
  verifyTotp: (code) => ipcRenderer.invoke('rd:verify-totp', code),
  getActivityLog: () => ipcRenderer.invoke('rd:get-activity-log'),
  clearActivityLog: () => ipcRenderer.invoke('rd:clear-activity-log'),
  logActivity: (entry) => ipcRenderer.invoke('rd:log-activity', entry),
  setRemoteControl: (enabled) => ipcRenderer.invoke('rd:set-control', enabled),
  setRequireApproval: (enabled) => ipcRenderer.invoke('rd:set-require-approval', enabled),
  respondToRequest: (requestId, accepted) =>
    ipcRenderer.invoke('rd:respond-request', requestId, accepted),
  startHost: (port) => ipcRenderer.invoke('rd:start-host', port),
  stopHost: () => ipcRenderer.invoke('rd:stop-host'),
  disconnectViewer: () => ipcRenderer.invoke('rd:disconnect-viewer'),
  getSources: (includeWindows = true) => ipcRenderer.invoke('rd:get-sources', includeWindows),
  setActiveBounds: (bounds) => ipcRenderer.send('rd:set-active-bounds', bounds),
  flashWindow: (active) => ipcRenderer.send('rd:flash-window', Boolean(active)),
  hostSendSignal: (msg) => ipcRenderer.send('rd:host-send-signal', msg),
  injectInput: (evt) => ipcRenderer.send('rd:inject-input', evt),
  annotate: (shape) => ipcRenderer.send('rd:annotate', shape),
  clearAnnotations: () => ipcRenderer.send('rd:annotate-clear'),

  // File transfer (channel: 'host' = a viewer connected to this PC, 'viewer' = the PC I'm viewing)
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  setFileTransfer: (enabled) => ipcRenderer.invoke('rd:set-file-transfer', enabled),
  pickAndSendFiles: (channel) => ipcRenderer.invoke('rd:file-pick-send', channel),
  sendFilePaths: (channel, paths) => ipcRenderer.invoke('rd:file-send-paths', channel, paths),
  acceptFile: (channel, id) => ipcRenderer.invoke('rd:file-accept', channel, id),
  declineFile: (channel, id) => ipcRenderer.invoke('rd:file-decline', channel, id),
  resumeFile: (channel, id) => ipcRenderer.invoke('rd:file-resume', channel, id),
  cancelFile: (channel, id) => ipcRenderer.invoke('rd:file-cancel', channel, id),
  clearPartials: () => ipcRenderer.invoke('rd:file-clear-partials'),
  openReceivedFolder: () => ipcRenderer.invoke('rd:file-open-folder'),
  revealFile: (filePath) => ipcRenderer.invoke('rd:file-reveal', filePath),
  openDownloadsFolder: () => ipcRenderer.invoke('rd:file-open-downloads'),
  revealDownload: (fileName) => ipcRenderer.invoke('rd:file-reveal-download', fileName),
  onFileEvent: (cb) => subscribe('rd:file-event', cb),

  // Session chat (channel: 'host' | 'viewer')
  sendChatMessage: (channel, text) => ipcRenderer.invoke('rd:chat-send', channel, text),
  onChatEvent: (cb) => subscribe('rd:chat-event', cb),

  // Host events
  onHostState: (cb) => subscribe('rd:host-state', cb),
  onHostIncomingRequest: (cb) => subscribe('rd:host-incoming-request', cb),
  onHostIncomingCancelled: (cb) => subscribe('rd:host-incoming-cancelled', cb),
  onHostViewerJoined: (cb) => subscribe('rd:host-viewer-joined', cb),
  onHostViewerLeft: (cb) => subscribe('rd:host-viewer-left', cb),
  onHostSignal: (cb) => subscribe('rd:host-signal', cb),

  // Viewer APIs
  connectHost: (params) => ipcRenderer.invoke('rd:connect-host', params),
  disconnectHost: () => ipcRenderer.invoke('rd:disconnect-host'),
  viewerSendSignal: (msg) => ipcRenderer.send('rd:viewer-send-signal', msg),

  // Viewer events
  onViewerStatus: (cb) => subscribe('rd:viewer-status', cb),
  onViewerSignal: (cb) => subscribe('rd:viewer-signal', cb),
  onViewerClosed: (cb) => subscribe('rd:viewer-closed', cb),

  // Auto-updater APIs
  getVersion: () => ipcRenderer.invoke('updater:get-version'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdaterStatus: (cb) => subscribe('updater:status', cb),
});
