import { defineConfig, devices } from '@playwright/test';

// Never send the local test server's readiness checks through an HTTP proxy.
process.env.NO_PROXY = [process.env.NO_PROXY, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
process.env.no_proxy = process.env.NO_PROXY;

const PORT = Number(process.env.E2E_PORT ?? 47317);
/** The app is served from the same sub-path GitHub Pages uses. */
export const BASE_PATH = '/yefan/csv-cleanroom/';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}${BASE_PATH}`,
    acceptDownloads: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Serves ./dist under /yefan/csv-cleanroom/ — run `npm run build` first.
    command: `node scripts/serve-subpath.mjs --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}${BASE_PATH}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
