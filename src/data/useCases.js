export const USE_CASES = [
  {
    id: 'remote-work',
    label: 'Remote Work',
    title: 'Work Seamlessly from Anywhere',
    description:
      'Turn any laptop or home PC into your full office workstation with crystal-clear 4K streaming, multi-monitor switching, and enterprise-grade encryption.',
    bullets: [
      '4K 60fps ultra-low-latency desktop streaming',
      'Multi-monitor to multi-screen support',
      'Clipboard sync & local printer redirection',
      'Privacy screen mode for public workspaces',
      'Unattended 24/7 office workstation access',
    ],
    image: './images/remote-work.jpg',
    badge: '4K60 · <15ms Latency',
    learnMoreDetails: {
      summary:
        'Built for hybrid teams and solo professionals who need responsive office workflows without carrying heavy hardware.',
      highlights: [
        'Hardware-accelerated H.265 / AV1 encoding keeps CPU usage low even on dual 4K displays.',
        'Privacy Shield blacks out the remote office monitor while you work remotely.',
        'Wake-on-LAN support lets you power on sleeping workstations in one click.',
      ],
    },
  },
  {
    id: 'remote-support',
    label: 'Remote Support',
    title: 'Fast, Reliable IT Support in Seconds',
    description:
      'Diagnose and resolve client or employee issues in 3 seconds with zero complex router setup, session permission controls, and unattended server management.',
    bullets: [
      'One-click 9-digit device ID connection',
      'Unattended access for servers & kiosks',
      'UAC admin elevation & reboot-and-reconnect',
      'Built-in session chat & whiteboard annotations',
      'Session audit logs & 2048-bit RSA security',
    ],
    image: './images/remote-support.jpg',
    badge: '3-Sec Connect · IT Ready',
    learnMoreDetails: {
      summary:
        'Streamline helpdesk resolution times and manage distributed fleets across Windows and macOS without VPN overhead.',
      highlights: [
        'Automatic reconnect after system restarts and Safe Mode switches.',
        'Granular permission toggles let end users approve screen view, input, or file transfer.',
        'Role-based device groups for MSPs and internal IT departments.',
      ],
    },
  },
  {
    id: 'remote-gaming',
    label: 'Remote Gaming',
    title: 'Play Your PC Library on Any Screen',
    description:
      'Stream AAA titles from your gaming rig at up to 144fps with sub-frame input response, full controller pass-through, and virtual gamepad support.',
    bullets: [
      'Up to 144Hz / 240Hz adaptive frame rate',
      'Xbox, PlayStation & Switch controller passthrough',
      '3D mouse lock & custom touch-gamepad overlay',
      'True-color 4:4:4 chroma & stereo audio sync',
      'Play from thin laptops, tablets, or phones',
    ],
    image: './images/remote-gaming.jpg',
    badge: '144Hz · Gamepad Sync',
    learnMoreDetails: {
      summary:
        'Turn your high-powered desktop GPU into a personal cloud gaming rig accessible anywhere on Wi-Fi or 5G.',
      highlights: [
        'Direct UDP peer-to-peer tunneling minimizes jitter and packet loss.',
        'Customizable virtual controller layouts for mobile play without physical accessories.',
        'Adaptive bitrate smoothly adjusts during network fluctuations without dropping frames.',
      ],
    },
  },
  {
    id: 'design-creative',
    label: 'Design and Creative Work',
    title: 'True-Color Precision for Creators',
    description:
      'Edit video, sculpt 3D scenes, and retouch photos remotely with lossless 4:4:4 color accuracy and pressure-sensitive stylus passthrough.',
    bullets: [
      '10-bit 4:4:4 true-color fidelity mode',
      'Wacom & Apple Pencil pressure sensitivity',
      'Smooth timeline scrubbing for 4K/8K edits',
      'Low-latency audio monitoring for DAWs',
      'Virtual display creation for headless Macs & PCs',
    ],
    image: './images/design-creative.jpg',
    badge: '4:4:4 Color · Stylus Ready',
    learnMoreDetails: {
      summary:
        'Access studio render nodes and color-accurate workstations from home or on-set without compromising visual fidelity.',
      highlights: [
        'Supports up to 4096 levels of pen pressure and tilt over the network.',
        'Create virtual 4K displays even when no physical monitor is plugged into your studio tower.',
        'Zero-compression mode option for pixel-perfect UI and print inspection.',
      ],
    },
  },
  {
    id: 'mobile-access',
    label: 'Mobile Access',
    title: 'Control Windows & Mac from Your Phone',
    description:
      'Quickly access your PC, files, and apps from your mobile device, no matter where you are.',
    bullets: [
      'Mobile-to-PC remote control',
      'Touch gestures and virtual keyboard',
      'Android and iOS device access',
      'On-the-go file access',
      'Seamless session switching',
    ],
    image: './images/mobile-access.jpg',
    badge: 'iOS & Android · Touch Control',
    learnMoreDetails: {
      summary:
        'Carry your full Windows or macOS workstation in your pocket with intuitive trackpad, direct-touch, and shortcut bars.',
      highlights: [
        'Full Windows/Mac modifier keys (Ctrl, Alt, Cmd, Esc, F1–F12) built into the mobile toolbar.',
        'Switch smoothly between mobile and desktop clients without closing open apps.',
        'Portrait & landscape auto-adaptation with pinch-to-zoom precision.',
      ],
    },
  },
  {
    id: 'file-transfer',
    label: 'File Transfer',
    title: 'High-Speed Encrypted File Transfers',
    description:
      'Move gigabytes of project assets, installers, and documents directly between devices at full network speed without cloud upload limits.',
    bullets: [
      'Drag-and-drop cross-OS file transfer',
      'Up to 12 MB/s+ direct P2P transfer speeds',
      'No file size caps or cloud storage limits',
      'End-to-end AES-256 encrypted channels',
      'Background queue with pause & resume',
    ],
    image: './images/file-transfer.jpg',
    badge: 'Encrypted P2P · No Size Limit',
    learnMoreDetails: {
      summary:
        'Share massive video timelines, builds, and datasets directly between your devices—no third-party cloud uploads needed.',
      highlights: [
        'Transfer files independently without even opening a full desktop video stream.',
        'Cross-platform clipboard supports rich text and file copy-paste between Windows, Mac, iOS, and Android.',
        'Automatic integrity verification ensures zero corrupted transfers.',
      ],
    },
  },
];

export const SPEC_ROWS = [
  {
    label: 'Setup',
    value: 'Easy setup',
  },
  {
    label: 'Cross-platform Support',
    value: 'Windows, macOS, Android, iOS',
  },
  {
    label: 'Connection Speed',
    value: '3-second connection, low-latency streaming',
  },
  {
    label: 'Security',
    value: '2048-bit RSA + AES encryption',
  },
  {
    label: 'Unattended Access',
    value: 'Yes',
  },
  {
    label: 'Best for',
    value: 'Individuals, IT, gamers, creative professionals needing fast remote access',
  },
];
