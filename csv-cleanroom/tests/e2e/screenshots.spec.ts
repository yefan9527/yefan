import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { examplePath, expectRows, openFile, openPanel, waitIdle } from './helpers';

// Only `npm run screenshots` (UPDATE_SCREENSHOTS=1) overwrites the README images;
// regular e2e runs still exercise the desktop + mobile layouts but write to test-results/.
const dir = process.env.UPDATE_SCREENSHOTS ? '../../docs/screenshots/' : '../../test-results/screenshots/';
const shot = (name: string) => fileURLToPath(new URL(`${dir}${name}`, import.meta.url));

test.describe('screenshots for README', () => {
  test('desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await page.screenshot({ path: shot('desktop-landing.png') });
    await openFile(page, examplePath('contacts-messy.csv'));
    await expectRows(page, 15, 9);
    await page.screenshot({ path: shot('desktop-loaded.png') });
    await page.getByTestId('btn-headers').click();
    await waitIdle(page);
    await page.getByTestId('btn-trim').click();
    await waitIdle(page);
    await page.getByTestId('btn-blank-rows').click();
    await waitIdle(page);
    await page.getByTestId('btn-blank-cols').click();
    await waitIdle(page);
    const dedupe = await openPanel(page, 'panel-dedupe');
    await dedupe.getByRole('checkbox', { name: '3 · Email', exact: true }).check();
    await dedupe.getByTestId('dedupe-ci').check();
    await page.getByTestId('btn-dedupe').click();
    await expectRows(page, 10, 8);
    await page.getByRole('columnheader', { name: /Monthly Spend/ }).click();
    await waitIdle(page);
    await page.getByRole('columnheader', { name: /Monthly Spend/ }).click();
    await waitIdle(page);
    await page.locator('.tools').evaluate((el) => (el.scrollTop = 0));
    await page.getByTestId('grid').evaluate((el) => (el.scrollLeft = 0));
    await page.mouse.move(0, 0);
    await page.screenshot({ path: shot('desktop-cleaned.png') });
  });

  test('desktop GBK', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./');
    await openFile(page, examplePath('gbk-chinese.csv'));
    await expectRows(page, 7, 5);
    await page.screenshot({ path: shot('desktop-gbk.png') });
  });

  test('mobile', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto('./');
    await page.screenshot({ path: shot('mobile-landing.png') });
    await openFile(page, examplePath('contacts-messy.csv'));
    await expectRows(page, 15, 9);
    await page.getByTestId('btn-blank-rows').click();
    await waitIdle(page);
    await page.getByTestId('btn-dedupe').click();
    await expect(page.getByTestId('stat-dupes')).toContainText('1');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: shot('mobile-workbench.png') });
    await page.getByTestId('panel-clean').scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot('mobile-tools.png') });
    await page.getByTestId('oplog').scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot('mobile-steps.png') });
    await ctx.close();
  });
});
