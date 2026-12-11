#!/usr/bin/env node
/**
 * Genera el icono de Perfil Studio.
 *
 *   node tools/make-icon.mjs
 *
 * Escribe build/icon.ico (16–256 px) y build/icon.png (512 px).
 * Solo se ejecuta al cambiar el dibujo; los archivos generados se guardan en el repo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(HERE, '..', 'build');

const SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#c9a4ff" />
      <stop offset="0.55" stop-color="#9a63ef" />
      <stop offset="1" stop-color="#5a2fa8" />
    </linearGradient>
    <radialGradient id="glow" cx="0.3" cy="0.2" r="0.8">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.35" />
      <stop offset="1" stop-color="#ffffff" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)" />
  <rect width="512" height="512" rx="112" fill="url(#glow)" />
  <path
    d="M196 146 L196 366 M196 166 L306 166 A62 62 0 0 1 306 290 L196 290"
    fill="none"
    stroke="#180a2b"
    stroke-width="46"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>
`;

const SIZES = [16, 24, 32, 48, 64, 128, 256];

fs.mkdirSync(OUT_DIR, { recursive: true });

const master = sharp(Buffer.from(SVG), { density: 384 });
const png = await master.png().toBuffer();

const entries = [];
for (const size of SIZES) {
  const buf = await sharp(png).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
  entries.push({ size, buf });
}

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(entries.length, 4);

let offset = 6 + entries.length * 16;
const dir = Buffer.alloc(entries.length * 16);
const blobs = [];

entries.forEach(({ size, buf }, index) => {
  const start = index * 16;
  dir.writeUInt8(size >= 256 ? 0 : size, start);
  dir.writeUInt8(size >= 256 ? 0 : size, start + 1);
  dir.writeUInt8(0, start + 2);
  dir.writeUInt8(0, start + 3);
  dir.writeUInt16LE(1, start + 4);
  dir.writeUInt16LE(32, start + 6);
  dir.writeUInt32LE(buf.length, start + 8);
  dir.writeUInt32LE(offset, start + 12);
  offset += buf.length;
  blobs.push(buf);
});

fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), Buffer.concat([header, dir, ...blobs]));
await sharp(png).resize(512, 512).png().toFile(path.join(OUT_DIR, 'icon.png'));

console.log(`Icono generado en ${OUT_DIR} (${SIZES.join(', ')} px)`);
