import fs from 'node:fs';
import path from 'node:path';

/**
 * Serves real installer files at /downloads/* from the local build output folders,
 * so the website can offer whatever installers have actually been built:
 *   GET /downloads/manifest.json  -> which platforms are available (+ size, file name)
 *   GET /downloads/<publicName>   -> streams the installer as an attachment
 *
 * Only files that match the whitelisted patterns below are ever served, so request
 * paths cannot be used to read arbitrary files from disk.
 */
const PLATFORM_SOURCES = {
  Windows: {
    dirs: ['release'],
    pattern: /^VeloxDesk[ -]Setup[ -].+\.exe$/i,
    exclude: /uninstaller/i,
    publicName: (v) => `VeloxDesk-Setup-${v}.exe`,
    mime: 'application/vnd.microsoft.portable-executable',
  },
  macOS: {
    dirs: ['release'],
    pattern: /^VeloxDesk-.+\.dmg$/i,
    publicName: (v) => `VeloxDesk-${v}.dmg`,
    mime: 'application/x-apple-diskimage',
  },
  Android: {
    dirs: [
      'android/app/build/outputs/apk/release',
      'android/app/build/outputs/apk/debug',
      'release',
    ],
    pattern: /\.apk$/i,
    // Unsigned release APKs cannot be installed on a phone, so never offer them.
    exclude: /unsigned/i,
    publicName: (v) => `VeloxDesk-${v}.apk`,
    mime: 'application/vnd.android.package-archive',
  },
  iOS: {
    dirs: ['release', 'ios/App/build'],
    pattern: /\.ipa$/i,
    publicName: (v) => `VeloxDesk-${v}.ipa`,
    mime: 'application/octet-stream',
  },
};

function readVersion(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function findArtifact(root, source) {
  let newest = null;
  for (const dir of source.dirs) {
    const absDir = path.join(root, dir);
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue; // folder not built yet
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!source.pattern.test(entry.name)) continue;
      if (source.exclude && source.exclude.test(entry.name)) continue;
      const absPath = path.join(absDir, entry.name);
      const stat = fs.statSync(absPath);
      if (!newest || stat.mtimeMs > newest.mtimeMs) {
        newest = { absPath, sourceName: entry.name, size: stat.size, mtimeMs: stat.mtimeMs };
      }
    }
  }
  return newest;
}

function buildManifest(root) {
  const version = readVersion(root);
  const platforms = {};
  for (const [platform, source] of Object.entries(PLATFORM_SOURCES)) {
    const artifact = findArtifact(root, source);
    const fileName = source.publicName(version);
    platforms[platform] = artifact
      ? {
          available: true,
          fileName,
          url: `/downloads/${encodeURIComponent(fileName)}`,
          sourceName: artifact.sourceName,
          size: artifact.size,
          updatedAt: new Date(artifact.mtimeMs).toISOString(),
        }
      : { available: false, fileName };
  }
  return { version, generatedAt: new Date().toISOString(), platforms };
}

function createMiddleware(getRoot) {
  return (req, res, next) => {
    const urlPath = (req.url || '').split('?')[0];
    if (!urlPath.startsWith('/downloads/')) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    const root = getRoot();

    if (urlPath === '/downloads/manifest.json') {
      const body = JSON.stringify(buildManifest(root));
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    let requested;
    try {
      requested = decodeURIComponent(urlPath.slice('/downloads/'.length));
    } catch {
      res.statusCode = 400;
      res.end('Bad request');
      return;
    }

    const version = readVersion(root);
    for (const source of Object.values(PLATFORM_SOURCES)) {
      if (source.publicName(version) !== requested) continue;
      const artifact = findArtifact(root, source);
      if (!artifact) break;

      res.statusCode = 200;
      res.setHeader('Content-Type', source.mime);
      res.setHeader('Content-Length', String(artifact.size));
      res.setHeader('Content-Disposition', `attachment; filename="${requested}"`);
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(artifact.absPath);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return;
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Installer not built yet');
  };
}

export default function downloadsPlugin() {
  let root = process.cwd();
  const middleware = createMiddleware(() => root);
  return {
    name: 'veloxdesk-downloads',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
