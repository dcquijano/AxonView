export const USE_CASES = [
  {
    id: 'remote-work',
    label: 'Remote Work',
    title: 'Pick up where you left off',
    description:
      'Open the apps already running on your Windows PC from a laptop, phone or browser.',
    bullets: [
      'Connect over the Internet with the host’s ID and PIN',
      'Use a trusted host certificate on your LAN',
      'View a chosen display or individual app window',
      'Use your mouse and keyboard on a shared Windows display',
      'Send a document to the host during the session',
    ],
    image: './images/remote-work.jpg',
    badge: 'Desktop and browser viewers',
    learnMoreDetails: {
      summary:
        'Keep the host awake with VeloxDesk running. Choose the screen you want to share before connecting.',
      highlights: [
        'For Internet access, enter the nine-digit ID and six-digit session PIN from the host.',
        'By default, someone at the host must approve your request.',
        'For remote control, share a full Windows display and enable mouse and keyboard access.',
      ],
    },
  },
  {
    id: 'remote-support',
    label: 'Remote Support',
    title: 'Walk someone through a fix',
    description:
      'See what the other person sees and talk through the next step in session chat.',
    bullets: [
      'Review each connection request on the host',
      'Share just the app that needs attention',
      'Grant control of a full Windows display when needed',
      'Turn incoming file transfers on or off',
      'End the session from the host or viewer',
    ],
    image: './images/remote-support.jpg',
    badge: 'Host approval · Session chat',
    learnMoreDetails: {
      summary:
        'Ask the person you’re helping to open VeloxDesk on their computer and choose a screen or window.',
      highlights: [
        'Have them share the ID and PIN privately and confirm your request.',
        'Use chat to explain what you’re doing, especially before changing settings.',
        'When they share a Mac screen or a single window, guide them through the steps in view-only mode.',
      ],
    },
  },
  {
    id: 'remote-gaming',
    label: 'Gaming PC',
    title: 'Check on a game download',
    description:
      'See whether a large update has finished on your gaming PC while you’re away from your desk.',
    bullets: [
      'View the launcher window from your phone',
      'Check download progress and installation prompts',
      'Use touch to click on a shared Windows display',
      'Expand the viewer to full screen',
      'Stream video up to 1080p at 30 fps',
    ],
    image: './images/remote-gaming.jpg',
    badge: 'Video up to 1080p · 30 fps',
    learnMoreDetails: {
      summary:
        'VeloxDesk can show a launcher or desktop. Actual frame rate and responsiveness depend on the devices and network.',
      highlights: [
        'Select the launcher window for a view-only progress check.',
        'To interact with the launcher, share the Windows display and allow remote input.',
        'The stream carries video only. Gamepad input and game audio are unavailable.',
      ],
    },
  },
  {
    id: 'design-creative',
    label: 'Creative Review',
    title: 'Review a draft together',
    description:
      'Share the creative app you’re working in and collect feedback in the session chat.',
    bullets: [
      'Share a single app on Windows or macOS',
      'Keep unrelated windows out of the shared view',
      'Open the preview in a desktop or mobile viewer',
      'Discuss edits alongside the live stream',
      'Send the exported file to a supported viewer',
    ],
    image: './images/design-creative.jpg',
    badge: 'Window sharing · View only',
    learnMoreDetails: {
      summary:
        'Use the live preview for layout and composition, then review the exported file for fine detail.',
      highlights: [
        'Choose the app window on the host to share a view-only preview.',
        'Ask the viewer to send feedback in chat while you make changes.',
        'For a large export, desktop apps on a LAN can receive files up to 4 GiB each.',
      ],
    },
  },
  {
    id: 'mobile-access',
    label: 'Mobile Access',
    title: 'Control a Windows PC from your phone',
    description:
      'Use your phone to click, type and send files to a Windows PC. You can also view a Mac screen.',
    bullets: [
      'Join from the Android or iOS app',
      'Connect using an Internet ID and session PIN',
      'Tap to click on a shared Windows display',
      'Use right-click mode and the on-screen keyboard',
      'Send files from your phone to the host',
    ],
    image: './images/mobile-access.jpg',
    badge: 'Android and iOS viewers',
    learnMoreDetails: {
      summary:
        'Start VeloxDesk on the host computer. Choose a Windows display and allow remote input to enable touch control.',
      highlights: [
        'Enter the host’s Internet ID and PIN on your phone, then wait for approval.',
        'Use the keyboard toolbar for keys such as Escape and Backspace.',
        'The mobile apps can only send files. A browser viewer can also receive files up to 512 MiB each.',
      ],
    },
  },
  {
    id: 'file-transfer',
    label: 'File Transfer',
    title: 'Send a file during a session',
    description:
      'Choose files or drop them into the transfer panel. The receiving device and connection determine the size limit.',
    bullets: [
      'Desktop apps on LAN receive up to 4 GiB per file',
      'Internet sessions support up to 512 MiB per file',
      'Browser viewers receive up to 512 MiB per file',
      'Android and iOS apps can only send files',
      'Track progress or cancel a transfer',
    ],
    image: './images/file-transfer.jpg',
    badge: 'File queue · Progress tracking',
    learnMoreDetails: {
      summary:
        'Check the destination and size limit in the transfer panel before choosing a file.',
      highlights: [
        'On LAN, desktop apps save incoming files in the VeloxDesk Received folder under Downloads.',
        'Browser viewers and desktop Internet sessions start a download when the file arrives.',
        'Turn off incoming file transfers on a desktop to decline new offers.',
      ],
    },
  },
];

export const SPEC_ROWS = [
  {
    label: 'Hosts',
    value: 'Windows and macOS desktop apps share a display or a single app window.',
  },
  {
    label: 'Viewers',
    value: 'Windows, macOS, Android, iOS and web browsers.',
  },
  {
    label: 'Remote control',
    value: 'Available on shared Windows displays with host permission. Mac screens and individual windows are view only.',
  },
  {
    label: 'Connections',
    value: 'Internet ID or LAN over secure WebSockets (WSS). LAN requires a trusted host certificate.',
  },
  {
    label: 'Access',
    value: 'A six-digit session PIN and host approval by default.',
  },
  {
    label: 'Video',
    value: 'Adaptive WebRTC video up to 1080p at 30 fps. Actual quality depends on the connection.',
  },
  {
    label: 'File transfers',
    value: 'Desktop LAN receivers accept up to 4 GiB per file. Internet and browser receivers accept up to 512 MiB. Mobile apps can only send.',
  },
];
