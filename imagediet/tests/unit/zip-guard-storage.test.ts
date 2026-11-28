import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildZip, zipFilename } from '../../src/lib/zip';
import { checkFileSize, checkInputDimensions, checkOutputDimensions, LIMITS } from '../../src/lib/guard';
import { sanitizeSettings } from '../../src/lib/storage';
import { DEFAULT_SETTINGS } from '../../src/lib/types';

describe('buildZip', () => {
  it('produces a valid archive whose entries round-trip byte-for-byte', () => {
    const a = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 0xff, 0xd9]);
    const b = new TextEncoder().encode('RIFF....WEBP');
    const zip = buildZip([
      { name: 'one.jpg', data: a },
      { name: 'two.webp', data: b },
    ]);
    expect(zip[0]).toBe(0x50); // "PK"
    expect(zip[1]).toBe(0x4b);
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(['one.jpg', 'two.webp']);
    expect(Array.from(files['one.jpg'])).toEqual(Array.from(a));
    expect(strFromU8(files['two.webp'])).toBe('RIFF....WEBP');
  });

  it('deduplicates names and supports a folder prefix', () => {
    const d = new Uint8Array([1]);
    const files = unzipSync(
      buildZip(
        [
          { name: 'x.png', data: d },
          { name: 'x.png', data: d },
          { name: 'X.png', data: d },
        ],
        'imagediet/',
      ),
    );
    expect(Object.keys(files).sort()).toEqual(['imagediet/X (3).png', 'imagediet/x (2).png', 'imagediet/x.png']);
  });

  it('stores entries without recompression (method 0)', () => {
    const zip = buildZip([{ name: 'a.bin', data: new Uint8Array(1000) }]);
    // local file header: compression method is a little-endian u16 at offset 8
    expect(zip[8] | (zip[9] << 8)).toBe(0);
    expect(zip.length).toBeGreaterThan(1000);
  });

  it('builds a dated archive name', () => {
    expect(zipFilename(new Date(2026, 10, 28, 9, 5, 7))).toBe('imagediet-20261128-090507.zip');
  });
});

describe('memory guards', () => {
  it('rejects empty and oversized files', () => {
    expect(checkFileSize(0)).toMatch(/empty/);
    expect(checkFileSize(LIMITS.maxFileBytes + 1)).toMatch(/too large/);
    expect(checkFileSize(5_000_000)).toBeNull();
  });

  it('rejects decodes above the pixel budget', () => {
    expect(checkInputDimensions({ width: 20000, height: 20000 })).toMatch(/400\.0 MP/);
    expect(checkInputDimensions({ width: 8000, height: 8000 })).toBeNull();
  });

  it('enforces encoder dimension limits', () => {
    expect(checkOutputDimensions({ width: 20000, height: 100 }, 'webp')).toMatch(/16383/);
    expect(checkOutputDimensions({ width: 20000, height: 100 }, 'jpeg')).toBeNull();
    expect(checkOutputDimensions({ width: 8000, height: 8000 }, 'png')).toMatch(/limit is 40 MP/);
  });
});

describe('sanitizeSettings', () => {
  it('falls back to defaults for garbage', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings({ format: 'gif', quality: 'high' })).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps and normalises values', () => {
    expect(
      sanitizeSettings({
        format: 'webp',
        quality: 250,
        resize: { mode: 'fit', maxWidth: 1919.6, maxHeight: -3 },
        keepOriginalIfLarger: true,
      }),
    ).toEqual({
      format: 'webp',
      quality: 100,
      resize: { mode: 'fit', maxWidth: 1920, maxHeight: null },
      keepOriginalIfLarger: true,
    });
    expect(sanitizeSettings({ resize: { mode: 'percent', percent: 0 } }).resize).toEqual({ mode: 'percent', percent: 1 });
  });
});
