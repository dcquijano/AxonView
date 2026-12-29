import React, { useLayoutEffect, useRef } from 'react';

export default function SiteDialog({ label, onDismiss, className, children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      // Close while mounted so the browser can return focus to the opener.
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={className ?? 'm-auto w-[calc(100%-2rem)] max-w-lg bg-transparent backdrop:bg-slate-950/50 backdrop:backdrop-blur-xs'}
      onCancel={onDismiss}
      onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}
    >
      {children}
    </dialog>
  );
}
