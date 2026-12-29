import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { Peer } from 'peerjs';
import { lanUrl } from '../lib/lanUrl';
import { createViewerSession } from '../lib/viewerSession';
import {
  Monitor, AppWindow, RefreshCw, Check, Wifi, Globe, ShieldCheck, MousePointer2,
  Maximize2, Minimize2, Power, Cable, AlertCircle, LockKeyhole, Keyboard, Send,
  FileUp, History, MessageSquare, UserCheck, UserX, SlidersHorizontal, ArrowRight,
  ChevronDown, ScreenShare, FolderInput,
} from 'lucide-react';
import {
  DeviceStrip, EmptyDisplay, IconButton, PermissionSwitch, UpdateNotice, WorkspaceHeader,
} from './WorkspaceControls';
import { openSelectedSource, stopStream } from '../lib/shareSource';
import { useAdaptiveVideo, VideoMetrics } from './VideoMetrics';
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
} from '../lib/deviceIdentity';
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

function getNormalizedVideoCoords(clientX, clientY, videoEl) {
  if (!videoEl) return null;
  const rect = videoEl.getBoundingClientRect();
  const vw = videoEl.videoWidth || rect.width;
  const vh = videoEl.videoHeight || rect.height;
  if (!vw || !vh || !rect.width || !rect.height) return null;

  const elementRatio = rect.width / rect.height;
  const videoRatio = vw / vh;

  let drawWidth = rect.width;
  let drawHeight = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (elementRatio > videoRatio) {
    drawWidth = rect.height * videoRatio;
    offsetX = (rect.width - drawWidth) / 2;
  } else {
    drawHeight = rect.width / videoRatio;
    offsetY = (rect.height - drawHeight) / 2;
  }

  const localX = clientX - rect.left - offsetX;
  const localY = clientY - rect.top - offsetY;

  if (localX < 0 || localY < 0 || localX > drawWidth || localY > drawHeight) {
    return null;
  }

  return {
    nx: Math.min(1, Math.max(0, localX / drawWidth)),
    ny: Math.min(1, Math.max(0, localY / drawHeight)),
  };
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
  const [connectedViewer, setConnectedViewer] = useState(null);

  // Viewer state (Electron + Android + iOS + Web)
  const [connectMode, setConnectMode] = useState('internet'); // 'internet' | 'lan'
  const [remoteDeviceId, setRemoteDeviceId] = useState('');
  const [remoteIp, setRemoteIp] = useState('');
  const [remotePort, setRemotePort] = useState('47890');
  const [remotePin, setRemotePin] = useState('');
  const [showRelaySettings, setShowRelaySettings] = useState(false);
  const [turnConfig, setTurnConfig] = useState(() => (api ? { urls: '', username: '', credential: '' } : loadTurnConfig()));
  const [turnEncrypted, setTurnEncrypted] = useState(null);
  const [viewerStatus, setViewerStatus] = useState('idle'); // idle | connecting | connected | error
  const [viewerError, setViewerError] = useState('');
  const [remoteHostName, setRemoteHostName] = useState('');
  const [remoteAllowsControl, setRemoteAllowsControl] = useState(true);
  const [controlActive, setControlActive] = useState(true);
  const [touchButton, setTouchButton] = useState(0); // 0=left, 1=middle, 2=right
  const [stickyMods, setStickyMods] = useState({ ctrl: false, alt: false, shift: false, win: false });
  const [showFnKeys, setShowFnKeys] = useState(false);
  const [showVirtualKeyboard, setShowVirtualKeyboard] = useState(isNativeMobile);
  const [textInput, setTextInput] = useState('');
  const [remoteSourceInfo, setRemoteSourceInfo] = useState({ kind: 'screen', name: '' });
  const [isFullscreen, setIsFullscreen] = useState(false);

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
  const lastMoveSentRef = useRef(0);
  const lastTouchScrollRef = useRef(null);
  const lastPointerCoordsRef = useRef(null);
  const touchActiveButtonRef = useRef(null);

  useEffect(() => {
    sourcesRef.current = sources;
  }, [sources]);

  useEffect(() => {
    selectedSourceIdRef.current = selectedSourceId;
  }, [selectedSourceId]);

  useEffect(() => {
    hostInfoRef.current = hostInfo;
  }, [hostInfo]);

  const applyFileEvent = useCallback((evt) => {
    setFileTransfers((prev) => {
      const index = prev.findIndex((t) => t.id === evt.id && t.channel === evt.channel);
      if (index < 0) return [evt, ...prev].slice(0, 40);
      const next = [...prev];
      next[index] = { ...prev[index], ...evt };
      return next;
    });
  }, []);

  const applyChatEvent = useCallback((msg) => {
    if (!msg?.id || !msg?.text) return;
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id && m.channel === msg.channel)) return prev;
      return [...prev, msg].slice(-200);
    });
    if (!msg.self) {
      playNotificationChime();
      api?.notify?.('VeloxDesk Chat', `${msg.senderName || 'Remote device'}: ${String(msg.text).slice(0, 120)}`);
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
        // Native mobile viewers can send files but cannot save incoming files.
        canReceive: () => !isNativeMobile,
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
        canReceive: () => !isNativeMobile && hostInfoRef.current?.allowFileTransfer !== false,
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

  const cleanupInternetHostSession = useCallback(() => {
    if (internetOwner.current) {
      api.releaseInternet(internetOwner.current);
      internetOwner.current = null;
      epochRef.current++;
      sharing.current = false;
      setSwitching(false);
    }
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
  }, [api]);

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

  const refreshSources = useCallback(async () => {
    if (!api) return;
    setLoadingSources(true);
    try {
      const list = await api.getSources();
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
  }, []);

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

  const attachViewerStream = useCallback((attempt, stream) => {
    const video = remoteVideoRef.current;
    if (!attempt.isCurrent() || !video || !stream) return;
    const active = () => attempt.isCurrent() && video.srcObject === stream;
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
                }
              } catch {
                // Ignore malformed metadata.
              }
            };
          };
          pc.ontrack = (event) => {
            if (current()) attachViewerStream(attempt, event.streams[0]);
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
      const { source, stream, track } = await openSelectedSource(sourcesRef.current, id, navigator.mediaDevices);
      next = stream;
      if (!current()) return;
      track.onended = () => {
        if (current()) stopSharing('Sharing stopped. Choose another source before reconnecting.');
      };
      const metadata = {
        type: 'source-meta', kind: source.kind, name: source.name,
        allowRemoteControl: Boolean(source.kind === 'screen' && hostInfoRef.current?.allowRemoteControl),
      };
      const announce = () => {
        if (internet && conn.open) conn.send(metadata);
        if (!internet && hostDcRef.current?.readyState === 'open')
          hostDcRef.current.send(JSON.stringify(metadata));
      };
      if (replace) {
        const pc = internet ? internetHostCallRef.current?.peerConnection : hostPcRef.current;
        const sender = pc?.getSenders().find(s => s.track?.kind === 'video');
        if (!sender) throw new Error('No active video sender');
        await sender.replaceTrack(track);
        if (!current()) return;
        stopStream(streamRef.current);
      } else if (internet) {
        const call = peer.call(conn.peer, stream, {
          metadata: { sourceKind: source.kind, sourceName: source.name },
        });
        if (!call) throw new Error('No media connection');
        internetHostCallRef.current = call;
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

  // Internet Host (PeerJS) listener — allows phone/PC on ANY Wi-Fi or mobile data to connect
  useEffect(() => {
    if (!api || !internetDeviceId) return undefined;

    let disposed = false;
    setInternetHostStatus('connecting');
    const peer = new Peer(`${PEER_PREFIX}${internetDeviceId}`, {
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
          hostName: hostInfoRef.current?.hostname || 'VeloxDesk PC',
          allowRemoteControl: Boolean(hostInfoRef.current?.allowRemoteControl),
          allowFileTransfer: hostInfoRef.current?.allowFileTransfer !== false,
        });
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
            conn.send({ type: 'auth-fail', reason: 'Invalid session PIN' });
            if (globalLocked) {
              api?.notify?.('VeloxDesk Security Alert', 'Repeated invalid PIN attempts paused Internet access for 5 minutes.');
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
            hostName: hostInfoRef.current?.hostname || 'VeloxDesk PC',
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
    internetDeviceId,
    shareSource,
  ]);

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
    refreshSources();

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
  };

  const viewerAuth = () => ({
    type: 'auth',
    pin: remotePin.trim(),
    viewerName: isNativeMobile
      ? (Capacitor.getPlatform() === 'ios' ? 'iOS Device' : 'Android Phone')
      : api ? hostInfoRef.current?.hostname || 'Desktop PC' : 'Web Browser',
    fileReceiveLimit: isNativeMobile ? 0 : MAX_RECEIVE_BYTES,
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
    } else if (connectMode === 'lan' || msg.type === 'clipboard' || msg.type === 'host-control-state') {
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
    attempt.timeout(10000, 'Could not reach the PC. Check its LAN address and network connection.');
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
      if (!attempt.playing) attempt.fail('Could not open a secure LAN connection. Check the address and certificate.');
    };
    ws.onclose = (event) => attempt.fail('Connection to the host closed.', event?.code === 1006);
  };

  const connectViaInternet = (attempt) => {
    const targetPeerId = normalizePeerId(remoteDeviceId);
    if (!targetPeerId || !/^\d{9}$/.test(targetPeerId.slice(PEER_PREFIX.length))) {
      attempt.fail('Please enter the PC’s 9-digit Internet ID.');
      return;
    }

    const peer = new Peer({ config: { iceServers: buildIceServers(turnConfigRef.current) } });
    internetViewerPeerRef.current = peer;
    peer.on('error', (err) => {
      // PeerJS signaling can go offline without interrupting a live P2P session.
      if (attempt.playing && ['network', 'disconnected', 'socket-closed', 'socket-error'].includes(err?.type)) return;
      attempt.fail(err?.type === 'peer-unavailable'
        ? 'That PC is offline or the Internet ID is incorrect.'
        : err?.message || 'Internet signaling failed. Check your connection.');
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
      call.on('stream', (stream) => attachViewerStream(attempt, stream));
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
    // Reuse the original target during a retry even if the form has been edited.
    const session = createViewerSession({
      open: openViewer,
      close: () => {
        setRemoteFileReceiveLimit(undefined);
        if (connectMode === 'internet') cleanupInternetViewer();
        else if (api) api.disconnectHost().catch(() => {});
        else cleanupWebSocket();
        cleanupViewerRtc();
        setLinkReady(false);
        setWaitingHostName('');
      },
      onConnected: () => {
        setReconnecting(false);
        setViewerStatus('connected');
      },
      onRetry: () => {
        setReconnecting(true);
        setViewerStatus('connecting');
      },
      onFailure: (reason) => {
        viewerSessionRef.current = null;
        setReconnecting(false);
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
    if (viewerTransportRef.current === 'internet') {
      if (internetViewerConnRef.current?.open) {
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

  const handleVideoMouseMove = (e) => {
    const now = performance.now();
    if (now - lastMoveSentRef.current < 16) return;
    const coords = getNormalizedVideoCoords(e.clientX, e.clientY, remoteVideoRef.current);
    if (!coords) return;
    lastMoveSentRef.current = now;
    sendControlEvent({ kind: 'mousemove', nx: coords.nx, ny: coords.ny });
  };

  const handleVideoMouseDown = (e) => {
    viewportBoxRef.current?.focus();
    const coords = getNormalizedVideoCoords(e.clientX, e.clientY, remoteVideoRef.current);
    if (!coords) return;
    sendControlEvent({ kind: 'mousedown', nx: coords.nx, ny: coords.ny, button: e.button });
  };

  const handleVideoMouseUp = (e) => {
    sendControlEvent({ kind: 'mouseup', button: e.button });
  };

  const handleVideoWheel = (e) => {
    sendControlEvent({ kind: 'wheel', deltaY: e.deltaY, deltaX: e.deltaX || 0 });
  };

  // Touch-to-mouse handlers (1-finger move/click/drag, 2-finger scroll) for phones & tablets
  const handleVideoTouchStart = (e) => {
    if (e.touches.length === 2) {
      // Cancel any in-progress tap/drag when starting a 2-finger scroll.
      if (touchActiveButtonRef.current !== null) {
        sendControlEvent({ kind: 'mouseup', button: touchActiveButtonRef.current });
        touchActiveButtonRef.current = null;
      }
      lastTouchScrollRef.current = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
      return;
    }
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const coords = getNormalizedVideoCoords(touch.clientX, touch.clientY, remoteVideoRef.current);
    if (!coords) return;
    lastPointerCoordsRef.current = coords;
    const btn = touchButton;
    touchActiveButtonRef.current = btn;
    sendControlEvent({ kind: 'mousedown', nx: coords.nx, ny: coords.ny, button: btn });
  };

  const handleVideoTouchMove = (e) => {
    if (e.touches.length === 2 && lastTouchScrollRef.current) {
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dx = lastTouchScrollRef.current.x - cx;
      const dy = lastTouchScrollRef.current.y - cy;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        lastTouchScrollRef.current = { x: cx, y: cy };
        sendControlEvent({ kind: 'wheel', deltaY: dy * 3, deltaX: dx * 3 });
      }
      return;
    }
    if (e.touches.length !== 1) return;
    const now = performance.now();
    if (now - lastMoveSentRef.current < 16) return;
    const touch = e.touches[0];
    const coords = getNormalizedVideoCoords(touch.clientX, touch.clientY, remoteVideoRef.current);
    if (!coords) return;
    lastPointerCoordsRef.current = coords;
    lastMoveSentRef.current = now;
    sendControlEvent({ kind: 'mousemove', nx: coords.nx, ny: coords.ny });
  };

  const handleVideoTouchEnd = () => {
    lastTouchScrollRef.current = null;
    if (touchActiveButtonRef.current !== null) {
      sendControlEvent({ kind: 'mouseup', button: touchActiveButtonRef.current });
      touchActiveButtonRef.current = null;
      if (touchButton !== 0) setTouchButton(0);
    }
  };

  const sendDoubleClick = () => {
    const coords = lastPointerCoordsRef.current || { nx: 0.5, ny: 0.5 };
    sendControlEvent({ kind: 'mousedown', nx: coords.nx, ny: coords.ny, button: 0 });
    setTimeout(() => sendControlEvent({ kind: 'mouseup', button: 0 }), 25);
    setTimeout(() => sendControlEvent({ kind: 'mousedown', nx: coords.nx, ny: coords.ny, button: 0 }), 80);
    setTimeout(() => sendControlEvent({ kind: 'mouseup', button: 0 }), 105);
  };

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

  const viewerBusy = viewerStatus === 'connecting' || viewerStatus === 'connected';
  useEffect(() => {
    if (!viewerBusy && document.fullscreenElement === viewportBoxRef.current && isFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }, [viewerBusy, isFullscreen]);
  const activeHostViewer = connectedViewer || internetHostViewer;
  useAdaptiveVideo(() => hostPcRef.current || internetHostCallRef.current?.peerConnection, Boolean(activeHostViewer));
  const hostUsesInternet = !connectedViewer && Boolean(internetHostViewer);
  const sessionHistory = useSessionHistory({
    hostName: viewerStatus === 'connected' ? remoteHostName : '',
    viewerName: activeHostViewer && !switching ? activeHostViewer.name : '',
  });
  const activeTransferCount = fileTransfers.filter((t) =>
    ['queued', 'pending', 'active'].includes(t.status)
  ).length;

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
  const handleCancelFile = (t) => {
    if (t.channel === 'viewer' && viewerTransportRef.current === 'internet') {
      internetViewerFilesRef.current?.cancel(t.id);
    } else if (t.channel === 'host' && hostUsesInternet) {
      internetHostFilesRef.current?.cancel(t.id);
    } else if (api) {
      api.cancelFile(t.channel, t.id);
    } else {
      webFilesRef.current?.cancel(t.id);
    }
  };
  const handleClearFinished = () =>
    setFileTransfers((prev) =>
      prev.filter((t) => ['queued', 'pending', 'active'].includes(t.status))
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
      ? 'Android Phone'
      : api
      ? hostInfo?.hostname || 'VeloxDesk PC'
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

  return (
    <section className={`vd-workspace ${native ? 'vd-native' : 'vd-web'}`}>
      <WorkspaceHeader
        native={native}
        setupAvailable={setupAvailable}
        openTool={setOpenToolModal}
        transfers={activeTransferCount}
        unread={unreadChatCount}
        checking={['checking', 'downloading'].includes(updaterState.status)}
        onCheck={handleCheckUpdates}
      />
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
        <UpdateNotice update={updaterState} api={api} dismiss={() => setUpdaterState({ status: 'idle' })} />
        {isElectron && (
          <DeviceStrip info={hostInfo} setInfo={setHostInfo} api={api}
            deviceId={formatDeviceId(internetDeviceId)} status={internetHostStatus}
            sharing={Boolean(internetHostViewer || incomingRequest?.source === 'internet')}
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
                <h2 className="vd-heading"><Cable /> Connect to a PC</h2>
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
                  Session PIN
                  <span className="vd-field">
                    <LockKeyhole />
                    <input id="rd-pin" name="remotePin" disabled={viewerBusy} type="password" maxLength={6}
                      autoComplete="one-time-code" inputMode="numeric" value={remotePin}
                      onChange={e => setRemotePin(e.target.value)} placeholder="6 digits" required />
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
                  <button type="button" className="vd-link vd-relay-link"
                    aria-expanded={showRelaySettings} onClick={() => setShowRelaySettings(v => !v)}>
                    <SlidersHorizontal /> Relay settings <ChevronDown />
                  </button>
                  {showRelaySettings && (
                    <div className="vd-relay">
                      <p className="vd-tip">
                        Use a TURN relay if your network blocks direct connections.{' '}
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
                    <>
                      <button type="button" disabled={!canSendInput} aria-pressed={canSendInput && controlActive}
                        onClick={() => {
                          if (controlActive) sendControlEvent({ kind: 'release-all' });
                          setControlActive(!controlActive);
                        }}>
                        <MousePointer2 />
                        {remoteSourceInfo.kind !== 'screen' ? 'View only' : !remoteAllowsControl
                          ? 'Host locked' : controlActive ? 'Control on' : 'Paused'}
                      </button>
                      {canSendInput && controlActive && (
                        <>
                          <button type="button" aria-pressed={touchButton === 2}
                            onClick={() => setTouchButton(b => b === 2 ? 0 : 2)}
                            title="Use a right-click on the next tap">Right-click</button>
                          <button type="button" aria-pressed={touchButton === 1}
                            onClick={() => setTouchButton(b => b === 1 ? 0 : 1)}
                            title="Use a middle-click on the next tap">Middle</button>
                          <button type="button" onClick={sendDoubleClick} title="Double-click at the last tapped spot">
                            2× Click
                          </button>
                          <button type="button" aria-expanded={showVirtualKeyboard} aria-pressed={showVirtualKeyboard}
                            onClick={() => setShowVirtualKeyboard(v => !v)}>
                            <Keyboard /> Keys
                          </button>
                        </>
                      )}
                      <button className="vd-end" type="button" onClick={handleDisconnectRemote}>
                        <Power /> End session
                      </button>
                    </>
                  )}
                  {(viewerStatus === 'connected' || isFullscreen) && document.fullscreenEnabled && (
                    <IconButton label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={toggleFullscreen}>
                      {isFullscreen ? <Minimize2 /> : <Maximize2 />}
                    </IconButton>
                  )}
                </div>
              </div>

              <div className="vd-stage">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  onMouseMove={handleVideoMouseMove}
                  onMouseDown={handleVideoMouseDown}
                  onMouseUp={handleVideoMouseUp}
                  onWheel={handleVideoWheel}
                  onTouchStart={handleVideoTouchStart}
                  onTouchMove={handleVideoTouchMove}
                  onTouchEnd={handleVideoTouchEnd}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`w-full h-full object-contain touch-none ${
                    viewerStatus === 'connected' ? 'block' : 'hidden'
                  } ${
                    controlActive && remoteAllowsControl && remoteSourceInfo.kind === 'screen'
                      ? 'cursor-crosshair'
                      : 'cursor-default'
                  }`}
                />

                {viewerStatus !== 'connected' && (
                  <EmptyDisplay connecting={viewerStatus === 'connecting'} waitingHostName={waitingHostName}
                    linkReady={linkReady} retrying={reconnecting} />
                )}
              </div>

              {viewerStatus === 'connected' && (
                <VideoMetrics getPeer={() => viewerPcRef.current || internetViewerCallRef.current?.peerConnection} />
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
              <ClipboardTools key={activeFileTarget + fileTargetLabel} name={fileTargetLabel} send={sendClipboard}
                offer={clipboardOffer?.channel === activeFileTarget ? clipboardOffer : null}
                clear={() => setClipboardOffer(null)} />
            )}

          </div>

          {isElectron && (
            <aside className="vd-host-tools">
              <div className="vd-surface vd-sharing">
                <div className="vd-row">
                  <h2 className="vd-heading"><ScreenShare /> Screen sharing</h2>
                  <IconButton label="Refresh screens and windows" onClick={refreshSources} disabled={loadingSources}>
                    <RefreshCw className={loadingSources ? 'animate-spin' : ''} />
                  </IconButton>
                </div>
                {activeHostViewer && (
                  <div className="vd-notice" role="status">
                    <span>Sharing with {activeHostViewer.name} ({activeHostViewer.address})</span>
                    <button type="button" onClick={() => stopSharing()}>Disconnect</button>
                  </div>
                )}
                {shareError && <div className="vd-notice" role="alert"><AlertCircle />{shareError}</div>}
                {switching && <p role="status" className="vd-tip">Starting screen capture…</p>}
                <div className="vd-source-tabs" role="group" aria-label="Source type">
                  {['screen', 'window'].map(kind => (
                    <button key={kind} type="button" ref={sourceKind === kind ? sharingTab : null}
                      aria-pressed={sourceKind === kind} onClick={() => setSourceKind(kind)}>
                      {kind === 'screen'
                        ? <>Screens <span>{screenSources.length}</span></>
                        : <>Windows <span>{windowSources.length}</span></>}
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
                              {source.thumbnail ? <img src={source.thumbnail} alt="" /> : <SourceIcon />}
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
                <PermissionSwitch icon={MousePointer2} label="Remote mouse and keyboard"
                  description={!canControl ? 'This host only supports viewing.' :
                    selectedSource?.kind === 'window' ? 'Windows are view only. Select a screen for control.' : ''}
                  disabled={!canControl} checked={canControl && Boolean(hostInfo?.allowRemoteControl)}
                  onChange={async next => {
                    setHostInfo(await api.setRemoteControl(next));
                    if (internetHostConnRef.current?.open) {
                      internetHostConnRef.current.send({ type: 'host-control-state', allowRemoteControl: next });
                    }
                  }} />
                <PermissionSwitch icon={FolderInput} label="Allow incoming files"
                  checked={hostInfo?.allowFileTransfer !== false}
                  onChange={async next => setHostInfo(await api.setFileTransfer(next))} />
                <PermissionSwitch icon={UserCheck} label="Require connection approval"
                  checked={hostInfo?.requireApproval !== false}
                  onChange={async next => setHostInfo(await api.setRequireApproval(next))} />
              </div>
            </aside>
          )}
        </div>
        {isElectron && <p className="vd-footnote"><LockKeyhole /> Only share your ID and PIN with someone you trust. One viewer can connect at a time.</p>}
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
          onCancel={handleCancelFile}
          onReveal={(p) => api?.revealFile(p)}
          onOpenFolder={() => api?.openReceivedFolder()}
          onOpenDownloads={(name) => (name ? api?.revealDownload?.(name) : api?.openDownloadsFolder?.())}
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
                  {hostInfo?.allowRemoteControl && screenSources.some(s => s.id === selectedSourceId)
                    ? ' with mouse and keyboard control' : ' in view-only mode'}?</> : 'No source is available. Reject and select a source before trying again.'}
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
    </section>
  );
}
