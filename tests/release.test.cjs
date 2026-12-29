const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GITHUB_RELEASES_URL, selectReleaseManifest } = require('../src/data/downloads.js');
const { checkGitHubUpdate } = require('../src/lib/deviceIdentity.js');
const downloadsPlugin = require('../vite-plugin-downloads.js').default;

function release(version, ...names) {
  const tag = 'v' + version;
  return {
    tag_name: tag,
    assets: names.map(name => ({
      name,
      state: 'uploaded',
      size: 1024,
      browser_download_url: `${GITHUB_RELEASES_URL}/download/${tag}/${name}`,
    })),
  };
}

test('latest stable installer is selected per platform during a partial rollout', () => {
  const manifest = selectReleaseManifest([
    { ...release('2.0.0', 'VeloxDesk-2.0.0.apk'), prerelease: true },
    { ...release('2.1.0', 'VeloxDesk-2.1.0.ipa'), draft: true },
    release('1.9.0', 'VeloxDesk-1.9.0.apk', 'VeloxDesk-1.9.0.ipa'),
    release('1.10.0', 'VeloxDesk-Setup-1.10.0.exe', 'VeloxDesk-1.10.0-universal.dmg'),
  ]);
  assert.equal(manifest.version, '1.10.0');
  assert.equal(manifest.platforms.Windows.version, '1.10.0');
  assert.equal(manifest.platforms.macOS.version, '1.10.0');
  assert.equal(manifest.platforms.Android.version, '1.9.0');
  assert.equal(manifest.platforms.iOS.version, '1.9.0');
});

test('ignore renamed legacy debug APKs, debug, unsigned, mismatched and incomplete assets', () => {
  const stable = release('1.3.0', 'VeloxDesk-1.3.0-debug.apk', 'VeloxDesk-1.3.0-unsigned.apk',
    'VeloxDesk-1.4.0.apk', 'VeloxDesk-1.3.0.apk');
  stable.assets.at(-1).state = 'starter';
  const manifest = selectReleaseManifest([stable, release('1.2.0', 'VeloxDesk-1.2.0.apk')]);
  assert.equal(manifest.platforms.Android.available, false);
});

test('mobile update prompts require an actual installer for that platform', async (t) => {
  const releases = [release('1.5.0', 'VeloxDesk-Setup-1.5.0.exe'), release('1.4.0', 'VeloxDesk-1.4.0.apk')];
  t.mock.method(globalThis, 'fetch', async () => Response.json(releases));
  for (const platform of ['android', 'ios']) {
    const result = await checkGitHubUpdate('1.4.0', platform);
    assert.equal(result.status, 'not-available');
    assert.match(result.message, /installer.*1\.5\.0/);
    assert.ok(!result.downloadUrl);
  }
  const android = await checkGitHubUpdate('1.3.0', 'android');
  assert.equal(android.status, 'available');
  assert.equal(android.latestVersion, '1.4.0');
  assert.ok(android.downloadUrl.endsWith('/VeloxDesk-1.4.0.apk'));
  releases[0] = release('1.5.0', 'VeloxDesk-1.5.0.ipa');
  const ios = await checkGitHubUpdate('1.4.0', 'ios');
  assert.equal(ios.status, 'available');
  assert.ok(ios.downloadUrl.endsWith('/VeloxDesk-1.5.0.ipa'));
});

test('macOS updates offer only the newest ready DMG newer than the installed version', async (t) => {
  const releases = [release('1.5.0', 'VeloxDesk-Setup-1.5.0.exe')];
  t.mock.method(globalThis, 'fetch', async () => Response.json(releases));

  const missing = await checkGitHubUpdate('1.4.0', 'darwin');
  assert.equal(missing.status, 'not-available');
  assert.equal(missing.latestVersion, undefined);
  assert.match(missing.message, /macOS installer.*1\.5\.0/);
  assert.ok(!missing.downloadUrl);

  releases.push(release('1.4.0', 'VeloxDesk-1.4.0-universal.dmg'));
  const pending = await checkGitHubUpdate('1.4.0', 'darwin');
  assert.equal(pending.status, 'not-available');
  assert.equal(pending.latestVersion, '1.4.0');
  assert.ok(!pending.downloadUrl);
  const fallback = await checkGitHubUpdate('1.3.0', 'darwin');
  assert.equal(fallback.status, 'available');
  assert.equal(fallback.latestVersion, '1.4.0');
  assert.equal(fallback.downloadUrl, `${GITHUB_RELEASES_URL}/download/v1.4.0/VeloxDesk-1.4.0-universal.dmg`);

  releases[0] = release('1.5.0', 'VeloxDesk-1.5.0-universal.dmg');
  const ready = await checkGitHubUpdate('1.4.0', 'darwin');
  assert.equal(ready.status, 'available');
  assert.equal(ready.fileName, 'VeloxDesk-1.5.0-universal.dmg');
  assert.equal(ready.downloadUrl, `${GITHUB_RELEASES_URL}/download/v1.5.0/${ready.fileName}`);
});

test('failed release requests are not treated as a successful version check', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 403 }));
  assert.equal((await checkGitHubUpdate('1.3.0', 'android')).status, 'error');
});

test('local downloads retain the built version and never serve debug APKs', (t) => {
  const plugin = downloadsPlugin();
  let handle;
  plugin.configureServer({ middlewares: { use(handler) { handle = handler; } } });
  const apkDir = path.resolve('android/app/build/outputs/apk/release');
  let variantName = 'debug';
  t.mock.method(fs, 'readdirSync', (dir) => {
    const names = dir === apkDir ? ['app-release.apk', 'app-release-unsigned.apk'] : ['app-debug.apk'];
    return names.map(name => ({ name, isFile: () => true }));
  });
  t.mock.method(fs, 'readFileSync', (file) => file.endsWith('package.json')
    ? JSON.stringify({ version: '1.4.0' })
    : JSON.stringify({
        applicationId: 'com.veloxdesk.app',
        variantName,
        elements: [{ versionName: '1.3.0', outputFile: 'app-release.apk' }],
      }));
  t.mock.method(fs, 'statSync', () => ({ size: 10, mtimeMs: Date.now() }));
  function request(url, method = 'HEAD') {
    const response = { setHeader() {}, end(body) { this.body = body; } };
    handle({ url, method }, response);
    return response;
  }
  function android() {
    return JSON.parse(request('/downloads/manifest.json', 'GET').body).platforms.Android;
  }
  assert.equal(android().available, false);
  variantName = 'release';
  assert.equal(android().version, '1.3.0');
  assert.equal(request(android().url).statusCode, 200);
  assert.equal(request('/downloads/VeloxDesk-1.4.0.apk').statusCode, 404);
  assert.equal(request('/downloads/app-debug.apk').statusCode, 404);
});
