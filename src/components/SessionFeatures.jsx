import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle, ArrowDown, ArrowUp, Briefcase, Camera, Check, CheckCircle2, ChevronDown, ChevronUp, Gamepad2, Gauge,
  House, Keyboard, Laptop, LoaderCircle, Monitor, MonitorUp, PanelBottom, PanelTop, Pencil, QrCode, RefreshCw, Server,
  Settings, SlidersHorizontal, Star, StarOff, Trash2, Tv, X, XCircle, Zap,
} from 'lucide-react';
import { ToolModal } from './SessionTools';
import { IconButton } from './WorkspaceControls';
import { videoPoint } from '../lib/remotePointer';
import { videoFrame } from '../lib/touchpad';
import { parsePairingLink } from '../lib/pairingLink';
import { runConnectionTest } from '../lib/connectionTest';
import { formatDeviceId } from '../lib/internetTransport';
import { FAVORITE_ICONS } from '../lib/viewerPrefs';
import {
  CURSOR_SIZES, GAME_ACTIONS, GAME_PADS, MAX_SHORTCUTS, PRESET_IDS, SHORTCUTS, moveShortcut, signalLevel, toggleShortcut,
} from '../lib/sessionSettings';
import { VIDEO_PRESETS } from '../lib/videoMetrics';
import { LANGUAGES } from '../lib/i18n';

/* ---------------------------------------------------------------- Toolbar */

// Collapsible controls that float over the remote screen, so the video can use
// the full display area. Docks to the top or bottom edge.
export function FloatingToolbar({ collapsed, onToggle, dock = 'top', onDock, children }) {
  return (
    <div className="vd-float" data-dock={dock} data-collapsed={collapsed ? 'true' : 'false'}>
      <div className="vd-float-inner" role="toolbar" aria-label="Remote session controls">
        <button type="button" className="vd-float-handle" aria-expanded={!collapsed} onClick={onToggle}
          title={collapsed ? 'Show session controls' : 'Hide session controls'}>
          {collapsed ? <SlidersHorizontal /> : dock === 'top' ? <ChevronUp /> : <ChevronDown />}
          <span>{collapsed ? 'Controls' : 'Hide'}</span>
        </button>
        {!collapsed && (
          <>
            <div className="vd-float-items">{children}</div>
            {onDock && (
              <button type="button" className="vd-float-dock" onClick={onDock}
                title={dock === 'top' ? 'Move controls to the bottom' : 'Move controls to the top'}
                aria-label={dock === 'top' ? 'Move controls to the bottom' : 'Move controls to the top'}>
                {dock === 'top' ? <PanelBottom /> : <PanelTop />}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function DisplayPicker({ displays, current, pending, onRequest }) {
  const [open, setOpen] = useState(false);
  if (!displays || displays.length < 2) return null;
  return (
    <span className="vd-picker">
      <button type="button" aria-haspopup="menu" aria-expanded={open} disabled={pending}
        onClick={() => setOpen(v => !v)} title="Ask the host to show another display">
        {pending ? <LoaderCircle className="animate-spin" /> : <MonitorUp />}
        {pending ? 'Waiting…' : `Displays (${displays.length})`}
      </button>
      {open && !pending && (
        <span className="vd-picker-menu" role="menu">
          {displays.map((display, index) => (
            <button key={'display-' + display.id} type="button" role="menuitemradio"
              aria-checked={display.id === current}
              onClick={() => { setOpen(false); if (display.id !== current) onRequest(display.id); }}>
              <Monitor />
              <span>{display.name || `Display ${index + 1}`}</span>
              {display.width && display.height ? <small>{display.width} × {display.height}</small> : null}
              {display.id === current && <Check />}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/* ------------------------------------------------------------ Annotation */

export const ANNOTATION_COLORS = ['#ff3b5c', '#ffd23f', '#3bd4ff', '#4ade80'];
const LOCAL_VISIBLE_MS = 1800;
const LOCAL_FADE_MS = 600;

function drawShape(ctx, shape, frame, alpha) {
  const pts = shape.points.map(([x, y]) => [frame.x + x * frame.w, frame.y + y * frame.h]);
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = shape.color;
  ctx.fillStyle = shape.color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (shape.tool === 'box') {
    const [[x1, y1], [x2, y2]] = pts;
    ctx.globalAlpha = alpha * 0.18;
    ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    ctx.globalAlpha = alpha;
    ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  } else if (shape.tool === 'arrow') {
    const [[x1, y1], [x2, y2]] = pts;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 14 * Math.cos(angle - Math.PI / 7), y2 - 14 * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(x2 - 14 * Math.cos(angle + Math.PI / 7), y2 - 14 * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  ctx.restore();
}

// Draw over the remote screen. Shapes are sent in coordinates relative to the
// shared display, so the host overlay lines up regardless of zoom or letterbox.
export function AnnotationLayer({ videoRef, tool, color, onShape }) {
  const canvasRef = useRef(null);
  const shapes = useRef([]);
  const drawing = useRef(null);
  const frameId = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return undefined;
    const ctx = canvas.getContext('2d');
    const geometry = () => {
      const f = videoFrame(video);
      const box = canvas.getBoundingClientRect();
      return f && { x: f.left - box.left, y: f.top - box.top, w: f.width, h: f.height, box };
    };
    const render = () => {
      frameId.current = 0;
      const g = geometry();
      const ratio = window.devicePixelRatio || 1;
      if (!g) return;
      const width = Math.round(g.box.width * ratio);
      const height = Math.round(g.box.height * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, g.box.width, g.box.height);
      const now = performance.now();
      shapes.current = shapes.current.filter(s => now - s.at < LOCAL_VISIBLE_MS + LOCAL_FADE_MS);
      for (const shape of shapes.current) {
        const age = now - shape.at;
        drawShape(ctx, shape, g, age < LOCAL_VISIBLE_MS ? 1 : 1 - (age - LOCAL_VISIBLE_MS) / LOCAL_FADE_MS);
      }
      if (drawing.current) drawShape(ctx, drawing.current, g, 1);
      if (shapes.current.length || drawing.current) frameId.current = requestAnimationFrame(render);
    };
    const schedule = () => { if (!frameId.current) frameId.current = requestAnimationFrame(render); };
    const point = (e) => videoPoint(video, e.clientX, e.clientY, true);

    function down(e) {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      const p = point(e);
      if (!p) return;
      e.preventDefault();
      canvas.setPointerCapture?.(e.pointerId);
      drawing.current = { id: e.pointerId, tool: tool.current, color: color.current, points: [[p.nx, p.ny], [p.nx, p.ny]] };
      schedule();
    }
    function move(e) {
      const d = drawing.current;
      if (!d || d.id !== e.pointerId) return;
      const p = point(e);
      if (!p) return;
      if (d.tool === 'pen') {
        const [lx, ly] = d.points[d.points.length - 1];
        if (Math.hypot(p.nx - lx, p.ny - ly) > 0.003 && d.points.length < 400) d.points.push([p.nx, p.ny]);
      } else {
        d.points[1] = [p.nx, p.ny];
      }
      schedule();
    }
    function up(e) {
      const d = drawing.current;
      if (!d || d.id !== e.pointerId) return;
      drawing.current = null;
      const [[x1, y1], [x2, y2]] = [d.points[0], d.points[d.points.length - 1]];
      const big = Math.hypot(x2 - x1, y2 - y1) > 0.01 || d.points.length > 3;
      if (e.type === 'pointerup' && big) {
        const shape = { tool: d.tool, color: d.color, points: d.points.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]) };
        shapes.current.push({ ...shape, at: performance.now() });
        onShape(shape);
      }
      schedule();
    }
    const handlers = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up };
    for (const [type, handler] of Object.entries(handlers)) canvas.addEventListener(type, handler, { passive: false });
    return () => {
      cancelAnimationFrame(frameId.current);
      frameId.current = 0;
      for (const [type, handler] of Object.entries(handlers)) canvas.removeEventListener(type, handler);
    };
  }, [videoRef, tool, color, onShape]);

  return <canvas ref={canvasRef} className="vd-annotate" aria-label="Drawing area. Drag to draw on the remote screen." />;
}

/* ------------------------------------------------------------- Favorites */

export function favoriteLabel(entry) {
  return entry.kind === 'internet' ? formatDeviceId(entry.id) : `${entry.host}:${entry.port}`;
}

export const DEVICE_ICONS = {
  desktop: [Monitor, 'Desktop'], laptop: [Laptop, 'Laptop'], server: [Server, 'Server'], gamepad: [Gamepad2, 'Gaming PC'],
  work: [Briefcase, 'Work'], home: [House, 'Home'], tv: [Tv, 'TV or media PC'],
};
const favKey = (entry) => (entry.kind === 'internet' ? 'i:' + entry.id : 'l:' + entry.host + ':' + entry.port);

// Saved computers as cards with a custom name and icon. PINs are never saved.
export function DeviceCards({ favorites, mode, onPick, onRemove, onUpdate, onToggleSave, canSave, saved, disabled }) {
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState({ name: '', icon: 'desktop' });
  const items = favorites.filter(entry => entry.kind === mode);
  const save = (entry) => {
    onUpdate(entry, { name: draft.name, icon: draft.icon });
    setEditing(null);
  };
  return (
    <div className="vd-favorites" id="vd-saved-devices">
      <div className="vd-row">
        <span className="vd-caption"><Star /> Saved computers</span>
        <button type="button" className="vd-link" disabled={disabled || (!canSave && !saved)} aria-pressed={saved}
          onClick={onToggleSave}>
          {saved ? <><StarOff /> Remove from saved</> : <><Star /> Save this computer</>}
        </button>
      </div>
      {items.length ? (
        <ul className="vd-devices">
          {items.map(entry => {
            const label = favoriteLabel(entry);
            const key = favKey(entry);
            const [Icon] = DEVICE_ICONS[entry.icon] || DEVICE_ICONS.desktop;
            if (editing === key) {
              return (
                <li key={key} className="vd-device-card vd-editing">
                  <label className="vd-caption" htmlFor={'name-' + key}>Name</label>
                  <span className="vd-field">
                    <input id={'name-' + key} value={draft.name} maxLength={64} autoFocus placeholder={label}
                      onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
                      onKeyDown={e => {
                        if (e.key === 'Enter') { e.preventDefault(); save(entry); }
                        if (e.key === 'Escape') setEditing(null);
                      }} />
                  </span>
                  <div className="vd-icon-grid" role="radiogroup" aria-label="Device icon">
                    {FAVORITE_ICONS.map(icon => {
                      const [Choice, name] = DEVICE_ICONS[icon];
                      return (
                        <button key={'icon-' + icon} type="button" role="radio" aria-checked={draft.icon === icon}
                          aria-label={name} title={name} onClick={() => setDraft(d => ({ ...d, icon }))}><Choice /></button>
                      );
                    })}
                  </div>
                  <div className="vd-row">
                    <button type="button" className="vd-link" onClick={() => setEditing(null)}>Cancel</button>
                    <button type="button" className="vd-cta vd-small" onClick={() => save(entry)}>Save</button>
                  </div>
                </li>
              );
            }
            return (
              <li key={key} className="vd-device-card">
                <button type="button" className="vd-device-main" disabled={disabled} onClick={() => onPick(entry)}
                  title={`Fill in ${entry.name || label}`}>
                  <span className="vd-device-icon"><Icon /></span>
                  <span className="vd-device-text">
                    <strong>{entry.name || label}</strong>
                    <small>{entry.kind === 'internet' ? 'Internet ID' : 'LAN'} · {label}</small>
                  </span>
                </button>
                <span className="vd-device-actions">
                  <IconButton label={`Rename or change icon for ${entry.name || label}`} disabled={disabled}
                    onClick={() => { setDraft({ name: entry.name || '', icon: entry.icon || 'desktop' }); setEditing(key); }}>
                    <Pencil />
                  </IconButton>
                  <IconButton label={`Remove ${entry.name || label} from saved computers`} disabled={disabled}
                    onClick={() => onRemove(entry)}><Trash2 /></IconButton>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="vd-tip">Save computers you use often, then give them a name and icon. Session PINs are never saved.</p>
      )}
    </div>
  );
}

/* ---------------------------------------------- Live session overlays */

const QUALITY_LABEL = ['Measuring', 'Poor', 'Fair', 'Good', 'Excellent'];

// Small always-visible signal indicator over the remote screen.
export function QualityBadge({ stats, dock = 'top', lowLatency, onClick, expanded = false }) {
  const level = signalLevel(stats);
  const label = QUALITY_LABEL[level];
  const rtt = Number.isFinite(stats?.rttMs) ? `${stats.rttMs} ms` : null;
  const content = (
    <>
      <span className="vd-bars" aria-hidden="true">
        {[1, 2, 3, 4].map(i => <i key={i} data-on={i <= level ? 'true' : 'false'} />)}
      </span>
      <span>{label}</span>
      {rtt && <small>{rtt}</small>}
      {Number.isFinite(stats?.fps) && <small>{Math.round(stats.fps)} fps</small>}
      {lowLatency && <Zap aria-label="Low latency on" />}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="vd-quality" data-level={level} data-dock={dock}
        aria-expanded={expanded} onClick={onClick}
        aria-label={`Connection ${label}${rtt ? `, ${rtt} round trip` : ''}. Show performance details`}>
        {content}
      </button>
    );
  }
  return (
    <div className="vd-quality" data-level={level} data-dock={dock} role="status"
      aria-label={`Connection ${label}${rtt ? `, ${rtt} round trip` : ''}`}>
      {content}
    </div>
  );
}

export function ShortcutBar({ ids, onSend, onCustomize }) {
  return (
    <div className="vd-shortcuts" role="toolbar" aria-label="Shortcut keys">
      {ids.map(id => SHORTCUTS[id] && (
        <button key={'sc-' + id} type="button" onClick={() => onSend(SHORTCUTS[id].keys)}>{SHORTCUTS[id].label}</button>
      ))}
      <button type="button" className="vd-shortcuts-edit" onClick={onCustomize} aria-label="Customize shortcut buttons"
        title="Customize shortcut buttons"><Settings /></button>
    </div>
  );
}

// A key that stays pressed while a finger holds it (multi-touch safe).
function HoldKey({ k, label, onKey, className }) {
  const pointers = useRef(new Set());
  const latest = useRef(onKey);
  latest.current = onKey;
  useEffect(() => () => { if (pointers.current.size) latest.current(k, false); }, [k]);
  const down = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (!pointers.current.size) latest.current(k, true);
    pointers.current.add(e.pointerId);
  };
  const up = (e) => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (!pointers.current.size) latest.current(k, false);
  };
  return (
    <button type="button" className={className} onPointerDown={down} onPointerUp={up} onPointerCancel={up}
      onLostPointerCapture={up} onContextMenu={e => e.preventDefault()}>{label}</button>
  );
}

// Gaming layout: a hold-to-move direction pad and action keys over the screen.
export function GamePad({
  pad = 'wasd',
  onKey,
  scale = 1,
  padOffsetX = 0,
  padOffsetY = 0,
  actionsOffsetX = 0,
  actionsOffsetY = 0,
}) {
  const keys = GAME_PADS[pad] || GAME_PADS.wasd;
  const [up, left, down, right] = keys.labels;
  return (
    <div className="vd-gamepad" aria-label="On-screen game controls">
      <div className="vd-dpad" style={{ transform: `translate(${padOffsetX}px, ${padOffsetY}px) scale(${scale})`, transformOrigin: 'bottom left' }}>
        <HoldKey k={keys.up} label={up} onKey={onKey} className="vd-pad-up" />
        <HoldKey k={keys.left} label={left} onKey={onKey} className="vd-pad-left" />
        <HoldKey k={keys.down} label={down} onKey={onKey} className="vd-pad-down" />
        <HoldKey k={keys.right} label={right} onKey={onKey} className="vd-pad-right" />
      </div>
      <div className="vd-actions" style={{ transform: `translate(${actionsOffsetX}px, ${actionsOffsetY}px) scale(${scale})`, transformOrigin: 'bottom right' }}>
        {GAME_ACTIONS.map(action => (
          <HoldKey key={'ga-' + action.id} k={action.key} label={action.label} onKey={onKey} className={'vd-act-' + action.id} />
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------- Session settings */

export function SessionSettings({ open, onClose, settings, onChange, hapticsSupported, supports60Fps = false }) {
  const set = (patch) => onChange({ ...settings, ...patch });
  return (
    <ToolModal open={open} title="Session settings" icon={SlidersHorizontal} onClose={onClose} maxWidth="max-w-lg">
      <div className="vd-settings">
        <section>
          <h4>Video quality</h4>
          <div className="vd-shortcut-pick" role="radiogroup" aria-label="Video preset">
            {PRESET_IDS.map((id) => (
              <button key={'preset-' + id} type="button" role="radio"
                aria-checked={(settings.videoPreset || 'auto') === id}
                aria-pressed={(settings.videoPreset || 'auto') === id}
                onClick={() => set({ videoPreset: id })}>
                {VIDEO_PRESETS[id].label}
              </button>
            ))}
          </div>
          <label className="vd-check">
            <input type="checkbox" checked={Boolean(settings.prefer60Fps)}
              onChange={e => set({ prefer60Fps: e.target.checked })} />
            <span>Prefer 60 FPS on supported hosts{!supports60Fps && ' (host currently shares up to 30 fps)'}</span>
          </label>
          <p className="vd-tip">Auto adapts between 480p, 720p, and 1080p based on packet loss and latency.</p>
        </section>

        <section>
          <h4>Layout</h4>
          <div className="vd-layout-options" role="radiogroup" aria-label="Session layout">
            {[
              ['productivity', Briefcase, 'Productivity', 'Shortcut bar, keyboard tools and full connection details.'],
              ['gaming', Gamepad2, 'Gaming', 'Direct touch, on-screen game pad, Low latency and a minimal overlay.'],
            ].map(([id, Icon, title, text]) => (
              <button key={'layout-' + id} type="button" role="radio" aria-checked={settings.layout === id}
                onClick={() => set({ layout: id })}>
                <Icon /><strong>{title}</strong><small>{text}</small>
              </button>
            ))}
          </div>
          <p className="vd-tip">Phones also switch between portrait and landscape layouts automatically when rotated.</p>
        </section>

        <section>
          <h4>Pointer</h4>
          <label className="vd-slider">
            <span>Touchpad speed <output>{settings.pointerSpeed.toFixed(2)}×</output></span>
            <input type="range" min="0.5" max="3" step="0.25" value={settings.pointerSpeed}
              onChange={e => set({ pointerSpeed: Number(e.target.value) })} />
          </label>
          <label className="vd-slider">
            <span>Scroll speed <output>{settings.scrollSpeed.toFixed(2)}×</output></span>
            <input type="range" min="0.25" max="3" step="0.25" value={settings.scrollSpeed}
              onChange={e => set({ scrollSpeed: Number(e.target.value) })} />
          </label>
          <div className="vd-caption">Touchpad cursor size</div>
          <div className="vd-segment" role="radiogroup" aria-label="Cursor size">
            {Object.keys(CURSOR_SIZES).map(size => (
              <button key={'cursor-' + size} type="button" role="radio" aria-checked={settings.cursorSize === size}
                aria-pressed={settings.cursorSize === size} onClick={() => set({ cursorSize: size })}>
                {size.toUpperCase()}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h4>Feedback</h4>
          <label className="vd-check">
            <input type="checkbox" checked={settings.haptics} disabled={!hapticsSupported}
              onChange={e => set({ haptics: e.target.checked })} />
            <span>Haptic feedback on taps and clicks{!hapticsSupported && ' (not supported on this device)'}</span>
          </label>
          <label className="vd-check">
            <input type="checkbox" checked={settings.qualityBadge}
              onChange={e => set({ qualityBadge: e.target.checked })} />
            <span>Show the floating connection quality indicator</span>
          </label>
        </section>

        <section>
          <h4><Keyboard /> Shortcut buttons <small>{settings.shortcuts.length}/{MAX_SHORTCUTS}</small></h4>
          {settings.shortcuts.length > 0 && (
            <ol className="vd-shortcut-order">
              {settings.shortcuts.map((id, index) => (
                <li key={'order-' + id}>
                  <span>{SHORTCUTS[id].label}</span>
                  <IconButton label={`Move ${SHORTCUTS[id].label} left`} disabled={index === 0}
                    onClick={() => set({ shortcuts: moveShortcut(settings.shortcuts, id, -1) })}><ArrowUp /></IconButton>
                  <IconButton label={`Move ${SHORTCUTS[id].label} right`} disabled={index === settings.shortcuts.length - 1}
                    onClick={() => set({ shortcuts: moveShortcut(settings.shortcuts, id, 1) })}><ArrowDown /></IconButton>
                </li>
              ))}
            </ol>
          )}
          <div className="vd-shortcut-pick">
            {Object.entries(SHORTCUTS).map(([id, item]) => {
              const on = settings.shortcuts.includes(id);
              return (
                <button key={'pick-' + id} type="button" aria-pressed={on}
                  disabled={!on && settings.shortcuts.length >= MAX_SHORTCUTS}
                  onClick={() => set({ shortcuts: toggleShortcut(settings.shortcuts, id) })}>
                  {on && <Check />}{item.label}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h4><Gamepad2 /> Game pad keys &amp; position</h4>
          <div className="vd-segment" role="radiogroup" aria-label="Game pad keys">
            {[['wasd', 'W A S D'], ['arrows', 'Arrow keys']].map(([id, label]) => (
              <button key={'pad-' + id} type="button" role="radio" aria-checked={settings.gamePad === id}
                aria-pressed={settings.gamePad === id} onClick={() => set({ gamePad: id })}>{label}</button>
            ))}
          </div>
          <label className="vd-slider">
            <span>Button size <output>{Math.round((settings.padScale || 1) * 100)}%</output></span>
            <input type="range" min="0.75" max="1.4" step="0.05" value={settings.padScale || 1}
              onChange={e => set({ padScale: Number(e.target.value) })} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="vd-slider">
              <span>D-pad X <output>{settings.padOffsetX || 0}px</output></span>
              <input type="range" min="-120" max="120" step="10" value={settings.padOffsetX || 0}
                onChange={e => set({ padOffsetX: Number(e.target.value) })} />
            </label>
            <label className="vd-slider">
              <span>D-pad Y <output>{settings.padOffsetY || 0}px</output></span>
              <input type="range" min="-120" max="120" step="10" value={settings.padOffsetY || 0}
                onChange={e => set({ padOffsetY: Number(e.target.value) })} />
            </label>
            <label className="vd-slider">
              <span>Buttons X <output>{settings.actionsOffsetX || 0}px</output></span>
              <input type="range" min="-120" max="120" step="10" value={settings.actionsOffsetX || 0}
                onChange={e => set({ actionsOffsetX: Number(e.target.value) })} />
            </label>
            <label className="vd-slider">
              <span>Buttons Y <output>{settings.actionsOffsetY || 0}px</output></span>
              <input type="range" min="-120" max="120" step="10" value={settings.actionsOffsetY || 0}
                onChange={e => set({ actionsOffsetY: Number(e.target.value) })} />
            </label>
          </div>
          <button type="button" className="vd-link text-xs"
            onClick={() => set({ padScale: 1, padOffsetX: 0, padOffsetY: 0, actionsOffsetX: 0, actionsOffsetY: 0 })}>
            Reset game pad position
          </button>
        </section>

        <section>
          <h4>Language / Wika</h4>
          <div className="vd-segment" role="radiogroup" aria-label="Language">
            {Object.entries(LANGUAGES).map(([code, label]) => (
              <button key={'lang-' + code} type="button" role="radio"
                aria-checked={(settings.lang || 'en') === code}
                aria-pressed={(settings.lang || 'en') === code}
                onClick={() => set({ lang: code })}>{label}</button>
            ))}
          </div>
        </section>
      </div>
    </ToolModal>
  );
}

/* ------------------------------------------------------------ QR pairing */

function useQrPath(text) {
  const [qr, setQr] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setQr(null);
    if (!text) return undefined;
    import('qrcode-generator').then(({ default: qrcode }) => {
      if (cancelled) return;
      const code = qrcode(0, 'M');
      code.addData(text);
      code.make();
      const count = code.getModuleCount();
      let d = '';
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) if (code.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
      }
      setQr({ count, d });
    }).catch(() => { if (!cancelled) setQr({ error: true }); });
    return () => { cancelled = true; };
  }, [text]);
  return qr;
}

export function PairingQr({ open, onClose, link, deviceId, lanAddress }) {
  const qr = useQrPath(open ? link : '');
  return (
    <ToolModal open={open} title="Pair with a QR code" icon={QrCode} onClose={onClose} maxWidth="max-w-md">
      <div className="vd-qr">
        <div className="vd-qr-code" role="img" aria-label="QR code with this PC's connection details">
          {!qr ? <LoaderCircle className="animate-spin" /> : qr.error ? <AlertCircle /> : (
            <svg viewBox={`-3 -3 ${qr.count + 6} ${qr.count + 6}`} shapeRendering="crispEdges">
              <rect x="-3" y="-3" width={qr.count + 6} height={qr.count + 6} fill="#fff" />
              <path d={qr.d} fill="#0b1120" />
            </svg>
          )}
        </div>
        <dl>
          <div><dt>Internet ID</dt><dd>{deviceId || '—'}</dd></div>
          {lanAddress && <div><dt>LAN address</dt><dd>{lanAddress}</dd></div>}
        </dl>
        <p className="vd-tip">
          Scan this with AxonView on a phone (Connect → Scan QR) or with the phone camera to open the web viewer.
          The session PIN is not included. Share it separately with someone you trust.
        </p>
      </div>
    </ToolModal>
  );
}

export function QrScanner({ open, onClose, onResult }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const resultRef = useRef(onResult);
  resultRef.current = onResult;

  useEffect(() => {
    if (!open) return undefined;
    setError('');
    setManual('');
    let stream;
    let timer;
    let stopped = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera'), { name: 'NotFoundError' });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stopped) return;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play().catch(() => {});
        let detector = null;
        if (typeof window.BarcodeDetector === 'function') {
          try {
            const formats = await window.BarcodeDetector.getSupportedFormats?.();
            if (!formats || formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          } catch { detector = null; }
        }
        const jsQR = detector ? null : (await import('jsqr')).default;
        const tick = async () => {
          if (stopped) return;
          let text = null;
          if (video.readyState >= 2 && video.videoWidth) {
            if (detector) {
              const codes = await detector.detect(video).catch(() => []);
              text = codes[0]?.rawValue || null;
            } else {
              const canvas = canvasRef.current;
              const w = Math.min(640, video.videoWidth);
              const h = Math.round((video.videoHeight * w) / video.videoWidth);
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              ctx.drawImage(video, 0, 0, w, h);
              text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data || null;
            }
          }
          if (text && !stopped) {
            const parsed = parsePairingLink(text);
            if (parsed) {
              stopped = true;
              resultRef.current(parsed);
              return;
            }
            setError('That QR code is not an AxonView pairing code.');
          }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch (err) {
        if (stopped) return;
        setError(err?.name === 'NotAllowedError'
          ? 'Camera access was denied. Allow camera access for AxonView in settings, or paste the pairing link below.'
          : 'No camera is available. Paste the pairing link or Internet ID below instead.');
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [open]);

  const submitManual = (event) => {
    event.preventDefault();
    const parsed = parsePairingLink(manual);
    if (parsed) onResult(parsed);
    else setError('Enter a nine-digit Internet ID or an AxonView pairing link.');
  };

  return (
    <ToolModal open={open} title="Scan pairing QR code" icon={Camera} onClose={onClose} maxWidth="max-w-md">
      <div className="vd-scanner">
        <div className="vd-scanner-view">
          <video ref={videoRef} playsInline muted />
          <span className="vd-scanner-frame" aria-hidden="true" />
          <canvas ref={canvasRef} hidden />
        </div>
        <p className="vd-tip">On the host PC, select the QR button next to the Internet ID and point this camera at it.</p>
        {error && <div className="vd-notice" role="alert"><AlertCircle />{error}</div>}
        <div className="vd-scanner-manual">
          <label htmlFor="rd-pair-link" className="vd-caption">Or paste a link or ID</label>
          <span className="vd-field">
            <input id="rd-pair-link" type="text" value={manual} onChange={e => setManual(e.target.value)}
              placeholder="https://axon-view.vercel.app/?connect=…" onKeyDown={e => { if (e.key === 'Enter') submitManual(e); }} />
          </span>
          <button type="button" className="vd-cta" onClick={submitManual}>Use</button>
        </div>
      </div>
    </ToolModal>
  );
}

/* ------------------------------------------------------- Connection test */

const VERDICT = {
  good: { label: 'Ready', icon: CheckCircle2 },
  fair: { label: 'Usable with limits', icon: AlertCircle },
  poor: { label: 'Problems found', icon: XCircle },
  offline: { label: 'Offline', icon: XCircle },
};

export function ConnectionTestPanel({ open, onClose, iceServers, turnConfigured, lowLatency, onEnableLowLatency }) {
  const [state, setState] = useState({ running: false, step: '', result: null });
  const run = async () => {
    setState({ running: true, step: 'network', result: null });
    try {
      const result = await runConnectionTest({
        iceServers, turnConfigured, onProgress: step => setState(prev => ({ ...prev, step })),
      });
      setState({ running: false, step: '', result });
    } catch {
      setState({ running: false, step: '', result: { verdict: 'poor', tips: ['The test could not run on this device.'] } });
    }
  };
  useEffect(() => {
    if (open) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const { running, step, result } = state;
  const verdict = result && VERDICT[result.verdict];
  const VerdictIcon = verdict?.icon;
  const net = result?.network || {};
  const yesNo = (value) => (value ? <><Check /> Yes</> : <><X /> No</>);
  return (
    <ToolModal open={open} title="Connection speed test" icon={Gauge} onClose={onClose} maxWidth="max-w-md">
      <div className="vd-speed">
        {running && (
          <p className="vd-tip" role="status"><LoaderCircle className="animate-spin" />
            {step === 'signaling' ? 'Measuring the Internet ID service…' : step === 'ice' ? 'Checking direct and relay routes…' : 'Checking your network…'}
          </p>
        )}
        {result && (
          <>
            <div className="vd-speed-verdict" data-verdict={result.verdict} role="status">
              {VerdictIcon && <VerdictIcon />}<strong>{verdict.label}</strong>
            </div>
            <dl>
              <div><dt>Network</dt><dd>{result.online === false ? 'Offline'
                : [net.type !== 'unknown' && net.type, net.effectiveType?.toUpperCase(),
                  Number.isFinite(net.downlinkMbps) && `${net.downlinkMbps} Mbps`].filter(Boolean).join(' · ') || 'Connected'}</dd></div>
              {result.signaling && <div><dt>Internet ID service</dt><dd>{result.signaling.ok ? `${result.signaling.ms} ms` : 'Unreachable'}</dd></div>}
              {result.ice && result.ice.supported !== false && (
                <>
                  <div><dt>Direct route (STUN)</dt><dd>{yesNo(result.ice.srflx)}</dd></div>
                  <div><dt>Relay (TURN)</dt><dd>{turnConfigured ? yesNo(result.ice.relay) : 'Not configured'}</dd></div>
                </>
              )}
            </dl>
            <ul className="vd-speed-tips">{result.tips.map(tip => <li key={tip}>{tip}</li>)}</ul>
            {result.suggestLowLatency && !lowLatency && (
              <button type="button" className="vd-link" onClick={onEnableLowLatency}><Zap /> Turn on Low-latency mode</button>
            )}
          </>
        )}
        <div className="vd-row">
          <small className="vd-tip">Only test requests are sent. No screen or file data leaves this device.</small>
          <button type="button" className="vd-link" disabled={running} onClick={run}><RefreshCw /> Run again</button>
        </div>
      </div>
    </ToolModal>
  );
}

/* --------------------------------------------------------- Host dialogs */

export function RecordingConsentDialog({ request, onRespond }) {
  if (!request) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog" aria-modal="true" aria-labelledby="rec-req-title">
      <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
        <div className="space-y-1.5">
          <h3 id="rec-req-title" className="text-base font-bold text-slate-900">Allow session recording?</h3>
          <p className="text-sm text-slate-600">
            <strong>{request.from || 'The other participant'}</strong> wants to record this session.
            Recording starts only if both of you agree. A red REC indicator will stay visible until it stops.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => onRespond(false)}
            className="py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-sm cursor-pointer">Decline</button>
          <button type="button" onClick={() => onRespond(true)}
            className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm cursor-pointer">Allow</button>
        </div>
      </div>
    </div>
  );
}

export function DisplayRequestDialog({ request, onRespond }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!request) return undefined;
    const tick = () => setSeconds(Math.max(0, Math.ceil((request.expiresAt - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [request]);
  if (!request) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog" aria-modal="true" aria-labelledby="display-req-title">
      <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <MonitorUp className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 id="display-req-title" className="text-base font-bold text-slate-900">Switch shared display?</h3>
            <p className="text-sm text-slate-600 mt-1 break-words">
              {request.viewer || 'The viewer'} asks to see <strong>{request.name}</strong>. Declines automatically in {seconds}s.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => onRespond(false)}
            className="py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-sm">Decline</button>
          <button type="button" onClick={() => onRespond(true)}
            className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm">Share display</button>
        </div>
      </div>
    </div>
  );
}
