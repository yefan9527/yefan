import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page } from '@playwright/test';

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
export const fixture = (name: string) => join(FIXTURES, name);
export const fixtureBytes = (name: string) => readFileSync(fixture(name));

export async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`./${query}`);
  await expect(page.getByTestId('privacy-note')).toBeVisible();
}

export async function upload(page: Page, names: string[]): Promise<void> {
  await page.getByTestId('file-input').setInputFiles(names.map(fixture));
}

export function card(page: Page, name: string): Locator {
  return page.locator(`[data-testid="file-card"][data-name="${name}"]`);
}

/** Wait until every card is done or failed. */
export async function waitSettled(page: Page, expectedCount?: number): Promise<void> {
  if (expectedCount !== undefined) {
    await expect(page.getByTestId('file-card')).toHaveCount(expectedCount);
  }
  await expect
    .poll(
      async () =>
        page
          .getByTestId('file-card')
          .evaluateAll((els) => els.every((e) => ['done', 'error'].includes((e as HTMLElement).dataset.status ?? ''))),
      { timeout: 60_000 },
    )
    .toBe(true);
}

export async function downloadFrom(page: Page, trigger: Locator): Promise<{ name: string; bytes: Buffer }> {
  const [download] = await Promise.all([page.waitForEvent('download'), trigger.click()]);
  const path = await download.path();
  if (!path) throw new Error('download failed');
  return { name: download.suggestedFilename(), bytes: readFileSync(path) };
}

export function isJpeg(b: Uint8Array): boolean {
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9;
}
export function isPng(b: Uint8Array): boolean {
  return Buffer.from(b.subarray(0, 8)).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}
export function isWebp(b: Uint8Array): boolean {
  const s = Buffer.from(b.subarray(0, 12)).toString('latin1');
  return s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP';
}

/** List every JPEG marker segment before the image data (SOS). */
export function jpegMarkers(b: Uint8Array): number[] {
  const markers: number[] = [];
  let o = 2;
  while (o + 4 <= b.length && b[o] === 0xff) {
    const m = b[o + 1];
    markers.push(m);
    if (m === 0xda) break;
    o += 2 + ((b[o + 2] << 8) | b[o + 3]);
  }
  return markers;
}
