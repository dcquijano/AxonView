// Run with the project's Electron binary after updating guide screenshots.
// Commit the previews so website builds don't require a desktop runtime.
const { app, nativeImage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', 'public', 'images', 'guides');
const output = path.join(root, 'thumbs');

try {
  fs.mkdirSync(output, { recursive: true });
  for (const file of fs.readdirSync(root).filter(name => name.endsWith('.png'))) {
    const source = nativeImage.createFromPath(path.join(root, file));
    if (source.isEmpty()) throw new Error('Cannot read ' + file);
    // Keep the full dimensions for guide crops. Zoom uses the original PNG.
    if (file === 'desktop-dark.png') {
      fs.writeFileSync(path.join(output, 'overview.jpg'), source.toJPEG(88));
    }
    const thumb = source.resize({ width: 184, quality: 'best' });
    fs.writeFileSync(path.join(output, path.basename(file, '.png') + '.jpg'), thumb.toJPEG(82));
  }
  app.exit(0);
} catch (error) {
  console.error(error);
  app.exit(1);
}
