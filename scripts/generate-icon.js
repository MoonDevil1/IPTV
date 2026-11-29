const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const toIco = require('to-ico');

(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '../public/logo.svg'));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = await Promise.all(sizes.map(size => sharp(svg).resize(size, size).png().toBuffer()));
  const ico = await toIco(pngs);
  const out = path.join(__dirname, '../build');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'icon.ico'), ico);
})().catch(error => {
  console.error('Could not generate Windows application icon:', error);
  process.exit(1);
});
