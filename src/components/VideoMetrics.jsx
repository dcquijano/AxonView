import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown } from 'lucide-react';
import {
  applyQualityMode,
  chooseResolutionTier,
  connectionQuality,
  createBandwidthMonitor,
  initialTierForNetwork,
  nextVideoBitrate,
  normalizePreset,
  VIDEO_PRESETS,
  videoStats,
} from '../lib/videoMetrics';

// A PeerJS call or a LAN RTCPeerConnection can appear after approval or
// change during recovery. Read the live peer without restarting on each render.
function useVideoStats(getPeer, active, direction, onSample) {
  const callbacks = useRef({ getPeer, onSample });
  useEffect(() => { callbacks.current = { getPeer, onSample }; }, [getPeer, onSample]);
  useEffect(() => {
    if (!active) return undefined;
    let stopped = false;
    let previous;
    let previousPeer;
    let timer;
    const clearSample = () => {
      previous = null;
      if (!stopped && direction === 'inbound') callbacks.current.onSample(null);
    };
    const sample = async () => {
      try {
        const pc = callbacks.current.getPeer();
        if (!pc || pc.connectionState === 'closed') return clearSample();
        const report = await pc.getStats();
        if (stopped || pc !== callbacks.current.getPeer()) return clearSample();
        previous = videoStats(report, direction, previousPeer === pc ? previous : null);
        previousPeer = pc;
        if (previous) await callbacks.current.onSample(previous, pc);
        else clearSample();
      } catch {
        // Some WebViews omit stats or reject changing an encoder mid-session.
        // The native WebRTC rate controller still operates in that case.
        clearSample();
      } finally {
        if (!stopped) timer = setTimeout(sample, direction === 'outbound' ? 3000 : 2000);
      }
    };
    sample();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, direction]);
}

export function useAdaptiveVideo(getHostPeer, active, getQuality = () => ({ mode: 'auto', prefer60Fps: false, allow60Fps: false })) {
  const adaptiveRef = useRef({ height: initialTierForNetwork(), cleanStreak: 0, lastDropAt: 0, requiredClean: 3 });
  useEffect(() => {
    if (!active) adaptiveRef.current = { height: initialTierForNetwork(), cleanStreak: 0, lastDropAt: 0, requiredClean: 3 };
  }, [active]);

  useVideoStats(getHostPeer, active, 'outbound', async (stats, pc) => {
    const sender = pc.getSenders().find((item) => item.track?.kind === 'video');
    if (!sender?.getParameters || !sender.setParameters) return;
    const params = sender.getParameters();
    if (params.encodings?.length !== 1) return;
    const encoding = params.encodings[0];
    const raw = getQuality();
    const cfg = typeof raw === 'string' ? { mode: raw, prefer60Fps: false, allow60Fps: false } : (raw || {});
    const mode = normalizePreset(cfg.mode);
    const preset = VIDEO_PRESETS[mode];
    const sourceHeight = sender.track?.getSettings?.().height || stats.height || 1080;

    let targetHeight = preset.targetHeight;
    if (preset.adaptive) {
      const state = adaptiveRef.current;
      const nextTier = chooseResolutionTier(state.height, stats, preset.targetHeight);
      if (nextTier < state.height) {
        const now = Date.now();
        // Back off step-up attempts if a borderline link drops again quickly.
        const flapping = state.lastDropAt && now - state.lastDropAt < 30000;
        adaptiveRef.current = {
          height: nextTier,
          cleanStreak: 0,
          lastDropAt: now,
          requiredClean: flapping ? Math.min(12, state.requiredClean * 2) : 3,
        };
      } else if (nextTier > state.height) {
        state.cleanStreak += 1;
        if (state.cleanStreak >= state.requiredClean) {
          adaptiveRef.current = { ...state, height: nextTier, cleanStreak: 0 };
        }
      } else {
        state.cleanStreak = 0;
      }
      targetHeight = adaptiveRef.current.height;
    }

    let changed = applyQualityMode(encoding, mode, {
      sourceHeight,
      targetHeight,
      prefer60Fps: Boolean(cfg.prefer60Fps),
      allow60Fps: Boolean(cfg.allow60Fps),
    });
    const next = nextVideoBitrate(encoding.maxBitrate, stats, preset.maxBitrate);
    if (encoding.maxBitrate !== next) {
      encoding.maxBitrate = next;
      changed = true;
    }
    if (changed) await sender.setParameters(params);
  });
}

// Apply a viewer's quality request immediately instead of waiting for the next sample.
export async function applyQualityToPeer(pc, mode, { prefer60Fps = false, allow60Fps = false } = {}) {
  const sender = pc?.getSenders?.().find((item) => item.track?.kind === 'video');
  if (!sender?.getParameters || !sender.setParameters) return false;
  const params = sender.getParameters();
  if (params.encodings?.length !== 1) return false;
  const presetKey = normalizePreset(mode);
  const preset = VIDEO_PRESETS[presetKey];
  const sourceHeight = sender.track?.getSettings?.().height || 1080;
  const encoding = params.encodings[0];
  let changed = applyQualityMode(encoding, presetKey, {
    sourceHeight,
    targetHeight: preset.targetHeight,
    prefer60Fps,
    allow60Fps,
  });
  if (presetKey !== 'saver' && (!encoding.maxBitrate || encoding.maxBitrate < 1500000)) {
    encoding.maxBitrate = Math.min(preset.maxBitrate, 2000000);
    changed = true;
  }
  if (!changed) return true;
  try {
    await sender.setParameters(params);
    return true;
  } catch {
    return false;
  }
}

const HISTORY_LIMIT = 30;

function formatDataBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 ** 2)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function Sparkline({ label, unit, values, color, maxHint }) {
  const finite = values.filter((v) => Number.isFinite(v));
  const latest = finite.length ? finite.at(-1) : null;
  const peak = finite.length ? Math.max(...finite, maxHint || 1) : maxHint || 1;
  const points = values
    .map((v, i) => {
      if (!Number.isFinite(v)) return null;
      const x = values.length > 1 ? (i / (values.length - 1)) * 120 : 120;
      const y = 30 - Math.min(1, Math.max(0, v / peak)) * 26;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');
  return (
    <figure className="vd-spark">
      <figcaption>
        <span>{label}</span>
        <strong>{latest !== null ? `${Math.round(latest * 10) / 10}${unit}` : '—'}</strong>
      </figcaption>
      <svg viewBox="0 0 120 32" aria-label={`${label} history`}>
        <line x1="0" y1="30" x2="120" y2="30" stroke="#334155" strokeWidth="1" />
        {points && (
          <polyline fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={points} />
        )}
      </svg>
    </figure>
  );
}

export function VideoMetrics({ getPeer, onSample, presetLabel, extraBytes = 0, expanded: controlledExpanded, onToggleExpanded }) {
  const [stats, setStats] = useState();
  const [history, setHistory] = useState([]);
  const [bandwidth, setBandwidth] = useState({ totalBytes: 0, elapsedSec: 0, mbPerHour: 0 });
  const monitorRef = useRef(null);
  const [internalExpanded, setInternalExpanded] = useState(false);
  const expanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const toggleExpanded = () => (onToggleExpanded ? onToggleExpanded() : setInternalExpanded((v) => !v));
  const readings = useRef(null);
  useEffect(() => {
    if (expanded) readings.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);
  useEffect(() => {
    monitorRef.current = createBandwidthMonitor();
    return () => { monitorRef.current?.reset(); };
  }, []);
  useVideoStats(getPeer, true, 'inbound', (sample) => {
    setStats(sample);
    onSample?.(sample);
    if (!sample) return;
    if (sample.audioBytes > 0) monitorRef.current.record(`audio:${sample.id}`, sample.audioBytes);
    setBandwidth(monitorRef.current.record(sample.id, sample.bytes));
    setHistory((prev) => [
      ...prev.slice(-(HISTORY_LIMIT - 1)),
      {
        rtt: Number.isFinite(sample.rttMs) ? sample.rttMs : null,
        fps: Number.isFinite(sample.fps) ? sample.fps : null,
        lossPct: Number.isFinite(sample.loss) ? sample.loss * 100 : null,
      },
    ]);
  });
  const totalWithFiles = bandwidth.totalBytes + (Number.isFinite(extraBytes) && extraBytes > 0 ? extraBytes : 0);
  const totalMbPerHour = bandwidth.elapsedSec >= 5 ? (totalWithFiles / (1024 * 1024)) * (3600 / bandwidth.elapsedSec) : 0;
  const { width, height, fps, bitrate, rttMs, loss, jitterMs, route } = stats || {};
  const quality = stats ? connectionQuality(stats) : stats === null ? 'Stats unavailable' : 'Measuring…';
  const speed = !Number.isFinite(bitrate) ? null : bitrate >= 1000000
    ? `${(bitrate / 1000000).toFixed(1)} Mbps` : `${Math.round(bitrate / 1000)} kbps`;
  const hint = !stats ? 'Waiting for video statistics from this device.'
    : loss >= 0.02 ? 'Video packets are being lost. Try Data Saver or a wired connection.'
    : jitterMs >= 30 ? 'Packet timing is uneven. Try moving closer to your Wi-Fi access point.'
    : rttMs >= 150 ? 'High latency can delay clicks. If both devices are on the same network, try LAN IP.'
    : quality === 'Good' ? 'Latency and packet loss are low. A still screen can use fewer frames.'
    : 'Some readings need more video traffic or are unavailable on this device.';
  return (
    <div className="vd-stats" data-expanded={expanded ? 'true' : 'false'}>
      <button type="button" aria-expanded={expanded} onClick={toggleExpanded}>
        <span className="sr-only">Connection quality</span>
        <strong data-quality={quality}><Activity />{quality}</strong>
        {presetLabel && <span>{presetLabel}</span>}
        {width && height ? <span>{width}×{height}</span> : null}
        {Number.isFinite(fps) && <span>{Math.round(fps)} fps</span>}
        {speed && <span>{speed}</span>}
        {totalWithFiles > 0 && <span>{formatDataBytes(totalWithFiles)}</span>}
        {Number.isFinite(rttMs) && <span>{rttMs} ms RTT</span>}
        <span className="vd-stats-toggle">Details <ChevronDown /></span>
      </button>
      {expanded && (
        <div className="vd-readings" ref={readings}>
          <dl>
            <div><dt>Packet loss</dt><dd>{Number.isFinite(loss) ? (loss * 100).toFixed(1) + '%' : '—'}</dd></div>
            <div><dt>Jitter</dt><dd>{Number.isFinite(jitterMs) ? jitterMs + ' ms' : '—'}</dd></div>
            <div><dt>Video route</dt><dd>{route || '—'}</dd></div>
            <div><dt>Data used</dt><dd>{formatDataBytes(totalWithFiles)} ({formatDuration(bandwidth.elapsedSec)})</dd></div>
            <div><dt>Est. rate</dt><dd>{totalMbPerHour > 0 ? `${Math.round(totalMbPerHour)} MB/hr` : '—'}</dd></div>
          </dl>
          {history.length > 1 && (
            <div className="vd-graphs">
              <Sparkline label="Latency" unit=" ms" values={history.map((h) => h.rtt)} color="#a78bfa" maxHint={100} />
              <Sparkline label="FPS" unit="" values={history.map((h) => h.fps)} color="#4ade80" maxHint={30} />
              <Sparkline label="Loss" unit="%" values={history.map((h) => h.lossPct)} color="#fb7185" maxHint={5} />
            </div>
          )}
          <p>{hint}</p>
          <small>Sampled every 2 seconds (last 60s graphed). RTT is round-trip time.</small>
        </div>
      )}
    </div>
  );
}
