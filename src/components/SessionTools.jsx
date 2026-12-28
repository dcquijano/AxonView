import React, { useEffect, useState, useRef } from 'react';
import { Clipboard, History } from 'lucide-react';

const HISTORY = 'veloxdesk.history.v1';

function readHistory() {
  try {
    const data = JSON.parse(localStorage.getItem(HISTORY));
    if (Array.isArray(data)) return data.filter(row => row && typeof row.name === 'string'
      && typeof row.direction === 'string' && Number.isFinite(row.time)).slice(0, 20);
  } catch { /* Local storage may be unavailable. */ }
  return [];
}

export function SessionHistory({ hostName, viewerName }) {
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
  return (
    <details className="rounded-xl bg-white border border-slate-200 p-4 text-xs text-slate-600">
      <summary className="cursor-pointer font-semibold">
        <History className="inline w-4 h-4 mr-1 text-indigo-600" /> Session history
      </summary>
      <div className="mt-3 flex gap-3 justify-between items-center">
        <label className="flex gap-2 items-center">
          <input type="checkbox" checked={enabled} onChange={e => {
            setEnabled(e.target.checked);
            if (!e.target.checked) setRows([]);
          }} />
          Keep up to 20 device names and connection times on this device. Turning this off clears the list.
        </label>
        {rows.length > 0 && <button type="button" className="text-rose-600 underline" onClick={() => setRows([])}>Clear</button>}
      </div>
      {storageError && <p role="alert">This device could not update saved history.</p>}
      <ul>{rows.map((row, i) => (
        <li key={i} className="flex flex-wrap gap-2 justify-between pt-3">
          <span className="break-all">{row.direction} {row.name}</span>
          <time>{new Date(row.time).toLocaleString()}</time>
        </li>
      ))}</ul>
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
