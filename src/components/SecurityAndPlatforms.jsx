import React, { useEffect, useRef, useState } from 'react';
import { Lock, Zap, KeyRound, Laptop, ArrowRight, Download, Wrench } from 'lucide-react';
import {
  PLATFORMS,
  PLATFORM_ORDER,
  detectPlatform,
  formatBytes,
  useDownloadManifest,
} from '../data/downloads';
import { PlatformLogo } from './PlatformLogos';

const HIGHLIGHTS = [
  {
    icon: Zap,
    title: 'Internet ID',
    description:
      'Enter the host’s nine-digit ID and session PIN to connect across networks. Some networks need a TURN relay.',
  },
  {
    icon: Lock,
    title: 'Local connections',
    description:
      'LAN connections use secure WebSockets (WSS). The viewer must trust the host certificate for the address you enter.',
  },
  {
    icon: KeyRound,
    title: 'Host approval',
    description:
      'By default, the host accepts or declines each request after the viewer enters the PIN. Unanswered requests expire.',
  },
  {
    icon: Laptop,
    title: 'Screen sharing',
    description:
      'Allow remote control on a shared Windows display. Mac screens and individual app windows are view only.',
  },
];

function PlatformCard({ name, entry, loading, onOpenDownload }) {
  const meta = PLATFORMS[name];
  const available = Boolean(entry?.available);

  const body = (
    <>
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center text-white">
            <PlatformLogo platform={name} className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <div className="text-base font-semibold text-white">{name}</div>
              {available && entry.version && (
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-white/10 text-indigo-200">
                  v{entry.version}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-300 break-words">{meta.detail}</div>
          </div>
        </div>
        {available ? (
          <Download className="w-4 h-4 text-emerald-300 shrink-0 mt-1" />
        ) : (
          <Wrench className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
        )}
      </div>
      <div
        className={`mt-3 inline-flex max-w-full flex-wrap items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full break-words ${
          available
            ? 'bg-emerald-400/15 text-emerald-300'
            : 'bg-white/10 text-slate-400'
        }`}
      >
        {loading
          ? 'Checking...'
          : available
          ? `Download ${meta.fileType.split(' ')[0]} · ${formatBytes(entry.size)}`
          : 'Check availability'}
      </div>
    </>
  );

  const className =
    'block w-full min-w-0 max-w-full overflow-hidden text-left rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-indigo-400/50 p-3.5 sm:p-4 transition-all cursor-pointer';

  // Ready installers download straight from the card; missing ones open build instructions.
  return available ? (
    <a href={entry.url} download={entry.fileName} className={className}>
      {body}
    </a>
  ) : (
    <button type="button" onClick={() => onOpenDownload(name)} className={className}>
      {body}
    </button>
  );
}

export default function SecurityAndPlatforms({ onOpenDownload }) {
  const platforms = useRef(null);
  const [nearDownloads, setNearDownloads] = useState(() => typeof IntersectionObserver === 'undefined');
  const { loading, manifest } = useDownloadManifest(nearDownloads);

  // The installer dialog still loads immediately when opened from anywhere.
  useEffect(() => {
    if (nearDownloads) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setNearDownloads(true);
    }, { rootMargin: '600px' });
    observer.observe(platforms.current);
    return () => observer.disconnect();
  }, [nearDownloads]);

  return (
    <>
      <section id="security" className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Choose who can see your screen
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600">
              Choose a display or app window on the host and share the PIN with your viewer.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-200/90 bg-white p-6 hover:border-indigo-200 hover:shadow-md hover:shadow-indigo-50 transition-all"
                >
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-100 flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5 text-indigo-600" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section ref={platforms} id="platforms" className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="p-[2px] rounded-3xl gradient-border-card shadow-xl shadow-indigo-100/70">
            <div className="rounded-[22px] bg-gradient-to-br from-slate-950 via-[#141736] to-slate-900 px-4 py-8 sm:px-12 sm:py-14 text-white grid lg:grid-cols-12 gap-6 sm:gap-8 items-center">
              <div className="lg:col-span-6 min-w-0 space-y-4">
                <h2 className="text-2xl sm:text-4xl font-bold tracking-tight">
                  Get VeloxDesk for your device
                </h2>
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed max-w-lg">
                  Install the desktop app on the computer you want to share.
                  Join from another computer, a browser or a mobile app.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenDownload(detectPlatform())}
                    className="inline-flex items-center gap-2 bg-[#f43e63] hover:bg-[#e12d52] text-white font-semibold px-6 py-3.5 rounded-lg shadow-lg shadow-rose-950/30 transition-all cursor-pointer"
                  >
                    Find an installer
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {PLATFORM_ORDER.map((name) => (
                  <PlatformCard
                    key={name}
                    name={name}
                    entry={manifest?.platforms?.[name]}
                    loading={loading}
                    onOpenDownload={onOpenDownload}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
