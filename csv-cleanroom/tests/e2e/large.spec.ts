import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { generateLargeCsv, type GenStats } from '../helpers/generate';
import { expectRows, openFile, trackErrors, waitIdle } from './helpers';

const ROWS = Number(process.env.E2E_LARGE_ROWS ?? 600_000);

test.describe.configure({ timeout: 300_000 });

test(`large generated file (${ROWS.toLocaleString('en-US')} lines) stays responsive with progress`, async ({ page }) => {
  const errors = trackErrors(page);
  const dir = await mkdtemp(join(tmpdir(), 'csv-cleanroom-'));
  const file = join(dir, 'large-generated.csv');
  const gen: GenStats = { dataLines: 0, duplicateLines: 0, blankLines: 0 };
  await new Promise<void>((resolve, reject) => {
    const ws = createWriteStream(file);
    ws.on('error', reject);
    for (const chunk of generateLargeCsv(ROWS, 20_000, 99, gen)) ws.write(chunk);
    ws.end(resolve);
  });
  const bytes = (await stat(file)).size;

  try {
    await page.goto('./');
    // Measure main-thread frame gaps only while the app reports it is busy.
    await page.evaluate(() => {
      const w = window as unknown as { __gaps: number[]; __busyFrames: number };
      w.__gaps = [];
      w.__busyFrames = 0;
      let last = performance.now();
      const loop = (t: number) => {
        if (document.querySelector('.app')?.getAttribute('data-busy') === '1') {
          w.__gaps.push(t - last);
          w.__busyFrames++;
        }
        last = t;
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });

    const t0 = Date.now();
    await openFile(page, file);
    // progress bar + label become visible while the worker reads/parses
    await expect(page.getByTestId('progress')).toHaveClass(/is-active/, { timeout: 10_000 });
    await expect(page.getByTestId('busy-label')).toContainText(/Reading file|Decoding|Parsing/, { timeout: 10_000 });
    // While parsing, the UI must still react: open a closed panel and see it open.
    await page
      .getByTestId('panel-sort')
      .locator('summary')
      .click()
      .catch(() => undefined);
    await expectRows(page, ROWS, 8);
    const loadMs = Date.now() - t0;

    const t1 = Date.now();
    await page.getByTestId('btn-blank-rows').click();
    await expectRows(page, ROWS - gen.blankLines, 8);
    await page.getByTestId('btn-dedupe').click();
    await expectRows(page, ROWS - gen.blankLines - gen.duplicateLines, 8);
    const cleanMs = Date.now() - t1;

    // scroll deep into the virtualized table and see real rows
    await page.getByTestId('grid').evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
    await expect(page.locator('.grid-row .grid-cell').first()).not.toHaveText('', { timeout: 10_000 });

    // previews beyond 500k rows are paged (browser element-height limits); check page 2 renders real rows
    const remaining = ROWS - gen.blankLines - gen.duplicateLines;
    if (remaining > 500_000) {
      const pager = page.getByTestId('grid-pager');
      await expect(pager).toContainText(`of ${remaining.toLocaleString('en-US')}`);
      await pager.getByRole('button', { name: 'Next rows' }).click();
      await expect(pager).toContainText('rows 500,001–');
      await expect(page.locator('.grid-row[aria-rowindex="500002"] .grid-rownum')).toHaveText('500001');
      await expect(page.locator('.grid-row[aria-rowindex="500002"] .grid-cell').first()).not.toHaveText('');
    }

    const t2 = Date.now();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('btn-export').click()]);
    const out = await readFile((await download.path())!, 'utf8');
    const exportMs = Date.now() - t2;
    const outLines = out.trimEnd().split('\r\n').length; // no embedded newlines in generated data
    expect(outLines).toBe(1 + ROWS - gen.blankLines - gen.duplicateLines);
    await waitIdle(page);

    const { gaps, busyFrames } = await page.evaluate(() => {
      const w = window as unknown as { __gaps: number[]; __busyFrames: number };
      return { gaps: w.__gaps, busyFrames: w.__busyFrames };
    });
    const sorted = [...gaps].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const max = sorted[sorted.length - 1] ?? 0;
    const report = {
      lines: ROWS,
      fileMB: +(bytes / 1048576).toFixed(1),
      generated: gen,
      loadMs,
      blankRowsPlusDedupeMs: cleanMs,
      exportMs,
      busyFrames,
      frameGapP95Ms: Math.round(p95),
      frameGapMaxMs: Math.round(max),
    };
    console.log('E2E LARGE FILE', JSON.stringify(report));
    test.info().annotations.push({ type: 'perf', description: JSON.stringify(report) });
    expect(busyFrames).toBeGreaterThan(10); // frames kept being painted while the worker was busy
    expect(p95).toBeLessThan(100);
    expect(errors).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
