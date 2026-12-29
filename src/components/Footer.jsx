import React from 'react';

function GitHubIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

function FacebookIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M22.675 0H1.325C.593 0 0 .593 0 1.325v21.351C0 23.407.593 24 1.325 24H12.82v-9.294H9.692V11.08h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.626h-3.12V24h6.116c.73 0 1.323-.593 1.323-1.325V1.325C24 .593 23.407 0 22.675 0Z" />
    </svg>
  );
}

export default function Footer() {
  return (
    <footer className="border-t border-slate-100 bg-white py-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500">
          <div className="flex items-center gap-2 text-center sm:text-left">
            <span className="font-semibold text-slate-800">AxonView Remote Desktop</span>
            <span>·</span>
            <span>Remote desktop and screen sharing</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#use-cases" className="hover:text-slate-800 transition-colors">
              Use Cases
            </a>
            <a href="#comparison" className="hover:text-slate-800 transition-colors">
              Specifications
            </a>
            <a href="#security" className="hover:text-slate-800 transition-colors">
              Security
            </a>
            <a href="#platforms" className="hover:text-slate-800 transition-colors">
              Download
            </a>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>© {new Date().getFullYear()} AxonView Remote Desktop. All rights reserved.</span>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <span>
              Created by{' '}
              <span className="font-semibold gradient-text-brand">Darius Q. Cumpio</span>
            </span>
            <span className="text-slate-300" aria-hidden="true">|</span>
            <div className="flex items-center gap-2.5">
              <a
                href="https://github.com/dcquijano"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-900 transition-colors"
                aria-label="GitHub profile"
                title="GitHub"
              >
                <GitHubIcon className="w-4 h-4" />
                <span>GitHub</span>
              </a>
              <a
                href="https://www.facebook.com/iKyojin"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-slate-500 hover:text-[#1877F2] transition-colors"
                aria-label="Facebook profile"
                title="Facebook"
              >
                <FacebookIcon className="w-4 h-4" />
                <span>Facebook</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
