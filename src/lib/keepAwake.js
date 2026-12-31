// Keep the viewer's screen on during an active session. Native apps use the
// platform flag (Android FLAG_KEEP_SCREEN_ON / iOS idle timer). Browsers and
// Electron use the Screen Wake Lock API and re-acquire it after tab switches.
export function createKeepAwake({ native = null, nav = globalThis.navigator, doc = globalThis.document } = {}) {
  let wanted = false;
  let sentinel = null;
  let nativeActive = false;

  async function requestWebLock() {
    if (!nav?.wakeLock?.request || sentinel || doc?.visibilityState === 'hidden') return Boolean(sentinel);
    try {
      sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => { sentinel = null; });
      if (!wanted) await release();
      return true;
    } catch {
      sentinel = null;
      return false;
    }
  }

  async function release() {
    const current = sentinel;
    sentinel = null;
    try { await current?.release(); } catch { /* Already released */ }
  }

  function onVisibility() {
    if (wanted && doc?.visibilityState === 'visible') requestWebLock();
  }

  async function set(enabled) {
    wanted = Boolean(enabled);
    if (native) {
      try {
        await native.setKeepAwake({ enabled: wanted });
        nativeActive = wanted;
        return { ok: true, method: 'native' };
      } catch {
        nativeActive = false;
        // Fall through to the web API.
      }
    }
    if (wanted) {
      doc?.addEventListener?.('visibilitychange', onVisibility);
      const ok = await requestWebLock();
      return { ok, method: ok ? 'wake-lock' : 'unsupported' };
    }
    doc?.removeEventListener?.('visibilitychange', onVisibility);
    await release();
    return { ok: true, method: 'released' };
  }

  return {
    set,
    get active() { return nativeActive || Boolean(sentinel); },
    supported: Boolean(native || nav?.wakeLock?.request),
  };
}
