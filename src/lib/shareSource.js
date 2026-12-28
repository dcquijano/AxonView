export function stopStream(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

// Always capture the exact source selected by the host. A missing source is an error.
export async function openSelectedSource(sources, id, mediaDevices) {
  const source = sources.find(item => item.id === id);
  if (!source) throw new Error('Select a window or screen to share.');
  const stream = await mediaDevices.getUserMedia({
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: source.id,
        maxWidth: 1920,
        maxHeight: 1080,
        maxFrameRate: 30,
      },
    },
  });
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState === 'ended') {
    stopStream(stream);
    throw new Error('The chosen source is no longer available.');
  }
  return { source, stream, track };
}
