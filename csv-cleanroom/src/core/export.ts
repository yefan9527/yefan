import Papa from 'papaparse';
import type { Table, ProgressFn } from './types';

export interface ExportOptions {
  delimiter: string;
  /** Prepend a UTF-8 BOM so Excel opens the file as UTF-8. */
  bom: boolean;
  newline?: '\r\n' | '\n';
  /** Quote every field instead of only when needed. */
  quoteAll?: boolean;
  includeHeader?: boolean;
  /** Rows per serialised chunk (default 50 000). */
  chunkRows?: number;
}

/**
 * Serialise a table to CSV text, chunk by chunk.
 * Returns an array of string parts (join them, or hand them to `new Blob(parts)`),
 * which avoids building one giant string for very large tables.
 */
export function toCsvParts(table: Table, opts: ExportOptions, onProgress?: ProgressFn): string[] {
  const newline = opts.newline ?? '\r\n';
  const unparseCfg = { delimiter: opts.delimiter, newline, quotes: !!opts.quoteAll, escapeFormulae: false };
  const parts: string[] = [];
  if (opts.bom) parts.push('\uFEFF');
  const includeHeader = opts.includeHeader ?? true;
  if (includeHeader) parts.push(Papa.unparse([table.headers], unparseCfg));
  const chunk = opts.chunkRows ?? 50_000;
  const rows = table.rows;
  for (let i = 0; i < rows.length; i += chunk) {
    const slice = rows.slice(i, i + chunk);
    const text = Papa.unparse(slice, unparseCfg);
    if (parts.length > (opts.bom ? 1 : 0)) parts.push(newline);
    parts.push(text);
    onProgress?.(Math.min(rows.length, i + chunk), rows.length);
  }
  if (rows.length > 0 || includeHeader) parts.push(newline);
  return parts;
}

export function toCsv(table: Table, opts: ExportOptions): string {
  return toCsvParts(table, opts).join('');
}

/** Encode CSV text as UTF-8 bytes (BOM, if requested, is already part of the text). */
export function encodeUtf8(parts: string[]): Uint8Array {
  return new TextEncoder().encode(parts.join(''));
}
