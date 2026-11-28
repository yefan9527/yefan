import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toCsv, toCsvParts } from '../../src/core/export';
import { loadCsvBytes } from '../../src/core/load';
import { parseCsvText } from '../../src/core/parse';
import { applyStep, applySteps, describeStep, sumStats } from '../../src/core/pipeline';
import type { Step, Table } from '../../src/core/types';

const bytesOf = (f: string) => new Uint8Array(readFileSync(new URL(`../../examples/${f}`, import.meta.url)));

describe('full cleaning pipeline on examples/contacts-messy.csv', () => {
  const loaded = loadCsvBytes(bytesOf('contacts-messy.csv'));
  const steps: Step[] = [
    { kind: 'cleanHeaders', options: { trim: true, collapseWhitespace: true, snakeCase: true, dedupe: true, fillEmpty: true } },
    { kind: 'trimCells' },
    { kind: 'removeBlankRows' },
    { kind: 'removeBlankColumns' },
    { kind: 'dedupe', options: { keyColumns: [2], keyColumnNames: ['email'], trim: true, caseInsensitive: true } },
    {
      kind: 'deleteRows',
      combine: 'or',
      conditions: [
        { column: 7, columnName: 'notes', op: 'contains', value: 'test' },
        { column: 2, columnName: 'email', op: 'regex', value: '@example$' },
      ],
    },
    { kind: 'sort', column: 6, columnName: 'monthly_spend', direction: 'desc', mode: 'auto' },
  ];
  const { table, stats } = applySteps(loaded.table, steps);

  it('loads the raw file as expected', () => {
    expect(loaded.delimiter).toBe(',');
    expect(loaded.encoding).toBe('utf-8');
    expect(loaded.table.rows.length).toBe(15);
    expect(loaded.table.headers.length).toBe(9);
    expect(loaded.raggedRows).toBe(0);
  });

  it('produces the expected per-step statistics', () => {
    expect(stats.map((s) => s.rowsAfter)).toEqual([15, 15, 12, 12, 10, 8, 8]);
    expect(stats[0].headersChanged).toBe(9);
    expect(stats[1].cellsTrimmed).toBe(8);
    expect(stats[2].blankRowsRemoved).toBe(3);
    expect(stats[3].blankColumnsRemoved).toBe(1);
    expect(stats[4].duplicatesRemoved).toBe(2);
    expect(stats[5].rowsDeleted).toBe(2);
    expect(sumStats(stats)).toMatchObject({ duplicatesRemoved: 2, blankRowsRemoved: 3, blankColumnsRemoved: 1, cellsTrimmed: 8, rowsDeleted: 2 });
  });

  it('produces the expected table', () => {
    expect(table.headers).toEqual(['customer_id', 'full_name', 'email', 'email_2', 'signup_date', 'plan', 'monthly_spend', 'notes']);
    expect(table.rows.map((r) => r[0])).toEqual(['1005', '1002', '1009', '1008', '1001', '1004', '1007', '1003']);
    expect(table.rows[1]).toEqual([
      '1002',
      'Grace Hopper',
      'grace@example.com',
      'grace@example.com',
      '2026-02-11',
      'Team',
      '120.50',
      'Prefers email, not phone',
    ]);
    expect(table.rows[5][7]).toBe('Multi-line\nnote');
  });

  it('round-trips: parse -> clean -> export -> parse gives the same table', () => {
    for (const delimiter of [',', ';', '\t', '|'] as const) {
      for (const bom of [true, false]) {
        const csv = toCsv(table, { delimiter, bom });
        expect(csv.startsWith('\uFEFF')).toBe(bom);
        const back = loadCsvBytes(new TextEncoder().encode(csv));
        expect(back.delimiter).toBe(delimiter);
        expect(back.encodingGuess.bomLength).toBe(bom ? 3 : 0);
        expect(back.table).toEqual(table);
      }
    }
  });

  it('describes every step for the operation log', () => {
    expect(steps.map(describeStep)).toEqual([
      'Clean header names (trim, collapse spaces, snake_case, fill empty, dedupe names)',
      'Trim whitespace in cells',
      'Remove blank rows',
      'Remove blank columns',
      'Remove duplicates by email (trimmed, case-insensitive)',
      'Delete rows where notes contains "test" OR email matches regex /@example$/',
      'Sort by monthly_spend ↓ descending',
    ]);
  });

  it('does not mutate the original table (undo safety)', () => {
    expect(loaded.table.rows.length).toBe(15);
    expect(loaded.table.headers[0]).toBe(' Customer ID ');
    expect(loaded.table.rows[0][1]).toBe('  Ada Lovelace ');
  });
});

describe('export', () => {
  const tricky: Table = {
    headers: ['text', 'num', 'unicode'],
    rows: [
      ['plain', '1', '中文'],
      ['has, comma', '2', 'émoji 🎉'],
      ['has "quotes"', '3', ''],
      ['multi\nline', '4', 'tab\there'],
      [' leading space', '=SUM(A1)', 'semi;colon|pipe'],
      ['', '', ''],
    ],
  };

  it.each([',', ';', '\t', '|'])('round-trips tricky values with delimiter %j', (d) => {
    const csv = toCsv(tricky, { delimiter: d, bom: false });
    const back = parseCsvText(csv, { delimiter: d });
    expect(back.table).toEqual(tricky);
  });

  it('uses CRLF by default, LF on request, quoteAll quotes everything', () => {
    expect(toCsv({ headers: ['a'], rows: [['1']] }, { delimiter: ',', bom: false })).toBe('a\r\n1\r\n');
    expect(toCsv({ headers: ['a'], rows: [['1']] }, { delimiter: ',', bom: false, newline: '\n' })).toBe('a\n1\n');
    expect(toCsv({ headers: ['a', 'b'], rows: [['1', '']] }, { delimiter: ',', bom: false, quoteAll: true, newline: '\n' })).toBe('"a","b"\n"1",""\n');
  });

  it('chunked export equals single-chunk export', () => {
    const rows = Array.from({ length: 1234 }, (_, i) => [String(i), `v,${i}`]);
    const t = { headers: ['i', 'v'], rows };
    const a = toCsvParts(t, { delimiter: ',', bom: true, chunkRows: 100 }).join('');
    const b = toCsvParts(t, { delimiter: ',', bom: true, chunkRows: 100_000 }).join('');
    expect(a).toBe(b);
    expect(parseCsvText(a.slice(1), { delimiter: ',' }).table).toEqual(t);
  });

  it('exports a header-only table', () => {
    expect(toCsv({ headers: ['a', 'b'], rows: [] }, { delimiter: ',', bom: false })).toBe('a,b\r\n');
  });
});

describe('applyStep errors', () => {
  it('surfaces a clear error for an invalid regex', () => {
    const t = { headers: ['a'], rows: [['x']] };
    expect(() => applyStep(t, { kind: 'filter', combine: 'and', conditions: [{ column: 0, op: 'regex', value: '(' }] })).toThrow(/Invalid regular expression/);
  });
});
