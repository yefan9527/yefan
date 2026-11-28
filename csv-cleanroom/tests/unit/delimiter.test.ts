import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectDelimiter } from '../../src/core/delimiter';

const ex = (f: string) => readFileSync(new URL(`../../examples/${f}`, import.meta.url), 'utf8');

describe('detectDelimiter', () => {
  it.each([
    ['comma', 'a,b,c\n1,2,3\n4,5,6\n', ','],
    ['semicolon', 'a;b;c\n1,5;2;3\n4;5;6\n', ';'],
    ['tab', 'a\tb\tc\n1\t2\t3\n', '\t'],
    ['pipe', 'a|b|c\n1|2|3\n', '|'],
  ])('detects %s', (_n, text, d) => {
    expect(detectDelimiter(text).delimiter).toBe(d);
  });

  it('ignores delimiters inside quotes', () => {
    const text = 'name;city\n"Doe, John";Paris\n"Roe, Jane";Rome\n';
    expect(detectDelimiter(text).delimiter).toBe(';');
  });

  it('semicolon file with decimal commas', () => {
    const g = detectDelimiter(ex('sales-semicolon.csv'));
    expect(g.delimiter).toBe(';');
    expect(g.fields).toBe(5);
    expect(g.consistency).toBe(1);
  });

  it('detects the example files', () => {
    expect(detectDelimiter(ex('contacts-messy.csv')).delimiter).toBe(',');
    expect(detectDelimiter(ex('inventory-tab.tsv')).delimiter).toBe('\t');
    expect(detectDelimiter(ex('orders-pipe.csv')).delimiter).toBe('|');
  });

  it('falls back to comma for single-column text', () => {
    expect(detectDelimiter('hello\nworld\n').delimiter).toBe(',');
  });
});
