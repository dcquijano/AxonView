import React, { useEffect, useRef, useState } from 'react';
import { nextVideoBitrate, videoStats } from '../lib/videoMetrics';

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
    const sample = async () => {
      try {
        const pc = callbacks.current.getPeer();
        if (!pc || pc.connectionState === 'closed') return;
        const report = await pc.getStats();
        if (stopped || pc !== callbacks.current.getPeer()) return;
        previous = videoStats(report, direction, previousPeer === pc ? previous : null);
        previousPeer = pc;
        if (previous) await callbacks.current.onSample(previous, pc);
      } catch {
        // Some WebViews omit stats or reject changing an encoder mid-session.
        // The native WebRTC rate controller still operates in that case.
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

export function useAdaptiveVideo(getHostPeer, active) {
  useVideoStats(getHostPeer, active, 'outbound', async (stats, pc) => {
    const sender = pc.getSenders().find((item) => item.track?.kind === 'video');
    if (!sender?.getParameters || !sender.setParameters) return;
    const params = sender.getParameters();
    if (params.encodings?.length !== 1) return;
    const encoding = params.encodings[0];
    const next = nextVideoBitrate(encoding.maxBitrate, stats);
    if (encoding.maxBitrate === next) return;
    encoding.maxBitrate = next;
    await sender.setParameters(params);
  });
}

export function VideoMetrics({ getPeer }) {
  const [stats, setStats] = useState(null);
  useVideoStats(getPeer, true, 'inbound', (sample) => setStats(sample));
  if (!stats) return null;
  const { width, height, fps, bitrate, rttMs } = stats;
  const values = [
    width && height && `${width}×${height}`,
    Number.isFinite(fps) && `${Math.round(fps)} fps`,
    Number.isFinite(bitrate) && (bitrate >= 1000000
      ? `${(bitrate / 1000000).toFixed(1)} Mbps` : `${Math.round(bitrate / 1000)} kbps`),
    Number.isFinite(rttMs) && `${rttMs} ms RTT`,
  ].filter(Boolean);
  if (!values.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300 tabular-nums"
      title="Video resolution, frame rate, received bitrate and network round-trip time">
      {values.map((value) => <span key={value}>{value}</span>)}
    </span>
  );
}
