import React from 'react';
import { ArrowRight, ShieldCheck, Zap, MonitorSmartphone, CheckCircle2 } from 'lucide-react';
import { detectPlatform } from '../data/downloads';
import { PreviewGallery } from './AppPreview';

export default function Hero({ onOpenDownload }) {
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-[#f8f9ff] via-white to-white py-10 sm:py-14 lg:py-16">
      {/* Subtle decorative glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[780px] h-[360px] rounded-full bg-gradient-to-r from-purple-200/40 via-indigo-200/40 to-blue-200/40 blur-3xl"
      />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-9 xl:gap-12 items-center">
        <div className="lg:col-span-5 min-w-0 space-y-4 sm:space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-50 border border-indigo-100 text-xs font-semibold text-indigo-700">
            <Zap className="w-3.5 h-3.5 text-indigo-600" />
            Remote desktop over the Internet or LAN
          </div>

          <h1 className="text-4xl sm:text-5xl xl:text-[54px] font-bold tracking-tight text-slate-900 leading-[1.1]">
            Your desktop,{' '}
            <span className="gradient-text-brand block">on any screen</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
            Control a Windows PC or view a Mac from your phone, browser or another computer.
            Share a full screen or just one app window.
          </p>

          <div className="flex flex-wrap items-center gap-3.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenDownload(detectPlatform())}
              className="inline-flex items-center gap-2 bg-[#f43e63] hover:bg-[#e12d52] text-white font-semibold px-4 sm:px-6 text-sm sm:text-base py-3.5 rounded-lg shadow-md shadow-rose-200/70 transition-all cursor-pointer"
            >
              Get VeloxDesk
              <ArrowRight className="w-4 h-4" />
            </button>

            <a
              href="#use-cases"
              className="inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-800 font-semibold px-4 sm:px-6 text-sm sm:text-base py-3.5 rounded-lg border border-slate-200 shadow-xs transition-all"
            >
              View guides
            </a>
          </div>

          <div className="sm:pt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-slate-500 font-medium">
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

        <div className="lg:col-span-7 min-w-0 w-full max-w-[720px] mx-auto">
          <PreviewGallery />
        </div>
      </div>
    </section>
  );
}
