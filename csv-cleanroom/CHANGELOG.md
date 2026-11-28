# Changelog

All notable changes to CSV Cleanroom are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-11-28

### Added
- First release of the in-browser, local-only CSV cleaning workbench.
- CSV import by drag & drop or file picker, with four built-in sample files.
- Delimiter auto-detection (comma, semicolon, tab, pipe) with manual override.
- Encoding detection: UTF-8 BOM, UTF-16 LE/BE (BOM or NUL pattern), strict UTF-8,
  and a GB18030/GBK vs Windows-1252 heuristic. Manual override covers UTF-8, UTF-16,
  GB18030, GBK, Big5, Shift_JIS, EUC-KR and Windows-1252. Invalid bytes are replaced
  and counted.
- Virtualized 2-D preview grid fed block-by-block from a Web Worker, with paging
  beyond 500k rows.
- Cleaning steps: duplicate removal (exact or by key columns, trim and case options),
  blank row and blank column removal, header cleaning (trim, collapse, snake_case,
  fill empty, dedupe names), cell trimming.
- Numeric-aware stable sort (panel or header click), filters and combinable delete
  rules (contains, equals, starts/ends with, empty, regex, numeric comparisons;
  AND/OR).
- Export with chosen delimiter, CRLF or LF, optional UTF-8 BOM, optional
  quote-all, serialised in chunks in the worker.
- Before/after statistics, numbered operation log with per-step counts and
  timings, undo (button and Ctrl/⌘+Z) and reset.
- Chunked processing with progress reporting for large files (tested at 107 MB /
  1.2M rows).
- Strict Content-Security-Policy in production builds.
- Vitest unit suite (92 tests) and Playwright end-to-end suite (11 tests, real
  Chromium, served from the GitHub Pages sub-path).
