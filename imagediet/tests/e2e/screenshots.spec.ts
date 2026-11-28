/**
 * Captures the README screenshots from the real production build.
 * Run with `npm run screenshots` (output: docs/screenshots/*.png).
 */
import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureBytes, open, waitSettled } from './helpers';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'screenshots');

/** Photo-like demo scenes rendered from SVG, then saved as high-quality JPEGs. */
async function scene(kind: 'dusk' | 'dune' | 'lake', w = 1600, h = 1067): Promise<Buffer> {
  const palettes = {
    dusk: ['#1d2b53', '#7e2553', '#ff7a45', '#ffd29d', '#2a1b3d', '#46325d', '#11091f'],
    dune: ['#87b5e5', '#c7dcf0', '#f7e1b5', '#fff3d6', '#d9893f', '#b8662c', '#7a3f1d'],
    lake: ['#0f3d3e', '#3f7c85', '#a7d7c5', '#f4f1de', '#264653', '#2a9d8f', '#1b3a4b'],
  }[kind];
  const [s0, s1, s2, sun, m0, m1, m2] = palettes;
  const ridge = (y: number, amp: number, seed: number) => {
    let d = `M0 ${h}`;
    for (let x = 0; x <= w; x += 40) {
      const yy = y + Math.sin(x / (170 + seed * 31)) * amp + Math.sin(x / (53 + seed * 7)) * amp * 0.35;
      d += ` L${x} ${yy.toFixed(1)}`;
    }
    return `${d} L${w} ${h} Z`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${s0}"/><stop offset=".55" stop-color="${s1}"/><stop offset="1" stop-color="${s2}"/>
      </linearGradient>
      <radialGradient id="glow"><stop offset="0" stop-color="${sun}" stop-opacity=".9"/><stop offset="1" stop-color="${sun}" stop-opacity="0"/></radialGradient>
      <filter id="grain"><feTurbulence baseFrequency=".8" numOctaves="2" seed="${kind.length}"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .18 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#sky)"/>
    <circle cx="${w * 0.68}" cy="${h * 0.52}" r="${h * 0.42}" fill="url(#glow)"/>
    <circle cx="${w * 0.68}" cy="${h * 0.52}" r="${h * 0.09}" fill="${sun}"/>
    <path d="${ridge(h * 0.6, 38, 1)}" fill="${m0}" opacity=".85"/>
    <path d="${ridge(h * 0.72, 30, 2)}" fill="${m1}"/>
    <path d="${ridge(h * 0.84, 22, 3)}" fill="${m2}"/>
    <rect width="${w}" height="${h}" filter="url(#grain)" opacity=".9"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 96, chromaSubsampling: '4:4:4' }).toBuffer();
}

/** Screenshot → palette PNG (keeps the README light without visible banding). */
async function shot(page: Page, file: string) {
  const raw = await page.screenshot();
  await sharp(raw).png({ palette: true, quality: 92, effort: 10, compressionLevel: 9 }).toFile(join(OUT, file));
}

async function loadDemo(page: Page) {
  await page.getByTestId('file-input').setInputFiles([
    { name: 'dusk-ridge.jpg', mimeType: 'image/jpeg', buffer: await scene('dusk') },
    { name: 'desert-dunes.jpg', mimeType: 'image/jpeg', buffer: await scene('dune') },
    { name: 'lake-morning.jpg', mimeType: 'image/jpeg', buffer: await scene('lake') },
    { name: 'IMG_2041.jpg', mimeType: 'image/jpeg', buffer: fixtureBytes('photo-exif.jpg') },
    { name: 'poster.png', mimeType: 'image/png', buffer: fixtureBytes('graphic.png') },
    { name: 'scan-damaged.jpg', mimeType: 'image/jpeg', buffer: fixtureBytes('corrupt.jpg') },
  ]);
  await waitSettled(page, 6);
}

test.describe('README screenshots', () => {
  test('desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await shot(page, 'desktop-empty.png');

    await page.getByTestId('format-webp').click();
    await loadDemo(page);
    await page.mouse.move(0, 0);
    await shot(page, 'desktop-batch.png');

    await page.locator('[data-testid="file-card"][data-name="dusk-ridge.jpg"]').getByTestId('compare').click();
    const modal = page.getByTestId('compare-modal');
    await expect(modal).toBeVisible();
    await modal.getByTestId('compare-slider').fill('46');
    await page.waitForTimeout(300);
    await shot(page, 'desktop-compare.png');
  });

  test('mobile', async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await open(page);
    await shot(page, 'mobile-empty.png');
    await page.getByTestId('format-webp').click();
    await loadDemo(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await shot(page, 'mobile-batch.png');
    await page.locator('[data-testid="file-card"][data-name="lake-morning.jpg"]').getByTestId('compare').click();
    await expect(page.getByTestId('compare-modal')).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, 'mobile-compare.png');
    await ctx.close();
  });
});
