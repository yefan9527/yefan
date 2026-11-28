import { test, expect } from '@playwright/test';
import sharp from 'sharp';
import { unzipSync } from 'fflate';
import { scanMetadata } from '../../src/lib/metadata';
import {
  card,
  downloadFrom,
  fixtureBytes,
  isJpeg,
  isPng,
  isWebp,
  jpegMarkers,
  open,
  upload,
  waitSettled,
} from './helpers';

test.describe('ImageDiet (production build served at /yefan/imagediet/)', () => {
  test('loads under the GitHub Pages sub-path, states privacy, and makes no cross-origin requests', async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const foreign: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (!['blob:', 'data:'].includes(u.protocol) && u.origin !== origin) foreign.push(r.url());
    });
    const failed: string[] = [];
    page.on('requestfailed', (r) => failed.push(r.url()));
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await open(page);
    await expect(page).toHaveTitle(/ImageDiet/);
    await expect(page.getByTestId('privacy-note')).toContainText('100% local');
    // CSP that forbids connecting anywhere but our own origin is in the built page
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toContain("connect-src 'self'");

    await upload(page, ['photo-exif.jpg', 'graphic.png', 'photo.webp']);
    await waitSettled(page, 3);
    await expect(page.locator('[data-testid="file-card"][data-status="done"]')).toHaveCount(3);

    expect(foreign, 'requests to other origins').toEqual([]);
    expect(failed, 'failed requests').toEqual([]);
    expect(errors, 'page errors').toEqual([]);
  });

  test('JPEG compression: smaller, valid JPEG, and EXIF/GPS stripped', async ({ page }) => {
    const original = fixtureBytes('photo-exif.jpg');
    // Precondition: the fixture really carries EXIF with GPS
    expect(scanMetadata(original)).toMatchObject({ exif: true, gps: true });
    expect(jpegMarkers(original)).toContain(0xe1);

    await open(page);
    await upload(page, ['photo-exif.jpg']);
    await waitSettled(page, 1);
    const c = card(page, 'photo-exif.jpg');
    await expect(c).toHaveAttribute('data-status', 'done');
    await expect(c.getByTestId('savings')).toHaveText(/^−\d/);
    await expect(c.getByTestId('metadata-stripped')).toContainText('GPS + EXIF removed');

    const { name, bytes } = await downloadFrom(page, c.getByTestId('download'));
    expect(name).toBe('photo-exif.jpg');
    expect(isJpeg(bytes)).toBe(true);
    expect(bytes.length).toBeLessThan(original.length);

    // No APP1 segment at all (no EXIF, no XMP), and our detector agrees
    expect(jpegMarkers(bytes)).not.toContain(0xe1);
    expect(scanMetadata(bytes)).toMatchObject({ exif: false, gps: false, xmp: false });

    // An independent decoder (libvips via sharp) can read it and sees no EXIF
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([1200, 800]);
    expect(meta.exif).toBeUndefined();
    console.log(`JPEG: ${original.length} → ${bytes.length} bytes (${((1 - bytes.length / original.length) * 100).toFixed(1)}% smaller)`);
  });

  test('PNG optimisation is lossless and smaller; PNG → JPEG conversion works', async ({ page }) => {
    const original = fixtureBytes('graphic.png');
    await open(page);
    await upload(page, ['graphic.png']);
    await waitSettled(page, 1);
    const { name, bytes } = await downloadFrom(page, card(page, 'graphic.png').getByTestId('download'));
    expect(name).toBe('graphic.png');
    expect(isPng(bytes)).toBe(true);
    expect(bytes.length).toBeLessThan(original.length);
    // Pixel-identical to the input
    const a = await sharp(original).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const b = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([b.info.width, b.info.height]).toEqual([640, 480]);
    expect(Buffer.compare(a.data, b.data)).toBe(0);
    console.log(`PNG: ${original.length} → ${bytes.length} bytes, pixels identical`);

    // Convert the same file to JPEG
    await page.getByTestId('format-jpeg').click();
    await expect(card(page, 'graphic.png').locator('.frame-edge')).toContainText('JPEG', { timeout: 30_000 });
    await waitSettled(page, 1);
    const jpg = await downloadFrom(page, card(page, 'graphic.png').getByTestId('download'));
    expect(jpg.name).toBe('graphic.jpg');
    expect(isJpeg(jpg.bytes)).toBe(true);
    expect((await sharp(jpg.bytes).metadata()).format).toBe('jpeg');
  });

  test('WebP conversion produces real WebP files (magic bytes + decoder)', async ({ page }) => {
    await open(page);
    await page.getByTestId('format-webp').click();
    await upload(page, ['photo-exif.jpg', 'graphic.png']);
    await waitSettled(page, 2);
    for (const [input, output] of [
      ['photo-exif.jpg', 'photo-exif.webp'],
      ['graphic.png', 'graphic.webp'],
    ]) {
      const { name, bytes } = await downloadFrom(page, card(page, input).getByTestId('download'));
      expect(name).toBe(output);
      expect(isWebp(bytes), `${output} magic`).toBe(true);
      expect(Buffer.from(bytes.subarray(0, 4)).toString('latin1')).toBe('RIFF');
      expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length); // RIFF size field is consistent
      const meta = await sharp(bytes).metadata();
      expect(meta.format).toBe('webp');
      expect(scanMetadata(bytes).exif).toBe(false);
      expect(bytes.length).toBeLessThan(fixtureBytes(input).length);
    }
  });

  test('resize: max size and percentage keep the aspect ratio', async ({ page }) => {
    await open(page);
    await page.getByTestId('resize-fit').click();
    await page.getByTestId('max-width').fill('300');
    await page.getByTestId('max-height').fill('');
    await upload(page, ['photo-exif.jpg']);
    await waitSettled(page, 1);
    let out = await downloadFrom(page, card(page, 'photo-exif.jpg').getByTestId('download'));
    let meta = await sharp(out.bytes).metadata();
    expect([meta.width, meta.height]).toEqual([300, 200]);
    await expect(card(page, 'photo-exif.jpg')).toContainText('1200×800 → 300×200');

    await page.getByTestId('resize-percent').click();
    await page.getByTestId('resize-percent-value').fill('50');
    // settings change re-processes the existing file
    await expect(card(page, 'photo-exif.jpg')).toContainText('1200×800 → 600×400', { timeout: 30_000 });
    await upload(page, ['graphic.png']);
    await waitSettled(page, 2);
    out = await downloadFrom(page, card(page, 'graphic.png').getByTestId('download'));
    meta = await sharp(out.bytes).metadata();
    expect([meta.width, meta.height]).toEqual([320, 240]);
    out = await downloadFrom(page, card(page, 'photo-exif.jpg').getByTestId('download'));
    meta = await sharp(out.bytes).metadata();
    expect([meta.width, meta.height]).toEqual([600, 400]);
  });

  test('batch of several files + ZIP download with correct count and types', async ({ page }) => {
    await open(page);
    await upload(page, ['photo-exif.jpg', 'graphic.png', 'photo.webp']);
    await page.getByTestId('file-input').setInputFiles([
      { name: 'second.jpg', mimeType: 'image/jpeg', buffer: fixtureBytes('photo-exif.jpg') },
      { name: 'photo-exif.jpg', mimeType: 'image/jpeg', buffer: fixtureBytes('photo-exif.jpg') },
    ]);
    await waitSettled(page, 5);
    await expect(page.locator('[data-testid="file-card"][data-status="done"]')).toHaveCount(5);
    await expect(page.getByTestId('summary-percent')).toHaveText(/^−\d/);
    await expect(page.getByTestId('download-zip')).toHaveText(/Download ZIP \(5\)/);

    const { name, bytes } = await downloadFrom(page, page.getByTestId('download-zip'));
    expect(name).toMatch(/^imagediet-\d{8}-\d{6}\.zip$/);
    const files = unzipSync(new Uint8Array(bytes));
    const names = Object.keys(files).sort();
    expect(names).toHaveLength(5);
    expect(names).toContain('graphic.png');
    expect(names).toContain('photo.webp');
    expect(names).toContain('photo-exif.jpg');
    expect(names).toContain('photo-exif (2).jpg');
    expect(names).toContain('second.jpg');
    for (const [n, data] of Object.entries(files)) {
      if (n.endsWith('.jpg')) expect(isJpeg(data), n).toBe(true);
      if (n.endsWith('.png')) expect(isPng(data), n).toBe(true);
      if (n.endsWith('.webp')) expect(isWebp(data), n).toBe(true);
      expect(scanMetadata(data).exif, `${n} has no EXIF`).toBe(false);
    }
  });

  test('failures are reported per file and do not stop the batch', async ({ page }) => {
    await open(page);
    await upload(page, ['corrupt.jpg', 'photo-exif.jpg', 'broken-data.png', 'huge.png', 'notes.txt.jpg', 'graphic.png']);
    await waitSettled(page, 6);

    await expect(card(page, 'corrupt.jpg')).toHaveAttribute('data-status', 'error');
    await expect(card(page, 'corrupt.jpg').getByTestId('file-error')).toContainText('header is damaged');
    await expect(card(page, 'broken-data.png')).toHaveAttribute('data-status', 'error');
    await expect(card(page, 'broken-data.png').getByTestId('file-error')).toContainText('could not decode');
    await expect(card(page, 'huge.png')).toHaveAttribute('data-status', 'error');
    await expect(card(page, 'huge.png').getByTestId('file-error')).toContainText('too large to decode safely (20000×20000');
    await expect(card(page, 'notes.txt.jpg').getByTestId('file-error')).toContainText('does not contain a valid image');

    await expect(card(page, 'photo-exif.jpg')).toHaveAttribute('data-status', 'done');
    await expect(card(page, 'graphic.png')).toHaveAttribute('data-status', 'done');
    await expect(page.getByTestId('queue-status')).toContainText('4 failed');

    const { bytes } = await downloadFrom(page, page.getByTestId('download-zip'));
    expect(Object.keys(unzipSync(new Uint8Array(bytes))).sort()).toEqual(['graphic.png', 'photo-exif.jpg']);

    // Removing a failed file works and the app stays usable
    await card(page, 'huge.png').getByRole('button', { name: 'Remove huge.png' }).click();
    await expect(page.getByTestId('file-card')).toHaveCount(5);
  });

  test('bigger outputs are flagged and the original can be kept', async ({ page }) => {
    const original = fixtureBytes('tiny.webp');
    await open(page);
    await page.getByTestId('format-png').click();
    await upload(page, ['tiny.webp']);
    await waitSettled(page, 1);
    const c = card(page, 'tiny.webp');
    await expect(c.getByTestId('larger-warning')).toBeVisible();
    await expect(c.getByTestId('savings')).toHaveText(/^\+/);

    const converted = await downloadFrom(page, c.getByTestId('download'));
    expect(converted.name).toBe('tiny.png');
    expect(converted.bytes.length).toBeGreaterThan(original.length);

    await c.getByTestId('keep-original').click();
    await expect(c.getByTestId('savings')).toHaveText('Original kept');
    const kept = await downloadFrom(page, c.getByTestId('download'));
    expect(kept.name).toBe('tiny.webp');
    expect(Buffer.compare(kept.bytes, original)).toBe(0);

    // Switch back, then use the global "keep original when bigger" setting
    await c.getByTestId('use-output').click();
    await expect(c.getByTestId('savings')).toHaveText(/^\+/);
  });

  test('global "keep original when bigger" applies automatically', async ({ page }) => {
    await open(page);
    await page.getByTestId('format-png').click();
    await page.locator('label.switch').click();
    await expect(page.getByTestId('keep-original-toggle')).toBeChecked();
    await upload(page, ['tiny.webp', 'graphic.png']);
    await waitSettled(page, 2);
    await expect(card(page, 'tiny.webp').getByTestId('savings')).toHaveText('Original kept');
    await expect(card(page, 'graphic.png').getByTestId('savings')).toHaveText(/^−/);
    const { bytes } = await downloadFrom(page, page.getByTestId('download-zip'));
    const files = unzipSync(new Uint8Array(bytes));
    expect(Object.keys(files).sort()).toEqual(['graphic.png', 'tiny.webp']);
  });

  test('changing quality re-processes the queue', async ({ page }) => {
    await open(page);
    await upload(page, ['photo-exif.jpg']);
    await waitSettled(page, 1);
    const first = await downloadFrom(page, card(page, 'photo-exif.jpg').getByTestId('download'));
    await page.getByTestId('quality').fill('30');
    await expect(page.getByTestId('quality-value')).toHaveText('30');
    await expect
      .poll(async () => (await downloadFrom(page, card(page, 'photo-exif.jpg').getByTestId('download'))).bytes.length, {
        timeout: 30_000,
      })
      .toBeLessThan(first.bytes.length);
  });

  test('drag & drop and clipboard paste add files', async ({ page }) => {
    await open(page);
    const jpg = fixtureBytes('photo-exif.jpg').toString('base64');
    const png = fixtureBytes('graphic.png').toString('base64');

    // Drop onto the page
    const dt = await page.evaluateHandle((b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const d = new DataTransfer();
      d.items.add(new File([bin], 'dropped.jpg', { type: 'image/jpeg' }));
      return d;
    }, jpg);
    await page.dispatchEvent('[data-testid="dropzone"]', 'dragenter', { dataTransfer: dt });
    await expect(page.getByTestId('drop-overlay')).toBeVisible();
    await page.dispatchEvent('[data-testid="dropzone"]', 'drop', { dataTransfer: dt });
    await expect(page.getByTestId('drop-overlay')).toBeHidden();
    await waitSettled(page, 1);
    await expect(card(page, 'dropped.jpg')).toHaveAttribute('data-status', 'done');

    // Paste a screenshot-like clipboard image (browsers name these "image.png")
    await page.evaluate((b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const d = new DataTransfer();
      d.items.add(new File([bin], 'image.png', { type: 'image/png' }));
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, png);
    await waitSettled(page, 2);
    const pasted = page.locator('[data-testid="file-card"][data-name^="pasted-"]');
    await expect(pasted).toHaveCount(1);
    await expect(pasted).toHaveAttribute('data-status', 'done');
  });

  test('before/after comparison: slider and side-by-side', async ({ page }) => {
    await open(page);
    await upload(page, ['photo-exif.jpg', 'photo.webp']);
    await waitSettled(page, 2);
    await card(page, 'photo-exif.jpg').getByTestId('compare').click();
    const modal = page.getByTestId('compare-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('img')).toHaveCount(2);
    // both images actually decoded
    for (const img of await modal.getByRole('img').all()) {
      expect(await img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(1200);
    }
    await modal.getByTestId('compare-slider').fill('20');
    await expect(modal.locator('.after-clip')).toHaveAttribute('style', /inset\(0px 0px 0px 20%\)|inset\(0 0 0 20%\)/);
    await modal.getByTestId('mode-side').click();
    await expect(modal.locator('.side .stage')).toHaveCount(2);
    await expect(modal).toContainText('After');
    await page.keyboard.press('ArrowRight');
    await expect(modal.locator('h2')).toHaveText('photo.webp');
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
  });

  test('main-thread fallback engine (no OffscreenCanvas workers) also works', async ({ page }) => {
    await open(page, '?engine=main');
    await page.getByTestId('format-webp').click();
    await upload(page, ['photo-exif.jpg', 'corrupt.jpg']);
    await waitSettled(page, 2);
    await expect(card(page, 'corrupt.jpg')).toHaveAttribute('data-status', 'error');
    const { bytes } = await downloadFrom(page, card(page, 'photo-exif.jpg').getByTestId('download'));
    expect(isWebp(bytes)).toBe(true);
  });
});
