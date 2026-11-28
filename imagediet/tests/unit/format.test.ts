import { describe, expect, it } from 'vitest';
import { computeSavings, formatBytes, formatDimensions, formatSavingsPercent } from '../../src/lib/format';

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [1, '1 B'],
    [1023, '1023 B'],
    [1024, '1 KB'],
    [1536, '1.5 KB'],
    [10 * 1024, '10 KB'],
    [123_456, '121 KB'],
    [1024 * 1024 - 1, '1 MB'],
    [1024 * 1024, '1 MB'],
    [5.25 * 1024 * 1024, '5.3 MB'],
    [1024 ** 3 * 2, '2 GB'],
  ])('%d bytes → %s', (n, expected) => {
    expect(formatBytes(n)).toBe(expected);
  });

  it('handles invalid input', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('computeSavings', () => {
  it('computes savings when the output is smaller', () => {
    const s = computeSavings(1000, 250);
    expect(s).toEqual({ deltaBytes: 750, ratio: 0.25, percent: 75, larger: false });
  });

  it('flags outputs that are larger than the original', () => {
    const s = computeSavings(100, 130);
    expect(s.larger).toBe(true);
    expect(s.percent).toBe(-30);
    expect(s.deltaBytes).toBe(-30);
  });

  it('rounds to one decimal', () => {
    expect(computeSavings(3, 1).percent).toBe(66.7);
    expect(computeSavings(384_842, 45_000).percent).toBe(88.3);
  });

  it('treats identical sizes as 0%, not larger', () => {
    expect(computeSavings(500, 500)).toMatchObject({ percent: 0, larger: false });
  });

  it('is safe for zero / invalid originals', () => {
    expect(computeSavings(0, 10)).toEqual({ deltaBytes: 0, ratio: 1, percent: 0, larger: false });
    expect(computeSavings(Number.NaN, 10).percent).toBe(0);
  });
});

describe('formatSavingsPercent', () => {
  it('formats savings with a minus sign and growth with a plus', () => {
    expect(formatSavingsPercent(75)).toBe('−75%');
    expect(formatSavingsPercent(42.5)).toBe('−42.5%');
    expect(formatSavingsPercent(-12)).toBe('+12%');
    expect(formatSavingsPercent(0)).toBe('0%');
  });
});

describe('formatDimensions', () => {
  it('uses a multiplication sign', () => {
    expect(formatDimensions(1920, 1080)).toBe('1920×1080');
  });
});
