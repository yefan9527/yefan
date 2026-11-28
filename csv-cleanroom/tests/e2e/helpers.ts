import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

export const examplePath = (name: string) => fileURLToPath(new URL(`../../examples/${name}`, import.meta.url));
export const exampleBytes = (name: string) => new Uint8Array(readFileSync(examplePath(name)));

/** Fail the test on any uncaught page error or console error. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export async function openFile(page: Page, path: string) {
  await page.getByTestId('file-input').setInputFiles(path);
}

export async function waitIdle(page: Page) {
  await expect(page.locator('.app')).not.toHaveAttribute('data-busy', '1');
}

export async function expectRows(page: Page, rows: number, cols?: number) {
  await expect(page.getByTestId('row-count')).toHaveText(new RegExp(`^${rows.toLocaleString('en-US')} rows × ${cols ?? '\\d+'} columns$`));
}

export async function openPanel(page: Page, testId: string) {
  const panel = page.getByTestId(testId);
  if ((await panel.getAttribute('open')) === null) await panel.locator('summary').click();
  return panel;
}
