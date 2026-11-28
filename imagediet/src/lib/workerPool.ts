/**
 * A tiny fixed-size worker pool with a FIFO queue.
 *
 * - At most `size` jobs run at once (limited concurrency for batch work).
 * - Workers are created lazily and reused.
 * - If a worker dies (e.g. out-of-memory on a huge image) only the job it was
 *   running fails; the worker is replaced and the rest of the batch continues.
 * - Pending jobs can be cancelled; results of cancelled running jobs are dropped.
 */
import { CancelledError, ProcessingError } from './errors';
import type { JobRequest, JobSettings, ProcessResult, Stage, WorkerMessage } from './types';

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: { message?: string; preventDefault?: () => void }) => void) | null;
}

interface Task {
  jobId: number;
  request: JobRequest;
  onProgress?: (stage: Stage) => void;
  resolve: (r: ProcessResult) => void;
  reject: (e: Error) => void;
}

interface Slot {
  worker: WorkerLike;
  task: Task | null;
}

export class WorkerPool {
  private readonly queue: Task[] = [];
  private readonly slots: Slot[] = [];
  private nextId = 1;
  private destroyed = false;

  constructor(
    readonly size: number,
    private readonly createWorker: () => WorkerLike,
  ) {
    if (!(size >= 1)) throw new RangeError('Pool size must be >= 1');
  }

  get running(): number {
    return this.slots.filter((s) => s.task).length;
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Returns a job id (for cancel) and a promise of the result. */
  submit(
    file: Blob,
    name: string,
    settings: JobSettings,
    onProgress?: (stage: Stage) => void,
  ): { jobId: number; promise: Promise<ProcessResult> } {
    if (this.destroyed) throw new Error('Pool destroyed');
    const jobId = this.nextId++;
    const promise = new Promise<ProcessResult>((resolve, reject) => {
      this.queue.push({
        jobId,
        request: { type: 'process', jobId, file, name, settings },
        onProgress,
        resolve,
        reject,
      });
    });
    this.pump();
    return { jobId, promise };
  }

  cancel(jobId: number): void {
    const i = this.queue.findIndex((t) => t.jobId === jobId);
    if (i >= 0) {
      const [task] = this.queue.splice(i, 1);
      task.reject(new CancelledError());
      return;
    }
    const slot = this.slots.find((s) => s.task?.jobId === jobId);
    if (slot?.task) {
      // The worker keeps running, but its result will be ignored.
      const task = slot.task;
      task.resolve = () => {};
      task.onProgress = undefined;
      const reject = task.reject;
      task.reject = () => {};
      reject(new CancelledError());
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const t of this.queue.splice(0)) t.reject(new CancelledError());
    for (const s of this.slots) {
      s.task?.reject(new CancelledError());
      s.worker.terminate();
    }
    this.slots.length = 0;
  }

  private pump(): void {
    while (this.queue.length > 0) {
      let slot = this.slots.find((s) => !s.task);
      if (!slot && this.slots.length < this.size) {
        slot = this.spawn();
      }
      if (!slot) return;
      const task = this.queue.shift()!;
      slot.task = task;
      try {
        slot.worker.postMessage(task.request);
      } catch (e) {
        slot.task = null;
        task.reject(new ProcessingError('crash', `Could not start worker: ${(e as Error).message}`));
      }
    }
  }

  private spawn(): Slot {
    const slot: Slot = { worker: this.createWorker(), task: null };
    this.attach(slot);
    this.slots.push(slot);
    return slot;
  }

  private attach(slot: Slot): void {
    slot.worker.onmessage = (ev) => {
      const msg = ev.data as WorkerMessage;
      const task = slot.task;
      if (!task || msg.jobId !== task.jobId) return;
      if (msg.type === 'progress') {
        task.onProgress?.(msg.stage);
        return;
      }
      slot.task = null;
      if (msg.type === 'result') task.resolve(msg.result);
      else task.reject(new ProcessingError(msg.code, msg.message));
      this.pump();
    };
    slot.worker.onerror = (ev) => {
      ev.preventDefault?.();
      const task = slot.task;
      slot.task = null;
      // Replace the (possibly broken) worker.
      try {
        slot.worker.terminate();
      } catch {
        /* ignore */
      }
      if (!this.destroyed) {
        slot.worker = this.createWorker();
        this.attach(slot);
      }
      task?.reject(
        new ProcessingError(
          'crash',
          `The image worker crashed${ev.message ? ` (${ev.message})` : ''}. The image may be too large for this device.`,
        ),
      );
      this.pump();
    };
  }
}

export function defaultPoolSize(hardwareConcurrency: number | undefined): number {
  const hc = hardwareConcurrency && hardwareConcurrency > 0 ? hardwareConcurrency : 2;
  return Math.min(4, Math.max(2, hc - 1));
}
