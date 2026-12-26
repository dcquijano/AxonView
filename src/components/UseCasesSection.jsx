import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { USE_CASES } from '../data/useCases';
import { TAB_ICON_MAP } from './TabIcons';

export default function UseCasesSection({ onLearnMore }) {
  // Default to 'mobile-access' or 'remote-work' — let's default to 'mobile-access' so the exact showcase
  // from screenshot 3 is immediately visible, or let users switch across all 6 tabs from screenshot 1!
  const [activeId, setActiveId] = useState('mobile-access');
  const activeCase = USE_CASES.find((item) => item.id === activeId) || USE_CASES[0];

  return (
    <section id="use-cases" className="py-16 sm:py-24 bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Heading matching screenshot 2 */}
        <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-14">
          <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight text-slate-900 leading-tight">
            All Your Remote Access Needs,{' '}
            <span className="gradient-text-brand">One Unified App</span>
          </h2>
        </div>

        {/* 6-Tab Navigation Bar matching screenshot 1 */}
        <div
          role="tablist"
          aria-label="Remote desktop use cases"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4 border-b border-slate-100 pb-4 mb-12"
        >
          {USE_CASES.map((item) => {
            const isActive = item.id === activeId;
            const IconComponent = TAB_ICON_MAP[item.id];
            return (
              <button
                key={item.id}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => setActiveId(item.id)}
                className={`group relative flex flex-col items-center justify-center gap-2.5 py-3 px-2 rounded-xl transition-all cursor-pointer ${
                  isActive ? 'bg-indigo-50/40' : 'hover:bg-slate-50'
                }`}
              >
                <div className="transition-transform duration-200 group-hover:scale-105">
                  <IconComponent active={isActive} />
                </div>
                <span
                  className={`text-sm font-medium text-center leading-snug transition-colors ${
                    isActive
                      ? 'gradient-text-brand font-semibold'
                      : 'text-slate-700 group-hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </span>

                {/* Active bottom underline */}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-[17px] left-1/2 -translate-x-1/2 w-16 h-[3px] rounded-full bg-gradient-to-r from-[#6366f1] to-[#c056ff]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Feature Showcase Card matching screenshot 3 */}
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left column: Title, Subtitle, Bullets, Coral Learn More button */}
          <div className="lg:col-span-5 space-y-5">
            <h3 className="text-2xl sm:text-[32px] font-semibold text-slate-900 leading-[1.2] tracking-tight">
              {activeCase.title}
            </h3>

            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {activeCase.description}
            </p>

            <ul className="space-y-2.5 pt-1">
              {activeCase.bullets.map((bullet) => (
                <li key={bullet} className="flex items-start gap-3 text-sm sm:text-[15px] text-slate-700">
                  <span
                    aria-hidden="true"
                    className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-700 shrink-0"
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>

            <div className="pt-3">
              <button
                type="button"
                onClick={() => onLearnMore(activeCase)}
                className="inline-flex items-center gap-2 bg-[#f43e63] hover:bg-[#e12d52] text-white text-sm font-medium px-6 py-3 rounded-lg shadow-sm shadow-rose-200 transition-all cursor-pointer"
              >
                Learn More
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Right column: Rounded photo with purple-to-blue gradient border */}
          <div className="lg:col-span-7">
            <div className="p-[3.5px] rounded-2xl gradient-border-card shadow-lg shadow-indigo-100/80">
              <div className="relative overflow-hidden rounded-[13px] bg-slate-100 aspect-[16/10]">
                <img
                  key={activeCase.image}
                  src={activeCase.image}
                  alt={activeCase.title}
                  className="w-full h-full object-cover transition-opacity duration-300"
                />
                <div className="absolute bottom-3 right-3 bg-slate-900/75 backdrop-blur-md text-white text-xs font-medium px-3 py-1.5 rounded-full border border-white/15">
                  {activeCase.badge}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
