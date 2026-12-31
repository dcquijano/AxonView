import React, { useEffect, useState } from 'react';
import { Download, KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import { ToolModal } from './SessionTools';

const PIN_TTL_OPTIONS = [
  ['never', 'Never (locked until regenerated)'],
  ['15m', '15 minutes'],
  ['1h', '1 hour'],
  ['24h', '24 hours'],
  ['after-session', 'After each session'],
];

function QrPreview({ text }) {
  const [qr, setQr] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!text) return undefined;
    import('qrcode-generator').then(({ default: qrcode }) => {
      if (cancelled) return;
      const code = qrcode(0, 'M');
      code.addData(text);
      code.make();
      const count = code.getModuleCount();
      let d = '';
      for (let r = 0; r < count; r += 1) {
        for (let c = 0; c < count; c += 1) if (code.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
      }
      setQr({ count, d });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [text]);
  if (!qr) return null;
  return (
    <div className="vd-qr-code" style={{ width: 180 }}>
      <svg viewBox={`-3 -3 ${qr.count + 6} ${qr.count + 6}`} shapeRendering="crispEdges">
        <rect x="-3" y="-3" width={qr.count + 6} height={qr.count + 6} fill="#fff" />
        <path d={qr.d} fill="#0b1120" />
      </svg>
    </div>
  );
}

export default function SecurityModal({ open, onClose, api, info, setInfo }) {
  const [tab, setTab] = useState('security');
  const [pinTtl, setPinTtl] = useState(info?.pinTtl || 'never');
  const [totpEnabled, setTotpEnabled] = useState(Boolean(info?.totpEnabled));
  const [backupRemaining, setBackupRemaining] = useState(0);
  const [setup, setSetup] = useState(null); // { secret, uri }
  const [confirmCode, setConfirmCode] = useState('');
  const [backupCodes, setBackupCodes] = useState([]);
  const [status, setStatus] = useState('');
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (!open || !api) return;
    setStatus('');
    api.getSecuritySettings?.().then((res) => {
      if (!res) return;
      setPinTtl(res.pinTtl || 'never');
      setTotpEnabled(Boolean(res.totpEnabled));
      setBackupRemaining(Number(res.backupRemaining) || 0);
    }).catch(() => {});
    api.getActivityLog?.().then((rows) => {
      if (Array.isArray(rows)) setLogs(rows);
    }).catch(() => {});
  }, [open, api]);

  const changePinTtl = async (value) => {
    setPinTtl(value);
    const updated = await api.setPinTtl?.(value);
    if (updated) setInfo(updated);
    setStatus(`PIN expiration updated to ${PIN_TTL_OPTIONS.find(([k]) => k === value)?.[1] || value}.`);
  };

  const begin2FA = async () => {
    setStatus('');
    setBackupCodes([]);
    const res = await api.totpBeginSetup?.();
    if (res?.secret && res?.uri) setSetup(res);
    else setStatus(res?.error || 'Could not start 2FA setup.');
  };

  const enable2FA = async (e) => {
    e.preventDefault();
    const res = await api.totpEnable?.(confirmCode);
    if (res?.ok) {
      setTotpEnabled(true);
      setBackupCodes(res.backupCodes || []);
      setBackupRemaining((res.backupCodes || []).length);
      setSetup(null);
      setConfirmCode('');
      setStatus('Two-factor authentication is now enabled. Save your backup codes safely.');
      if (res.info) setInfo(res.info);
    } else {
      setStatus(res?.error || 'Invalid 6-digit code. Check your authenticator app clock.');
    }
  };

  const disable2FA = async () => {
    const res = await api.totpDisable?.();
    if (res?.ok) {
      setTotpEnabled(false);
      setBackupCodes([]);
      setBackupRemaining(0);
      setSetup(null);
      setStatus('Two-factor authentication disabled.');
      if (res.info) setInfo(res.info);
    } else {
      setStatus(res?.error || 'Could not disable 2FA.');
    }
  };

  const exportLogs = () => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `axonview-activity-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const clearLogs = async () => {
    await api.clearActivityLog?.();
    setLogs([]);
  };

  const filteredLogs = filter
    ? logs.filter((row) =>
      `${row.event} ${row.detail} ${row.peer} ${row.transport}`.toLowerCase().includes(filter.toLowerCase()))
    : logs;

  return (
    <ToolModal open={open} title="Security & Activity Logs" icon={ShieldCheck} onClose={onClose} maxWidth="max-w-xl">
      <div className="space-y-4">
        <div className="vd-segment" role="tablist" aria-label="Security tabs">
          <button type="button" role="tab" aria-selected={tab === 'security'} aria-pressed={tab === 'security'}
            onClick={() => setTab('security')}>PIN &amp; 2FA</button>
          <button type="button" role="tab" aria-selected={tab === 'logs'} aria-pressed={tab === 'logs'}
            onClick={() => {
              setTab('logs');
              api.getActivityLog?.().then((rows) => { if (Array.isArray(rows)) setLogs(rows); }).catch(() => {});
            }}>Activity Log ({logs.length})</button>
        </div>

        {status && <div className="vd-notice" role="status">{status}</div>}

        {tab === 'security' ? (
          <div className="vd-settings">
            <section>
              <h4><KeyRound /> Temporary PIN expiration</h4>
              <label className="vd-field">
                <select value={pinTtl} onChange={(e) => changePinTtl(e.target.value)}
                  className="w-full bg-transparent text-sm py-1" aria-label="PIN expiration">
                  {PIN_TTL_OPTIONS.map(([id, label]) => (
                    <option key={id} value={id}>{label}</option>
                  ))}
                </select>
              </label>
              <p className="vd-tip">
                {pinTtl === 'never'
                  ? 'Your Session PIN stays locked until you click Regenerate PIN.'
                  : 'AxonView automatically rotates your PIN when the timer expires or after a session ends.'}
              </p>
            </section>

            <section>
              <h4><ShieldCheck /> Two-factor authentication (TOTP)</h4>
              {totpEnabled ? (
                <div className="space-y-3">
                  <p className="text-sm text-emerald-700 font-semibold">
                    2FA is active · {backupRemaining} unused backup codes remaining.
                  </p>
                  {backupCodes.length > 0 && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2">
                      <p className="text-xs font-semibold text-amber-800">
                        Store these single-use backup codes somewhere safe (shown once):
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-slate-900">
                        {backupCodes.map((c) => <code key={c} className="bg-white rounded px-2 py-1 border border-amber-200">{c}</code>)}
                      </div>
                    </div>
                  )}
                  <button type="button" className="vd-link text-rose-600" onClick={disable2FA}>
                    Disable 2FA
                  </button>
                </div>
              ) : setup ? (
                <form onSubmit={enable2FA} className="space-y-3">
                  <p className="vd-tip">Scan with Google Authenticator, Authy, 1Password, or Bitwarden:</p>
                  <div className="flex flex-col items-center gap-2">
                    <QrPreview text={setup.uri} />
                    <code className="text-xs font-mono bg-slate-100 px-2.5 py-1 rounded break-all">{setup.secret}</code>
                  </div>
                  <div className="flex gap-2">
                    <input type="text" inputMode="numeric" maxLength={6} value={confirmCode}
                      onChange={(e) => setConfirmCode(e.target.value)} placeholder="6-digit code"
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" required />
                    <button type="submit" className="vd-cta vd-small">Verify &amp; Enable</button>
                  </div>
                  <button type="button" className="vd-link" onClick={() => setSetup(null)}>Cancel</button>
                </form>
              ) : (
                <div className="space-y-2">
                  <p className="vd-tip">
                    Require a 6-digit authenticator app code (or backup code) in addition to your Session PIN for both LAN and Internet connections.
                  </p>
                  <button type="button" className="vd-cta vd-small" onClick={begin2FA}>Set up 2FA</button>
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter events…" className="flex-1 min-w-[140px] rounded-lg border border-slate-200 px-3 py-1.5 text-xs" />
              <button type="button" className="vd-link text-xs" disabled={!logs.length} onClick={exportLogs}>
                <Download className="w-3.5 h-3.5" /> Export JSON
              </button>
              <button type="button" className="vd-link text-xs text-rose-600" disabled={!logs.length} onClick={clearLogs}>
                <Trash2 className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
            {filteredLogs.length === 0 ? (
              <p className="vd-tip">No activity recorded yet.</p>
            ) : (
              <ul className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {filteredLogs.map((row) => (
                  <li key={row.id} className="rounded-lg border border-slate-200 p-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{row.event}</span>
                      <span className="text-[11px] text-slate-500 font-mono">
                        {new Date(row.at).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-slate-600 break-words">
                      {row.detail}{row.peer ? ` · ${row.peer}` : ''}{row.transport ? ` (${row.transport})` : ''}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </ToolModal>
  );
}
