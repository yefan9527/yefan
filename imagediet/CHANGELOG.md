# Changelog

All notable changes to ImageDiet are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-11-28

### Added

- In-browser compression and conversion of JPEG, PNG and WebP: MozJPEG, libwebp and OxiPNG compiled to WebAssembly (via jSquash). Nothing is uploaded.
- Batch queue processed by a pool of 2–4 Web Workers (OffscreenCanvas), with per-file progress stages (reading → decoding → resizing → encoding).
- Main-thread fallback engine for browsers without OffscreenCanvas in workers (`?engine=main` forces it).
- Output format: keep the input format, or convert to JPEG, PNG or WebP.
- Quality slider (1–100) with Light / Balanced / Strong presets.
- Resizing by maximum width/height or by percentage. Keeps the aspect ratio, never upscales, and uses multi-step downscaling for quality.
- Before/after comparison with a draggable slider or side by side, Fit / 1:1 zoom, and keyboard navigation.
- Original size, new size and saving per file, plus a running total.
- Outputs larger than the original are flagged, with a per-file "Keep original" action and a global "keep original when bigger" setting.
- Individual downloads and a "Download ZIP" for the whole batch (fflate, stored entries, duplicate-safe names).
- Drag & drop anywhere on the page, a file picker, and clipboard paste.
- Metadata stripping. Re-encoding from raw pixels drops EXIF, GPS, XMP and comments, and each card says when location data was removed.
- Per-file error handling for unsupported files, damaged headers, decode failures and encoder limits, plus a memory guard that rejects images over 64 MP before decoding. A crashed worker is replaced without stopping the batch.
- A production Content-Security-Policy with `connect-src 'self'`, so the page cannot send data to other origins.
- Settings are remembered in `localStorage`.
- Vitest unit tests and Playwright end-to-end tests that run against the production build served from `/yefan/imagediet/`.
