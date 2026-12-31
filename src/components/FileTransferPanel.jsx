import React, { useEffect, useRef, useState } from 'react';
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
import { MAX_RECEIVE_BYTES } from '../lib/webFileTransfer';

const STATUS_LABEL = {
  queued: 'Waiting',
  pending: 'Waiting for the other device',
  'awaiting-approval': 'Waiting for your approval',
  active: 'Transferring',
  saving: 'Saving to this phone',
  done: 'Completed',
  error: 'Failed',
  rejected: 'Declined',
  cancelled: 'Cancelled',
};

function TransferRow({ t, isElectron, onAccept, onDecline, onResume, onCancel, onReveal, onOpenDownloads, onOpenNative }) {
  const awaiting = t.status === 'awaiting-approval';
  const isActive = t.status === 'queued' || t.status === 'pending' || t.status === 'active' || t.status === 'saving';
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

        {awaiting ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onDecline?.(t)}
              className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={() => onAccept?.(t)}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Accept
            </button>
          </div>
        ) : isActive ? (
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

      {awaiting && (
        <div className="text-[11px] text-indigo-600 font-medium">
          {t.resumeOffset > 0
            ? `Resume offer from ${formatBytes(t.resumeOffset) || '0 B'} · Accept only if you expect this file.`
            : 'Incoming file offer · Accept only if you expect this file.'}
        </div>
      )}

      {!isActive && !awaiting && (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className={failed ? 'text-rose-600' : t.status === 'done' ? 'text-emerald-600' : 'text-slate-500'}>
            {t.status === 'done'
              ? t.direction === 'send'
                ? 'Sent successfully'
                : t.path
                ? 'Saved to AxonView Received'
                : t.note
                ? t.note
                : 'Download requested. Check your downloads.'
              : `${STATUS_LABEL[t.status]}${t.error ? `: ${t.error}` : ''}`}
          </span>
          {failed && t.direction === 'send' && t.canResume && onResume && (
            <button
              type="button"
              onClick={() => onResume(t)}
              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer shrink-0"
            >
              Resume
            </button>
          )}
          {onOpenNative && t.status === 'done' && t.direction === 'receive' && t.uri && (
            <button
              type="button"
              onClick={() => onOpenNative(t)}
              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Open
            </button>
          )}
          {isElectron && t.status === 'done' && t.direction === 'receive' && (t.path || onOpenDownloads) && (
            <button
              type="button"
              onClick={() => (t.path ? onReveal(t.path) : onOpenDownloads(t.name))}
              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer shrink-0"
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
  onAccept,
  onDecline,
  onResume,
  onCancel,
  onClearPartials,
  onReveal,
  onOpenFolder,
  onOpenDownloads,
  onOpenNative,
  onClear,
  isElectron,
  isNativeMobile,
  route,
  receiveEnabled = true,
  inModal = false,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  useEffect(() => {
    setSelectionError('');
  }, [activeTarget, targetLabel, route.sendLimit, route.internet]);
  const enabled = Boolean(activeTarget && route.sendLimit);
  const limitLabel = route.sendLimit === MAX_RECEIVE_BYTES ? '512 MiB' : '4 GiB';
  const receivesOnDisk = isElectron && activeTarget && !route.internet;
  const receiveHint = isNativeMobile
    ? 'Incoming files up to 512 MiB are saved to Downloads/AxonView on Android or Files › AxonView on iPhone.'
    : !receiveEnabled
    ? 'Receiving is turned off on this PC.'
    : !activeTarget && isElectron
    ? 'Receive up to 4 GiB per file on LAN or 512 MiB over the Internet.'
    : receivesOnDisk
    ? 'Receive up to 4 GiB per file in Downloads\\AxonView Received.'
    : 'Incoming files up to 512 MiB open as downloads.';
  const hasFinished = transfers.some(
    (t) => !t.canResume && !['queued', 'pending', 'awaiting-approval', 'active', 'saving'].includes(t.status)
  );

  const sendSelection = (files) => {
    if (!enabled || !files?.length) return;
    const oversized = Array.from(files).find((file) => file.size > route.sendLimit);
    if (oversized) {
      setSelectionError(`${oversized.name} exceeds the ${limitLabel} limit. No files were sent.`);
      return;
    }
    setSelectionError('');
    onSendFiles(files);
  };

  const openPicker = () => {
    if (!enabled) return;
    if (onBrowse) onBrowse();
    else inputRef.current?.click();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    sendSelection(e.dataTransfer.files);
  };

  return (
    <div className={inModal ? 'space-y-4' : 'rounded-2xl bg-white border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {!inModal && (
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileUp className="w-4 h-4 text-indigo-600" />
              File Transfer
            </h2>
          )}
          <p className={`text-xs text-slate-500 ${inModal ? '' : 'mt-0.5'}`}>
            {!activeTarget
              ? 'Connect to another device to send files.'
              : enabled
              ? `Send files to ${targetLabel || 'the other device'}.`
              : `${targetLabel || 'The other device'} cannot receive files in this session.`}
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
          {!enabled ? 'Sending unavailable' : dragging ? 'Drop to send' : isNativeMobile ? 'Choose files' : 'Drag & drop files here'}
        </p>
        {enabled && (
          <p className="text-xs text-slate-500 mt-0.5">
            {!isNativeMobile && <>or <span className="text-indigo-600 font-semibold">browse files</span> · </>}
            {route.unknownViewer && !route.internet
              ? 'Desktop up to 4 GiB · Browser and phone up to 512 MiB'
              : `Up to ${limitLabel} per file`}
            {route.unknownViewer && ' · Older phone apps can only send files'}
          </p>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        disabled={!enabled}
        className="hidden"
        onChange={(e) => {
          sendSelection(e.target.files);
          e.target.value = '';
        }}
      />
      {enabled && selectionError && (
        <p role="alert" className="text-xs text-rose-600 break-all">{selectionError}</p>
      )}

      {onClearPartials && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClearPartials}
            className="text-[11px] font-medium text-slate-500 hover:text-rose-600 cursor-pointer"
          >
            Discard saved partial files
          </button>
        </div>
      )}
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
                onAccept={onAccept}
                onDecline={onDecline}
                onResume={onResume}
                onCancel={onCancel}
                onReveal={onReveal}
                onOpenDownloads={onOpenDownloads}
                onOpenNative={onOpenNative}
              />
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>{receiveHint}</span>
        {isElectron && (receivesOnDisk ? (
          <button
            type="button"
            onClick={onOpenFolder}
            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open received folder
          </button>
        ) : onOpenDownloads ? (
          <button
            type="button"
            onClick={() => onOpenDownloads('')}
            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open Downloads folder
          </button>
        ) : null)}
      </div>
    </div>
  );
}
