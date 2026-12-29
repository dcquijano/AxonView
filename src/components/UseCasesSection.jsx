import React, { useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { USE_CASES } from '../data/useCases';
import { GUIDE_VIEWS } from '../data/previews';
import { TAB_ICON_MAP } from './TabIcons';
import { PreviewImage } from './AppPreview';

export default function UseCasesSection({ onLearnMore }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [step, setStep] = useState(0);
  const active = USE_CASES[activeIndex];
  const current = active.steps[step];
  const last = step === active.steps.length - 1;

  function changeGuide(index) {
    setActiveIndex(index);
    setStep(0);
  }

  function navigateTabs(event) {
    const count = USE_CASES.length;
    const index = {
      ArrowRight: (activeIndex + 1) % count,
      ArrowLeft: (activeIndex + count - 1) % count,
      Home: 0, End: count - 1,
    }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    changeGuide(index);
    event.currentTarget.querySelectorAll('[role=tab]')[index].focus();
  }

  return (
    <section id="use-cases" className="tour-guides scroll-mt-16 py-12 sm:py-16 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <h2 className="text-center text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900">
          Ways to use <span className="gradient-text-brand">VeloxDesk</span>
        </h2>
        <p className="text-center mt-3 text-sm sm:text-base text-slate-600">
          Choose a guide, then select a step to see it in the app.
        </p>

        <div role="tablist" aria-label="Remote desktop guides" onKeyDown={navigateTabs}
          className="tour-tabs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
          {USE_CASES.map((item, index) => {
            const selected = index === activeIndex;
            const Icon = TAB_ICON_MAP[item.id];
            return (
              <button key={item.id} type="button" role="tab" id={`tab-${item.id}`}
                aria-selected={selected} tabIndex={selected ? 0 : -1} aria-controls="guide-panel"
                onClick={() => changeGuide(index)}>
                <Icon active={selected} />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="tour-panel" id="guide-panel" role="tabpanel" aria-labelledby={`tab-${active.id}`}>
          <div className="tour-intro">
            <h3 className="text-2xl sm:text-[32px] font-semibold text-slate-900 leading-[1.2] tracking-tight">
              {active.title}
            </h3>
            <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">{active.description}</p>
          </div>

          <div className="tour-actions">
            <ol className="tour-steps" aria-label={active.label + ' instructions'}>
              {active.steps.map(({ title, body }, index) => (
                <li key={title}>
                  <button type="button" onClick={() => setStep(index)}
                    aria-current={index === step ? 'step' : undefined} aria-controls="guide-example">
                    <span className="tour-number" aria-hidden="true">{index + 1}</span>
                    <span>
                      <strong className="text-slate-900">{title}</strong>
                      <span className="text-slate-600">{body}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <button type="button" className="tour-more text-indigo-600" onClick={() => onLearnMore(active)}
              aria-haspopup="dialog">Learn more <ArrowRight /></button>
          </div>

          <div className="tour-frame tour-example" id="guide-example">
            <PreviewImage {...GUIDE_VIEWS[current.view]} />
            <div className="tour-bar">
              <div aria-live="polite" aria-atomic="true">
                <span>Step {step + 1} of {active.steps.length}</span>
                <strong>{current.title}</strong>
              </div>
              <button type="button" aria-label="Previous step" disabled={step === 0}
                onClick={() => setStep(step - 1)}><ChevronLeft /></button>
              <button type="button" className="tour-next" aria-label={last ? 'Start over' : 'Next step'}
                onClick={() => setStep(last ? 0 : step + 1)}>
                {last ? <>Start over <RotateCcw /></> : <>Next <ChevronRight /></>}
              </button>
            </div>
            <p className="tour-instruction" aria-live="polite">{current.body}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
