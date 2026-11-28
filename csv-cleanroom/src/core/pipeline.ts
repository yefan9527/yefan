import { describeCondition } from './conditions';
import { cleanHeaderNames, dedupeRows, deleteRows, filterRows, removeBlankColumns, removeBlankRows, removeColumns, sortRows, trimCells } from './operations';
import type { ProgressFn, Step, StepResult, StepStats, Table } from './types';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Apply one cleaning step. Throws on invalid steps (bad regex, missing column...). */
export function applyStep(table: Table, step: Step, onProgress?: ProgressFn): StepResult {
  const t0 = now();
  const base = { rowsBefore: table.rows.length, colsBefore: table.headers.length };
  let out: Table;
  const extra: Partial<StepStats> = {};
  switch (step.kind) {
    case 'trimCells': {
      const r = trimCells(table, { collapseWhitespace: step.collapseWhitespace }, onProgress);
      out = r.table;
      extra.cellsTrimmed = r.cellsTrimmed;
      break;
    }
    case 'cleanHeaders': {
      const r = cleanHeaderNames(table.headers, step.options);
      out = { headers: r.headers, rows: table.rows };
      extra.headersChanged = r.changed;
      break;
    }
    case 'removeBlankRows': {
      const r = removeBlankRows(table, onProgress);
      out = r.table;
      extra.blankRowsRemoved = r.removed;
      break;
    }
    case 'removeBlankColumns': {
      const r = removeBlankColumns(table, { onlyUnnamed: step.onlyUnnamed }, onProgress);
      out = r.table;
      extra.blankColumnsRemoved = r.removed;
      break;
    }
    case 'dedupe': {
      const r = dedupeRows(table, step.options, onProgress);
      out = r.table;
      extra.duplicatesRemoved = r.removed;
      break;
    }
    case 'sort':
      out = sortRows(table, step.column, step.direction, step.mode);
      break;
    case 'filter': {
      const r = filterRows(table, step.conditions, step.combine, onProgress);
      out = r.table;
      extra.rowsFilteredOut = r.removed;
      break;
    }
    case 'deleteRows': {
      const r = deleteRows(table, step.conditions, step.combine, onProgress);
      out = r.table;
      extra.rowsDeleted = r.removed;
      break;
    }
    case 'removeColumns': {
      out = removeColumns(table, step.columns);
      extra.columnsRemoved = table.headers.length - out.headers.length;
      break;
    }
    default:
      throw new Error(`Unknown step ${(step as Step).kind}`);
  }
  return {
    table: out,
    stats: {
      ...base,
      rowsAfter: out.rows.length,
      colsAfter: out.headers.length,
      ...extra,
      durationMs: Math.round((now() - t0) * 10) / 10,
    },
  };
}

export function applySteps(table: Table, steps: Step[]): { table: Table; stats: StepStats[] } {
  const stats: StepStats[] = [];
  let t = table;
  for (const s of steps) {
    const r = applyStep(t, s);
    t = r.table;
    stats.push(r.stats);
  }
  return { table: t, stats };
}

export interface Totals {
  duplicatesRemoved: number;
  blankRowsRemoved: number;
  blankColumnsRemoved: number;
  cellsTrimmed: number;
  headersChanged: number;
  rowsFilteredOut: number;
  rowsDeleted: number;
  columnsRemoved: number;
}

export function sumStats(stats: StepStats[]): Totals {
  const t: Totals = {
    duplicatesRemoved: 0,
    blankRowsRemoved: 0,
    blankColumnsRemoved: 0,
    cellsTrimmed: 0,
    headersChanged: 0,
    rowsFilteredOut: 0,
    rowsDeleted: 0,
    columnsRemoved: 0,
  };
  for (const s of stats) {
    for (const k of Object.keys(t) as (keyof Totals)[]) t[k] += s[k] ?? 0;
  }
  return t;
}

export function describeStep(step: Step): string {
  switch (step.kind) {
    case 'trimCells':
      return step.collapseWhitespace ? 'Trim cells + collapse inner whitespace' : 'Trim whitespace in cells';
    case 'cleanHeaders': {
      const o = step.options;
      const parts = [
        o.trim && 'trim',
        o.collapseWhitespace && 'collapse spaces',
        o.snakeCase && 'snake_case',
        o.fillEmpty && 'fill empty',
        o.dedupe && 'dedupe names',
      ].filter(Boolean);
      return `Clean header names (${parts.join(', ') || 'no options'})`;
    }
    case 'removeBlankRows':
      return 'Remove blank rows';
    case 'removeBlankColumns':
      return step.onlyUnnamed ? 'Remove blank, unnamed columns' : 'Remove blank columns';
    case 'dedupe': {
      const o = step.options;
      const flags = [o.trim && 'trimmed', o.caseInsensitive && 'case-insensitive'].filter(Boolean).join(', ');
      if (o.keyColumns && o.keyColumns.length) {
        const names = (o.keyColumnNames ?? o.keyColumns.map((c) => `#${c + 1}`)).join(' + ');
        return `Remove duplicates by ${names}${flags ? ` (${flags})` : ''}`;
      }
      return `Remove duplicate rows (whole row${flags ? `, ${flags}` : ''})`;
    }
    case 'sort':
      return `Sort by ${step.columnName ?? `#${step.column + 1}`} ${step.direction === 'asc' ? '↑ ascending' : '↓ descending'}${step.mode === 'text' ? ' (text)' : ''}`;
    case 'filter':
      return `Keep rows where ${step.conditions.map(describeCondition).join(step.combine === 'and' ? ' AND ' : ' OR ')}`;
    case 'deleteRows':
      return `Delete rows where ${step.conditions.map(describeCondition).join(step.combine === 'and' ? ' AND ' : ' OR ')}`;
    case 'removeColumns':
      return `Remove column${step.columns.length > 1 ? 's' : ''} ${(step.columnNames ?? step.columns.map((c) => `#${c + 1}`)).join(', ')}`;
  }
}
