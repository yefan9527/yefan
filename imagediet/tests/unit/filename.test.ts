import { describe, expect, it } from 'vitest';
import {
  baseName,
  extensionFor,
  formatFromFilename,
  formatFromMime,
  mimeFor,
  outputFilename,
  resolveOutputFormat,
  uniqueNames,
} from '../../src/lib/filename';

describe('format ↔ mime ↔ extension mapping', () => {
  it('maps formats to MIME types and extensions', () => {
    expect(mimeFor('jpeg')).toBe('image/jpeg');
    expect(mimeFor('png')).toBe('image/png');
    expect(mimeFor('webp')).toBe('image/webp');
    expect(extensionFor('jpeg')).toBe('jpg');
    expect(extensionFor('png')).toBe('png');
    expect(extensionFor('webp')).toBe('webp');
  });

  it('parses MIME types', () => {
    expect(formatFromMime('image/jpeg')).toBe('jpeg');
    expect(formatFromMime('IMAGE/JPG')).toBe('jpeg');
    expect(formatFromMime('image/png; charset=binary')).toBe('png');
    expect(formatFromMime('image/webp')).toBe('webp');
    expect(formatFromMime('image/gif')).toBeNull();
    expect(formatFromMime('')).toBeNull();
    expect(formatFromMime(undefined)).toBeNull();
  });

  it('parses file extensions', () => {
    expect(formatFromFilename('a.JPG')).toBe('jpeg');
    expect(formatFromFilename('a.jpeg')).toBe('jpeg');
    expect(formatFromFilename('a.jfif')).toBe('jpeg');
    expect(formatFromFilename('a.png')).toBe('png');
    expect(formatFromFilename('a.webp')).toBe('webp');
    expect(formatFromFilename('a.gif')).toBeNull();
    expect(formatFromFilename('noext')).toBeNull();
  });

  it('resolves "original" to the input format', () => {
    expect(resolveOutputFormat('original', 'png')).toBe('png');
    expect(resolveOutputFormat('webp', 'png')).toBe('webp');
  });
});

describe('output file names', () => {
  it('replaces the extension', () => {
    expect(outputFilename('holiday.jpeg', 'webp')).toBe('holiday.webp');
    expect(outputFilename('photo.final.PNG', 'jpeg')).toBe('photo.final.jpg');
    expect(outputFilename('screenshot', 'png')).toBe('screenshot.png');
  });

  it('strips directories and unsafe characters', () => {
    expect(baseName('C:\\Users\\me\\pic.jpg')).toBe('pic');
    expect(baseName('a/b/c.png')).toBe('c');
    expect(baseName('what?:*.jpg')).toBe('what___');
  });

  it('keeps dotfiles and never returns an empty name', () => {
    expect(baseName('.hidden')).toBe('.hidden');
    expect(baseName('.png')).toBe('.png');
    expect(baseName('')).toBe('image');
    expect(outputFilename('   .jpg', 'png')).toBe('image.png');
  });

  it('makes duplicate names unique, case-insensitively', () => {
    expect(uniqueNames(['a.jpg', 'a.jpg', 'A.jpg', 'b.png', 'a (2).jpg'])).toEqual([
      'a.jpg',
      'a (2).jpg',
      'A (3).jpg',
      'b.png',
      'a (2) (2).jpg',
    ]);
    expect(uniqueNames(['noext', 'noext'])).toEqual(['noext', 'noext (2)']);
  });
});
