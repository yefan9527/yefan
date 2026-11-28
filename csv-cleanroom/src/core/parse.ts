import Papa from 'papaparse';
import type { Table, ProgressFn } from './types';

export interface ParseOptions {
  delimiter: string;
  /** Treat the first record as the header row (default true). */
  hasHeader?: boolean;
  /** Characters per chunk handed to PapaParse (default 4 MiB). */
  chunkSize?: number;
  onProgress?: ProgressFn;
}

export interface ParseIssue {
  row: number;
  type: string;
  message: string;
}

export interface ParseResult {
  table: Table;
  /** Up to 50 issues reported by the parser (e.g. unterminated quotes). */
  issues: ParseIssue[];
  issueCount: number;
  /** Number of records that were shorter/longer than the widest record and got padded. */
  raggedRows: number;
}

export function defaultHeader(index: number): string {
  return `column_${index + 1}`;
}

/** Turn arbitrary (possibly ragged) records into a rectangular table. */
export function toTable(records: string[][], hasHeader = true): { table: Table; raggedRows: number } {
  let width = 0;
  for (const r of records) if (r.length > width) width = r.length;
  let raggedRows = 0;
  const headerSrc = hasHeader && records.length > 0 ? records[0] : [];
  const headers: string[] = [];
  for (let c = 0; c < width; c++) headers.push(c < headerSrc.length ? headerSrc[c] : hasHeader ? '' : defaultHeader(c));
  if (hasHeader && headerSrc.length < width) {
    for (let c = headerSrc.length; c < width; c++) headers[c] = defaultHeader(c);
  }
  const start = hasHeader ? 1 : 0;
  // A row is "ragged" when its field count differs from the header row (or from the widest row).
  const expected = hasHeader && records.length > 0 ? headerSrc.length : width;
  const rows: string[][] = new Array(Math.max(0, records.length - start));
  for (let i = start; i < records.length; i++) {
    let r = records[i];
    if (r.length !== expected && !(r.length === 1 && r[0] === '')) raggedRows++; // blank lines are not ragged
    if (r.length !== width) {
      r = r.slice();
      while (r.length < width) r.push('');
    }
    rows[i - start] = r;
  }
  return { table: { headers, rows }, raggedRows };
}

/**
 * Parse CSV text with PapaParse in chunks. Quoted fields, embedded delimiters,
 * escaped quotes ("") and embedded newlines are handled by PapaParse.
 * Blank lines are kept as rows so that "remove blank rows" can count them;
 * the empty record produced by a trailing newline is dropped.
 */
export function parseCsvText(text: string, opts: ParseOptions): ParseResult {
  const records: string[][] = [];
  const issues: ParseIssue[] = [];
  let issueCount = 0;
  const total = text.length;
  // PapaParse supports `chunk` for string input (StringStreamer); @types/papaparse only types it for files.
  const config = {
    delimiter: opts.delimiter,
    header: false,
    dynamicTyping: false,
    skipEmptyLines: false,
    chunkSize: opts.chunkSize ?? 4 * 1024 * 1024,
    chunk: (res: Papa.ParseResult<string[]>) => {
      const data = res.data;
      for (let i = 0; i < data.length; i++) records.push(data[i]);
      for (const e of res.errors) {
        issueCount++;
        if (issues.length < 50) issues.push({ row: (e.row ?? 0) + 1, type: e.code ?? e.type, message: e.message });
      }
      opts.onProgress?.(Math.min(total, res.meta.cursor ?? total), total);
    },
  };
  Papa.parse<string[]>(text, config as unknown as Papa.ParseConfig<string[]>);
  // PapaParse emits one empty record for the final line terminator.
  if (records.length > 0) {
    const last = records[records.length - 1];
    if (last.length === 1 && last[0] === '' && /[\r\n]$/.test(text)) records.pop();
  }
  const { table, raggedRows } = toTable(records, opts.hasHeader ?? true);
  return { table, issues, issueCount, raggedRows };
}
