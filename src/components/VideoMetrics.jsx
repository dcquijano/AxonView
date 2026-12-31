import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown } from 'lucide-react';
import { applyQualityMode, connectionQuality, LOW_LATENCY, nextVideoBitrate, videoStats } from '../lib/videoMetrics';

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

export function useAdaptiveVideo(getHostPeer, active, getQuality = () => 'auto') {
  useVideoStats(getHostPeer, active, 'outbound', async (stats, pc) => {
    const sender = pc.getSenders().find((item) => item.track?.kind === 'video');
    if (!sender?.getParameters || !sender.setParameters) return;
    const params = sender.getParameters();
    if (params.encodings?.length !== 1) return;
    const encoding = params.encodings[0];
    const mode = getQuality();
    let changed = applyQualityMode(encoding, mode);
    const next = nextVideoBitrate(encoding.maxBitrate, stats, mode === 'low' ? LOW_LATENCY.maxBitrate : Infinity);
    if (encoding.maxBitrate !== next) {
      encoding.maxBitrate = next;
      changed = true;
    }
    if (changed) await sender.setParameters(params);
  });
}

// Apply a viewer's quality request immediately instead of waiting for the next sample.
export async function applyQualityToPeer(pc, mode) {
  const sender = pc?.getSenders?.().find((item) => item.track?.kind === 'video');
  if (!sender?.getParameters || !sender.setParameters) return false;
  const params = sender.getParameters();
  if (params.encodings?.length !== 1) return false;
  if (!applyQualityMode(params.encodings[0], mode)) return true;
  if (mode !== 'low' && params.encodings[0].maxBitrate === LOW_LATENCY.maxBitrate) {
    // Let the adaptive controller climb back from the low-latency ceiling.
    params.encodings[0].maxBitrate = 1500000;
  }
  try {
    await sender.setParameters(params);
    return true;
  } catch {
    return false;
  }
}

export function VideoMetrics({ getPeer, onSample }) {
  const [stats, setStats] = useState();
  const [expanded, setExpanded] = useState(false);
  const readings = useRef(null);
  useEffect(() => {
    if (expanded) readings.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);
  useVideoStats(getPeer, true, 'inbound', (sample) => {
    setStats(sample);
    onSample?.(sample);
  });
  const { width, height, fps, bitrate, rttMs, loss, jitterMs, route } = stats || {};
  const quality = stats ? connectionQuality(stats) : stats === null ? 'Stats unavailable' : 'Measuring…';
  const speed = !Number.isFinite(bitrate) ? null : bitrate >= 1000000
    ? `${(bitrate / 1000000).toFixed(1)} Mbps` : `${Math.round(bitrate / 1000)} kbps`;
  const hint = !stats ? 'Waiting for video statistics from this device.'
    : loss >= 0.02 ? 'Video packets are being lost. Pause large transfers or try a wired connection.'
    : jitterMs >= 30 ? 'Packet timing is uneven. Try moving closer to your Wi-Fi access point.'
    : rttMs >= 150 ? 'High latency can delay clicks. If both devices are on the same network, try LAN IP.'
    : quality === 'Good' ? 'Latency and packet loss are low. A still screen can use fewer frames.'
    : 'Some readings need more video traffic or are unavailable on this device.';
  return (
    <div className="vd-stats">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        <span className="sr-only">Connection quality</span>
        <strong data-quality={quality}><Activity />{quality}</strong>
        {width && height ? <span>{width}×{height}</span> : null}
        {Number.isFinite(fps) && <span>{Math.round(fps)} fps</span>}
        {speed && <span>{speed}</span>}
        {Number.isFinite(rttMs) && <span>{rttMs} ms RTT</span>}
        <span className="vd-stats-toggle">Details <ChevronDown /></span>
      </button>
      {expanded && (
        <div className="vd-readings" ref={readings}>
          <dl>
            <div><dt>Packet loss</dt><dd>{Number.isFinite(loss) ? (loss * 100).toFixed(1) + '%' : '—'}</dd></div>
            <div><dt>Jitter</dt><dd>{Number.isFinite(jitterMs) ? jitterMs + ' ms' : '—'}</dd></div>
            <div><dt>Video route</dt><dd>{route || '—'}</dd></div>
          </dl>
          <p>{hint}</p>
          <small>Sampled every 2 seconds. RTT is the round-trip time. A dash means no reading.</small>
        </div>
      )}
    </div>
  );
}
