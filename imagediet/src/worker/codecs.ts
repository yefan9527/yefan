/**
 * WebAssembly encoders from the Squoosh project (via @jsquash):
 *   - MozJPEG for JPEG
 *   - libwebp for WebP (SIMD build when supported)
 *   - OxiPNG for lossless PNG optimisation
 *
 * The .wasm files are imported as asset URLs so Vite fingerprints them and
 * they resolve correctly under any base path (e.g. /yefan/imagediet/).
 * Each codec is compiled lazily, once per worker.
 */
import encodeJpeg, { init as initJpeg } from '@jsquash/jpeg/encode.js';
import encodeWebp, { init as initWebp } from '@jsquash/webp/encode.js';
import initOxipng, { optimise_raw } from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';
import { simd } from 'wasm-feature-detect';
import mozjpegWasmUrl from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';
import webpWasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import webpSimdWasmUrl from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?url';
import oxipngWasmUrl from '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?url';
import type { ImageFormat } from '../lib/filename';

async function compile(url: string): Promise<WebAssembly.Module> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load codec (${res.status})`);
  if (typeof WebAssembly.compileStreaming === 'function' && res.headers.get('content-type')?.includes('wasm')) {
    return WebAssembly.compileStreaming(res);
  }
  return WebAssembly.compile(await res.arrayBuffer());
}

let jpegReady: Promise<void> | null = null;
let webpReady: Promise<void> | null = null;
let oxipngReady: Promise<void> | null = null;

function ensureJpeg(): Promise<void> {
  jpegReady ??= compile(mozjpegWasmUrl).then((m) => initJpeg(m));
  return jpegReady;
}

function ensureWebp(): Promise<void> {
  webpReady ??= (async () => {
    // @jsquash/webp picks the SIMD JS glue itself; give it the matching binary.
    const useSimd = await simd();
    const m = await compile(useSimd ? webpSimdWasmUrl : webpWasmUrl);
    await initWebp(m);
  })();
  return webpReady;
}

function ensureOxipng(): Promise<void> {
  oxipngReady ??= initOxipng(oxipngWasmUrl).then(() => undefined);
  return oxipngReady;
}

export async function encodeImage(image: ImageData, format: ImageFormat, quality: number): Promise<ArrayBuffer> {
  const q = Math.min(100, Math.max(1, Math.round(quality)));
  switch (format) {
    case 'jpeg':
      await ensureJpeg();
      return encodeJpeg(image, { quality: q, progressive: true, optimize_coding: true });
    case 'webp':
      await ensureWebp();
      return encodeWebp(image, { quality: q, method: 4 });
    case 'png': {
      await ensureOxipng();
      // optimise_raw: encode RGBA as PNG, then run OxiPNG's lossless reductions
      // (bit depth, palette, filters). Level 2 is OxiPNG's default balance.
      const out = optimise_raw(
        image.data,
        image.width,
        image.height,
        2,
        false,
        true,
      );
      return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
    }
  }
}
