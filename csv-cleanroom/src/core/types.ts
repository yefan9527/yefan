/** A parsed, rectangular table. Every row has exactly `headers.length` cells. */
export interface Table {
  headers: string[];
  rows: string[][];
}

export type Delimiter = ',' | ';' | '\t' | '|';
export const DELIMITERS: readonly Delimiter[] = [',', ';', '\t', '|'];

export type ConditionOp =
  'contains' | 'notContains' | 'equals' | 'notEquals' | 'startsWith' | 'endsWith' | 'empty' | 'notEmpty' | 'regex' | 'gt' | 'gte' | 'lt' | 'lte';

export interface Condition {
  /** Column index at the time the step is applied. */
  column: number;
  /** Column name, for display only. */
  columnName?: string;
  op: ConditionOp;
  value?: string;
  caseSensitive?: boolean;
}

export type Combine = 'and' | 'or';

export interface CleanHeadersOptions {
  trim: boolean;
  collapseWhitespace: boolean;
  snakeCase: boolean;
  dedupe: boolean;
  /** Fill empty header names with `column_N`. */
  fillEmpty: boolean;
}

export interface DedupeOptions {
  /** Column indexes used as key; empty/undefined = whole row. */
  keyColumns?: number[];
  keyColumnNames?: string[];
  trim: boolean;
  caseInsensitive: boolean;
}

export type SortMode = 'auto' | 'text' | 'numeric';

export type Step =
  | { kind: 'trimCells'; collapseWhitespace?: boolean }
  | { kind: 'cleanHeaders'; options: CleanHeadersOptions }
  | { kind: 'removeBlankRows' }
  | { kind: 'removeBlankColumns'; onlyUnnamed?: boolean }
  | { kind: 'dedupe'; options: DedupeOptions }
  | { kind: 'sort'; column: number; columnName?: string; direction: 'asc' | 'desc'; mode: SortMode }
  | { kind: 'filter'; conditions: Condition[]; combine: Combine }
  | { kind: 'deleteRows'; conditions: Condition[]; combine: Combine }
  | { kind: 'removeColumns'; columns: number[]; columnNames?: string[] };

export interface StepStats {
  rowsBefore: number;
  rowsAfter: number;
  colsBefore: number;
  colsAfter: number;
  duplicatesRemoved?: number;
  blankRowsRemoved?: number;
  blankColumnsRemoved?: number;
  cellsTrimmed?: number;
  headersChanged?: number;
  rowsFilteredOut?: number;
  rowsDeleted?: number;
  columnsRemoved?: number;
  durationMs: number;
}

export interface StepResult {
  table: Table;
  stats: StepStats;
}

export type ProgressFn = (done: number, total: number) => void;
