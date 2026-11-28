import { describe, expect, it } from 'vitest';
import { computeTargetSize, downscaleSteps } from '../../src/lib/resize';

describe('computeTargetSize', () => {
  it('returns the original size for mode none', () => {
    expect(computeTargetSize(4000, 3000, { mode: 'none' })).toEqual({ width: 4000, height: 3000 });
  });

  it('fits within a max width, keeping aspect ratio', () => {
    expect(computeTargetSize(4000, 3000, { mode: 'fit', maxWidth: 1920, maxHeight: null })).toEqual({
      width: 1920,
      height: 1440,
    });
  });

  it('fits within a max height', () => {
    expect(computeTargetSize(3000, 4000, { mode: 'fit', maxWidth: null, maxHeight: 1000 })).toEqual({
      width: 750,
      height: 1000,
    });
  });

  it('uses the tighter of both bounds', () => {
    expect(computeTargetSize(4000, 3000, { mode: 'fit', maxWidth: 1000, maxHeight: 1000 })).toEqual({
      width: 1000,
      height: 750,
    });
    expect(computeTargetSize(1000, 4000, { mode: 'fit', maxWidth: 1000, maxHeight: 1000 })).toEqual({
      width: 250,
      height: 1000,
    });
  });

  it('never upscales', () => {
    expect(computeTargetSize(800, 600, { mode: 'fit', maxWidth: 1920, maxHeight: 1920 })).toEqual({
      width: 800,
      height: 600,
    });
    expect(computeTargetSize(800, 600, { mode: 'percent', percent: 150 })).toEqual({ width: 800, height: 600 });
  });

  it('scales by percentage', () => {
    expect(computeTargetSize(1200, 800, { mode: 'percent', percent: 50 })).toEqual({ width: 600, height: 400 });
    expect(computeTargetSize(1001, 667, { mode: 'percent', percent: 33 })).toEqual({ width: 330, height: 220 });
  });

  it('never returns a dimension below 1px', () => {
    expect(computeTargetSize(10000, 10, { mode: 'fit', maxWidth: 100, maxHeight: null })).toEqual({
      width: 100,
      height: 1,
    });
    expect(computeTargetSize(3, 3, { mode: 'percent', percent: 1 })).toEqual({ width: 1, height: 1 });
  });

  it('never exceeds the bounding box after rounding', () => {
    for (let w = 101; w < 400; w += 7) {
      for (let h = 101; h < 400; h += 11) {
        const t = computeTargetSize(w, h, { mode: 'fit', maxWidth: 100, maxHeight: 100 });
        expect(t.width).toBeLessThanOrEqual(100);
        expect(t.height).toBeLessThanOrEqual(100);
        expect(Math.abs(t.width / t.height - w / h)).toBeLessThan(0.05 * (w / h) + 0.02);
      }
    }
  });

  it('ignores empty / invalid bounds', () => {
    expect(computeTargetSize(500, 400, { mode: 'fit', maxWidth: null, maxHeight: null })).toEqual({
      width: 500,
      height: 400,
    });
    expect(computeTargetSize(500, 400, { mode: 'fit', maxWidth: 0, maxHeight: -5 })).toEqual({
      width: 500,
      height: 400,
    });
    expect(computeTargetSize(500, 400, { mode: 'percent', percent: Number.NaN })).toEqual({
      width: 500,
      height: 400,
    });
  });

  it('rejects invalid source dimensions', () => {
    expect(() => computeTargetSize(0, 10, { mode: 'none' })).toThrow(RangeError);
    expect(() => computeTargetSize(10.5, 10, { mode: 'none' })).toThrow(RangeError);
  });
});

describe('downscaleSteps', () => {
  it('returns one step when no reduction is needed or the factor is small', () => {
    expect(downscaleSteps({ width: 800, height: 600 }, { width: 800, height: 600 })).toEqual([{ width: 800, height: 600 }]);
    expect(downscaleSteps({ width: 800, height: 600 }, { width: 500, height: 375 })).toEqual([{ width: 500, height: 375 }]);
  });

  it('halves repeatedly for large reductions and ends exactly at the target', () => {
    const steps = downscaleSteps({ width: 4000, height: 3000 }, { width: 400, height: 300 });
    expect(steps).toEqual([
      { width: 2000, height: 1500 },
      { width: 1000, height: 750 },
      { width: 500, height: 375 },
      { width: 400, height: 300 },
    ]);
  });
});
