const test = require('node:test');
const assert = require('node:assert/strict');
const { bindRemotePointer, videoPoint } = require('../src/lib/remotePointer.js');
const { InputController } = require('../electron/inputController.cjs');

// A 16:9 display inside a taller phone player, with a letterbox above and below.
function setup(t, mode = 0, isCongested) {
  const win = new EventTarget();
  const video = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: win }, videoWidth: 1920, videoHeight: 1080,
    getBoundingClientRect: () => ({ left: 20, top: 40, width: 320, height: 260 }),
  });
  const ctrl = new InputController();
  const lines = [];
  ctrl.sendLine = line => lines.push(line);
  const cleanup = bindRemotePointer(video, {
    isCongested,
    send: event => ctrl.handleEvent(event, { x: -1920, y: 0, width: 1920, height: 1080 }),
    focus() {}, getMode: () => mode, resetMode: () => { mode = 0; },
  });
  t.after(cleanup);
  const fire = (type, x, y, id = 1, pointerType = 'touch') => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { pointerId: id, pointerType, clientX: x, clientY: y, button: 0 });
    video.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { fire, lines, video, win, cleanup };
}

test('phone tap sends one off-center click even if compatibility mouse events follow', t => {
  const { fire, lines } = setup(t);
  assert.ok(fire('pointerdown', 100, 125));
  fire('pointerup', 100, 125);
  fire('lostpointercapture', 100, 125);
  for (const kind of ['mousemove', 'mousedown', 'mouseup']) fire(kind, 180, 170);
  assert.deepEqual(lines, ['M -1440 270', 'D 0', 'U 0']);
});

test('double click targets the next tap and then restores left click', t => {
  const { fire, lines } = setup(t, 'double');
  fire('pointerdown', 260, 215);
  fire('pointerup', 260, 215);
  fire('pointerdown', 20, 80);
  fire('pointerup', 20, 80);
  assert.deepEqual(lines, ['M -480 810', 'D 0', 'U 0', 'M -480 810', 'D 0', 'U 0', 'M -1920 0', 'D 0', 'U 0']);
});

test('ignore black bars, cancelled taps and unready video, clamp edges to the selected display', t => {
  const { fire, lines, video } = setup(t, 2);
  fire('pointerdown', 160, 60);
  fire('pointerup', 160, 60);
  fire('pointerdown', 160, 180);
  fire('pointercancel', 160, 180);
  assert.deepEqual(lines, []);
  fire('pointerdown', 340, 260);
  fire('pointerup', 340, 260);
  assert.deepEqual(lines, ['M -1 1079', 'D 0', 'U 0']);
  video.videoWidth = 0;
  assert.equal(videoPoint(video, 100, 125), null);
});

test('two-finger scroll never clicks or jumps when one finger lifts', t => {
  const { fire, lines } = setup(t);
  fire('pointerdown', 100, 125);
  fire('pointerdown', 120, 125, 2);
  fire('pointermove', 120, 105, 2);
  fire('pointerup', 120, 105, 2);
  fire('pointermove', 100, 100);
  fire('pointerup', 100, 100);
  assert.deepEqual(lines, ['W -30']);
});

test('drag ends at the last pixel and capture loss, blur or cleanup releases held buttons', t => {
  const { fire, lines, win, cleanup } = setup(t);
  fire('pointerdown', 100, 125);
  fire('pointermove', 180, 170);
  fire('pointerup', 360, 300);
  assert.deepEqual(lines, ['M -1440 270', 'D 0', 'M -960 540', 'M -1 1079', 'U 0']);
  for (const finish of ['lostpointercapture', 'pointercancel', 'blur', 'cleanup']) {
    lines.length = 0;
    fire('pointerdown', 100, 125, 1, 'mouse');
    if (finish === 'blur') win.dispatchEvent(new Event('blur'));
    else if (finish === 'cleanup') cleanup();
    else fire(finish, 100, 125);
    fire('pointerup', 100, 125);
    assert.deepEqual(lines, ['M -1440 270', 'D 0', 'U 0']);
  }
});

test('a congested drag retains only the newest position and releases immediately', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let busy = true;
  const { fire, lines } = setup(t, 0, () => busy);
  fire('pointerdown', 100, 125);
  for (let x = 110; x <= 260; x++) fire('pointermove', x, 215);
  t.mock.timers.tick(32);
  assert.deepEqual(lines, ['M -1440 270', 'D 0']);
  busy = false;
  t.mock.timers.tick(16);
  assert.deepEqual(lines, ['M -1440 270', 'D 0', 'M -480 810']);
  busy = true;
  fire('pointermove', 180, 170);
  fire('pointerup', 100, 125);
  busy = false;
  t.mock.timers.tick(100);
  assert.deepEqual(lines.slice(3), ['M -1440 270', 'U 0']);
});

test('a cancelled gesture cannot send a delayed move after the next tap', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let busy = true;
  const { fire, lines } = setup(t, 0, () => busy);
  fire('pointerdown', 100, 125);
  fire('pointermove', 180, 170);
  fire('pointercancel', 180, 170);
  fire('pointerdown', 260, 215);
  fire('pointerup', 260, 215);
  busy = false;
  t.mock.timers.tick(100);
  assert.deepEqual(lines, ['M -1440 270', 'D 0', 'U 0', 'M -480 810', 'D 0', 'U 0']);
});

test('Windows ignores pointer input without a target or valid display bounds', () => {
  const ctrl = new InputController();
  const lines = [];
  ctrl.sendLine = line => lines.push(line);
  ctrl.handleEvent({ kind: 'mousedown', button: 0 }, { x: 0, y: 0, width: 1920, height: 1080 });
  ctrl.handleEvent({ kind: 'mousemove', nx: 0.2, ny: 0.8 }, null);
  assert.deepEqual(lines, []);
});
