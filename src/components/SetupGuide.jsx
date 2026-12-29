import React, { useState } from 'react';
import { ArrowRight, BookOpen, ChevronLeft, X } from 'lucide-react';
import { GUIDE_VIEWS } from '../data/previews';
import { PreviewImage } from './AppPreview';
import SiteDialog from './SiteDialog';

const SEEN = 'veloxdesk.setup.v1';
const share = [
  ['screen', 'Choose what to share', 'Select a display under Screens or one app under Windows. Only a full Windows display supports remote control.'],
  ['credentials', 'Invite someone you trust', 'Give the viewer your Internet ID and PIN privately. Keep VeloxDesk open. Use Generate new PIN after the session to replace the shared PIN.'],
  ['accept', 'Review the request', 'With approval enabled, check the viewer, display and permissions before you accept. Reject unexpected requests.'],
];
const connect = [
  ['credentials', 'Get the ID and PIN', 'Ask the person at the host computer to open VeloxDesk and share their nine-digit Internet ID and six-digit PIN privately.'],
  ['connect', 'Enter the details', 'Choose Internet ID, fill in both fields and select Connect. For LAN IP, use the host address, port and a trusted host certificate instead of the ID.'],
  ['accept', 'Wait for approval', 'The host normally approves the request. Once the screen appears, open Details beneath it to check the connection. Select End session when finished.'],
];

export default function SetupGuide({ host, mobile, open, onOpen, onClose, onFinish }) {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(SEEN) === 'done'; } catch { return false; }
  });
  const [sharing, setSharing] = useState(host);
  const [step, setStep] = useState(0);
  const steps = sharing ? share : connect;
  const [view, title, body] = steps[step];
  const last = step === steps.length - 1;

  function dismiss(finished = false) {
    setDismissed(true);
    setStep(0);
    try { localStorage.setItem(SEEN, 'done'); } catch { /* Session only. */ }
    onClose();
    if (finished) onFinish(sharing);
  }

  if (!open) {
    if (dismissed) return null;
    return (
      <aside className="vd-welcome vd-surface" aria-label="Getting started">
        <BookOpen />
        <div>
          <strong>New to VeloxDesk?</strong>
          <p>{host ? 'Learn how to share this PC or connect to another one.' : 'See how to connect to a computer in three steps.'}</p>
        </div>
        <button type="button" className="vd-start" onClick={onOpen}>Start guide <ArrowRight /></button>
        <button type="button" className="vd-link" onClick={() => dismiss()}>Skip</button>
      </aside>
    );
  }

  return (
    <SiteDialog label="Setup guide" onDismiss={() => dismiss()} className="vd-guide">
      <div className="vd-guide-body">
        <div className="vd-row">
          <h2 className="vd-heading"><BookOpen />Setup guide</h2>
          <button type="button" className="vd-icon-btn" aria-label="Close setup guide" onClick={() => dismiss()}><X /></button>
        </div>
        {host && (
          <div className="vd-segment" role="group" aria-label="Choose a guide">
            {[true, false].map(value => (
              <button key={String(value)} type="button" aria-pressed={sharing === value}
                onClick={() => { setSharing(value); setStep(0); }}>
                {value ? 'Share this PC' : 'Connect to a PC'}
              </button>
            ))}
          </div>
        )}
        <div className="tour-frame">
          <PreviewImage {...GUIDE_VIEWS[mobile && view === 'connect' ? 'phone' : view]} priority />
        </div>
        <div className="vd-guide-copy" aria-live="polite" aria-atomic="true">
          <span>Step {step + 1} of {steps.length} · Example</span>
          <h3>{title}</h3>
          <p>{body}</p>
        </div>
        <div className="vd-row">
          {step === 0 ? (
            <button className="vd-link" type="button" onClick={() => dismiss()}>Skip guide</button>
          ) : (
            <button className="vd-link" type="button" onClick={() => setStep(step - 1)}><ChevronLeft /> Back</button>
          )}
          <button className="vd-start" type="button" onClick={() => last ? dismiss(true) : setStep(step + 1)}>
            {last ? (sharing ? 'Choose a screen' : 'Go to form') : 'Next'} <ArrowRight />
          </button>
        </div>
      </div>
    </SiteDialog>
  );
}
