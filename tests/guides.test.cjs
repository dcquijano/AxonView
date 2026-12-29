const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PREVIEWS, DEVICE_PREVIEWS, GUIDE_VIEWS, previewUrl, thumbnailUrl } = require('../src/data/previews.js');
const { USE_CASES } = require('../src/data/useCases.js');

function dimensions(id) {
  const data = fs.readFileSync(path.join(__dirname, '../public', previewUrl(id)));
  assert.equal(data.toString('ascii', 1, 4), 'PNG', id);
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

test('each gallery control has a distinct screenshot in the correct orientation', () => {
  const ids = [...DEVICE_PREVIEWS.Desktop, ...DEVICE_PREVIEWS.Phone];
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.sort(), Object.keys(PREVIEWS).sort());
  for (const id of ids) {
    assert.ok(PREVIEWS[id].alt);
    const [width, height] = dimensions(id);
    assert.equal(height > width, DEVICE_PREVIEWS.Phone.includes(id), id);
  }
});

test('gallery thumbnails are separate small JPEGs for every preview', () => {
  for (const id of Object.keys(PREVIEWS)) {
    const data = fs.readFileSync(path.join(__dirname, '../public', thumbnailUrl(id)));
    assert.equal(data.readUInt16BE(0), 0xffd8, id);
    assert.ok(data.length < 24000, id);
  }
});

test('every guide step points to a real screenshot and keeps its highlight inside the close-up', () => {
  for (const guide of USE_CASES) {
    assert.ok(guide.steps.length > 1, guide.label);
    for (const { view, title, body } of guide.steps) {
      assert.ok(title && body && GUIDE_VIEWS[view], guide.label);
      const { id, rect, highlight } = GUIDE_VIEWS[view];
      assert.ok(PREVIEWS[id], view);
      if (!rect) continue;
      const [width, height] = dimensions(id);
      assert.equal(width, 1340);
      const [left, top, w, h] = rect;
      assert.ok(left >= 0 && top >= 0 && w > 0 && h > 0 && left + w <= width && top + h <= height, view);
      if (highlight) {
        const [x, y, a, b] = highlight;
        assert.ok(x >= left && y >= top && x + a <= left + w && y + b <= top + h, view);
      }
    }
  }
});
