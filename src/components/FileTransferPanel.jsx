import React, { useRef, useState } from 'react';
import {
  UploadCloud,
  ArrowUpFromLine,
  ArrowDownToLine,
  X,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
  FileUp,
  Clock,
} from 'lucide-react';
import { formatBytes } from '../data/downloads';

const STATUS_LABEL = {
  queued: 'Waiting',
  pending: 'Waiting for the other device',
  active: 'Transferring',
  done: 'Completed',
  error: 'Failed',
  rejected: 'Declined',
  cancelled: 'Cancelled',
};

function TransferRow({ t, isElectron, onCancel, onReveal }) {
  const isActive = t.status === 'queued' || t.status === 'pending' || t.status === 'active';
  const percent =
    t.size > 0 ? Math.min(100, Math.round((t.transferred / t.size) * 100)) : t.status === 'done' ? 100 : 0;
  const Icon = t.direction === 'send' ? ArrowUpFromLine : ArrowDownToLine;
  const failed = t.status === 'error' || t.status === 'rejected';
  const sending = t.direction === 'send';
  const directionLabel =
    t.status === 'done'
      ? sending
        ? 'Sent'
        : 'Received'
      : isActive
      ? sending
        ? 'Sending'
        : 'Receiving'
      : sending
      ? 'Not sent'
      : 'Not received';

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
      <div className="flex items-center gap-3">
        <div
          className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center ${
            t.direction === 'send' ? 'bg-indigo-50 text-indigo-600' : 'bg-emerald-50 text-emerald-600'
          }`}
        >
          <Icon className="w-4 h-4" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-800 truncate" title={t.name}>
              {t.name}
            </p>
            <span className="text-[11px] text-slate-500 shrink-0">
              {directionLabel}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {t.status === 'active' || t.status === 'done'
              ? `${formatBytes(t.transferred) || '0 B'} / ${formatBytes(t.size) || '0 B'}`
              : t.size > 0
              ? formatBytes(t.size)
              : ''}
          </p>
        </div>

        {isActive ? (
          <button
            type="button"
            onClick={() => onCancel(t)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            title="Cancel"
            aria-label={`Cancel ${t.name}`}
          >
            <X className="w-4 h-4" />
          </button>
        ) : t.status === 'done' ? (
          <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
        ) : (
          <AlertCircle className={`w-5 h-5 shrink-0 ${failed ? 'text-rose-500' : 'text-slate-400'}`} />
        )}
      </div>

      {isActive && (
        <div className="space-y-1">
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                t.status === 'active'
                  ? 'bg-gradient-to-r from-[#b855ff] via-[#6366f1] to-[#3b66ff]'
                  : 'bg-slate-300'
              }`}
              style={{ width: `${t.status === 'active' ? percent : 4}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              {t.status !== 'active' && <Clock className="w-3 h-3" />}
              {STATUS_LABEL[t.status]}
            </span>
            {t.status === 'active' && <span>{percent}%</span>}
          </div>
        </div>
      )}

      {!isActive && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className={failed ? 'text-rose-600' : t.status === 'done' ? 'text-emerald-600' : 'text-slate-500'}>
            {t.status === 'done'
              ? t.direction === 'send'
                ? 'Sent successfully'
                : isElectron
                ? 'Saved to your Downloads folder'
                : 'Saved to your downloads'
              : `${STATUS_LABEL[t.status]}${t.error ? `: ${t.error}` : ''}`}
          </span>
          {isElectron && t.status === 'done' && t.direction === 'receive' && t.path && (
            <button
              type="button"
              onClick={() => onReveal(t.path)}
              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Show in folder
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export default function FileTransferPanel({
  targets,
  activeTarget,
  onChangeTarget,
  targetLabel,
  transfers,
  onSendFiles,
  onBrowse,
  onCancel,
  onReveal,
  onOpenFolder,
  onClear,
  isElectron,
  receiveEnabled = true,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const enabled = Boolean(activeTarget);
  const hasFinished = transfers.some(
    (t) => !['queued', 'pending', 'active'].includes(t.status)
  );

  const openPicker = () => {
    if (!enabled) return;
    if (onBrowse) onBrowse();
    else inputRef.current?.click();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (!enabled) return;
    onSendFiles(e.dataTransfer.files);
  };

  return (
    <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FileUp className="w-4 h-4 text-indigo-600" />
            File Transfer
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {enabled
              ? `Send files to ${targetLabel || 'the other device'} — they're encrypted with the session and never touch the cloud.`
              : 'Connect to a PC (or have a viewer connect to this PC) to send files.'}
          </p>
        </div>

        {targets.length > 1 && (
          <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
            {targets.map((target) => (
              <button
                key={target.id}
                type="button"
                onClick={() => onChangeTarget(target.id)}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                  activeTarget === target.id
                    ? 'bg-white text-indigo-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {target.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (enabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={openPicker}
        role="button"
        tabIndex={enabled ? 0 : -1}
        aria-disabled={!enabled}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPicker();
          }
        }}
        className={`rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
          !enabled
            ? 'border-slate-200 bg-slate-50 cursor-not-allowed opacity-70'
            : dragging
            ? 'border-indigo-500 bg-indigo-50 cursor-copy'
            : 'border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/40 cursor-pointer'
        }`}
      >
        <UploadCloud className={`w-8 h-8 mx-auto ${dragging ? 'text-indigo-600' : 'text-slate-400'}`} />
        <p className="mt-2 text-sm font-semibold text-slate-800">
          {dragging ? 'Drop to send' : 'Drag & drop files here'}
        </p>
        <p className="text-xs text-slate-500 mt-0.5">
          or{' '}
          <span className={enabled ? 'text-indigo-600 font-semibold' : 'font-semibold'}>browse files</span>
          {' · '}up to 4 GB each
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) onSendFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {transfers.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Transfers
            </span>
            {hasFinished && (
              <button
                type="button"
                onClick={onClear}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Clear finished
              </button>
            )}
          </div>
          <ul className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {transfers.map((t) => (
              <TransferRow
                key={`${t.channel}-${t.id}`}
                t={t}
                isElectron={isElectron}
                onCancel={onCancel}
                onReveal={onReveal}
              />
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          {isElectron
            ? receiveEnabled
              ? 'Received files are saved to Downloads\\VeloxDesk Received.'
              : 'Receiving is turned off on this PC.'
            : 'Files sent from the PC are saved to your browser downloads.'}
        </span>
        {isElectron && (
          <button
            type="button"
            onClick={onOpenFolder}
            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open received folder
          </button>
        )}
      </div>
    </div>
  );
}
