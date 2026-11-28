# CSV Cleanroom

**A local CSV cleaning workbench that runs in your browser. Your file is never uploaded.**

Open a messy CSV, remove duplicates, blank rows and empty columns, fix header names, trim stray whitespace, filter, sort and delete rows by rule, then download a clean UTF-8 CSV. Every step is logged and can be undone. All processing happens in a Web Worker in your tab: there is no backend, no paid API, no analytics and no third-party requests.

**Live demo:** https://yefan9527.github.io/yefan/csv-cleanroom/

![CSV Cleanroom after a cleaning session: stats strip, virtualized table and step log](docs/screenshots/desktop-cleaned.png)

---

## Features

| | |
|---|---|
| **Import** | Drag & drop or file picker (`.csv`, `.tsv`, `.txt`). Four sample files are built in. |
| **Delimiter detection** | Comma, semicolon, tab or pipe, chosen by field-count consistency across lines and quote-aware. You can override it. |
| **Encoding detection** | BOM (UTF-8, UTF-16 LE/BE), UTF-16 without a BOM (NUL-byte pattern), strict UTF-8 validation, then a GB18030/GBK vs Windows-1252 heuristic. You can override it with UTF-8, UTF-16, GB18030, GBK, Big5, Shift_JIS, EUC-KR or Windows-1252. Invalid bytes become `�` and are counted, never thrown. |
| **Preview** | A virtualized grid (rows *and* columns) that pulls only the visible rows from the worker. Padded cells are highlighted, empty cells show `·` and line breaks show `↵`. |
| **Duplicates** | Remove exact duplicate rows or rows that share selected key columns. Options: ignore surrounding spaces, case-insensitive. The first occurrence is kept. |
| **Blank rows / columns** | Remove rows where every cell is empty or whitespace. Remove columns that have no data, optionally only when the header is also empty. |
| **Headers** | Trim, collapse whitespace, optional `snake_case` (Unicode-aware, so CJK names stay intact), name empty headers `column_N`, and dedupe repeated names (`Email`, `Email_2`). |
| **Trim cells** | Trim leading/trailing whitespace (including NBSP), optionally collapsing inner runs. Reports how many cells changed. |
| **Sort** | Stable sort, ascending or descending, numeric-aware (`1,250.00`, `$3`, `12%`, `1e2`), with natural ordering for text (`file2` < `file10`). Empty cells always go last. Click a column header to sort. |
| **Filter** | Keep rows where a column *contains / does not contain / equals / does not equal / starts with / ends with / is empty / is not empty / matches regex / > ≥ < ≤ number*. Conditions combine with AND or OR. |
| **Delete rules** | The same condition builder, but matching rows are deleted. Each applied rule becomes its own step, so rules stack and each one can be undone on its own. |
| **Export** | Comma, semicolon, tab or pipe; CRLF or LF; optional UTF-8 BOM so Excel reads accents and CJK correctly; optional quoting of every field. Serialized in chunks inside the worker. |
| **Large files** | Reading, decoding, parsing, every cleaning step and export run in a Web Worker in chunks, with a progress bar. Tested with **107 MB / 1.2 million rows** in Chromium. |
| **Stats & log** | A before→after strip (rows, columns, duplicates, blank rows/columns, trimmed cells, renamed headers, filtered/deleted rows) and a numbered step log with per-step counts and timing. **Undo** (also Ctrl/⌘+Z) and **Reset**. |

## Screenshots

| Desktop — loaded | Desktop — GBK (Chinese) file |
|---|---|
| ![Loaded file](docs/screenshots/desktop-loaded.png) | ![GBK file detected as GB18030](docs/screenshots/desktop-gbk.png) |

| Landing | Mobile — workbench | Mobile — tools | Mobile — export & steps |
|---|---|---|---|
| ![Landing page](docs/screenshots/desktop-landing.png) | ![Mobile workbench](docs/screenshots/mobile-workbench.png) | ![Mobile tools](docs/screenshots/mobile-tools.png) | ![Mobile steps](docs/screenshots/mobile-steps.png) |

Playwright captures all screenshots from the production build (`npm run screenshots`).

## Installation

Requires Node.js ≥ 20 (developed with Node 22).

```bash
cd csv-cleanroom
npm ci
npm run dev          # http://localhost:5173
```

Production build and local preview from the GitHub Pages sub-path:

```bash
npm run build        # outputs dist/
npm run preview      # serves dist/ at http://127.0.0.1:47317/yefan/csv-cleanroom/
```

## Usage tutorial

### 1. Clean a messy contact list

Open `examples/contacts-messy.csv`, or click it on the start screen. The file has padded names, a duplicated customer, the same customer with different casing, blank lines, an empty unnamed column and two `Email` headers.

1. **Clean → Clean header names** renames ` Customer ID ` to `Customer ID`, `Full   Name` to `Full Name`, the second `Email` to `Email_2` and the empty header to `column_8`.
2. **Clean → Trim cell whitespace** trims 8 cells (highlighted in yellow before you click).
3. **Clean → Remove blank rows** removes 3 rows, and **Remove blank columns** removes 1.
4. **Duplicates**: tick `3 · Email`, tick *Case-insensitive*, then click **Remove duplicates**. This removes 2 rows (`ADA…`/`ada…` and `GRACE@example.com ` / `grace@example.com`).
5. **Export → Download cleaned CSV** saves `contacts-messy.clean.csv`: 10 rows × 8 columns, UTF-8 with BOM, CRLF.

### 2. Delete test accounts by rule

Open **Delete rules** and add two conditions: `Notes` *contains* `test`, and `Email` *matches regex* `@example$`. Switch *match* to **any** and click **Delete matching rows**. Rows that match either condition are deleted. If you change your mind, click **Undo**.

### 3. Keep only paying customers, highest spend first

In **Filter**, set `Monthly Spend` **>** `40` and click **Keep matching rows**. Then click the `Monthly Spend` column header twice to sort it descending. `1,250.00` sorts as a number, so Margaret Hamilton comes first. Clicking a header again replaces the previous sort step instead of stacking a new one.

### 4. Chinese (GBK) or Excel "Unicode text" files

Open `examples/gbk-chinese.csv`. It is detected as **gb18030** (GB18030 is a superset of GBK/GB2312). The export is always UTF-8, and you can add a BOM for Excel. If detection ever guesses wrong, choose an encoding under **Source**, then click **Re-read file with these settings**. `examples/utf16le-bom.txt` is the tab-separated UTF-16 format Excel produces with *Save as → Unicode Text*.

### Sample files (`examples/`)

| File | What it shows |
|---|---|
| `contacts-messy.csv` | Duplicates (exact and case/space variants), blank rows, empty column, messy and duplicate headers, quoted commas, multi-line cell |
| `sales-semicolon.csv` | Semicolon delimiter, European decimal commas, UTF-8 umlauts, one duplicate |
| `inventory-tab.tsv` | Tab-separated, an empty quantity, one duplicate |
| `orders-pipe.csv` | Pipe-separated |
| `gbk-chinese.csv` | GBK-encoded Chinese, full-width punctuation, duplicate and blank rows |
| `utf16le-bom.txt` | UTF-16 LE with BOM, tab-separated, Japanese and accented Latin |
| `latin1-windows1252.csv` | Windows-1252 (`é`, `ö`, `€`, `–`) |

To make a large test file (it is not committed): `node scripts/generate-large-csv.mjs 1000000 /tmp/big.csv` (~90 MB).

## Testing

| Command | What it runs |
|---|---|
| `npm run typecheck` | `tsc` over `src/`, `tests/` and configs (strict) |
| `npm run test:unit` | Vitest: 92 tests for the pure core (parse, delimiter detection, encodings including GBK/UTF-16/invalid bytes, dedupe, blanks, headers, trim, sort, filters, delete rules, export round-trip, a 250k-row performance test) |
| `npm run build` | Production build into `dist/` |
| `npm run test:e2e` | Playwright in real Chromium against `dist/` served under `/yefan/csv-cleanroom/` (11 tests) |
| `npm run screenshots` | Regenerates `docs/screenshots/*.png` |
| `npm run ci` | typecheck → unit → build → e2e |

First-time e2e setup: `npx playwright install chromium`. On a bare Linux box, use `npx playwright install --with-deps chromium`.

The end-to-end tests cover: importing the fixture, then header clean, trim, blank removal and key-based dedupe, then export, where the captured download must be byte-identical to the core pipeline's output. They also cover filter, delete rules, header-click sort, invalid-regex errors, undo, Ctrl+Z and reset; GBK import and export; manual encoding override; UTF-16 and Windows-1252 import; the sample buttons; that the page makes no off-origin requests and has a CSP; and a generated 600k-line, 53 MB file, where the test checks that progress shows, frames keep painting while the worker is busy, the paged preview works past 500k rows and the exported row count is exact.

### Measured performance

Measured in the development sandbox (2 vCPU ARM64 Linux, Node 22, headless Chromium 159). Your machine will differ.

| Scenario | Size | Load (read+decode+parse) | Clean | Export |
|---|---|---|---|---|
| Unit, Node, core only | 250k lines / 22.1 MB | 312 ms (decode 80, parse 229) | trim 90 ms · blank rows 15 ms · dedupe 382 ms · delete rule 109 ms · sort 140 ms | 541 ms |
| E2E, Chromium, full app | 600k lines / 53.3 MB | 1.6 s | blank rows + dedupe 1.7 s | 2.4 s |
| E2E, Chromium, full app | 1.2M lines / 107.2 MB | 3.3 s | blank rows + dedupe 3.7 s | 6.0 s |

The UI thread stayed responsive throughout. In the 600k run, frame gaps were p95 33 ms and max 67 ms while the worker was busy; in the 1.2M run, p95 33 ms and max 83 ms.

## Limits

- **Memory.** The whole table is held in the worker as JavaScript strings. Plan on roughly 5–10× the file size in RAM, and more while a step that rewrites many cells runs, because each step's result is kept for instant undo. Files up to about 100–150 MB work well on a typical desktop. Much larger files may crash the tab; the app then shows an error. Mobile browsers have far less memory.
- **Preview paging.** Browsers cap element height (about 33 M px in Chromium, about 18 M px in Firefox), so the preview shows 500,000 rows at a time with ‹ › paging. Processing and export always cover every row.
- **Encoding detection is a heuristic.** It reads a sample of the first 256 KB. Short Western texts that happen to be valid GBK, or GBK files with very little Chinese, can be misdetected; use the manual override. Output is always UTF-8.
- **The replacement-character count** includes any `U+FFFD` already present in the source.
- **The first row is the header** unless you untick it. Rows with a different field count are padded with empty cells, and the count is reported.
- Formula-like cells (`=SUM(...)`) are exported as-is, with no CSV-injection escaping. Be careful when opening untrusted data in a spreadsheet.
- There is no column type inference, no cell editing and no multi-file merge (yet).

## Privacy

- No backend exists. Building the app produces static files only.
- The file is read with the File API and processed in a Web Worker in your tab. No network request carries your data. The production build ships a strict Content-Security-Policy (`default-src 'self'`, `connect-src 'self' data: blob:`), so the page cannot contact other origins.
- There is no analytics, no fonts CDN and no cookies, and nothing is stored in `localStorage`. Closing the tab discards everything.

## Tech stack

- **TypeScript**, **React 19**, **Vite 8** (`base: './'`, ES-module Web Worker)
- **PapaParse** for RFC 4180 parsing and unparsing in chunks
- **@tanstack/react-virtual** for 2-D virtualized rendering
- WHATWG **TextDecoder** for UTF-8/16, GB18030/GBK, Big5, Shift_JIS, EUC-KR and Windows-1252
- **Vitest** for unit tests and **Playwright** for end-to-end tests in Chromium

| Runtime dependency | License |
|---|---|
| react, react-dom, scheduler | MIT |
| papaparse | MIT |
| @tanstack/react-virtual, @tanstack/virtual-core | MIT |

Dev dependencies are MIT or Apache-2.0 (TypeScript and Playwright are Apache-2.0). The one exception is `lightningcss`, which Vite uses at build time; it is MPL-2.0, and no code from it ships in the bundle.

## Directory structure

```
csv-cleanroom/
├── index.html                 # app shell
├── vite.config.ts             # base './', worker format, production CSP, vitest config
├── playwright.config.ts       # e2e against dist/ served at /yefan/csv-cleanroom/
├── src/
│   ├── core/                  # pure, framework-free, unit-tested logic
│   │   ├── encoding.ts        # BOM / UTF-16 / UTF-8 / GBK vs Windows-1252 detection, chunked decoding
│   │   ├── delimiter.ts       # quote-aware delimiter detection
│   │   ├── parse.ts           # chunked PapaParse → rectangular table
│   │   ├── load.ts            # bytes → table (detect, decode, parse)
│   │   ├── operations.ts      # trim, headers, blanks, dedupe, sort, filter, delete
│   │   ├── conditions.ts      # filter/delete condition compiler
│   │   ├── numeric.ts         # number parsing for sort and comparisons
│   │   ├── pipeline.ts        # steps, stats, descriptions
│   │   ├── export.ts          # chunked CSV serialisation
│   │   └── types.ts
│   ├── worker/                # Web Worker + typed promise client
│   ├── ui/                    # React components (grid, panels, stats, log)
│   ├── App.tsx, main.tsx, styles.css
├── tests/
│   ├── unit/                  # Vitest
│   ├── e2e/                   # Playwright
│   └── helpers/generate.ts    # deterministic large-CSV generator (runs at test time)
├── examples/                  # sample CSVs
├── scripts/                   # serve-subpath.mjs, generate-large-csv.mjs
└── docs/screenshots/
```

## GitHub Pages notes

- The app is deployed as a sub-path of the monorepo site: `https://yefan9527.github.io/yefan/csv-cleanroom/`.
- `vite.config.ts` uses `base: './'`, so every asset URL (JS, CSS, worker, samples) is relative. The same `dist/` works at any sub-path, or at the root.
- To deploy, run `npm ci && npm run build` and publish the contents of `csv-cleanroom/dist/` to the `csv-cleanroom/` folder of the Pages site (for example, with a workflow that assembles each sub-project's `dist/` into one artifact).
- The e2e suite serves `dist/` under `/yefan/csv-cleanroom/` (`scripts/serve-subpath.mjs`) to check that sub-path deployment works.
- No SPA routing is used, so no `404.html` trick is needed.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). In short: keep data logic in `src/core/` (pure TS with no DOM or React), add a unit test for every behaviour change, and run `npm run ci` before opening a PR.

## License

[MIT](LICENSE) © 2026 yefan9527

---

## 中文说明

**CSV Cleanroom** 是一个完全在浏览器本地运行的 CSV 清洗工作台。没有后端，不调用任何付费 API，也不上传任何数据；文件只在当前标签页的 Web Worker 中处理。

- **在线使用:** https://yefan9527.github.io/yefan/csv-cleanroom/
- **导入:** 支持拖拽或选择文件。自动识别分隔符(逗号、分号、Tab、竖线)和编码(UTF-8/带 BOM、UTF-16 LE/BE、GBK/GB18030、Windows-1252),也可以手动指定后重新读取。
- **清洗:** 删除重复行(整行比较,或只比较选定的关键列,可忽略首尾空格和大小写);删除空行和空列;规范表头(去空格、合并空白、可选 snake_case、为空表头命名、重复表头自动加 `_2`);去除单元格首尾空白。
- **排序和筛选:** 排序能识别数字(如 `1,250.00`、`$3`、`12%`)。筛选支持包含、等于、为空、非空、正则表达式、数值比较等条件,可按 AND/OR 组合。“删除规则”会删除匹配的行。
- **导出:** 导出 UTF-8 CSV,可选分隔符和换行符,可勾选 BOM,方便 Excel 正确显示中文。
- **大文件:** 读取、解码、解析、清洗和导出都在 Web Worker 中分块进行,并显示进度条,界面不会卡住。实测 107 MB、120 万行的文件可以正常处理(具体数字见上文“Measured performance”)。超过 50 万行时,预览表格分页显示,处理和导出仍然覆盖所有行。
- **统计和撤销:** 页面显示清洗前后的统计(行数、列数、删除的重复行和空行、修剪的单元格等),每一步都记录在操作日志中,支持撤销(Ctrl/⌘+Z)和重置。
- **限制:** 整个表保存在内存中,大约需要文件大小 5–10 倍的内存。编码识别是启发式的,如果识别错误,请手动选择编码。

本地开发:`npm ci && npm run dev`;测试:`npm run test:unit`、`npx playwright install chromium && npm run build && npm run test:e2e`。
