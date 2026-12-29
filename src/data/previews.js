// Offline examples from the app with fictional devices and masked PINs.
export const PREVIEWS = {
  'desktop-dark': {
    title: 'Desktop in dark mode',
    alt: 'Windows workspace with the Internet ID, hidden PIN, connection form and screen picker.',
  },
  'desktop-light': {
    title: 'Desktop in light mode',
    alt: 'Light workspace showing where to enter a remote Internet ID and six-digit PIN.',
  },
  windows: {
    title: 'Window sharing',
    alt: 'The Poster design window selected in Screen sharing for a view-only session.',
  },
  approval: {
    title: 'Connection approval',
    alt: 'An incoming request from Office-Laptop with the device, shared display and Accept and Reject buttons.',
  },
  game: {
    title: 'Remote display',
    alt: 'A Windows desktop showing a game update at 78 percent with the session toolbar above it.',
  },
  support: {
    title: 'Session chat',
    alt: 'Two people use Chat to discuss sharing only the poster window.',
  },
  files: {
    title: 'File transfer',
    alt: 'A PDF transfer at 67 percent and a project brief that has finished sending.',
  },
  mobile: {
    title: 'Connect from a phone',
    alt: 'Phone viewer with fields for the remote Internet ID and session PIN.',
    phone: true,
    tip: 'Enter the ID and PIN from the host computer, then tap Connect.',
  },
  'phone-live': {
    title: 'Touch controls',
    alt: 'A shared Windows display on a phone with the keyboard and shortcuts open.',
    phone: true,
    tip: 'Tap to click. Open Keys for shortcuts or to type on the remote PC.',
  },
};

export const DEVICE_PREVIEWS = {
  Desktop: Object.keys(PREVIEWS).filter(id => !PREVIEWS[id].phone),
  Phone: Object.keys(PREVIEWS).filter(id => PREVIEWS[id].phone),
};

export const previewUrl = id => `./images/guides/${id}.png`;
export const thumbnailUrl = id => `./images/guides/thumbs/${id}.jpg`;

// Highlight rectangles in the original desktop capture, in pixels.
export const GUIDE_VIEWS = {
  screen: { id: 'desktop-dark', rect: [900, 223, 402, 311] },
  credentials: { id: 'desktop-dark', rect: [370, 109, 577, 80] },
  control: { id: 'desktop-dark', rect: [900, 554, 402, 207], highlight: [916, 611, 371, 46] },
  connect: { id: 'desktop-light', rect: [39, 223, 840, 204] },
  accept: { id: 'approval', rect: [444, 237, 452, 346] },
  window: { id: 'windows', rect: [900, 223, 402, 348] },
  chat: { id: 'support', rect: [381, 151, 578, 518] },
  launcher: { id: 'game', rect: [124, 325, 672, 355] },
  end: { id: 'game', rect: [38, 223, 842, 541], highlight: [709, 230, 118, 46] },
  transfer: { id: 'desktop-dark', rect: [777, 0, 563, 203], highlight: [816, 12, 126, 44] },
  drop: { id: 'files', rect: [382, 147, 576, 526], highlight: [401, 260, 538, 134] },
  queue: { id: 'files', rect: [382, 147, 576, 526], highlight: [400, 429, 539, 195] },
  phone: { id: 'mobile' },
  keyboard: { id: 'phone-live' },
};
