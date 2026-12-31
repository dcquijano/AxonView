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
  '../lib/i18n': require('../src/lib/i18n.js'),
  '../workspace.css': {},
};
runInNewContext(transformSync(source, { loader: 'jsx', format: 'cjs' }).code, {
  module: moduleUnderTest, require: name => imports[name],
});
const { DeviceStrip, UpdateNotice, WorkspaceHeader, WorkspaceSidebar } = moduleUnderTest.exports;
const render = (Control, props) => renderToStaticMarkup(React.createElement(Control, props));

test('first-run guide respects dismissal, can reopen, and only offers hosting on desktop', () => {
  const guideSource = readFileSync(require.resolve('../src/components/SetupGuide.jsx'), 'utf8');
  const guide = { exports: {} };
  let seen = null;
  const deps = {
    ...imports,
    '../data/previews': require('../src/data/previews.js'),
    './AppPreview': { PreviewImage: ({ id }) => React.createElement('span', null, id) },
    './SiteDialog': ({ children }) => children,
  };
  runInNewContext(transformSync(guideSource, { loader: 'jsx', format: 'cjs' }).code, {
    module: guide, require: name => deps[name], localStorage: { getItem: () => seen },
  });
  const Guide = guide.exports.default;
  assert.match(render(Guide, { host: true }), /Start guide/);
  seen = 'done';
  assert.equal(render(Guide, { host: true }), '');
  const desktop = render(Guide, { open: true, host: true });
  assert.match(desktop, /Share this PC/);
  assert.match(desktop, /Choose what to share/);
  const phone = render(Guide, { open: true, host: false, mobile: true });
  assert.doesNotMatch(phone, /Share this PC/);
  assert.match(phone, /Get the ID and PIN/);
  assert.match(render(WorkspaceHeader, { setupAvailable: true }), /Open setup guide/);
  assert.doesNotMatch(render(WorkspaceHeader, { setupAvailable: false }), /Open setup guide/);
});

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

test('phone update notices use the system installer or AltStore instead of a file download', () => {
  const update = { status: 'available', downloadUrl: 'https://example.com/app.ipa', fileName: 'app.ipa' };
  const ios = render(UpdateNotice, { update: { ...update, altStore: 'altstore-classic://install?url=test' } });
  assert.match(ios, /Update in AltStore Classic/);
  assert.doesNotMatch(ios, /Download IPA|example.com/);
  const android = render(UpdateNotice, { update: { ...update, apk: {}, ready: true } });
  assert.match(android, /Install update/);
  assert.doesNotMatch(android, /href=/);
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

test('workspace sidebar collapses cleanly and shows activity counts and host controls', () => {
  const expanded = render(WorkspaceSidebar, { collapsed: false, host: true, transfers: 3, unread: 1, setupAvailable: true });
  assert.match(expanded, /data-collapsed="false"/);
  assert.match(expanded, /Screen sharing/);
  assert.match(expanded, /Saved computers/);
  assert.match(expanded, /Session settings/);
  assert.match(expanded, /File transfer.*>3</);
  assert.match(expanded, /Chat.*>1</);
  assert.match(expanded, /Collapse sidebar/);
  const collapsed = render(WorkspaceSidebar, { collapsed: true, host: false, setupAvailable: false });
  assert.match(collapsed, /data-collapsed="true"/);
  assert.doesNotMatch(collapsed, /Screen sharing|Setup guide/);
  assert.match(collapsed, /Expand sidebar/);
});
