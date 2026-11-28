# Contributing to ImageDiet

Thanks for helping. ImageDiet lives in the `imagediet/` folder of the
[yefan9527/yefan](https://github.com/yefan9527/yefan) monorepo.

## Ground rules

- **Privacy first.** Image bytes must never leave the browser. Don't add analytics, remote fonts, CDNs or any network call. The production CSP (`connect-src 'self'`) will block them anyway, and the e2e suite fails on cross-origin requests.
- **Permissive licenses only** (MIT, BSD, Apache-2.0, ISC, zlib) for anything that ships in the bundle. If you add a runtime dependency, add it to `public/third-party-notices.txt`.
- **No fake results.** Features need tests that exercise real encoders and real files.

## Setup

```bash
cd imagediet
npm ci
npx playwright install --with-deps chromium   # once, for e2e tests
npm run dev                                    # http://localhost:5173
```

## Before opening a pull request

```bash
npm run typecheck
npm test            # Vitest unit tests
npm run test:e2e    # builds, serves dist/ under /yefan/imagediet/, runs Playwright
```

If you change the UI, refresh the README screenshots with `npm run screenshots`.
If you change the test images, edit `scripts/generate-fixtures.mjs` and run `npm run fixtures`.
Fixtures are committed and must stay small.

## Code layout

- `src/lib/`: pure, unit-tested logic (sizes, resize maths, file names, headers, metadata, ZIP, guards, worker pool).
- `src/worker/`: the image pipeline and WebAssembly codecs (runs inside Web Workers).
- `src/components/`: React UI.
- `tests/unit/`: Vitest tests. `tests/e2e/`: Playwright tests. `tests/fixtures/`: generated test images.

## Commit style

Use short, imperative commit messages, for example `fix(resize): clamp rounding overflow`.
Update `CHANGELOG.md` under an "Unreleased" heading.

## Reporting bugs

Open an issue that includes the browser and version, the input format and dimensions, and what happened.
Please don't attach private photos. If you can, reproduce the bug with a generated image.
