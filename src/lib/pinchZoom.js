// Client-side zoom for the remote video. The transform is applied to the video
// element, so getBoundingClientRect() (and therefore remote pointer mapping)
// always reflects what the viewer actually sees.
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const NO_ZOOM = Object.freeze({ scale: 1, x: 0, y: 0 });

const clampScale = (scale) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(scale) || 1));

// Keep the zoomed video covering its container: no empty gaps at the edges.
export function clampZoom(state, width, height) {
  const scale = clampScale(state.scale);
  if (scale === 1) return { ...NO_ZOOM };
  const minX = width * (1 - scale);
  const minY = height * (1 - scale);
  return {
    scale,
    x: Math.min(0, Math.max(minX, Number(state.x) || 0)),
    y: Math.min(0, Math.max(minY, Number(state.y) || 0)),
  };
}

// Zoom around (cx, cy), measured from the container's top-left corner.
export function zoomAt(state, factor, cx, cy, width, height) {
  const scale = clampScale(state.scale * factor);
  const ratio = scale / state.scale;
  return clampZoom({ scale, x: cx - (cx - state.x) * ratio, y: cy - (cy - state.y) * ratio }, width, height);
}

export function panBy(state, dx, dy, width, height) {
  return clampZoom({ ...state, x: state.x + dx, y: state.y + dy }, width, height);
}

// One step of a two-finger pinch: scale around the new midpoint, then follow it.
export function pinchStep(state, { prev, next, factor }, box) {
  const zoomed = zoomAt(state, factor, next.x - box.left, next.y - box.top, box.width, box.height);
  return panBy(zoomed, next.x - prev.x, next.y - prev.y, box.width, box.height);
}

// Pan just enough to keep a point (container coordinates, unzoomed) on screen.
export function revealPoint(state, px, py, width, height, margin = 28) {
  if (state.scale === 1) return state;
  const sx = state.x + px * state.scale;
  const sy = state.y + py * state.scale;
  let dx = 0;
  let dy = 0;
  if (sx < margin) dx = margin - sx;
  else if (sx > width - margin) dx = width - margin - sx;
  if (sy < margin) dy = margin - sy;
  else if (sy > height - margin) dy = height - margin - sy;
  return dx || dy ? panBy(state, dx, dy, width, height) : state;
}

export function zoomTransform(state) {
  return !state || state.scale === 1 ? '' : `translate(${state.x}px, ${state.y}px) scale(${state.scale})`;
}

// Gesture handling for view-only sessions (no remote input): two fingers zoom
// and pan, one finger pans while zoomed and Ctrl + wheel zooms with a mouse.
export function bindZoomGestures(target, { onPinch, onPan, onWheelZoom, isZoomed = () => false }) {
  const fingers = new Map();
  let pinch = null;
  let drag = null;
  const pair = () => {
    const [a, b] = fingers.values();
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };
  function down(e) {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') {
      if (e.button === 0 && isZoomed()) drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    e.preventDefault();
    target.setPointerCapture?.(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) { pinch = pair(); drag = null; }
    else if (fingers.size === 1 && isZoomed()) drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }
  function move(e) {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && fingers.size === 2) {
      const next = pair();
      onPinch({ prev: pinch.mid, next: next.mid, factor: next.dist / pinch.dist });
      pinch = next;
      return;
    }
    if (drag?.id === e.pointerId) {
      onPan(e.clientX - drag.x, e.clientY - drag.y);
      drag = { ...drag, x: e.clientX, y: e.clientY };
    }
  }
  function up(e) {
    fingers.delete(e.pointerId);
    if (fingers.size < 2) pinch = null;
    if (drag?.id === e.pointerId) drag = null;
  }
  function wheel(e) {
    if (!e.ctrlKey || !onWheelZoom) return;
    e.preventDefault();
    onWheelZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
  }
  const handlers = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, lostpointercapture: up, wheel };
  for (const [type, handler] of Object.entries(handlers)) target.addEventListener(type, handler, { passive: false });
  return () => {
    for (const [type, handler] of Object.entries(handlers)) target.removeEventListener(type, handler);
    fingers.clear();
  };
}
