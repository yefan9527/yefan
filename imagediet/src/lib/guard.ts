/**
 * Memory guards. A decoded RGBA image costs width × height × 4 bytes, and the
 * pipeline briefly holds several copies (bitmap, canvas, ImageData, wasm heap).
 * These limits keep a single file from taking down the tab.
 */
import type { ImageFormat } from './filename';
import type { Dimensions } from './imageHeader';
import { formatBytes } from './format';

export const LIMITS = {
  /** Largest input file we will read. */
  maxFileBytes: 200 * 1024 * 1024,
  /** Largest decoded input (≈ 256 MB of RGBA). */
  maxInputPixels: 64_000_000,
  /** Largest encoded output (≈ 160 MB RGBA inside the encoder heap). */
  maxOutputPixels: 40_000_000,
  /** Per-format hard limits of the encoders. */
  maxDimension: { jpeg: 65_535, png: 2_147_483_647, webp: 16_383 } as Record<ImageFormat, number>,
};

export function checkFileSize(bytes: number, limits = LIMITS): string | null {
  if (bytes === 0) return 'File is empty.';
  if (bytes > limits.maxFileBytes) {
    return `File is too large (${formatBytes(bytes)}). The limit is ${formatBytes(limits.maxFileBytes)}.`;
  }
  return null;
}

export function checkInputDimensions(d: Dimensions, limits = LIMITS): string | null {
  const px = d.width * d.height;
  if (px > limits.maxInputPixels) {
    const mp = (px / 1e6).toFixed(1);
    return `Image is too large to decode safely (${d.width}×${d.height}, ${mp} MP). The limit is ${
      limits.maxInputPixels / 1e6
    } MP.`;
  }
  return null;
}

export function checkOutputDimensions(d: Dimensions, format: ImageFormat, limits = LIMITS): string | null {
  const max = limits.maxDimension[format];
  if (d.width > max || d.height > max) {
    return `${format.toUpperCase()} cannot be wider or taller than ${max}px (target ${d.width}×${d.height}). Use the resize option.`;
  }
  if (d.width * d.height > limits.maxOutputPixels) {
    return `Output would be ${(d.width * d.height / 1e6).toFixed(1)} MP; the limit is ${
      limits.maxOutputPixels / 1e6
    } MP. Use the resize option to scale it down.`;
  }
  return null;
}
