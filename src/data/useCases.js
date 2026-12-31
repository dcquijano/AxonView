export const USE_CASES = [
  {
    id: 'remote-work',
    label: 'Remote Work',
    title: 'Pick up where you left off',
    description:
      'Open the apps already running on your Windows PC from a laptop, phone or browser.',
    steps: [
      { view: 'screen', title: 'Choose the screen to share', body: 'On the host PC, open Screens and select a display. Leave AxonView running.' },
      { view: 'connect', title: 'Connect from another device', body: 'Enter the host’s nine-digit Internet ID and six-digit session PIN, then select Connect.' },
      { view: 'accept', title: 'Confirm the request', body: 'On the host, check the viewer’s name, screen and permissions. Select Accept only if you recognize the request.' },
    ],
    image: './images/remote-work.jpg',
    badge: 'Desktop and browser viewers',
    learnMoreDetails: {
      summary:
        'Keep the host awake with AxonView running. Choose the screen you want to share before connecting.',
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
    steps: [
      { view: 'credentials', title: 'Invite a trusted helper', body: 'Give your helper the Internet ID and session PIN privately. Keep connection approval on.' },
      { view: 'accept', title: 'Check who is connecting', body: 'Review the name and requested access before you accept. Reject any unexpected request.' },
      { view: 'chat', title: 'Explain the problem in Chat', body: 'For example, ask your helper how to share just one window. You can disconnect at any time.' },
    ],
    image: './images/remote-support.jpg',
    badge: 'Host approval · Session chat',
    learnMoreDetails: {
      summary:
        'Ask the person you’re helping to open AxonView on their computer and choose a screen or window.',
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
    steps: [
      { view: 'screen', title: 'Select the gaming display', body: 'Open the launcher on your Windows PC. Choose its display under Screen sharing.' },
      { view: 'launcher', title: 'Check the download', body: 'Connect from another device and open Downloads in the launcher. Here the update is 78% complete.' },
      { view: 'end', title: 'Leave the download running', body: 'Select End session on the viewer. Leave the host PC awake so the download can finish.' },
    ],
    image: './images/remote-gaming.jpg',
    badge: 'Video up to 1080p · 30 fps',
    learnMoreDetails: {
      summary:
        'AxonView can show a launcher or desktop. Actual frame rate and responsiveness depend on the devices and network.',
      highlights: [
        'Select the launcher window for a view-only progress check.',
        'To interact with the launcher, share the Windows display and allow remote input.',
        'The stream carries video and, from a shared Windows display, optional PC audio. Gamepad input is unavailable.',
      ],
    },
  },
  {
    id: 'design-creative',
    label: 'Creative Review',
    title: 'Review a draft together',
    description:
      'Share the creative app you’re working in and collect feedback in the session chat.',
    steps: [
      { view: 'window', title: 'Pick the design window', body: 'Under Screen sharing, open Windows and select the poster. Only that window is shared, in view-only mode.' },
      { view: 'chat', title: 'Talk through the changes', body: 'After your reviewer connects, open Chat to confirm they can see the poster and ask for feedback.' },
      { view: 'drop', title: 'Send the final artwork', body: 'Open File transfer and send the exported PDF to a desktop or browser viewer for a closer look.' },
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
    steps: [
      { view: 'control', title: 'Enable control on Windows', body: 'Select a full display and turn on Full control (Remote mouse and keyboard in earlier versions). Individual windows and Macs are view only.' },
      { view: 'phone', title: 'Connect on your phone', body: 'Enter the host’s Internet ID and PIN. Tap Connect and wait for the host to approve.' },
      { view: 'keyboard', title: 'Click and type', body: 'Tap the display to click. Choose Keys, type “Weekly report” in the text field and tap Send.' },
    ],
    image: './images/mobile-access.jpg',
    badge: 'Android and iOS viewers',
    learnMoreDetails: {
      summary:
        'Start AxonView on the host computer. Choose a Windows display and allow remote input to enable touch control.',
      highlights: [
        'Enter the host’s Internet ID and PIN on your phone, then wait for approval.',
        'Use the keyboard toolbar for keys such as Escape and Backspace, pinch to zoom, or switch to Touchpad mode.',
        'Phones can send and receive files up to 512 MiB each. Received files go to Downloads/AxonView on Android or Files › AxonView on iPhone.',
      ],
    },
  },
  {
    id: 'file-transfer',
    label: 'File Transfer',
    title: 'Send a file during a session',
    description:
      'Choose files or drop them into the transfer panel. The receiving device and connection determine the size limit.',
    steps: [
      { view: 'transfer', title: 'Open File transfer', body: 'Start a session, then select File transfer in the toolbar. Check the recipient before sending.' },
      { view: 'drop', title: 'Choose your file', body: 'Drop your PDF into the box or select browse files. The panel shows the size limit for this connection.' },
      { view: 'queue', title: 'Check the result', body: 'Follow the progress bar until you see Sent successfully. Use the × beside an active transfer to cancel it.' },
    ],
    image: './images/file-transfer.jpg',
    badge: 'File queue · Progress tracking',
    learnMoreDetails: {
      summary:
        'Check the destination and size limit in the transfer panel before choosing a file.',
      highlights: [
        'On LAN, desktop apps save incoming files in the AxonView Received folder under Downloads.',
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
    value: 'Adaptive WebRTC video (480p / 720p / 1080p) with Auto, Data Saver, Balanced, High Quality and Gaming presets at 30 fps (optional 60 fps on supported hosts). Optional PC audio from shared Windows displays.',
  },
  {
    label: 'File transfers',
    value: 'Desktop LAN receivers accept up to 4 GiB per file. Internet, browser and phone receivers accept up to 512 MiB.',
  },
];
