/**
 * Settings persistence (localStorage, this device only) with strict validation,
 * so a stale or hand-edited value can never break the app.
 */
import { DEFAULT_SETTINGS, type Settings } from './types';
import type { ResizeOptions } from './resize';

const KEY = 'imagediet:settings:v1';

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

const dim = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.min(100_000, Math.round(v)) : null;

export function sanitizeSettings(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const format = ['original', 'jpeg', 'png', 'webp'].includes(o.format as string)
    ? (o.format as Settings['format'])
    : DEFAULT_SETTINGS.format;
  const r = (o.resize && typeof o.resize === 'object' ? o.resize : {}) as Record<string, unknown>;
  let resize: ResizeOptions = { mode: 'none' };
  if (r.mode === 'fit') resize = { mode: 'fit', maxWidth: dim(r.maxWidth), maxHeight: dim(r.maxHeight) };
  else if (r.mode === 'percent') resize = { mode: 'percent', percent: clampInt(r.percent, 1, 100, 50) };
  return {
    format,
    quality: clampInt(o.quality, 1, 100, DEFAULT_SETTINGS.quality),
    resize,
    keepOriginalIfLarger: typeof o.keepOriginalIfLarger === 'boolean' ? o.keepOriginalIfLarger : DEFAULT_SETTINGS.keepOriginalIfLarger,
  };
}

export function loadSettings(): Settings | null {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw ? sanitizeSettings(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveSettings(s: Settings): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode / quota — settings just won't persist */
  }
}
