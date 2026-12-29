import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Monitor, Smartphone, X, ZoomIn, ZoomOut } from 'lucide-react';
import { DEVICE_PREVIEWS, PREVIEWS, previewUrl } from '../data/previews';
import '../previews.css';

// Use the same full-resolution screenshot for the close-up and the expandable view.
function Detail({ id, rect, highlight }) {
  const [left, top, width, height] = rect;
  const [x, y, w, h] = highlight || [];
  const frameWidth = Math.min(86, 86 * (820 / 1340) * width / height);
  return (
    <span className="tour-detail" style={{ width: frameWidth + '%', aspectRatio: width / height }}>
      <img alt="" src={previewUrl(id)} loading="lazy" style={{
        width: 1340 / width * 100 + '%', left: -left / width * 100 + '%', top: -top / height * 100 + '%',
      }} />
      {highlight && <span className="tour-highlight" style={{
        left: (x - left) / width * 100 + '%', top: (y - top) / height * 100 + '%',
        width: w / width * 100 + '%', height: h / height * 100 + '%',
      }} />}
    </span>
  );
}

function ScreenshotDialog({ id, onDismiss }) {
  const ref = useRef(null);
  const [zoom, setZoom] = useState(false);
  const preview = PREVIEWS[id];

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = original;
      dialog.close();
    };
  }, []);

  return (
    <dialog ref={ref} className="tour-dialog" aria-label={preview.title}
      onCancel={onDismiss} onClick={e => { if (e.target === e.currentTarget) onDismiss(); }}>
      <div className="tour-dialog-content">
        <div className="tour-bar">
          <strong>{preview.title}</strong>
          <button type="button" aria-label={zoom ? 'Fit screenshot' : 'Zoom in'} onClick={() => setZoom(v => !v)}>
            {zoom ? <ZoomOut /> : <ZoomIn />}
          </button>
          <button type="button" aria-label="Close screenshot" onClick={onDismiss}><X /></button>
        </div>
        <div className={`tour-scroll ${zoom ? 'tour-zoom' : ''}`} data-phone={preview.phone} tabIndex={0}>
          <img src={previewUrl(id)} alt={preview.alt} />
        </div>
      </div>
    </dialog>
  );
}

export function PreviewImage({ id, rect, highlight, priority = false }) {
  const [expanded, setExpanded] = useState(false);
  const preview = PREVIEWS[id];
  return (
    <>
      <button type="button" className={`tour-image ${preview.phone ? 'tour-phone' : ''}`}
        aria-label={`Enlarge ${preview.title}`} aria-haspopup="dialog" onClick={() => setExpanded(true)}>
        {preview.phone && (
          <span className="tour-phone-copy">
            <Smartphone />
            <strong>{preview.title}</strong>
            <span>{preview.tip}</span>
          </span>
        )}
        <span key={id} className={rect ? 'tour-scene tour-background' : 'tour-scene'}>
          <img src={previewUrl(id)} alt={preview.alt}
            loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} />
        </span>
        {rect && <Detail id={id} rect={rect} highlight={highlight} />}
        <span className="tour-expand"><Maximize2 /></span>
      </button>
      {expanded && <ScreenshotDialog id={id} onDismiss={() => setExpanded(false)} />}
    </>
  );
}

export function PreviewGallery() {
  const [id, setId] = useState('desktop-dark');
  const device = PREVIEWS[id].phone ? 'Phone' : 'Desktop';
  const slides = DEVICE_PREVIEWS[device];
  const index = slides.indexOf(id);
  const move = direction => setId(slides[(index + direction + slides.length) % slides.length]);

  return (
    <section aria-label="VeloxDesk app previews" className="tour-frame tour-gallery">
      <div className="tour-bar">
        <div className="tour-toggle" role="group" aria-label="Preview device">
          {Object.keys(DEVICE_PREVIEWS).map(name => (
            <button key={name} type="button" aria-pressed={device === name}
              onClick={() => { if (device !== name) setId(DEVICE_PREVIEWS[name][0]); }}>
              {name === 'Phone' ? <Smartphone /> : <Monitor />}{name}
            </button>
          ))}
        </div>
        <span className="tour-count">{index + 1} / {slides.length}</span>
        <button type="button" aria-label="Previous preview" onClick={() => move(-1)}><ChevronLeft /></button>
        <button type="button" aria-label="Next preview" onClick={() => move(1)}><ChevronRight /></button>
      </div>
      <PreviewImage id={id} priority />
      <div className="tour-thumbs" role="group" aria-label={device + ' screenshots'}>
        {slides.map(key => (
          <button key={key} type="button" aria-pressed={id === key} title={`Preview ${PREVIEWS[key].title}`}
            aria-label={`Preview ${PREVIEWS[key].title}`} onClick={() => setId(key)}>
            <img alt="" src={previewUrl(key)} fetchPriority="low" />
          </button>
        ))}
        {device === 'Phone' && <span>Phone viewer</span>}
      </div>
      <div className="tour-caption" aria-live="polite">
        <span>{PREVIEWS[id].title}</span><span>Sample session</span>
      </div>
    </section>
  );
}
