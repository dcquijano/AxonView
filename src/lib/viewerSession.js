// A session starts with a user action. Automatic retries always open a new
// transport, authenticate again and wait for host approval and video, so a
// network switch never bypasses the host's approval requirement.
let nextAttemptId = 0;

export function createViewerSession({
  open, close, onConnected, onRetry, onFailure,
  maxRetries = 1,
  retryDelay = () => 2000,
  isOnline = () => true,
  offlineLimitMs = 120000,
  stableMs = 60000,
}) {
  let current = null;
  let retryTimer;
  let stableTimer;
  let retries = 0;
  let waitingForRetry = false;

  function stop() {
    clearTimeout(retryTimer);
    clearTimeout(stableTimer);
    waitingForRetry = false;
    const previous = current;
    // Closing a PeerJS connection can synchronously fire another close event.
    current = null;
    if (previous) {
      clearTimeout(previous.deadline);
      clearTimeout(previous.interruption);
      close();
    }
  }

  function scheduleRetry() {
    waitingForRetry = true;
    const offlineSince = Date.now();
    const attemptRetry = () => {
      if (!waitingForRetry) return;
      if (!isOnline()) {
        if (Date.now() - offlineSince > offlineLimitMs) {
          waitingForRetry = false;
          onFailure('No network connection. Connect again when you are back online.');
          return;
        }
        retryTimer = setTimeout(attemptRetry, 1000);
        return;
      }
      waitingForRetry = false;
      start(true);
    };
    retryTimer = setTimeout(attemptRetry, retryDelay(retries));
  }

  function start(isRetry = false) {
    if (isRetry !== true) {
      retries = 0;
      isRetry = false;
    }
    const attempt = {
      id: String(++nextAttemptId),
      isRetry,
      isCurrent: () => current === attempt,
      authenticated: false,
      playing: false,
      interrupted: false,
      timeout(ms, reason, networkFailure = false) {
        if (!attempt.isCurrent()) return;
        clearTimeout(attempt.deadline);
        attempt.deadline = setTimeout(() => attempt.fail(reason, networkFailure), ms);
      },
      approve() {
        if (!attempt.isCurrent() || attempt.authenticated) return;
        attempt.authenticated = true;
        attempt.timeout(15000, 'No video received. Ask the host to check screen sharing and try again.', attempt.isRetry);
      },
      firstFrame() {
        if (!attempt.isCurrent() || !attempt.authenticated || attempt.playing) return;
        clearTimeout(attempt.deadline);
        attempt.playing = true;
        clearTimeout(stableTimer);
        // A connection that stays healthy earns its full retry budget back.
        stableTimer = setTimeout(() => { if (attempt.isCurrent()) retries = 0; }, stableMs);
        onConnected();
      },
      mediaState(state) {
        if (!attempt.isCurrent()) return;
        clearTimeout(attempt.interruption);
        attempt.interrupted = false;
        if (state === 'failed') {
          attempt.fail('The video connection was lost.', true);
        } else if (state === 'disconnected') {
          // Allow a brief Wi-Fi handover to recover without another approval.
          attempt.interrupted = true;
          attempt.interruption = setTimeout(() => attempt.fail('The video connection was lost.', true), 5000);
        }
      },
      fail(reason, networkFailure = false) {
        if (!attempt.isCurrent()) return;
        stop();
        if (networkFailure && (attempt.playing || attempt.isRetry) && retries < maxRetries) {
          retries += 1;
          scheduleRetry();
          onRetry(retries, maxRetries);
        } else {
          onFailure(reason);
        }
      },
    };
    current = attempt;
    attempt.timeout(15000, 'Connection timed out. Check the device address and network, then try again.', attempt.isRetry);
    try {
      Promise.resolve(open(attempt)).catch((err) => attempt.fail(err?.message || 'Unable to connect.'));
    } catch (err) {
      attempt.fail(err?.message || 'Unable to connect.');
    }
  }

  // Called when the device switches between Wi-Fi and mobile data. A stalled
  // stream is replaced immediately instead of waiting for the ICE timeout.
  function networkChanged() {
    if (waitingForRetry && isOnline()) {
      clearTimeout(retryTimer);
      waitingForRetry = false;
      start(true);
      return;
    }
    const attempt = current;
    if (attempt?.playing && attempt.interrupted && isOnline()) {
      attempt.fail('The network changed.', true);
    }
  }

  return {
    start: () => start(false),
    stop,
    networkChanged,
    get current() { return current; },
    get retries() { return retries; },
  };
}
