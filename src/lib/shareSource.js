export function stopStream(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

// Always capture the exact source selected by the host. A missing source is an error.
// Windows can add the PC's system audio (loopback) to a full-display share. If
// audio capture fails, sharing continues with video only.
export async function openSelectedSource(sources, id, mediaDevices, { audio = false, maxFrameRate = 30 } = {}) {
  const source = sources.find(item => item.id === id);
  if (!source) throw new Error('Select a window or screen to share.');
  const fps = maxFrameRate >= 60 ? 60 : 30;
  const video = {
    mandatory: {
      chromeMediaSource: 'desktop',
      chromeMediaSourceId: source.id,
      maxWidth: 1920,
      maxHeight: 1080,
      maxFrameRate: fps,
    },
  };
  let stream = null;
  if (audio && source.kind === 'screen') {
    try {
      stream = await mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video });
    } catch {
      stream = null;
    }
  }
  if (!stream && fps > 30) {
    try {
      stream = await mediaDevices.getUserMedia({ audio: false, video });
    } catch {
      // Fall back to 30 fps if the display or driver rejects 60 fps capture.
      stream = await mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: { ...video.mandatory, maxFrameRate: 30 } },
      });
    }
  }
  stream ??= await mediaDevices.getUserMedia({ audio: false, video });
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState === 'ended') {
    stopStream(stream);
    throw new Error('The chosen source is no longer available.');
  }
  const audioTrack = stream.getAudioTracks?.()[0] || null;
  return { source, stream, track, audioTrack };
}
