// Virtual touchpad: the phone screen behaves like a laptop trackpad. Finger
// movement moves a remote cursor relatively, a tap clicks where the cursor is,
// a two-finger tap right-clicks, two-finger drag scrolls and a quick
// tap-then-drag holds the left button for dragging.
const TAP_MS = 260;
const TAP_SLOP = 9;
const DRAG_GAP_MS = 300;

const clamp01 = (n) => Math.max(0, Math.min(1, n));

// The visible object-fit: contain frame inside the (possibly zoomed) video box.
export function videoFrame(video) {
  const box = video.getBoundingClientRect();
  const { videoWidth, videoHeight } = video;
  if (!videoWidth || !videoHeight || !box.width || !box.height) return null;
  const scale = Math.min(box.width / videoWidth, box.height / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

// Faster swipes travel further, like pointer acceleration on a laptop.
export function moveCursor(cursor, dx, dy, frame, speed = 1.25) {
  if (!frame) return cursor;
  const distance = Math.hypot(dx, dy);
  const gain = speed * (1 + Math.min(distance, 36) / 24);
  return {
    nx: clamp01(cursor.nx + (dx * gain) / frame.width),
    ny: clamp01(cursor.ny + (dy * gain) / frame.height),
  };
}

export function bindTouchpad(video, {
  send, getCursor, setCursor, getMode = () => 0, resetMode = () => {}, focus = () => {},
  onPinch, isCongested = () => false, now = () => performance.now(),
  speed = () => 1.25, scrollSpeed = () => 1,
}) {
  const fingers = new Map();
  let one = null;
  let two = null;
  let lastTapEnd = -Infinity;
  let lastTapPoint = null;
  let dragging = false;
  let pendingMove = false;
  let timer;
  let lastSent = -Infinity;

  function flushMove() {
    timer = undefined;
    if (!pendingMove) return;
    const wait = isCongested() ? 24 : 16 - (now() - lastSent);
    if (wait > 0) {
      timer = setTimeout(flushMove, Math.ceil(wait));
      return;
    }
    pendingMove = false;
    lastSent = now();
    send({ kind: 'mousemove', ...getCursor() });
  }
  function queueMove() {
    pendingMove = true;
    if (timer === undefined) flushMove();
  }
  function sendNow(event) {
    clearTimeout(timer);
    timer = undefined;
    if (pendingMove) {
      pendingMove = false;
      send({ kind: 'mousemove', ...getCursor() });
    }
    send(event);
  }
  function click(button) {
    sendNow({ kind: 'mousedown', ...getCursor(), button });
    send({ kind: 'mouseup', button });
  }
  function releaseDrag() {
    if (!dragging) return;
    dragging = false;
    sendNow({ kind: 'mouseup', button: 0 });
    lastTapEnd = -Infinity;
  }
  const pair = () => {
    const [a, b] = fingers.values();
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };

  function start(e) {
    e.preventDefault();
    video.setPointerCapture?.(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    focus();
    if (fingers.size === 1) {
      const t = now();
      const nearLastTap = lastTapPoint && Math.hypot(e.clientX - lastTapPoint.x, e.clientY - lastTapPoint.y) < 40;
      one = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: t, moved: false };
      if (t - lastTapEnd < DRAG_GAP_MS && nearLastTap) {
        dragging = true;
        sendNow({ kind: 'mousedown', ...getCursor(), button: 0 });
      }
    } else if (fingers.size === 2) {
      // Switching from a tap-drag to pinch or two-finger scroll must release the button.
      releaseDrag();
      const p = pair();
      two = { ...p, start: p, at: now(), kind: null, moved: false, cancelled: false };
      one = null;
    } else if (fingers.size > 2) {
      releaseDrag();
      if (two) two.cancelled = true;
      one = null;
    }
  }

  function move(e) {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (two && fingers.size === 2) {
      const next = pair();
      if (!two.kind) {
        const dDist = Math.abs(next.dist - two.start.dist);
        const dMid = Math.hypot(next.mid.x - two.start.mid.x, next.mid.y - two.start.mid.y);
        if (onPinch && dDist > 10 && dDist > dMid * 1.2) two.kind = 'pinch';
        else if (dMid > 6) two.kind = 'scroll';
      }
      if (two.kind === 'pinch') {
        onPinch({ prev: two.mid, next: next.mid, factor: next.dist / two.dist });
      } else if (two.kind === 'scroll') {
        const dx = two.mid.x - next.mid.x;
        const dy = two.mid.y - next.mid.y;
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        send({ kind: 'wheel', deltaY: dy * 3 * scrollSpeed(), deltaX: dx * 3 * scrollSpeed() });
      }
      if (two.kind) two.moved = true;
      two = { ...two, mid: next.mid, dist: next.dist };
      return;
    }
    if (!one || one.id !== e.pointerId) return;
    const dx = e.clientX - one.x;
    const dy = e.clientY - one.y;
    one.x = e.clientX;
    one.y = e.clientY;
    if (!one.moved && Math.hypot(e.clientX - one.startX, e.clientY - one.startY) < TAP_SLOP) return;
    one.moved = true;
    setCursor(moveCursor(getCursor(), dx, dy, videoFrame(video), speed()));
    queueMove();
  }

  function end(e) {
    if (!fingers.delete(e.pointerId)) return;
    const t = now();
    if (two) {
      if (e.type !== 'pointerup') two.cancelled = true;
      if (fingers.size === 0) {
        if (!two.cancelled && !two.moved && t - two.at < TAP_MS + 80) click(2);
        two = null;
        lastTapEnd = -Infinity;
        lastTapPoint = null;
      }
      return;
    }
    if (!one || one.id !== e.pointerId) return;
    const tapped = e.type === 'pointerup' && !one.moved && t - one.at < TAP_MS;
    if (dragging) {
      releaseDrag();
    } else if (tapped) {
      const mode = getMode();
      const button = mode === 'double' || !mode ? 0 : mode;
      click(button);
      if (mode === 'double') click(0);
      if (mode) resetMode();
      lastTapEnd = t;
      lastTapPoint = { x: e.clientX, y: e.clientY };
    }
    one = null;
  }

  function wheel(e) {
    e.preventDefault();
    send({ kind: 'wheel', deltaY: e.deltaY, deltaX: e.deltaX || 0 });
  }

  function cancel() {
    if (dragging) send({ kind: 'mouseup', button: 0 });
    dragging = false;
    clearTimeout(timer);
    timer = undefined;
    pendingMove = false;
    fingers.clear();
    one = two = null;
  }

  const handlers = { pointerdown: start, pointermove: move, pointerup: end, pointercancel: end, lostpointercapture: end, wheel };
  for (const [type, handler] of Object.entries(handlers)) video.addEventListener(type, handler, { passive: false });
  const win = video.ownerDocument?.defaultView;
  win?.addEventListener('blur', cancel);
  return () => {
    win?.removeEventListener('blur', cancel);
    for (const [type, handler] of Object.entries(handlers)) video.removeEventListener(type, handler);
    cancel();
  };
}
