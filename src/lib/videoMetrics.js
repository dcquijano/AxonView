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
  return {
    id: stream.id,
    timestamp: stream.timestamp,
    bytes,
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

// Viewers can request Low-latency mode on slow links: half resolution, a lower
// frame rate and a tighter bitrate ceiling. 'auto' leaves full quality.
export const LOW_LATENCY = Object.freeze({ scaleResolutionDownBy: 2, maxFramerate: 20, maxBitrate: 700000 });

export function applyQualityMode(encoding, mode) {
  const low = mode === 'low';
  const scale = low ? LOW_LATENCY.scaleResolutionDownBy : 1;
  const fps = low ? LOW_LATENCY.maxFramerate : 30;
  let changed = false;
  if ((encoding.scaleResolutionDownBy || 1) !== scale) { encoding.scaleResolutionDownBy = scale; changed = true; }
  if ((encoding.maxFramerate || 30) !== fps) { encoding.maxFramerate = fps; changed = true; }
  if (low && (!encoding.maxBitrate || encoding.maxBitrate > LOW_LATENCY.maxBitrate)) {
    encoding.maxBitrate = LOW_LATENCY.maxBitrate;
    changed = true;
  }
  return changed;
}

// Leave congestion control to WebRTC. Adjust only its video ceiling, reserving
// headroom for input and transfers, and recover gradually after a bad sample.
export function nextVideoBitrate(current, { availableBitrate, loss, rttMs }, cap = Infinity) {
  const baseline = current || 4000000;
  const hasCapacity = Number.isFinite(availableBitrate) && availableBitrate > 0;
  const ceiling = hasCapacity ? Math.min(6000000, availableBitrate * 0.85) : 6000000;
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
