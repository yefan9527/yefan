import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { toCsv } from '../../src/core/export';
import { loadCsvBytes } from '../../src/core/load';
import { applySteps } from '../../src/core/pipeline';
import { exampleBytes, examplePath, expectRows, openFile, openPanel, trackErrors, waitIdle } from './helpers';

test.describe('cleaning workflow (served from /yefan/csv-cleanroom/)', () => {
  test('app loads from the GitHub Pages sub-path with CSP and no errors', async ({ page }) => {
    const errors = trackErrors(page);
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Clean messy spreadsheets');
    expect(page.url()).toContain('/yefan/csv-cleanroom/');
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
    // every request stays on our own origin and sub-path
    for (const u of requests) expect(u.startsWith('http://127.0.0.1') && u.includes('/yefan/csv-cleanroom/')).toBe(true);
    expect(errors).toEqual([]);
  });

  test('import fixture → clean headers, trim, blank rows/cols, dedupe → export download matches', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await openFile(page, examplePath('contacts-messy.csv'));
    await expectRows(page, 15, 9);
    await expect(page.getByTestId('detected-encoding')).toContainText('utf-8');
    await expect(page.getByTestId('detected-delimiter')).toContainText('Comma');

    await page.getByTestId('btn-headers').click();
    await waitIdle(page);
    await page.getByTestId('btn-trim').click();
    await waitIdle(page);
    await page.getByTestId('btn-blank-rows').click();
    await expectRows(page, 12, 9);
    await page.getByTestId('btn-blank-cols').click();
    await expectRows(page, 12, 8);

    const dedupe = await openPanel(page, 'panel-dedupe');
    await dedupe.getByRole('checkbox', { name: '3 · Email', exact: true }).check();
    await dedupe.getByTestId('dedupe-ci').check();
    await page.getByTestId('btn-dedupe').click();
    await expectRows(page, 10, 8);

    await expect(page.getByTestId('stat-dupes')).toContainText('2');
    await expect(page.getByTestId('stat-blank-rows')).toContainText('3');
    await expect(page.getByTestId('stat-blank-cols')).toContainText('1');
    await expect(page.getByTestId('stat-trimmed')).toContainText('8');
    await expect(page.getByTestId('oplog-step')).toHaveCount(5);
    await expect(page.getByTestId('oplog')).toContainText('Remove duplicates by Email (trimmed, case-insensitive)');

    // header renamed in grid
    await expect(page.getByRole('columnheader').first()).toContainText('Customer ID');

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('btn-export').click()]);
    expect(download.suggestedFilename()).toBe('contacts-messy.clean.csv');
    const text = await readFile((await download.path())!, 'utf8');

    // Same pipeline through the pure core must give byte-identical output.
    const ref = applySteps(loadCsvBytes(exampleBytes('contacts-messy.csv')).table, [
      { kind: 'cleanHeaders', options: { trim: true, collapseWhitespace: true, snakeCase: false, dedupe: true, fillEmpty: true } },
      { kind: 'trimCells' },
      { kind: 'removeBlankRows' },
      { kind: 'removeBlankColumns' },
      { kind: 'dedupe', options: { keyColumns: [2], trim: true, caseInsensitive: true } },
    ]).table;
    expect(text).toBe(toCsv(ref, { delimiter: ',', bom: true }));
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).split('\r\n');
    expect(lines[0]).toBe('Customer ID,Full Name,Email,Email_2,Signup Date,Plan,Monthly Spend,Notes');
    expect(lines[1]).toBe('1001,Ada Lovelace,ada@example.com,ADA@EXAMPLE.COM,2026-01-04,Pro,49.00,');
    expect(text).toContain('"Prefers email, not phone"');
    expect(text).toContain('"Multi-line\nnote"');
    expect(text).not.toContain('1002,grace hopper');
    expect(errors).toEqual([]);
  });

  test('filter, delete rules, header-click sort, undo and reset', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await openFile(page, examplePath('contacts-messy.csv'));
    await expectRows(page, 15, 9);
    await page.getByTestId('btn-blank-rows').click();
    await expectRows(page, 12, 9);

    // Delete rules: Notes contains "test" OR Email matches /@example$/
    const del = await openPanel(page, 'panel-delete');
    const c0 = del.getByTestId('delete-cond-0');
    await c0.getByLabel('Column').selectOption({ label: '9 · Notes' });
    await c0.getByLabel('Operator').selectOption('contains');
    await c0.getByLabel('Value').fill('test');
    await del.getByRole('button', { name: '+ condition' }).click();
    const c1 = del.getByTestId('delete-cond-1');
    await c1.getByLabel('Column').selectOption({ label: '3 · Email' });
    await c1.getByLabel('Operator').selectOption('regex');
    await c1.getByLabel('Value').fill('@example$');
    await del.getByRole('button', { name: 'any' }).click();
    await page.getByTestId('delete-apply').click();
    await expectRows(page, 10, 9);
    await expect(page.getByTestId('oplog')).toContainText('Delete rows where Notes contains "test" OR Email matches regex /@example$/');

    // Filter: Monthly Spend > 40
    const filter = await openPanel(page, 'panel-filter');
    const f0 = filter.getByTestId('filter-cond-0');
    await f0.getByLabel('Column').selectOption({ label: '7 · Monthly Spend' });
    await f0.getByLabel('Operator').selectOption('gt');
    await f0.getByLabel('Value').fill('40');
    await page.getByTestId('filter-apply').click();
    await expectRows(page, 9, 9);
    await expect(page.getByTestId('stat-deleted')).toContainText('3');

    // Click "Monthly Spend" header twice -> descending numeric sort, replacing the first sort step
    const spend = page.getByRole('columnheader', { name: /Monthly Spend/ });
    await spend.click();
    await waitIdle(page);
    await spend.click();
    await waitIdle(page);
    await expect(spend).toHaveAttribute('aria-sort', 'descending');
    await expect(page.getByTestId('oplog-step')).toHaveCount(4);
    const firstCells = page.locator('.grid-row[aria-rowindex="2"] .grid-cell');
    await expect(firstCells.nth(1)).toHaveText('Margaret Hamilton'); // 1,250.00 is the largest

    // Invalid regex surfaces an error and adds no step
    const f = filter.getByTestId('filter-cond-0');
    await f.getByLabel('Operator').selectOption('regex');
    await f.getByLabel('Value').fill('([');
    await page.getByTestId('filter-apply').click();
    await expect(page.getByTestId('statusline')).toContainText('Invalid regular expression');
    await expect(page.getByTestId('oplog-step')).toHaveCount(4);

    await page.getByTestId('btn-undo').click();
    await expect(page.getByTestId('oplog-step')).toHaveCount(3);
    await expectRows(page, 9, 9);
    await page.keyboard.press('Control+z');
    await expectRows(page, 10, 9);
    await page.getByTestId('btn-reset').click();
    await expectRows(page, 15, 9);
    await expect(page.getByTestId('oplog-step')).toHaveCount(0);
    expect(errors.filter((e) => !e.includes('Invalid regular expression'))).toEqual([]);
  });

  test('sample buttons and semicolon export option', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: /sales-semicolon\.csv/ }).click();
    await expectRows(page, 6, 5);
    await expect(page.getByTestId('detected-delimiter')).toContainText('Semicolon');
    await page.getByTestId('btn-dedupe').click();
    await expectRows(page, 5, 5);
    await page.getByTestId('export-delimiter').selectOption(';');
    await page.getByTestId('export-bom').uncheck();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('btn-export').click()]);
    const text = await readFile((await download.path())!, 'utf8');
    expect(text.split('\r\n')[0]).toBe('Region;Product;Units;Revenue (EUR);Quarter');
    expect(text.split('\r\n')[1]).toBe('Nord;Widget A;120;1.440,00;Q1');
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(text.trimEnd().split('\r\n')).toHaveLength(6);
  });
});
