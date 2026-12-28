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
  return {
    id: stream.id,
    timestamp: stream.timestamp,
    bytes,
    frames,
    width: stream.frameWidth,
    height: stream.frameHeight,
    fps: stream.framesPerSecond ?? rate(frames, previous?.frames),
    bitrate: bytesPerSecond === null ? null : Math.round(bytesPerSecond * 8),
    rttMs: Number.isFinite(seconds) ? Math.round(seconds * 1000) : null,
    availableBitrate: pair?.availableOutgoingBitrate,
    loss: remote?.fractionLost,
  };
}

// Leave congestion control to WebRTC. Adjust only its video ceiling, reserving
// headroom for input and transfers, and recover gradually after a bad sample.
export function nextVideoBitrate(current, { availableBitrate, loss, rttMs }) {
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
  const bounded = Math.max(350000, Math.min(ceiling, target));
  return Math.round(bounded / 50000) * 50000;
}
