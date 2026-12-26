// Gera os ícones do Banana Ani (SVG em resources/icon.svg -> PNG -> ICO multi-resolução).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const buildDir = path.join(root, 'build');
const resDir = path.join(root, 'resources');
fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(resDir, { recursive: true });

const svgPath = path.join(resDir, 'icon.svg');
const svgBuf = fs.readFileSync(svgPath);
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = [];
for (const size of sizes) {
  const png = await sharp(svgBuf, { density: Math.max(96, Math.ceil((size / 512) * 300)) })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  pngs.push(png);
}
const ico = await pngToIco(pngs);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico);
await sharp(svgBuf, { density: 300 }).resize(512, 512).png().toFile(path.join(buildDir, 'icon.png'));
await sharp(svgBuf, { density: 300 }).resize(256, 256).png().toFile(path.join(resDir, 'icon.png'));
await sharp(svgBuf, { density: 300 }).resize(512, 512).png().toFile(path.join(buildDir, 'icon-512.png'));
await sharp(svgBuf, { density: 300 }).resize(64, 64).png().toFile(path.join(resDir, 'icon-64.png'));
console.log('Ícones do Banana Ani gerados em build/ e resources/.');
