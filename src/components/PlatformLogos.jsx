import React from 'react';

// Apple logo path (24×24 grid).
const APPLE_PATH =
  'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701';

export function WindowsLogo({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="2" y="2" width="9.5" height="9.5" rx="0.6" fill="#00A4EF" />
      <rect x="12.5" y="2" width="9.5" height="9.5" rx="0.6" fill="#00A4EF" />
      <rect x="2" y="12.5" width="9.5" height="9.5" rx="0.6" fill="#00A4EF" />
      <rect x="12.5" y="12.5" width="9.5" height="9.5" rx="0.6" fill="#00A4EF" />
    </svg>
  );
}

export function AppleLogo({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d={APPLE_PATH} />
    </svg>
  );
}

export function AndroidLogo({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M6.6 8.2 4.7 4.9M17.4 8.2l1.9-3.3"
        stroke="#3DDC84"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      {/* Head (half disc) with the two eyes cut out */}
      <path
        fill="#3DDC84"
        fillRule="evenodd"
        d="M2.5 17.5a9.5 9.5 0 0 1 19 0zM7.1 13.2a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0-2.3 0zM14.6 13.2a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0-2.3 0z"
      />
    </svg>
  );
}

export function IosLogo({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <rect x="5.5" y="1.5" width="13" height="21" rx="3" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.5 4h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <g transform="translate(8.4 8.6) scale(0.3)" fill="currentColor">
        <path d={APPLE_PATH} />
      </g>
    </svg>
  );
}

const LOGOS = {
  Windows: WindowsLogo,
  macOS: AppleLogo,
  Android: AndroidLogo,
  iOS: IosLogo,
};

export function PlatformLogo({ platform, className }) {
  const Logo = LOGOS[platform] || WindowsLogo;
  return <Logo className={className} />;
}
