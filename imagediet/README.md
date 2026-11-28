# ImageDiet

**Shed kilobytes, not pixels.** ImageDiet compresses, resizes and converts JPEG, PNG and WebP images entirely in your browser.
There is no server, no account and no API key, and nothing is uploaded.

**Live demo:** <https://yefan9527.github.io/yefan/imagediet/>

![ImageDiet on desktop: a batch of images converted to WebP, with per-file savings](docs/screenshots/desktop-batch.png)

ImageDiet runs the same codecs as [Squoosh](https://squoosh.app): MozJPEG, libwebp and OxiPNG, compiled to WebAssembly.
They run in a pool of Web Workers, so a whole folder of photos gets processed while the page stays responsive.
Your images stay in the browser tab's memory and are never sent anywhere.

---

## Features

| | |
|---|---|
| **Formats** | Input JPEG, PNG and WebP. Output to the same format or convert to JPEG, PNG or WebP. |
| **Real encoders** | MozJPEG for JPEG (progressive, optimised Huffman), libwebp for WebP (SIMD build when available), OxiPNG for lossless PNG optimisation. |
| **Batch queue** | Drop dozens of files. They are processed by 2–4 workers with limited concurrency, and each file shows its own progress (reading → decoding → resizing → encoding). |
| **Quality** | Slider from 1 to 100 with Light / Balanced / Strong presets. Changing it re-processes the queue automatically. |
| **Resize** | By max width/height or by percentage. Keeps the aspect ratio, never upscales, and steps down in halves for sharp results. |
| **Before / after** | Draggable comparison slider or side by side, with Fit and 1:1 zoom. ← → moves between images and Esc closes. |
| **Honest numbers** | Original size, new size and the saving for each file, plus a running total. |
| **Bigger output? Keep the original** | If re-encoding makes a file larger, it is flagged and you can keep the original with one click, or turn on "keep the original when the output is bigger" for all files. |
| **Downloads** | Download each file on its own, or the whole batch as a ZIP. Duplicate names are handled. |
| **Add files your way** | Drag & drop anywhere, use the file picker, or paste with Ctrl/⌘+V (screenshots work too). |
| **Privacy** | EXIF, GPS, XMP and comments are stripped because images are re-encoded from raw pixels. Each card tells you when location data was removed. |
| **Robust** | Corrupt, unsupported and oversized files fail on their own card while the rest of the batch continues. A memory guard rejects images over 64 MP before decoding. |
| **Responsive** | Desktop and mobile layouts. On phones the settings collapse into a one-line summary. |

## Screenshots

| Desktop: empty state | Desktop: compare slider |
|---|---|
| ![Empty state with drop zone](docs/screenshots/desktop-empty.png) | ![Before/after comparison slider](docs/screenshots/desktop-compare.png) |

| Mobile: start | Mobile: batch | Mobile: compare |
|---|---|---|
| ![Mobile start screen](docs/screenshots/mobile-empty.png) | ![Mobile batch view](docs/screenshots/mobile-batch.png) | ![Mobile compare view](docs/screenshots/mobile-compare.png) |

The screenshots are taken by Playwright from the real production build (`npm run screenshots`).

## Installation

Requires Node.js 20.19+ (developed on Node 22) and npm.

```bash
git clone https://github.com/yefan9527/yefan.git
cd yefan/imagediet

npm ci                 # install exact locked dependencies
npm run dev            # start the dev server on http://localhost:5173
npm run build          # type-check and build to dist/
npm run preview        # serve the built dist/ locally
npm test               # Vitest unit tests
npm run test:e2e       # build, serve dist/ under /yefan/imagediet/, run Playwright (Chromium)
```

The first time you run end-to-end tests, install the browser:

```bash
npx playwright install --with-deps chromium    # or: npm run e2e:install
```

Other scripts:

| Script | What it does |
|---|---|
| `npm run typecheck` | `tsc -b` over the app, the worker, the tests and the configs |
| `npm run screenshots` | rebuild and regenerate `docs/screenshots/*.png` |
| `npm run fixtures` | regenerate the test images in `tests/fixtures/` (needs `sharp`) |

## How to use it

1. **Add images.** Drop them anywhere on the page, click the drop zone to pick files, or paste from the clipboard.
2. **Choose an output format.**
   - **Keep** re-encodes each file in its own format.
   - **JPEG** suits photos.
   - **WebP** is usually the smallest.
   - **PNG** is lossless and suits graphics and screenshots.
3. **Set the quality.** 70–80 looks identical to the original for most photos. Use lower values for thumbnails. PNG output ignores quality because it is lossless.
4. **Resize if you need to.** Use *Max size* for "fit inside 1920×1920" or *Scale %* for "half size". Images are never enlarged.
5. **Check the result.** Click a thumbnail or **Compare** and drag the divider. Switch to *Side by side* or *1:1* to inspect details.
6. **Handle bigger outputs.** A card turns amber when the new file is larger, for example an already-tiny WebP converted to PNG. Click **Keep original** to download the untouched file instead.
7. **Download.** Use the button on each card, or **Download ZIP** for everything that is finished. Failed files are left out.

When you change a setting, every image in the queue is re-processed with it. Your settings are remembered on this device in `localStorage`.

## Privacy

- **Nothing is uploaded.** Decoding, resizing and encoding happen in Web Workers in your browser. There is no backend.
- **The browser enforces it.** The production page ships a Content-Security-Policy with `connect-src 'self'`, so it cannot send data to any other origin. The e2e suite also fails if any cross-origin request is made.
- **No analytics, cookies, web fonts or CDNs.**
- **Metadata is removed.** Outputs are encoded from raw RGBA pixels, so EXIF (camera, serial numbers, timestamps), GPS location, XMP and comments are dropped. EXIF orientation is applied to the pixels first, so photos stay upright. The tests check this byte by byte: the JPEG output has no APP1 segment.
- **A kept original is the untouched file**, so it still carries its metadata. The UI says so.
- **Colour profiles:** images are converted to sRGB and no ICC profile is embedded, which suits the web.

## Tech stack

| Part | Choice | License |
|---|---|---|
| UI | React 19 + TypeScript 7 | MIT / Apache-2.0 |
| Build | Vite 8 (`base: './'`, ES-module workers) | MIT |
| JPEG encoder | [`@jsquash/jpeg`](https://github.com/jamsinclair/jSquash) 1.6 (MozJPEG → WASM) | Apache-2.0 (MozJPEG: IJG/BSD) |
| WebP encoder | `@jsquash/webp` 1.5 (libwebp → WASM, SIMD when available) | Apache-2.0 (libwebp: BSD-3-Clause) |
| PNG optimiser | `@jsquash/oxipng` 2.3 (OxiPNG → WASM, single-threaded) | Apache-2.0 (OxiPNG: MIT) |
| Feature detection | `wasm-feature-detect` 1.10 | Apache-2.0 |
| ZIP | [`fflate`](https://github.com/101arrowz/fflate) 0.8 | MIT |
| Decoding / resizing | Browser `createImageBitmap` + `OffscreenCanvas` (high-quality smoothing, multi-step) | — |
| Unit tests | Vitest 5 | MIT |
| E2E tests | Playwright 1.65 (Chromium) | Apache-2.0 |
| Test fixtures | sharp 0.35 (dev only; its prebuilt libvips binaries are LGPL-3.0 and are **not** shipped) | Apache-2.0 |

All runtime dependencies use permissive licenses. Their full license texts ship with the app at [`third-party-notices.txt`](public/third-party-notices.txt), which is linked from the footer.

## Directory structure

```
imagediet/
├── index.html                  # app shell (CSP is injected at build time)
├── vite.config.ts              # base './', ES workers, CSP plugin
├── vitest.config.ts
├── playwright.config.ts        # serves dist/ under /yefan/imagediet/ for e2e
├── public/
│   ├── favicon.svg
│   └── third-party-notices.txt
├── scripts/
│   ├── generate-fixtures.mjs   # builds tests/fixtures/* with sharp (incl. a hand-built EXIF+GPS block)
│   └── serve-subpath.mjs       # tiny static server that mimics GitHub Pages' sub-path
├── src/
│   ├── main.tsx, App.tsx, styles.css
│   ├── useQueue.ts             # queue state, versioning, cancellation, downloads
│   ├── components/             # Controls, FileCard, CompareModal, Icons
│   ├── lib/                    # pure logic (unit-tested)
│   │   ├── format.ts           # byte formatting + savings maths
│   │   ├── resize.ts           # target size + downscale steps
│   │   ├── filename.ts         # format ↔ MIME ↔ extension, output names, de-duplication
│   │   ├── imageHeader.ts      # magic-byte sniffing + header-only dimensions
│   │   ├── metadata.ts         # EXIF / GPS / XMP / ICC detection (JPEG, PNG, WebP)
│   │   ├── guard.ts            # memory and encoder-limit guards
│   │   ├── zip.ts              # ZIP building (fflate)
│   │   ├── workerPool.ts       # limited-concurrency pool with crash recovery
│   │   ├── engine.ts           # worker vs main-thread engine
│   │   ├── storage.ts          # validated settings persistence
│   │   └── errors.ts, types.ts
│   └── worker/
│       ├── compress.worker.ts  # worker entry
│       ├── pipeline.ts         # validate → decode → resize → encode
│       └── codecs.ts           # lazy WASM codec loading
├── tests/
│   ├── unit/                   # Vitest: 65 tests
│   ├── e2e/                    # Playwright: 13 tests + screenshot capture
│   └── fixtures/               # small generated images (≈ 560 KB total)
└── docs/screenshots/           # README images, captured by Playwright
```

## Deploying to GitHub Pages

The build uses `base: './'`, so every asset URL in `dist/` is relative. The same `dist/` works at
`https://yefan9527.github.io/yefan/imagediet/`, at a domain root, or in any other sub-folder.
This is tested: `npm run test:e2e` serves `dist/` under `/yefan/imagediet/` with `scripts/serve-subpath.mjs` and runs the whole suite against it.

To publish from the monorepo, build this package and put `imagediet/dist/` at `imagediet/` in the Pages artifact. In a workflow:

```yaml
- uses: actions/setup-node@v4
  with: { node-version: 22, cache: npm, cache-dependency-path: imagediet/package-lock.json }
- run: npm ci
  working-directory: imagediet
- run: npm run build
  working-directory: imagediet
- run: mkdir -p _site/imagediet && cp -r imagediet/dist/. _site/imagediet/
# ...then actions/upload-pages-artifact with path: _site
```

Notes:

- GitHub Pages serves `.wasm` as `application/wasm`, so streaming compilation works. Other servers fall back to `WebAssembly.compile`.
- Pages cannot send COOP/COEP headers, so OxiPNG runs single-threaded. The worker pool still processes several images in parallel.
- No SPA routing or 404 fallback is needed. It's a single page.

### Suggested CI commands

```bash
cd imagediet
npm ci
npx playwright install --with-deps chromium
npm run typecheck
npm test
npm run test:e2e        # includes a production build
npm run build
```

## Testing

- **Unit (Vitest, 65 tests):**
  - size formatting and savings maths
  - resize dimension maths, including rounding and clamping
  - format, MIME and extension mapping, and file-name de-duplication
  - magic-byte sniffing and header dimensions for JPEG, PNG, WebP VP8/VP8L/VP8X
  - EXIF, GPS, XMP and ICC detection, including EXIF that sharp writes into all three containers
  - ZIP round-trip
  - memory guards and settings sanitising
  - the worker pool: concurrency limit, FIFO order, errors, crash recovery, cancellation
- **End-to-end (Playwright + Chromium, 13 tests)** run against the built app on the sub-path. Outputs are checked with an independent decoder (sharp/libvips) and byte-level checks:
  - JPEG gets smaller, is a valid JPEG and has no APP1/EXIF/GPS
  - PNG gets smaller and is pixel-identical; PNG→JPEG conversion
  - WebP conversion produces a `RIFF…WEBP` file with a valid RIFF size
  - resizing (max size and %)
  - a batch of 5 files plus the ZIP: file count, names and types
  - corrupt, decode-failure, 400 MP and non-image files each fail on their own card while the others succeed
  - bigger-than-original handling, both per file and globally
  - re-processing when quality changes
  - drag & drop and paste
  - the compare modal
  - the main-thread fallback engine
  - no cross-origin requests

## Browser support

Tested automatically in Chromium.
Designed for current Chrome, Edge, Firefox and Safari (16.4+): it needs WebAssembly, `createImageBitmap` and module workers.
Browsers without `OffscreenCanvas` in workers use the main-thread engine.
Only the first frame of an animated WebP is kept.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. In short: keep it local-only, keep runtime licenses permissive, and add real tests.

## License

[MIT](LICENSE) © 2026 yefan9527. Bundled third-party code keeps its own licenses; see [`public/third-party-notices.txt`](public/third-party-notices.txt).

---

## 中文说明

**ImageDiet** 是一个完全在浏览器本地运行的图片压缩与格式转换工具：没有后端、无需账号、无需 API Key，**图片不会上传到任何地方**。

- **在线体验：** <https://yefan9527.github.io/yefan/imagediet/>
- **支持格式：** 输入 JPEG / PNG / WebP，可保持原格式，或转换为 JPEG、PNG、WebP。
- **编码器：** 与 Squoosh 相同的 WebAssembly 编码器（MozJPEG、libwebp、OxiPNG），在 Web Worker 池中并行处理，界面不卡顿。
- **主要功能：**
  - 批量队列，每个文件单独显示进度
  - 质量滑块
  - 按最大宽高或百分比缩放（保持比例、不放大）
  - 前后对比（滑块或并排）
  - 显示原始大小、新大小和节省比例
  - 结果变大时会提示，可一键保留原图
  - 单个下载或打包 ZIP 下载
  - 支持拖拽、选择文件、Ctrl/⌘+V 粘贴
- **隐私：**
  - 图片从像素重新编码，因此 EXIF、GPS 定位、XMP 等元数据会被移除。
  - 生产页面带有 `connect-src 'self'` 的 CSP，浏览器会阻止向其他域名发送数据。
- **出错处理：** 损坏、不支持或过大（超过 64 MP）的文件只会在自己的卡片上报错，不影响其他文件。

本地开发：

```bash
cd imagediet
npm ci
npm run dev        # 开发服务器
npm run build      # 构建到 dist/（base 为相对路径，可部署到任意子路径）
npm test           # 单元测试（Vitest）
npm run test:e2e   # 端到端测试（Playwright，首次需 npx playwright install chromium）
```

许可证：MIT。
