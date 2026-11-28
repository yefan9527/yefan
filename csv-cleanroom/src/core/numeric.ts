const PLAIN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const CURRENCY = /^[+-]?[$€£¥]/;

/**
 * Parse a cell as a number. Accepts plain decimals, exponents, "1,234,567.89"
 * thousands separators, a leading currency symbol ($ € £ ¥) and a trailing %.
 * Returns NaN for anything else (including the empty string).
 */
export function parseNumber(raw: string): number {
  let s = raw.trim();
  if (s === '') return NaN;
  if (s.endsWith('%')) s = s.slice(0, -1).trimEnd();
  if (CURRENCY.test(s)) {
    const sign = s[0] === '-' || s[0] === '+' ? s[0] : '';
    s = sign + s.slice(sign ? 2 : 1).trimStart();
  }
  if (PLAIN.test(s)) return Number(s);
  if (THOUSANDS.test(s)) return Number(s.replace(/,/g, ''));
  return NaN;
}

export function isNumeric(raw: string): boolean {
  return !Number.isNaN(parseNumber(raw));
}
