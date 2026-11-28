/**
 * Metadata detection for JPEG / PNG / WebP containers.
 * Used to (a) show the user that EXIF/GPS was present and is now gone and
 * (b) verify in tests that encoded output carries no EXIF.
 */
import { sniffFormat } from './imageHeader';

export interface MetadataReport {
  exif: boolean;
  gps: boolean;
  xmp: boolean;
  icc: boolean;
  /** Free-form text chunks (PNG tEXt/iTXt/zTXt, JPEG COM) */
  comments: boolean;
}

const EMPTY: MetadataReport = { exif: false, gps: false, xmp: false, icc: false, comments: false };

function ascii(b: Uint8Array, o: number, n: number): string {
  if (o < 0 || o + n > b.length) return '';
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]);
  return s;
}

/** Does this TIFF/EXIF blob contain a GPS IFD pointer (tag 0x8825) in IFD0? */
export function tiffHasGps(tiff: Uint8Array): boolean {
  if (tiff.length < 8) return false;
  const order = ascii(tiff, 0, 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return false;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const ifd0 = view.getUint32(4, le);
  if (ifd0 + 2 > tiff.length) return false;
  const count = view.getUint16(ifd0, le);
  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (entry + 12 > tiff.length) return false;
    if (view.getUint16(entry, le) === 0x8825) return true;
  }
  return false;
}

function scanJpeg(b: Uint8Array): MetadataReport {
  const r = { ...EMPTY };
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) break;
    const marker = b[o + 1];
    if (marker === 0xff) {
      o++;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      o += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // image data starts: no more metadata
    const len = (b[o + 2] << 8) | b[o + 3];
    if (len < 2) break;
    const start = o + 4;
    if (marker === 0xe1) {
      if (ascii(b, start, 6) === 'Exif\u0000\u0000') {
        r.exif = true;
        if (tiffHasGps(b.subarray(start + 6, Math.min(b.length, o + 2 + len)))) r.gps = true;
      } else if (ascii(b, start, 28) === 'http://ns.adobe.com/xap/1.0/') {
        r.xmp = true;
      }
    } else if (marker === 0xe2 && ascii(b, start, 12) === 'ICC_PROFILE\u0000') {
      r.icc = true;
    } else if (marker === 0xfe) {
      r.comments = true;
    }
    o += 2 + len;
  }
  return r;
}

function scanPng(b: Uint8Array): MetadataReport {
  const r = { ...EMPTY };
  let o = 8;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (o + 8 <= b.length) {
    const len = view.getUint32(o);
    const type = ascii(b, o + 4, 4);
    const data = o + 8;
    if (data + len > b.length) break;
    if (type === 'eXIf') {
      r.exif = true;
      if (tiffHasGps(b.subarray(data, data + len))) r.gps = true;
    } else if (type === 'iCCP') {
      r.icc = true;
    } else if (type === 'iTXt' || type === 'tEXt' || type === 'zTXt') {
      const keyword = ascii(b, data, Math.min(len, 80)).split('\u0000')[0];
      if (keyword === 'XML:com.adobe.xmp') r.xmp = true;
      else if (/^Raw profile type (exif|APP1)$/i.test(keyword)) r.exif = true;
      else r.comments = true;
    } else if (type === 'IEND') {
      break;
    }
    o = data + len + 4; // + CRC
  }
  return r;
}

function scanWebp(b: Uint8Array): MetadataReport {
  const r = { ...EMPTY };
  let o = 12;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (o + 8 <= b.length) {
    const type = ascii(b, o, 4);
    const len = view.getUint32(o + 4, true);
    const data = o + 8;
    if (type === 'EXIF') {
      r.exif = true;
      let tiff = b.subarray(data, Math.min(b.length, data + len));
      // Some writers keep the JPEG-style "Exif\0\0" prefix
      if (ascii(tiff, 0, 6) === 'Exif\u0000\u0000') tiff = tiff.subarray(6);
      if (tiffHasGps(tiff)) r.gps = true;
    } else if (type === 'XMP ') {
      r.xmp = true;
    } else if (type === 'ICCP') {
      r.icc = true;
    }
    o = data + len + (len & 1); // chunks are padded to even sizes
  }
  return r;
}

export function scanMetadata(bytes: Uint8Array): MetadataReport {
  switch (sniffFormat(bytes)) {
    case 'jpeg':
      return scanJpeg(bytes);
    case 'png':
      return scanPng(bytes);
    case 'webp':
      return scanWebp(bytes);
    default:
      return { ...EMPTY };
  }
}

export function hasExif(bytes: Uint8Array): boolean {
  return scanMetadata(bytes).exif;
}

/** True if any privacy-relevant metadata (EXIF, GPS, XMP, comments) is present. */
export function hasPrivateMetadata(r: MetadataReport): boolean {
  return r.exif || r.gps || r.xmp || r.comments;
}
