/**
 * Pure table operations. None of them mutate their input: rows that do not
 * change are shared between the input and output tables (copy-on-write), which
 * keeps memory low when the original table is kept around for undo.
 */
import { compileConditions } from './conditions';
import { parseNumber } from './numeric';
import { defaultHeader } from './parse';
import type { CleanHeadersOptions, Combine, Condition, DedupeOptions, ProgressFn, SortMode, Table } from './types';

const PROGRESS_EVERY = 50_000;

function tick(i: number, total: number, onProgress?: ProgressFn) {
  if (onProgress && i % PROGRESS_EVERY === 0) onProgress(i, total);
}

const isBlank = (s: string) => s.trim() === '';

// ---------------------------------------------------------------- trimming

export function trimCells(table: Table, opts: { collapseWhitespace?: boolean } = {}, onProgress?: ProgressFn): { table: Table; cellsTrimmed: number } {
  const collapse = !!opts.collapseWhitespace;
  const clean = collapse ? (s: string) => s.trim().replace(/\s+/g, ' ') : (s: string) => s.trim();
  let cellsTrimmed = 0;
  const rows = table.rows;
  const out: string[][] = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    tick(i, rows.length, onProgress);
    const r = rows[i];
    let copy: string[] | null = null;
    for (let c = 0; c < r.length; c++) {
      const v = r[c];
      const t = clean(v);
      if (t !== v) {
        if (!copy) copy = r.slice();
        copy[c] = t;
        cellsTrimmed++;
      }
    }
    out[i] = copy ?? r;
  }
  return { table: { headers: table.headers, rows: out }, cellsTrimmed };
}

// ---------------------------------------------------------------- headers

export function toSnakeCase(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1_$2') // camelCase -> camel_Case
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1_$2') // HTTPServer -> HTTP_Server
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

export function cleanHeaderNames(headers: string[], opts: CleanHeadersOptions): { headers: string[]; changed: number } {
  const out = headers.map((h, i) => {
    let s = h;
    if (opts.trim) s = s.replace(/^\uFEFF/, '').trim();
    if (opts.collapseWhitespace) s = s.replace(/\s+/g, ' ');
    if (opts.snakeCase) s = toSnakeCase(s);
    if (opts.fillEmpty && s.trim() === '') s = defaultHeader(i);
    return s;
  });
  if (opts.dedupe) {
    const used = new Set<string>();
    const key = (s: string) => s.toLowerCase();
    out.forEach((h) => used.add(key(h)));
    const seen = new Set<string>();
    for (let i = 0; i < out.length; i++) {
      const k = key(out[i]);
      if (!seen.has(k)) {
        seen.add(k);
        continue;
      }
      let n = 2;
      while (used.has(key(`${out[i]}_${n}`))) n++;
      out[i] = `${out[i]}_${n}`;
      used.add(key(out[i]));
      seen.add(key(out[i]));
    }
  }
  let changed = 0;
  for (let i = 0; i < out.length; i++) if (out[i] !== headers[i]) changed++;
  return { headers: out, changed };
}

// ---------------------------------------------------------------- blanks

export function removeBlankRows(table: Table, onProgress?: ProgressFn): { table: Table; removed: number } {
  const rows = table.rows;
  const out: string[][] = [];
  for (let i = 0; i < rows.length; i++) {
    tick(i, rows.length, onProgress);
    const r = rows[i];
    let blank = true;
    for (let c = 0; c < r.length; c++) {
      if (!isBlank(r[c])) {
        blank = false;
        break;
      }
    }
    if (!blank) out.push(r);
  }
  return { table: { headers: table.headers, rows: out }, removed: rows.length - out.length };
}

/**
 * Remove columns whose data cells are all blank. With `onlyUnnamed`, a column is
 * removed only if its header is blank too. A table without data rows is left untouched.
 */
export function removeBlankColumns(
  table: Table,
  opts: { onlyUnnamed?: boolean } = {},
  onProgress?: ProgressFn,
): { table: Table; removed: number; removedNames: string[] } {
  const width = table.headers.length;
  if (table.rows.length === 0) return { table, removed: 0, removedNames: [] };
  const hasData = new Uint8Array(width);
  let remaining = width;
  const rows = table.rows;
  for (let i = 0; i < rows.length && remaining > 0; i++) {
    tick(i, rows.length, onProgress);
    const r = rows[i];
    for (let c = 0; c < width; c++) {
      if (!hasData[c] && !isBlank(r[c])) {
        hasData[c] = 1;
        remaining--;
      }
    }
  }
  const keep: number[] = [];
  const removedNames: string[] = [];
  for (let c = 0; c < width; c++) {
    const blankCol = !hasData[c] && (!opts.onlyUnnamed || isBlank(table.headers[c]));
    if (blankCol) removedNames.push(table.headers[c]);
    else keep.push(c);
  }
  if (keep.length === width) return { table, removed: 0, removedNames: [] };
  return { table: selectColumns(table, keep), removed: width - keep.length, removedNames };
}

export function selectColumns(table: Table, keep: number[]): Table {
  const rows = table.rows.map((r) => keep.map((c) => r[c]));
  return { headers: keep.map((c) => table.headers[c]), rows };
}

export function removeColumns(table: Table, columns: number[]): Table {
  const drop = new Set(columns);
  const keep = table.headers.map((_, i) => i).filter((i) => !drop.has(i));
  return selectColumns(table, keep);
}

// ---------------------------------------------------------------- duplicates

export function dedupeRows(table: Table, opts: DedupeOptions, onProgress?: ProgressFn): { table: Table; removed: number } {
  const keyCols = opts.keyColumns && opts.keyColumns.length > 0 ? opts.keyColumns : null;
  const width = table.headers.length;
  if (keyCols) {
    for (const c of keyCols) if (c < 0 || c >= width) throw new Error(`Key column #${c + 1} does not exist`);
  }
  const norm = (s: string) => {
    let v = opts.trim ? s.trim() : s;
    if (opts.caseInsensitive) v = v.toLowerCase();
    return v;
  };
  const SEP = '\u001f';
  const seen = new Set<string>();
  const out: string[][] = [];
  const rows = table.rows;
  for (let i = 0; i < rows.length; i++) {
    tick(i, rows.length, onProgress);
    const r = rows[i];
    let key: string;
    if (keyCols) {
      key = norm(r[keyCols[0]]);
      for (let k = 1; k < keyCols.length; k++) key += SEP + norm(r[keyCols[k]]);
    } else {
      key = norm(r[0] ?? '');
      for (let c = 1; c < r.length; c++) key += SEP + norm(r[c]);
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return { table: { headers: table.headers, rows: out }, removed: rows.length - out.length };
}

// ---------------------------------------------------------------- sorting

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Stable sort by one column.
 *  - `auto` / `numeric`: numeric cells sort numerically and come before text cells;
 *    text cells use natural, case-insensitive ordering ("file2" < "file10").
 *  - `text`: natural, case-insensitive text ordering only.
 * Empty cells always go last, in both directions.
 */
export function sortRows(table: Table, column: number, direction: 'asc' | 'desc', mode: SortMode = 'auto'): Table {
  if (column < 0 || column >= table.headers.length) throw new Error(`Column #${column + 1} does not exist`);
  const rows = table.rows;
  const n = rows.length;
  const nums = new Float64Array(n);
  const kind = new Uint8Array(n); // 0 = number, 1 = text, 2 = empty
  const texts: string[] = new Array(n);
  const numericAware = mode !== 'text';
  for (let i = 0; i < n; i++) {
    const v = rows[i][column];
    texts[i] = v;
    if (v.trim() === '') {
      kind[i] = 2;
      continue;
    }
    const x = numericAware ? parseNumber(v) : NaN;
    if (Number.isNaN(x)) kind[i] = 1;
    else {
      kind[i] = 0;
      nums[i] = x;
    }
  }
  const dir = direction === 'asc' ? 1 : -1;
  const idx = new Array<number>(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  idx.sort((a, b) => {
    const ka = kind[a];
    const kb = kind[b];
    if (ka === 2 || kb === 2) {
      if (ka === kb) return a - b;
      return ka === 2 ? 1 : -1; // empties last regardless of direction
    }
    let cmp: number;
    if (ka !== kb)
      cmp = ka - kb; // numbers before text
    else if (ka === 0) cmp = nums[a] - nums[b];
    else cmp = collator.compare(texts[a], texts[b]);
    return cmp === 0 ? a - b : cmp * dir;
  });
  const out = new Array<string[]>(n);
  for (let i = 0; i < n; i++) out[i] = rows[idx[i]];
  return { headers: table.headers, rows: out };
}

// ---------------------------------------------------------------- filtering

/** Keep only rows matching the conditions. */
export function filterRows(table: Table, conditions: Condition[], combine: Combine, onProgress?: ProgressFn): { table: Table; removed: number } {
  const pred = compileConditions(conditions, combine, table.headers.length);
  const out: string[][] = [];
  const rows = table.rows;
  for (let i = 0; i < rows.length; i++) {
    tick(i, rows.length, onProgress);
    if (pred(rows[i])) out.push(rows[i]);
  }
  return { table: { headers: table.headers, rows: out }, removed: rows.length - out.length };
}

/** Delete rows matching the conditions (the inverse of filterRows). */
export function deleteRows(table: Table, conditions: Condition[], combine: Combine, onProgress?: ProgressFn): { table: Table; removed: number } {
  const pred = compileConditions(conditions, combine, table.headers.length);
  const out: string[][] = [];
  const rows = table.rows;
  for (let i = 0; i < rows.length; i++) {
    tick(i, rows.length, onProgress);
    if (!pred(rows[i])) out.push(rows[i]);
  }
  return { table: { headers: table.headers, rows: out }, removed: rows.length - out.length };
}
