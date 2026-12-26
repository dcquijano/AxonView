import React from 'react';

function GradientDef({ id }) {
  return (
    <defs>
      <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#6366f1" />
        <stop offset="55%" stopColor="#7c5cff" />
        <stop offset="100%" stopColor="#a855f7" />
      </linearGradient>
    </defs>
  );
}

export function RemoteWorkIcon({ active }) {
  const fill = active ? 'url(#grad-remote-work)' : '#c5cad3';
  const stroke = active ? 'url(#grad-remote-work)' : '#c5cad3';
  return (
    <svg viewBox="0 0 36 32" className="w-8 h-8" fill="none">
      <GradientDef id="grad-remote-work" />
      <rect x="4" y="3" width="28" height="20" rx="2.5" fill={fill} />
      <path
        d="M15.5 9.5L22.5 13.8L19.1 14.9L17.6 18.2L15.5 9.5Z"
        fill="#ffffff"
      />
      <rect x="9" y="26" width="18" height="2.4" rx="1.2" fill={stroke} opacity={active ? 0.65 : 0.8} />
    </svg>
  );
}

export function RemoteSupportIcon({ active }) {
  const fill = active ? 'url(#grad-remote-support)' : '#c5cad3';
  return (
    <svg viewBox="0 0 36 32" className="w-8 h-8" fill="none">
      <GradientDef id="grad-remote-support" />
      <rect x="5" y="4" width="26" height="6" rx="1.5" fill={fill} />
      <circle cx="26.5" cy="7" r="1.2" fill="#ffffff" />
      <rect x="5" y="13" width="26" height="6" rx="1.5" fill={fill} />
      <circle cx="26.5" cy="16" r="1.2" fill="#ffffff" />
      <rect x="5" y="22" width="26" height="6" rx="1.5" fill={fill} />
      <circle cx="26.5" cy="25" r="1.2" fill="#ffffff" />
    </svg>
  );
}

export function RemoteGamingIcon({ active }) {
  const fill = active ? 'url(#grad-remote-gaming)' : '#c5cad3';
  return (
    <svg viewBox="0 0 36 32" className="w-8 h-8" fill="none">
      <GradientDef id="grad-remote-gaming" />
      <path
        d="M18.6 2L16.2 6.2H19.4L17.2 10"
        stroke={fill}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.5 11.5H25.5C28.8 11.5 31.2 14.4 30.8 18L30.2 22.8C29.9 25.1 27.9 26.8 25.6 26.5C24.2 26.3 23 25.5 22.2 24.3L20.8 22.2H15.2L13.8 24.3C13 25.5 11.8 26.3 10.4 26.5C8.1 26.8 6.1 25.1 5.8 22.8L5.2 18C4.8 14.4 7.2 11.5 10.5 11.5Z"
        fill={fill}
      />
      <path d="M12 15.2V19.2M10 17.2H14" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="24" cy="17.2" r="1.6" fill="#ffffff" />
    </svg>
  );
}

export function DesignCreativeIcon({ active }) {
  const fill = active ? 'url(#grad-design-creative)' : '#c5cad3';
  return (
    <svg viewBox="0 0 36 32" className="w-8 h-8" fill="none">
      <GradientDef id="grad-design-creative" />
      <path
        d="M9.5 6.5L13.5 2.5L29.5 18.5L25.5 22.5L9.5 6.5Z"
        fill={fill}
        opacity="0.72"
      />
      <path
        d="M25.5 5.5L29.5 9.5L13.5 25.5L8 27L9.5 21.5L25.5 5.5Z"
        fill={fill}
      />
      <path d="M22.5 8.5L26.5 12.5" stroke="#ffffff" strokeWidth="1.5" />
    </svg>
  );
}

export function MobileAccessIcon({ active }) {
  const fill = active ? 'url(#grad-mobile-access)' : '#c5cad3';
  return (
    <svg viewBox="0 0 36 32" className="w-8 h-8" fill="none">
      <GradientDef id="grad-mobile-access" />
      <rect x="10" y="3" width="16" height="26" rx="3" fill={fill} />
      <rect x="12" y="5.5" width="12" height="17.5" rx="1" fill="#ffffff" opacity="0.35" />
      <circle cx="18" cy="25.8" r="1.3" fill="#ffffff" />
    </svg>
  );
}

export function FileTransferIcon({ active }) {
  const fill = active ? 'url(#grad-file-transfer)' : '#c5cad3';
  return (
    <svg viewBox="0 0 36 32" className="w-8 h-8" fill="none">
      <GradientDef id="grad-file-transfer" />
      <path
        d="M5 8.5C5 7.1 6.1 6 7.5 6H14.5L17 8.8H28.5C29.9 8.8 31 9.9 31 11.3V24.5C31 25.9 29.9 27 28.5 27H7.5C6.1 27 5 25.9 5 24.5V8.5Z"
        fill={fill}
      />
      <path
        d="M12.5 15.5H23.5M23.5 15.5L20.8 12.8M23.5 15.5L20.8 18.2M23.5 20.8H12.5M12.5 20.8L15.2 18.1M12.5 20.8L15.2 23.5"
        stroke="#ffffff"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const TAB_ICON_MAP = {
  'remote-work': RemoteWorkIcon,
  'remote-support': RemoteSupportIcon,
  'remote-gaming': RemoteGamingIcon,
  'design-creative': DesignCreativeIcon,
  'mobile-access': MobileAccessIcon,
  'file-transfer': FileTransferIcon,
};
