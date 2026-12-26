import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { Peer } from 'peerjs';
import {
  Monitor,
  AppWindow,
  RefreshCw,
  Copy,
  Check,
  Wifi,
  Globe,
  ShieldCheck,
  MousePointer2,
  Maximize2,
  Minimize2,
  Power,
  PlugZap,
  AlertCircle,
  KeyRound,
  Keyboard,
  Send,
  Smartphone,
  FileUp,
  UserCheck,
  UserX,
  DownloadCloud,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react';
import FileTransferPanel from './FileTransferPanel';
import ChatBoxPanel from './ChatBoxPanel';
import { WebFileTransfer } from '../lib/webFileTransfer';
import {
  APP_VERSION,
} from '../data/downloads';
import {
  generateSixDigitPin,
  loadOrCreatePin,
  savePin,
  getMobileDeviceInfo,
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
  buildIceServers,
} from '../lib/internetTransport';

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
  const [loadingSources, setLoadingSources] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [connectedViewer, setConnectedViewer] = useState(null);

  // Viewer state (Electron + Android + iOS + Web)
  const [connectMode, setConnectMode] = useState('internet'); // 'internet' | 'lan'
  const [remoteDeviceId, setRemoteDeviceId] = useState('');
  const [remoteIp, setRemoteIp] = useState('');
  const [remotePort, setRemotePort] = useState('47890');
  const [remotePin, setRemotePin] = useState('');
  const [showRelaySettings, setShowRelaySettings] = useState(false);
  const [turnConfig, setTurnConfig] = useState(() => loadTurnConfig());
  const [viewerStatus, setViewerStatus] = useState('idle'); // idle | connecting | connected | error
  const [viewerError, setViewerError] = useState('');
  const [remoteHostName, setRemoteHostName] = useState('');
  const [remoteAllowsControl, setRemoteAllowsControl] = useState(true);
  const [controlActive, setControlActive] = useState(true);
  const [touchRightClick, setTouchRightClick] = useState(false);
  const [showVirtualKeyboard, setShowVirtualKeyboard] = useState(isNativeMobile);
  const [textInput, setTextInput] = useState('');
  const [remoteSourceInfo, setRemoteSourceInfo] = useState({ kind: 'screen', name: '' });
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Internet Host state (Electron only)
  const [internetDeviceId, setInternetDeviceId] = useState(() => loadOrCreateDeviceId());
  const [internetHostStatus, setInternetHostStatus] = useState('connecting'); // connecting | online | error
  const [internetHostViewer, setInternetHostViewer] = useState(null);

  // File transfer
  const [fileTransfers, setFileTransfers] = useState([]);
  const [fileTarget, setFileTarget] = useState('viewer');
  const [linkReady, setLinkReady] = useState(false);
  const webFilesRef = useRef(null);

  // Session chat
  const [chatMessages, setChatMessages] = useState([]);

  // Host incoming connection approval (Accept / Reject)
  const [incomingRequest, setIncomingRequest] = useState(null);
  const [approvalCountdown, setApprovalCountdown] = useState(0);

  // Viewer waiting-for-approval state
  const [waitingHostName, setWaitingHostName] = useState('');
  const cancelPendingRef = useRef(false);

  // Windows auto-updater state (shared with Android / iOS / Web GitHub update checker)
  const [updaterState, setUpdaterState] = useState({ status: 'idle', message: '', percent: 0 });

  // Non-Electron device identity (Android / iOS / Web parity with Windows header pills)
  const [mobileDevice, setMobileDevice] = useState({ primaryIp: '', deviceName: '', platform: Capacitor.getPlatform() });
  const [mobilePin, setMobilePin] = useState(() => loadOrCreatePin());
  const [loadingMobileIp, setLoadingMobileIp] = useState(false);

  const refreshMobileDeviceInfo = useCallback(async () => {
    if (api) return;
    setLoadingMobileIp(true);
    try {
      const info = await getMobileDeviceInfo();
      setMobileDevice(info);
    } finally {
      setLoadingMobileIp(false);
    }
  }, [api]);

  useEffect(() => {
    if (!api) {
      refreshMobileDeviceInfo();
    }
  }, [api, refreshMobileDeviceInfo]);

  const handleCheckUpdates = async () => {
    if (api) {
      api.checkForUpdates();
      return;
    }
    setUpdaterState({ status: 'checking', version: APP_VERSION, message: '' });
    const result = await checkGitHubUpdate(APP_VERSION);
    setUpdaterState(result);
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
  const internetAuthHostIdRef = useRef('');
  const internetViewerTimerRef = useRef(null);
  const turnConfigRef = useRef(turnConfig);

  useEffect(() => {
    turnConfigRef.current = turnConfig;
  }, [turnConfig]);
  const remoteVideoRef = useRef(null);
  const viewportBoxRef = useRef(null);
  const lastMoveSentRef = useRef(0);

  useEffect(() => {
    sourcesRef.current = sources;
  }, [sources]);

  useEffect(() => {
    selectedSourceIdRef.current = selectedSourceId;
  }, [selectedSourceId]);

  useEffect(() => {
    hostInfoRef.current = hostInfo;
  }, [hostInfo]);

  const copyText = (text, field) => {
    if (!text) return;
    navigator.clipboard?.writeText(String(text));
    setCopiedField(field);
    setTimeout(() => setCopiedField(''), 1600);
  };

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
  }, []);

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
        // The Android app has no way to save big files yet; it can still send to the PC.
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
        canReceive: () => !isNativeMobile,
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
    internetHostFilesRef.current?.abortAll('Disconnected');
    if (internetHostCallRef.current) {
      try {
        internetHostCallRef.current.close();
      } catch {
        // Ignore
      }
      internetHostCallRef.current = null;
    }
    if (internetHostStreamRef.current) {
      internetHostStreamRef.current.getTracks().forEach((t) => t.stop());
      internetHostStreamRef.current = null;
    }
    if (internetHostConnRef.current) {
      try {
        internetHostConnRef.current.close();
      } catch {
        // Ignore
      }
      internetHostConnRef.current = null;
    }
    setInternetHostViewer(null);
  }, []);

  const cleanupInternetViewer = useCallback(() => {
    if (internetViewerTimerRef.current) {
      clearTimeout(internetViewerTimerRef.current);
      internetViewerTimerRef.current = null;
    }
    internetAuthHostIdRef.current = '';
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
      if (list.length > 0 && !list.some((s) => s.id === selectedSourceIdRef.current)) {
        const firstScreen = list.find((s) => s.kind === 'screen') || list[0];
        setSelectedSourceId(firstScreen.id);
        api.setActiveBounds(firstScreen.bounds);
      }
    } finally {
      setLoadingSources(false);
    }
  }, [api]);

  const cleanupHostRtc = useCallback(() => {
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
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  const cleanupWebSocket = useCallback(() => {
    webFilesRef.current?.abortAll('Disconnected');
    setLinkReady(false);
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

  const handleIncomingViewerSignal = useCallback(
    async (msg) => {
      if (msg.type === 'offer') {
        cleanupViewerRtc();
        const pc = new RTCPeerConnection({ iceServers: [] });
        viewerPcRef.current = pc;

        setRemoteSourceInfo({
          kind: msg.sourceKind || 'screen',
          name: msg.sourceName || 'Remote Screen',
        });

        pc.ondatachannel = (event) => {
          const dc = event.channel;
          viewerDcRef.current = dc;
          dc.onmessage = (dcEvent) => {
            try {
              const meta = JSON.parse(dcEvent.data);
              if (meta.type === 'source-meta') {
                setRemoteSourceInfo({ kind: meta.kind, name: meta.name });
                setRemoteAllowsControl(Boolean(meta.allowRemoteControl));
              }
            } catch {
              // Ignore
            }
          };
        };

        pc.ontrack = (event) => {
          if (remoteVideoRef.current && event.streams[0]) {
            remoteVideoRef.current.srcObject = event.streams[0];
          }
        };

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendViewerSignal({ type: 'ice-candidate', candidate: e.candidate.toJSON() });
          }
        };

        await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendViewerSignal({ type: 'answer', sdp: answer.sdp });
        setViewerStatus('connected');
      } else if (msg.type === 'ice-candidate' && msg.candidate) {
        try {
          await viewerPcRef.current?.addIceCandidate(msg.candidate);
        } catch {
          // Ignore
        }
      } else if (msg.type === 'host-control-state') {
        setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
      } else if (msg.type === 'disconnected') {
        cleanupViewerRtc();
        cleanupWebSocket();
        setLinkReady(false);
        setViewerStatus('error');
        setViewerError(msg.reason || 'Disconnected by remote host.');
      }
    },
    [cleanupViewerRtc, cleanupWebSocket, sendViewerSignal]
  );

  const captureSourceStream = useCallback(async (sourceId) => {
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: sourceId,
          maxWidth: 1920,
          maxHeight: 1080,
          maxFrameRate: 30,
        },
      },
    });
  }, []);

  const startHostStreamToViewer = useCallback(async () => {
    if (!api) return;
    cleanupHostRtc();

    let source = sourcesRef.current.find((s) => s.id === selectedSourceIdRef.current);
    if (!source) {
      const fresh = await api.getSources();
      setSources(fresh);
      source = fresh.find((s) => s.kind === 'screen') || fresh[0];
      if (source) setSelectedSourceId(source.id);
    }
    if (!source) return;

    api.setActiveBounds(source.bounds);

    let stream;
    try {
      stream = await captureSourceStream(source.id);
    } catch {
      const fallback = sourcesRef.current.find((s) => s.kind === 'screen');
      if (!fallback || fallback.id === source.id) return;
      source = fallback;
      setSelectedSourceId(source.id);
      api.setActiveBounds(source.bounds);
      stream = await captureSourceStream(source.id);
    }
    hostStreamRef.current = stream;

    const pc = new RTCPeerConnection({ iceServers: [] });
    hostPcRef.current = pc;

    const dc = pc.createDataChannel('input', { ordered: true });
    hostDcRef.current = dc;
    dc.onopen = () => {
      dc.send(
        JSON.stringify({
          type: 'source-meta',
          kind: source.kind,
          name: source.name,
          allowRemoteControl: Boolean(hostInfoRef.current?.allowRemoteControl),
        })
      );
    };
    dc.onmessage = (event) => {
      try {
        const evt = JSON.parse(event.data);
        if (hostInfoRef.current?.allowRemoteControl) {
          api.injectInput(evt);
        }
      } catch {
        // Ignore malformed control event
      }
    };

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        api.hostSendSignal({ type: 'ice-candidate', candidate: e.candidate.toJSON() });
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    api.hostSendSignal({
      type: 'offer',
      sdp: offer.sdp,
      sourceKind: source.kind,
      sourceName: source.name,
    });
  }, [api, captureSourceStream, cleanupHostRtc]);

  const handleSelectSource = async (source) => {
    setSelectedSourceId(source.id);
    if (!api) return;
    api.setActiveBounds(source.bounds);

    // Switch live track for LAN viewer
    if (hostPcRef.current && hostStreamRef.current) {
      try {
        const newStream = await captureSourceStream(source.id);
        const newTrack = newStream.getVideoTracks()[0];
        const sender = hostPcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && newTrack) {
          await sender.replaceTrack(newTrack);
          hostStreamRef.current.getTracks().forEach((t) => t.stop());
          hostStreamRef.current = newStream;
          if (hostDcRef.current?.readyState === 'open') {
            hostDcRef.current.send(
              JSON.stringify({
                type: 'source-meta',
                kind: source.kind,
                name: source.name,
                allowRemoteControl: Boolean(hostInfoRef.current?.allowRemoteControl),
              })
            );
          }
        }
      } catch {
        // Ignore if window closed before switching
      }
    }

    // Switch live track for Internet (PeerJS) viewer
    if (internetHostCallRef.current?.peerConnection && internetHostStreamRef.current) {
      try {
        const newStream = await captureSourceStream(source.id);
        const newTrack = newStream.getVideoTracks()[0];
        const sender = internetHostCallRef.current.peerConnection
          .getSenders()
          .find((s) => s.track?.kind === 'video');
        if (sender && newTrack) {
          await sender.replaceTrack(newTrack);
          internetHostStreamRef.current.getTracks().forEach((t) => t.stop());
          internetHostStreamRef.current = newStream;
          if (internetHostConnRef.current?.open) {
            internetHostConnRef.current.send({
              type: 'source-meta',
              kind: source.kind,
              name: source.name,
              allowRemoteControl: Boolean(hostInfoRef.current?.allowRemoteControl),
            });
          }
        }
      } catch {
        // Ignore if window closed before switching
      }
    }
  };

  const startInternetStreamToViewer = useCallback(
    async (conn, peer) => {
      if (!api || !peer || !conn) return;
      let source = sourcesRef.current.find((s) => s.id === selectedSourceIdRef.current);
      if (!source) {
        const fresh = await api.getSources();
        setSources(fresh);
        source = fresh.find((s) => s.kind === 'screen') || fresh[0];
        if (source) setSelectedSourceId(source.id);
      }
      if (!source) return;

      api.setActiveBounds(source.bounds);

      let stream;
      try {
        stream = await captureSourceStream(source.id);
      } catch {
        const fallback = sourcesRef.current.find((s) => s.kind === 'screen');
        if (!fallback || fallback.id === source.id) return;
        source = fallback;
        setSelectedSourceId(source.id);
        api.setActiveBounds(source.bounds);
        stream = await captureSourceStream(source.id);
      }

      if (internetHostCallRef.current) {
        try {
          internetHostCallRef.current.close();
        } catch {
          // Ignore
        }
      }
      if (internetHostStreamRef.current) {
        internetHostStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      internetHostStreamRef.current = stream;

      const call = peer.call(conn.peer, stream, {
        metadata: { sourceKind: source.kind, sourceName: source.name },
      });
      internetHostCallRef.current = call;

      if (conn.open) {
        conn.send({
          type: 'source-meta',
          kind: source.kind,
          name: source.name,
          allowRemoteControl: Boolean(hostInfoRef.current?.allowRemoteControl),
        });
      }
    },
    [api, captureSourceStream]
  );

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

      const promoteViewer = (viewerName) => {
        if (internetHostConnRef.current && internetHostConnRef.current !== conn) {
          internetHostConnRef.current.send({
            type: 'disconnected',
            reason: 'Another viewer connected',
          });
          cleanupInternetHostSession();
        }
        authenticated = true;
        internetHostConnRef.current = conn;
        setInternetHostViewer({
          address: 'Internet P2P',
          name: viewerName,
          mode: 'internet',
          connectedAt: Date.now(),
        });
        conn.send({
          type: 'auth-ok',
          hostName: hostInfoRef.current?.hostname || 'VeloxDesk PC',
          allowRemoteControl: Boolean(hostInfoRef.current?.allowRemoteControl),
          allowFileTransfer: hostInfoRef.current?.allowFileTransfer !== false,
        });
        startInternetStreamToViewer(conn, peer);
      };

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'auth') {
          if (pendingReqId || authenticated) return;
          const expectedPin = String(hostInfoRef.current?.pin || '').trim();
          if (!expectedPin || String(msg.pin || '').trim() !== expectedPin) {
            conn.send({ type: 'auth-fail', reason: 'Invalid session PIN' });
            setTimeout(() => {
              try {
                conn.close();
              } catch {
                // Ignore
              }
            }, 150);
            return;
          }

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
          setIncomingRequest({
            requestId: reqId,
            name: viewerName,
            address: 'Internet P2P (Any Network)',
            source: 'internet',
            expiresAt,
          });
          return;
        }

        if (!authenticated) return;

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
        if (internetHostConnRef.current === conn) {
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
    startInternetStreamToViewer,
  ]);

  // Electron IPC listeners
  useEffect(() => {
    if (!api) return () => cleanupWebSocket();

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
      startHostStreamToViewer();
    });
    const unsubLeft = api.onHostViewerLeft(() => {
      setConnectedViewer(null);
      cleanupHostRtc();
    });
    const unsubHostSignal = api.onHostSignal(async (msg) => {
      const pc = hostPcRef.current;
      if (!pc) return;
      if (msg.type === 'answer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
      } else if (msg.type === 'ice-candidate' && msg.candidate) {
        try {
          await pc.addIceCandidate(msg.candidate);
        } catch {
          // Ignore stale candidate
        }
      }
    });

    const unsubViewerSignal = api.onViewerSignal(handleIncomingViewerSignal);
    const unsubViewerStatus = api.onViewerStatus((st) => {
      if (st?.state === 'pending') {
        setWaitingHostName(st.hostName || 'the host PC');
      }
    });
    const unsubFile = api.onFileEvent(applyFileEvent);
    const unsubChat = api.onChatEvent(applyChatEvent);
    const unsubIncoming = api.onHostIncomingRequest((req) => {
      setIncomingRequest(req);
    });
    const unsubIncomingCancelled = api.onHostIncomingCancelled(({ requestId }) => {
      setIncomingRequest((prev) => (prev && prev.requestId === requestId ? null : prev));
    });
    const unsubUpdater = api.onUpdaterStatus((payload) => {
      if (payload) setUpdaterState(payload);
    });

    const unsubViewerClosed = api.onViewerClosed(() => {
      cleanupViewerRtc();
      setLinkReady(false);
      setWaitingHostName('');
      setViewerStatus((prev) => (prev === 'connected' ? 'idle' : prev));
    });

    return () => {
      unsubState();
      unsubJoined();
      unsubLeft();
      unsubHostSignal();
      unsubViewerSignal();
      unsubViewerStatus();
      unsubViewerClosed();
      unsubFile();
      unsubChat();
      unsubIncoming();
      unsubIncomingCancelled();
      unsubUpdater();
      cleanupHostRtc();
      cleanupViewerRtc();
    };
  }, [
    api,
    applyChatEvent,
    applyFileEvent,
    cleanupHostRtc,
    cleanupViewerRtc,
    cleanupWebSocket,
    handleIncomingViewerSignal,
    refreshSources,
    startHostStreamToViewer,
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
  useEffect(() => {
    return () => {
      cleanupWebSocket();
      cleanupInternetViewer();
      cleanupViewerRtc();
    };
  }, [cleanupInternetViewer, cleanupViewerRtc, cleanupWebSocket]);

  const connectViaBrowserWebSocket = (host, port, pin) => {
    cleanupWebSocket();
    cleanupViewerRtc();

    const targetHost = String(host || '').trim();
    const targetPort = Number(port) || 47890;
    if (!targetHost) {
      setViewerStatus('error');
      setViewerError('Please enter a valid PC IP address.');
      return;
    }

    let settled = false;
    let ws;
    try {
      ws = new WebSocket(`ws://${targetHost}:${targetPort}`);
    } catch (err) {
      setViewerStatus('error');
      setViewerError(err?.message || 'Unable to open WebSocket connection.');
      return;
    }
    webWsRef.current = ws;

    let timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          ws.close();
        } catch {
          // Ignore
        }
        setWaitingHostName('');
        setViewerStatus('error');
        setViewerError(
          `Connection timed out reaching ${targetHost}:${targetPort}. Make sure both devices are on the same Wi-Fi (no Guest/AP isolation) and Windows Firewall allows VeloxDesk. Tip: test http://${targetHost}:${targetPort} in this device's browser.`
        );
      }
    }, 6000);

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'auth',
          pin: String(pin || '').trim(),
          viewerName: isNativeMobile ? 'Android Phone' : 'Web Browser',
        })
      );
    };

    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'auth-pending') {
        clearTimeout(timer);
        const waitMs = ((Number(msg.timeoutSec) || 45) + 5) * 1000;
        setWaitingHostName(msg.hostName || targetHost);
        timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            try {
              ws.close();
            } catch {
              // Ignore
            }
            setWaitingHostName('');
            setViewerStatus('error');
            setViewerError('Connection request timed out waiting for the host to accept.');
          }
        }, waitMs);
        return;
      }

      if (msg.type === 'auth-ok') {
        clearTimeout(timer);
        settled = true;
        setWaitingHostName('');
        setRemoteHostName(msg.hostName || targetHost);
        setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
        setLinkReady(true);
        return;
      }

      if (msg.type === 'auth-fail') {
        clearTimeout(timer);
        settled = true;
        setWaitingHostName('');
        setViewerStatus('error');
        setViewerError(msg.reason || 'Invalid session PIN');
        ws.close();
        return;
      }

      if (typeof msg.type === 'string' && msg.type.startsWith('file-')) {
        getWebFiles().handleMessage(msg);
        return;
      }

      if (msg.type === 'chat-message') {
        const text = String(msg.text || '').trim().slice(0, 2000);
        if (!text) return;
        applyChatEvent({
          id: typeof msg.id === 'string' ? msg.id : `c${Date.now()}${Math.random()}`,
          senderName: String(msg.senderName || targetHost).slice(0, 64),
          text,
          timestamp: Number.isFinite(Number(msg.timestamp)) ? Number(msg.timestamp) : Date.now(),
          channel: 'viewer',
          self: false,
        });
        return;
      }

      await handleIncomingViewerSignal(msg);
    };

    ws.onerror = () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        setViewerStatus('error');
        setViewerError(`Could not reach ${targetHost}:${targetPort}`);
      }
    };

    ws.onclose = () => {
      clearTimeout(timer);
      if (webWsRef.current === ws) {
        webWsRef.current = null;
      }
      webFilesRef.current?.abortAll('The other device disconnected');
      setLinkReady(false);
      cleanupViewerRtc();
      setViewerStatus((prev) => (prev === 'connected' ? 'idle' : prev));
    };
  };

  const connectViaInternet = (rawId, pin) => {
    cleanupWebSocket();
    cleanupInternetViewer();
    cleanupViewerRtc();
    viewerTransportRef.current = 'internet';

    const targetPeerId = normalizePeerId(rawId);
    if (!targetPeerId) {
      setViewerStatus('error');
      setViewerError('Please enter a valid 9-digit Device ID (e.g. 842 915 307).');
      return;
    }

    let settled = false;
    const peer = new Peer({
      config: { iceServers: buildIceServers(turnConfigRef.current) },
    });
    internetViewerPeerRef.current = peer;

    const failWith = (message) => {
      if (internetViewerTimerRef.current) {
        clearTimeout(internetViewerTimerRef.current);
        internetViewerTimerRef.current = null;
      }
      if (!settled) {
        settled = true;
        setWaitingHostName('');
        setViewerStatus('error');
        setViewerError(message);
      }
      cleanupInternetViewer();
    };

    internetViewerTimerRef.current = setTimeout(() => {
      failWith(
        'Could not reach that PC over the internet. Check that VeloxDesk is open on the PC and its Internet ID shows Online.'
      );
    }, 15000);

    peer.on('error', (err) => {
      if (err?.type === 'peer-unavailable') {
        failWith('That Device ID is offline or incorrect. Make sure VeloxDesk is open on the PC.');
      } else {
        failWith(err?.message || 'Internet signaling error. Check your connection and try again.');
      }
    });

    peer.on('call', (call) => {
      // Security: only accept media streams from the authenticated target host.
      if (!internetAuthHostIdRef.current || call.peer !== internetAuthHostIdRef.current) {
        try {
          call.close();
        } catch {
          // Ignore
        }
        return;
      }
      internetViewerCallRef.current = call;
      if (call.metadata) {
        setRemoteSourceInfo({
          kind: call.metadata.sourceKind || 'screen',
          name: call.metadata.sourceName || 'Remote Screen',
        });
      }
      call.answer();
      call.on('stream', (stream) => {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
        }
        setViewerStatus('connected');
      });
      call.on('close', () => {
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      });
    });

    peer.on('open', () => {
      const conn = peer.connect(targetPeerId, { reliable: true });
      internetViewerConnRef.current = conn;

      conn.on('open', () => {
        conn.send({
          type: 'auth',
          pin: String(pin || '').trim(),
          viewerName: isNativeMobile
            ? 'Android Phone'
            : api
            ? hostInfoRef.current?.hostname || 'Desktop PC'
            : 'Web Browser',
        });
      });

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'auth-pending') {
          if (internetViewerTimerRef.current) clearTimeout(internetViewerTimerRef.current);
          const waitMs = ((Number(msg.timeoutSec) || 45) + 5) * 1000;
          setWaitingHostName(msg.hostName || formatDeviceId(rawId));
          internetViewerTimerRef.current = setTimeout(() => {
            failWith('Connection request timed out waiting for the host to accept.');
          }, waitMs);
          return;
        }

        if (msg.type === 'auth-ok') {
          if (internetViewerTimerRef.current) {
            clearTimeout(internetViewerTimerRef.current);
            internetViewerTimerRef.current = null;
          }
          settled = true;
          internetAuthHostIdRef.current = targetPeerId;
          setWaitingHostName('');
          setRemoteHostName(msg.hostName || formatDeviceId(rawId));
          setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
          setLinkReady(true);
          return;
        }

        if (msg.type === 'auth-fail') {
          failWith(msg.reason || 'Invalid session PIN');
          return;
        }

        if (msg.type === 'source-meta') {
          setRemoteSourceInfo({ kind: msg.kind || 'screen', name: msg.name || 'Remote Screen' });
          setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
          return;
        }

        if (msg.type === 'host-control-state') {
          setRemoteAllowsControl(Boolean(msg.allowRemoteControl));
          return;
        }

        if (msg.type === 'disconnected') {
          cleanupInternetViewer();
          cleanupViewerRtc();
          setLinkReady(false);
          setViewerStatus('error');
          setViewerError(msg.reason || 'Disconnected by remote host.');
          return;
        }

        if (msg.type === 'chat-message') {
          const text = String(msg.text || '').trim().slice(0, 2000);
          if (!text) return;
          applyChatEvent({
            id: typeof msg.id === 'string' ? msg.id : `c${Date.now()}`,
            senderName: String(msg.senderName || 'Remote PC').slice(0, 64),
            text,
            timestamp: Number.isFinite(Number(msg.timestamp)) ? Number(msg.timestamp) : Date.now(),
            channel: 'viewer',
            self: false,
          });
          return;
        }

        if (typeof msg.type === 'string' && msg.type.startsWith('file-')) {
          getInternetViewerFiles().handleMessage(msg);
        }
      });

      conn.on('close', () => {
        if (internetViewerConnRef.current === conn) {
          internetViewerFilesRef.current?.abortAll('The other device disconnected');
          cleanupInternetViewer();
          cleanupViewerRtc();
          setLinkReady(false);
          setWaitingHostName('');
          setViewerStatus((prev) => (prev === 'connected' ? 'idle' : prev));
        }
      });
    });
  };

  const handleConnectRemote = async (e) => {
    e.preventDefault();
    cancelPendingRef.current = false;
    setWaitingHostName('');
    setViewerError('');
    setViewerStatus('connecting');

    if (connectMode === 'internet') {
      connectViaInternet(remoteDeviceId, remotePin);
      return;
    }

    viewerTransportRef.current = 'lan';

    if (api) {
      const res = await api.connectHost({
        host: remoteIp,
        port: remotePort,
        pin: remotePin,
        viewerName: hostInfo?.hostname,
      });

      setWaitingHostName('');

      if (!res.ok) {
        if (cancelPendingRef.current) {
          cancelPendingRef.current = false;
          setViewerStatus('idle');
          return;
        }
        setViewerStatus('error');
        setViewerError(res.error || 'Unable to connect.');
        return;
      }

      setRemoteHostName(res.hostName || remoteIp);
      setRemoteAllowsControl(Boolean(res.allowRemoteControl));
      setLinkReady(true);
      return;
    }

    connectViaBrowserWebSocket(remoteIp, remotePort, remotePin);
  };

  const handleDisconnectRemote = async () => {
    cancelPendingRef.current = true;
    setWaitingHostName('');
    if (viewerTransportRef.current === 'internet') {
      cleanupInternetViewer();
    } else if (api) {
      await api.disconnectHost();
    } else {
      cleanupWebSocket();
    }
    cleanupViewerRtc();
    setLinkReady(false);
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
    sendControlEvent({ kind: 'wheel', deltaY: e.deltaY });
  };

  // Touch-to-mouse handlers for Android phone/tablet control
  const handleVideoTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const coords = getNormalizedVideoCoords(touch.clientX, touch.clientY, remoteVideoRef.current);
    if (!coords) return;
    const btn = touchRightClick ? 2 : 0;
    sendControlEvent({ kind: 'mousedown', nx: coords.nx, ny: coords.ny, button: btn });
  };

  const handleVideoTouchMove = (e) => {
    if (e.touches.length !== 1) return;
    const now = performance.now();
    if (now - lastMoveSentRef.current < 16) return;
    const touch = e.touches[0];
    const coords = getNormalizedVideoCoords(touch.clientX, touch.clientY, remoteVideoRef.current);
    if (!coords) return;
    lastMoveSentRef.current = now;
    sendControlEvent({ kind: 'mousemove', nx: coords.nx, ny: coords.ny });
  };

  const handleVideoTouchEnd = () => {
    const btn = touchRightClick ? 2 : 0;
    sendControlEvent({ kind: 'mouseup', button: btn });
    if (touchRightClick) setTouchRightClick(false);
  };

  const handleVideoKeyDown = (e) => {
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

  const sendSpecialKey = (code, keyCode) => {
    sendControlEvent({ kind: 'keydown', code, keyCode });
    setTimeout(() => {
      sendControlEvent({ kind: 'keyup', code, keyCode });
    }, 30);
  };

  const handleSendText = (e) => {
    e.preventDefault();
    if (!textInput) return;
    sendControlEvent({ kind: 'text', text: textInput });
    setTextInput('');
  };

  const toggleFullscreen = () => {
    const el = viewportBoxRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const activeHostViewer = connectedViewer || internetHostViewer;
  const hostUsesInternet = !connectedViewer && Boolean(internetHostViewer);

  const fileTargets = [];
  if (linkReady) fileTargets.push({ id: 'viewer', label: 'To remote PC' });
  if (isElectron && activeHostViewer) fileTargets.push({ id: 'host', label: 'To connected viewer' });
  const activeFileTarget =
    fileTargets.find((t) => t.id === fileTarget)?.id || fileTargets[0]?.id || null;
  const fileTargetLabel =
    activeFileTarget === 'host'
      ? activeHostViewer?.name || 'the connected viewer'
      : remoteHostName || (connectMode === 'internet' ? formatDeviceId(remoteDeviceId) : remoteIp) || 'the remote PC';

  const handleSendFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0 || !activeFileTarget) return;
    if (activeFileTarget === 'viewer' && viewerTransportRef.current === 'internet') {
      getInternetViewerFiles().sendFiles(files);
      return;
    }
    if (activeFileTarget === 'host' && hostUsesInternet) {
      getInternetHostFiles().sendFiles(files);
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

  return (
    <section className="py-6 sm:py-10 bg-[#f8f9ff] min-h-[calc(100vh-4rem)]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 space-y-6">
        {/* Host Top Identity & LAN IP Bar (shown in Electron Desktop App) */}
        {isElectron ? (
          <>
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      hostInfo?.serverRunning ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                    }`}
                  />
                  <h1 className="text-lg font-bold text-slate-900">
                    This PC: {hostInfo?.hostname || 'Loading...'}
                  </h1>
                  <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                    {hostInfo?.serverRunning ? `Listening on port ${hostInfo.port}` : 'Server Stopped'}
                  </span>
                  {hostInfo?.version && (
                    <span className="text-[11px] font-mono text-slate-500">
                      v{hostInfo.version}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  No same Wi-Fi needed: share your <strong>Internet ID</strong> and <strong>Session PIN</strong> to connect from mobile data or anywhere. (LAN IP also works on the same Wi-Fi.)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => api.checkForUpdates()}
                  disabled={updaterState.status === 'checking' || updaterState.status === 'downloading'}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-60 cursor-pointer"
                  title="Check GitHub Releases for a newer VeloxDesk version"
                >
                  <DownloadCloud className="w-4 h-4 text-indigo-600" />
                  {updaterState.status === 'checking' ? 'Checking...' : 'Check Updates'}
                </button>
                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2">
                  <Globe className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-emerald-700 flex items-center gap-1">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          internetHostStatus === 'online'
                            ? 'bg-emerald-500'
                            : internetHostStatus === 'connecting'
                            ? 'bg-amber-400 animate-pulse'
                            : 'bg-rose-500'
                        }`}
                      />
                      Internet ID ({internetHostStatus === 'online' ? 'Online' : internetHostStatus === 'connecting' ? 'Connecting' : 'Offline'})
                    </div>
                    <div className="text-sm font-mono font-bold text-slate-900 tracking-wider">
                      {formatDeviceId(internetDeviceId)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(formatDeviceId(internetDeviceId), 'internet-id')}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-emerald-700 cursor-pointer"
                    title="Copy Internet Device ID"
                  >
                    {copiedField === 'internet-id' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fresh = generateNineDigitId();
                      saveDeviceId(fresh);
                      setInternetDeviceId(fresh);
                    }}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-emerald-700 cursor-pointer"
                    title="Generate New Internet ID"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-2 bg-[#eff3ff] border border-indigo-100 rounded-xl px-3.5 py-2">
                  <Wifi className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      My LAN IP
                    </div>
                    <div className="text-sm font-mono font-bold text-slate-900">
                      {hostInfo?.primaryIp || '127.0.0.1'}:{hostInfo?.port || 47890}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(hostInfo?.primaryIp, 'ip')}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-indigo-600 cursor-pointer"
                    title="Copy IP Address"
                  >
                    {copiedField === 'ip' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2 bg-[#eff3ff] border border-indigo-100 rounded-xl px-3.5 py-2">
                  <KeyRound className="w-4 h-4 text-purple-600 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Session PIN
                    </div>
                    <div className="text-sm font-mono font-bold text-slate-900 tracking-wider">
                      {hostInfo?.pin || '------'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(hostInfo?.pin, 'pin')}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-indigo-600 cursor-pointer"
                    title="Copy PIN"
                  >
                    {copiedField === 'pin' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={async () => setHostInfo(await api.regeneratePin())}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-indigo-600 cursor-pointer"
                    title="Generate New PIN"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Auto-updater status banner */}
            {updaterState.status !== 'idle' && (
              <div
                className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  updaterState.status === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : updaterState.status === 'available' || updaterState.status === 'downloaded'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  <Sparkles className="w-4 h-4 shrink-0 text-indigo-600" />
                  {updaterState.status === 'checking' && 'Checking GitHub Releases for updates...'}
                  {updaterState.status === 'available' &&
                    `VeloxDesk v${updaterState.latestVersion} is available (you have v${updaterState.version}).`}
                  {updaterState.status === 'downloading' &&
                    `Downloading update... ${updaterState.percent || 0}%`}
                  {updaterState.status === 'downloaded' &&
                    `Update v${updaterState.latestVersion || ''} is ready. Restart to install.`}
                  {(updaterState.status === 'not-available' ||
                    updaterState.status === 'dev' ||
                    updaterState.status === 'error') &&
                    updaterState.message}
                </div>
                <div className="flex items-center gap-2">
                  {updaterState.status === 'available' && (
                    <button
                      type="button"
                      onClick={() => api.downloadUpdate()}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                    >
                      Download Update
                    </button>
                  )}
                  {updaterState.status === 'downloaded' && (
                    <button
                      type="button"
                      onClick={() => api.installUpdate()}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                    >
                      Restart &amp; Install
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setUpdaterState({ status: 'idle', message: '', percent: 0 })}
                    className="text-slate-500 hover:text-slate-800 font-semibold cursor-pointer px-1"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {hostInfo?.addresses?.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 px-1">
                <span className="font-semibold text-slate-700">Available Interfaces:</span>
                {hostInfo.addresses.map((addr) => (
                  <button
                    key={`${addr.interface}-${addr.address}`}
                    type="button"
                    onClick={() => copyText(addr.address, addr.address)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 font-mono cursor-pointer"
                  >
                    <span className="text-slate-400 font-sans">{addr.interface}:</span>
                    <span className="font-semibold text-slate-800">{addr.address}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#b855ff] via-[#6366f1] to-[#3b66ff] flex items-center justify-center text-white shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <h1 className="text-base sm:text-lg font-bold text-slate-900">
                    {mobileDevice.deviceName || (isNativeMobile ? 'VeloxDesk Mobile' : 'VeloxDesk Web Viewer')}
                  </h1>
                  <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
                    v{APP_VERSION}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Connect to a Windows/macOS PC from mobile data, any Wi-Fi, or LAN — no same Wi-Fi needed.
                  {isNativeMobile ? ' (Incoming screen hosting is desktop-only.)' : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={handleCheckUpdates}
                  disabled={updaterState.status === 'checking'}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-60 cursor-pointer"
                  title="Check GitHub Releases for a newer VeloxDesk version"
                >
                  <DownloadCloud className="w-4 h-4 text-indigo-600" />
                  {updaterState.status === 'checking' ? 'Checking...' : 'Check Updates'}
                </button>

                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2">
                  <Globe className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-emerald-700 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Internet ID (Ready)
                    </div>
                    <div className="text-sm font-mono font-bold text-slate-900 tracking-wider">
                      {formatDeviceId(internetDeviceId)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(formatDeviceId(internetDeviceId), 'internet-id')}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-emerald-700 cursor-pointer"
                    title="Copy Internet Device ID"
                  >
                    {copiedField === 'internet-id' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fresh = generateNineDigitId();
                      saveDeviceId(fresh);
                      setInternetDeviceId(fresh);
                    }}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-emerald-700 cursor-pointer"
                    title="Generate New Internet ID"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2 bg-[#eff3ff] border border-indigo-100 rounded-xl px-3.5 py-2">
                  <Wifi className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      My LAN IP
                    </div>
                    <div className="text-sm font-mono font-bold text-slate-900">
                      {mobileDevice.primaryIp || (loadingMobileIp ? 'Detecting...' : 'Hidden by OS/Browser')}
                    </div>
                  </div>
                  {mobileDevice.primaryIp && (
                    <button
                      type="button"
                      onClick={() => copyText(mobileDevice.primaryIp, 'ip')}
                      className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-indigo-600 cursor-pointer"
                      title="Copy IP Address"
                    >
                      {copiedField === 'ip' ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={refreshMobileDeviceInfo}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-indigo-600 cursor-pointer"
                    title="Refresh LAN IP"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingMobileIp ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="flex items-center gap-2 bg-[#eff3ff] border border-indigo-100 rounded-xl px-3.5 py-2">
                  <KeyRound className="w-4 h-4 text-purple-600 shrink-0" />
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                      Session PIN
                    </div>
                    <div className="text-sm font-mono font-bold text-slate-900 tracking-wider">
                      {mobilePin}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(mobilePin, 'pin')}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-indigo-600 cursor-pointer"
                    title="Copy PIN"
                  >
                    {copiedField === 'pin' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fresh = generateSixDigitPin();
                      savePin(fresh);
                      setMobilePin(fresh);
                    }}
                    className="p-1.5 rounded-lg hover:bg-white text-slate-500 hover:text-indigo-600 cursor-pointer"
                    title="Generate New PIN"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {updaterState.status !== 'idle' && (
              <div
                className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                  updaterState.status === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : updaterState.status === 'available'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  <Sparkles className="w-4 h-4 shrink-0 text-indigo-600" />
                  {updaterState.status === 'checking'
                    ? 'Checking GitHub Releases for updates...'
                    : updaterState.message}
                </div>
                <div className="flex items-center gap-2">
                  {updaterState.status === 'available' && (updaterState.downloadUrl || updaterState.releaseUrl) && (
                    <a
                      href={updaterState.downloadUrl || updaterState.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
                    >
                      {updaterState.fileName?.toLowerCase().endsWith('.apk')
                        ? `Download APK v${updaterState.latestVersion}`
                        : updaterState.fileName?.toLowerCase().endsWith('.ipa')
                        ? `Download IPA v${updaterState.latestVersion}`
                        : `View v${updaterState.latestVersion}`}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setUpdaterState({ status: 'idle', message: '', percent: 0 })}
                    className="text-slate-500 hover:text-slate-800 font-semibold cursor-pointer px-1"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Connect to Another PC / Remote Viewport */}
          <div className={isElectron ? 'lg:col-span-7 space-y-5' : 'lg:col-span-12 space-y-5'}>
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <PlugZap className="w-4 h-4 text-indigo-600" />
                    Connect to a Windows Laptop or PC
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {connectMode === 'internet'
                      ? 'Works over mobile data (4G/5G) or any Wi-Fi — no same network needed.'
                      : 'Direct connection when both devices are on the same Wi-Fi / LAN.'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex bg-slate-100 p-1 rounded-xl text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setConnectMode('internet');
                        setViewerError('');
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${
                        connectMode === 'internet'
                          ? 'bg-white text-indigo-600 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Internet ID
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConnectMode('lan');
                        setViewerError('');
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${
                        connectMode === 'lan'
                          ? 'bg-white text-indigo-600 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Wifi className="w-3.5 h-3.5" />
                      LAN IP
                    </button>
                  </div>

                  {isElectron && connectMode === 'lan' && viewerStatus !== 'connected' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemoteIp('127.0.0.1');
                        setRemotePort(String(hostInfo?.port || 47890));
                        setRemotePin(hostInfo?.pin || '');
                      }}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg cursor-pointer shrink-0"
                    >
                      Test Local
                    </button>
                  )}
                </div>
              </div>

              <form onSubmit={handleConnectRemote} className="grid sm:grid-cols-12 gap-3">
                {connectMode === 'internet' ? (
                  <div className="sm:col-span-7">
                    <label htmlFor="rd-device-id" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      PC Internet Device ID (9 digits)
                    </label>
                    <input
                      id="rd-device-id"
                      name="remoteDeviceId"
                      type="text"
                      inputMode="numeric"
                      value={remoteDeviceId}
                      onChange={(e) => setRemoteDeviceId(e.target.value)}
                      placeholder="e.g. 842 915 307"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      required
                    />
                  </div>
                ) : (
                  <>
                    <div className="sm:col-span-5">
                      <label htmlFor="rd-ip" className="block text-[11px] font-semibold text-slate-600 mb-1">
                        PC LAN IP Address
                      </label>
                      <input
                        id="rd-ip"
                        name="remoteIp"
                        type="text"
                        value={remoteIp}
                        onChange={(e) => setRemoteIp(e.target.value)}
                        placeholder="e.g. 192.168.1.45"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="rd-port" className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Port
                      </label>
                      <input
                        id="rd-port"
                        name="remotePort"
                        type="text"
                        value={remotePort}
                        onChange={(e) => setRemotePort(e.target.value)}
                        placeholder="47890"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        required
                      />
                    </div>
                  </>
                )}
                <div className="sm:col-span-3">
                  <label htmlFor="rd-pin" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Session PIN
                  </label>
                  <input
                    id="rd-pin"
                    name="remotePin"
                    type="text"
                    inputMode="numeric"
                    value={remotePin}
                    onChange={(e) => setRemotePin(e.target.value)}
                    placeholder="6-digit PIN"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                </div>
                <div className="sm:col-span-2 flex items-end">
                  {viewerStatus === 'connected' || linkReady || waitingHostName ? (
                    <button
                      type="button"
                      onClick={handleDisconnectRemote}
                      className="w-full inline-flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold py-2.5 px-3 rounded-lg cursor-pointer"
                    >
                      <Power className="w-4 h-4" />
                      {waitingHostName ? 'Cancel' : 'End'}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={viewerStatus === 'connecting'}
                      className="w-full inline-flex items-center justify-center gap-1.5 bg-[#f43e63] hover:bg-[#e12d52] disabled:opacity-60 text-white text-sm font-semibold py-2.5 px-3 rounded-lg cursor-pointer"
                    >
                      {viewerStatus === 'connecting' ? 'Connecting...' : 'Connect'}
                    </button>
                  )}
                </div>
              </form>

              {connectMode === 'internet' && (
                <div className="pt-1 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowRelaySettings((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-indigo-600 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    {showRelaySettings ? 'Hide Relay (TURN) Settings' : 'Relay (TURN) Settings (optional, for strict 4G/5G NAT)'}
                  </button>
                  {showRelaySettings && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 grid sm:grid-cols-3 gap-2.5 text-xs">
                      <input
                        type="text"
                        value={turnConfig.urls}
                        onChange={(e) => {
                          const next = { ...turnConfig, urls: e.target.value };
                          setTurnConfig(next);
                          saveTurnConfig(next);
                        }}
                        placeholder="turn:relay.example.com:3478"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                      <input
                        type="text"
                        value={turnConfig.username}
                        onChange={(e) => {
                          const next = { ...turnConfig, username: e.target.value };
                          setTurnConfig(next);
                          saveTurnConfig(next);
                        }}
                        placeholder="TURN username"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                      <input
                        type="password"
                        value={turnConfig.credential}
                        onChange={(e) => {
                          const next = { ...turnConfig, credential: e.target.value };
                          setTurnConfig(next);
                          saveTurnConfig(next);
                        }}
                        placeholder="TURN credential"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  )}
                </div>
              )}

              {viewerError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{viewerError}</span>
                </div>
              )}
            </div>

            {/* Remote Screen Viewport */}
            <div
              ref={viewportBoxRef}
              tabIndex={0}
              onKeyDown={handleVideoKeyDown}
              onKeyUp={handleVideoKeyUp}
              className="rounded-2xl overflow-hidden border border-slate-800 bg-slate-950 shadow-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-slate-900 border-b border-slate-800 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      viewerStatus === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
                    }`}
                  />
                  <span className="font-semibold text-white truncate max-w-[200px] sm:max-w-none">
                    {viewerStatus === 'connected'
                      ? `${remoteHostName} — ${remoteSourceInfo.name}`
                      : 'Remote Display Viewport'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  {viewerStatus === 'connected' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setControlActive(!controlActive)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                          controlActive && remoteAllowsControl && remoteSourceInfo.kind === 'screen'
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        <MousePointer2 className="w-3.5 h-3.5" />
                        {remoteSourceInfo.kind !== 'screen'
                          ? 'View Only'
                          : !remoteAllowsControl
                          ? 'Host Locked'
                          : controlActive
                          ? 'Control On'
                          : 'Paused'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setTouchRightClick(!touchRightClick)}
                        className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                          touchRightClick
                            ? 'bg-purple-600 text-white'
                            : 'bg-slate-800 text-slate-300 hover:text-white'
                        }`}
                        title="Next tap performs a right-click"
                      >
                        Right-Click
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowVirtualKeyboard(!showVirtualKeyboard)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                          showVirtualKeyboard
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        <Keyboard className="w-3.5 h-3.5" />
                        Keys
                      </button>

                      <button
                        type="button"
                        onClick={toggleFullscreen}
                        className="p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                        title="Toggle Fullscreen"
                      >
                        {isFullscreen ? (
                          <Minimize2 className="w-3.5 h-3.5" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="relative aspect-video bg-slate-950 flex items-center justify-center touch-none">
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
                  <div className="text-center px-6 py-10 space-y-2.5 max-w-md">
                    <Monitor className="w-10 h-10 text-slate-600 mx-auto" />
                    <p className="text-sm font-medium text-slate-300">
                      {viewerStatus === 'connecting'
                        ? waitingHostName
                          ? `Waiting for ${waitingHostName} to accept your connection...`
                          : linkReady
                          ? 'Connected. Waiting for the PC to start sharing its screen... (you can already send files)'
                          : 'Authenticating & establishing WebRTC peer stream...'
                        : 'No active remote session'}
                    </p>
                    <p className="text-xs text-slate-500">
                      Enter the Windows PC&apos;s Internet ID (or LAN IP) and 6-digit PIN above to stream its screen and control it via mouse, keyboard, or touch.
                    </p>
                  </div>
                )}
              </div>

              {/* Mobile / Virtual Keyboard & Quick Keys Bar */}
              {viewerStatus === 'connected' && showVirtualKeyboard && (
                <div className="bg-slate-900 border-t border-slate-800 p-3 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Esc', code: 'Escape', keyCode: 27 },
                      { label: 'Tab', code: 'Tab', keyCode: 9 },
                      { label: 'Enter', code: 'Enter', keyCode: 13 },
                      { label: 'Backspace', code: 'Backspace', keyCode: 8 },
                      { label: 'Win', code: 'MetaLeft', keyCode: 91 },
                      { label: 'Up', code: 'ArrowUp', keyCode: 38 },
                      { label: 'Down', code: 'ArrowDown', keyCode: 40 },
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
                  </div>

                  <form onSubmit={handleSendText} className="flex gap-2">
                    <input
                      type="text"
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder="Type text to send to remote PC..."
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

            <FileTransferPanel
              targets={fileTargets}
              activeTarget={activeFileTarget}
              onChangeTarget={setFileTarget}
              targetLabel={fileTargetLabel}
              transfers={fileTransfers}
              onSendFiles={handleSendFiles}
              onBrowse={api ? () => api.pickAndSendFiles(activeFileTarget) : undefined}
              onCancel={handleCancelFile}
              onReveal={(p) => api?.revealFile(p)}
              onOpenFolder={() => api?.openReceivedFolder()}
              onClear={handleClearFinished}
              isElectron={isElectron}
              receiveEnabled={hostInfo?.allowFileTransfer !== false}
            />

            {!isElectron && (
              <ChatBoxPanel
                targets={fileTargets}
                activeTarget={activeFileTarget}
                onChangeTarget={setFileTarget}
                targetLabel={fileTargetLabel}
                messages={chatMessages}
                onSendMessage={handleSendChat}
                onClearMessages={handleClearChat}
              />
            )}
          </div>

          {/* Host Controls (Electron PC only) */}
          {isElectron && (
            <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl bg-white border border-slate-200 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    My Displays &amp; Open Windows
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Choose which screen or window remote viewers see.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={refreshSources}
                  disabled={loadingSources}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingSources ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              <div className="rounded-xl bg-[#eff3ff] border border-indigo-100 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <ShieldCheck className="w-4 h-4 text-indigo-600" />
                    Allow Remote Mouse &amp; Keyboard
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(hostInfo?.allowRemoteControl)}
                    onClick={async () => {
                      const next = !hostInfo?.allowRemoteControl;
                      const updated = await api.setRemoteControl(next);
                      setHostInfo(updated);
                      if (internetHostConnRef.current?.open) {
                        internetHostConnRef.current.send({
                          type: 'host-control-state',
                          allowRemoteControl: next,
                        });
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                      hostInfo?.allowRemoteControl ? 'bg-indigo-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        hostInfo?.allowRemoteControl ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-indigo-200/70">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <FileUp className="w-4 h-4 text-indigo-600" />
                    Allow File Transfer
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hostInfo?.allowFileTransfer !== false}
                    onClick={async () => {
                      const updated = await api.setFileTransfer(hostInfo?.allowFileTransfer === false);
                      setHostInfo(updated);
                    }}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                      hostInfo?.allowFileTransfer !== false ? 'bg-indigo-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        hostInfo?.allowFileTransfer !== false ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-indigo-200/70">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                    Ask to Accept / Reject Connections
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hostInfo?.requireApproval !== false}
                    onClick={async () => {
                      const updated = await api.setRequireApproval(hostInfo?.requireApproval === false);
                      setHostInfo(updated);
                    }}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                      hostInfo?.requireApproval !== false ? 'bg-indigo-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        hostInfo?.requireApproval !== false ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {activeHostViewer ? (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-indigo-200/70 text-xs">
                    <span className="text-emerald-700 font-semibold">
                      Viewer connected: {activeHostViewer.name} ({activeHostViewer.address})
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (connectedViewer) {
                          await api.disconnectViewer();
                          setConnectedViewer(null);
                          cleanupHostRtc();
                        }
                        if (internetHostViewer) {
                          if (internetHostConnRef.current?.open) {
                            internetHostConnRef.current.send({
                              type: 'disconnected',
                              reason: 'Host ended the session',
                            });
                          }
                          cleanupInternetHostSession();
                        }
                      }}
                      className="text-rose-600 hover:text-rose-800 font-semibold cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500">
                    Waiting for incoming connection via Internet ID{' '}
                    <span className="font-mono font-semibold text-emerald-700">
                      {formatDeviceId(internetDeviceId)}
                    </span>{' '}
                    or LAN{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      {hostInfo?.primaryIp}:{hostInfo?.port}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Monitor className="w-3.5 h-3.5" />
                  Screens (Full Control Supported)
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {screenSources.map((src) => {
                    const active = src.id === selectedSourceId;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => handleSelectSource(src)}
                        className={`text-left rounded-xl border p-2 transition-all cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-200'
                            : 'border-slate-200 hover:border-indigo-300 bg-white'
                        }`}
                      >
                        <div className="aspect-video rounded-lg overflow-hidden bg-slate-900 mb-1.5">
                          <img src={src.thumbnail} alt={src.name} className="w-full h-full object-cover" />
                        </div>
                        <div className="text-xs font-semibold text-slate-800 truncate">{src.name}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <AppWindow className="w-3.5 h-3.5" />
                  Open Application Windows ({windowSources.length})
                </div>
                <div className="max-h-72 overflow-y-auto pr-1 grid grid-cols-2 gap-2.5">
                  {windowSources.map((src) => {
                    const active = src.id === selectedSourceId;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => handleSelectSource(src)}
                        className={`text-left rounded-xl border p-2 transition-all cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-200'
                            : 'border-slate-200 hover:border-indigo-300 bg-white'
                        }`}
                      >
                        <div className="aspect-video rounded-lg overflow-hidden bg-slate-100 mb-1.5">
                          <img src={src.thumbnail} alt={src.name} className="w-full h-full object-cover" />
                        </div>
                        <div className="text-xs font-medium text-slate-800 truncate" title={src.name}>
                          {src.name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <ChatBoxPanel
              targets={fileTargets}
              activeTarget={activeFileTarget}
              onChangeTarget={setFileTarget}
              targetLabel={fileTargetLabel}
              messages={chatMessages}
              onSendMessage={handleSendChat}
              onClearMessages={handleClearChat}
            />
            </div>
          )}
        </div>
      </div>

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
                    A device entered your valid Session PIN and wants to connect to this PC.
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
                  <span className="text-slate-500 text-xs">IP Address</span>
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
