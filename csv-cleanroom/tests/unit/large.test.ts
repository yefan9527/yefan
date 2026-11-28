import { describe, expect, it } from 'vitest';
import { toCsvParts } from '../../src/core/export';
import { loadCsvBytes } from '../../src/core/load';
import { applyStep } from '../../src/core/pipeline';
import type { Step } from '../../src/core/types';
import { generateLargeCsvString, type GenStats } from '../helpers/generate';

const ROWS = Number(process.env.LARGE_ROWS ?? 250_000);

describe(`large file (${ROWS.toLocaleString('en-US')} generated lines)`, () => {
  it('loads, cleans and exports in chunks with progress, within time budget', () => {
    const gen: GenStats = { dataLines: 0, duplicateLines: 0, blankLines: 0 };
    let t = performance.now();
    const text = generateLargeCsvString(ROWS, 7, gen);
    const bytes = new TextEncoder().encode(text);
    const genMs = performance.now() - t;

    const progress: Record<string, number> = { decode: 0, parse: 0 };
    t = performance.now();
    const loaded = loadCsvBytes(bytes, { onProgress: (phase) => progress[phase]++ });
    const loadMs = performance.now() - t;
    expect(loaded.table.rows.length).toBe(ROWS);
    expect(loaded.table.headers).toEqual(['id', 'name', 'email', 'city', 'amount', 'signup_date', 'status', 'notes']);
    expect(progress.parse).toBeGreaterThan(1); // chunked parse reported progress several times

    const steps: Step[] = [
      { kind: 'trimCells' },
      { kind: 'removeBlankRows' },
      { kind: 'dedupe', options: { trim: true, caseInsensitive: false } },
      { kind: 'deleteRows', combine: 'and', conditions: [{ column: 6, op: 'equals', value: 'inactive' }] },
      { kind: 'sort', column: 4, direction: 'desc', mode: 'auto' },
    ];
    let table = loaded.table;
    const timings: Record<string, number> = {};
    let progressTicks = 0;
    const results = steps.map((s) => {
      const r = applyStep(table, s, () => progressTicks++);
      table = r.table;
      timings[s.kind] = r.stats.durationMs;
      return r.stats;
    });
    expect(results[1].blankRowsRemoved).toBe(gen.blankLines);
    expect(results[2].duplicatesRemoved).toBe(gen.duplicateLines);
    expect(progressTicks).toBeGreaterThan(5);
    // sorted descending by amount
    for (let i = 1; i < Math.min(table.rows.length, 5000); i++) {
      expect(Number(table.rows[i - 1][4])).toBeGreaterThanOrEqual(Number(table.rows[i][4]));
    }

    t = performance.now();
    const parts = toCsvParts(table, { delimiter: ',', bom: true });
    const outBytes = parts.reduce((n, p) => n + p.length, 0);
    const exportMs = performance.now() - t;

    const report = {
      lines: ROWS,
      inputMB: +(bytes.length / 1048576).toFixed(1),
      generated: gen,
      generateMs: Math.round(genMs),
      loadMs: Math.round(loadMs),
      decodeMs: loaded.timings.decodeMs,
      parseMs: loaded.timings.parseMs,
      stepMs: timings,
      exportMs: Math.round(exportMs),
      outputChars: outBytes,
      rowsAfter: table.rows.length,
    };
    console.log('LARGE FILE PERF', JSON.stringify(report, null, 2));
    // generous budget so slow CI machines pass; real numbers are printed above
    expect(loadMs).toBeLessThan(30_000);
  });
});
