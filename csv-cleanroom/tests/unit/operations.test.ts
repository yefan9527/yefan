import { describe, expect, it } from 'vitest';
import { ConditionError } from '../../src/core/conditions';
import { parseNumber } from '../../src/core/numeric';
import {
  cleanHeaderNames,
  dedupeRows,
  deleteRows,
  filterRows,
  removeBlankColumns,
  removeBlankRows,
  removeColumns,
  sortRows,
  toSnakeCase,
  trimCells,
} from '../../src/core/operations';
import type { Table } from '../../src/core/types';

const T = (headers: string[], rows: string[][]): Table => ({ headers, rows });

describe('dedupeRows', () => {
  const t = T(
    ['id', 'name', 'email'],
    [
      ['1', 'Ada', 'ada@x.org'],
      ['2', 'Grace', 'grace@x.org'],
      ['1', 'Ada', 'ada@x.org'],
      ['3', ' ada ', 'ADA@x.org'],
      ['1', 'Ada', 'ada@x.org '],
    ],
  );

  it('exact duplicates keep the first occurrence', () => {
    const r = dedupeRows(t, { trim: false, caseInsensitive: false });
    expect(r.removed).toBe(1);
    expect(r.table.rows.map((x) => x[0])).toEqual(['1', '2', '3', '1']);
  });

  it('exact with trimming', () => {
    const r = dedupeRows(t, { trim: true, caseInsensitive: false });
    expect(r.removed).toBe(2);
  });

  it('by key column, trimmed and case-insensitive', () => {
    const r = dedupeRows(t, { keyColumns: [2], trim: true, caseInsensitive: true });
    expect(r.removed).toBe(3);
    expect(r.table.rows.map((x) => x[0])).toEqual(['1', '2']);
  });

  it('by multiple key columns', () => {
    const r = dedupeRows(t, { keyColumns: [0, 1], trim: false, caseInsensitive: false });
    expect(r.table.rows.length).toBe(3);
  });

  it('key separator prevents accidental collisions', () => {
    const r = dedupeRows(
      T(
        ['a', 'b'],
        [
          ['ab', 'c'],
          ['a', 'bc'],
        ],
      ),
      { trim: false, caseInsensitive: false },
    );
    expect(r.removed).toBe(0);
  });

  it('rejects unknown key columns', () => {
    expect(() => dedupeRows(t, { keyColumns: [9], trim: false, caseInsensitive: false })).toThrow(/does not exist/);
  });
});

describe('blank rows / columns', () => {
  const t = T(
    ['a', '', 'c', 'notes'],
    [
      ['1', '', 'x', ''],
      ['', ' ', '\t', ''],
      ['2', '', '', ''],
      ['', '', '', ''],
    ],
  );
  it('removes rows where every cell is empty or whitespace', () => {
    const r = removeBlankRows(t);
    expect(r.removed).toBe(2);
    expect(r.table.rows).toEqual([
      ['1', '', 'x', ''],
      ['2', '', '', ''],
    ]);
  });
  it('removes columns with no data (named or not)', () => {
    const r = removeBlankColumns(t);
    expect(r.removed).toBe(2);
    expect(r.removedNames).toEqual(['', 'notes']);
    expect(r.table.headers).toEqual(['a', 'c']);
    expect(r.table.rows[0]).toEqual(['1', 'x']);
  });
  it('onlyUnnamed keeps named empty columns', () => {
    const r = removeBlankColumns(t, { onlyUnnamed: true });
    expect(r.table.headers).toEqual(['a', 'c', 'notes']);
  });
  it('leaves a table without rows untouched', () => {
    expect(removeBlankColumns(T(['a', 'b'], [])).removed).toBe(0);
  });
  it('removeColumns by index', () => {
    expect(removeColumns(t, [0, 3]).headers).toEqual(['', 'c']);
  });
});

describe('header cleaning', () => {
  const all = { trim: true, collapseWhitespace: true, snakeCase: false, dedupe: true, fillEmpty: true };
  it('trims, collapses whitespace, fills and dedupes', () => {
    const r = cleanHeaderNames(['\uFEFF Customer ID ', 'Full   Name', 'Email', '  email ', '', 'Email'], all);
    expect(r.headers).toEqual(['Customer ID', 'Full Name', 'Email', 'email_2', 'column_5', 'Email_3']);
    expect(r.changed).toBe(5);
  });
  it('snake_case', () => {
    const r = cleanHeaderNames(['Customer ID', 'firstName', 'HTTPServer', 'Revenue (EUR)', '  Café  Crème ', '订单 编号', 'a-b.c'], {
      ...all,
      snakeCase: true,
    });
    expect(r.headers).toEqual(['customer_id', 'first_name', 'http_server', 'revenue_eur', 'café_crème', '订单_编号', 'a_b_c']);
  });
  it('dedupe avoids collisions with existing names', () => {
    const r = cleanHeaderNames(['id', 'id', 'id_2'], all);
    expect(r.headers).toEqual(['id', 'id_3', 'id_2']);
  });
  it('toSnakeCase of symbols only is empty', () => {
    expect(toSnakeCase('***')).toBe('');
  });
});

describe('trimCells', () => {
  it('trims and counts changed cells; shares unchanged rows', () => {
    const t = T(
      ['a', 'b'],
      [
        [' x ', 'y'],
        ['p', 'q'],
        ['\u00a0z', 'w\t'],
      ],
    );
    const r = trimCells(t);
    expect(r.cellsTrimmed).toBe(3);
    expect(r.table.rows).toEqual([
      ['x', 'y'],
      ['p', 'q'],
      ['z', 'w'],
    ]);
    expect(r.table.rows[1]).toBe(t.rows[1]); // copy-on-write
    expect(t.rows[0][0]).toBe(' x '); // input untouched
  });
  it('optionally collapses inner whitespace', () => {
    const r = trimCells(T(['a'], [['a   b\n c']]), { collapseWhitespace: true });
    expect(r.table.rows[0][0]).toBe('a b c');
  });
});

describe('sortRows', () => {
  const t = T(['v'], [['10'], ['9'], [''], ['abc'], ['1,000'], ['-2.5'], ['file10'], ['file2'], ['$3'], ['Abd']]);
  const col = (x: Table) => x.rows.map((r) => r[0]);
  it('ascending, numeric-aware, empties last', () => {
    expect(col(sortRows(t, 0, 'asc'))).toEqual(['-2.5', '$3', '9', '10', '1,000', 'abc', 'Abd', 'file2', 'file10', '']);
  });
  it('descending keeps empties last', () => {
    expect(col(sortRows(t, 0, 'desc'))).toEqual(['file10', 'file2', 'Abd', 'abc', '1,000', '10', '9', '$3', '-2.5', '']);
  });
  it('text mode uses natural ordering only', () => {
    expect(col(sortRows(T(['v'], [['b'], ['10'], ['9'], ['A']]), 0, 'asc', 'text'))).toEqual(['9', '10', 'A', 'b']);
  });
  it('is stable', () => {
    const s = sortRows(
      T(
        ['k', 'i'],
        [
          ['1', 'a'],
          ['0', 'b'],
          ['1', 'c'],
          ['0', 'd'],
        ],
      ),
      0,
      'asc',
    );
    expect(s.rows.map((r) => r[1])).toEqual(['b', 'd', 'a', 'c']);
  });
});

describe('parseNumber', () => {
  it.each([
    ['42', 42],
    [' -3.5 ', -3.5],
    ['1e3', 1000],
    ['1,234,567.5', 1234567.5],
    ['$19.99', 19.99],
    ['-€5', -5],
    ['12%', 12],
    ['.5', 0.5],
  ])('%s -> %d', (s, n) => expect(parseNumber(s)).toBe(n));
  it.each(['', 'abc', '1,2', '12abc', '1.2.3'])('%s -> NaN', (s) => expect(parseNumber(s)).toBeNaN());
});

describe('filters & delete rules', () => {
  const t = T(
    ['name', 'email', 'amount', 'note'],
    [
      ['Ada', 'ada@example.com', '49', ''],
      ['Grace', 'grace@EXAMPLE.com', '120.5', 'vip'],
      ['Test', 'test@example.com', '0', 'TEST - delete'],
      ['Alan', 'alan@example', 'n/a', ''],
    ],
  );
  const names = (x: Table) => x.rows.map((r) => r[0]);

  it('contains (case-insensitive by default)', () => {
    expect(names(filterRows(t, [{ column: 1, op: 'contains', value: 'example.COM' }], 'and').table)).toEqual(['Ada', 'Grace', 'Test']);
  });
  it('contains case-sensitive', () => {
    expect(names(filterRows(t, [{ column: 1, op: 'contains', value: 'EXAMPLE', caseSensitive: true }], 'and').table)).toEqual(['Grace']);
  });
  it('equals ignores surrounding whitespace', () => {
    expect(names(filterRows(t, [{ column: 0, op: 'equals', value: ' ada ' }], 'and').table)).toEqual(['Ada']);
  });
  it('empty / not empty', () => {
    expect(names(filterRows(t, [{ column: 3, op: 'empty' }], 'and').table)).toEqual(['Ada', 'Alan']);
    expect(names(filterRows(t, [{ column: 3, op: 'notEmpty' }], 'and').table)).toEqual(['Grace', 'Test']);
  });
  it('regex', () => {
    expect(names(filterRows(t, [{ column: 1, op: 'regex', value: '^[a-z]+@example\\.com$' }], 'and').table)).toEqual(['Ada', 'Grace', 'Test']);
  });
  it('invalid regex throws a ConditionError', () => {
    expect(() => filterRows(t, [{ column: 1, op: 'regex', value: '([' }], 'and')).toThrow(ConditionError);
  });
  it('numeric > and < skip non-numeric cells', () => {
    expect(names(filterRows(t, [{ column: 2, op: 'gt', value: '10' }], 'and').table)).toEqual(['Ada', 'Grace']);
    expect(names(filterRows(t, [{ column: 2, op: 'lt', value: '50' }], 'and').table)).toEqual(['Ada', 'Test']);
    expect(
      names(
        filterRows(
          t,
          [
            { column: 2, op: 'lte', value: '49' },
            { column: 2, op: 'gte', value: '49' },
          ],
          'and',
        ).table,
      ),
    ).toEqual(['Ada']);
  });
  it('non-numeric comparison value is rejected', () => {
    expect(() => filterRows(t, [{ column: 2, op: 'gt', value: 'ten' }], 'and')).toThrow(/not a number/);
  });
  it('delete rules combined with OR', () => {
    const r = deleteRows(
      t,
      [
        { column: 3, op: 'contains', value: 'test' },
        { column: 1, op: 'regex', value: '@example$' },
      ],
      'or',
    );
    expect(r.removed).toBe(2);
    expect(names(r.table)).toEqual(['Ada', 'Grace']);
  });
  it('delete rules combined with AND', () => {
    const r = deleteRows(
      t,
      [
        { column: 3, op: 'empty' },
        { column: 2, op: 'gt', value: '40' },
      ],
      'and',
    );
    expect(names(r.table)).toEqual(['Grace', 'Test', 'Alan']);
  });
  it('requires at least one condition and a valid column', () => {
    expect(() => deleteRows(t, [], 'and')).toThrow();
    expect(() => deleteRows(t, [{ column: 7, op: 'empty' }], 'and')).toThrow(/does not exist/);
  });
});
