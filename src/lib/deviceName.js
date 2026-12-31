// Name shown to the host (approval prompt, chat and session history) for a
// phone or tablet viewer. iPhones and iPads must never appear as Android.
export function nativeDeviceName(platform, nav = globalThis.navigator) {
  if (platform === 'android') return 'Android Phone';
  if (platform !== 'ios') return 'Mobile Device';
  const ua = String(nav?.userAgent || '');
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1);
  return iPad ? 'iPad' : 'iPhone';
}
