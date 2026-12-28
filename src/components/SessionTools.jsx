import React, { useEffect, useState, useRef } from 'react';
import { Clipboard, History, X } from 'lucide-react';

const HISTORY = 'veloxdesk.history.v1';

function readHistory() {
  try {
    const data = JSON.parse(localStorage.getItem(HISTORY));
    if (Array.isArray(data)) return data.filter(row => row && typeof row.name === 'string'
      && typeof row.direction === 'string' && Number.isFinite(row.time)).slice(0, 20);
  } catch { /* Local storage may be unavailable. */ }
  return [];
}

export function ToolModal({ open, title, icon: Icon, onClose, maxWidth = 'max-w-lg', children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  const headingId = `tool-modal-${String(title || 'dialog').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} max-h-[88vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-1.5 shrink-0 bg-gradient-to-r from-[#b855ff] via-[#6366f1] to-[#3b66ff]" />
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100">
          <h3 id={headingId} className="text-base font-bold text-slate-900 flex items-center gap-2">
            {Icon && <Icon className="w-4 h-4 text-indigo-600 shrink-0" />}
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label={`Close ${title}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export function useSessionHistory({ hostName, viewerName }) {
  const [rows, setRows] = useState(readHistory);
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(HISTORY) !== null; } catch { return false; }
  });
  const [storageError, setStorageError] = useState(false);
  const previous = useRef({});
  useEffect(() => {
    const additions = [];
    for (const [direction, name] of [['Shared with', viewerName], ['Viewed', hostName]]) {
      if (enabled && name && previous.current[direction] !== name) {
        additions.push({ direction, name: String(name).slice(0, 80), time: Date.now() });
      }
      previous.current[direction] = name;
    }
    if (additions.length) setRows(old => [...additions, ...old].slice(0, 20));
  }, [hostName, viewerName, enabled]);
  useEffect(() => {
    try {
      if (enabled) localStorage.setItem(HISTORY, JSON.stringify(rows));
      else localStorage.removeItem(HISTORY);
      setStorageError(false);
    } catch { setStorageError(true); }
  }, [rows, enabled]);

  return {
    rows,
    enabled,
    storageError,
    setEnabled: (next) => {
      setEnabled(next);
      if (!next) setRows([]);
    },
    clear: () => setRows([]),
  };
}

export function SessionHistoryContent({ history }) {
  const { rows, enabled, storageError, setEnabled, clear } = history;
  return (
    <div className="text-xs text-slate-600 space-y-4">
      <div className="flex flex-wrap gap-3 justify-between items-start rounded-xl bg-slate-50 border border-slate-200 p-3.5">
        <label className="flex gap-2.5 items-start cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <span>
            Keep up to 20 device names and connection times on this device. Turning this off clears the list.
          </span>
        </label>
        {rows.length > 0 && (
          <button
            type="button"
            className="text-rose-600 hover:text-rose-800 font-semibold underline cursor-pointer shrink-0"
            onClick={clear}
          >
            Clear
          </button>
        )}
      </div>
      {storageError && (
        <p role="alert" className="text-rose-600 font-medium">
          This device could not update saved history.
        </p>
      )}
      {rows.length === 0 ? (
        <div className="py-10 text-center text-slate-500 space-y-1.5">
          <History className="w-7 h-7 mx-auto text-slate-400" />
          <p className="font-medium">
            {enabled ? 'No sessions recorded yet.' : 'Session history is turned off.'}
          </p>
          <p className="text-[11px]">
            No PINs, clipboard text, or chat messages are ever stored here.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 px-3.5">
          {rows.map((row, i) => (
            <li key={`${row.time}-${i}`} className="flex flex-wrap gap-2 justify-between py-3">
              <span className="font-medium text-slate-800 break-all">
                {row.direction} {row.name}
              </span>
              <time className="text-slate-500 shrink-0">{new Date(row.time).toLocaleString()}</time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SessionHistory({ hostName, viewerName }) {
  const history = useSessionHistory({ hostName, viewerName });
  return (
    <details className="rounded-xl bg-white border border-slate-200 p-4 text-xs text-slate-600">
      <summary className="cursor-pointer font-semibold">
        <History className="inline w-4 h-4 mr-1 text-indigo-600" /> Session history
      </summary>
      <div className="mt-3">
        <SessionHistoryContent history={history} />
      </div>
    </details>
  );
}

// Each direction needs an explicit gesture. Never poll the system clipboard.
export function ClipboardTools({ name, send, offer, clear }) {
  const [message, setMessage] = useState('');
  async function sendClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || text.length > 8192) return setMessage('Copy between 1 and 8,192 characters first.');
      setMessage(send(text) ? 'Text sent. The recipient can choose to copy it.' : 'Session changed. Text was not sent.');
    } catch { setMessage('Clipboard unavailable. Check clipboard permissions.'); }
  }
  async function receive() {
    try {
      await navigator.clipboard.writeText(offer.text);
      setMessage('Copied to this device.');
      clear();
    } catch { setMessage('Could not copy. Check clipboard permissions.'); }
  }
  return (
    <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 space-y-2">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <span className="break-all"><Clipboard className="inline w-4 h-4 mr-1 text-indigo-600" /> Clipboard · {name}</span>
        <button type="button" className="text-indigo-700 font-semibold" onClick={sendClipboard}>Send clipboard text</button>
      </div>
      {offer && <div className="space-y-2">
        <p>Incoming text from {name}</p>
        <pre className="whitespace-pre-wrap break-all max-h-20 overflow-auto bg-slate-100 p-2 rounded">{offer.text}</pre>
        <button type="button" className="text-indigo-700 font-semibold mr-4" onClick={receive}>Copy to this device</button>
        <button type="button" onClick={clear}>Dismiss</button>
      </div>}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
