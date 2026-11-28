import { zipSync, type Zippable } from 'fflate';
import { uniqueNames } from './filename';

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  /** Optional modification time; defaults to now */
  mtime?: Date;
}

/**
 * Build a ZIP archive in memory. Images are already compressed, so entries are
 * STORED (level 0): deflating JPEG/WebP wastes CPU for ~0% gain.
 * Duplicate names are made unique ("a.jpg", "a (2).jpg").
 */
export function buildZip(entries: readonly ZipEntry[], folder = ''): Uint8Array {
  const names = uniqueNames(entries.map((e) => e.name));
  const prefix = folder ? `${folder.replace(/\/+$/, '')}/` : '';
  const files: Zippable = {};
  entries.forEach((entry, i) => {
    files[prefix + names[i]] = [entry.data, { level: 0, mtime: entry.mtime ?? new Date() }];
  });
  return zipSync(files);
}

export function zipFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `imagediet-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}.zip`;
}
