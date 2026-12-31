// Lightweight English / Filipino localization for the AxonView workspace.
export const LANGUAGES = {
  en: 'English',
  fil: 'Filipino',
};

const STRINGS = {
  en: {
    remotePc: 'Remote PC',
    screenSharing: 'Screen sharing',
    savedComputers: 'Saved computers',
    fileTransfer: 'File transfer',
    chat: 'Chat',
    history: 'History',
    security: 'Security',
    settings: 'Session settings',
    setupGuide: 'Setup guide',
    collapse: 'Collapse',
    connectToPc: 'Connect to a PC',
    internetId: 'Internet ID',
    lanIp: 'LAN IP',
    sessionPin: 'Session PIN',
    twoFactorCode: '2FA code (optional)',
    connect: 'Connect',
    cancel: 'Cancel',
    endSession: 'End session',
    permissions: 'Permissions',
    fullControl: 'Full control',
    allowFiles: 'Allow incoming files',
    allowClipboard: 'Allow clipboard sharing',
    requireApproval: 'Require connection approval',
    shareAudio: 'Share PC audio',
    allowAnnotations: 'Allow screen annotations',
    allow60Fps: 'Allow 60 FPS capture',
    voiceOn: 'Voice on',
    voiceOff: 'Voice off',
    record: 'Record',
    stopRec: 'Stop REC',
    pip: 'PiP',
    language: 'Language',
  },
  fil: {
    remotePc: 'Remote na PC',
    screenSharing: 'Pagbabahagi ng screen',
    savedComputers: 'Mga naka-save na PC',
    fileTransfer: 'Magpadala ng file',
    chat: 'Usapan',
    history: 'Kasaysayan',
    security: 'Seguridad',
    settings: 'Mga setting',
    setupGuide: 'Gabay',
    collapse: 'Itago',
    connectToPc: 'Kumonekta sa PC',
    internetId: 'Internet ID',
    lanIp: 'LAN IP',
    sessionPin: 'Session PIN',
    twoFactorCode: '2FA code (opsyonal)',
    connect: 'Kumonekta',
    cancel: 'Kanselahin',
    endSession: 'Tapusin',
    permissions: 'Mga pahintulot',
    fullControl: 'Buong kontrol',
    allowFiles: 'Payagan ang mga file',
    allowClipboard: 'Payagan ang clipboard',
    requireApproval: 'Kailangan ng pahintulot',
    shareAudio: 'Ibahagi ang tunog ng PC',
    allowAnnotations: 'Payagan ang pagguhit',
    allow60Fps: 'Payagan ang 60 FPS',
    voiceOn: 'Naka-on ang boses',
    voiceOff: 'Boses',
    record: 'I-record',
    stopRec: 'Itigil ang REC',
    pip: 'PiP',
    language: 'Wika',
  },
};

export function normalizeLang(lang) {
  return STRINGS[lang] ? lang : 'en';
}

export function t(lang, key) {
  const dict = STRINGS[normalizeLang(lang)];
  return dict[key] || STRINGS.en[key] || key;
}
