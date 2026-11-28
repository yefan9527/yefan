import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { examplePath, expectRows, openFile, trackErrors, waitIdle } from './helpers';

test('imports a GBK-encoded Chinese CSV, cleans it and exports UTF-8', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('./');
  await openFile(page, examplePath('gbk-chinese.csv'));
  await expectRows(page, 7, 5);
  await expect(page.getByTestId('detected-encoding')).toContainText('gb18030');
  const headers = page.getByRole('columnheader');
  await expect(headers.nth(0)).toContainText('编号');
  await expect(headers.nth(1)).toContainText('姓名');
  await expect(page.locator('.grid-row[aria-rowindex="2"] .grid-cell').nth(1)).toHaveText('张三');
  await expect(page.getByTestId('warn-replacement')).toHaveCount(0);

  // Manual override to a wrong encoding shows mojibake, then back to auto restores it
  await page.getByTestId('select-encoding').selectOption('windows-1252');
  await page.getByTestId('reparse').click();
  await waitIdle(page);
  await expect(page.getByTestId('detected-encoding')).toContainText('windows-1252');
  await expect(headers.nth(1)).not.toContainText('姓名');
  await page.getByTestId('select-encoding').selectOption('auto');
  await page.getByTestId('reparse').click();
  await waitIdle(page);
  await expect(headers.nth(1)).toContainText('姓名');

  await page.getByTestId('btn-blank-rows').click();
  await page.getByTestId('btn-dedupe').click();
  await expectRows(page, 5, 5);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('btn-export').click()]);
  const text = await readFile((await download.path())!, 'utf8');
  expect(text.startsWith('\uFEFF编号,姓名,城市,手机号,备注\r\n1,张三,北京,13800000001,VIP客户\r\n')).toBe(true);
  expect(text).toContain('“引号”与，全角逗号');
  expect(errors).toEqual([]);
});

test('imports UTF-16 LE (BOM) tab-separated text', async ({ page }) => {
  await page.goto('./');
  await openFile(page, examplePath('utf16le-bom.txt'));
  await expectRows(page, 3, 3);
  await expect(page.getByTestId('detected-encoding')).toContainText('utf-16le');
  await expect(page.getByTestId('detected-delimiter')).toContainText('Tab');
  await expect(page.getByRole('columnheader').nth(0)).toContainText('名前');
});

test('imports Windows-1252 text and flags invalid UTF-8 bytes when forced', async ({ page }) => {
  await page.goto('./');
  await openFile(page, examplePath('latin1-windows1252.csv'));
  await expectRows(page, 3, 3);
  await expect(page.getByTestId('detected-encoding')).toContainText('windows-1252');
  await expect(page.locator('.grid-row[aria-rowindex="2"] .grid-cell').nth(2)).toHaveText('café crème');
  await page.getByTestId('select-encoding').selectOption('utf-8');
  await page.getByTestId('reparse').click();
  await expect(page.getByTestId('warn-replacement')).toBeVisible();
});
