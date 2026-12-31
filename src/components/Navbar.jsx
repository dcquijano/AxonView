import React, { useEffect, useState } from 'react';
import { Menu, X, Download, Monitor, Sun, Moon, SunMoon } from 'lucide-react';
import { APP_VERSION, detectPlatform } from '../data/downloads';

export function ThemePicker() {
  const [choice, setChoice] = useState(() =>
    typeof document === 'undefined' ? 'system' : document.documentElement.dataset.themeChoice || 'system'
  );
  const Icon = choice === 'system' ? SunMoon : choice === 'light' ? Sun : Moon;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.themeChoice = choice;
    // OLED is the dark theme with true-black surfaces for phone screens.
    if (choice === 'oled') root.dataset.oled = 'true';
    else delete root.dataset.oled;
    if (choice !== 'system') {
      root.dataset.theme = choice === 'oled' ? 'dark' : choice;
      return;
    }
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const sync = () => { root.dataset.theme = media?.matches ? 'dark' : 'light'; };
    sync();
    media?.addEventListener('change', sync);
    return () => media?.removeEventListener('change', sync);
  }, [choice]);

  const changeTheme = (event) => {
    const next = event.target.value;
    setChoice(next);
    try {
      localStorage.setItem('veloxdesk.theme', next);
    } catch {
      // The current session can still use the selection when storage is unavailable.
    }
  };

  return (
    <label className="vd-theme relative inline-flex shrink-0 items-center text-slate-700" title="Color theme">
      <Icon aria-hidden="true" className="pointer-events-none absolute left-2 w-4 h-4" />
      <select
        aria-label="Color theme"
        value={choice}
        onChange={changeTheme}
        className="h-10 cursor-pointer rounded-lg border border-slate-200 bg-white pl-7 pr-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="oled">Dark (OLED black)</option>
      </select>
    </label>
  );
}

export default function Navbar({ activeView, onChangeView, onOpenDownload, isApp = false }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { label: 'Use Cases', href: '#use-cases' },
    { label: 'Specifications', href: '#comparison' },
    { label: 'Security', href: '#security' },
    { label: 'Platforms', href: '#platforms' },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-white/90 backdrop-blur-md border-b border-slate-100">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-1 sm:gap-3">
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            onChangeView('remote');
          }}
          className="flex items-center gap-2.5 group shrink-0"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#b855ff] via-[#6366f1] to-[#3b66ff] flex items-center justify-center shadow-sm group-hover:shadow-indigo-200 transition-shadow">
            <svg viewBox="0 0 24 24" className="w-5 h-5 text-white" fill="none">
              <rect x="3" y="4" width="18" height="12" rx="2" stroke="currentColor" strokeWidth="2" />
              <path d="M8 20H16M12 16V20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <path d="M10 8.5L15 11L12.5 11.8L11.7 14L10 8.5Z" fill="currentColor" />
            </svg>
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900">
            Axon<span className="gradient-text-brand">View</span>
          </span>
          <span className="hidden min-[390px]:inline text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200/80">
            v{APP_VERSION}
          </span>
        </a>

        {/* Mode Switcher: Remote Session vs Product Overview (website only) */}
        {!isApp && (
          <div className="hidden md:flex items-center bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => onChangeView('remote')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeView === 'remote'
                  ? 'bg-white text-indigo-600 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              Remote Desktop
            </button>
            <button
              type="button"
              onClick={() => onChangeView('overview')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeView === 'overview'
                  ? 'bg-white text-indigo-600 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Product Overview
            </button>
          </div>
        )}

        {!isApp && activeView === 'overview' && (
          <nav className="hidden xl:flex items-center gap-6 text-sm font-medium text-slate-600">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="hover:text-indigo-600 transition-colors"
              >
                {link.label}
              </a>
            ))}
          </nav>
        )}

        <div className="flex items-center gap-1 sm:gap-3">
          <ThemePicker />
          {!isApp && (
            <>
              <button
                type="button"
                onClick={() => onOpenDownload(detectPlatform())}
                className="hidden md:inline-flex items-center gap-2 text-sm font-semibold text-white bg-[#f43e63] hover:bg-[#e12d52] px-4 py-2 rounded-lg shadow-sm shadow-rose-200 transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Installer
              </button>
              <button
                type="button"
                onClick={() => setMobileOpen(!mobileOpen)}
                className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
                aria-label="Toggle menu"
                aria-expanded={mobileOpen}
              >
                {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </>
          )}
        </div>
      </div>

      {!isApp && mobileOpen && (
        <div className="md:hidden border-t border-slate-100 bg-white px-4 py-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onChangeView('remote');
                setMobileOpen(false);
              }}
              className={`py-2 rounded-lg text-xs font-semibold ${
                activeView === 'remote'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              Remote Desktop
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeView('overview');
                setMobileOpen(false);
              }}
              className={`py-2 rounded-lg text-xs font-semibold ${
                activeView === 'overview'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              Product Overview
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenDownload(detectPlatform());
            }}
            className="w-full inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-[#f43e63] hover:bg-[#e12d52] px-4 py-2.5 rounded-lg"
          >
            <Download className="w-4 h-4" />
            Installer
          </button>
        </div>
      )}
    </header>
  );
}
