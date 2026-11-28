/**
 * Encoding detection and decoding, built only on the WHATWG `TextDecoder`
 * (available in every modern browser, in Web Workers and in Node >= 18 with full ICU).
 *
 * Detection order:
 *   1. Byte order mark (UTF-8, UTF-16 LE, UTF-16 BE).
 *   2. BOM-less UTF-16 (many NUL bytes on odd/even positions).
 *   3. Strict UTF-8 validation of a sample.
 *   4. GB18030 (superset of GBK/GB2312) vs Windows-1252 heuristic.
 */

export type EncodingId = 'utf-8' | 'utf-16le' | 'utf-16be' | 'gb18030' | 'gbk' | 'big5' | 'shift_jis' | 'euc-kr' | 'windows-1252';

export const SUPPORTED_ENCODINGS: { id: EncodingId; label: string }[] = [
  { id: 'utf-8', label: 'UTF-8' },
  { id: 'utf-16le', label: 'UTF-16 LE' },
  { id: 'utf-16be', label: 'UTF-16 BE' },
  { id: 'gb18030', label: 'GB18030 / GBK (Simplified Chinese)' },
  { id: 'gbk', label: 'GBK' },
  { id: 'big5', label: 'Big5 (Traditional Chinese)' },
  { id: 'shift_jis', label: 'Shift_JIS (Japanese)' },
  { id: 'euc-kr', label: 'EUC-KR (Korean)' },
  { id: 'windows-1252', label: 'Windows-1252 / Latin-1' },
];

export interface EncodingGuess {
  encoding: EncodingId;
  /** Length of the BOM in bytes (0 when there is none). */
  bomLength: number;
  confidence: 'bom' | 'high' | 'medium' | 'low';
  reason: string;
}

const SAMPLE_BYTES = 256 * 1024;

export function detectBom(bytes: Uint8Array): EncodingGuess | null {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: 'utf-8', bomLength: 3, confidence: 'bom', reason: 'UTF-8 byte order mark' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: 'utf-16le', bomLength: 2, confidence: 'bom', reason: 'UTF-16 LE byte order mark' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: 'utf-16be', bomLength: 2, confidence: 'bom', reason: 'UTF-16 BE byte order mark' };
  }
  return null;
}

/** Cut a sample so it does not end in the middle of a UTF-8 multi-byte sequence. */
function trimUtf8Tail(sample: Uint8Array): Uint8Array {
  let end = sample.length;
  // walk back over at most 3 continuation bytes
  let i = end - 1;
  let cont = 0;
  while (i >= 0 && cont < 3 && (sample[i] & 0xc0) === 0x80) {
    i--;
    cont++;
  }
  if (i >= 0) {
    const lead = sample[i];
    let need = 0;
    if ((lead & 0xe0) === 0xc0) need = 1;
    else if ((lead & 0xf0) === 0xe0) need = 2;
    else if ((lead & 0xf8) === 0xf0) need = 3;
    if (need > cont) end = i; // incomplete trailing sequence
  }
  return sample.subarray(0, end);
}

/** Cut a sample so it does not end on a dangling GBK lead byte. */
function trimDoubleByteTail(sample: Uint8Array): Uint8Array {
  // Count trailing high bytes; GBK lead bytes are >= 0x81. If the run of high
  // bytes at the end has odd length, the last byte is probably a lone lead byte.
  let run = 0;
  for (let i = sample.length - 1; i >= 0 && sample[i] >= 0x81; i--) run++;
  return run % 2 === 1 ? sample.subarray(0, sample.length - 1) : sample;
}

function isValid(encoding: string, bytes: Uint8Array): boolean {
  try {
    new TextDecoder(encoding, { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function looksLikeUtf16(sample: Uint8Array): EncodingId | null {
  const n = Math.min(sample.length, 4096) & ~1;
  if (n < 4) return null;
  let evenZeros = 0;
  let oddZeros = 0;
  for (let i = 0; i < n; i += 2) {
    if (sample[i] === 0) evenZeros++;
    if (sample[i + 1] === 0) oddZeros++;
  }
  const pairs = n / 2;
  if (oddZeros / pairs > 0.3 && evenZeros / pairs < 0.05) return 'utf-16le';
  if (evenZeros / pairs > 0.3 && oddZeros / pairs < 0.05) return 'utf-16be';
  return null;
}

/**
 * Statistics about runs of bytes >= 0x80. Chinese text in GBK is made of
 * pairs of high bytes, usually in long runs; Western text in Windows-1252
 * has mostly isolated high bytes (é, ü, ß ...) between ASCII letters.
 */
function highByteRuns(sample: Uint8Array): { highBytes: number; inPairs: number; isolated: number } {
  let highBytes = 0;
  let inPairs = 0;
  let isolated = 0;
  let i = 0;
  while (i < sample.length) {
    if (sample[i] < 0x80) {
      i++;
      continue;
    }
    let j = i;
    while (j < sample.length && sample[j] >= 0x80) j++;
    const len = j - i;
    highBytes += len;
    if (len === 1) isolated++;
    else inPairs += len;
    i = j;
  }
  return { highBytes, inPairs, isolated };
}

function cjkRatio(text: string): number {
  let nonAscii = 0;
  let cjk = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) continue;
    nonAscii++;
    if (
      (c >= 0x4e00 && c <= 0x9fff) || // CJK unified ideographs
      (c >= 0x3000 && c <= 0x303f) || // CJK punctuation
      (c >= 0xff00 && c <= 0xffef) || // full-width forms
      (c >= 0x3400 && c <= 0x4dbf) // extension A
    ) {
      cjk++;
    }
  }
  return nonAscii === 0 ? 0 : cjk / nonAscii;
}

export function detectEncoding(bytes: Uint8Array): EncodingGuess {
  const bom = detectBom(bytes);
  if (bom) return bom;

  const raw = bytes.subarray(0, Math.min(bytes.length, SAMPLE_BYTES));
  const truncated = bytes.length > raw.length;

  const utf16 = looksLikeUtf16(raw);
  if (utf16) {
    return { encoding: utf16, bomLength: 0, confidence: 'medium', reason: 'NUL byte pattern typical of UTF-16 without BOM' };
  }

  const runs = highByteRuns(raw);
  if (runs.highBytes === 0) {
    return { encoding: 'utf-8', bomLength: 0, confidence: 'high', reason: 'Sample is pure ASCII (UTF-8 compatible)' };
  }

  const utf8Sample = truncated ? trimUtf8Tail(raw) : raw;
  if (isValid('utf-8', utf8Sample)) {
    return { encoding: 'utf-8', bomLength: 0, confidence: 'high', reason: 'Valid UTF-8 multi-byte sequences' };
  }

  const gbSample = truncated ? trimDoubleByteTail(raw) : raw;
  const gbValid = isValid('gb18030', gbSample);
  const pairShare = runs.inPairs / runs.highBytes;
  if (gbValid) {
    const ratio = cjkRatio(new TextDecoder('gb18030').decode(gbSample));
    if (ratio >= 0.6 && pairShare >= 0.6) {
      return {
        encoding: 'gb18030',
        bomLength: 0,
        confidence: ratio > 0.85 ? 'high' : 'medium',
        reason: `Not UTF-8; decodes as GB18030/GBK with ${Math.round(ratio * 100)}% CJK characters`,
      };
    }
  }
  return {
    encoding: 'windows-1252',
    bomLength: 0,
    confidence: gbValid ? 'low' : 'medium',
    reason: gbValid ? 'Not UTF-8; high bytes look like single-byte Western text' : 'Not UTF-8 and not valid GBK; assuming Windows-1252',
  };
}

export interface DecodeResult {
  text: string;
  /** Number of U+FFFD replacement characters produced by invalid byte sequences. */
  replacementChars: number;
}

/**
 * Decode bytes in chunks (so progress can be reported for very large files).
 * Invalid sequences never throw: they become U+FFFD and are counted.
 */
export function decodeBytes(
  bytes: Uint8Array,
  encoding: EncodingId | string,
  opts: { skipBom?: boolean; chunkSize?: number; onProgress?: (done: number, total: number) => void } = {},
): DecodeResult {
  const chunkSize = opts.chunkSize ?? 8 * 1024 * 1024;
  // ignoreBOM:false makes TextDecoder strip a matching BOM itself.
  const decoder = new TextDecoder(encoding, { fatal: false, ignoreBOM: opts.skipBom === false });
  const parts: string[] = [];
  const total = bytes.length;
  for (let off = 0; off < total; off += chunkSize) {
    const end = Math.min(total, off + chunkSize);
    parts.push(decoder.decode(bytes.subarray(off, end), { stream: end < total }));
    opts.onProgress?.(end, total);
  }
  if (total === 0) parts.push(decoder.decode());
  const text = parts.join('');
  let replacementChars = 0;
  for (let i = text.indexOf('\uFFFD'); i !== -1; i = text.indexOf('\uFFFD', i + 1)) replacementChars++;
  return { text, replacementChars };
}
