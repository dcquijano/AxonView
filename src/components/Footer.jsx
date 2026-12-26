import React from 'react';

export default function Footer() {
  return (
    <footer className="border-t border-slate-100 bg-white py-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500">
          <div className="flex items-center gap-2 text-center sm:text-left">
            <span className="font-semibold text-slate-800">VeloxDesk</span>
            <span>·</span>
            <span>Fast, Secure &amp; High-Performance Remote Desktop</span>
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

        <div className="pt-5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>© {new Date().getFullYear()} VeloxDesk. All rights reserved.</span>
          <span>
            Created by:{' '}
            <span className="font-semibold gradient-text-brand">Darius Q. Cumpio</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
