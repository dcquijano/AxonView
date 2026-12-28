const test = require('node:test');
const assert = require('node:assert/strict');
const { InputController, EXTENDED_CODES } = require('../electron/inputController.cjs');

test('InputController sends extended key flags, horizontal/clamped scroll, and releases stuck state', () => {
  const lines = [];
  const ctrl = new InputController();
  ctrl.sendLine = (line) => lines.push(line);

  assert.ok(EXTENDED_CODES.has('ArrowRight'));
  assert.ok(EXTENDED_CODES.has('MetaLeft'));

  // Modifier + extended key down
  ctrl.handleEvent({ kind: 'keydown', code: 'ControlLeft', keyCode: 17 });
  ctrl.handleEvent({ kind: 'keydown', code: 'ArrowRight', keyCode: 39 });
  ctrl.handleEvent({ kind: 'mousedown', nx: 0.5, ny: 0.5, button: 0 }, { x: 0, y: 0, width: 1920, height: 1080 });
  ctrl.handleEvent({ kind: 'wheel', deltaY: 2000, deltaX: -2000 });

  assert.equal(lines[0], 'K 17 1 0');
  assert.equal(lines[1], 'K 39 1 1');
  assert.equal(lines[2], 'M 960 540');
  assert.equal(lines[3], 'D 0');
  assert.equal(lines[4], 'W -600');
  assert.equal(lines[5], 'H -600');

  // releaseAll should release both held keys (with extended flag) and the mouse button
  lines.length = 0;
  ctrl.handleEvent({ kind: 'release-all' });
  assert.deepEqual(lines, ['K 17 0 0', 'K 39 0 1', 'U 0']);

  // Calling again does not emit duplicates
  lines.length = 0;
  ctrl.releaseAll();
  assert.deepEqual(lines, []);
});
