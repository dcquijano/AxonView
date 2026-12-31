// Stats reports contain audio, video, local and remote records. Associate
// measurements with the video stream and its selected network route.
export function videoStats(report, direction, previous) {
  const entries = Array.from(report.values());
  const outbound = direction === 'outbound';
  const stream = entries.find((entry) =>
    entry.type === direction + '-rtp' && (entry.kind || entry.mediaType) === 'video'
  );
  if (!stream) return null;

  const transport = report.get(stream.transportId);
  const pair = report.get(transport?.selectedCandidatePairId) || entries.find((entry) =>
    entry.type === 'candidate-pair' && entry.state === 'succeeded' && (entry.selected || entry.nominated)
  );
  const remote = report.get(stream.remoteId);
  const seconds = pair?.currentRoundTripTime ?? remote?.roundTripTime;
  const bytes = outbound ? stream.bytesSent : stream.bytesReceived;
  const frames = outbound ? stream.framesEncoded : stream.framesDecoded;
  const elapsed = previous && stream.id === previous.id ? (stream.timestamp - previous.timestamp) / 1000 : 0;
  const rate = (value, before) =>
    elapsed > 0 && Number.isFinite(value) && Number.isFinite(before) && value >= before
      ? (value - before) / elapsed : null;
  const bytesPerSecond = rate(bytes, previous?.bytes);
  // Inbound packetsLost is cumulative and may decrease when late packets arrive.
  // Only compare consecutive reports from this stream. Missing data is unknown.
  const received = rate(stream.packetsReceived, previous?.received);
  const lost = rate(stream.packetsLost, previous?.lost);
  const loss = received !== null && lost !== null && received + lost > 0
    ? lost / (received + lost) : null;
  const localType = report.get(pair?.localCandidateId)?.candidateType;
  const remoteType = report.get(pair?.remoteCandidateId)?.candidateType;
  const relayed = localType === 'relay' || remoteType === 'relay';
  const audioStreams = entries.filter((entry) =>
    entry.type === direction + '-rtp' && (entry.kind || entry.mediaType) === 'audio'
  );
  const audioBytes = audioStreams.reduce((sum, entry) => {
    const value = outbound ? entry.bytesSent : entry.bytesReceived;
    return sum + (Number.isFinite(value) && value >= 0 ? value : 0);
  }, 0);
  return {
    id: stream.id,
    timestamp: stream.timestamp,
    bytes,
    audioBytes,
    frames,
    width: stream.frameWidth,
    height: stream.frameHeight,
    fps: stream.framesPerSecond ?? rate(frames, previous?.frames),
    bitrate: bytesPerSecond === null ? null : Math.round(bytesPerSecond * 8),
    rttMs: Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null,
    jitterMs: Number.isFinite(stream.jitter) && stream.jitter >= 0 ? Math.round(stream.jitter * 1000) : null,
    route: relayed ? 'Relay' : localType && remoteType ? 'Direct' : null,
    received: stream.packetsReceived,
    lost: stream.packetsLost,
    availableBitrate: pair?.availableOutgoingBitrate,
    loss: outbound ? remote?.fractionLost : loss,
  };
}

// Viewer guidance only. Host encoding decisions are independent of these labels.
export function connectionQuality({ rttMs, loss, jitterMs }) {
  if (loss >= 0.05 || rttMs >= 350 || jitterMs >= 80) return 'Poor';
  if (loss >= 0.02 || rttMs >= 150 || jitterMs >= 30) return 'Fair';
  if (Number.isFinite(rttMs) && Number.isFinite(loss)) return 'Good';
  return 'Limited data';
}

// Viewers can request presets or Low-latency mode on slow links.
export const RESOLUTION_TIERS = Object.freeze([480, 720, 1080]);
export const LOW_LATENCY = Object.freeze({ scaleResolutionDownBy: 2, maxFramerate: 20, maxBitrate: 700000 });

export const VIDEO_PRESETS = Object.freeze({
  auto: Object.freeze({ id: 'auto', label: 'Auto', adaptive: true, targetHeight: 1080, maxFramerate: 30, maxBitrate: 6000000 }),
  saver: Object.freeze({ id: 'saver', label: 'Data Saver', adaptive: false, targetHeight: 480, maxFramerate: 20, maxBitrate: 700000 }),
  balanced: Object.freeze({ id: 'balanced', label: 'Balanced', adaptive: false, targetHeight: 720, maxFramerate: 30, maxBitrate: 2500000 }),
  high: Object.freeze({ id: 'high', label: 'High Quality', adaptive: false, targetHeight: 1080, maxFramerate: 30, maxBitrate: 6000000 }),
  gaming: Object.freeze({ id: 'gaming', label: 'Gaming', adaptive: true, targetHeight: 720, maxFramerate: 60, maxBitrate: 5000000 }),
});

export function normalizePreset(mode) {
  if (mode === 'low') return 'saver';
  return VIDEO_PRESETS[mode] ? mode : 'auto';
}

// Step between 480p, 720p and 1080p based on loss, RTT and available bandwidth.
// Dropping happens immediately on poor links; stepping up requires a clean sample.
export function chooseResolutionTier(currentHeight, stats = {}, ceilingHeight = 1080) {
  const allowed = RESOLUTION_TIERS.filter((h) => h <= Math.max(480, ceilingHeight));
  const current = allowed.includes(currentHeight) ? currentHeight : allowed.at(-1);
  const idx = allowed.indexOf(current);
  const { loss, rttMs, availableBitrate } = stats;
  const hasCapacity = Number.isFinite(availableBitrate) && availableBitrate > 0;
  const congested = loss >= 0.05 || rttMs >= 300 ||
    (current === 1080 && hasCapacity && availableBitrate < 1600000) ||
    (current === 720 && hasCapacity && availableBitrate < 800000);
  if (congested && idx > 0) return allowed[idx - 1];
  const canGrow = (loss ?? 0) < 0.015 && (!Number.isFinite(rttMs) || rttMs < 140) &&
    (!hasCapacity || (allowed[idx + 1] === 720 ? availableBitrate >= 1100000 : availableBitrate >= 2400000));
  if (canGrow && idx < allowed.length - 1) return allowed[idx + 1];
  return current;
}

// Seed the starting adaptive tier from the device's reported network class so
// slow mobile links don't stall on 1080p for the first few seconds.
export function initialTierForNetwork(nav = globalThis.navigator) {
  const conn = nav?.connection || nav?.mozConnection || nav?.webkitConnection;
  if (!conn) return 1080;
  if (conn.saveData || ['slow-2g', '2g', '3g'].includes(conn.effectiveType)) return 480;
  if (Number.isFinite(conn.downlink) && conn.downlink > 0) {
    if (conn.downlink < 1.2) return 480;
    if (conn.downlink < 3) return 720;
  }
  return 1080;
}

export function scaleForHeight(sourceHeight, targetHeight) {
  const src = Number.isFinite(sourceHeight) && sourceHeight > 0 ? sourceHeight : 1080;
  const tgt = Math.max(240, Math.min(src, Number(targetHeight) || src));
  return Math.round((src / tgt) * 100) / 100;
}

// Tracks cumulative session bandwidth safely across display switches and peer changes.
export function createBandwidthMonitor() {
  const seen = new Map();
  let totalBytes = 0;
  let startedAt = null;
  return {
    record(streamId, bytes, now = Date.now()) {
      if (!Number.isFinite(bytes) || bytes < 0 || !streamId) return this.snapshot(now);
      if (startedAt === null) startedAt = now;
      const prev = seen.get(streamId);
      if (prev === undefined) {
        seen.set(streamId, bytes);
        totalBytes += bytes;
      } else if (bytes >= prev) {
        totalBytes += bytes - prev;
        seen.set(streamId, bytes);
      } else {
        // Counter reset on the same stream id.
        seen.set(streamId, bytes);
        totalBytes += bytes;
      }
      return this.snapshot(now);
    },
    addExtra(bytes, now = Date.now()) {
      if (!Number.isFinite(bytes) || bytes <= 0) return this.snapshot(now);
      if (startedAt === null) startedAt = now;
      totalBytes += bytes;
      return this.snapshot(now);
    },
    snapshot(now = Date.now()) {
      const elapsedSec = startedAt === null ? 0 : Math.max(0, (now - startedAt) / 1000);
      const mbPerHour = elapsedSec >= 5 ? (totalBytes / (1024 * 1024)) * (3600 / elapsedSec) : 0;
      return { totalBytes, elapsedSec, mbPerHour };
    },
    reset() {
      seen.clear();
      totalBytes = 0;
      startedAt = null;
    },
  };
}

export function applyQualityMode(encoding, mode, {
  sourceHeight = 1080,
  targetHeight,
  prefer60Fps = false,
  allow60Fps = false,
} = {}) {
  const presetKey = normalizePreset(mode);
  const preset = VIDEO_PRESETS[presetKey];
  const low = presetKey === 'saver';
  const height = preset.adaptive && targetHeight ? Math.min(preset.targetHeight, targetHeight) : preset.targetHeight;
  const scale = presetKey === 'high' ? 1 : scaleForHeight(sourceHeight, height);
  const wants60 = !low && (prefer60Fps || preset.maxFramerate === 60) && allow60Fps;
  const fps = low ? 20 : wants60 ? 60 : 30;
  let changed = false;
  if (Math.abs((encoding.scaleResolutionDownBy || 1) - scale) > 0.01) {
    encoding.scaleResolutionDownBy = scale;
    changed = true;
  }
  if ((encoding.maxFramerate || 30) !== fps) {
    encoding.maxFramerate = fps;
    changed = true;
  }
  if (encoding.maxBitrate && encoding.maxBitrate > preset.maxBitrate) {
    encoding.maxBitrate = preset.maxBitrate;
    changed = true;
  } else if (low && (!encoding.maxBitrate || encoding.maxBitrate > LOW_LATENCY.maxBitrate)) {
    encoding.maxBitrate = LOW_LATENCY.maxBitrate;
    changed = true;
  } else if (!low && encoding.maxBitrate && encoding.maxBitrate <= LOW_LATENCY.maxBitrate) {
    // Leaving Data Saver should immediately lift the 700 kbps ceiling instead
    // of taking ~60s to climb back at +250 kbps per stats sample.
    encoding.maxBitrate = Math.min(preset.maxBitrate, 2000000);
    changed = true;
  }
  return changed;
}

// Leave congestion control to WebRTC. Adjust only its video ceiling, reserving
// headroom for input and transfers, and recover gradually after a bad sample.
export function nextVideoBitrate(current, { availableBitrate, loss, rttMs }, cap = 6000000) {
  const baseline = current || 4000000;
  const hasCapacity = Number.isFinite(availableBitrate) && availableBitrate > 0;
  const ceiling = hasCapacity ? Math.min(cap, availableBitrate * 0.85) : cap;
  let target = baseline;
  if (loss >= 0.05) {
    target *= 0.75;
  } else if (rttMs > 350) {
    target = Math.min(target, 1800000);
  } else if ((hasCapacity || Number.isFinite(loss)) && (loss ?? 0) < 0.02) {
    target += 250000;
  }
  const bounded = Math.max(350000, Math.min(ceiling, cap, target));
  return Math.round(bounded / 50000) * 50000;
}
