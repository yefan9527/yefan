/**
 * All heavy lifting happens here, off the UI thread: reading the file, decoding,
 * parsing, every cleaning step and CSV export. The UI only ever receives a summary
 * and the window of rows that is currently visible in the virtualized table.
 */
import { toCsvParts } from '../core/export';
import { loadCsvBytes } from '../core/load';
import { applyStep, describeStep, sumStats } from '../core/pipeline';
import type { Table } from '../core/types';
import type { AppliedStep, FileInfo, Phase, Summary, WorkerRequest, WorkerResponse } from './protocol';

interface Ctx {
  postMessage(msg: WorkerResponse): void;
  addEventListener(type: 'message', fn: (e: MessageEvent<{ id: number; req: WorkerRequest }>) => void): void;
}
const ctx = self as unknown as Ctx;

let tables: Table[] = []; // tables[0] = parsed original, tables[i] = after steps[i-1]
let steps: AppliedStep[] = [];
let file: FileInfo | null = null;
let version = 0;

const current = () => tables[tables.length - 1];

function summary(): Summary {
  const cur = current();
  const orig = tables[0];
  return {
    version,
    headers: cur.headers,
    rowCount: cur.rows.length,
    original: { rows: orig.rows.length, cols: orig.headers.length, headers: orig.headers },
    steps,
    totals: sumStats(steps.map((s) => s.stats)),
    file: file!,
  };
}

/** Throttled progress reporter (at most ~20 messages per second per phase). */
function progress(id: number, phase: Phase) {
  let last = 0;
  return (done: number, total: number) => {
    const t = performance.now();
    if (done < total && t - last < 50) return;
    last = t;
    ctx.postMessage({ id, type: 'progress', phase, done, total });
  };
}

async function readAll(blob: Blob, onProgress: (d: number, t: number) => void): Promise<Uint8Array> {
  const total = blob.size;
  const out = new Uint8Array(total);
  const reader = blob.stream().getReader();
  let off = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, off);
    off += value.length;
    onProgress(off, total);
  }
  return off === total ? out : out.subarray(0, off);
}

async function handle(id: number, req: WorkerRequest): Promise<void> {
  switch (req.type) {
    case 'load': {
      const t0 = performance.now();
      const bytes = await readAll(req.file, progress(id, 'read'));
      const readMs = Math.round(performance.now() - t0);
      const decodeP = progress(id, 'decode');
      const parseP = progress(id, 'parse');
      const r = loadCsvBytes(bytes, {
        encoding: req.encoding,
        delimiter: req.delimiter,
        hasHeader: req.hasHeader,
        onProgress: (phase, d, t) => (phase === 'decode' ? decodeP(d, t) : parseP(d, t)),
      });
      tables = [r.table];
      steps = [];
      version++;
      file = {
        name: req.name,
        bytes: r.bytes,
        encoding: r.encoding,
        encodingGuess: r.encodingGuess,
        encodingOverridden: r.encodingOverridden,
        delimiter: r.delimiter,
        delimiterDetected: r.delimiterDetected,
        hasHeader: req.hasHeader,
        replacementChars: r.replacementChars,
        issues: r.issues,
        issueCount: r.issueCount,
        raggedRows: r.raggedRows,
        timings: { readMs, ...r.timings },
      };
      ctx.postMessage({ id, type: 'summary', summary: summary() });
      return;
    }
    case 'addStep': {
      if (!tables.length) throw new Error('Load a CSV file first');
      const res = applyStep(current(), req.step, progress(id, 'apply'));
      tables.push(res.table);
      steps = [...steps, { step: req.step, description: describeStep(req.step), stats: res.stats }];
      version++;
      ctx.postMessage({ id, type: 'summary', summary: summary() });
      return;
    }
    case 'undo': {
      if (tables.length > 1) {
        tables.pop();
        steps = steps.slice(0, -1);
        version++;
      }
      ctx.postMessage({ id, type: 'summary', summary: summary() });
      return;
    }
    case 'reset': {
      if (tables.length > 1) {
        tables = [tables[0]];
        steps = [];
        version++;
      }
      ctx.postMessage({ id, type: 'summary', summary: summary() });
      return;
    }
    case 'rows': {
      const cur = current();
      const rows = cur ? cur.rows.slice(req.start, req.start + req.count) : [];
      ctx.postMessage({ id, type: 'rows', start: req.start, rows });
      return;
    }
    case 'export': {
      const cur = current();
      const parts = toCsvParts(cur, { delimiter: req.delimiter, bom: req.bom, newline: req.newline, quoteAll: req.quoteAll }, progress(id, 'export'));
      const blob = new Blob(parts, { type: 'text/csv;charset=utf-8' });
      ctx.postMessage({ id, type: 'export', blob, bytes: blob.size, rows: cur.rows.length });
      return;
    }
  }
}

// Requests are handled strictly one after another, in arrival order.
let queue: Promise<void> = Promise.resolve();
ctx.addEventListener('message', (e) => {
  const { id, req } = e.data;
  queue = queue.then(() =>
    handle(id, req).catch((err: unknown) => {
      ctx.postMessage({ id, type: 'error', message: err instanceof Error ? err.message : String(err) });
    }),
  );
});
