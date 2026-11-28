import { describe, expect, it } from 'vitest';
import { parseCsvText, toTable } from '../../src/core/parse';

describe('parseCsvText', () => {
  it('parses a normal CSV with header', () => {
    const r = parseCsvText('a,b,c\n1,2,3\n4,5,6\n', { delimiter: ',' });
    expect(r.table.headers).toEqual(['a', 'b', 'c']);
    expect(r.table.rows).toEqual([
      ['1', '2', '3'],
      ['4', '5', '6'],
    ]);
    expect(r.issueCount).toBe(0);
  });

  it('handles quotes, escaped quotes, embedded delimiters and newlines, CRLF', () => {
    const csv = 'name,note\r\n"Smith, John","He said ""hi"""\r\n"Multi\nline",x\r\n';
    const r = parseCsvText(csv, { delimiter: ',' });
    expect(r.table.rows).toEqual([
      ['Smith, John', 'He said "hi"'],
      ['Multi\nline', 'x'],
    ]);
  });

  it('keeps blank lines as rows but drops the trailing-newline artefact', () => {
    const r = parseCsvText('a,b\n1,2\n\n3,4\n', { delimiter: ',' });
    expect(r.table.rows).toEqual([
      ['1', '2'],
      ['', ''],
      ['3', '4'],
    ]);
    expect(r.raggedRows).toBe(0);
  });

  it('works without a trailing newline', () => {
    const r = parseCsvText('a;b\n1;2', { delimiter: ';' });
    expect(r.table.rows).toEqual([['1', '2']]);
  });

  it('pads ragged rows and names extra columns', () => {
    const r = parseCsvText('a,b\n1\n1,2,3\n', { delimiter: ',' });
    expect(r.table.headers).toEqual(['a', 'b', 'column_3']);
    expect(r.table.rows).toEqual([
      ['1', '', ''],
      ['1', '2', '3'],
    ]);
    expect(r.raggedRows).toBe(2);
  });

  it('supports files without a header row', () => {
    const r = parseCsvText('1,2\n3,4\n', { delimiter: ',', hasHeader: false });
    expect(r.table.headers).toEqual(['column_1', 'column_2']);
    expect(r.table.rows.length).toBe(2);
  });

  it('reports unterminated quotes instead of throwing', () => {
    const r = parseCsvText('a,b\n"open,1\n2,3\n', { delimiter: ',' });
    expect(r.issueCount).toBeGreaterThan(0);
    expect(r.issues[0].type).toBe('MissingQuotes');
  });

  it('parses in chunks with progress and the same result as one pass', () => {
    const lines = ['id,text'];
    for (let i = 0; i < 5000; i++) lines.push(`${i},"value, ${i}"`);
    const csv = lines.join('\n') + '\n';
    const calls: number[] = [];
    const chunked = parseCsvText(csv, { delimiter: ',', chunkSize: 1024, onProgress: (d) => calls.push(d) });
    const whole = parseCsvText(csv, { delimiter: ',', chunkSize: 10 * 1024 * 1024 });
    expect(calls.length).toBeGreaterThan(10);
    expect(calls[calls.length - 1]).toBe(csv.length);
    expect(chunked.table).toEqual(whole.table);
    expect(chunked.table.rows.length).toBe(5000);
    expect(chunked.table.rows[4999]).toEqual(['4999', 'value, 4999']);
  });

  it('toTable on empty input', () => {
    expect(toTable([], true).table).toEqual({ headers: [], rows: [] });
  });
});
