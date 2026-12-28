// A session starts with a user action. Its single optional retry always opens a
// new transport, authenticates again and waits for host approval and video.
let nextAttemptId = 0;

export function createViewerSession({ open, close, onConnected, onRetry, onFailure }) {
  let current = null;
  let retryTimer;
  let retried = false;

  function stop() {
    clearTimeout(retryTimer);
    const previous = current;
    // Closing a PeerJS connection can synchronously fire another close event.
    current = null;
    if (previous) {
      clearTimeout(previous.deadline);
      clearTimeout(previous.interruption);
      close();
    }
  }

  function start() {
    const attempt = {
      id: String(++nextAttemptId),
      isCurrent: () => current === attempt,
      authenticated: false,
      playing: false,
      timeout(ms, reason) {
        if (!attempt.isCurrent()) return;
        clearTimeout(attempt.deadline);
        attempt.deadline = setTimeout(() => attempt.fail(reason), ms);
      },
      approve() {
        if (!attempt.isCurrent() || attempt.authenticated) return;
        attempt.authenticated = true;
        attempt.timeout(15000, 'No video received. Ask the host to check screen sharing and try again.');
      },
      firstFrame() {
        if (!attempt.isCurrent() || !attempt.authenticated || attempt.playing) return;
        clearTimeout(attempt.deadline);
        attempt.playing = true;
        onConnected();
      },
      mediaState(state) {
        if (!attempt.isCurrent()) return;
        clearTimeout(attempt.interruption);
        if (state === 'failed') {
          attempt.fail('The video connection was lost.', true);
        } else if (state === 'disconnected') {
          // Allow a brief Wi-Fi handover to recover without another approval.
          attempt.interruption = setTimeout(() => attempt.fail('The video connection was lost.', true), 5000);
        }
      },
      fail(reason, networkFailure = false) {
        if (!attempt.isCurrent()) return;
        stop();
        if (networkFailure && attempt.playing && !retried) {
          retried = true;
          retryTimer = setTimeout(start, 2000);
          onRetry();
        } else {
          onFailure(reason);
        }
      },
    };
    current = attempt;
    attempt.timeout(15000, 'Connection timed out. Check the device address and network, then try again.');
    try {
      Promise.resolve(open(attempt)).catch((err) => attempt.fail(err?.message || 'Unable to connect.'));
    } catch (err) {
      attempt.fail(err?.message || 'Unable to connect.');
    }
  }

  return { start, stop, get current() { return current; } };
}
