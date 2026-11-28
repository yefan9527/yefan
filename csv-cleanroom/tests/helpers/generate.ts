/**
 * Deterministic generator for large, realistically messy CSV data used by the
 * unit performance test and the end-to-end large-file test. Nothing is stored
 * in the repo: files are generated at test time.
 */
const CITIES = ['Berlin', 'Paris', 'Shanghai', 'São Paulo', 'New York', 'Lagos', 'Mumbai', 'Sydney', 'Toronto', 'Seoul'];
const STATUSES = ['active', 'inactive', 'pending', 'ACTIVE ', ' trial'];
const FIRST = ['Ada', 'Grace', 'Alan', 'Linus', 'Margaret', 'Barbara', 'Donald', 'Frances', 'Ken', 'Radia'];
const LAST = ['Lovelace', 'Hopper', 'Turing', 'Torvalds', 'Hamilton', 'Liskov', 'Knuth', 'Allen', 'Thompson', 'Perlman'];

export const LARGE_HEADER = 'id,name,email,city,amount,signup_date,status,notes';

export interface GenStats {
  dataLines: number;
  duplicateLines: number;
  blankLines: number;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Yield CSV text in chunks of roughly `linesPerChunk` lines.
 * About 2% of lines are exact duplicates of the previous line and 1% are blank lines.
 */
export function* generateLargeCsv(rows: number, linesPerChunk = 20_000, seed = 42, stats?: GenStats): Generator<string> {
  const rand = rng(seed);
  let buf: string[] = [LARGE_HEADER];
  let prev = '';
  let produced = 0;
  let id = 0;
  while (produced < rows) {
    const r = rand();
    let line: string;
    if (r < 0.01) {
      line = '';
      if (stats) stats.blankLines++;
    } else if (r < 0.03 && prev) {
      line = prev;
      if (stats) stats.duplicateLines++;
    } else {
      id++;
      const f = FIRST[Math.floor(rand() * FIRST.length)];
      const l = LAST[Math.floor(rand() * LAST.length)];
      const city = CITIES[Math.floor(rand() * CITIES.length)];
      const amount = (rand() * 5000).toFixed(2);
      const d = new Date(Date.UTC(2020, 0, 1) + Math.floor(rand() * 2000) * 86400000).toISOString().slice(0, 10);
      const status = STATUSES[Math.floor(rand() * STATUSES.length)];
      const note = rand() < 0.1 ? `"Called, left message ""${id}"""` : '';
      line = `${id},  ${f} ${l} ,${f.toLowerCase()}.${l.toLowerCase()}${id}@example.com,${city},${amount},${d},${status},${note}`;
      prev = line;
      if (stats) stats.dataLines++;
    }
    buf.push(line);
    produced++;
    if (buf.length >= linesPerChunk) {
      yield buf.join('\n') + '\n';
      buf = [];
    }
  }
  if (buf.length) yield buf.join('\n') + '\n';
}

export function generateLargeCsvString(rows: number, seed = 42, stats?: GenStats): string {
  return Array.from(generateLargeCsv(rows, 20_000, seed, stats)).join('');
}
