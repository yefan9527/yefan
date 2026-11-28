import { DELIMITERS, type Delimiter } from './types';

export interface DelimiterGuess {
  delimiter: Delimiter;
  /** Most common number of fields per sampled line. */
  fields: number;
  /** Share of sampled lines that have exactly `fields` fields (0..1). */
  consistency: number;
}

/** Count fields per record for the first `maxLines` records, honouring double quotes. */
function fieldCounts(sample: string, delim: string, maxLines: number): number[] {
  const counts: number[] = [];
  let fields = 1;
  let inQuotes = false;
  let lineHasContent = false;
  for (let i = 0; i < sample.length && counts.length < maxLines; i++) {
    const ch = sample[i];
    if (inQuotes) {
      if (ch === '"') {
        if (sample[i + 1] === '"') i++;
        else inQuotes = false;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      lineHasContent = true;
    } else if (ch === delim) {
      fields++;
      lineHasContent = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && sample[i + 1] === '\n') i++;
      if (lineHasContent) counts.push(fields);
      fields = 1;
      lineHasContent = false;
    } else {
      lineHasContent = true;
    }
  }
  // last line only if the sample is not cut mid-record (caller passes whole lines)
  if (lineHasContent && !inQuotes && counts.length < maxLines) counts.push(fields);
  return counts;
}

/**
 * Guess the delimiter among comma, semicolon, tab and pipe.
 * Picks the candidate that yields the most consistent field count (> 1) across lines,
 * preferring more columns on ties. Falls back to comma.
 */
export function detectDelimiter(text: string, maxLines = 60): DelimiterGuess {
  // Only look at a bounded sample; cut at the last newline so the tail is a whole line.
  let sample = text.slice(0, 64 * 1024);
  if (text.length > sample.length) {
    const nl = sample.lastIndexOf('\n');
    if (nl > 0) sample = sample.slice(0, nl + 1);
  }
  let best: DelimiterGuess & { score: number } = { delimiter: ',', fields: 1, consistency: 0, score: -1 };
  for (const d of DELIMITERS) {
    const counts = fieldCounts(sample, d, maxLines);
    if (counts.length === 0) continue;
    const freq = new Map<number, number>();
    for (const c of counts) freq.set(c, (freq.get(c) ?? 0) + 1);
    let mode = 1;
    let modeCount = 0;
    for (const [k, v] of freq) {
      if (v > modeCount || (v === modeCount && k > mode)) {
        mode = k;
        modeCount = v;
      }
    }
    if (mode < 2) continue;
    const consistency = modeCount / counts.length;
    // consistency dominates; number of fields breaks near-ties
    const score = consistency * 100 + Math.min(mode, 50) * 0.5;
    if (score > best.score) best = { delimiter: d, fields: mode, consistency, score };
  }
  const { score: _s, ...guess } = best;
  return guess;
}

export function delimiterLabel(d: string): string {
  switch (d) {
    case ',':
      return 'Comma (,)';
    case ';':
      return 'Semicolon (;)';
    case '\t':
      return 'Tab (\\t)';
    case '|':
      return 'Pipe (|)';
    default:
      return JSON.stringify(d);
  }
}
