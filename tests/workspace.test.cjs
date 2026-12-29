const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { transformSync } = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// Render the initial workspace without an Electron bridge or network calls.
const source = readFileSync(require.resolve('../src/components/WorkspaceControls.jsx'), 'utf8');
const moduleUnderTest = { exports: {} };
const imports = {
  react: React,
  'lucide-react': require('lucide-react'),
  '../data/downloads': { APP_VERSION: '1.0.0' },
  './Navbar': { ThemePicker: () => null },
  './SessionTools': { ToolModal: () => null },
  './LanPairing': () => null,
  '../workspace.css': {},
};
runInNewContext(transformSync(source, { loader: 'jsx', format: 'cjs' }).code, {
  module: moduleUnderTest, require: name => imports[name],
});
const { DeviceStrip, UpdateNotice, WorkspaceHeader } = moduleUnderTest.exports;
const render = (Control, props) => renderToStaticMarkup(React.createElement(Control, props));

test('the initial device strip can copy the PIN without exposing it in the markup', () => {
  const html = render(DeviceStrip, {
    deviceId: '123 456 789', status: 'online',
    info: { hostname: 'Studio', pin: '860391', primaryIp: '192.168.0.48', port: 47890, serverRunning: true },
  });
  assert.match(html, /123 456 789/);
  assert.match(html, /192\.168\.0\.48/);
  assert.match(html, /aria-label="Show session PIN"/);
  assert.match(html, /aria-label="Copy session PIN"/);
  assert.doesNotMatch(html, /860391/);
});

test('the app toolbar exposes activity counts and omits website navigation', () => {
  const html = render(WorkspaceHeader, { native: true, transfers: 4, unread: 2 });
  assert.match(html, /File transfer<span[^>]*>4</);
  assert.match(html, /Chat<span[^>]*>2</);
  assert.match(html, /History/);
  assert.doesNotMatch(html, /Product Overview|Installer/);
});

test('manual Mac updates link to the DMG, Windows updates keep the native action', () => {
  const update = { status: 'available', version: '1.0.0', latestVersion: '1.2.0' };
  const fileName = 'VeloxDesk-1.2.0-universal.dmg';
  const downloadUrl = 'https://github.com/dcquijano/VeloxDesk/releases/download/v1.2.0/' + fileName;
  const mac = render(UpdateNotice, { update: { ...update, fileName, downloadUrl } });
  assert.ok(mac.includes('href="' + downloadUrl + '"'));
  assert.match(mac, /Download DMG/);
  const windows = render(UpdateNotice, { update });
  assert.match(windows, /Download update/);
  assert.doesNotMatch(windows, /href=/);
});
