import React, { useState } from 'react';
import { ArrowRight, ShieldCheck, Zap, MonitorSmartphone, CheckCircle2 } from 'lucide-react';
import { detectPlatform } from '../data/downloads';

const PREVIEW_MODES = [
  {
    id: 'desktop',
    label: 'Desktop',
    device: 'Mac host',
    source: 'App window',
    mode: 'LAN',
    access: 'Trusted certificate',
    input: 'View only',
  },
  {
    id: 'mobile',
    label: 'Phone',
    device: 'Windows host',
    source: 'Full display',
    mode: 'Internet',
    access: '9-digit ID',
    input: 'Touch control',
  },
];

export default function Hero({ onOpenDownload }) {
  const [previewMode, setPreviewMode] = useState('desktop');
  const activePreview = PREVIEW_MODES.find((m) => m.id === previewMode) || PREVIEW_MODES[0];

  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-[#f8f9ff] via-white to-white pt-14 pb-20 sm:pt-20 sm:pb-24">
      {/* Subtle decorative glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[780px] h-[360px] rounded-full bg-gradient-to-r from-purple-200/40 via-indigo-200/40 to-blue-200/40 blur-3xl"
      />

      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-12 items-center">
        {/* Left copy */}
        <div className="lg:col-span-6 space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-50 border border-indigo-100 text-xs font-semibold text-indigo-700">
            <Zap className="w-3.5 h-3.5 text-indigo-600" />
            Remote desktop over the Internet or LAN
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-[1.12]">
            Reach your desktop{' '}
            <span className="gradient-text-brand">from another screen</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
            Control a shared Windows display or view a Mac from your phone, browser or
            another computer. Share a single app window when that’s all someone needs to see.
          </p>

          <div className="flex flex-wrap items-center gap-3.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenDownload(detectPlatform())}
              className="inline-flex items-center gap-2 bg-[#f43e63] hover:bg-[#e12d52] text-white font-semibold px-6 py-3.5 rounded-lg shadow-md shadow-rose-200/70 transition-all cursor-pointer"
            >
              Get VeloxDesk
              <ArrowRight className="w-4 h-4" />
            </button>

            <a
              href="#use-cases"
              className="inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-800 font-semibold px-6 py-3.5 rounded-lg border border-slate-200 shadow-xs transition-all"
            >
              Explore Use Cases
            </a>
          </div>

          <div className="pt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-slate-500 font-medium">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-indigo-500" />
              Session chat
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-indigo-500" />
              Host approval
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MonitorSmartphone className="w-4 h-4 text-indigo-500" />
              Windows · macOS · Android · iOS
            </span>
          </div>
        </div>

        {/* Right interactive session preview */}
        <div className="lg:col-span-6">
          <div className="p-[3px] rounded-2xl gradient-border-card shadow-xl shadow-indigo-100/70">
            <div className="bg-slate-950 rounded-[13px] overflow-hidden text-white">
              {/* Top session bar */}
              <div className="flex items-center justify-between px-4 py-3 bg-slate-900/90 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-xs font-medium text-slate-200 truncate">
                    {activePreview.device}
                  </span>
                </div>

                <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-lg text-[11px]">
                  {PREVIEW_MODES.map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setPreviewMode(mode.id)}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                        previewMode === mode.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Real live remote desktop session preview */}
              <div className="p-4 sm:p-5 bg-gradient-to-br from-slate-900 via-[#151936] to-slate-950 space-y-3.5">
                <div className="relative overflow-hidden rounded-xl border border-indigo-400/25 bg-slate-950 shadow-inner">
                  <img
                    src="./images/live-session-preview.jpg"
                    alt="VeloxDesk live remote desktop session streaming a Windows PC"
                    className="w-full h-auto aspect-[16/10] object-cover object-top block"
                    loading="eager"
                  />
                  <span className="absolute top-2.5 right-2.5 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-950/80 border border-emerald-400/40 text-emerald-300 backdrop-blur-xs">
                    Live · {activePreview.mode}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2 bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-indigo-300 font-semibold">
                        {activePreview.source}
                      </p>
                      <p className="text-xs font-semibold text-white mt-0.5">
                        {activePreview.input}
                      </p>
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono shrink-0">
                      {activePreview.mode}
                    </span>
                  </div>

                  <div className="bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-purple-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white leading-tight truncate">
                        {activePreview.access}
                      </p>
                      <span className="text-[10px] text-emerald-400 font-medium">
                        Session PIN
                      </span>
                    </div>
                  </div>
                </div>

                {/* Session capabilities */}
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                  <span>Adaptive video</span>
                  <span>Up to <strong className="text-white">1080p at 30 fps</strong></span>
                  <span className="text-indigo-300 font-medium">WebRTC</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
