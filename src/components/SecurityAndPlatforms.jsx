import React from 'react';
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
    title: '3-Second Connection',
    description:
      'Smart global routing and direct P2P tunneling connect your devices in seconds with ultra-low latency.',
  },
  {
    icon: Lock,
    title: '2048-bit RSA + AES',
    description:
      'Every session handshake uses 2048-bit RSA key exchange paired with end-to-end AES encryption.',
  },
  {
    icon: KeyRound,
    title: 'Unattended Access',
    description:
      'Access office PCs, home rigs, and headless servers 24/7 using secure device passwords and 2FA.',
  },
  {
    icon: Laptop,
    title: 'True Cross-Platform',
    description:
      'Control Windows and macOS seamlessly from desktop or Android and iOS mobile devices.',
  },
];

function PlatformCard({ name, entry, loading, onOpenDownload }) {
  const meta = PLATFORMS[name];
  const available = Boolean(entry?.available);

  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 shrink-0 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center text-white">
            <PlatformLogo platform={name} className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="text-base font-semibold text-white">{name}</div>
              {entry?.version && (
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-white/10 text-indigo-200">
                  v{entry.version}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-300">{meta.detail}</div>
          </div>
        </div>
        {available ? (
          <Download className="w-4 h-4 text-emerald-300 shrink-0 mt-1" />
        ) : (
          <Wrench className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
        )}
      </div>
      <div
        className={`mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
          available
            ? 'bg-emerald-400/15 text-emerald-300'
            : 'bg-white/10 text-slate-400'
        }`}
      >
        {loading
          ? 'Checking...'
          : available
          ? `Download ${meta.fileType.split(' ')[0]} · ${formatBytes(entry.size)}`
          : meta.githubHosted
          ? 'Via GitHub / Mac'
          : 'Build required'}
      </div>
    </>
  );

  const className =
    'block text-left rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-indigo-400/50 p-4 transition-all cursor-pointer';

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
  const { loading, manifest } = useDownloadManifest();

  return (
    <>
      <section id="security" className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Enterprise-Grade Security Without the Complexity
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600">
              Fast to set up for individuals, hardened for IT teams and creative studios.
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

      <section id="platforms" className="py-16 sm:py-20 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="p-[2px] rounded-3xl gradient-border-card shadow-xl shadow-indigo-100/70">
            <div className="rounded-[22px] bg-gradient-to-br from-slate-950 via-[#141736] to-slate-900 px-6 py-12 sm:px-12 sm:py-14 text-white grid lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-4">
                <h2 className="text-2xl sm:text-4xl font-bold tracking-tight">
                  Ready to Connect in 3 Seconds?
                </h2>
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed max-w-lg">
                  Download VeloxDesk across all your devices for free and start controlling your
                  remote computers with zero configuration.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenDownload(detectPlatform())}
                    className="inline-flex items-center gap-2 bg-[#f43e63] hover:bg-[#e12d52] text-white font-semibold px-6 py-3.5 rounded-lg shadow-lg shadow-rose-950/30 transition-all cursor-pointer"
                  >
                    Download Now
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 grid grid-cols-2 gap-3.5">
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
