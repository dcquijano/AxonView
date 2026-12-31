// Phones save received files through the native VeloxDevice plugin. Each
// base64 chunk from the wire is appended directly to a temporary file, so the
// whole file is never held in WebView memory. Finishing publishes it to
// Downloads/AxonView on Android or Files > AxonView > Received on iOS.
export async function checkPhoneStorage(plugin, size) {
  if (!plugin?.checkStorage) return { ok: true };
  try {
    const result = await plugin.checkStorage({ size });
    if (result && result.ok === false) {
      return { ok: false, reason: result.reason || 'Not enough free storage on this phone.' };
    }
    return { ok: true, availableBytes: result?.availableBytes };
  } catch {
    return { ok: true };
  }
}

export function clearPhonePartials(plugin) {
  return plugin?.downloadClearPartials?.().catch(() => ({ count: 0 })) || Promise.resolve({ count: 0 });
}

export function createNativeFileSink(plugin) {
  return async ({ id, name, size, resumeKey }) => {
    const began = await plugin.downloadBegin({ id, name, size, resumeKey: resumeKey || '' });
    if (!began?.token) throw new Error('This phone could not prepare storage for the file.');
    const { token } = began;
    let closed = false;
    return {
      offset: Number.isSafeInteger(began.offset) && began.offset > 0 && began.offset < size ? began.offset : 0,
      write: (data) => plugin.downloadAppend({ token, data }),
      async close() {
        closed = true;
        const result = await plugin.downloadFinish({ token, name, resumeKey: resumeKey || '' });
        return {
          uri: result?.uri || null,
          note: result?.location ? `Saved to ${result.location}` : 'Saved on this phone',
        };
      },
      abort(keepPartial = false) {
        if (closed) return;
        closed = true;
        plugin.downloadAbort({ token, keepPartial: Boolean(keepPartial) }).catch(() => {});
      },
    };
  };
}
