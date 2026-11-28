# Contributing to CSV Cleanroom

Thanks for helping. CSV Cleanroom lives in the `csv-cleanroom/` folder of the
[yefan9527/yefan](https://github.com/yefan9527/yefan) monorepo.

## Ground rules

1. **Privacy first.** Never add code that sends user data anywhere: no analytics,
   remote fonts, CDNs or telemetry. The production CSP (`vite.config.ts`) must stay
   `default-src 'self'`.
2. **Logic lives in `src/core/`.** Keep it pure TypeScript with no DOM, React or
   worker APIs, so it runs under Vitest in Node. The UI (`src/ui/`, `src/App.tsx`)
   and the worker (`src/worker/`) only orchestrate.
3. **Never mutate tables in place.** Operations return new tables and share
   unchanged rows (copy-on-write). The worker keeps earlier results for undo.
4. **Anything that loops over rows must report progress** (see `ProgressFn`) and
   must stay fast at 1M rows.
5. **Every behaviour change needs a unit test.** UI flows also need an e2e test in
   `tests/e2e/`.
6. Don't commit large generated files. Generate them at test time
   (`tests/helpers/generate.ts`).

## Setup

```bash
cd csv-cleanroom
npm ci
npx playwright install chromium   # once; add --with-deps on a fresh Linux box
npm run dev
```

## Checks (run before opening a PR)

```bash
npm run typecheck
npm run test:unit
npm run build
npm run test:e2e      # serves dist/ under /yefan/csv-cleanroom/
# or all of the above:
npm run ci
```

If you change the UI, refresh the README images with `npm run screenshots` and
check the PNGs in `docs/screenshots/`.

Formatting follows `.prettierrc` (`npx prettier --write src tests`).

## Adding a cleaning step

1. Add the step shape to `Step` in `src/core/types.ts`.
2. Implement it as a pure function in `src/core/operations.ts`.
3. Wire it into `applyStep`, `describeStep` and (if it removes things) `StepStats`
   and `sumStats` in `src/core/pipeline.ts`.
4. Add a control in `src/ui/Panels.tsx` that calls `onStep(...)`.
5. Add tests to `tests/unit/` and, for UI flows, `tests/e2e/`.
6. Add a line to `CHANGELOG.md` under an `Unreleased` heading.

## Reporting bugs

Open an issue with the browser, the file size, the detected encoding and
delimiter (shown under **Source**), and, if possible, a small anonymised sample
file that reproduces the problem. Please don't attach real personal data.
