// Coordinates are relative to the visible object-fit: contain frame, not the
// video element's letterbox or the device's physical pixel ratio.
export function videoPoint(video, x, y, clamp = false) {
  const box = video.getBoundingClientRect();
  const { videoWidth, videoHeight } = video;
  if (!videoWidth || !videoHeight || !box.width || !box.height ||
      !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const scale = Math.min(box.width / videoWidth, box.height / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  const nx = (x - box.left - (box.width - width) / 2) / width;
  const ny = (y - box.top - (box.height - height) / 2) / height;
  if (!clamp && (nx < 0 || nx > 1 || ny < 0 || ny > 1)) return null;
  return { nx: Math.max(0, Math.min(1, nx)), ny: Math.max(0, Math.min(1, ny)) };
}

// A single pointer stream handles phones, pens and mice. Do not also listen
// for compatibility mouse events synthesized by mobile browsers after a tap.
// Two fingers either scroll the remote PC or, when onPinch is provided and the
// fingers spread or close, zoom the local view. Each gesture picks one mode.
export function bindRemotePointer(video, { send, focus, getMode, resetMode, isCongested = () => false, onPinch, scrollSpeed = () => 1 }) {
  const fingers = new Map();
  let press = null;
  let scroll = null;
  let lastMove = -Infinity;
  let pendingMove;
  let timer;
  // Keep a single latest position. A slow link should not replay a trail of
  // stale positions before delivering the next click or button release.
  function discardMove() {
    clearTimeout(timer);
    timer = pendingMove = undefined;
  }
  function flushMove() {
    timer = undefined;
    const now = performance.now();
    const wait = isCongested() ? 16 : 16 - (now - lastMove);
    if (wait > 0) {
      timer = setTimeout(flushMove, Math.ceil(wait));
      return;
    }
    lastMove = now;
    const coords = pendingMove;
    pendingMove = undefined;
    send({ kind: 'mousemove', ...coords });
  }
  const point = (e, clamp) => videoPoint(video, e.clientX, e.clientY, clamp);
  const twoFinger = () => {
    const [a, b] = fingers.values();
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    return { mid, dist, startMid: mid, startDist: dist, kind: null };
  };
  function down() {
    press.held = true;
    send({ kind: 'mousedown', ...press.start, button: press.button });
  }
  function release() {
    discardMove();
    if (press?.held) send({ kind: 'mouseup', button: press.button });
    press = null;
  }
  function start(e) {
    e.preventDefault();
    const touch = e.pointerType === 'touch';
    if (!touch && (press || fingers.size || ![0, 1, 2].includes(e.button))) return;
    const start = point(e);
    if (!start && !fingers.size) return;
    discardMove();
    lastMove = -Infinity;
    video.setPointerCapture?.(e.pointerId);
    if (touch) {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size > 1) {
        release();
        scroll = fingers.size === 2 ? twoFinger() : null;
        return;
      }
    }
    if (press) return;
    focus();
    const mode = getMode();
    const button = mode === 'double' ? 0 : mode || (touch ? 0 : e.button);
    press = { id: e.pointerId, start, x: e.clientX, y: e.clientY, button, mode, held: false };
    // Wait until a tap finishes or a drag starts. A second finger can then
    // begin a scroll without first clicking whatever is underneath it.
    if (!touch) down();
  }
  function move(e) {
    if (fingers.has(e.pointerId)) {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (scroll && fingers.size === 2) {
        const next = twoFinger();
        if (!scroll.kind) {
          const dDist = Math.abs(next.dist - scroll.startDist);
          const dMid = Math.hypot(next.mid.x - scroll.startMid.x, next.mid.y - scroll.startMid.y);
          if (onPinch && dDist > 10 && dDist > dMid * 1.2) scroll.kind = 'pinch';
          else if (dMid > 4) scroll.kind = 'scroll';
          else return;
        }
        if (scroll.kind === 'pinch') {
          onPinch({ prev: scroll.mid, next: next.mid, factor: next.dist / scroll.dist });
          scroll.mid = next.mid;
          scroll.dist = next.dist;
          return;
        }
        const dx = scroll.mid.x - next.mid.x;
        const dy = scroll.mid.y - next.mid.y;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
          scroll.mid = next.mid;
          scroll.dist = next.dist;
          send({ kind: 'wheel', deltaY: dy * 3 * scrollSpeed(), deltaX: dx * 3 * scrollSpeed() });
        }
        return;
      }
    }
    if (press ? press.id !== e.pointerId : e.pointerType !== 'mouse' || fingers.size) return;
    const coords = point(e, Boolean(press));
    if (!coords) return;
    if (press && !press.held) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4) return;
      down();
    }
    if (press) press.moved = true;
    pendingMove = coords;
    if (timer === undefined) flushMove();
  }
  function end(e) {
    if (fingers.delete(e.pointerId)) scroll = fingers.size === 2 ? twoFinger() : null;
    if (press?.id !== e.pointerId) return;
    if (e.type === 'pointerup') {
      if (!press.held) down();
      else {
        const coords = point(e, true);
        if (coords && (press.moved || e.clientX !== press.x || e.clientY !== press.y)) {
          send({ kind: 'mousemove', ...coords });
        }
      }
      if (press.mode === 'double') {
        send({ kind: 'mouseup', button: 0 });
        down();
      }
    }
    if (press.mode) resetMode();
    release();
  }
  function wheel(e) {
    e.preventDefault();
    send({ kind: 'wheel', deltaY: e.deltaY, deltaX: e.deltaX || 0 });
  }
  function cancel() {
    release();
    fingers.clear();
    scroll = null;
  }
  const handlers = { pointerdown: start, pointermove: move, pointerup: end,
    pointercancel: end, lostpointercapture: end, wheel };
  for (const [type, handler] of Object.entries(handlers)) video.addEventListener(type, handler, { passive: false });
  const win = video.ownerDocument.defaultView;
  win.addEventListener('blur', cancel);
  return () => {
    win.removeEventListener('blur', cancel);
    for (const [type, handler] of Object.entries(handlers)) video.removeEventListener(type, handler);
    cancel();
  };
}
