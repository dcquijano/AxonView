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

export function createNativeFileSink(plugin) {
  return async ({ id, name, size }) => {
    const { token } = await plugin.downloadBegin({ id, name, size });
    if (!token) throw new Error('This phone could not prepare storage for the file.');
    let closed = false;
    return {
      write: (data) => plugin.downloadAppend({ token, data }),
      async close() {
        closed = true;
        const result = await plugin.downloadFinish({ token, name });
        return {
          uri: result?.uri || null,
          note: result?.location ? `Saved to ${result.location}` : 'Saved on this phone',
        };
      },
      abort() {
        if (closed) return;
        closed = true;
        plugin.downloadAbort({ token }).catch(() => {});
      },
    };
  };
}
