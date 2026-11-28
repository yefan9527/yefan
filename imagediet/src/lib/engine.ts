/**
 * Chooses how images are processed:
 *  - Web Workers + OffscreenCanvas (default; keeps the UI responsive), or
 *  - an in-thread fallback for browsers without OffscreenCanvas in workers.
 * `?engine=main` forces the fallback (used by tests and for debugging).
 */
import { WorkerPool, defaultPoolSize, type WorkerLike } from './workerPool';
import type { JobRequest, WorkerMessage } from './types';
import { ProcessingError } from './errors';

class InlineWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  private dead = false;

  postMessage(message: unknown): void {
    const req = message as JobRequest;
    const emit = (data: WorkerMessage) => {
      if (!this.dead) this.onmessage?.({ data });
    };
    // Defer so the caller finishes its bookkeeping first, like a real worker.
    setTimeout(async () => {
      try {
        const { processImage } = await import('../worker/pipeline');
        const result = await processImage(req.file, req.name, req.settings, (stage) =>
          emit({ type: 'progress', jobId: req.jobId, stage }),
        );
        emit({ type: 'result', jobId: req.jobId, result });
      } catch (e) {
        const err = e instanceof ProcessingError ? e : new ProcessingError('encode', String((e as Error)?.message ?? e));
        emit({ type: 'error', jobId: req.jobId, code: err.code, message: err.message });
      }
    }, 0);
  }

  terminate(): void {
    this.dead = true;
  }
}

export type EngineKind = 'worker' | 'main';

export function pickEngine(search = typeof location !== 'undefined' ? location.search : ''): EngineKind {
  if (new URLSearchParams(search).get('engine') === 'main') return 'main';
  const ok = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
  return ok ? 'worker' : 'main';
}

export function createPool(kind: EngineKind = pickEngine()): WorkerPool {
  if (kind === 'worker') {
    return new WorkerPool(
      defaultPoolSize(navigator.hardwareConcurrency),
      () =>
        new Worker(new URL('../worker/compress.worker.ts', import.meta.url), {
          type: 'module',
          name: 'imagediet-encoder',
        }) as unknown as WorkerLike,
    );
  }
  return new WorkerPool(1, () => new InlineWorker());
}
