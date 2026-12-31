// Draws viewer annotations on the host's transparent overlay. Each shape stays
// fully visible for a few seconds, then fades out.
(() => {
  const canvas = document.getElementById('layer');
  const ctx = canvas.getContext('2d');
  const VISIBLE_MS = 5000;
  const FADE_MS = 1200;
  let shapes = [];
  let frame = 0;

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function drawShape(shape, alpha) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pts = shape.points.map(([x, y]) => [x * w, y * h]);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = shape.color;
    ctx.fillStyle = shape.color;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 6;
    if (shape.tool === 'box') {
      const [[x1, y1], [x2, y2]] = pts;
      ctx.globalAlpha = alpha * 0.18;
      ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      ctx.globalAlpha = alpha;
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else if (shape.tool === 'arrow') {
      const [[x1, y1], [x2, y2]] = pts;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = 22;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7));
      ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7));
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    ctx.restore();
  }

  function render() {
    frame = 0;
    const now = performance.now();
    shapes = shapes.filter((s) => now - s.at < VISIBLE_MS + FADE_MS);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const shape of shapes) {
      const age = now - shape.at;
      drawShape(shape, age < VISIBLE_MS ? 1 : 1 - (age - VISIBLE_MS) / FADE_MS);
    }
    if (shapes.length) frame = requestAnimationFrame(render);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  window.addEventListener('resize', () => { resize(); schedule(); });
  resize();
  window.axonAnnotations.onShape((shape) => {
    shapes.push({ ...shape, at: performance.now() });
    if (shapes.length > 60) shapes.shift();
    schedule();
  });
  window.axonAnnotations.onClear(() => {
    shapes = [];
    schedule();
  });
})();
