import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { loadPeer } from '../lib/peerLoader';
import { lanUrl } from '../lib/lanUrl';
import { createViewerSession } from '../lib/viewerSession';
import {
  Monitor, AppWindow, RefreshCw, Check, Wifi, Globe, ShieldCheck, MousePointer2,
  Maximize2, Minimize2, Power, Cable, AlertCircle, LockKeyhole, Keyboard, Send,
  FileUp, History, MessageSquare, UserCheck, UserX, SlidersHorizontal, ArrowRight,
  ChevronDown, ScreenShare, FolderInput,
  ZoomIn, ZoomOut, ScanLine, Gauge, Volume2, VolumeX, PenLine, MoveUpRight, Square, Eraser,
  Hand, MousePointerClick, Coffee, Zap, Highlighter, Mic, MicOff, Video, PictureInPicture2, Clipboard,
} from 'lucide-react';
import {
  DeviceStrip, EmptyDisplay, IconButton, PermissionSwitch, UpdateNotice, WorkspaceHeader, WorkspaceSidebar,
} from './WorkspaceControls';
import { openSelectedSource, stopStream } from '../lib/shareSource';
import { bindRemotePointer } from '../lib/remotePointer';
import { applyQualityToPeer, useAdaptiveVideo, VideoMetrics } from './VideoMetrics';
import {
  AnnotationLayer, ANNOTATION_COLORS, ConnectionTestPanel, DeviceCards, DisplayPicker, DisplayRequestDialog,
  FloatingToolbar, GamePad, PairingQr, QrScanner, QualityBadge, RecordingConsentDialog, SessionSettings, ShortcutBar,
} from './SessionFeatures';
import SecurityModal from './SecurityModal';
import { t as tr } from '../lib/i18n';
import { bindZoomGestures, NO_ZOOM, panBy, pinchStep, revealPoint, zoomAt, zoomTransform } from '../lib/pinchZoom';
import { bindTouchpad } from '../lib/touchpad';
import {
  addFavorite, cleanFavorite, isFavorite, loadFavorites, loadPref, removeFavorite, renameFavorite,
  saveFavorites, savePref, updateFavorite,
} from '../lib/viewerPrefs';
import { CURSOR_SIZES, loadSessionSettings, saveSessionSettings } from '../lib/sessionSettings';
import { normalizePreset, VIDEO_PRESETS } from '../lib/videoMetrics';
import { createHaptics } from '../lib/haptics';
import { buildPairingLink, parsePairingLink } from '../lib/pairingLink';
import { createKeepAwake } from '../lib/keepAwake';
import { checkPhoneStorage, clearPhonePartials, createNativeFileSink } from '../lib/mobileFiles';
import { nativeDeviceName } from '../lib/deviceName';
import SetupGuide from './SetupGuide';
import LanPairing from './LanPairing';
import {
  ToolModal,
  useSessionHistory,
  SessionHistoryContent,
  ClipboardTools,
} from './SessionTools';
import FileTransferPanel from './FileTransferPanel';
import ChatBoxPanel from './ChatBoxPanel';
import { WebFileTransfer, getTransferRoute, MAX_RECEIVE_BYTES } from '../lib/webFileTransfer';
import {
  APP_VERSION,
} from '../data/downloads';
import {
  requestLanAccess,
  checkGitHubUpdate,
  VeloxDevice,
} from '../lib/deviceIdentity';
import { mobileUpdates } from '../lib/mobileUpdates';
import {
  PEER_PREFIX,
  INTERNET_CHUNK_SIZE,
  generateNineDigitId,
  formatDeviceId,
  normalizePeerId,
  loadOrCreateDeviceId,
  saveDeviceId,
  loadTurnConfig,
  saveTurnConfig,
  clearTurnConfig,
  buildIceServers,
  constantTimePinEqual,
  createPinAttemptLimiter,
} from '../lib/internetTransport';

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.09);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
    setTimeout(() => { ctx.close?.().catch?.(() => {}); }, 500);
  } catch {
    // Autoplay policy or missing Web Audio API
  }
}

const VIEWER_EXTRA_TYPES = new Set([
  'displays', 'display-response', 'clipboard-image',
  'recording-request', 'recording-response', 'recording-stop', 'voice-state',
  'voice-offer', 'voice-answer',
]);
const RETRY_NETWORK_ERRORS = ['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected', 'peer-unavailable'];

function cleanDisplays(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 16).filter(d => d && typeof d.id === 'string' && d.id.length <= 128).map(d => ({
    id: d.id,
    name: String(d.name || '').slice(0, 80),
    width: Number.isFinite(d.width) ? d.width : null,
    height: Number.isFinite(d.height) ? d.height : null,
  }));
}

export default function RemoteDesktopWorkspace() {
  const api = typeof window !== 'undefined' ? window.veloxDesktop : null;
  const isElectron = Boolean(api?.isElectron);
  const isNativeMobile = Capacitor.isNativePlatform();

  // Host state (Electron only)
  const [hostInfo, setHostInfo] = useState(null);
  const [sources, setSources] = useState([]);
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [sourceKind, setSourceKind] = useState('screen');
  const [loadingSources, setLoadingSources] = useState(false);
  const [windowsLoaded, setWindowsLoaded] = useState(false);
  const [HostPeer, setHostPeer] = useState(null);
  const [connectedViewer, setConnectedViewer] = useState(null);

  // Viewer state (Electron + Android + iOS + Web)
  // A scanned or opened pairing link (?connect=ID&lan=host:port) pre-fills the form. Never a PIN.
  const [initialPairing] = useState(() =>
    parsePairingLink(typeof window !== 'undefined' ? window.location?.href : ''));
  const [connectMode, setConnectMode] = useState(() =>
    initialPairing && !initialPairing.id && initialPairing.lanHost ? 'lan' : 'internet'); // 'internet' | 'lan'
  const [remoteDeviceId, setRemoteDeviceId] = useState(() => (initialPairing?.id ? formatDeviceId(initialPairing.id) : ''));
  const [remoteIp, setRemoteIp] = useState(() => initialPairing?.lanHost || '');
  const [remotePort, setRemotePort] = useState(() => initialPairing?.lanPort || '47890');
  const [remotePin, setRemotePin] = useState('');
  const [remoteTotp, setRemoteTotp] = useState('');
  const [showSecurity, setShowSecurity] = useState(false);
  const [remoteAllowsClipboard, setRemoteAllowsClipboard] = useState(true);
  const [clipboardImageOffer, setClipboardImageOffer] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordingPeerActive, setRecordingPeerActive] = useState(false);
  const [recordingRequest, setRecordingRequest] = useState(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const [voiceActive, setVoiceActive] = useState(false);
  const [peerVoiceActive, setPeerVoiceActive] = useState(false);
  const voiceStreamRef = useRef(null);
  const voiceSenderRef = useRef(null);
  const voiceSenderPcRef = useRef(null);
  const voiceAudioRef = useRef(null);
  const [pipActive, setPipActive] = useState(false);
  const [showRelaySettings, setShowRelaySettings] = useState(false);
  const [turnConfig, setTurnConfig] = useState(() => (api ? { urls: '', username: '', credential: '' } : loadTurnConfig()));
  const [turnEncrypted, setTurnEncrypted] = useState(null);
  const [viewerStatus, setViewerStatus] = useState('idle'); // idle | connecting | connected | error
  const [viewerError, setViewerError] = useState('');
  const [remoteHostName, setRemoteHostName] = useState('');
  const [remoteAllowsControl, setRemoteAllowsControl] = useState(true);
  const [controlActive, setControlActive] = useState(true);
  const [touchButton, setTouchButton] = useState(0); // 0=left, 1=middle, 2=right, 'double'=double-click
  const [stickyMods, setStickyMods] = useState({ ctrl: false, alt: false, shift: false, win: false });
  const [showFnKeys, setShowFnKeys] = useState(false);
  const [showVirtualKeyboard, setShowVirtualKeyboard] = useState(isNativeMobile);
  const [textInput, setTextInput] = useState('');
  const [remoteSourceInfo, setRemoteSourceInfo] = useState({ kind: 'screen', name: '' });
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Viewer comfort features
  const [zoom, setZoomState] = useState(NO_ZOOM);
  const zoomRef = useRef(NO_ZOOM);
  const stageRef = useRef(null);
  const [inputMode, setInputMode] = useState(() => loadPref('veloxdesk.inputMode', 'direct')); // 'direct' | 'touchpad'
  const [cursor, setCursor] = useState({ nx: 0.5, ny: 0.5 });
  const cursorRef = useRef({ nx: 0.5, ny: 0.5 });
  const [lowLatencyHint, setLowLatencyHint] = useState(false);
  const [metricsExpanded, setMetricsExpanded] = useState(false);
  const poorSamples = useRef(0);
  const [keepAwake, setKeepAwake] = useState(() => loadPref('veloxdesk.keepAwake', true) !== false);
  const keepAwakeRef = useRef(null);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(() => Boolean(loadPref('veloxdesk.toolbarCollapsed', false)));
  const [toolbarDock, setToolbarDock] = useState(() => (loadPref('veloxdesk.toolbarDock', 'top') === 'bottom' ? 'bottom' : 'top'));
  const [remoteAudio, setRemoteAudio] = useState(false);
  const [streamHasAudio, setStreamHasAudio] = useState(false);
  const [audioMuted, setAudioMuted] = useState(true);
  const [remoteAnnotations, setRemoteAnnotations] = useState(false);
  const [annotating, setAnnotating] = useState(false);
  const [annotationTool, setAnnotationTool] = useState('arrow');
  const [annotationColor, setAnnotationColor] = useState(ANNOTATION_COLORS[0]);
  const annotationToolRef = useRef('arrow');
  const annotationColorRef = useRef(ANNOTATION_COLORS[0]);
  const [remoteDisplays, setRemoteDisplays] = useState([]);
  const [remoteDisplayCurrent, setRemoteDisplayCurrent] = useState(null);
  const [displayPending, setDisplayPending] = useState(false);
  const [viewerNotice, setViewerNotice] = useState('');
  const [favorites, setFavorites] = useState(() => loadFavorites());
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [showHostQr, setShowHostQr] = useState(false);
  const [showSpeedTest, setShowSpeedTest] = useState(false);
  const [reconnectInfo, setReconnectInfo] = useState(null);

  // Layout, pointer feel, haptics and shortcut preferences
  const [settings, setSettingsState] = useState(() => loadSessionSettings());
  const settingsRef = useRef(settings);
  const [showSettings, setShowSettings] = useState(false);
  const [liveStats, setLiveStats] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => Boolean(loadPref('veloxdesk.sidebarCollapsed', false)));
  const matches = (query) => typeof window !== 'undefined' && Boolean(window.matchMedia?.(query)?.matches);
  const [orientation, setOrientation] = useState(() => (matches('(orientation: portrait)') ? 'portrait' : 'landscape'));
  const [coarsePointer, setCoarsePointer] = useState(() => isNativeMobile || matches('(pointer: coarse)'));
  const hapticsRef = useRef(null);
  const sectionRef = useRef(null);

  // Host-side options for the new session features
  const [shareAudio, setShareAudio] = useState(() => Boolean(loadPref('veloxdesk.shareAudio', false)));
  const shareAudioRef = useRef(shareAudio);
  const [allowAnnotations, setAllowAnnotations] = useState(() => loadPref('veloxdesk.allowAnnotations', true) !== false);
  const allowAnnotationsRef = useRef(allowAnnotations);
  const [allow60Fps, setAllow60Fps] = useState(() => Boolean(loadPref('veloxdesk.allow60Fps', false)));
  const allow60FpsRef = useRef(allow60Fps);
  const [supports60Fps, setSupports60Fps] = useState(false);
  const hostAudioTrackRef = useRef(null);
  const hostQualityRef = useRef('auto');
  const hostPrefer60Ref = useRef(false);
  const lastMetaRef = useRef(null);
  const [displayRequest, setDisplayRequest] = useState(null);
  const displayRequestRef = useRef(null);
  const handleHostExtrasRef = useRef(null);
  const onViewerExtrasRef = useRef(null);
  const nativeSinkRef = useRef(isNativeMobile && VeloxDevice ? createNativeFileSink(VeloxDevice) : null);

  // Internet Host state (Electron only)
  const [internetDeviceId, setInternetDeviceId] = useState(() => isElectron ? loadOrCreateDeviceId() : '');
  const [internetHostStatus, setInternetHostStatus] = useState('connecting'); // connecting | online | error
  const [internetHostViewer, setInternetHostViewer] = useState(null);

  // File transfer
  const [fileTransfers, setFileTransfers] = useState([]);
  const [fileTarget, setFileTarget] = useState('viewer');
  const [linkReady, setLinkReady] = useState(false);
  const webFilesRef = useRef(null);

  // Session chat
  const [chatMessages, setChatMessages] = useState([]);
  const [openToolModal, setOpenToolModal] = useState(null); // null | 'files' | 'chat' | 'history' | 'setup'
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const seenIncomingChatRef = useRef(0);

  // Host incoming connection approval (Accept / Reject)
  const [incomingRequest, setIncomingRequest] = useState(null);
  const [approvalCountdown, setApprovalCountdown] = useState(0);

  // Viewer waiting-for-approval state
  const [waitingHostName, setWaitingHostName] = useState('');
  const viewerSessionRef = useRef(null);
  const [reconnecting, setReconnecting] = useState(false);

  // Windows auto-updater state (shared with Android / iOS / Web GitHub update checker)
  const [updaterState, setUpdaterState] = useState({ status: 'idle', message: '', percent: 0 });
  const mobileUpdater = useRef(null);
  const viewerBusy = viewerStatus === 'connecting' || viewerStatus === 'connected';
  useEffect(() => {
    if (!isNativeMobile || viewerBusy) return;
    const controller = mobileUpdates({
      platform: Capacitor.getPlatform(), version: APP_VERSION, check: checkGitHubUpdate,
      device: VeloxDevice, notify: setUpdaterState, page: document, win: window,
      idle: () => !viewerSessionRef.current,
    });
    mobileUpdater.current = controller;
    return () => {
      controller.stop();
      mobileUpdater.current = null;
      setUpdaterState({ status: 'idle' });
    };
  }, [isNativeMobile, viewerBusy]);

  const [remoteFileReceiveLimit, setRemoteFileReceiveLimit] = useState();
  const [shareError, setShareError] = useState('');
  const [switching, setSwitching] = useState(false);
  const [clipboardOffer, setClipboardOffer] = useState(null);
  const onViewerMessageRef = useRef(null);
  onViewerMessageRef.current = (msg) => {
    if (msg.type === 'auth-ok') setRemoteFileReceiveLimit(msg.fileReceiveLimit);
    if (msg.type === 'clipboard' && typeof msg.text === 'string' && msg.text.length <= 8192)
      setClipboardOffer({ channel: 'viewer', text: msg.text });
  };
  const epochRef = useRef(0);
  const internetOwner = useRef(null);
  const hasInitializedSources = useRef(false);
  const sharing = useRef(false);

  const handleCheckUpdates = async () => {
    if (isNativeMobile) return mobileUpdater.current?.refresh();
    // macOS ships a DMG for manual installation, Windows uses electron-updater.
    if (api && api.platform !== 'darwin') {
      api.checkForUpdates();
      return;
    }
    setUpdaterState({ status: 'checking', version: APP_VERSION, message: '' });
    setUpdaterState(await checkGitHubUpdate(APP_VERSION, api?.platform));
  };

  // Refs for WebRTC & Signaling
  const hostPcRef = useRef(null);
  const hostStreamRef = useRef(null);
  const hostDcRef = useRef(null);
  const sourcesRef = useRef([]);
  const selectedSourceIdRef = useRef('');
  const hostInfoRef = useRef(null);
  const allowClipboardRef = useRef(true);
  useEffect(() => { allowClipboardRef.current = hostInfo?.allowClipboard !== false; }, [hostInfo?.allowClipboard]);

  const viewerPcRef = useRef(null);
  const viewerDcRef = useRef(null);
  const webWsRef = useRef(null);
  const viewerTransportRef = useRef('lan'); // 'lan' | 'internet'

  // PeerJS Internet Mode refs
  const internetHostPeerRef = useRef(null);
  const internetHostConnRef = useRef(null);
  const internetHostCallRef = useRef(null);
  const internetHostStreamRef = useRef(null);
  const internetHostFilesRef = useRef(null);
  const internetPendingRef = useRef(new Map());

  const internetViewerPeerRef = useRef(null);
  const internetViewerConnRef = useRef(null);
  const internetViewerCallRef = useRef(null);
  const internetViewerFilesRef = useRef(null);
  const internetPinLimiterRef = useRef(createPinAttemptLimiter({ maxAttempts: 5, maxGlobalAttempts: 15, windowMs: 5 * 60 * 1000 }));
  const turnConfigRef = useRef(turnConfig);

  useEffect(() => {
    if (!api || typeof api.loadTurnConfig !== 'function') return;
    let cancelled = false;
    api.loadTurnConfig().then((stored) => {
      if (cancelled) return;
      const legacy = loadTurnConfig();
      const hasLegacy = Boolean(legacy.urls || legacy.username || legacy.credential);
      if (hasLegacy && !stored?.urls && !stored?.username && !stored?.credential) {
        // Migrate plaintext localStorage TURN credentials into OS keychain-encrypted storage.
        api.saveTurnConfig(legacy).then((res) => {
          if (!cancelled) {
            setTurnConfig(legacy);
            setTurnEncrypted(Boolean(res?.encrypted));
            if (res?.ok) clearTurnConfig();
          }
        }).catch(() => {});
      } else if (stored) {
        setTurnConfig({
          urls: String(stored.urls || ''),
          username: String(stored.username || ''),
          credential: String(stored.credential || ''),
        });
        setTurnEncrypted(Boolean(stored.encrypted));
        if (hasLegacy && stored.encrypted) clearTurnConfig();
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [api]);

  useEffect(() => {
    turnConfigRef.current = turnConfig;
  }, [turnConfig]);
  const remoteVideoRef = useRef(null);
  const viewportBoxRef = useRef(null);
  const touchMode = useRef(0);
  useEffect(() => { touchMode.current = touchButton; }, [touchButton]);

  useEffect(() => {
    sourcesRef.current = sources;
  }, [sources]);

  useEffect(() => {
    selectedSourceIdRef.current = selectedSourceId;
  }, [selectedSourceId]);

  useEffect(() => {
    hostInfoRef.current = hostInfo;
  }, [hostInfo]);

  // Changes from the Windows tray and the workspace must reach phone viewers alike.
  useEffect(() => {
    const source = sourcesRef.current.find(s => s.id === selectedSourceIdRef.current);
    const allowed = Boolean(source?.kind === 'screen' && source?.bounds && hostInfo?.allowRemoteControl);
    if (lastMetaRef.current) lastMetaRef.current.allowRemoteControl = allowed;
    const conn = internetHostConnRef.current;
    if (conn?.open && internetHostViewer) {
      conn.send({ type: 'host-control-state', allowRemoteControl: allowed });
    }
  }, [hostInfo?.allowRemoteControl, internetHostViewer]);

  const seenIncomingFileRef = useRef(new Set());
  const applyFileEvent = useCallback((evt) => {
    if (evt.status === 'awaiting-approval' && evt.direction === 'receive') {
      const key = `${evt.channel}:${evt.id}`;
      if (!seenIncomingFileRef.current.has(key)) {
        seenIncomingFileRef.current.add(key);
        playNotificationChime();
        api?.notify?.('Incoming File', `${evt.name} is waiting for your approval.`);
      }
    }
    setFileTransfers((prev) => {
      const index = prev.findIndex((t) => t.id === evt.id && t.channel === evt.channel);
      if (index < 0) return [evt, ...prev].slice(0, 40);
      const next = [...prev];
      next[index] = { ...prev[index], ...evt };
      return next;
    });
  }, [api]);

  const applyChatEvent = useCallback((msg) => {
    if (!msg?.id || !msg?.text) return;
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id && m.channel === msg.channel)) return prev;
      return [...prev, msg].slice(-200);
    });
    if (!msg.self) {
      playNotificationChime();
      api?.notify?.('AxonView Chat', `${msg.senderName || 'Remote device'}: ${String(msg.text).slice(0, 120)}`);
    }
  }, [api]);

  const getWebFiles = useCallback(() => {
    if (!webFilesRef.current) {
      webFilesRef.current = new WebFileTransfer({
        send: (msg) => {
          const ws = webWsRef.current;
          if (!ws || ws.readyState !== WebSocket.OPEN) return false;
          ws.send(JSON.stringify(msg));
          return true;
        },
        emit: (evt) => applyFileEvent({ ...evt, channel: 'viewer' }),
        // Phone apps stream incoming files to native storage through VeloxDevice.
        canReceive: () => !isNativeMobile || Boolean(nativeSinkRef.current),
        requireApproval: true,
        checkStorage: isNativeMobile && VeloxDevice ? (size) => checkPhoneStorage(VeloxDevice, size) : null,
        createSink: isNativeMobile ? nativeSinkRef.current : null,
      });
    }
    return webFilesRef.current;
  }, [applyFileEvent, isNativeMobile]);

  const getInternetViewerFiles = useCallback(() => {
    if (!internetViewerFilesRef.current) {
      internetViewerFilesRef.current = new WebFileTransfer({
        send: (msg) => {
          const conn = internetViewerConnRef.current;
          if (!conn || !conn.open) return false;
          conn.send(msg);
          return true;
        },
        emit: (evt) => applyFileEvent({ ...evt, channel: 'viewer' }),
        canReceive: () => (!isNativeMobile || Boolean(nativeSinkRef.current)) && hostInfoRef.current?.allowFileTransfer !== false,
        requireApproval: true,
        checkStorage: isNativeMobile && VeloxDevice ? (size) => checkPhoneStorage(VeloxDevice, size) : null,
        createSink: isNativeMobile ? nativeSinkRef.current : null,
        chunkSize: INTERNET_CHUNK_SIZE,
      });
    }
    return internetViewerFilesRef.current;
  }, [applyFileEvent, isNativeMobile]);

  const getInternetHostFiles = useCallback(() => {
    if (!internetHostFilesRef.current) {
      internetHostFilesRef.current = new WebFileTransfer({
        send: (msg) => {
          const conn = internetHostConnRef.current;
          if (!conn || !conn.open) return false;
          conn.send(msg);
          return true;
        },
        emit: (evt) => applyFileEvent({ ...evt, channel: 'host' }),
        canReceive: () => hostInfoRef.current?.allowFileTransfer !== false,
        chunkSize: INTERNET_CHUNK_SIZE,
      });
    }
    return internetHostFilesRef.current;
  }, [applyFileEvent]);

  const cleanupMediaExtras = useCallback(() => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch { /* ignore */ }
    setRecording(false);
    setRecordingPeerActive(false);
    setRecordingRequest(null);
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
    voiceSenderRef.current = null;
    voiceSenderPcRef.current = null;
    if (voiceAudioRef.current) voiceAudioRef.current.srcObject = null;
    setVoiceActive(false);
    setPeerVoiceActive(false);
  }, []);

  const cleanupInternetHostSession = useCallback(() => {
    if (internetOwner.current) {
      api.releaseInternet(internetOwner.current);
      internetOwner.current = null;
      epochRef.current++;
      sharing.current = false;
      setSwitching(false);
    }
    cleanupMediaExtras();
    const conn = internetHostConnRef.current;
    internetHostConnRef.current = null;
    internetHostFilesRef.current?.abortAll('Disconnected');
    stopStream(internetHostStreamRef.current);
    internetHostStreamRef.current = null;
    internetHostCallRef.current?.close();
    internetHostCallRef.current = null;
    if (conn?.open) {
      try { conn.send({ type: 'disconnected', reason: 'Host ended the session' }); } catch { /* already gone */ }
      setTimeout(() => conn.close(), 150);
    }
    setInternetHostViewer(null);
  }, [api, cleanupMediaExtras]);

  const cleanupInternetViewer = useCallback(() => {
    internetViewerFilesRef.current?.abortAll('Disconnected');
    if (internetViewerCallRef.current) {
      try {
        internetViewerCallRef.current.close();
      } catch {
        // Ignore
      }
      internetViewerCallRef.current = null;
    }
    if (internetViewerConnRef.current) {
      try {
        internetViewerConnRef.current.close();
      } catch {
        // Ignore
      }
      internetViewerConnRef.current = null;
    }
    if (internetViewerPeerRef.current) {
      try {
        internetViewerPeerRef.current.destroy();
      } catch {
        // Ignore
      }
      internetViewerPeerRef.current = null;
    }
  }, []);

  const refreshSources = useCallback(async (includeWindows = true) => {
    if (!api) return;
    setLoadingSources(true);
    try {
      const list = await api.getSources(includeWindows);
      setWindowsLoaded(includeWindows);
      setSources(list);
      sourcesRef.current = list;
      if (!hasInitializedSources.current) {
        hasInitializedSources.current = true;
        const id = list.find(s => s.kind === 'screen')?.id || '';
        selectedSourceIdRef.current = id;
        setSelectedSourceId(id);
      } else if (!sharing.current && !list.some(s => s.id === selectedSourceIdRef.current)) {
        selectedSourceIdRef.current = '';
        setSelectedSourceId('');
        setShareError('The previous source is unavailable. Select another window or screen.');
      }
    } catch {
      setShareError('Cannot list sources. Check screen recording permission and refresh.');
    } finally {
      setLoadingSources(false);
    }
  }, [api]);

  const cleanupHostRtc = useCallback(() => {
    if (!internetOwner.current) {
      epochRef.current++;
      sharing.current = false;
      setSwitching(false);
    }
    if (hostDcRef.current) {
      try {
        hostDcRef.current.close();
      } catch {
        // Ignore
      }
      hostDcRef.current = null;
    }
    if (hostPcRef.current) {
      try {
        hostPcRef.current.close();
      } catch {
        // Ignore
      }
      hostPcRef.current = null;
    }
    if (hostStreamRef.current) {
      hostStreamRef.current.getTracks().forEach((t) => t.stop());
      hostStreamRef.current = null;
    }
    cleanupMediaExtras();
  }, [cleanupMediaExtras]);

  const cleanupViewerRtc = useCallback(() => {
    if (viewerDcRef.current) {
      try {
        viewerDcRef.current.close();
      } catch {
        // Ignore
      }
      viewerDcRef.current = null;
    }
    if (viewerPcRef.current) {
      try {
        viewerPcRef.current.close();
      } catch {
        // Ignore
      }
      viewerPcRef.current = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.onplaying = null;
      remoteVideoRef.current.onerror = null;
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  const cleanupWebSocket = useCallback(() => {
    webFilesRef.current?.abortAll('Disconnected');
    if (webWsRef.current) {
      try {
        webWsRef.current.close();
      } catch {
        // Ignore
      }
      webWsRef.current = null;
    }
  }, []);

  const sendViewerSignal = useCallback(
    (msg) => {
      if (api) {
        api.viewerSendSignal(msg);
      } else if (webWsRef.current?.readyState === WebSocket.OPEN) {
        webWsRef.current.send(JSON.stringify(msg));
      }
    },
    [api]
  );

  const attachViewerStream = useCallback((attempt, stream, receiver) => {
    const video = remoteVideoRef.current;
    if (!attempt.isCurrent() || !video || !stream) return;
    // Ask for low-delay playout where supported. WebRTC still handles jitter.
    if (receiver?.track?.kind === 'video' && 'jitterBufferTarget' in receiver) {
      try { receiver.jitterBufferTarget = 0; } catch { /* WebView default */ }
    }
    const active = () => attempt.isCurrent() && video.srcObject === stream;
    const syncAudio = () => setStreamHasAudio(stream.getAudioTracks?.().length > 0);
    // PeerJS and LAN emit one event per track. Attach each stream only once.
    if (video.srcObject === stream) {
      syncAudio();
      return;
    }
    stream.addEventListener?.('addtrack', syncAudio);
    syncAudio();
    setAudioMuted(true);
    video.onplaying = () => {
      if (active() && video.readyState >= 2) attempt.firstFrame();
    };
    video.onerror = () => {
      if (active()) attempt.fail('Unable to play the shared screen.');
    };
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (active()) attempt.fail('The host stopped sharing its screen.');
    }, { once: true });
    video.muted = true;
    video.srcObject = stream;
    video.play().catch((err) => {
      if (active() && err.name !== 'AbortError') attempt.fail('Unable to play the shared screen.');
    });
  }, []);

  const handleIncomingViewerSignal = useCallback(
    async (attempt, msg) => {
      if (!attempt.isCurrent()) return;
      if (msg.type === 'disconnected') {
        attempt.fail(msg.reason || 'Disconnected by remote host.');
        return;
      }
      if (!attempt.authenticated) return;
      if (msg.type === 'offer') {
        cleanupViewerRtc();
        let pc;
        const current = () => attempt.isCurrent() && viewerPcRef.current === pc;
        try {
          pc = new RTCPeerConnection({ iceServers: [] });
          viewerPcRef.current = pc;
          setRemoteSourceInfo({
            kind: msg.sourceKind || 'screen',
            name: msg.sourceName || 'Remote Screen',
          });

          pc.onconnectionstatechange = () => {
            if (current()) attempt.mediaState(pc.connectionState);
          };
          pc.ondatachannel = (event) => {
            if (!current()) return;
            const dc = event.channel;
            viewerDcRef.current = dc;
            dc.onmessage = (dcEvent) => {
              if (!current() || viewerDcRef.current !== dc) return;
              try {
                const meta = JSON.parse(dcEvent.data);
                if (meta.type === 'source-meta') {
                  setRemoteSourceInfo({ kind: meta.kind, name: meta.name });
                  setRemoteAllowsControl(Boolean(meta.allowRemoteControl));
                  setRemoteAudio(Boolean(meta.audio));
                  setRemoteAnnotations(Boolean(meta.annotations));
                  setSupports60Fps(Boolean(meta.supports60Fps));
                }
              } catch {
                // Ignore malformed metadata.
              }
            };
          };
          pc.ontrack = (event) => {
            if (!current()) return;
            const incomingStream = event.streams[0];
            if (event.track?.kind === 'audio' && (!incomingStream || !incomingStream.getVideoTracks?.().length)) {
              const audioEl = voiceAudioRef.current;
              if (audioEl) {
                audioEl.srcObject = incomingStream || new MediaStream([event.track]);
                audioEl.play?.().catch(() => {});
              }
              return;
            }
            attachViewerStream(attempt, incomingStream, event.receiver);
          };
          pc.onicecandidate = (e) => {
            if (current() && e.candidate) {
              sendViewerSignal({ type: 'ice-candidate', candidate: e.candidate.toJSON() });
            }
          };

          await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
          if (!current()) return;
          for (const candidate of attempt.earlyCandidates || []) {
            await pc.addIceCandidate(candidate).catch(() => {});
          }
          attempt.earlyCandidates = [];
          if (!current()) return;
          const answer = await pc.createAnswer();
          if (!current()) return;
          await pc.setLocalDescription(answer);
          if (current()) sendViewerSignal({ type: 'answer', sdp: answer.sdp });
        } catch {
          if (!pc || current()) attempt.fail('Could not set up the screen stream. Try connecting again.');
        }
      } else if (msg.type === 'ice-candidate' && msg.candidate) {
        const pc = viewerPcRef.current;
        if (pc?.remoteDescription) {
          await pc.addIceCandidate(msg.candidate).catch(() => {});
        } else {
          attempt.earlyCandidates ??= [];
          if (attempt.earlyCandidates.length < 64) attempt.earlyCandidates.push(msg.candidate);
        }
      } else if (msg.type === 'host-control-state') {
        setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
      } else if (msg.type === 'clipboard') {
        onViewerMessageRef.current?.(msg);
      } else if (VIEWER_EXTRA_TYPES.has(msg.type)) {
        onViewerExtrasRef.current?.(msg);
      }
    },
    [attachViewerStream, cleanupViewerRtc, sendViewerSignal]
  );

  const stopSharing = useCallback((error = '') => {
    if (error) {
      setShareError(error);
      selectedSourceIdRef.current = '';
      setSelectedSourceId('');
    }
    api.setActiveBounds(null);
    if (internetOwner.current) cleanupInternetHostSession();
    else {
      cleanupHostRtc();
      setConnectedViewer(null);
      api.disconnectViewer();
    }
  }, [api, cleanupInternetHostSession, cleanupHostRtc]);

  const shareSource = useCallback(async (id, { conn, peer, replace } = {}) => {
    const epoch = ++epochRef.current;
    const current = () => epochRef.current === epoch;
    const internet = Boolean(conn);
    const streamRef = internet ? internetHostStreamRef : hostStreamRef;
    sharing.current = true;
    setSwitching(true);
    // Blank the previous track immediately while the host switches sources.
    if (replace) streamRef.current?.getVideoTracks().forEach(track => { track.enabled = false; });
    setShareError('');
    api.setActiveBounds(null);
    let next;
    try {
      const { source, stream, track, audioTrack } = await openSelectedSource(
        sourcesRef.current, id, navigator.mediaDevices, {
          audio: api?.platform === 'win32',
          maxFrameRate: allow60FpsRef.current ? 60 : 30,
        });
      next = stream;
      if (!current()) return;
      if (audioTrack) audioTrack.enabled = shareAudioRef.current;
      track.onended = () => {
        if (current()) stopSharing('Sharing stopped. Choose another source before reconnecting.');
      };
      const metadata = {
        type: 'source-meta', kind: source.kind, name: source.name,
        allowRemoteControl: Boolean(source.kind === 'screen' && source.bounds && hostInfoRef.current?.allowRemoteControl),
        allowClipboard: hostInfoRef.current?.allowClipboard !== false,
        audio: Boolean(audioTrack && shareAudioRef.current),
        annotations: Boolean(source.kind === 'screen' && source.bounds && allowAnnotationsRef.current),
        supports60Fps: Boolean(allow60FpsRef.current),
      };
      // Viewers may ask to switch to another display. Only full displays are listed.
      const displays = {
        type: 'displays',
        current: source.kind === 'screen' ? source.id : null,
        list: sourcesRef.current.filter(s => s.kind === 'screen').map(s => ({
          id: s.id, name: s.name, width: s.bounds?.width ?? null, height: s.bounds?.height ?? null,
        })),
      };
      const announce = () => {
        if (internet && conn.open) {
          conn.send(metadata);
          conn.send(displays);
        }
        if (!internet && hostDcRef.current?.readyState === 'open')
          hostDcRef.current.send(JSON.stringify(metadata));
        if (!internet) api.hostSendSignal(displays);
      };
      if (replace) {
        const pc = internet ? internetHostCallRef.current?.peerConnection : hostPcRef.current;
        const sender = pc?.getSenders().find(s => s.track?.kind === 'video');
        if (!sender) throw new Error('No active video sender');
        await sender.replaceTrack(track);
        if (!current()) return;
        // Keep PC audio flowing from the newly selected display when possible.
        const audioSender = pc.getTransceivers?.().find(t => t.receiver?.track?.kind === 'audio')?.sender
          || pc.getSenders().find(s => s.track?.kind === 'audio');
        if (audioSender) await audioSender.replaceTrack(audioTrack || null).catch(() => {});
        else audioTrack?.stop();
        stopStream(streamRef.current);
      } else if (internet) {
        const call = peer.call(conn.peer, stream, {
          metadata: { sourceKind: source.kind, sourceName: source.name },
        });
        if (!call) throw new Error('No media connection');
        internetHostCallRef.current = call;
        call.peerConnection?.addEventListener?.('track', (event) => {
          if (event.track?.kind !== 'audio') return;
          const audioEl = voiceAudioRef.current;
          if (audioEl) {
            audioEl.srcObject = event.streams[0] || new MediaStream([event.track]);
            audioEl.play?.().catch(() => {});
          }
        });
        call.on('error', () => {
          if (internetHostCallRef.current === call) stopSharing('Video connection failed. Select a source and reconnect.');
        });
      } else {
        const pc = new RTCPeerConnection({ iceServers: [] });
        hostPcRef.current = pc;
        const dc = pc.createDataChannel('input', { ordered: true });
        hostDcRef.current = dc;
        dc.onopen = announce;
        dc.onmessage = (event) => {
          if (hostPcRef.current !== pc || !hostInfoRef.current?.allowRemoteControl) return;
          try { api.injectInput(JSON.parse(event.data)); } catch { /* Ignore invalid input */ }
        };
        pc.addTrack(track, stream);
        if (audioTrack) pc.addTrack(audioTrack, stream);
        pc.ontrack = (event) => {
          if (hostPcRef.current !== pc || event.track?.kind !== 'audio') return;
          const audioEl = voiceAudioRef.current;
          if (audioEl) {
            audioEl.srcObject = event.streams[0] || new MediaStream([event.track]);
            audioEl.play?.().catch(() => {});
          }
        };
        pc.onicecandidate = ({ candidate }) => {
          if (candidate && hostPcRef.current === pc)
            api.hostSendSignal({ type: 'ice-candidate', candidate: candidate.toJSON() });
        };
        const offer = await pc.createOffer();
        if (!current()) return;
        await pc.setLocalDescription(offer);
        if (!current()) return;
        api.hostSendSignal({ type: 'offer', sdp: offer.sdp, sourceKind: source.kind, sourceName: source.name });
      }
      if (track.readyState === 'ended') throw new Error('Capture ended');
      streamRef.current = stream;
      hostAudioTrackRef.current = audioTrack && audioTrack.readyState !== 'ended' ? audioTrack : null;
      lastMetaRef.current = metadata;
      next = null;
      selectedSourceIdRef.current = id;
      setSelectedSourceId(id);
      api.setActiveBounds(source.kind === 'screen' ? source.bounds : null);
      announce();
    } catch {
      if (current()) stopSharing('Sharing stopped. We could not share that source. Select a window or screen and reconnect.');
    } finally {
      stopStream(next);
      if (current()) setSwitching(false);
    }
  }, [api, stopSharing]);

  const handleSelectSource = (source) => {
    if (switching) return;
    if (sharing.current) {
      shareSource(source.id, { replace: true, conn: internetHostConnRef.current });
    } else {
      setShareError('');
      selectedSourceIdRef.current = source.id;
      setSelectedSourceId(source.id);
    }
  };

  // A desktop host listens immediately. LAN-only viewers can skip PeerJS.
  useEffect(() => {
    if (!isElectron) return;
    let active = true;
    loadPeer().then(Peer => {
      if (active) setHostPeer(() => Peer);
    }).catch(() => {
      if (active) setInternetHostStatus('error');
    });
    return () => { active = false; };
  }, [isElectron]);

  // Internet Host (PeerJS) listener — allows phone/PC on ANY Wi-Fi or mobile data to connect
  useEffect(() => {
    if (!api || !internetDeviceId || !HostPeer) return undefined;

    let disposed = false;
    setInternetHostStatus('connecting');
    const peer = new HostPeer(`${PEER_PREFIX}${internetDeviceId}`, {
      config: { iceServers: buildIceServers(turnConfigRef.current) },
    });
    internetHostPeerRef.current = peer;

    peer.on('open', () => {
      if (!disposed) setInternetHostStatus('online');
    });

    peer.on('error', (err) => {
      if (disposed) return;
      if (err?.type === 'unavailable-id') {
        const fresh = generateNineDigitId();
        saveDeviceId(fresh);
        setInternetDeviceId(fresh);
        return;
      }
      setInternetHostStatus('error');
    });

    peer.on('disconnected', () => {
      if (!disposed && !peer.destroyed) {
        setInternetHostStatus('connecting');
        try {
          peer.reconnect();
        } catch {
          // Ignore
        }
      }
    });

    peer.on('connection', (conn) => {
      let authenticated = false;
      let pendingReqId = null;

      const owner = crypto.randomUUID();
      let requested = false;
      let fileReceiveLimit;
      const promoteViewer = (viewerName) => {
        if (disposed || !conn.open || internetOwner.current !== owner) return;
        authenticated = true;
        internetHostConnRef.current = conn;
        setInternetHostViewer({
          address: 'Internet',
          fileReceiveLimit,
          name: viewerName,
          mode: 'internet',
          connectedAt: Date.now(),
        });
        conn.send({
          type: 'auth-ok',
          fileReceiveLimit: MAX_RECEIVE_BYTES,
          hostName: hostInfoRef.current?.hostname || 'AxonView PC',
          allowRemoteControl: Boolean(hostInfoRef.current?.allowRemoteControl),
          allowFileTransfer: hostInfoRef.current?.allowFileTransfer !== false,
          allowClipboard: hostInfoRef.current?.allowClipboard !== false,
        });
        api?.logActivity?.({ event: 'session-start', detail: 'Internet viewer connected', peer: viewerName, transport: 'Internet' });
        shareSource(selectedSourceIdRef.current, { conn, peer });
      };

      conn.on('data', async (msg) => {
        if (disposed || !conn.open || !msg || typeof msg !== 'object') return;

        if (msg.type === 'auth') {
          if (requested) return;
          requested = true;
          const limiter = internetPinLimiterRef.current;
          const lockoutSec = limiter.remainingLockoutSec(conn.peer);
          if (lockoutSec > 0) {
            conn.send({
              type: 'auth-fail',
              reason: `Too many failed PIN attempts. Try again in ${lockoutSec}s.`,
            });
            setTimeout(() => {
              try { conn.close(); } catch { /* Ignore */ }
            }, 150);
            return;
          }
          const expectedPin = String(hostInfoRef.current?.pin || '').trim();
          if (!constantTimePinEqual(msg.pin, expectedPin)) {
            const { globalLocked } = limiter.recordFailure(conn.peer);
            api?.logActivity?.({ event: 'auth-failed', detail: 'Invalid session PIN', peer: conn.peer, transport: 'Internet' });
            conn.send({ type: 'auth-fail', reason: 'Invalid session PIN' });
            if (globalLocked) {
              api?.notify?.('AxonView Security Alert', 'Repeated invalid PIN attempts paused Internet access for 5 minutes.');
            }
            setTimeout(() => {
              try {
                conn.close();
              } catch {
                // Ignore
              }
            }, 150);
            return;
          }
          if (hostInfoRef.current?.totpEnabled && api?.verifyTotp) {
            const check = await api.verifyTotp(msg.totp);
            if (!check?.ok) {
              limiter.recordFailure(conn.peer);
              api?.logActivity?.({ event: 'auth-2fa-failed', detail: check?.reason || 'Invalid 2FA code', peer: conn.peer, transport: 'Internet' });
              conn.send({ type: 'auth-fail', reason: check?.reason || 'Two-factor authentication code required.' });
              setTimeout(() => { try { conn.close(); } catch { /* Ignore */ } }, 150);
              return;
            }
          }
          limiter.clear(conn.peer);

          const reserved = await api.reserveInternet(owner).catch(() => false);
          if (disposed || !conn.open) {
            if (reserved) api.releaseInternet(owner);
            return;
          }
          if (!reserved) {
            conn.send({ type: 'auth-fail', reason: 'Host is busy with another viewer or request.' });
            setTimeout(() => conn.close(), 150);
            return;
          }
          internetOwner.current = owner;
          fileReceiveLimit = msg.fileReceiveLimit;
          const viewerName = String(msg.viewerName || 'Remote Device').slice(0, 64);
          if (hostInfoRef.current?.requireApproval === false) {
            promoteViewer(viewerName);
            return;
          }

          const reqId = `net-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          pendingReqId = reqId;
          const expiresAt = Date.now() + 45000;
          const timer = setTimeout(() => {
            if (!internetPendingRef.current.has(reqId)) return;
            internetPendingRef.current.delete(reqId);
            pendingReqId = null;
            cleanupInternetHostSession();
            try {
              conn.send({
                type: 'auth-fail',
                reason: 'Connection request timed out (no response from host).',
              });
              setTimeout(() => conn.close(), 150);
            } catch {
              // Ignore
            }
            setIncomingRequest((prev) => (prev?.requestId === reqId ? null : prev));
            api.flashWindow(false);
          }, 45000);

          internetPendingRef.current.set(reqId, {
            conn,
            timer,
            accept: () => {
              pendingReqId = null;
              promoteViewer(viewerName);
            },
            reject: () => {
              pendingReqId = null;
              cleanupInternetHostSession();
              try {
                conn.send({ type: 'auth-fail', reason: 'Connection was declined by the host.' });
                setTimeout(() => conn.close(), 150);
              } catch {
                // Ignore
              }
            },
          });

          conn.send({
            type: 'auth-pending',
            requestId: reqId,
            hostName: hostInfoRef.current?.hostname || 'AxonView PC',
            timeoutSec: 45,
          });
          api.flashWindow(true);
          playNotificationChime();
          api?.notify?.('Incoming Connection Request', `${viewerName} wants to connect via Internet ID.`);
          setIncomingRequest({
            requestId: reqId,
            name: viewerName,
            address: 'Internet',
            source: 'internet',
            expiresAt,
          });
          return;
        }

        if (!authenticated || internetHostConnRef.current !== conn || internetOwner.current !== owner) return;
        if (handleHostExtrasRef.current?.(msg)) return;
        if (msg.type === 'clipboard' && typeof msg.text === 'string' && msg.text.length <= 8192) {
          setClipboardOffer({ channel: 'host', text: msg.text });
          return;
        }
        if (msg.type === 'input') {
          if (hostInfoRef.current?.allowRemoteControl && msg.event) {
            api.injectInput({ ...msg.event, __internetAuthorized: true });
          }
          return;
        }

        if (msg.type === 'chat-message') {
          const text = String(msg.text || '').trim().slice(0, 2000);
          if (!text) return;
          applyChatEvent({
            id: typeof msg.id === 'string' ? msg.id.slice(0, 64) : `c${Date.now()}`,
            senderName: String(msg.senderName || 'Remote Device').slice(0, 64),
            text,
            timestamp: Number.isFinite(Number(msg.timestamp)) ? Number(msg.timestamp) : Date.now(),
            channel: 'host',
            self: false,
          });
          return;
        }

        if (typeof msg.type === 'string' && msg.type.startsWith('file-')) {
          getInternetHostFiles().handleMessage(msg);
        }
      });

      conn.on('close', () => {
        if (pendingReqId) {
          const entry = internetPendingRef.current.get(pendingReqId);
          if (entry) {
            clearTimeout(entry.timer);
            internetPendingRef.current.delete(pendingReqId);
            setIncomingRequest((prev) => (prev?.requestId === pendingReqId ? null : prev));
            api.flashWindow(false);
          }
          pendingReqId = null;
        }
        if (internetOwner.current === owner) {
          cleanupInternetHostSession();
        }
      });
    });

    return () => {
      disposed = true;
      for (const [, entry] of internetPendingRef.current.entries()) {
        clearTimeout(entry.timer);
      }
      internetPendingRef.current.clear();
      setIncomingRequest(prev => prev?.source === 'internet' ? null : prev);
      cleanupInternetHostSession();
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      internetHostPeerRef.current = null;
    };
  }, [
    api,
    applyChatEvent,
    cleanupInternetHostSession,
    getInternetHostFiles,
    HostPeer,
    internetDeviceId,
    shareSource,
  ]);

  // Electron loads encrypted relay settings after the host has registered its
  // Internet ID, and users can edit them at any time. PeerJS reads
  // options.config for every new connection, so update it in place instead of
  // re-registering the ID (which would drop a live session).
  useEffect(() => {
    const peer = internetHostPeerRef.current;
    if (!peer?.options || peer.destroyed) return;
    peer.options.config = { ...(peer.options.config || {}), iceServers: buildIceServers(turnConfig) };
  }, [turnConfig, HostPeer, internetDeviceId]);

  // Electron IPC listeners
  useEffect(() => {
    if (!api) return undefined;

    api.getInfo().then((info) => {
      setHostInfo(info);
      if (info.viewer) setConnectedViewer(info.viewer);
      if (Array.isArray(info.pendingRequests) && info.pendingRequests.length > 0) {
        setIncomingRequest(info.pendingRequests[0]);
      }
    });
    refreshSources(false);

    const unsubState = api.onHostState((info) => setHostInfo(info));
    const unsubJoined = api.onHostViewerJoined((viewer) => {
      setConnectedViewer(viewer);
      shareSource(selectedSourceIdRef.current);
    });
    const unsubLeft = api.onHostViewerLeft(() => {
      setConnectedViewer(null);
      cleanupHostRtc();
    });
    const earlyIce = new WeakMap();
    const unsubHostSignal = api.onHostSignal(async (msg) => {
      if (msg.type === 'clipboard' && typeof msg.text === 'string' && msg.text.length <= 8192) {
        setClipboardOffer({ channel: 'host', text: msg.text });
        return;
      }
      if (handleHostExtrasRef.current?.(msg)) return;
      const pc = hostPcRef.current;
      if (!pc) return;
      if (msg.type === 'answer') {
        try {
          await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
          for (const candidate of earlyIce.get(pc) || []) await pc.addIceCandidate(candidate).catch(() => {});
          earlyIce.delete(pc);
        } catch {
          if (hostPcRef.current === pc) stopSharing('Unable to start video. Select a source and reconnect.');
        }
      } else if (msg.type === 'ice-candidate' && msg.candidate) {
        try {
          if (pc.remoteDescription) await pc.addIceCandidate(msg.candidate);
          else {
            const waiting = earlyIce.get(pc) || [];
            if (waiting.length < 64) waiting.push(msg.candidate);
            earlyIce.set(pc, waiting);
          }
        } catch {
          // Ignore stale candidate
        }
      }
    });

    const unsubFile = api.onFileEvent(applyFileEvent);
    const unsubChat = api.onChatEvent(applyChatEvent);
    const unsubIncoming = api.onHostIncomingRequest((req) => {
      playNotificationChime();
      api?.notify?.('Incoming Connection Request', `${req?.name || 'Remote device'} wants to connect via LAN.`);
      setIncomingRequest(req);
    });
    const unsubIncomingCancelled = api.onHostIncomingCancelled(({ requestId }) => {
      setIncomingRequest((prev) => (prev && prev.requestId === requestId ? null : prev));
    });
    const unsubUpdater = api.onUpdaterStatus((payload) => {
      if (payload) setUpdaterState(payload);
    });

    return () => {
      unsubState();
      unsubJoined();
      unsubLeft();
      unsubHostSignal();
      unsubFile();
      unsubChat();
      unsubIncoming();
      unsubIncomingCancelled();
      unsubUpdater();
      if (sharing.current && !internetOwner.current) api.disconnectViewer();
      cleanupHostRtc();
    };
  }, [
    api,
    applyChatEvent,
    applyFileEvent,
    cleanupHostRtc,
    refreshSources,
    shareSource,
    stopSharing,
  ]);

  // Countdown timer for the Accept / Reject incoming connection dialog
  useEffect(() => {
    if (!incomingRequest?.expiresAt) {
      setApprovalCountdown(0);
      return undefined;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((incomingRequest.expiresAt - Date.now()) / 1000));
      setApprovalCountdown(remaining);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [incomingRequest]);

  // Cleanup WebSocket & PeerJS on unmount in mobile/browser mode
  useEffect(() => () => {
    viewerSessionRef.current?.stop();
    viewerSessionRef.current = null;
  }, []);

  const waitForHostApproval = useCallback((attempt, msg) => {
    if (attempt.authenticated) return;
    const seconds = Math.min(60, Math.max(1, Number(msg.timeoutSec) || 45));
    setWaitingHostName(msg.hostName || 'the host PC');
    attempt.timeout((seconds + 5) * 1000, 'Timed out waiting for the host to accept.');
  }, []);

  // The main process tags each event with the ID of the socket that produced it.
  // A late close or offer from a cancelled attempt must never affect the new one.
  useEffect(() => {
    if (!api) return undefined;
    const currentAttempt = (event) => {
      const attempt = viewerSessionRef.current?.current;
      return viewerTransportRef.current === 'lan' && attempt?.id === event?.attemptId ? attempt : null;
    };
    const offSignal = api.onViewerSignal((msg) => {
      const attempt = currentAttempt(msg);
      if (!attempt) return;
      if (!attempt.authenticated && msg.type !== 'disconnected') {
        // IPC signals may arrive just before the connectHost promise resolves.
        if (attempt.pendingSignals.length < 64) attempt.pendingSignals.push(msg);
        return;
      }
      handleIncomingViewerSignal(attempt, msg);
    });
    const offStatus = api.onViewerStatus((st) => {
      const attempt = currentAttempt(st);
      if (attempt && st.state === 'pending') waitForHostApproval(attempt, st);
    });
    const offClosed = api.onViewerClosed((event) => {
      currentAttempt(event)?.fail('Connection to the host closed.', event.unexpected === true);
    });
    return () => {
      offSignal();
      offStatus();
      offClosed();
    };
  }, [api, handleIncomingViewerSignal, waitForHostApproval]);

  const approveViewer = (attempt, msg) => {
    if (!attempt.isCurrent() || attempt.authenticated) return;
    attempt.approve();
    setWaitingHostName('');
    setRemoteHostName(msg.hostName || (connectMode === 'lan' ? remoteIp : formatDeviceId(remoteDeviceId)));
    setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
    setLinkReady(true);
    onViewerMessageRef.current?.({ ...msg, type: 'auth-ok' });
    const preset = settingsRef.current.videoPreset || 'auto';
    if (preset !== 'auto' || settingsRef.current.prefer60Fps) {
      sendToHost({ type: 'quality', mode: preset, prefer60Fps: Boolean(settingsRef.current.prefer60Fps) });
    }
  };

  const viewerAuth = () => ({
    type: 'auth',
    pin: remotePin.trim(),
    ...(remoteTotp.trim() ? { totp: remoteTotp.trim() } : {}),
    viewerName: isNativeMobile
      ? nativeDeviceName(Capacitor.getPlatform())
      : api ? hostInfoRef.current?.hostname || 'Desktop PC' : 'Web Browser',
    // Phone apps save incoming files through native storage (up to 512 MiB each).
    fileReceiveLimit: isNativeMobile && !nativeSinkRef.current ? 0 : MAX_RECEIVE_BYTES,
  });

  // Browser LAN and PeerJS use the same approval, file and chat protocol.
  const handleViewerData = (attempt, msg) => {
    if (!attempt.isCurrent() || !msg || typeof msg !== 'object') return;
    if (msg.type === 'auth-pending') {
      waitForHostApproval(attempt, msg);
    } else if (msg.type === 'auth-ok') {
      approveViewer(attempt, msg);
    } else if (msg.type === 'auth-fail' || msg.type === 'disconnected') {
      attempt.fail(msg.reason || 'The host ended the connection.');
    } else if (!attempt.authenticated) {
      return;
    } else if (msg.type === 'source-meta') {
      setRemoteSourceInfo({ kind: msg.kind || 'screen', name: msg.name || 'Remote Screen' });
      setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
      setRemoteAudio(Boolean(msg.audio));
      setRemoteAnnotations(Boolean(msg.annotations));
      setSupports60Fps(Boolean(msg.supports60Fps));
      if (typeof msg.allowClipboard === 'boolean') setRemoteAllowsClipboard(msg.allowClipboard);
    } else if (typeof msg.type === 'string' && msg.type.startsWith('file-')) {
      const files = connectMode === 'internet' ? getInternetViewerFiles() : getWebFiles();
      files.handleMessage(msg);
    } else if (msg.type === 'chat-message') {
      const text = String(msg.text || '').trim().slice(0, 2000);
      if (!text) return;
      applyChatEvent({
        id: typeof msg.id === 'string' ? msg.id : `c${Date.now()}${Math.random()}`,
        senderName: String(msg.senderName || 'Remote PC').slice(0, 64),
        text,
        timestamp: Number.isFinite(Number(msg.timestamp)) ? Number(msg.timestamp) : Date.now(),
        channel: 'viewer',
        self: false,
      });
    } else if (connectMode === 'lan' || msg.type === 'clipboard' || msg.type === 'host-control-state' ||
        VIEWER_EXTRA_TYPES.has(msg.type)) {
      return handleIncomingViewerSignal(attempt, msg);
    }
  };

  const connectViaBrowserWebSocket = async (attempt) => {
    const url = lanUrl(remoteIp, remotePort);
    attempt.timeout(60000, 'Local network access was not granted in time.');
    await requestLanAccess();
    if (!attempt.isCurrent()) return;
    const ws = new WebSocket(url);
    webWsRef.current = ws;
    attempt.timeout(10000, 'Could not reach the PC. Check its LAN address and network connection.', attempt.isRetry);
    ws.onopen = () => {
      if (attempt.isCurrent()) ws.send(JSON.stringify(viewerAuth()));
    };
    ws.onmessage = (event) => {
      if (!attempt.isCurrent()) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      return handleViewerData(attempt, msg);
    };
    ws.onerror = () => {
      // Browsers report close after error. Only an abnormal close can trigger a retry.
      if (!attempt.playing) attempt.fail('Could not open a secure LAN connection. Check the address and certificate.', attempt.isRetry);
    };
    ws.onclose = (event) => attempt.fail('Connection to the host closed.', event?.code === 1006);
  };

  const connectViaInternet = async (attempt) => {
    const targetPeerId = normalizePeerId(remoteDeviceId);
    if (!targetPeerId || !/^\d{9}$/.test(targetPeerId.slice(PEER_PREFIX.length))) {
      attempt.fail('Please enter the PC’s 9-digit Internet ID.');
      return;
    }

    const Peer = await loadPeer();
    if (!attempt.isCurrent()) return;
    // A fresh local ID skips the signaling server's ID allocation request.
    const id = globalThis.crypto?.randomUUID?.();
    const options = { config: { iceServers: buildIceServers(turnConfigRef.current), iceCandidatePoolSize: 1 } };
    const peer = id ? new Peer(`viewer-${id}`, options) : new Peer(options);
    internetViewerPeerRef.current = peer;
    peer.on('error', (err) => {
      // PeerJS signaling can go offline without interrupting a live P2P session.
      if (attempt.playing && ['network', 'disconnected', 'socket-closed', 'socket-error'].includes(err?.type)) return;
      attempt.fail(err?.type === 'peer-unavailable'
        ? 'That PC is offline or the Internet ID is incorrect.'
        : err?.message || 'Internet signaling failed. Check your connection.',
      // While reconnecting after a network switch, keep retrying transient errors.
      attempt.isRetry && RETRY_NETWORK_ERRORS.includes(err?.type));
    });

    peer.on('call', (call) => {
      if (!attempt.isCurrent() || !attempt.authenticated || call.peer !== targetPeerId || internetViewerCallRef.current) {
        call.close();
        return;
      }
      internetViewerCallRef.current = call;
      if (call.metadata) {
        setRemoteSourceInfo({
          kind: call.metadata.sourceKind || 'screen',
          name: call.metadata.sourceName || 'Remote Screen',
        });
      }
      call.on('stream', (stream) => {
        const receiver = call.peerConnection?.getReceivers?.().find(r => r.track?.kind === 'video');
        attachViewerStream(attempt, stream, receiver);
      });
      call.peerConnection?.addEventListener?.('track', (event) => {
        if (!attempt.isCurrent() || event.track?.kind !== 'audio') return;
        const incomingStream = event.streams[0];
        if (incomingStream?.getVideoTracks?.().length) return;
        const audioEl = voiceAudioRef.current;
        if (audioEl) {
          audioEl.srcObject = incomingStream || new MediaStream([event.track]);
          audioEl.play?.().catch(() => {});
        }
      });
      call.on('iceStateChanged', (state) => attempt.mediaState(state));
      call.on('error', () => attempt.fail('The video connection was lost.', call.peerConnection?.iceConnectionState === 'failed'));
      call.on('close', () => attempt.fail('The host stopped sharing its screen.'));
      try {
        call.answer();
      } catch {
        attempt.fail('Could not start the remote screen.');
      }
    });

    peer.on('open', () => {
      if (!attempt.isCurrent() || internetViewerConnRef.current) return;
      const conn = peer.connect(targetPeerId, { reliable: true });
      if (!conn) {
        attempt.fail('Unable to reach the remote PC.');
        return;
      }
      internetViewerConnRef.current = conn;
      conn.on('open', () => {
        if (attempt.isCurrent()) conn.send(viewerAuth());
      });
      conn.on('data', (msg) => handleViewerData(attempt, msg));
      conn.on('error', () => attempt.fail('Connection to the host failed.', conn.peerConnection?.iceConnectionState === 'failed'));
      conn.on('close', () => attempt.fail('Connection to the host closed.'));
    });
  };

  const openViewer = async (attempt) => {
    if (connectMode === 'internet') return connectViaInternet(attempt);
    if (!api) return connectViaBrowserWebSocket(attempt);
    attempt.pendingSignals = [];
    const res = await api.connectHost({
      attemptId: attempt.id,
      host: remoteIp,
      port: remotePort,
      pin: remotePin,
      totp: remoteTotp.trim(),
      viewerName: hostInfo?.hostname,
    });
    if (!attempt.isCurrent()) return;
    if (!res.ok) {
      attempt.fail(res.error || 'Unable to connect.');
      return;
    }
    approveViewer(attempt, res);
    for (const msg of attempt.pendingSignals) handleIncomingViewerSignal(attempt, msg);
    attempt.pendingSignals = [];
  };

  const handleConnectRemote = (e) => {
    e.preventDefault();
    if (viewerSessionRef.current) return;
    viewerTransportRef.current = connectMode;
    setViewerError('');
    if (!/^\d{6}$/.test(remotePin.trim())) {
      setViewerError('Enter the six digits shown on the host PC.');
      return;
    }
    setViewerStatus('connecting');
    setReconnecting(false);
    setReconnectInfo(null);
    // Reuse the original target during a retry even if the form has been edited.
    const session = createViewerSession({
      open: openViewer,
      // Smart reconnection: up to three fresh attempts after a network switch.
      // Each attempt authenticates again and waits for host approval.
      maxRetries: 3,
      retryDelay: (n) => [1500, 3000, 6000][n - 1] || 6000,
      isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
      close: () => {
        setRemoteFileReceiveLimit(undefined);
        if (connectMode === 'internet') cleanupInternetViewer();
        else if (api) api.disconnectHost().catch(() => {});
        else cleanupWebSocket();
        cleanupViewerRtc();
        setLinkReady(false);
        setWaitingHostName('');
        setRemoteDisplays([]);
        setRemoteDisplayCurrent(null);
        setDisplayPending(false);
        setAnnotating(false);
        setRemoteAudio(false);
        setStreamHasAudio(false);
        setAudioMuted(true);
        setRemoteAnnotations(false);
        setPeerVoiceActive(false);
        setRecordingPeerActive(false);
        setClipboardImageOffer(null);
        stopLocalRecording(false);
        if (voiceStreamRef.current) {
          voiceStreamRef.current.getTracks().forEach((t) => t.stop());
          voiceStreamRef.current = null;
        }
        voiceSenderRef.current = null;
        voiceSenderPcRef.current = null;
        if (voiceAudioRef.current) voiceAudioRef.current.srcObject = null;
        setVoiceActive(false);
        zoomRef.current = NO_ZOOM;
        setZoomState(NO_ZOOM);
      },
      onConnected: () => {
        setReconnecting(false);
        setReconnectInfo(null);
        setViewerStatus('connected');
      },
      onRetry: (attemptNumber, max) => {
        setReconnecting(true);
        setReconnectInfo({ attempt: attemptNumber, max });
        setViewerStatus('connecting');
      },
      onFailure: (reason) => {
        viewerSessionRef.current = null;
        setReconnecting(false);
        setReconnectInfo(null);
        setViewerStatus('error');
        setViewerError(reason);
      },
    });
    viewerSessionRef.current = session;
    session.start();
  };

  const handleDisconnectRemote = () => {
    viewerSessionRef.current?.stop();
    viewerSessionRef.current = null;
    setReconnecting(false);
    setReconnectInfo(null);
    setViewerStatus('idle');
    setViewerError('');
  };

  const handleRespondIncoming = async (accepted) => {
    if (!api || !incomingRequest) return;
    const req = incomingRequest;
    setIncomingRequest(null);
    api.flashWindow(false);

    if (req.source === 'internet') {
      const entry = internetPendingRef.current.get(req.requestId);
      if (!entry) return;
      clearTimeout(entry.timer);
      internetPendingRef.current.delete(req.requestId);
      if (accepted) entry.accept();
      else entry.reject();
      return;
    }

    await api.respondToRequest(req.requestId, accepted);
  };

  const sendControlEvent = (evt) => {
    if (
      viewerStatus !== 'connected' ||
      !controlActive ||
      !remoteAllowsControl ||
      remoteSourceInfo.kind !== 'screen'
    ) {
      return;
    }
    // Confirm phone taps and clicks with a short haptic pulse.
    if (evt.kind === 'mousedown' && settingsRef.current.haptics && coarsePointer) {
      hapticsRef.current ??= createHaptics({ native: isNativeMobile ? VeloxDevice : null });
      hapticsRef.current.tap(evt.button === 2 ? 'medium' : 'light');
    }
    if (viewerTransportRef.current === 'internet') {
      if (internetViewerConnRef.current?.open) {
        internetViewerFilesRef.current?.prioritizeInput();
        internetViewerConnRef.current.send({ type: 'input', event: evt });
      }
      return;
    }
    if (viewerDcRef.current?.readyState === 'open') {
      viewerDcRef.current.send(JSON.stringify(evt));
    } else {
      sendViewerSignal({ type: 'input', event: evt });
    }
  };

  // ---- Viewer comfort helpers: zoom, touchpad cursor, extras channel ----
  const updateZoom = (compute) => {
    const box = stageRef.current?.getBoundingClientRect?.();
    if (!box || !box.width) return;
    const next = compute(zoomRef.current, box);
    if (next === zoomRef.current) return;
    zoomRef.current = next;
    setZoomState(next);
  };
  const applyPinch = (step) => updateZoom((z, box) => pinchStep(z, step, box));
  const zoomBy = (factor) => updateZoom((z, box) => zoomAt(z, factor, box.width / 2, box.height / 2, box.width, box.height));
  const resetZoom = () => updateZoom(() => NO_ZOOM);

  // Position of a normalized remote point inside the unzoomed stage.
  const stagePoint = (point, box) => {
    const video = remoteVideoRef.current;
    if (!video?.videoWidth || !box?.width) return null;
    const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight);
    const fw = video.videoWidth * scale;
    const fh = video.videoHeight * scale;
    return { x: (box.width - fw) / 2 + point.nx * fw, y: (box.height - fh) / 2 + point.ny * fh };
  };
  const moveTouchpadCursor = (next) => {
    cursorRef.current = next;
    setCursor(next);
    updateZoom((z, box) => {
      const p = stagePoint(next, box);
      return p ? revealPoint(z, p.x, p.y, box.width, box.height) : z;
    });
  };

  // Session extras (quality, displays, annotations) use the same authenticated
  // channel as chat: PeerJS data for Internet ID, the WSS socket for LAN.
  const sendToHost = (msg) => {
    if (viewerTransportRef.current === 'internet') {
      const conn = internetViewerConnRef.current;
      if (!conn?.open) return false;
      conn.send(msg);
      return true;
    }
    sendViewerSignal(msg);
    return true;
  };
  const sendToViewer = (msg) => {
    if (internetOwner.current) {
      const conn = internetHostConnRef.current;
      if (conn?.open) conn.send(msg);
    } else {
      api?.hostSendSignal(msg);
    }
  };
  const resendSourceMeta = (patch) => {
    if (!lastMetaRef.current || !sharing.current) return;
    const source = sourcesRef.current.find(s => s.id === selectedSourceIdRef.current);
    const meta = {
      ...lastMetaRef.current,
      ...patch,
      allowRemoteControl: Boolean(source?.kind === 'screen' && source?.bounds && hostInfoRef.current?.allowRemoteControl),
    };
    lastMetaRef.current = meta;
    if (internetOwner.current) {
      if (internetHostConnRef.current?.open) internetHostConnRef.current.send(meta);
    } else if (hostDcRef.current?.readyState === 'open') {
      hostDcRef.current.send(JSON.stringify(meta));
    }
  };

  handleHostExtrasRef.current = (msg) => {
    switch (msg?.type) {
      case 'quality': {
        const mode = normalizePreset(msg.mode);
        const prefer60Fps = Boolean(msg.prefer60Fps);
        hostQualityRef.current = mode;
        hostPrefer60Ref.current = prefer60Fps;
        applyQualityToPeer(hostPcRef.current || internetHostCallRef.current?.peerConnection, mode, {
          prefer60Fps,
          allow60Fps: allow60FpsRef.current,
        });
        return true;
      }
      case 'display-request': {
        const id = typeof msg.id === 'string' ? msg.id : '';
        const target = sourcesRef.current.find(s => s.id === id && s.kind === 'screen');
        if (!target || !sharing.current) {
          sendToViewer({ type: 'display-response', ok: false, reason: 'That display is not available.' });
        } else if (id === selectedSourceIdRef.current) {
          sendToViewer({ type: 'display-response', ok: true, id });
        } else if (displayRequestRef.current) {
          sendToViewer({ type: 'display-response', ok: false, reason: 'Another display request is waiting for the host.' });
        } else {
          const viewer = (connectedViewer || internetHostViewer)?.name || 'The viewer';
          const request = { id, name: target.name, viewer, expiresAt: Date.now() + 30000 };
          displayRequestRef.current = request;
          setDisplayRequest(request);
          playNotificationChime();
          api?.notify?.('Display request', `${viewer} asks to see ${target.name}.`);
        }
        return true;
      }
      case 'annotation':
        if (allowAnnotationsRef.current && sharing.current) api?.annotate?.(msg.shape);
        return true;
      case 'annotation-clear':
        api?.clearAnnotations?.();
        return true;
      case 'clipboard-image':
        if (allowClipboardRef.current && typeof msg.dataUrl === 'string' && msg.dataUrl.startsWith('data:image/png;base64,') && msg.dataUrl.length <= 860000) {
          setClipboardImageOffer({ channel: 'host', dataUrl: msg.dataUrl });
        }
        return true;
      case 'recording-request':
        setRecordingRequest({ from: (connectedViewer || internetHostViewer)?.name || 'The viewer', role: 'host' });
        playNotificationChime();
        return true;
      case 'recording-response':
        if (msg.accepted) {
          api?.logActivity?.({ event: 'recording-consent', detail: 'Viewer approved recording' });
          beginLocalRecording();
        } else {
          setViewerNotice('The viewer declined recording.');
        }
        return true;
      case 'recording-stop':
        stopLocalRecording(false);
        setRecordingPeerActive(false);
        return true;
      case 'voice-state':
        setPeerVoiceActive(Boolean(msg.active));
        return true;
      case 'voice-offer':
        handleVoiceOffer(msg, 'host');
        return true;
      case 'voice-answer':
        handleVoiceAnswer(msg);
        return true;
      default:
        return false;
    }
  };

  const respondDisplayRequest = (accepted) => {
    const request = displayRequestRef.current;
    displayRequestRef.current = null;
    setDisplayRequest(null);
    if (!request) return;
    if (!accepted || !sharing.current || switching) {
      sendToViewer({ type: 'display-response', ok: false, reason: accepted ? 'The host could not switch displays.' : 'The host declined the request.' });
      return;
    }
    sendToViewer({ type: 'display-response', ok: true, id: request.id });
    setSourceKind('screen');
    shareSource(request.id, { replace: true, conn: internetHostConnRef.current });
  };

  onViewerExtrasRef.current = (msg) => {
    if (msg.type === 'displays') {
      setRemoteDisplays(cleanDisplays(msg.list));
      setRemoteDisplayCurrent(typeof msg.current === 'string' ? msg.current : null);
    } else if (msg.type === 'display-response') {
      setDisplayPending(false);
      if (!msg.ok) setViewerNotice(String(msg.reason || 'The host declined the display request.').slice(0, 160));
    } else if (msg.type === 'clipboard-image' && remoteAllowsClipboard && typeof msg.dataUrl === 'string' && msg.dataUrl.startsWith('data:image/png;base64,') && msg.dataUrl.length <= 860000) {
      setClipboardImageOffer({ channel: 'viewer', dataUrl: msg.dataUrl });
    } else if (msg.type === 'recording-request') {
      setRecordingRequest({ from: remoteHostName || 'The host PC', role: 'viewer' });
      playNotificationChime();
    } else if (msg.type === 'recording-response') {
      if (msg.accepted) {
        beginLocalRecording();
      } else {
        setViewerNotice('The host declined session recording.');
      }
    } else if (msg.type === 'recording-stop') {
      stopLocalRecording(false);
      setRecordingPeerActive(false);
    } else if (msg.type === 'voice-state') {
      setPeerVoiceActive(Boolean(msg.active));
    } else if (msg.type === 'voice-offer') {
      handleVoiceOffer(msg, 'viewer');
    } else if (msg.type === 'voice-answer') {
      handleVoiceAnswer(msg);
    }
  };

  const beginLocalRecording = () => {
    if (mediaRecorderRef.current) return;
    const video = remoteVideoRef.current;
    const stream = video?.srcObject || hostStreamRef.current || internetHostStreamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setViewerNotice('Session recording is not supported on this device.');
      return;
    }
    try {
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) =>
        MediaRecorder.isTypeSupported?.(m)) || '';
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        mediaRecorderRef.current = null;
        setRecording(false);
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: mime || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `axonview-session-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };
      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setRecording(true);
      setRecordingPeerActive(true);
    } catch {
      setViewerNotice('Could not start recording.');
    }
  };

  const stopLocalRecording = (notifyPeer = true) => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch { /* ignore */ }
    setRecording(false);
    if (notifyPeer) {
      setRecordingPeerActive(false);
      if (viewerStatus === 'connected') sendToHost({ type: 'recording-stop' });
      if (activeHostViewer) sendToViewer({ type: 'recording-stop' });
    }
  };

  const requestRecording = () => {
    if (recording) {
      stopLocalRecording(true);
      return;
    }
    if (viewerStatus === 'connected') {
      sendToHost({ type: 'recording-request' });
      setViewerNotice('Waiting for the host to approve recording…');
    } else if (activeHostViewer) {
      sendToViewer({ type: 'recording-request' });
    }
  };

  const respondRecording = (accepted) => {
    const req = recordingRequest;
    setRecordingRequest(null);
    if (!req) return;
    if (req.role === 'host') {
      sendToViewer({ type: 'recording-response', accepted });
      if (accepted) {
        api?.logActivity?.({ event: 'recording-consent', detail: 'Host approved recording' });
        setRecordingPeerActive(true);
      }
    } else {
      sendToHost({ type: 'recording-response', accepted });
      if (accepted) setRecordingPeerActive(true);
    }
  };

  const getActiveVoicePc = () =>
    viewerPcRef.current
    || internetViewerCallRef.current?.peerConnection
    || hostPcRef.current
    || internetHostCallRef.current?.peerConnection
    || null;

  const renegotiateVoice = async (pc, role) => {
    if (!pc || pc.signalingState !== 'stable') return false;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const payload = { type: 'voice-offer', sdp: offer.sdp };
    const sent = role === 'viewer' ? sendToHost(payload) : (sendToViewer(payload), true);
    return sent !== false;
  };

  const handleVoiceOffer = async (msg, role) => {
    const pc = getActiveVoicePc();
    if (!pc || pc.signalingState === 'closed' || typeof msg.sdp !== 'string') return;
    try {
      // Resolve simultaneous voice-offer glare: viewer acts as polite peer.
      if (pc.signalingState === 'have-local-offer') {
        if (role !== 'viewer') return;
        await pc.setLocalDescription({ type: 'rollback' });
      }
      await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      const payload = { type: 'voice-answer', sdp: answer.sdp };
      if (role === 'viewer') sendToHost(payload);
      else sendToViewer(payload);
    } catch {
      // Ignore stale or conflicting renegotiation offers.
    }
  };

  const handleVoiceAnswer = async (msg) => {
    const pc = getActiveVoicePc();
    if (!pc || pc.signalingState !== 'have-local-offer' || typeof msg.sdp !== 'string') return;
    try {
      await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
    } catch {
      // Ignore stale renegotiation answers.
    }
  };

  const toggleVoice = async () => {
    if (voiceActive) {
      voiceStreamRef.current?.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
      if (voiceSenderRef.current) {
        try { await voiceSenderRef.current.replaceTrack(null); } catch { /* ignore */ }
      }
      setVoiceActive(false);
      if (viewerStatus === 'connected') sendToHost({ type: 'voice-state', active: false });
      else if (activeHostViewer) sendToViewer({ type: 'voice-state', active: false });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setViewerNotice('Microphone access is unavailable on this device.');
      return;
    }
    try {
      const pc = getActiveVoicePc();
      if (!pc) return;
      const role = (viewerPcRef.current || internetViewerCallRef.current?.peerConnection) ? 'viewer' : 'host';
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      const track = mic.getAudioTracks()[0];
      voiceStreamRef.current = mic;
      if (voiceSenderRef.current && voiceSenderPcRef.current === pc) {
        await voiceSenderRef.current.replaceTrack(track);
      } else {
        voiceSenderRef.current = pc.addTrack(track, mic);
        voiceSenderPcRef.current = pc;
        const ok = await renegotiateVoice(pc, role);
        if (!ok) {
          try { pc.removeTrack(voiceSenderRef.current); } catch { /* ignore */ }
          voiceSenderRef.current = null;
          voiceSenderPcRef.current = null;
          mic.getTracks().forEach((t) => t.stop());
          voiceStreamRef.current = null;
          setViewerNotice('Voice connection is busy. Please try again in a moment.');
          return;
        }
      }
      setVoiceActive(true);
      if (viewerStatus === 'connected') sendToHost({ type: 'voice-state', active: true });
      else if (activeHostViewer) sendToViewer({ type: 'voice-state', active: true });
    } catch {
      setViewerNotice('Microphone permission was denied.');
    }
  };

  const togglePip = async () => {
    const video = remoteVideoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        setPipActive(false);
      } else {
        await video.requestPictureInPicture();
        setPipActive(true);
      }
    } catch {
      setViewerNotice('Picture-in-picture could not start on this device.');
    }
  };

  const requestDisplay = (id) => {
    if (sendToHost({ type: 'display-request', id })) {
      setDisplayPending(true);
      setViewerNotice('Waiting for the host to approve the display switch…');
    }
  };

  const applyVideoPreset = (preset, prefer60Fps = Boolean(settingsRef.current.prefer60Fps)) => {
    const normalized = normalizePreset(preset);
    setLowLatencyHint(false);
    const nextSettings = { ...settingsRef.current, videoPreset: normalized, prefer60Fps };
    settingsRef.current = nextSettings;
    setSettingsState(nextSettings);
    saveSessionSettings(nextSettings);
    if (viewerStatus === 'connected' || linkReady) {
      sendToHost({ type: 'quality', mode: normalized, prefer60Fps });
    }
  };

  const toggleLowLatency = (next) => {
    const isSaver = next !== undefined ? next : (settingsRef.current.videoPreset || 'auto') !== 'saver';
    applyVideoPreset(isSaver ? 'saver' : 'auto');
  };

  const toggleAudio = () => {
    const video = remoteVideoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    if (!video.muted) video.play?.().catch(() => {});
    setAudioMuted(video.muted);
  };

  // Stable callback for the drawing layer.
  const annotationSend = useRef(null);
  annotationSend.current = (shape) => sendToHost({ type: 'annotation', shape });
  const onAnnotationShape = useCallback((shape) => annotationSend.current?.(shape), []);

  useEffect(() => {
    setTouchButton(0);
    const video = remoteVideoRef.current;
    if (!video || viewerStatus !== 'connected' || annotating) return undefined;
    const controlling = controlActive && remoteAllowsControl && remoteSourceInfo.kind === 'screen';
    if (!controlling) {
      // View only: pinch and drag still zoom and pan the local picture.
      return bindZoomGestures(video, {
        onPinch: applyPinch,
        onPan: (dx, dy) => updateZoom((z, box) => panBy(z, dx, dy, box.width, box.height)),
        onWheelZoom: (factor, x, y) => updateZoom((z, box) =>
          zoomAt(z, factor, x - box.left, y - box.top, box.width, box.height)),
        isZoomed: () => zoomRef.current.scale > 1,
      });
    }
    const shared = {
      send: sendControlEvent,
      isCongested: () => {
        const conn = internetViewerConnRef.current;
        const channel = conn?.dataChannel ?? viewerDcRef.current ?? webWsRef.current;
        return conn?.bufferSize > 0 || channel?.bufferedAmount > 4096;
      },
      focus: () => viewportBoxRef.current?.focus({ preventScroll: true }),
      getMode: () => touchMode.current,
      resetMode: () => { touchMode.current = 0; setTouchButton(0); },
      onPinch: applyPinch,
      scrollSpeed: () => settingsRef.current.scrollSpeed,
    };
    if (inputMode === 'touchpad') {
      return bindTouchpad(video, {
        ...shared, getCursor: () => cursorRef.current, setCursor: moveTouchpadCursor,
        speed: () => settingsRef.current.pointerSpeed,
      });
    }
    return bindRemotePointer(video, shared);
    // Transport and video references are read when the event is dispatched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerStatus, controlActive, remoteAllowsControl, remoteSourceInfo.kind, remoteSourceInfo.name, inputMode, annotating]);

  // A new source or a resized stage starts at 100%.
  useEffect(() => {
    zoomRef.current = NO_ZOOM;
    setZoomState(NO_ZOOM);
  }, [remoteSourceInfo.name, isFullscreen]);

  // Keep the phone awake while a session is live.
  useEffect(() => {
    const want = keepAwake && viewerStatus === 'connected';
    if (!want && !keepAwakeRef.current) return;
    keepAwakeRef.current ??= createKeepAwake({ native: isNativeMobile ? VeloxDevice : null });
    keepAwakeRef.current.set(want);
  }, [keepAwake, viewerStatus, isNativeMobile]);
  useEffect(() => () => { keepAwakeRef.current?.set(false); }, []);

  // Smart reconnection: react to Wi-Fi / mobile data switches immediately.
  useEffect(() => {
    if (!viewerBusy) return undefined;
    const changed = () => viewerSessionRef.current?.networkChanged();
    const connection = typeof navigator !== 'undefined' ? navigator.connection : null;
    window?.addEventListener?.('online', changed);
    connection?.addEventListener?.('change', changed);
    return () => {
      window?.removeEventListener?.('online', changed);
      connection?.removeEventListener?.('change', changed);
    };
  }, [viewerBusy]);

  // Remove a pairing link from the address bar after reading it.
  useEffect(() => {
    if (!initialPairing) return;
    try { window.history?.replaceState?.(null, '', window.location.pathname + window.location.hash); } catch { /* Ignore */ }
  }, [initialPairing]);

  useEffect(() => {
    if (!viewerNotice) return undefined;
    const timer = setTimeout(() => setViewerNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [viewerNotice]);

  useEffect(() => {
    if (!displayPending) return undefined;
    const timer = setTimeout(() => setDisplayPending(false), 35000);
    return () => clearTimeout(timer);
  }, [displayPending]);

  useEffect(() => {
    if (viewerStatus !== 'connected') {
      poorSamples.current = 0;
      setLowLatencyHint(false);
    }
  }, [viewerStatus]);

  useEffect(() => { shareAudioRef.current = shareAudio; }, [shareAudio]);
  useEffect(() => { allowAnnotationsRef.current = allowAnnotations; }, [allowAnnotations]);
  useEffect(() => { allow60FpsRef.current = allow60Fps; }, [allow60Fps]);
  useEffect(() => { annotationToolRef.current = annotationTool; }, [annotationTool]);
  useEffect(() => { annotationColorRef.current = annotationColor; }, [annotationColor]);

  const updateSettings = (next) => {
    const previous = settingsRef.current;
    settingsRef.current = next;
    setSettingsState(next);
    saveSessionSettings(next);
    // Gaming favors direct touch, a responsive stream and an unobtrusive overlay.
    if (next.layout === 'gaming' && previous.layout !== 'gaming') {
      setInputMode('direct');
      savePref('veloxdesk.inputMode', 'direct');
      setToolbarCollapsed(true);
      if (next.videoPreset === 'auto') next = { ...next, videoPreset: 'gaming' };
      settingsRef.current = next;
      setSettingsState(next);
      saveSessionSettings(next);
    }
    if (next.videoPreset !== previous.videoPreset || next.prefer60Fps !== previous.prefer60Fps) {
      setLowLatencyHint(false);
      if (viewerStatus === 'connected' || linkReady) {
        sendToHost({ type: 'quality', mode: next.videoPreset, prefer60Fps: Boolean(next.prefer60Fps) });
      }
    }
  };

  // Automatic portrait / landscape layouts and touch detection.
  useEffect(() => {
    const portrait = window?.matchMedia?.('(orientation: portrait)');
    const coarse = window?.matchMedia?.('(pointer: coarse)');
    if (!portrait) return undefined;
    const sync = () => {
      setOrientation(portrait.matches ? 'portrait' : 'landscape');
      setCoarsePointer(isNativeMobile || Boolean(coarse?.matches));
    };
    sync();
    portrait.addEventListener?.('change', sync);
    coarse?.addEventListener?.('change', sync);
    return () => {
      portrait.removeEventListener?.('change', sync);
      coarse?.removeEventListener?.('change', sync);
    };
  }, [isNativeMobile]);

  useEffect(() => { if (viewerStatus !== 'connected') setLiveStats(null); }, [viewerStatus]);

  const navigateTo = (target) => {
    const root = sectionRef.current;
    const selector = { remote: '.vd-viewer', share: '.vd-host-tools', devices: '#vd-saved-devices' }[target];
    const el = selector && root?.querySelector(selector);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (target === 'remote' && viewerStatus !== 'connected') {
      setTimeout(() => document.getElementById(connectMode === 'lan' ? 'rd-ip' : 'rd-device-id')?.focus({ preventScroll: true }), 250);
    }
  };

  const sendGameKey = (key, down) => sendControlEvent({ kind: down ? 'keydown' : 'keyup', code: key.code, keyCode: key.keyCode });

  const isEditableTarget = (target) => {
    if (!target || typeof target.tagName !== 'string') return false;
    const tag = target.tagName.toUpperCase();
    return ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag) || Boolean(target.isContentEditable);
  };

  const handleVideoKeyDown = (e) => {
    if (isEditableTarget(e.target)) return;
    if (
      viewerStatus !== 'connected' ||
      !controlActive ||
      !remoteAllowsControl ||
      remoteSourceInfo.kind !== 'screen'
    ) {
      return;
    }
    e.preventDefault();
    sendControlEvent({ kind: 'keydown', code: e.code, keyCode: e.keyCode });
  };

  const handleVideoKeyUp = (e) => {
    if (isEditableTarget(e.target)) return;
    if (
      viewerStatus !== 'connected' ||
      !controlActive ||
      !remoteAllowsControl ||
      remoteSourceInfo.kind !== 'screen'
    ) {
      return;
    }
    e.preventDefault();
    sendControlEvent({ kind: 'keyup', code: e.code, keyCode: e.keyCode });
  };

  const MOD_KEYS = [
    { key: 'ctrl', label: 'Ctrl', code: 'ControlLeft', keyCode: 17 },
    { key: 'alt', label: 'Alt', code: 'AltLeft', keyCode: 18 },
    { key: 'shift', label: 'Shift', code: 'ShiftLeft', keyCode: 16 },
    { key: 'win', label: 'Win', code: 'MetaLeft', keyCode: 91 },
  ];

  const sendKeyCombo = (keys) => {
    keys.forEach((k) => sendControlEvent({ kind: 'keydown', code: k.code, keyCode: k.keyCode }));
    setTimeout(() => {
      [...keys].reverse().forEach((k) =>
        sendControlEvent({ kind: 'keyup', code: k.code, keyCode: k.keyCode })
      );
    }, 35);
  };

  const sendSpecialKey = (code, keyCode) => {
    const activeMods = MOD_KEYS.filter((m) => stickyMods[m.key]);
    if (activeMods.length > 0) {
      sendKeyCombo([...activeMods, { code, keyCode }]);
      setStickyMods({ ctrl: false, alt: false, shift: false, win: false });
      return;
    }
    sendKeyCombo([{ code, keyCode }]);
  };

  const toggleStickyMod = (key) => {
    setStickyMods((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Prevent stuck keys or mouse buttons if the viewer window loses focus mid-session.
  useEffect(() => {
    if (viewerStatus !== 'connected') return undefined;
    const onBlur = () => sendControlEvent({ kind: 'release-all' });
    window?.addEventListener?.('blur', onBlur);
    return () => window?.removeEventListener?.('blur', onBlur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerStatus, controlActive, remoteAllowsControl, remoteSourceInfo.kind]);

  const handleSendText = (e) => {
    e.preventDefault();
    if (!textInput) return;
    sendControlEvent({ kind: 'text', text: textInput });
    setTextInput('');
  };

  const toggleFullscreen = async () => {
    const el = viewportBoxRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      // Keep the in-window player available if the device denies fullscreen.
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!viewerBusy && document.fullscreenElement === viewportBoxRef.current && isFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }, [viewerBusy, isFullscreen]);
  const activeHostViewer = connectedViewer || internetHostViewer;
  useAdaptiveVideo(() => hostPcRef.current || internetHostCallRef.current?.peerConnection, Boolean(activeHostViewer),
    () => ({ mode: hostQualityRef.current, prefer60Fps: hostPrefer60Ref.current, allow60Fps: allow60FpsRef.current }));

  // Reset per-session host options and expire unanswered display requests.
  useEffect(() => {
    if (activeHostViewer) return undefined;
    hostQualityRef.current = 'auto';
    hostPrefer60Ref.current = false;
    lastMetaRef.current = null;
    hostAudioTrackRef.current = null;
    displayRequestRef.current = null;
    setDisplayRequest(null);
    return undefined;
  }, [activeHostViewer]);
  useEffect(() => {
    if (!displayRequest) return undefined;
    const timer = setTimeout(() => respondDisplayRequest(false), Math.max(0, displayRequest.expiresAt - Date.now()));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayRequest]);

  const toggleShareAudio = (next) => {
    setShareAudio(next);
    shareAudioRef.current = next;
    savePref('veloxdesk.shareAudio', next);
    if (hostAudioTrackRef.current) hostAudioTrackRef.current.enabled = next;
    resendSourceMeta({ audio: Boolean(hostAudioTrackRef.current && next) });
  };
  const toggleAllowAnnotations = (next) => {
    setAllowAnnotations(next);
    allowAnnotationsRef.current = next;
    savePref('veloxdesk.allowAnnotations', next);
    if (!next) api?.clearAnnotations?.();
    const source = sourcesRef.current.find(s => s.id === selectedSourceIdRef.current);
    resendSourceMeta({ annotations: Boolean(next && source?.kind === 'screen' && source.bounds) });
  };
  const toggleAllow60Fps = (next) => {
    setAllow60Fps(next);
    allow60FpsRef.current = next;
    savePref('veloxdesk.allow60Fps', next);
    resendSourceMeta({ supports60Fps: Boolean(next) });
    const pc = hostPcRef.current || internetHostCallRef.current?.peerConnection;
    const videoTrack = pc?.getSenders?.().find((s) => s.track?.kind === 'video')?.track;
    if (videoTrack?.applyConstraints) {
      const target = next ? 60 : 30;
      videoTrack.applyConstraints({ frameRate: { ideal: target, max: target } }).catch(() => {});
    }
    applyQualityToPeer(pc, hostQualityRef.current, {
      prefer60Fps: hostPrefer60Ref.current,
      allow60Fps: Boolean(next),
    });
  };

  // Saved computers (no PINs).
  const currentFavorite = connectMode === 'internet'
    ? { kind: 'internet', id: remoteDeviceId.replace(/\D/g, ''), name: remoteHostName }
    : { kind: 'lan', host: remoteIp.trim(), port: Number(remotePort), name: remoteHostName };
  const currentIsFavorite = isFavorite(favorites, currentFavorite);
  const updateFavorites = (next) => {
    setFavorites(next);
    saveFavorites(next);
  };
  const toggleFavorite = () => {
    updateFavorites(currentIsFavorite
      ? removeFavorite(favorites, currentFavorite)
      : addFavorite(favorites, { ...currentFavorite, name: viewerStatus === 'connected' ? remoteHostName : '' }));
  };
  const pickFavorite = (entry) => {
    setConnectMode(entry.kind);
    setViewerError('');
    if (entry.kind === 'internet') setRemoteDeviceId(formatDeviceId(entry.id));
    else {
      setRemoteIp(entry.host);
      setRemotePort(String(entry.port));
    }
    setRemotePin('');
    requestAnimationFrame?.(() => document.getElementById?.('rd-pin')?.focus());
  };
  useEffect(() => {
    // Name a saved computer after its host name the first time it connects.
    if (viewerStatus !== 'connected' || !remoteHostName) return;
    const entry = favorites.find(f => cleanFavorite(currentFavorite) &&
      isFavorite([f], currentFavorite) && !f.name);
    if (entry) updateFavorites(renameFavorite(favorites, entry, remoteHostName));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerStatus, remoteHostName]);

  const applyPairing = (parsed) => {
    setShowQrScanner(false);
    setViewerError('');
    if (parsed.id) {
      setConnectMode('internet');
      setRemoteDeviceId(formatDeviceId(parsed.id));
    } else if (parsed.lanHost) {
      setConnectMode('lan');
      setRemoteIp(parsed.lanHost);
      setRemotePort(parsed.lanPort || '47890');
    }
    if (parsed.id && parsed.lanHost) {
      setRemoteIp(parsed.lanHost);
      setRemotePort(parsed.lanPort || '47890');
    }
    setRemotePin('');
    setTimeout(() => document.getElementById?.('rd-pin')?.focus(), 80);
  };

  const lowLatency = (settings.videoPreset || 'auto') === 'saver';
  const sessionFileBytes = fileTransfers.reduce((sum, t) => sum + (Number(t.transferred) || 0), 0);

  const onVideoSample = (sample) => {
    setLiveStats(sample || null);
    if (!sample || (settingsRef.current.videoPreset || 'auto') === 'saver') return;
    const poor = sample.loss >= 0.05 || sample.rttMs >= 350 || (Number.isFinite(sample.bitrate) && sample.bitrate > 0 && sample.bitrate < 300000);
    poorSamples.current = poor ? poorSamples.current + 1 : 0;
    if (poorSamples.current >= 3) setLowLatencyHint(true);
  };
  const hostUsesInternet = !connectedViewer && Boolean(internetHostViewer);
  const sessionHistory = useSessionHistory({
    hostName: viewerStatus === 'connected' ? remoteHostName : '',
    viewerName: activeHostViewer && !switching ? activeHostViewer.name : '',
  });
  const activeTransferCount = fileTransfers.filter((t) =>
    ['queued', 'pending', 'awaiting-approval', 'active', 'saving'].includes(t.status)
  ).length;
  const pendingIncomingFile = fileTransfers.find(
    (t) => t.direction === 'receive' && t.status === 'awaiting-approval'
  );

  useEffect(() => {
    const incomingCount = chatMessages.filter((m) => !m.self).length;
    if (openToolModal === 'chat') {
      setUnreadChatCount(0);
    } else if (incomingCount > seenIncomingChatRef.current) {
      setUnreadChatCount((n) => n + (incomingCount - seenIncomingChatRef.current));
    }
    seenIncomingChatRef.current = incomingCount;
  }, [chatMessages, openToolModal]);

  const fileTargets = [];
  if (linkReady) fileTargets.push({ id: 'viewer', label: 'To remote PC' });
  if (isElectron && activeHostViewer) fileTargets.push({ id: 'host', label: 'To connected viewer' });
  const activeFileTarget =
    fileTargets.find((t) => t.id === fileTarget)?.id || fileTargets[0]?.id || null;
  const fileTargetLabel =
    activeFileTarget === 'host'
      ? activeHostViewer?.name || 'the connected viewer'
      : remoteHostName || (connectMode === 'internet' ? formatDeviceId(remoteDeviceId) : remoteIp) || 'the remote PC';

  useEffect(() => {
    setClipboardOffer(previous => {
      if ((previous?.channel === 'host' && !activeHostViewer) ||
          (previous?.channel === 'viewer' && !linkReady)) return null;
      return previous;
    });
  }, [linkReady, activeHostViewer]);

  // Hold the intended session across async clipboard permission prompts.
  const clipboardSession = activeFileTarget === 'viewer'
    ? viewerSessionRef.current?.current : epochRef.current;
  const sendClipboard = (text) => {
    if (activeFileTarget === 'host' && hostInfoRef.current?.allowClipboard === false) return false;
    if (activeFileTarget === 'viewer' && !remoteAllowsClipboard) return false;
    const msg = { type: 'clipboard', text };
    if (activeFileTarget === 'host') {
      if (epochRef.current !== clipboardSession || !sharing.current) return false;
      if (hostUsesInternet) {
        if (!internetHostConnRef.current?.open) return false;
        internetHostConnRef.current.send(msg);
      } else api.hostSendSignal(msg);
    } else {
      if (!clipboardSession?.isCurrent() || !clipboardSession.authenticated) return false;
      if (viewerTransportRef.current === 'internet') {
        if (!internetViewerConnRef.current?.open) return false;
        internetViewerConnRef.current.send(msg);
      } else sendViewerSignal(msg);
    }
    return true;
  };
  const sendClipboardImage = (dataUrl) => {
    if (activeFileTarget === 'host' && hostInfoRef.current?.allowClipboard === false) return false;
    if (activeFileTarget === 'viewer' && !remoteAllowsClipboard) return false;
    const msg = { type: 'clipboard-image', dataUrl };
    if (activeFileTarget === 'host') {
      if (epochRef.current !== clipboardSession || !sharing.current) return false;
      if (hostUsesInternet) {
        if (!internetHostConnRef.current?.open) return false;
        internetHostConnRef.current.send(msg);
      } else api.hostSendSignal(msg);
    } else {
      if (!clipboardSession?.isCurrent() || !clipboardSession.authenticated) return false;
      if (viewerTransportRef.current === 'internet') {
        if (!internetViewerConnRef.current?.open) return false;
        internetViewerConnRef.current.send(msg);
      } else sendViewerSignal(msg);
    }
    return true;
  };

  const fileRoute = getTransferRoute({
    target: activeFileTarget,
    viewerTransport: viewerTransportRef.current,
    hostUsesInternet,
    isElectron,
    peerReceiveLimit: activeFileTarget === 'host' ? activeHostViewer?.fileReceiveLimit : remoteFileReceiveLimit,
  });

  const handleSendFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0 || !activeFileTarget || !fileRoute.sendLimit) return;
    if (fileRoute.internet) {
      const endpoint = activeFileTarget === 'viewer' ? getInternetViewerFiles() : getInternetHostFiles();
      endpoint.sendFiles(files);
      return;
    }
    if (api) {
      const paths = files.map((f) => api.getPathForFile(f)).filter(Boolean);
      if (paths.length > 0) await api.sendFilePaths(activeFileTarget, paths);
    } else {
      getWebFiles().sendFiles(files);
    }
  };
  const endpointForTransfer = (t) => {
    if (t.channel === 'viewer' && viewerTransportRef.current === 'internet') return internetViewerFilesRef.current;
    if (t.channel === 'host' && hostUsesInternet) return internetHostFilesRef.current;
    return api ? null : webFilesRef.current;
  };
  const handleAcceptFile = (t) => {
    const endpoint = endpointForTransfer(t);
    if (endpoint) endpoint.accept(t.id);
    else if (api) api.acceptFile?.(t.channel, t.id);
  };
  const handleDeclineFile = (t) => {
    const endpoint = endpointForTransfer(t);
    if (endpoint) endpoint.decline(t.id);
    else if (api) api.declineFile?.(t.channel, t.id);
  };
  const handleResumeFile = (t) => {
    const endpoint = endpointForTransfer(t);
    if (endpoint) endpoint.resume(t.id);
    else if (api) api.resumeFile?.(t.channel, t.id);
  };
  const handleCancelFile = (t) => {
    const endpoint = endpointForTransfer(t);
    if (endpoint) endpoint.cancel(t.id);
    else if (api) api.cancelFile(t.channel, t.id);
  };
  const handleClearPartials = () => {
    webFilesRef.current?.clearPartials();
    internetViewerFilesRef.current?.clearPartials();
    internetHostFilesRef.current?.clearPartials();
    if (api?.clearPartials) api.clearPartials().catch(() => {});
    if (isNativeMobile && VeloxDevice) clearPhonePartials(VeloxDevice);
  };
  const handleClearFinished = () =>
    setFileTransfers((prev) =>
      prev.filter((t) => t.canResume || ['queued', 'pending', 'awaiting-approval', 'active', 'saving'].includes(t.status))
    );

  const handleSendChat = async (text) => {
    const trimmed = String(text || '').trim().slice(0, 2000);
    if (!trimmed || !activeFileTarget) return;
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `c${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
    const timestamp = Date.now();
    const senderName = isNativeMobile
      ? nativeDeviceName(Capacitor.getPlatform())
      : api
      ? hostInfo?.hostname || 'AxonView PC'
      : 'Web Browser';

    if (activeFileTarget === 'viewer' && viewerTransportRef.current === 'internet') {
      const conn = internetViewerConnRef.current;
      if (!conn || !conn.open) return;
      conn.send({ type: 'chat-message', id, senderName, text: trimmed, timestamp });
      applyChatEvent({ id, senderName, text: trimmed, timestamp, channel: 'viewer', self: true });
      return;
    }

    if (activeFileTarget === 'host' && hostUsesInternet) {
      const conn = internetHostConnRef.current;
      if (!conn || !conn.open) return;
      conn.send({ type: 'chat-message', id, senderName, text: trimmed, timestamp });
      applyChatEvent({ id, senderName, text: trimmed, timestamp, channel: 'host', self: true });
      return;
    }

    if (api) {
      await api.sendChatMessage(activeFileTarget, trimmed);
      return;
    }
    const ws = webWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'chat-message', id, senderName, text: trimmed, timestamp }));
    applyChatEvent({
      id,
      senderName,
      text: trimmed,
      timestamp,
      channel: 'viewer',
      self: true,
    });
  };

  const handleClearChat = () => {
    if (!activeFileTarget) {
      setChatMessages([]);
      return;
    }
    setChatMessages((prev) => prev.filter((m) => m.channel !== activeFileTarget));
  };

  const screenSources = sources.filter((s) => s.kind === 'screen');
  const windowSources = sources.filter((s) => s.kind === 'window');

  const selectedSource = sources.find(source => source.id === selectedSourceId);
  const canControl = api?.platform === 'win32';
  const canSendInput = remoteAllowsControl && remoteSourceInfo.kind === 'screen';
  const native = isElectron || isNativeMobile;
  const setupAvailable = !viewerBusy && !activeHostViewer && !incomingRequest;
  const sharingTab = useRef(null);
  useEffect(() => {
    // Always give an incoming approval request priority over the walkthrough.
    if (!setupAvailable && openToolModal === 'setup') setOpenToolModal(null);
  }, [setupAvailable, openToolModal]);

  const lang = settings.lang || 'en';
  return (
    <section ref={sectionRef}
      className={`vd-workspace ${native ? 'vd-native' : 'vd-web'}${viewerStatus === 'connected' ? ' vd-session-live' : ''}`}
      data-layout={settings.layout} data-orientation={orientation}
      data-touch={coarsePointer ? 'true' : 'false'}
      data-quality-badge={settings.qualityBadge ? 'true' : 'false'}
      style={{ '--vd-cursor-size': `${CURSOR_SIZES[settings.cursorSize]}px` }}>
      <WorkspaceHeader
        native={native}
        setupAvailable={setupAvailable}
        openTool={setOpenToolModal}
        transfers={activeTransferCount}
        unread={unreadChatCount}
        checking={['checking', 'downloading', 'preparing'].includes(updaterState.status)}
        hideUpdates={isNativeMobile && viewerBusy}
        onCheck={handleCheckUpdates}
      />
      <div className={native ? 'vd-body vd-has-sidebar' : 'vd-body'}>
      {native && (
        <WorkspaceSidebar collapsed={sidebarCollapsed} host={isElectron} lang={lang}
          onToggle={() => setSidebarCollapsed(v => { savePref('veloxdesk.sidebarCollapsed', !v); return !v; })}
          transfers={activeTransferCount} unread={unreadChatCount} setupAvailable={setupAvailable}
          onNavigate={navigateTo} openTool={setOpenToolModal}
          onSettings={() => setShowSettings(true)}
          onSecurity={() => setShowSecurity(true)} />
      )}
      <div className="vd-wrap vd-content">
        {setupAvailable && (
          <SetupGuide host={isElectron} mobile={isNativeMobile}
            open={openToolModal === 'setup'} onOpen={() => setOpenToolModal('setup')}
            onClose={() => setOpenToolModal(null)}
            onFinish={sharing => requestAnimationFrame(() => {
              const target = sharing ? sharingTab.current : document.getElementById(connectMode === 'lan' ? 'rd-ip' : 'rd-device-id');
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: 'center' });
            })} />
        )}
        {!(isNativeMobile && viewerBusy) && (
          <UpdateNotice update={updaterState} api={api}
            installMobile={() => mobileUpdater.current?.install(updaterState)}
            dismiss={() => setUpdaterState({ status: 'idle' })} />
        )}
        {isElectron && (
          <DeviceStrip info={hostInfo} setInfo={setHostInfo} api={api}
            deviceId={formatDeviceId(internetDeviceId)} status={internetHostStatus}
            sharing={Boolean(internetHostViewer || incomingRequest?.source === 'internet')}
            onShowQr={() => setShowHostQr(true)}
            newId={() => {
              const fresh = generateNineDigitId();
              saveDeviceId(fresh);
              setInternetDeviceId(fresh);
            }} />
        )}

        <div className={isElectron ? 'vd-grid' : 'vd-grid vd-viewer-only'}>
          <div className="vd-viewer">
            <div className="vd-surface vd-connect" hidden={viewerStatus === 'connected'}>
              <div className="vd-row">
                <h2 className="vd-heading"><Cable /> {tr(lang, 'connectToPc')}</h2>
                <div className="vd-segment" role="group" aria-label="Connection method">
                  {['internet', 'lan'].map(mode => (
                    <button type="button" key={mode} disabled={viewerBusy}
                      aria-pressed={connectMode === mode}
                      onClick={() => { setConnectMode(mode); setViewerError(''); }}>
                      {mode === 'internet' ? <><Globe /> Internet ID</> : <><Wifi /> LAN IP</>}
                    </button>
                  ))}
                </div>
              </div>
              <form onSubmit={handleConnectRemote} className={`vd-form vd-form-${connectMode}`}>
                {connectMode === 'internet' ? (
                  <label htmlFor="rd-device-id">
                    Remote Internet ID
                    <span className="vd-field">
                      <Monitor />
                      <input id="rd-device-id" name="remoteDeviceId" disabled={viewerBusy} type="text"
                        onFocus={() => loadPeer().catch(() => {})}
                        inputMode="numeric" value={remoteDeviceId} onChange={e => setRemoteDeviceId(e.target.value)}
                        placeholder="000 000 000" required />
                    </span>
                  </label>
                ) : (
                  <>
                    <label htmlFor="rd-ip">
                      IP address or host name
                      <span className="vd-field">
                        <Wifi />
                        <input id="rd-ip" name="remoteIp" disabled={viewerBusy} type="text"
                          value={remoteIp} onChange={e => setRemoteIp(e.target.value)}
                          placeholder="192.168.1.45" required />
                      </span>
                    </label>
                    <label htmlFor="rd-port">
                      Port
                      <span className="vd-field">
                        <input id="rd-port" name="remotePort" disabled={viewerBusy} type="text" inputMode="numeric"
                          value={remotePort} onChange={e => setRemotePort(e.target.value)} placeholder="47890" required />
                      </span>
                    </label>
                  </>
                )}
                <label htmlFor="rd-pin">
                  {tr(lang, 'sessionPin')}
                  <span className="vd-field">
                    <LockKeyhole />
                    <input id="rd-pin" name="remotePin" disabled={viewerBusy} type="password" maxLength={6}
                      autoComplete="one-time-code" inputMode="numeric" value={remotePin}
                      onChange={e => setRemotePin(e.target.value)} placeholder="6 digits" required />
                  </span>
                </label>
                <label htmlFor="rd-totp">
                  {tr(lang, 'twoFactorCode')}
                  <span className="vd-field">
                    <ShieldCheck />
                    <input id="rd-totp" name="remoteTotp" disabled={viewerBusy} type="text" maxLength={9}
                      autoComplete="one-time-code" value={remoteTotp}
                      onChange={e => setRemoteTotp(e.target.value)} placeholder="6-digit or backup" />
                  </span>
                </label>
                {viewerBusy ? (
                  <button type="button" onClick={handleDisconnectRemote} className="vd-cta vd-stop">
                    <Power /> Cancel
                  </button>
                ) : (
                  <button type="submit" className="vd-cta">Connect <ArrowRight /></button>
                )}
              </form>
              {connectMode === 'lan' && (
                <>
                  <div className="vd-row vd-tip">
                    <span>Use an address covered by the host’s trusted certificate.</span>
                    {isElectron && !viewerBusy && (
                      <button type="button" className="vd-link" onClick={() => {
                        setRemoteIp('127.0.0.1');
                        setRemotePort(String(hostInfo?.port || 47890));
                        setRemotePin(hostInfo?.pin || '');
                      }}>Test Local</button>
                    )}
                  </div>
                  {isElectron && (
                    <LanPairing api={api} info={hostInfo} setInfo={setHostInfo}
                      host={remoteIp} port={remotePort} busy={viewerBusy}
                      select={(host, port) => { setRemoteIp(host); setRemotePort(port); setRemotePin(''); }} />
                  )}
                </>
              )}
              {connectMode === 'internet' && (
                <div>
                  <div className="vd-connect-links">
                    <button type="button" className="vd-link vd-relay-link"
                      aria-expanded={showRelaySettings} onClick={() => setShowRelaySettings(v => !v)}>
                      <SlidersHorizontal /> Relay settings <ChevronDown />
                    </button>
                    <button type="button" className="vd-link" disabled={viewerBusy} onClick={() => setShowQrScanner(true)}>
                      <ScanLine /> Scan QR
                    </button>
                    <button type="button" className="vd-link" disabled={viewerBusy} onClick={() => setShowSpeedTest(true)}>
                      <Gauge /> Test connection
                    </button>
                  </div>
                  {showRelaySettings && (
                    <div className="vd-relay">
                      <p className="vd-tip">
                        Use a TURN relay if your network blocks direct connections. Changes apply to the next
                        connection right away, including incoming connections to this PC.{' '}
                        {api
                          ? turnEncrypted
                            ? 'Credentials are encrypted with your OS keychain.'
                            : 'OS keychain encryption unavailable; credentials are not persisted.'
                          : 'Credentials are saved locally in browser storage.'}
                      </p>
                      {[
                        ['urls', 'TURN server URL', 'turn:relay.example.com:3478'],
                        ['username', 'TURN username', 'Username'],
                        ['credential', 'TURN credential', 'Password'],
                      ].map(([field, label, placeholder]) => (
                        <div key={field} className="vd-field">
                          <input type={field === 'credential' ? 'password' : 'text'} value={turnConfig[field]}
                            aria-label={label} placeholder={placeholder}
                            onChange={e => {
                              const next = { ...turnConfig, [field]: e.target.value };
                              setTurnConfig(next);
                              if (api && typeof api.saveTurnConfig === 'function') {
                                api.saveTurnConfig(next).then((res) => {
                                  if (typeof res?.encrypted === 'boolean') setTurnEncrypted(res.encrypted);
                                }).catch(() => {});
                              } else {
                                saveTurnConfig(next);
                              }
                            }} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {viewerError && <div className="vd-notice" role="alert"><AlertCircle />{viewerError}</div>}
              <DeviceCards favorites={favorites} mode={connectMode} disabled={viewerBusy}
                saved={currentIsFavorite} canSave={Boolean(cleanFavorite(currentFavorite))}
                onToggleSave={toggleFavorite} onPick={pickFavorite}
                onUpdate={(entry, patch) => updateFavorites(updateFavorite(favorites, entry, patch))}
                onRemove={entry => updateFavorites(removeFavorite(favorites, entry))} />
            </div>

            {/* Keep the video element mounted while negotiating the stream. */}
            <div
              ref={viewportBoxRef}
              tabIndex={0}
              onKeyDown={handleVideoKeyDown}
              onKeyUp={handleVideoKeyUp}
              className={`vd-display vd-surface ${viewerStatus === 'connected' ? 'vd-live' : ''}`}
            >
              <div className="vd-row vd-display-bar">
                <h2 className="vd-heading">
                  <Monitor />
                  <span>{viewerStatus === 'connected'
                    ? [remoteHostName, remoteSourceInfo.name].filter(Boolean).join(' · ') || 'Remote display'
                    : 'Remote display'}</span>
                </h2>
                <div className="vd-display-actions">
                  {viewerStatus !== 'connected' && (
                    <span className="vd-indicator" data-state={viewerStatus}>
                      {viewerStatus === 'connecting' ? 'Connecting' : viewerStatus === 'error' ? 'Disconnected' : 'Idle'}
                    </span>
                  )}
                  {viewerStatus === 'connected' && (
                    <button className="vd-end" type="button" onClick={handleDisconnectRemote}>
                      <Power /> End session
                    </button>
                  )}
                  {(viewerStatus === 'connected' || isFullscreen) && document.fullscreenEnabled && (
                    <IconButton label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={toggleFullscreen}>
                      {isFullscreen ? <Minimize2 /> : <Maximize2 />}
                    </IconButton>
                  )}
                </div>
              </div>

              <div className="vd-stage" ref={stageRef}>
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  draggable={false}
                  onContextMenu={(e) => e.preventDefault()}
                  style={zoom.scale > 1 ? { transform: zoomTransform(zoom), transformOrigin: '0 0' } : undefined}
                  className={`w-full h-full object-contain touch-none ${
                    viewerStatus === 'connected' ? 'block' : 'hidden'
                  } ${
                    controlActive && remoteAllowsControl && remoteSourceInfo.kind === 'screen'
                      ? inputMode === 'touchpad' ? 'cursor-none' : 'cursor-crosshair'
                      : zoom.scale > 1 ? 'cursor-grab' : 'cursor-default'
                  }`}
                />

                {viewerStatus === 'connected' && inputMode === 'touchpad' && canSendInput && controlActive && !annotating && (() => {
                  const box = stageRef.current?.getBoundingClientRect?.();
                  const p = box && stagePoint(cursor, box);
                  if (!p) return null;
                  return (
                    <span className="vd-cursor" aria-hidden="true"
                      style={{ left: zoom.x + p.x * zoom.scale, top: zoom.y + p.y * zoom.scale }}>
                      <MousePointer2 />
                    </span>
                  );
                })()}

                {viewerStatus === 'connected' && annotating && (
                  <AnnotationLayer videoRef={remoteVideoRef} tool={annotationToolRef} color={annotationColorRef}
                    onShape={onAnnotationShape} />
                )}

                {viewerStatus === 'connected' && (
                  <FloatingToolbar collapsed={toolbarCollapsed} dock={toolbarDock}
                    onToggle={() => setToolbarCollapsed(v => { savePref('veloxdesk.toolbarCollapsed', !v); return !v; })}
                    onDock={() => setToolbarDock(d => {
                      const next = d === 'top' ? 'bottom' : 'top';
                      savePref('veloxdesk.toolbarDock', next);
                      return next;
                    })}>
                    <button type="button" disabled={!canSendInput} aria-pressed={canSendInput && controlActive}
                      onClick={() => {
                        if (controlActive) sendControlEvent({ kind: 'release-all' });
                        setControlActive(!controlActive);
                      }}>
                      <MousePointer2 />
                      {remoteSourceInfo.kind !== 'screen' ? 'View only' : !remoteAllowsControl
                        ? 'Host locked' : controlActive ? 'Control on' : 'Paused'}
                    </button>
                    {canSendInput && controlActive && !annotating && (
                      <>
                        <button type="button" aria-pressed={inputMode === 'touchpad'}
                          title={inputMode === 'touchpad' ? 'Switch to direct touch' : 'Use the screen as a laptop touchpad'}
                          onClick={() => {
                            const next = inputMode === 'touchpad' ? 'direct' : 'touchpad';
                            setInputMode(next);
                            savePref('veloxdesk.inputMode', next);
                          }}>
                          {inputMode === 'touchpad' ? <MousePointerClick /> : <Hand />}
                          {inputMode === 'touchpad' ? 'Touchpad' : 'Direct touch'}
                        </button>
                        <button type="button" aria-pressed={touchButton === 2}
                          onClick={() => setTouchButton(b => b === 2 ? 0 : 2)}
                          title="Use a right-click on the next tap">Right-click</button>
                        <button type="button" aria-pressed={touchButton === 1}
                          onClick={() => setTouchButton(b => b === 1 ? 0 : 1)}
                          title="Use a middle-click on the next tap">Middle</button>
                        <button type="button" aria-pressed={touchButton === 'double'}
                          onClick={() => setTouchButton(b => b === 'double' ? 0 : 'double')}
                          title="Double-click on the next tap">
                          {touchButton === 'double' ? 'Tap target' : '2× Click'}
                        </button>
                        <button type="button" aria-expanded={showVirtualKeyboard} aria-pressed={showVirtualKeyboard}
                          onClick={() => setShowVirtualKeyboard(v => !v)}>
                          <Keyboard /> Keys
                        </button>
                      </>
                    )}
                    <span className="vd-float-group" role="group" aria-label="Zoom">
                      <button type="button" aria-label="Zoom out" title="Zoom out" disabled={zoom.scale <= 1}
                        onClick={() => zoomBy(1 / 1.25)}><ZoomOut /></button>
                      <button type="button" title="Reset zoom (pinch with two fingers to zoom)" onClick={resetZoom}
                        disabled={zoom.scale <= 1}>{Math.round(zoom.scale * 100)}%</button>
                      <button type="button" aria-label="Zoom in" title="Zoom in" disabled={zoom.scale >= 4}
                        onClick={() => zoomBy(1.25)}><ZoomIn /></button>
                    </span>
                    <label className="vd-preset-wrap" title="Streaming quality preset">
                      <Zap />
                      <select
                        aria-label="Video preset"
                        className="vd-preset-select"
                        value={settings.videoPreset || 'auto'}
                        onChange={(e) => applyVideoPreset(e.target.value)}
                      >
                        {Object.values(VIDEO_PRESETS).map((p) => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                    </label>
                    {remoteAudio && streamHasAudio && (
                      <button type="button" aria-pressed={!audioMuted} onClick={toggleAudio}
                        title={audioMuted ? 'Play the PC audio' : 'Mute the PC audio'}>
                        {audioMuted ? <VolumeX /> : <Volume2 />} {audioMuted ? 'Sound off' : 'Sound on'}
                      </button>
                    )}
                    <DisplayPicker displays={remoteDisplays} current={remoteDisplayCurrent}
                      pending={displayPending} onRequest={requestDisplay} />
                    {remoteAnnotations && remoteSourceInfo.kind === 'screen' && (
                      <button type="button" aria-pressed={annotating} onClick={() => setAnnotating(v => !v)}
                        title="Draw arrows and highlight areas on the host screen">
                        <PenLine /> {annotating ? 'Drawing' : 'Annotate'}
                      </button>
                    )}
                    {annotating && (
                      <span className="vd-float-group" role="group" aria-label="Drawing tools">
                        {[['arrow', MoveUpRight, 'Arrow'], ['box', Square, 'Highlight box'], ['pen', Highlighter, 'Pen']].map(([tool, Icon, label]) => (
                          <button key={'tool-' + tool} type="button" aria-pressed={annotationTool === tool}
                            aria-label={label} title={label} onClick={() => setAnnotationTool(tool)}><Icon /></button>
                        ))}
                        <button type="button" className="vd-swatch" style={{ '--swatch': annotationColor }}
                          aria-label="Change drawing color" title="Change color"
                          onClick={() => setAnnotationColor(c => ANNOTATION_COLORS[(ANNOTATION_COLORS.indexOf(c) + 1) % ANNOTATION_COLORS.length])}>
                          <span />
                        </button>
                        <button type="button" aria-label="Clear drawings" title="Clear drawings"
                          onClick={() => sendToHost({ type: 'annotation-clear' })}><Eraser /></button>
                      </span>
                    )}
                    <button type="button" aria-pressed={voiceActive} onClick={toggleVoice}
                      title={voiceActive ? 'Mute your microphone' : 'Start voice chat (uses microphone)'}>
                      {voiceActive ? <Mic /> : <MicOff />} {voiceActive ? tr(lang, 'voiceOn') : tr(lang, 'voiceOff')}
                    </button>
                    <button type="button" aria-pressed={recording || recordingPeerActive} onClick={requestRecording}
                      className={recording || recordingPeerActive ? 'vd-rec-active' : undefined}
                      title="Record session (requires both participants' consent)">
                      <Video /> {recording || recordingPeerActive ? tr(lang, 'stopRec') : tr(lang, 'record')}
                    </button>
                    {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
                      <button type="button" aria-pressed={pipActive} onClick={togglePip}
                        title="Open remote screen in Picture-in-Picture">
                        <PictureInPicture2 /> {tr(lang, 'pip')}
                      </button>
                    )}
                    <button type="button" aria-pressed={keepAwake}
                      title="Keep this device's screen on during the session"
                      onClick={() => setKeepAwake(v => { savePref('veloxdesk.keepAwake', !v); return !v; })}>
                      <Coffee /> {keepAwake ? 'Stay awake' : 'May sleep'}
                    </button>
                    <button type="button" aria-label="Session settings" title="Layout, pointer speed, haptics and shortcuts"
                      onClick={() => setShowSettings(true)}><SlidersHorizontal /></button>
                    <button type="button" className="vd-float-end" onClick={handleDisconnectRemote}>
                      <Power /> End
                    </button>
                  </FloatingToolbar>
                )}

                {viewerStatus === 'connected' && settings.qualityBadge && (
                  <QualityBadge stats={liveStats} dock={toolbarDock} lowLatency={lowLatency}
                    expanded={metricsExpanded} onClick={() => setMetricsExpanded((v) => !v)} />
                )}
                {viewerStatus === 'connected' && (recording || recordingPeerActive) && (
                  <span className="vd-rec-badge" role="status">● REC</span>
                )}
                {viewerStatus === 'connected' && peerVoiceActive && (
                  <span className="vd-voice-badge" role="status">Mic on</span>
                )}

                {viewerStatus === 'connected' && settings.layout === 'gaming' && canSendInput && controlActive &&
                  !annotating && coarsePointer && (
                  <GamePad pad={settings.gamePad} onKey={sendGameKey}
                    scale={settings.padScale || 1}
                    padOffsetX={settings.padOffsetX || 0} padOffsetY={settings.padOffsetY || 0}
                    actionsOffsetX={settings.actionsOffsetX || 0} actionsOffsetY={settings.actionsOffsetY || 0} />
                )}

                {viewerStatus === 'connected' && (viewerNotice || lowLatencyHint) && (
                  <div className="vd-toast" role="status">
                    {viewerNotice || 'The connection looks slow.'}
                    {!viewerNotice && lowLatencyHint && (
                      <button type="button" onClick={() => toggleLowLatency(true)}>Turn on Low latency</button>
                    )}
                    <button type="button" aria-label="Dismiss" onClick={() => { setViewerNotice(''); setLowLatencyHint(false); }}>×</button>
                  </div>
                )}

                {viewerStatus !== 'connected' && (
                  <EmptyDisplay connecting={viewerStatus === 'connecting'} waitingHostName={waitingHostName}
                    linkReady={linkReady} retrying={reconnecting}
                    retryDetail={reconnectInfo ? `Attempt ${reconnectInfo.attempt} of ${reconnectInfo.max}. The host will be asked to approve again.` : ''} />
                )}
              </div>

              {viewerStatus === 'connected' && (
                <VideoMetrics getPeer={() => viewerPcRef.current || internetViewerCallRef.current?.peerConnection}
                  onSample={onVideoSample} presetLabel={VIDEO_PRESETS[settings.videoPreset || 'auto']?.label}
                  extraBytes={sessionFileBytes} expanded={metricsExpanded}
                  onToggleExpanded={() => setMetricsExpanded((v) => !v)} />
              )}
              {viewerStatus === 'connected' && settings.layout === 'productivity' && canSendInput && controlActive &&
                coarsePointer && settings.shortcuts.length > 0 && (
                <ShortcutBar ids={settings.shortcuts} onSend={sendKeyCombo} onCustomize={() => setShowSettings(true)} />
              )}
              {/* Mobile / Virtual Keyboard & Quick Keys Bar */}
              {viewerStatus === 'connected' && canSendInput && controlActive && showVirtualKeyboard && (
                <div className="bg-slate-900 border-t border-slate-800 p-3 space-y-2.5">
                  {/* Sticky modifier toggles (Ctrl / Alt / Shift / Win) + quick combos */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {MOD_KEYS.map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => toggleStickyMod(m.key)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                          stickyMods[m.key]
                            ? 'bg-indigo-600 text-white ring-1 ring-indigo-300'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                        }`}
                        title={`Toggle ${m.label} for next key`}
                      >
                        {m.label}
                      </button>
                    ))}
                    <span className="text-slate-700 mx-0.5">|</span>
                    {[
                      { label: 'Ctrl+C', keys: [{ code: 'ControlLeft', keyCode: 17 }, { code: 'KeyC', keyCode: 67 }] },
                      { label: 'Ctrl+V', keys: [{ code: 'ControlLeft', keyCode: 17 }, { code: 'KeyV', keyCode: 86 }] },
                      { label: 'Ctrl+X', keys: [{ code: 'ControlLeft', keyCode: 17 }, { code: 'KeyX', keyCode: 88 }] },
                      { label: 'Ctrl+Z', keys: [{ code: 'ControlLeft', keyCode: 17 }, { code: 'KeyZ', keyCode: 90 }] },
                      { label: 'Ctrl+A', keys: [{ code: 'ControlLeft', keyCode: 17 }, { code: 'KeyA', keyCode: 65 }] },
                      { label: 'Alt+Tab', keys: [{ code: 'AltLeft', keyCode: 18 }, { code: 'Tab', keyCode: 9 }] },
                      { label: 'Win+D', keys: [{ code: 'MetaLeft', keyCode: 91 }, { code: 'KeyD', keyCode: 68 }] },
                      { label: 'Task Mgr', keys: [{ code: 'ControlLeft', keyCode: 17 }, { code: 'ShiftLeft', keyCode: 16 }, { code: 'Escape', keyCode: 27 }] },
                    ].map((combo) => (
                      <button
                        key={combo.label}
                        type="button"
                        onClick={() => sendKeyCombo(combo.keys)}
                        className="px-2 py-1.5 rounded-md bg-slate-800/90 hover:bg-slate-700 text-[11px] font-medium text-indigo-200 cursor-pointer"
                      >
                        {combo.label}
                      </button>
                    ))}
                  </div>

                  {/* Navigation & editing keys */}
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Esc', code: 'Escape', keyCode: 27 },
                      { label: 'Tab', code: 'Tab', keyCode: 9 },
                      { label: 'Enter', code: 'Enter', keyCode: 13 },
                      { label: 'Space', code: 'Space', keyCode: 32 },
                      { label: 'Bksp', code: 'Backspace', keyCode: 8 },
                      { label: 'Del', code: 'Delete', keyCode: 46 },
                      { label: 'Home', code: 'Home', keyCode: 36 },
                      { label: 'End', code: 'End', keyCode: 35 },
                      { label: 'PgUp', code: 'PageUp', keyCode: 33 },
                      { label: 'PgDn', code: 'PageDown', keyCode: 34 },
                      { label: '←', code: 'ArrowLeft', keyCode: 37 },
                      { label: '↑', code: 'ArrowUp', keyCode: 38 },
                      { label: '↓', code: 'ArrowDown', keyCode: 40 },
                      { label: '→', code: 'ArrowRight', keyCode: 39 },
                    ].map((k) => (
                      <button
                        key={k.label}
                        type="button"
                        onClick={() => sendSpecialKey(k.code, k.keyCode)}
                        className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        {k.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setShowFnKeys((v) => !v)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                        showFnKeys
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                      }`}
                    >
                      F1–F12
                    </button>
                  </div>

                  {showFnKeys && (
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from({ length: 12 }, (_, idx) => {
                        const n = idx + 1;
                        return (
                          <button
                            key={`F${n}`}
                            type="button"
                            onClick={() => sendSpecialKey(`F${n}`, 0x70 + idx)}
                            className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-200 cursor-pointer"
                          >
                            F{n}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <form onSubmit={handleSendText} className="flex gap-2">
                    <input
                      type="text"
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder="Type text to send to remote PC... (2-finger drag on screen to scroll)"
                      className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </form>
                </div>
              )}
            </div>

            {activeFileTarget && (
              <ClipboardTools
                key={activeFileTarget + fileTargetLabel}
                name={fileTargetLabel}
                send={sendClipboard}
                sendImage={sendClipboardImage}
                offer={clipboardOffer?.channel === activeFileTarget ? clipboardOffer : null}
                imageOffer={clipboardImageOffer?.channel === activeFileTarget ? clipboardImageOffer : null}
                clear={() => setClipboardOffer(null)}
                clearImage={() => setClipboardImageOffer(null)}
                disabled={activeFileTarget === 'host' ? hostInfo?.allowClipboard === false : !remoteAllowsClipboard}
              />
            )}

          </div>

          {isElectron && (
            <aside className="vd-host-tools">
              <div className="vd-surface vd-sharing">
                <div className="vd-row">
                  <h2 className="vd-heading"><ScreenShare /> Screen sharing</h2>
                  <IconButton label="Refresh screens and windows" onClick={() => refreshSources()} disabled={loadingSources}>
                    <RefreshCw className={loadingSources ? 'animate-spin' : ''} />
                  </IconButton>
                </div>
                {activeHostViewer && (
                  <div className="vd-notice" role="status">
                    <span>Sharing with {activeHostViewer.name} ({activeHostViewer.address}){recordingPeerActive ? ' · ● REC' : ''}{peerVoiceActive ? ' · Mic on' : ''}</span>
                    <button type="button" onClick={requestRecording}>{recording || recordingPeerActive ? tr(lang, 'stopRec') : tr(lang, 'record')}</button>
                    <button type="button" onClick={toggleVoice}>{voiceActive ? tr(lang, 'voiceOn') : tr(lang, 'voiceOff')}</button>
                    <button type="button" onClick={() => stopSharing()}>Disconnect</button>
                  </div>
                )}
                {shareError && <div className="vd-notice" role="alert"><AlertCircle />{shareError}</div>}
                {switching && <p role="status" className="vd-tip">Starting screen capture…</p>}
                <div className="vd-source-tabs" role="group" aria-label="Source type">
                  {['screen', 'window'].map(kind => (
                    <button key={kind} type="button" ref={sourceKind === kind ? sharingTab : null}
                      disabled={kind === 'window' && loadingSources && !windowsLoaded}
                      aria-pressed={sourceKind === kind} onClick={() => {
                        setSourceKind(kind);
                        if (kind === 'window' && !windowsLoaded) refreshSources();
                      }}>
                      {kind === 'screen'
                        ? <>Screens <span>{screenSources.length}</span></>
                        : <>Windows {windowsLoaded && <span>{windowSources.length}</span>}</>}
                    </button>
                  ))}
                </div>
                {[screenSources, windowSources].map((list, index) => {
                  const kind = index ? 'window' : 'screen';
                  return (
                    <div key={kind} hidden={sourceKind !== kind}
                      className={`vd-sources ${list.length === 1 ? 'vd-single' : ''}`}>
                      {!list.length && (
                        <p className="vd-tip">{loadingSources ? 'Finding sources…' :
                          index ? 'No open windows found.' : 'No screens found. Check screen recording permissions.'}</p>
                      )}
                      {list.map(source => {
                        const active = source.id === selectedSourceId;
                        const SourceIcon = index ? AppWindow : Monitor;
                        return (
                          <button key={source.id} type="button" onClick={() => handleSelectSource(source)}
                            className="vd-source" aria-pressed={active} disabled={switching} title={source.name}>
                            <div className="vd-thumbnail">
                              {source.thumbnail ? <img src={source.thumbnail} alt="" loading="lazy" decoding="async" /> : <SourceIcon />}
                              {active && <span className="vd-tick"><Check /></span>}
                            </div>
                            <div className="vd-source-name">
                              <SourceIcon /><span>{source.name}</span>
                              {source.bounds && <small>{source.bounds.width} × {source.bounds.height}</small>}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
                {selectedSource && selectedSource.kind !== sourceKind && (
                  <p className="vd-tip">Selected · {selectedSource.name}</p>
                )}
              </div>
              <div className="vd-surface vd-permissions">
                <h2 className="vd-heading"><ShieldCheck /> Permissions</h2>
                <PermissionSwitch icon={MousePointer2} label="Full control"
                  description={!canControl ? 'This host only supports viewing.' :
                    selectedSource?.kind === 'window' ? 'View only. Select a full display to allow control.' :
                    !selectedSource?.bounds ? 'Select an available Windows display.' :
                    'Allow remote mouse, keyboard and touch input.'}
                  disabled={!canControl || !selectedSource?.bounds}
                  checked={Boolean(canControl && selectedSource?.bounds && hostInfo?.allowRemoteControl)}
                  onChange={async next => setHostInfo(await api.setRemoteControl(next))} />
                <PermissionSwitch icon={FolderInput} label={tr(lang, 'allowFiles')}
                  checked={hostInfo?.allowFileTransfer !== false}
                  onChange={async next => setHostInfo(await api.setFileTransfer(next))} />
                <PermissionSwitch icon={Clipboard} label={tr(lang, 'allowClipboard')}
                  description="Allow text and PNG screenshot clipboard sharing."
                  checked={hostInfo?.allowClipboard !== false}
                  onChange={async next => {
                    const updated = await api.setClipboard?.(next);
                    if (updated) setHostInfo(updated);
                    resendSourceMeta({ allowClipboard: Boolean(next) });
                  }} />
                <PermissionSwitch icon={UserCheck} label="Require connection approval"
                  checked={hostInfo?.requireApproval !== false}
                  onChange={async next => setHostInfo(await api.setRequireApproval(next))} />
                {api?.platform === 'win32' && (
                  <PermissionSwitch icon={Volume2} label="Share PC audio"
                    description="Let the viewer hear sound playing on a shared display."
                    checked={shareAudio} onChange={toggleShareAudio} />
                )}
                <PermissionSwitch icon={PenLine} label="Allow screen annotations"
                  description="Viewers can draw arrows and highlights that fade from your screen."
                  checked={allowAnnotations} onChange={toggleAllowAnnotations} />
                <PermissionSwitch icon={Zap} label="Allow 60 FPS capture"
                  description="Higher frame rate when supported. Uses more bandwidth on new shares."
                  checked={allow60Fps} onChange={toggleAllow60Fps} />
              </div>
            </aside>
          )}
        </div>
        {isElectron && <p className="vd-footnote"><LockKeyhole /> Only share your ID and PIN with someone you trust. One viewer can connect at a time.</p>}
      </div>
      </div>

      {/* File Transfer Modal */}
      <ToolModal
        open={openToolModal === 'files'}
        title="File Transfer"
        icon={FileUp}
        onClose={() => setOpenToolModal(null)}
        maxWidth="max-w-xl"
      >
        <FileTransferPanel
          inModal
          targets={fileTargets}
          activeTarget={activeFileTarget}
          onChangeTarget={setFileTarget}
          targetLabel={fileTargetLabel}
          transfers={fileTransfers}
          onSendFiles={handleSendFiles}
          route={fileRoute}
          isNativeMobile={isNativeMobile}
          onBrowse={fileRoute.useNativePicker ? () => api.pickAndSendFiles(activeFileTarget) : undefined}
          onAccept={handleAcceptFile}
          onDecline={handleDeclineFile}
          onResume={handleResumeFile}
          onCancel={handleCancelFile}
          onClearPartials={handleClearPartials}
          onReveal={(p) => api?.revealFile(p)}
          onOpenFolder={() => api?.openReceivedFolder()}
          onOpenDownloads={(name) => (name ? api?.revealDownload?.(name) : api?.openDownloadsFolder?.())}
          onOpenNative={isNativeMobile ? (t) => VeloxDevice.openDownload({ uri: t.uri }).catch(() => {}) : undefined}
          onClear={handleClearFinished}
          isElectron={isElectron}
          receiveEnabled={hostInfo?.allowFileTransfer !== false}
        />
      </ToolModal>

      {/* Session Chat Modal */}
      <ToolModal
        open={openToolModal === 'chat'}
        title="Session Chat"
        icon={MessageSquare}
        onClose={() => setOpenToolModal(null)}
        maxWidth="max-w-xl"
      >
        <ChatBoxPanel
          inModal
          targets={fileTargets}
          activeTarget={activeFileTarget}
          onChangeTarget={setFileTarget}
          targetLabel={fileTargetLabel}
          messages={chatMessages}
          onSendMessage={handleSendChat}
          onClearMessages={handleClearChat}
        />
      </ToolModal>

      {/* Session History Modal */}
      <ToolModal
        open={openToolModal === 'history'}
        title="Session History"
        icon={History}
        onClose={() => setOpenToolModal(null)}
        maxWidth="max-w-lg"
      >
        <SessionHistoryContent history={sessionHistory} />
      </ToolModal>

      {/* Incoming Connection Accept / Reject Modal */}
      {pendingIncomingFile && openToolModal !== 'files' && (
        <div
          className="fixed bottom-4 right-4 z-50 w-[min(calc(100vw-2rem),22rem)] rounded-2xl bg-white border border-indigo-200 shadow-2xl p-4 space-y-3"
          role="alertdialog"
          aria-labelledby="incoming-file-title"
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <FileUp className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 id="incoming-file-title" className="text-sm font-bold text-slate-900">Incoming file</h3>
              <p className="text-xs text-slate-600 truncate" title={pendingIncomingFile.name}>
                {pendingIncomingFile.name}
              </p>
              <p className="text-[11px] text-slate-500">
                {pendingIncomingFile.size > 0
                  ? `${(pendingIncomingFile.size / (1024 * 1024) >= 1
                    ? `${(pendingIncomingFile.size / (1024 * 1024)).toFixed(1)} MB`
                    : `${Math.max(1, Math.round(pendingIncomingFile.size / 1024))} KB`)}`
                  : '0 B'} · Accept only if you expect this file.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleDeclineFile(pendingIncomingFile)}
              className="py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={() => handleAcceptFile(pendingIncomingFile)}
              className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Accept
            </button>
          </div>
        </div>
      )}
      <QrScanner open={showQrScanner} onClose={() => setShowQrScanner(false)} onResult={applyPairing} />
      {isElectron && (
        <PairingQr open={showHostQr} onClose={() => setShowHostQr(false)}
          deviceId={formatDeviceId(internetDeviceId)}
          lanAddress={hostInfo?.serverRunning ? `${hostInfo.primaryIp}:${hostInfo.port}` : ''}
          link={buildPairingLink({
            id: internetDeviceId,
            lanHost: hostInfo?.serverRunning ? hostInfo.primaryIp : '',
            lanPort: hostInfo?.port,
          })} />
      )}
      <ConnectionTestPanel open={showSpeedTest} onClose={() => setShowSpeedTest(false)}
        iceServers={buildIceServers(turnConfig)} turnConfigured={Boolean(turnConfig.urls)}
        lowLatency={lowLatency} onEnableLowLatency={() => toggleLowLatency(true)} />
      {isElectron && <DisplayRequestDialog request={displayRequest} onRespond={respondDisplayRequest} />}
      <RecordingConsentDialog request={recordingRequest} onRespond={respondRecording} />
      {isElectron && (
        <SecurityModal open={showSecurity} onClose={() => setShowSecurity(false)}
          api={api} info={hostInfo} setInfo={setHostInfo} />
      )}
      <SessionSettings open={showSettings} onClose={() => setShowSettings(false)} settings={settings}
        onChange={updateSettings} supports60Fps={supports60Fps}
        hapticsSupported={Boolean(isNativeMobile || (typeof navigator !== 'undefined' && navigator.vibrate))} />
      {incomingRequest && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="incoming-conn-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="h-1.5 bg-gradient-to-r from-[#b855ff] via-[#6366f1] to-[#3b66ff]" />
            <div className="p-6 space-y-5">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <h3 id="incoming-conn-title" className="text-base font-bold text-slate-900">
                    Incoming Connection Request
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    A viewer entered your PIN. Accept only if you recognize this request.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#eff3ff] border border-indigo-100 p-4 space-y-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 text-xs">Device</span>
                  <span className="font-semibold text-slate-900 truncate">
                    {incomingRequest.name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 text-xs">Connection</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {incomingRequest.address}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 text-xs">Auto-reject in</span>
                  <span className="font-mono font-semibold text-indigo-700">
                    {approvalCountdown}s
                  </span>
                </div>
              </div>

              <p className="text-sm text-slate-700 break-words">
                {selectedSourceId ? <>Share <strong>{sources.find(s => s.id === selectedSourceId)?.name}</strong>
                  {hostInfo?.allowRemoteControl && selectedSource?.bounds && selectedSource.kind === 'screen'
                    ? ' with full mouse, keyboard and touch control' : ' in view-only mode'}?</> : 'No source is available. Reject and select a source before trying again.'}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleRespondIncoming(false)}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-sm cursor-pointer transition-colors"
                >
                  <UserX className="w-4 h-4" />
                  Reject
                </button>
                <button
                  type="button"
                  disabled={!selectedSourceId}
                  onClick={() => handleRespondIncoming(true)}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-sm cursor-pointer transition-colors"
                >
                  <UserCheck className="w-4 h-4" />
                  Accept
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <audio ref={voiceAudioRef} autoPlay playsInline style={{ display: 'none' }} />
    </section>
  );
}
