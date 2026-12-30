import React, { useState } from 'react';
import SiteDialog from './SiteDialog';
import {
  X,
  CheckCircle2,
  Download,
  ShieldCheck,
  AlertTriangle,
  Copy,
  Check,
  RefreshCw,
  Wrench,
  ExternalLink,
} from 'lucide-react';
import {
  PLATFORMS,
  PLATFORM_ORDER,
  GITHUB_RELEASES_URL,
  GITHUB_ACTIONS_URL,
  detectPlatform,
  formatBytes,
  useDownloadManifest,
} from '../data/downloads';
import { PlatformLogo } from './PlatformLogos';
import { altStoreLink } from '../lib/releaseAssets';

export function LearnMoreModal({ useCase, onClose, onDownload }) {
  return (
    <SiteDialog label={useCase.label} onDismiss={onClose}>
      <div className="max-h-[90dvh] rounded-2xl bg-white border border-slate-200 overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
            {useCase.label}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <img src={useCase.image} alt="" loading="lazy" decoding="async" className="w-full h-36 sm:h-48 object-cover" />
        <div className="p-5 sm:p-6 space-y-4">
          <h3 className="text-xl font-bold text-slate-900">{useCase.title}</h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            {useCase.learnMoreDetails.summary}
          </p>

          <div className="bg-[#eff3ff] rounded-xl p-4 space-y-2.5">
            {useCase.learnMoreDetails.highlights.map((highlight) => (
              <div key={highlight} className="flex items-start gap-2.5 text-sm text-slate-700">
                <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <span>{highlight}</span>
              </div>
            ))}
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onDownload(detectPlatform());
              }}
              className="inline-flex items-center gap-2 bg-[#f43e63] hover:bg-[#e12d52] text-white text-sm font-semibold px-5 py-2.5 rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Try {useCase.label}
            </button>
          </div>
        </div>
      </div>
    </SiteDialog>
  );
}

export function DownloadModal({ platform, onClose }) {
  const [selectedPlatform, setSelectedPlatform] = useState(platform);
  const [copyStatus, setCopyStatus] = useState('');
  const { loading, manifest, error, reload } = useDownloadManifest();

  const meta = PLATFORMS[selectedPlatform] || PLATFORMS.Windows;
  const entry = manifest?.platforms?.[selectedPlatform];
  const available = Boolean(entry?.available);
  const version = available && entry.version;
  const altStore = selectedPlatform === 'iOS' && altStoreLink(version, entry?.url);

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(meta.buildCommand);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Select the command and copy it manually.');
    }
  };

  return (
    <SiteDialog label="Download AxonView" onDismiss={onClose}>
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">Download AxonView</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close download modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto">
          {/* Platform tabs with availability dots */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-100 p-1 rounded-xl">
            {PLATFORM_ORDER.map((os) => {
              const isReady = Boolean(manifest?.platforms?.[os]?.available);
              return (
                <button
                  key={os}
                  type="button"
                  aria-pressed={selectedPlatform === os}
                  onClick={() => {
                    setSelectedPlatform(os);
                    setCopyStatus('');
                  }}
                  className={`relative inline-flex min-w-0 items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selectedPlatform === os
                      ? 'bg-white text-indigo-600 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PlatformLogo platform={os} className="w-3.5 h-3.5 text-slate-900 shrink-0" />
                  {os}
                  <span
                    title={isReady ? 'Ready to download' : loading ? 'Checking availability' : 'Installer unavailable'}
                    className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${isReady ? 'bg-emerald-500' : 'bg-slate-300'}`}
                  />
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#eff3ff] p-4 flex gap-3.5">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-white border border-indigo-100 flex items-center justify-center text-slate-900">
              <PlatformLogo platform={selectedPlatform} className="w-7 h-7" />
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">
                {version && `v${version} · `}{meta.fileType}
              </div>
              {available ? (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                  Ready
                </span>
              ) : (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">
                  {loading ? 'Checking…' : 'Unavailable'}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600">{meta.detail}</div>
            <div className="text-xs text-slate-600">{meta.role}</div>
            {available && (
              <div className="text-xs text-slate-600">
                <span className="font-mono break-all">{entry.fileName}</span> · {formatBytes(entry.size)}
              </div>
            )}
            </div>
          </div>

          {!loading && manifest?.source === 'none' && !error && (
            <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3.5 text-xs text-indigo-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">No stable release found.</p>
                <p>Check GitHub Releases for updates or use the build instructions below.</p>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p>Could not check for installers right now. Try refreshing or open GitHub Releases below.</p>
            </div>
          )}

          {available ? (
            <>
              {altStore && (
                <a href={altStore} className="w-full inline-flex items-center justify-center gap-2 bg-indigo-600 text-white font-semibold px-3 py-3 rounded-lg">
                  <ExternalLink className="w-4 h-4" /> Open in AltStore Classic
                </a>
              )}
              <a
                href={entry.url}
                download={entry.fileName}
                className="w-full inline-flex items-center justify-center gap-2 bg-[#f43e63] hover:bg-[#e12d52] text-white font-semibold px-3 py-3 rounded-lg shadow-sm transition-all"
              >
                <Download className="w-4 h-4" />
                Download for {selectedPlatform}
                <span className="hidden sm:inline">({formatBytes(entry.size)})</span>
              </a>

              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  How to install
                </div>
                <ol className="space-y-1.5 text-xs text-slate-700 list-decimal pl-4">
                  {meta.installSteps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled
                className="w-full inline-flex items-center justify-center gap-2 bg-slate-200 text-slate-500 font-semibold py-3 rounded-lg cursor-not-allowed"
              >
                <Download className="w-4 h-4" />
                {loading ? 'Checking installers...' : `${selectedPlatform} installer unavailable`}
              </button>

              {!loading && (
                <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <Wrench className="w-4 h-4 text-indigo-600" />
                    Get or build the {selectedPlatform} installer
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{meta.buildNote}</p>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <a
                      href={manifest?.releaseUrl || GITHUB_RELEASES_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      GitHub Releases
                    </a>
                    <a
                      href={GITHUB_ACTIONS_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-3.5 py-2 rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      GitHub Actions Builds
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 rounded-lg bg-slate-900 text-slate-100 text-xs px-3 py-2 font-mono overflow-x-auto whitespace-nowrap">
                      {meta.buildCommand}
                    </code>
                    <button
                      type="button"
                      onClick={copyCommand}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                      title="Copy command"
                    >
                      {copyStatus === 'Copied' ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <p role="status" className="text-xs text-slate-700 empty:hidden">{copyStatus}</p>
                  <p className="text-[11px] text-slate-500">
                    Run this command in the AxonView project folder after installing the build tools.
                  </p>
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-indigo-500" />
              Share your PIN only with someone you trust.
            </span>
            <button
              type="button"
              onClick={reload}
              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </div>
    </SiteDialog>
  );
}
