/**
 * Resize dimension maths. Never upscales, always keeps the aspect ratio,
 * never returns a dimension below 1px.
 */

export type ResizeOptions =
  | { mode: 'none' }
  | { mode: 'fit'; maxWidth: number | null; maxHeight: number | null }
  | { mode: 'percent'; percent: number };

export interface Size {
  width: number;
  height: number;
}

function assertDimension(n: number, label: string): void {
  if (!Number.isFinite(n) || n <= 0 || Math.floor(n) !== n) {
    throw new RangeError(`${label} must be a positive integer, got ${n}`);
  }
}

function positiveOrNull(n: number | null | undefined): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

export function computeTargetSize(width: number, height: number, opts: ResizeOptions): Size {
  assertDimension(width, 'width');
  assertDimension(height, 'height');

  let scale = 1;
  if (opts.mode === 'fit') {
    const maxW = positiveOrNull(opts.maxWidth);
    const maxH = positiveOrNull(opts.maxHeight);
    if (maxW !== null) scale = Math.min(scale, maxW / width);
    if (maxH !== null) scale = Math.min(scale, maxH / height);
  } else if (opts.mode === 'percent') {
    const p = positiveOrNull(opts.percent);
    if (p !== null) scale = Math.min(1, p / 100);
  }

  if (scale >= 1) return { width, height };

  let w = Math.max(1, Math.round(width * scale));
  let h = Math.max(1, Math.round(height * scale));
  // Rounding can overshoot a bound by one pixel; clamp to the requested box.
  if (opts.mode === 'fit') {
    const maxW = positiveOrNull(opts.maxWidth);
    const maxH = positiveOrNull(opts.maxHeight);
    if (maxW !== null) w = Math.min(w, Math.floor(maxW)) || 1;
    if (maxH !== null) h = Math.min(h, Math.floor(maxH)) || 1;
  }
  return { width: w, height: h };
}

/**
 * Plan of intermediate sizes for high-quality downscaling: halve repeatedly
 * while the image is more than 2× the target, then do the final step.
 * Single-step canvas downscales by large factors alias badly.
 */
export function downscaleSteps(from: Size, to: Size): Size[] {
  const steps: Size[] = [];
  let w = from.width;
  let h = from.height;
  while (w / 2 >= to.width * 1.0001 && h / 2 >= to.height * 1.0001 && w > 2 && h > 2) {
    w = Math.max(to.width, Math.round(w / 2));
    h = Math.max(to.height, Math.round(h / 2));
    steps.push({ width: w, height: h });
  }
  const last = steps[steps.length - 1];
  if (!last || last.width !== to.width || last.height !== to.height) {
    steps.push({ width: to.width, height: to.height });
  }
  return steps;
}
