import type { Phase, Summary, WorkerRequest, WorkerResponse } from './protocol';

export type ProgressHandler = (phase: Phase, done: number, total: number) => void;

type Pending = {
  resolve: (r: WorkerResponse) => void;
  reject: (e: Error) => void;
  onProgress?: ProgressHandler;
};

/** Promise-based wrapper around the cleaning worker. */
export class CleanroomClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = new Worker(new URL('./cleanroom.worker.ts', import.meta.url), { type: 'module', name: 'csv-cleanroom' });
    this.worker.addEventListener('message', (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      if (msg.type === 'progress') {
        p.onProgress?.(msg.phase, msg.done, msg.total);
        return;
      }
      this.pending.delete(msg.id);
      if (msg.type === 'error') p.reject(new Error(msg.message));
      else p.resolve(msg);
    });
    this.worker.addEventListener('error', (e) => {
      const err = new Error(e.message || 'Worker crashed (the file may be too large for available memory)');
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    });
  }

  private send(req: WorkerRequest, onProgress?: ProgressHandler): Promise<WorkerResponse> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ id, req });
    });
  }

  private async summary(req: WorkerRequest, onProgress?: ProgressHandler): Promise<Summary> {
    const r = await this.send(req, onProgress);
    if (r.type !== 'summary') throw new Error(`Unexpected worker reply ${r.type}`);
    return r.summary;
  }

  load(req: Omit<Extract<WorkerRequest, { type: 'load' }>, 'type'>, onProgress?: ProgressHandler) {
    return this.summary({ type: 'load', ...req }, onProgress);
  }
  addStep(step: Extract<WorkerRequest, { type: 'addStep' }>['step'], onProgress?: ProgressHandler) {
    return this.summary({ type: 'addStep', step }, onProgress);
  }
  undo() {
    return this.summary({ type: 'undo' });
  }
  reset() {
    return this.summary({ type: 'reset' });
  }
  async rows(start: number, count: number): Promise<string[][]> {
    const r = await this.send({ type: 'rows', start, count });
    if (r.type !== 'rows') throw new Error('Unexpected worker reply');
    return r.rows;
  }
  async exportCsv(
    opts: { delimiter: string; bom: boolean; newline: '\r\n' | '\n'; quoteAll: boolean },
    onProgress?: ProgressHandler,
  ): Promise<{ blob: Blob; bytes: number; rows: number }> {
    const r = await this.send({ type: 'export', ...opts }, onProgress);
    if (r.type !== 'export') throw new Error('Unexpected worker reply');
    return { blob: r.blob, bytes: r.bytes, rows: r.rows };
  }
}
