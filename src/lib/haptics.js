// Short haptic taps confirm phone clicks. Native apps use the platform engine
// (Android haptic feedback / iOS UIImpactFeedbackGenerator). Browsers that
// support it fall back to navigator.vibrate.
const PATTERN = { light: 8, medium: 14, heavy: 24 };

export function createHaptics({ native = null, nav = globalThis.navigator, now = () => Date.now() } = {}) {
  let last = -Infinity;
  let nativeWorks = Boolean(native);
  function vibrate(style) {
    try { nav?.vibrate?.(PATTERN[style] || PATTERN.light); } catch { /* Unsupported */ }
  }
  return {
    supported: Boolean(native || nav?.vibrate),
    tap(style = 'light') {
      const t = now();
      if (t - last < 40) return false;
      last = t;
      if (nativeWorks) {
        Promise.resolve(native.haptic({ style })).catch(() => {
          nativeWorks = false;
          vibrate(style);
        });
      } else {
        vibrate(style);
      }
      return true;
    },
  };
}
