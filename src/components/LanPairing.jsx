import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

export default function LanPairing({ api, info, setInfo, host, port, select, busy, local = false }) {
  const [message, setMessage] = useState('');
  async function run(action) {
    setMessage('');
    try {
      const result = await action();
      if (result?.info) setInfo(result.info);
      setMessage(result?.error || result?.message || '');
    } catch (error) {
      setMessage(error.message || 'Could not update the certificate.');
    }
  }
  const action = 'px-3 py-2 rounded-lg border border-slate-200 bg-white text-indigo-700 font-semibold disabled:opacity-50 hover:bg-indigo-50';
  if (local && info?.lanError) return <p role="alert" className="text-xs text-rose-700">{info.lanError}</p>;
  if (local && !info?.fingerprint) return null;
  return (
    <details className="text-xs text-slate-600 rounded-xl bg-white border border-slate-200 p-3">
      <summary className="cursor-pointer font-semibold text-slate-700">
        <ShieldCheck className="inline w-4 h-4 mr-1 text-indigo-600" />
        {local ? 'This PC’s LAN certificate' : 'Pair a PC or choose a trusted device'}
      </summary>
      {local ? (
        <div className="space-y-2 mt-3">
          <p>Export this public certificate for desktop pairing. Compare the SHA-256 fingerprint on both computers.</p>
          <code className="block break-all select-all">{info.fingerprint}</code>
          <button className={action} type="button" onClick={() => run(() => api.exportCertificate())}>
            Export public certificate
          </button>
        </div>
      ) : (
        <div className="space-y-3 mt-3">
          <p>Enter the host’s address and port above, then choose the certificate exported from that PC.
            Pairing still requires a PIN and any approval set by the host.</p>
          <button className={action} type="button" disabled={busy || !host.trim()}
            onClick={() => run(() => api.pairHost(host, port))}>Pair using certificate</button>
          {info?.trusted?.map(({ url, fingerprint }) => {
            const pc = new URL(url);
            return (
              <div key={url} className="flex flex-wrap items-center gap-2">
                <button className={action} type="button" disabled={busy} title={fingerprint}
                  onClick={() => select(pc.hostname, pc.port || '443')}>{pc.host}</button>
                <button type="button" className="text-rose-600 underline" disabled={busy}
                  onClick={() => run(() => api.forgetHost(url))}>Forget</button>
              </div>
            );
          })}
        </div>
      )}
      {message && <p role="status" className="pt-2 break-words">{message}</p>}
    </details>
  );
}
