// Pre-session diagnostics: network status, signaling latency and whether
// STUN/TURN candidates can be gathered. No session data is transmitted.
export const SIGNALING_URL = 'https://0.peerjs.com/peerjs/id';

function candidateType(candidate) {
  if (!candidate) return null;
  if (candidate.type) return candidate.type;
  const match = String(candidate.candidate || '').match(/ typ (\w+)/);
  return match ? match[1] : null;
}

export async function measureSignaling({ fetchImpl, now, url = SIGNALING_URL, samples = 3, timeoutMs = 5000 }) {
  const times = [];
  for (let i = 0; i < samples; i += 1) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => controller?.abort(), timeoutMs);
    const started = now();
    try {
      const res = await fetchImpl(`${url}?ts=${Date.now()}-${i}`, { cache: 'no-store', signal: controller?.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      times.push(Math.round(now() - started));
    } catch {
      // Count as a failed sample.
    } finally {
      clearTimeout(timer);
    }
  }
  return times.length ? { ok: true, ms: Math.min(...times), samples: times.length } : { ok: false, ms: null, samples: 0 };
}

export function gatherCandidates({ RTCPeerConnectionImpl, iceServers, now, timeoutMs = 6000 }) {
  return new Promise((resolve) => {
    const found = { host: false, srflx: false, relay: false, firstPublicMs: null };
    if (typeof RTCPeerConnectionImpl !== 'function') {
      resolve({ ...found, supported: false });
      return;
    }
    const started = now();
    let pc;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { pc?.close(); } catch { /* Ignore */ }
      resolve({ ...found, supported: true, ms: Math.round(now() - started) });
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      pc = new RTCPeerConnectionImpl({ iceServers });
      pc.createDataChannel('axonview-test');
      pc.onicecandidate = ({ candidate }) => {
        if (!candidate) { finish(); return; }
        const type = candidateType(candidate);
        if (type === 'host') found.host = true;
        if (type === 'srflx' || type === 'prflx') found.srflx = true;
        if (type === 'relay') found.relay = true;
        if ((type === 'srflx' || type === 'relay') && found.firstPublicMs === null) {
          found.firstPublicMs = Math.round(now() - started);
        }
      };
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') finish(); };
      pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(finish);
    } catch {
      finish();
    }
  });
}

// Pure verdict so the rules can be tested without network access.
export function summarizeConnectionTest({ online, network = {}, signaling, ice, turnConfigured }) {
  const tips = [];
  if (online === false) {
    return { verdict: 'offline', tips: ['This device is offline. Connect to Wi-Fi or mobile data and run the test again.'], suggestLowLatency: false };
  }
  let verdict = 'good';
  const worse = (level) => {
    const order = ['good', 'fair', 'poor'];
    if (order.indexOf(level) > order.indexOf(verdict)) verdict = level;
  };
  if (!signaling?.ok) {
    worse('poor');
    tips.push('The Internet ID service is unreachable. Check a firewall, VPN or captive portal, or use LAN IP on the same network.');
  } else if (signaling.ms > 600) {
    worse('fair');
    tips.push('The signaling service responds slowly. Connections may take longer to start.');
  }
  if (ice?.supported === false) {
    worse('poor');
    tips.push('This browser cannot create WebRTC connections.');
  } else if (ice && !ice.srflx && !ice.relay) {
    worse('poor');
    tips.push(turnConfigured
      ? 'Neither STUN nor your TURN relay answered. Check the relay URL and credentials.'
      : 'Direct connection discovery (STUN) is blocked. Add a TURN relay under Relay settings.');
  } else if (ice && !ice.relay && turnConfigured) {
    worse('fair');
    tips.push('Your TURN relay did not answer. Direct connections may still work.');
  } else if (ice && !ice.relay && !turnConfigured && ['cellular', 'unknown'].includes(network.type)) {
    tips.push('Some mobile networks block direct connections. Add a TURN relay if connecting fails.');
  }
  const slowType = ['slow-2g', '2g', '3g'].includes(network.effectiveType);
  const slowLink = Number.isFinite(network.downlinkMbps) && network.downlinkMbps > 0 && network.downlinkMbps < 2;
  const suggestLowLatency = Boolean(slowType || slowLink || network.saveData);
  if (suggestLowLatency) {
    worse('fair');
    tips.push('Your connection is slow or in data saver mode. Turn on Low-latency mode for a smoother picture.');
  }
  if (Number.isFinite(network.rttMs) && network.rttMs > 300) {
    worse('fair');
    tips.push('Network latency is high. Clicks may feel delayed.');
  }
  if (!tips.length) tips.push('Everything looks ready for a remote session.');
  return { verdict, tips, suggestLowLatency };
}

export async function runConnectionTest({
  iceServers = [],
  turnConfigured = false,
  fetchImpl = globalThis.fetch?.bind(globalThis),
  RTCPeerConnectionImpl = globalThis.RTCPeerConnection,
  now = () => (globalThis.performance?.now?.() ?? Date.now()),
  nav = globalThis.navigator,
  onProgress = () => {},
} = {}) {
  const connection = nav?.connection || nav?.mozConnection || nav?.webkitConnection;
  const network = {
    type: connection?.type || 'unknown',
    effectiveType: connection?.effectiveType || null,
    downlinkMbps: Number.isFinite(connection?.downlink) ? connection.downlink : null,
    rttMs: Number.isFinite(connection?.rtt) ? connection.rtt : null,
    saveData: Boolean(connection?.saveData),
  };
  const online = nav?.onLine !== false;
  const result = { online, network, turnConfigured, signaling: null, ice: null };
  if (!online) return { ...result, ...summarizeConnectionTest(result) };
  onProgress('signaling');
  result.signaling = fetchImpl ? await measureSignaling({ fetchImpl, now }) : { ok: false, ms: null, samples: 0 };
  onProgress('ice');
  result.ice = await gatherCandidates({ RTCPeerConnectionImpl, iceServers, now });
  return { ...result, ...summarizeConnectionTest(result) };
}
