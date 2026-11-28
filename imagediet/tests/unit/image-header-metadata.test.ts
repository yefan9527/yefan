import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { isSupportedFormat, readDimensions, sniffFormat } from '../../src/lib/imageHeader';
import { hasExif, hasPrivateMetadata, scanMetadata, tiffHasGps } from '../../src/lib/metadata';

const fixture = (name: string) => new Uint8Array(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', name)));

describe('sniffFormat', () => {
  it('detects the supported formats from magic bytes', () => {
    expect(sniffFormat(fixture('photo-exif.jpg'))).toBe('jpeg');
    expect(sniffFormat(fixture('graphic.png'))).toBe('png');
    expect(sniffFormat(fixture('photo.webp'))).toBe('webp');
  });

  it('recognises other formats as unsupported and text as unknown', () => {
    expect(sniffFormat(new TextEncoder().encode('GIF89a......'))).toBe('gif');
    expect(sniffFormat(new TextEncoder().encode('<svg xmlns="x"></svg>'))).toBe('svg');
    expect(sniffFormat(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]))).toBe('heic');
    expect(sniffFormat(fixture('notes.txt.jpg'))).toBeNull();
    expect(sniffFormat(new Uint8Array())).toBeNull();
    expect(isSupportedFormat('gif')).toBe(false);
    expect(isSupportedFormat('webp')).toBe(true);
  });
});

describe('readDimensions', () => {
  it('reads JPEG dimensions past a large EXIF segment', () => {
    expect(readDimensions(fixture('photo-exif.jpg'), 'jpeg')).toEqual({ width: 1200, height: 800 });
  });

  it('reads PNG dimensions from IHDR, including absurd ones (for the memory guard)', () => {
    expect(readDimensions(fixture('graphic.png'), 'png')).toEqual({ width: 640, height: 480 });
    expect(readDimensions(fixture('huge.png'), 'png')).toEqual({ width: 20000, height: 20000 });
  });

  it('reads lossy (VP8), lossless (VP8L) and extended (VP8X) WebP', async () => {
    expect(readDimensions(fixture('photo.webp'), 'webp')).toEqual({ width: 900, height: 600 });
    const lossless = new Uint8Array(
      await sharp({ create: { width: 37, height: 21, channels: 3, background: '#336699' } }).webp({ lossless: true }).toBuffer(),
    );
    expect(readDimensions(lossless, 'webp')).toEqual({ width: 37, height: 21 });
    const alpha = new Uint8Array(
      await sharp({ create: { width: 50, height: 40, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } })
        .webp({ quality: 80 })
        .toBuffer(),
    );
    expect(readDimensions(alpha, 'webp')).toEqual({ width: 50, height: 40 });
  });

  it('returns null for damaged headers', () => {
    expect(readDimensions(fixture('corrupt.jpg'), 'jpeg')).toBeNull();
    expect(readDimensions(fixture('photo-exif.jpg').subarray(0, 200), 'jpeg')).toBeNull();
    expect(readDimensions(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'png')).toBeNull();
  });
});

describe('EXIF / metadata detection', () => {
  it('finds EXIF and the GPS IFD in the JPEG fixture', () => {
    const r = scanMetadata(fixture('photo-exif.jpg'));
    expect(r.exif).toBe(true);
    expect(r.gps).toBe(true);
    expect(hasExif(fixture('photo-exif.jpg'))).toBe(true);
    expect(hasPrivateMetadata(r)).toBe(true);
  });

  it('reports no EXIF for clean images', () => {
    expect(hasExif(fixture('graphic.png'))).toBe(false);
    expect(hasExif(fixture('photo.webp'))).toBe(false);
  });

  it('detects EXIF written by sharp into JPEG, PNG and WebP containers', async () => {
    const base = sharp({ create: { width: 16, height: 16, channels: 3, background: '#808080' } }).withExif({
      IFD0: { Make: 'UnitTest', Model: 'Vitest' },
    });
    for (const fmt of ['jpeg', 'png', 'webp'] as const) {
      const buf = new Uint8Array(await base.clone().toFormat(fmt).toBuffer());
      expect(hasExif(buf), fmt).toBe(true);
    }
  });

  it('detects XMP and ICC profiles', async () => {
    const withIcc = new Uint8Array(
      await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ff0000' } })
        .withIccProfile('p3')
        .jpeg()
        .toBuffer(),
    );
    expect(scanMetadata(withIcc).icc).toBe(true);
    const xmp = new Uint8Array(
      await sharp({ create: { width: 8, height: 8, channels: 3, background: '#00ff00' } })
        .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>')
        .jpeg()
        .toBuffer(),
    );
    expect(scanMetadata(xmp).xmp).toBe(true);
  });

  it('stops scanning at the image data and is safe on garbage', () => {
    expect(scanMetadata(fixture('corrupt.jpg')).exif).toBe(false);
    expect(scanMetadata(new Uint8Array([1, 2, 3])).exif).toBe(false);
  });

  it('tiffHasGps parses both byte orders', () => {
    // Big-endian TIFF with one IFD0 entry: tag 0x8825
    const be = new Uint8Array([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0]);
    expect(tiffHasGps(be)).toBe(true);
    const le = new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x0f, 0x01, 2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(tiffHasGps(le)).toBe(false);
    expect(tiffHasGps(new Uint8Array([1, 2]))).toBe(false);
  });
});
