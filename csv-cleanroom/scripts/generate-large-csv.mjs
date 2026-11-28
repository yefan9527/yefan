#!/usr/bin/env node
// Generate a large messy CSV for manual testing (files are NOT committed).
// Usage: node scripts/generate-large-csv.mjs <rows> <out.csv>
//   e.g. node scripts/generate-large-csv.mjs 1000000 /tmp/big.csv   (~90 MB)
import { createWriteStream } from 'node:fs';

const rows = Number(process.argv[2] ?? 500000);
const out = process.argv[3] ?? 'large-sample.csv';
const CITIES = ['Berlin', 'Paris', 'Shanghai', 'São Paulo', 'New York', 'Lagos', 'Mumbai', 'Sydney', 'Toronto', 'Seoul'];
const STATUSES = ['active', 'inactive', 'pending', 'ACTIVE ', ' trial'];
let seed = 42;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const ws = createWriteStream(out);
ws.write('id,name,email,city,amount,signup_date,status,notes\n');
let prev = '';
let buf = [];
for (let i = 1; i <= rows; i++) {
  const r = rand();
  let line;
  if (r < 0.01) line = '';
  else if (r < 0.03 && prev) line = prev;
  else {
    const city = CITIES[Math.floor(rand() * CITIES.length)];
    line = `${i},  Person ${i} ,person${i}@example.com,${city},${(rand() * 5000).toFixed(2)},2026-0${1 + Math.floor(rand() * 9)}-1${Math.floor(rand() * 9)},${STATUSES[Math.floor(rand() * 5)]},${rand() < 0.1 ? '"note, with comma"' : ''}`;
    prev = line;
  }
  buf.push(line);
  if (buf.length === 10000) {
    if (!ws.write(buf.join('\n') + '\n')) await new Promise((r) => ws.once('drain', r));
    buf = [];
  }
}
ws.end(buf.length ? buf.join('\n') + '\n' : '');
ws.on('finish', () => console.log(`Wrote ${rows} lines to ${out}`));
