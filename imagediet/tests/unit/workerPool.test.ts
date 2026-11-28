import { describe, expect, it } from 'vitest';
import { WorkerPool, defaultPoolSize, type WorkerLike } from '../../src/lib/workerPool';
import { CancelledError, ProcessingError } from '../../src/lib/errors';
import type { JobRequest, ProcessResult, WorkerMessage } from '../../src/lib/types';

/** A controllable fake worker: tests decide when each job finishes. */
class FakeWorker implements WorkerLike {
  static all: FakeWorker[] = [];
  static started: string[] = [];
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  current: JobRequest | null = null;
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(m: unknown) {
    this.current = m as JobRequest;
    FakeWorker.started.push(this.current.name);
  }
  terminate() {
    this.terminated = true;
  }
  emit(msg: WorkerMessage) {
    this.onmessage?.({ data: msg });
  }
  finish() {
    const job = this.current!;
    this.current = null;
    this.emit({ type: 'progress', jobId: job.jobId, stage: 'encoding' });
    this.emit({ type: 'result', jobId: job.jobId, result: { ms: job.jobId } as unknown as ProcessResult });
  }
  fail(message = 'bad') {
    const job = this.current!;
    this.current = null;
    this.emit({ type: 'error', jobId: job.jobId, code: 'corrupt', message });
  }
  crash() {
    this.current = null;
    this.onerror?.({ message: 'out of memory' });
  }
}

const settings = { format: 'original' as const, quality: 75, resize: { mode: 'none' as const } };
const blob = new Blob([new Uint8Array([1])]);
const busy = () => FakeWorker.all.filter((w) => w.current && !w.terminated);

describe('WorkerPool', () => {
  it('never runs more than `size` jobs at once and starts jobs in FIFO order', async () => {
    FakeWorker.all = [];
    FakeWorker.started = [];
    const pool = new WorkerPool(2, () => new FakeWorker());
    const jobs = Array.from({ length: 5 }, (_, i) => pool.submit(blob, `f${i}`, settings));
    expect(pool.running).toBe(2);
    expect(pool.pending).toBe(3);
    expect(FakeWorker.all).toHaveLength(2);
    expect(busy().map((w) => w.current!.name)).toEqual(['f0', 'f1']);

    // finish jobs in an arbitrary order; the queue must still start them FIFO
    while (busy().length) {
      busy()[busy().length - 1].finish();
      expect(pool.running).toBeLessThanOrEqual(2);
    }
    expect(FakeWorker.started).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
    const results = await Promise.all(jobs.map((j) => j.promise));
    expect(results.map((r) => r.ms)).toEqual([1, 2, 3, 4, 5]);
    expect(FakeWorker.all).toHaveLength(2); // workers are reused
  });

  it('reports progress and per-job errors without stopping the batch', async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(1, () => new FakeWorker());
    const stages: string[] = [];
    const a = pool.submit(blob, 'bad', settings);
    const b = pool.submit(blob, 'good', settings, (s) => stages.push(s));
    FakeWorker.all[0].fail('header damaged');
    await expect(a.promise).rejects.toMatchObject({ code: 'corrupt', message: 'header damaged' });
    FakeWorker.all[0].finish();
    await expect(b.promise).resolves.toBeTruthy();
    expect(stages).toEqual(['encoding']);
  });

  it('replaces a crashed worker and keeps going', async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(1, () => new FakeWorker());
    const a = pool.submit(blob, 'huge', settings);
    const b = pool.submit(blob, 'next', settings);
    FakeWorker.all[0].crash();
    await expect(a.promise).rejects.toBeInstanceOf(ProcessingError);
    await expect(a.promise).rejects.toMatchObject({ code: 'crash' });
    expect(FakeWorker.all[0].terminated).toBe(true);
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[1].current?.name).toBe('next');
    FakeWorker.all[1].finish();
    await expect(b.promise).resolves.toBeTruthy();
  });

  it('cancels pending and running jobs', async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(1, () => new FakeWorker());
    const running = pool.submit(blob, 'r', settings);
    const pending = pool.submit(blob, 'p', settings);
    pool.cancel(pending.jobId);
    await expect(pending.promise).rejects.toBeInstanceOf(CancelledError);
    pool.cancel(running.jobId);
    await expect(running.promise).rejects.toBeInstanceOf(CancelledError);
    // the late result from the worker is ignored and the slot frees up
    FakeWorker.all[0].finish();
    expect(pool.running).toBe(0);
    pool.destroy();
    expect(FakeWorker.all[0].terminated).toBe(true);
  });

  it('picks a sensible default size', () => {
    expect(defaultPoolSize(undefined)).toBe(2);
    expect(defaultPoolSize(1)).toBe(2);
    expect(defaultPoolSize(4)).toBe(3);
    expect(defaultPoolSize(16)).toBe(4);
  });
});
