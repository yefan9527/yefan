/**
 * Human-readable byte sizes and savings maths.
 * Pure functions — no DOM, safe to unit test in Node.
 */

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * Format a byte count using binary (1024) steps.
 * - < 1 KB: integer bytes ("512 B")
 * - < 10 of a unit: one decimal ("1.5 KB", "9.9 MB")
 * - otherwise: no decimals ("12 KB", "512 MB")
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  // Avoid "1024 KB": if rounding would push us to 1024, step up a unit.
  if (Math.round(value) >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = value < 10 ? value.toFixed(1) : Math.round(value).toString();
  return `${text.replace(/\.0$/, '')} ${UNITS[unit]}`;
}

export interface Savings {
  /** original - output (negative when the output grew) */
  deltaBytes: number;
  /** output / original */
  ratio: number;
  /** percentage saved, one decimal; negative when the output is larger */
  percent: number;
  /** true when the output is strictly larger than the original */
  larger: boolean;
}

export function computeSavings(originalBytes: number, outputBytes: number): Savings {
  if (!(originalBytes > 0) || !(outputBytes >= 0)) {
    return { deltaBytes: 0, ratio: 1, percent: 0, larger: false };
  }
  const ratio = outputBytes / originalBytes;
  const percent = Math.round((1 - ratio) * 1000) / 10;
  return {
    deltaBytes: originalBytes - outputBytes,
    ratio,
    percent: Object.is(percent, -0) ? 0 : percent,
    larger: outputBytes > originalBytes,
  };
}

/** "−42.5%" for savings, "+12%" for growth, "0%" for no change. */
export function formatSavingsPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent === 0) return '0%';
  const abs = Math.abs(percent);
  const text = Number.isInteger(abs) ? abs.toString() : abs.toFixed(1);
  return percent > 0 ? `−${text}%` : `+${text}%`;
}

export function formatDimensions(width: number, height: number): string {
  return `${width}×${height}`;
}
