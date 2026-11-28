#!/usr/bin/env node
/**
 * Generates the small, deterministic test images in tests/fixtures/.
 * Run with `npm run fixtures`. Requires the `sharp` devDependency.
 *
 *  photo-exif.jpg    1200×800 photo-like JPEG (q95) with a real EXIF APP1
 *                    segment containing Make/Model and a GPS IFD
 *  graphic.png       640×480 flat-colour RGBA graphic saved with fast (level 1) zlib
 *  photo.webp        900×600 lossy WebP (q92)
 *  tiny.webp         64×64 WebP at q20 — re-encoding to PNG makes it *bigger*
 *  corrupt.jpg       JPEG SOI marker followed by garbage (header unreadable)
 *  broken-data.png   valid PNG signature + IHDR, then a damaged IDAT (decode fails)
 *  huge.png          valid PNG header that claims 20000×20000 px (memory guard)
 *  notes.txt.jpg     a text file with an image extension
 */
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests', 'fixtures');
mkdirSync(out, { recursive: true });

// Deterministic PRNG so fixtures are reproducible
let seed = 0x1234abcd;
const rand = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return ((seed >>> 0) % 10000) / 10000;
};

/** A photo-like raw RGB buffer: smooth gradients, soft shapes, and mild noise. */
function photoPixels(w, h) {
  const buf = Buffer.alloc(w * h * 3);
  const blobs = Array.from({ length: 7 }, () => ({
    x: rand() * w,
    y: rand() * h,
    r: 80 + rand() * 260,
    c: [rand() * 255, rand() * 255, rand() * 255],
  }));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 40 + (180 * y) / h;
      let g = 90 + (120 * x) / w;
      let b = 160 - (100 * y) / h;
      for (const bl of blobs) {
        const d = Math.hypot(x - bl.x, y - bl.y);
        const k = Math.max(0, 1 - d / bl.r) ** 2;
        r += (bl.c[0] - r) * k;
        g += (bl.c[1] - g) * k;
        b += (bl.c[2] - b) * k;
      }
      const n = (rand() - 0.5) * 18;
      const i = (y * w + x) * 3;
      buf[i] = Math.max(0, Math.min(255, r + n));
      buf[i + 1] = Math.max(0, Math.min(255, g + n));
      buf[i + 2] = Math.max(0, Math.min(255, b + n));
    }
  }
  return buf;
}

/** Build a little-endian TIFF/EXIF block: IFD0 {Make, Model, GPSInfo} + GPS IFD. */
function buildExif() {
  const make = Buffer.from('ImageDiet TestCam\0', 'latin1');
  const model = Buffer.from('Fixture-1\0', 'latin1');
  const tiff = Buffer.alloc(256);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4); // IFD0 offset
  const ifd0 = 8;
  const n0 = 3;
  const dataStart = ifd0 + 2 + n0 * 12 + 4; // 50
  const makeOff = dataStart;
  const modelOff = makeOff + make.length;
  let gpsOff = modelOff + model.length;
  if (gpsOff % 2) gpsOff++;
  tiff.writeUInt16LE(n0, ifd0);
  const entry = (at, tag, type, count, value) => {
    tiff.writeUInt16LE(tag, at);
    tiff.writeUInt16LE(type, at + 2);
    tiff.writeUInt32LE(count, at + 4);
    tiff.writeUInt32LE(value, at + 8);
  };
  entry(ifd0 + 2, 0x010f, 2, make.length, makeOff); // Make
  entry(ifd0 + 14, 0x0110, 2, model.length, modelOff); // Model
  entry(ifd0 + 26, 0x8825, 4, 1, gpsOff); // GPSInfo IFD pointer
  tiff.writeUInt32LE(0, ifd0 + 38); // no IFD1
  make.copy(tiff, makeOff);
  model.copy(tiff, modelOff);

  // GPS IFD: LatitudeRef 'N', Latitude 31/1 13/1 5/1, LongitudeRef 'E', Longitude 121/1 28/1 0/1
  const nG = 4;
  const gData = gpsOff + 2 + nG * 12 + 4;
  const latOff = gData;
  const lonOff = gData + 24;
  tiff.writeUInt16LE(nG, gpsOff);
  const inlineAscii = (at, tag, ch) => {
    tiff.writeUInt16LE(tag, at);
    tiff.writeUInt16LE(2, at + 2);
    tiff.writeUInt32LE(2, at + 4);
    tiff.write(`${ch}\0\0\0`, at + 8, 'latin1');
  };
  inlineAscii(gpsOff + 2, 0x0001, 'N');
  entry(gpsOff + 14, 0x0002, 5, 3, latOff);
  inlineAscii(gpsOff + 26, 0x0003, 'E');
  entry(gpsOff + 38, 0x0004, 5, 3, lonOff);
  tiff.writeUInt32LE(0, gpsOff + 50);
  [31, 13, 5].forEach((v, i) => {
    tiff.writeUInt32LE(v, latOff + i * 8);
    tiff.writeUInt32LE(1, latOff + i * 8 + 4);
  });
  [121, 28, 0].forEach((v, i) => {
    tiff.writeUInt32LE(v, lonOff + i * 8);
    tiff.writeUInt32LE(1, lonOff + i * 8 + 4);
  });
  return tiff.subarray(0, lonOff + 24);
}

function insertExif(jpeg) {
  const tiff = buildExif();
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const seg = Buffer.alloc(4);
  seg.writeUInt16BE(0xffe1, 0);
  seg.writeUInt16BE(payload.length + 2, 2);
  // Insert right after SOI (FFD8)
  return Buffer.concat([jpeg.subarray(0, 2), seg, payload, jpeg.subarray(2)]);
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

function ihdr(w, h) {
  const d = Buffer.alloc(13);
  d.writeUInt32BE(w, 0);
  d.writeUInt32BE(h, 4);
  d[8] = 8; // bit depth
  d[9] = 6; // RGBA
  return d;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function main() {
  // 1. Photo JPEG with EXIF + GPS
  const pw = 1200;
  const ph = 800;
  const jpeg = await sharp(photoPixels(pw, ph), { raw: { width: pw, height: ph, channels: 3 } })
    .jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: false })
    .toBuffer();
  const withExif = insertExif(jpeg);
  writeFileSync(join(out, 'photo-exif.jpg'), withExif);
  const meta = await sharp(withExif).metadata();
  if (!meta.exif) throw new Error('sharp did not see the EXIF block we wrote');

  // 2. Flat graphic PNG (uncompressed so OxiPNG has real work to do)
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 800 600">
    <rect width="800" height="600" fill="#f4efe6"/>
    <rect x="60" y="60" width="300" height="220" rx="24" fill="#ff5a36"/>
    <circle cx="560" cy="200" r="130" fill="#2b6cb0"/>
    <polygon points="120,540 320,320 520,540" fill="#38a169"/>
    <rect x="560" y="380" width="180" height="160" fill="#1a202c" opacity="0.6"/>
    <circle cx="700" cy="80" r="50" fill="#ffb547" opacity="0.5"/>
    <text x="400" y="580" font-size="28" font-family="sans-serif" text-anchor="middle" fill="#1a202c">ImageDiet fixture</text>
  </svg>`);
  const png = await sharp(svg).ensureAlpha().png({ compressionLevel: 1, adaptiveFiltering: false, palette: false }).toBuffer();
  writeFileSync(join(out, 'graphic.png'), png);

  // 3. Lossy WebP photo
  const ww = 900;
  const wh = 600;
  const webp = await sharp(photoPixels(ww, wh), { raw: { width: ww, height: wh, channels: 3 } })
    .webp({ quality: 92 })
    .toBuffer();
  writeFileSync(join(out, 'photo.webp'), webp);

  // 4. Tiny, heavily compressed WebP (re-encoding to PNG will grow it)
  const tiny = await sharp(photoPixels(64, 64), { raw: { width: 64, height: 64, channels: 3 } })
    .webp({ quality: 20 })
    .toBuffer();
  writeFileSync(join(out, 'tiny.webp'), tiny);

  // 5. Corrupt JPEG: SOI then noise, no frame header
  const noise = Buffer.alloc(2048);
  for (let i = 0; i < noise.length; i++) noise[i] = Math.floor(rand() * 256);
  noise[0] = 0x12; // make sure it does not look like a marker
  writeFileSync(join(out, 'corrupt.jpg'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]), noise]));

  // 6. PNG with a valid header but damaged pixel data
  const brokenIdat = Buffer.from(deflateSync(Buffer.alloc(64 * (64 * 4 + 1)))).subarray(0, 40);
  for (let i = 10; i < brokenIdat.length; i++) brokenIdat[i] ^= 0xa5;
  writeFileSync(
    join(out, 'broken-data.png'),
    Buffer.concat([PNG_SIG, pngChunk('IHDR', ihdr(64, 64)), pngChunk('IDAT', brokenIdat), pngChunk('IEND', Buffer.alloc(0))]),
  );

  // 7. PNG header claiming 20000×20000 (400 MP) — must be rejected before decoding
  writeFileSync(
    join(out, 'huge.png'),
    Buffer.concat([
      PNG_SIG,
      pngChunk('IHDR', ihdr(20000, 20000)),
      pngChunk('IDAT', deflateSync(Buffer.alloc(1024))),
      pngChunk('IEND', Buffer.alloc(0)),
    ]),
  );

  // 8. Not an image at all
  writeFileSync(join(out, 'notes.txt.jpg'), 'This is a plain text file pretending to be a JPEG.\n');

  console.log('Fixtures written to', out);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
