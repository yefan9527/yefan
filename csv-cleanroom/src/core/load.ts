import { detectDelimiter } from './delimiter';
import { decodeBytes, detectBom, detectEncoding, type EncodingGuess, type EncodingId } from './encoding';
import { parseCsvText, type ParseIssue } from './parse';
import type { Delimiter, Table } from './types';

export type LoadPhase = 'decode' | 'parse';

export interface LoadOptions {
  encoding?: EncodingId | 'auto';
  delimiter?: Delimiter | 'auto';
  hasHeader?: boolean;
  onProgress?: (phase: LoadPhase, done: number, total: number) => void;
}

export interface LoadResult {
  table: Table;
  encoding: EncodingId;
  encodingGuess: EncodingGuess;
  encodingOverridden: boolean;
  delimiter: Delimiter;
  delimiterDetected: boolean;
  replacementChars: number;
  issues: ParseIssue[];
  issueCount: number;
  raggedRows: number;
  bytes: number;
  timings: { decodeMs: number; parseMs: number };
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Bytes -> decoded text -> rectangular table. Pure and synchronous (run it in a worker). */
export function loadCsvBytes(bytes: Uint8Array, opts: LoadOptions = {}): LoadResult {
  const guess = detectEncoding(bytes);
  const overridden = !!opts.encoding && opts.encoding !== 'auto';
  const encoding = (overridden ? opts.encoding : guess.encoding) as EncodingId;
  // Skip a BOM only when it belongs to the chosen encoding.
  const bom = detectBom(bytes);
  const skipBom = !!bom && bom.encoding === encoding;
  const t0 = now();
  const { text, replacementChars } = decodeBytes(bytes, encoding, {
    skipBom,
    onProgress: (d, t) => opts.onProgress?.('decode', d, t),
  });
  // TextDecoder strips a BOM only for the encoding it belongs to; make sure no stray U+FEFF leads the text.
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const t1 = now();
  const delimiterDetected = !opts.delimiter || opts.delimiter === 'auto';
  const delimiter = delimiterDetected ? detectDelimiter(body).delimiter : (opts.delimiter as Delimiter);
  const parsed = parseCsvText(body, {
    delimiter,
    hasHeader: opts.hasHeader ?? true,
    onProgress: (d, t) => opts.onProgress?.('parse', d, t),
  });
  const t2 = now();
  return {
    table: parsed.table,
    encoding,
    encodingGuess: guess,
    encodingOverridden: overridden,
    delimiter,
    delimiterDetected,
    replacementChars,
    issues: parsed.issues,
    issueCount: parsed.issueCount,
    raggedRows: parsed.raggedRows,
    bytes: bytes.length,
    timings: { decodeMs: Math.round(t1 - t0), parseMs: Math.round(t2 - t1) },
  };
}
