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
// Supports text (up to 8,192 chars) and PNG screenshots/images (up to 600 KiB).
const MAX_CLIPBOARD_IMAGE_BYTES = 600 * 1024;

export function ClipboardTools({ name, send, sendImage, offer, imageOffer, clear, clearImage, disabled = false }) {
  const [message, setMessage] = useState('');
  async function sendClipboard() {
    if (disabled) return setMessage('Clipboard sharing is turned off by the host.');
    try {
      const text = await navigator.clipboard.readText();
      if (!text || text.length > 8192) return setMessage('Copy between 1 and 8,192 characters first.');
      setMessage(send(text) ? 'Text sent. The recipient can choose to copy it.' : 'Session changed. Text was not sent.');
    } catch { setMessage('Clipboard unavailable. Check clipboard permissions.'); }
  }
  async function sendClipboardImage() {
    if (disabled || !sendImage) return setMessage('Clipboard image sharing is unavailable.');
    try {
      const desktop = typeof window !== 'undefined' ? window.veloxDesktop : null;
      if (desktop?.readClipboardImage) {
        const res = await desktop.readClipboardImage();
        if (res?.error) return setMessage(res.error);
        if (typeof res?.dataUrl === 'string' && res.dataUrl.startsWith('data:image/png;base64,')) {
          setMessage(sendImage(res.dataUrl) ? 'Image sent. The recipient can copy or save it.' : 'Session changed. Image was not sent.');
          return;
        }
      }
      if (!navigator.clipboard?.read) return setMessage('This browser does not support reading images from clipboard.');
      const items = await navigator.clipboard.read();
      const imgItem = items.find((item) => item.types.includes('image/png'));
      if (!imgItem) return setMessage('Copy a PNG screenshot/image to your clipboard first.');
      const blob = await imgItem.getType('image/png');
      if (blob.size > MAX_CLIPBOARD_IMAGE_BYTES) {
        return setMessage('Screenshot exceeds 600 KiB. Send larger images via File Transfer.');
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        if (!dataUrl.startsWith('data:image/png;base64,')) return setMessage('Unsupported image format.');
        setMessage(sendImage(dataUrl) ? 'Image sent. The recipient can copy or save it.' : 'Session changed. Image was not sent.');
      };
      reader.readAsDataURL(blob);
    } catch { setMessage('Clipboard image unavailable. Check clipboard permissions.'); }
  }
  async function receive() {
    try {
      await navigator.clipboard.writeText(offer.text);
      setMessage('Copied to this device.');
      clear();
    } catch { setMessage('Could not copy. Check clipboard permissions.'); }
  }
  async function receiveImage() {
    try {
      const desktop = typeof window !== 'undefined' ? window.veloxDesktop : null;
      if (desktop?.writeClipboardImage) {
        const res = await desktop.writeClipboardImage(imageOffer.dataUrl);
        if (res?.ok) {
          setMessage('Screenshot copied to clipboard.');
          clearImage?.();
          return;
        }
        if (res?.error) {
          setMessage(res.error);
          return;
        }
      }
      const blob = await (await fetch(imageOffer.dataUrl)).blob();
      if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setMessage('Screenshot copied to clipboard.');
        clearImage?.();
      } else {
        setMessage('Use Save PNG below on this browser.');
      }
    } catch { setMessage('Could not copy image. Use Save PNG instead.'); }
  }
  function saveImage() {
    const a = document.createElement('a');
    a.href = imageOffer.dataUrl;
    a.download = `axonview-clipboard-${Date.now()}.png`;
    a.click();
    clearImage?.();
  }
  return (
    <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 space-y-2">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <span className="break-all"><Clipboard className="inline w-4 h-4 mr-1 text-indigo-600" /> Clipboard · {name}</span>
        {disabled ? (
          <span className="text-slate-500">Disabled by host</span>
        ) : (
          <div className="flex items-center gap-3">
            <button type="button" className="text-indigo-700 font-semibold cursor-pointer" onClick={sendClipboard}>Send text</button>
            {sendImage && (
              <button type="button" className="text-indigo-700 font-semibold cursor-pointer" onClick={sendClipboardImage}>Send image</button>
            )}
          </div>
        )}
      </div>
      {offer && <div className="space-y-2">
        <p>Incoming text from {name}</p>
        <pre className="whitespace-pre-wrap break-all max-h-20 overflow-auto bg-slate-100 p-2 rounded">{offer.text}</pre>
        <button type="button" className="text-indigo-700 font-semibold mr-4 cursor-pointer" onClick={receive}>Copy to this device</button>
        <button type="button" onClick={clear} className="cursor-pointer">Dismiss</button>
      </div>}
      {imageOffer && <div className="space-y-2">
        <p>Incoming image from {name}</p>
        <img src={imageOffer.dataUrl} alt="Incoming clipboard screenshot" className="max-h-32 rounded border border-slate-200" />
        <div className="flex items-center gap-4">
          <button type="button" className="text-indigo-700 font-semibold cursor-pointer" onClick={receiveImage}>Copy image</button>
          <button type="button" className="text-indigo-700 font-semibold cursor-pointer" onClick={saveImage}>Save PNG</button>
          <button type="button" onClick={clearImage} className="cursor-pointer">Dismiss</button>
        </div>
      </div>}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
