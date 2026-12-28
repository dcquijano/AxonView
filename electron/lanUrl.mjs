// The same validation runs in the browser and Electron before opening a socket.
export function lanUrl(host, port = 47890) {
  const name = String(host ?? '').trim().toLowerCase();
  const value = String(port);
  if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error('Enter a port between 1 and 65535.');
  }
  const validName = name.length <= 253 && name.split('.').every(
    part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)
  );
  if (validName) {
    try {
      const url = new URL('wss://' + name + ':' + value);
      if (url.hostname === name) return url.href;
    } catch { /* Reject invalid or ambiguous IPv4 addresses. */ }
  }
  throw new Error('Enter the PC’s IPv4 address or DNS name without a port or path.');
}
